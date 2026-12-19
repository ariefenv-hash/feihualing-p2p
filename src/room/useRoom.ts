import { useCallback, useEffect, useRef, useState } from 'react';
import { join, type Room } from './trystero';
import type { UserState, SharedState, MessageAction } from '@trystero-p2p/core';
import { getMeta, judgeLine, warmToken } from '../lib/poems';
import { local } from '../lib/storage';
import type { Intent, Mode, Profile, RoomState, Team } from '../types';
import {
  autoTeam, canStart, electHost, initialRoom, isExpired,
  nextTurn, pickToken, advanceAfterSubmit, advanceAfterTimeout,
} from './state';

/** 同一 (appId, roomId) 未 leave 重复 joinRoom 会抛错：模块级持有，路由切换统一清理。 */
const active = new Map<string, Room>();

export interface UseRoom {
  selfId: string;
  peerId: string;
  code: string;
  name: string;
  mode: Mode;
  profiles: Record<string, Profile>;
  state: RoomState | null;
  loading: boolean;
  error: string | null;
  notice: string | null;
  isHost: boolean;
  hostGone: boolean;
  setTeam: (t: Team) => void;
  setReady: (v: boolean) => void;
  startGame: () => void;
  submit: (line: string) => Promise<string | null>;
  reelectHost: () => void;
  backToLobby: () => void;
}

