import { useEffect, useState } from 'react';
import { getCacheStats, type CacheStats } from '../lib/poems';

/** 缓存可观测：确认「刷新后不再重新加载」确实成立。 */
export const CacheBadge: React.FC = () => {
  const [s, setS] = useState<CacheStats>(getCacheStats());
  useEffect(() => {
    const t = setInterval(() => setS(getCacheStats()), 1200);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="hint cache-badge" data-cache-persistent={s.persistent} data-cache-shards={s.shards}>
      词库缓存：IndexedDB {s.shards} 分片 · 本次网络加载 {s.networkLoads} 次 ·
      持久存储 {s.persistent ? '已授予' : '未授予'}
      {s.usageMB !== null ? ` · 已用 ${s.usageMB} MB / 配额 ${s.quotaMB} MB` : ''}
    </div>
  );
};
