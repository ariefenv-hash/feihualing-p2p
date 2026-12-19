import { useEffect, useState } from 'react';
import { useRoom } from '../room/useRoom';
import { canStart, membersOf, phaseLabel } from '../room/state';
import { MODE_CAPACITY, TEAM_CAPACITY } from '../types';
import type { Mode, Team } from '../types';
import { SemanticButton } from '../components/SemanticButton';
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
          房主已掉线。<SemanticButton onClick={r.reelectHost}>重新推举房主</SemanticButton>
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
      <div className="action-row">
        <SemanticButton data-act="join-a" onClick={() => r.setTeam('A')}>加入 A 队</SemanticButton>
        <SemanticButton data-act="join-b" onClick={() => r.setTeam('B')}>加入 B 队</SemanticButton>
        <label className="action-row" aria-label="准备状态">
          <ThemedSwitch checked={!!r.profiles[r.selfId]?.ready} onChange={r.setReady} label="我准备好了" />
          <span>我准备好了</span>
        </label>
        {r.isHost && (
          <SemanticButton variant="filled" data-act="host-start" disabled={!readyOk}
            onClick={r.startGame}>房主开局</SemanticButton>
        )}
        <SemanticButton data-act="leave" onClick={r.backToLobby}>离开</SemanticButton>
      </div>
      {r.isHost && !readyOk && <div className="hint">需全员准备，或每队至少一人准备后才可开局。</div>}
    </section>
  );
};