export function useRoom(code: string, name: string, mode: Mode, creator: boolean): UseRoom {
  const [selfId, setSelfId] = useState('');
  const [peerId, setPeerId] = useState('');
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [state, setState] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [hostGone, setHostGone] = useState(false);

  const roomRef = useRef<Room | null>(null);
  const profileRef = useRef<UserState<Profile> | null>(null);
  const roomStateRef = useRef<SharedState<RoomState> | null>(null);
  const submitAct = useRef<MessageAction<Intent> | null>(null);
  const startAct = useRef<MessageAction<Intent> | null>(null);
  const tickAct = useRef<MessageAction<Intent> | null>(null);
  const metaTokens = useRef<string[]>([]);
  const selfIdRef = useRef('');
  const stateRef = useRef<RoomState | null>(null);
  const profilesRef = useRef<Record<string, Profile>>({});
  const hostGoneRef = useRef(false);

  useEffect(() => { stateRef.current = state; }, [state]);
  useEffect(() => { profilesRef.current = profiles; }, [profiles]);
  useEffect(() => { hostGoneRef.current = hostGone; }, [hostGone]);

  useEffect(() => {
    let disposed = false;
    const unsubs: (() => void)[] = [];
    (async () => {
      try {
        let room = active.get(code);
        if (!room) {
          room = join(code);
          active.set(code, room);
        }
        roomRef.current = room;
        const self = await room.getSelf();
        if (disposed) return;
        setSelfId(self.userId); setPeerId(self.peerId);
        selfIdRef.current = self.userId;

        const profile = room.makeUserState<Profile>('profile', { name: '访客', team: null, ready: false });
        profileRef.current = profile;
        const shared = room.makeState<RoomState>('room', initialRoom(code, '', mode));
        roomStateRef.current = shared;
        const submit = room.makeAction<Intent>('submit');
        const start = room.makeAction<Intent>('start');
        const tick = room.makeAction<Intent>('tick');
        submitAct.current = submit; startAct.current = start; tickAct.current = tick;
        // 调试接口：便于观察房间码派发 / 联机分配 / 状态快照（只读为主）
        (window as unknown as { __fhlDebug?: unknown }).__fhlDebug = {
          room, profile, shared, self,
          get state() { return stateRef.current; },
          get profiles() { return profilesRef.current; },
        };

        // 初始值：创建者即房主，写入共享状态；加入者只占位，等房主快照。
        const initial = initialRoom(code, creator ? self.userId : '', mode);
        setState(initial);
        stateRef.current = initial;
        if (creator) await shared.set(initial);

        // 用户槽位：只改自己的；onUserJoin 之前就能读到初始值。
        await profile.set({ name, team: creator ? 'A' : null, ready: false });
        const refresh = () => {
          if (!disposed) setProfiles({ ...profile.getAll() });
        };
        unsubs.push(profile.onChange(refresh, { replay: true }));
        refresh();

        unsubs.push(shared.onChange((next) => {
          if (disposed || !next || !next.hostId) return;
          setState(next); stateRef.current = next;
          // 晚加入者自动分队：拿到 mode 快照后补入较少的一队
          const me = profile.get();
          if (me && me.team === null) {
            void profile.set({ ...me, team: autoTeam(profile.getAll(), next.mode, self.userId) });
          }
          // 令字预热：本端缓存当前分片，刷新后零网络
          if (next.token) void warmToken(next.token);
        }, { replay: true }));

        unsubs.push(room.onUserJoin(() => refresh()));
        unsubs.push(room.onUserLeave(({ userId }) => {
          refresh();
          const s = stateRef.current;
          if (s && userId === s.hostId) {
            setHostGone(true); hostGoneRef.current = true;
            setNotice('房主已离开，可重新推举房主或返回大厅');
          }
        }));
        unsubs.push(room.onError((e) => setError(String((e as { message?: string }).message || e))));

        // 事件：非房主提交意图 / 开局信号 / 计时同步
        unsubs.push(submit.onMessage((data, ctx) => {
          const s = stateRef.current;
          if (!s || s.hostId !== self.userId || s.phase !== 'playing') return;
          if (data && typeof data === 'object' && 'type' in data && (data as Intent).type === 'submit') {
            void hostJudge((data as { line: string }).line, ctx?.userId || '');
          }
        }));
        unsubs.push(start.onMessage(() => {
          const s = stateRef.current;
          if (!s || s.hostId !== self.userId || s.phase !== 'waiting') return;
          if (canStart(profilesRef.current, s.mode)) void doStart();
        }));
        unsubs.push(tick.onMessage((data) => {
          if (data && typeof data === 'object' && 'type' in data && (data as Intent).type === 'tick') {
            // 计时同步：各端按 deadline 自行渲染倒计时，tick 仅用于保活与提示
            void (data as { now: number }).now;
          }
        }));

        // 房主裁决：60 秒计时与回合流转
        const timer = window.setInterval(() => {
          const s = stateRef.current;
          if (!s || s.hostId !== self.userId || s.phase !== 'playing') return;
          const now = Date.now();
          if (s.turn && isExpired(s.turn, now)) {
            const next = advanceAfterTimeout(s, profilesRef.current, now);
            void shared.set(next);
          }
          if (now % 5000 < 600) void tick.send({ type: 'tick', now });
        }, 500);

        const meta = await getMeta();
        if (disposed) return;
        metaTokens.current = meta.tokens.map(t => t.char);
        setLoading(false);
        unsubs.push(() => window.clearInterval(timer));
      } catch (e) {
        if (!disposed) { setError(String(e)); setLoading(false); }
      }
    })();
    return () => {
      disposed = true;
      unsubs.forEach(u => { try { u(); } catch { /* 静默 */ } });
      const r = active.get(code);
      if (r) { active.delete(code); void r.leave(); }
      roomRef.current = null; profileRef.current = null; roomStateRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, name, mode, creator]);

  const hostJudge = useCallback(async (line: string, fromId: string) => {
    const s = stateRef.current;
    if (!s || s.phase !== 'playing' || !s.turn) return;
    if (s.turn.userId !== fromId) return;   // 只接受当前回合归属玩家
    const verdict = await judgeLine(line, s.token, s.usedLines);
    if (!verdict.ok) { setNotice(`未通过：${verdict.reason}`); return; }
    const next = advanceAfterSubmit(s, verdict.text, profilesRef.current, Date.now());
    await roomStateRef.current?.set(next);
    setNotice(null);
  }, []);

  const doStart = useCallback(async () => {
    const s = stateRef.current;
    if (!s || s.phase !== 'waiting') return;
    const token = pickToken(metaTokens.current, code, 1);
    const base: RoomState = { ...s, phase: 'playing', token, round: 0, usedLines: [],
      scores: { A: 0, B: 0 }, result: null };
    const next: RoomState = { ...base, turn: nextTurn(profilesRef.current, base, Date.now()) };
    await warmToken(token);
    await roomStateRef.current?.set(next);
  }, [code]);

  const setTeam = useCallback((t: Team) => {
    const p = profileRef.current; if (!p) return;
    void p.set(prev => ({ ...prev, team: t }));
  }, []);
  const setReady = useCallback((v: boolean) => {
    const p = profileRef.current; if (!p) return;
    void p.set(prev => ({ ...prev, ready: v }));
  }, []);
  const startGame = useCallback(() => {
    const s = stateRef.current;
    if (!s || s.hostId !== selfIdRef.current) { void startAct.current?.send({ type: 'start' }); return; }
    if (!canStart(profilesRef.current, s.mode)) { setNotice('需全员准备，或每队至少一人准备'); return; }
    void doStart();
  }, [doStart]);
  const submit = useCallback(async (line: string): Promise<string | null> => {
    const s = stateRef.current;
    if (!s || s.phase !== 'playing') return '当前不在对局中';
    if (s.hostId === selfIdRef.current) {
      const v = await judgeLine(line, s.token, s.usedLines);
      if (!v.ok) return v.reason;
      const next = advanceAfterSubmit(s, v.text, profilesRef.current, Date.now());
      await roomStateRef.current?.set(next);
      return null;
    }
    await submitAct.current?.send({ type: 'submit', line });
    return null;
  }, []);
  const reelectHost = useCallback(() => {
    const s = stateRef.current; if (!s) return;
    const next = electHost(profilesRef.current, s.hostId);
    if (!next) return;
    if (next === selfIdRef.current) void roomStateRef.current?.set({ ...s, hostId: next });
    setHostGone(false); hostGoneRef.current = false;
    setNotice(next === selfIdRef.current ? '你已成为新房主' : `已推举新房主（${next.slice(0, 6)}）`);
  }, []);
  const backToLobby = useCallback(() => {
    local.clearRoom();
    window.location.hash = '#/';
  }, []);

  return {
    selfId, peerId, code, name, mode, profiles, state, loading, error, notice,
    isHost: !!state && state.hostId === selfId, hostGone,
    setTeam, setReady, startGame, submit, reelectHost, backToLobby,
  };
}
