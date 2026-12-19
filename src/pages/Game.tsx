import { useEffect, useState } from 'react';
import type { UseRoom } from '../room/useRoom';
import { getFullWork, getTokenIndex } from '../lib/poems';
import { ActionButtonGroup } from '../components/ActionButtonGroup';
import { CacheBadge } from '../components/CacheBadge';
import type { LineRow } from '../types';

export const Game: React.FC<{ room: UseRoom }> = ({ room: r }) => {
  const s = r.state!;
  const [now, setNow] = useState(Date.now());
  const [input, setInput] = useState('');
  const [verdict, setVerdict] = useState<string | null>(null);
  const [work, setWork] = useState<{ author: string; title: string; dynasty: string; fullText: string } | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);
  const left = s.turn ? Math.max(0, Math.ceil((s.turn.deadline - now) / 1000)) : 60;
  const myTurn = s.turn?.userId === r.selfId;

  const submit = async () => {
    const err = await r.submit(input);
    setVerdict(err ? `未通过：${err}` : null);
    if (!err) setInput('');
  };

  const openUsed = async (text: string) => {
    const idx = await getTokenIndex(s.token);
    const row: LineRow | undefined = idx.get(text);
    if (row) setWork(await getFullWork(row));
  };

  return (
    <section className="panel" data-phase={s.phase} data-token={s.token} data-round={s.round}>
      <div className="panel-title">飞花令 · 第 {s.round + (s.phase === 'over' ? 0 : 1)} 回合</div>
      <div className="game-grid">
        <div>
          <div className="hint">本局令字</div>
          <div className="game-token" data-game-token={s.token}>{s.token || '—'}</div>
        </div>
        <div>
          <div className="hint">60 秒倒计时</div>
          <div className="countdown" data-countdown={left}>{left}s</div>
        </div>
        <div>
          <div className="hint">当前回合</div>
          <div data-turn-team={s.turn?.team || ''} data-turn-user={s.turn?.userId || ''}>
            {s.turn ? `${s.turn.team} 队 · ${r.profiles[s.turn.userId]?.name || s.turn.userId.slice(0, 6)}` : '—'}
          </div>
        </div>
      </div>

      <div className="score-row" data-score-a={s.scores.A} data-score-b={s.scores.B}>
        <span>A 队 {s.scores.A} 句</span><span>B 队 {s.scores.B} 句</span>
        <span>已出 {s.usedLines.length} 句</span>
      </div>
      {r.notice && <div className="notice" data-notice="true">{r.notice}</div>}
      {s.result && <div className="notice" data-result="true">{s.result}</div>}
      <CacheBadge />

      {s.phase === 'playing' && (
        <div className="field">
          <span>提交含「{s.token}」的诗词原句{myTurn ? '（轮到你）' : '（非你的回合，仍可提交由房主裁决）'}</span>
          <input value={input} placeholder={`含「${s.token}」的原句`} data-act="line-input"
            onChange={e => { setInput(e.target.value); setVerdict(null); }}
            onKeyDown={e => { if (e.key === 'Enter') void submit(); }} />
          <ActionButtonGroup ariaLabel="提交" items={[
            { label: '提交诗句', act: 'submit-line', variant: 'filled', onClick: () => void submit() },
          ]} />
          {verdict && <div className="notice" data-verdict="true">{verdict}</div>}
        </div>
      )}

      <div>
        <div className="panel-title">已出诗句（点开看原篇）</div>
        <div className="line-list" data-used-count={s.usedLines.length}>
          {[...s.usedLines].reverse().map((t, i) => (
            <div key={`${t}-${i}`} className="line-item" data-used-line={t} onClick={() => void openUsed(t)}>
              <span>{t}</span><span className="line-item-meta">看原篇</span>
            </div>
          ))}
          {!s.usedLines.length && <div className="hint">尚无出句</div>}
        </div>
      </div>

      {work && (
        <div className="full-work" data-full-work={work.title}>
          <div className="panel-title">{work.title} · {work.author}（{work.dynasty}）</div>
          <div>{work.fullText}</div>
          <ActionButtonGroup ariaLabel="原篇" items={[
            { label: '收起原篇', act: 'close-work', onClick: () => setWork(null) },
          ]} />
        </div>
      )}

      <ActionButtonGroup ariaLabel="对局操作" items={[
        ...(s.phase === 'over' ? [{ label: '返回大厅', act: 'back-room', variant: 'filled' as const, onClick: r.backToLobby }] : []),
        { label: '离开', act: 'leave', variant: 'outlined' as const, onClick: r.backToLobby },
      ]} />
    </section>
  );
};
