import { useEffect, useState, useSyncExternalStore } from 'react';
import { getCacheStats, prewarmLibrary, type CacheStats, type PrewarmProgress } from '../lib/poems';
import {
  subscribePersistence, getPersistenceSnapshot, ensurePersistence, refreshPersistence,
} from '../lib/persistence';
import { ActionButtonGroup, type ActionItem } from './ActionButtonGroup';

/**
 * 缓存可观测 + 持久存储兜底入口：
 *  - 自动授权失败时显示「申请持久存储 / 重试申请」按钮，由用户手势触发；
 *  - 展示授权状态、尝试次数、可读原因与建议、配额与分片/网络加载计数；
 *  - 提供「预热词库」把 24 分片与去重句表提前落缓存，提升离线体验。
 */
export const CacheBadge: React.FC = () => {
  const [s, setS] = useState<CacheStats>(getCacheStats);
  const p = useSyncExternalStore(subscribePersistence, getPersistenceSnapshot);
  const [warm, setWarm] = useState<PrewarmProgress | null>(null);
  const [warmMsg, setWarmMsg] = useState('');
  useEffect(() => {
    const t = setInterval(() => setS(getCacheStats()), 1200);
    return () => clearInterval(t);
  }, []);

  const statusText: Record<string, string> = {
    unknown: '待检测', checking: '申请中', granted: '已授予',
    denied: '未授予', unsupported: '不支持', error: '授权异常',
  };
  const warming = warm !== null && warm.phase !== 'done';
  const canRequest = !p.granted && p.status !== 'unsupported' && !p.busy;

  const items: ActionItem[] = [];
  if (!p.granted && p.status !== 'unsupported') items.push({
    label: p.busy ? '申请中…' : p.manualAttempts > 0 ? '重试申请' : '申请持久存储',
    act: 'persist-request', variant: 'filled' as const, disabled: !canRequest,
    onClick: () => { void ensurePersistence('manual'); },
  });
  items.push({ label: '刷新状态', act: 'persist-refresh', disabled: p.busy,
    onClick: () => { void refreshPersistence(); } });
  items.push({
    label: warming ? `预热中 ${warm.done}/${warm.total}` : '预热词库',
    act: 'cache-prewarm', disabled: warming,
    onClick: () => {
      setWarmMsg('');
      setWarm({ phase: 'tokens', done: 0, total: 24 });
      void prewarmLibrary(pr => setWarm(pr))
        .then(r => { setWarmMsg(`已缓存 ${r.tokens} 个令字分片 · ${r.lines.toLocaleString()} 句去重原句，可离线检索`); })
        .catch(e => { setWarmMsg(`预热失败：${String(e)}`); })
        .finally(() => setWarm(null));
    },
  });

  return (
    <div className="hint cache-badge cache-panel"
      data-cache-persistent={s.persistent} data-cache-shards={s.shards}
      data-cache-network-loads={s.networkLoads}
      data-persist-status={p.status} data-persist-granted={p.granted}
      data-persist-attempts={p.attempts} data-persist-manual={p.manualAttempts}
      data-persist-supported={p.supported} data-persist-busy={p.busy}>
      <div className="cache-summary">
        词库缓存：IndexedDB {s.shards} 分片 · 本次网络加载 {s.networkLoads} 次 ·
        持久存储 {statusText[p.status] ?? p.status}
        {p.lastTrigger === 'manual' ? '（手动申请）' : ''}
        {s.usageMB !== null ? ` · 已用 ${s.usageMB} MB / 配额 ${s.quotaMB} MB` : ''}
      </div>
      {p.reason && !p.granted && <div className="cache-reason" data-role="persist-reason">{p.reason}</div>}
      {p.hint && !p.granted && <div className="cache-hint" data-role="persist-hint">{p.hint}</div>}
      {warming && (
        <div className="cache-progress" data-role="prewarm-progress">
          <div className="cache-progress-fill" style={{ width: `${Math.round((warm.done / warm.total) * 100)}%` }} />
        </div>
      )}
      {warmMsg && <div className="cache-hint" data-role="prewarm-result">{warmMsg}</div>}
      <ActionButtonGroup ariaLabel="存储与缓存操作" items={items} />
    </div>
  );
};
