/** 纯函数层：分队、准备校验、自动出题、回合流转、判重。无副作用，便于单测。 */
import type { Profile, RoomState, Mode, Team, Phase } from '../types.ts';
import { MODE_CAPACITY, TEAM_CAPACITY } from '../types.ts';

/** 自动分队：晚加入者补入人数较少的一队，人数相同优先 A；已满则给较空的一队。 */
export function autoTeam(profiles: Record<string, Profile>, mode: Mode, selfId?: string): Team {
  const cap = TEAM_CAPACITY[mode];
  const count = { A: 0, B: 0 };
  for (const [id, p] of Object.entries(profiles)) {
    if (id === selfId) continue;
    if (p.team === 'A') count.A++;
    else if (p.team === 'B') count.B++;
  }
  if (count.A < count.B && count.A < cap) return 'A';
  if (count.B < count.A && count.B < cap) return 'B';
  return count.A <= count.B ? 'A' : 'B';
}

export function canJoin(profiles: Record<string, Profile>, mode: Mode): boolean {
  return Object.keys(profiles).length < MODE_CAPACITY[mode];
}

export function membersOf(profiles: Record<string, Profile>, team: Team): [string, Profile][] {
  return Object.entries(profiles).filter(([, p]) => p.team === team);
}

/** 全员（或至少每队一人）准备后才可开局。 */
export function canStart(profiles: Record<string, Profile>, mode: Mode): boolean {
  const list = Object.values(profiles);
  if (!list.length) return false;
  const cap = MODE_CAPACITY[mode];
  const full = list.length === cap;
  const everyReady = list.every(p => p.ready);
  const oneEach = membersOf(profiles, 'A').some(([, p]) => p.ready)
    && membersOf(profiles, 'B').some(([, p]) => p.ready);
  return full ? everyReady : (oneEach || (list.length >= 2 && everyReady));
}

/** 稳定哈希（FNV-1a 32bit），用于自动出题与回合顺序，所有端可复算。 */
export function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** 自动出题：飞花令只需问关键字；由房间码+轮次确定，房主写入 room.token。 */
export function pickToken(tokens: string[], code: string, round: number): string {
  if (!tokens.length) return '花';
  return tokens[fnv(`${code}:${round}:token`) % tokens.length];
}

/** 回合顺序：两队交替，队内按 userId 稳定轮转。 */
export function nextTurn(
  profiles: Record<string, Profile>, state: RoomState, now: number,
): RoomState['turn'] {
  const team: Team = state.turn?.team === 'A' ? 'B' : 'A';
  const ids = membersOf(profiles, team).map(([id]) => id).sort();
  if (!ids.length) return null;
  const seq = Math.max(0, state.round - 1);
  const userId = ids[seq % ids.length];
  return { team, userId, deadline: now + 60000 };
}

export function initialRoom(code: string, hostId: string, mode: Mode): RoomState {
  return {
    code, hostId, phase: 'waiting', mode, token: '',
    usedLines: [], turn: null, scores: { A: 0, B: 0 },
    round: 0, maxRounds: 12, result: null,
  };
}

/** 60 秒一回合：房主判定超时并流转。 */
export function isExpired(turn: RoomState['turn'], now: number): boolean {
  return !!turn && now >= turn.deadline;
}

export function advanceAfterSubmit(
  state: RoomState, text: string, profiles: Record<string, Profile>, now: number,
): RoomState {
  const team = state.turn?.team || 'A';
  const round = state.round + 1;
  const usedLines = [...state.usedLines, text];
  const scores = { ...state.scores, [team]: state.scores[team] + 1 };
  if (round >= state.maxRounds) {
    return { ...state, usedLines, scores, round, turn: null, phase: 'over',
      result: `达到 ${state.maxRounds} 回合 · ${scores.A >= scores.B ? 'A' : 'B'} 队记句更多` };
  }
  const next: RoomState = { ...state, usedLines, scores, round };
  const turn = nextTurn(profiles, next, now);
  if (!turn) return { ...next, turn: null, phase: 'over', result: '对方队伍无人接令' };
  return { ...next, turn };
}

export function advanceAfterTimeout(state: RoomState, profiles: Record<string, Profile>, now: number): RoomState {
  const round = state.round + 1;
  if (round >= state.maxRounds) {
    return { ...state, round, turn: null, phase: 'over', result: `时间耗尽 · 共 ${state.maxRounds} 回合` };
  }
  const next: RoomState = { ...state, round };
  const turn = nextTurn(profiles, next, now);
  if (!turn) return { ...next, phase: 'over', result: '队伍无人接令' };
  return { ...next, turn };
}

/** 房主掉线后重新推举：按 userId 字典序最小者。 */
export function electHost(profiles: Record<string, Profile>, exclude: string): string | null {
  const ids = Object.keys(profiles).filter(id => id !== exclude).sort();
  return ids[0] || null;
}

export function phaseLabel(phase: Phase): string {
  return phase === 'waiting' ? '房间已就绪' : phase === 'playing' ? '对局进行中' : '本局结束';
}
