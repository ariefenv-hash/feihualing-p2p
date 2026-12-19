import { useState } from 'react';
import { genRoomCode, normalizeRoomCode } from '../lib/roomCode';
import { local } from '../lib/storage';
import { writeSession } from '../App';
import { SemanticButton } from '../components/SemanticButton';
import { CacheBadge } from '../components/CacheBadge';
import type { Mode } from '../types';
import { MODE_CAPACITY } from '../types';

const MODES: Mode[] = ['1v1', '2v2', '3v3'];

export const Lobby: React.FC<{ missingCode?: string }> = ({ missingCode }) => {
  const [mode, setMode] = useState<Mode>('3v3');
  const [name, setName] = useState(local.getName());
  const [joinName, setJoinName] = useState(local.getName());
  const [code, setCode] = useState(missingCode || '');
  const [err, setErr] = useState('');

  const go = (c: string, n: string, m: Mode, creator: boolean) => {
    const who = n.trim() || '访客';
    local.setName(who); local.setCode(c);
    writeSession({ code: c, name: who, mode: m, creator });
    window.location.hash = `#/room/${c}`;
  };

  return (
    <section className="lobby">
      <div className="panel">
        <div className="panel-title">以诗会友，无需服务器</div>
        <div className="hint">
          创建或输入 6 位房间码即可联机：浏览器之间直连（WebRTC），公共中继只交换加密的握手信息，
          房间状态、消息与诗句都不经过任何服务端。模式决定房间容量与分队。
        </div>
        <CacheBadge />
      </div>

      <div className="lobby-grid">
        <div className="panel">
          <div className="panel-title">创建房间</div>
          <div className="field">
            <span>模式</span>
            <div className="mode-row" role="group" aria-label="对局模式">
              {MODES.map(m => (
                <button
                  key={m} type="button" className="mode-chip"
                  data-mode={m} data-selected={mode === m}
                  onClick={() => setMode(m)}
                >{m} · {MODE_CAPACITY[m]} 人</button>
              ))}
            </div>
          </div>
          <label className="field">
            <span>昵称</span>
            <input value={name} placeholder="你的名字" onChange={e => setName(e.target.value)} />
          </label>
          <SemanticButton variant="filled" data-act="create" onClick={() => {
            const c = genRoomCode(); go(c, name, mode, true);
          }}>创建房间</SemanticButton>
          <div className="hint">默认 3V3；创建后把房号告诉同学，输入房号即自动分队。</div>
        </div>

        <div className="panel">
          <div className="panel-title">加入房间</div>
          <label className="field">
            <span>房间码</span>
            <input
              value={code} placeholder="A3F9KQ" maxLength={6}
              onChange={e => { setCode(e.target.value.toUpperCase()); setErr(''); }}
            />
          </label>
          <label className="field">
            <span>昵称</span>
            <input value={joinName} placeholder="你的名字" onChange={e => setJoinName(e.target.value)} />
          </label>
          {err && <div className="notice" data-error="true">{err}</div>}
          <SemanticButton data-act="join" onClick={() => {
            const c = normalizeRoomCode(code);
            if (!c) { setErr('房间码须为 6 位大写字母/数字（不含 0 O 1 I L）'); return; }
            // 加入者 mode 由房主共享状态快照覆盖，先给默认，等快照校正
            go(c, joinName, '3v3', false);
          }}>加入</SemanticButton>
          <div className="hint">加入后自动补入人数较少的一队，也可手动换队。</div>
        </div>
      </div>
    </section>
  );
};
