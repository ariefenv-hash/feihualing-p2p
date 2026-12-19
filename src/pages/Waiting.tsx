import { useEffect, useState } from 'react';
import { useRoom } from '../room/useRoom';
import { canStart, membersOf, phaseLabel } from '../room/state';
import { MODE_CAPACITY, TEAM_CAPACITY } from '../types';
import type { Mode, Team } from '../types';
import { ActionButtonGroup } from '../components/ActionButtonGroup';
import { ThemedSwitch } from '../components/ThemedSwitch';
import { CacheBadge } from '../components/CacheBadge';
import { Game } from './Game';
import { M3LoadingIndicator } from '../drop-in/components/M3LoadingIndicator';
import { useTheme } from '../App';

export const Waiting: React.FC<{ code: string; name: string; mode: Mode; creator: boolean }> = (props) => {
  const r = useRoom(props.code, props.name, props.mode, props.creator);
  const theme = useTheme();
  const [tick, setTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  void tick;

  const s = r.state;
  const effectiveMode = s?.mode || props.mode;
  const cap = MODE_CAPACITY[effectiveMode];
  const teamCap = TEAM_CAPACITY[effectiveMode];
  const readyOk = canStart(r.profiles, effectiveMode);

  if (s?.phase === 'playing' || s?.phase === 'over') {
    return <Game room={r} />;
  }

  return (
    <section className="panel" data-phase="waiting" data-mode={effectiveMode} data-self={r.selfId}>
      <div className="room-code" data-room-code={r.code}>{r.code}</div>
      <div className="panel-title">{phaseLabel(s?.phase || 'waiting')}</div>
      <div className="hint">把房号告诉同学，输入房号即自动分队，双方队员会显示在这里。</div>
      {r.loading && theme && <M3LoadingIndicator theme={theme} running />}
      {r.error && <div className="notice" data-error="true">连接异常：{r.error}</div>}
      {r.notice && <div className="notice" data-notice="true">{r.notice}</div>}
      {r.hostGone && (
        <div className="notice" data-host-gone="true">
          房主已掉线。<ActionButtonGroup ariaLabel="房主掉线" items={[
            { label: '重新推举房主', act: 'reelect', onClick: r.reelectHost },
          ]} />
        </div>
      )}
      <CacheBadge />

      <div className="waiting-grid">
        {(['A', 'B'] as Team[]).map(team => {
          const members = membersOf(r.profiles, team);
          return (
            <div className="team-slot" key={team} data-team={team} data-member-count={members.length}>
              <div className="panel-title">{team} 队 {members.length}/{teamCap} 人</div>
              {members.length === 0 && <div className="hint">空</div>}
              {members.map(([id, p]) => (
                <div className="member-row" key={id} data-user={id} data-ready={p.ready}>
                  <span>{p.name}{id === r.selfId ? '（我）' : ''}{id === s?.hostId ? ' · 房主' : ''}</span>
                  <span>{p.ready ? '已准备' : '未准备'}</span>
                </div>
              ))}
              {Array.from({ length: Math.max(0, teamCap - members.length) }, (_, i) => (
                <div className="hint" key={`empty-${i}`}>空</div>
              ))}
            </div>
          );
        })}
      </div>

      <div className="hint">当前 {Object.keys(r.profiles).length}/{cap} 人 · 模式 {effectiveMode}</div>
      <label className="action-row" aria-label="准备状态">
        <ThemedSwitch checked={!!r.profiles[r.selfId]?.ready} onChange={r.setReady} label="我准备好了" />
        <span>我准备好了</span>
      </label>
      <ActionButtonGroup ariaLabel="房间操作" items={[
        { label: '加入 A 队', act: 'join-a', onClick: () => r.setTeam('A') },
        { label: '加入 B 队', act: 'join-b', onClick: () => r.setTeam('B') },
        ...(r.isHost ? [{ label: '房主开局', act: 'host-start', variant: 'filled' as const,
          disabled: !readyOk, onClick: r.startGame }] : []),
        { label: '离开', act: 'leave', variant: 'outlined' as const, onClick: r.backToLobby },
      ]} />
      {r.isHost && !readyOk && <div className="hint">需全员准备，或每队至少一人准备后才可开局。</div>}
    </section>
  );
};
