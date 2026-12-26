/**
 * 词库层：全量静态分片 + 浏览器持久缓存。
 *
 * 两层缓存，确保刷新不重新加载：
 *  ① IndexedDB（feihualing-cache / shards）存「解析后的数据」——刷新后直接结构化克隆读取，零 fetch；
 *  ② Cache Storage（feihualing-data-v1）存 HTTP 响应——IndexedDB 被清时仍能命中。
 * 并申请 navigator.storage.persist()，避免浏览器在存储压力下淘汰。
 *
 * 运行期只 fetch 同源 public/data/，绝不联网查诗句、不调任何 API。
 */
import type { PoemMeta, LineRow, WorkRow } from '../types';
import { getPersistenceSnapshot, subscribePersistence, refreshPersistence } from './persistence';

const DB_NAME = 'feihualing-cache';
const DB_VERSION = 1;
const STORE = 'shards';
const CACHE_NAME = 'feihualing-data-v1';
const META_URL = 'data/meta.json';

/** 相对 base 的同源数据路径（hash 路由下仍以文档目录为基准）。 */
function dataUrl(rel: string): string {
  const base = document.baseURI;
  return new URL(rel, base).href;
}

let dbPromise: Promise<IDBDatabase> | null = null;
function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function idbGet<T>(key: string): Promise<T | undefined> {
  return openDb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result as T | undefined);
    r.onerror = () => reject(r.error);
  }));
}
function idbSet(key: string, value: unknown): Promise<void> {
  return openDb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  }));
}
function idbKeys(): Promise<string[]> {
  return openDb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const r = tx.objectStore(STORE).getAllKeys();
    r.onsuccess = () => resolve(r.result.map(String));
    r.onerror = () => reject(r.error);
  }));
}
async function idbDelete(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
async function idbClear(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** 缓存命名空间：数据重新生成时（generated 变化）自动失效。 */
function cacheKey(meta: PoemMeta): string {
  return `v1:${meta.generated}:${meta.totalLines}:${meta.indexedEntries}`;
}

let epoch = '';
export interface CacheStats {
  epoch: string;
  persistent: boolean;
  quotaMB: number | null;
  usageMB: number | null;
  shards: number;
  networkLoads: number;
}
const stats: CacheStats = { epoch: '', persistent: false, quotaMB: null, usageMB: null, shards: 0, networkLoads: 0 };
export function getCacheStats(): CacheStats { return { ...stats }; }

/** 持久层状态 → 缓存徽章统计（订阅式即时同步，无需轮询等待）。 */
function syncPersistenceStats() {
  const p = getPersistenceSnapshot();
  stats.persistent = p.granted;
  stats.quotaMB = p.quotaMB;
  stats.usageMB = p.usageMB;
}
subscribePersistence(syncPersistenceStats);

/** 词库就绪后同步一次配额/授权状态（自动策略已在应用挂载时启动）。 */
function startPersistence() {
  syncPersistenceStats();
  void refreshPersistence();
}

/** 通用分片加载：IndexedDB → Cache API → 网络（并回填两层）。 */
async function loadShard<T>(key: string, rel: string): Promise<T> {
  const fullKey = `${epoch}:${key}`;
  const hit = await idbGet<T>(fullKey);
  if (hit !== undefined) return hit;
  const url = dataUrl(rel);
  let text: string | undefined;
  try {
    if ('caches' in window) {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(url);
      if (cached) text = await cached.text();
      if (!text) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`词库分片加载失败 ${res.status}: ${rel}`);
        text = await res.text();
        await cache.put(url, new Response(text, { headers: { 'content-type': 'application/json' } }));
        stats.networkLoads++;
      }
    } else {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`词库分片加载失败 ${res.status}: ${rel}`);
      text = await res.text();
      stats.networkLoads++;
    }
  } catch (e) {
    throw e;
  }
  const value = JSON.parse(text!) as T;
  await idbSet(fullKey, value);
  stats.shards = (await idbKeys()).filter(k => k.startsWith(epoch)).length;
  return value;
}

let metaCache: PoemMeta | null = null;
export async function getMeta(): Promise<PoemMeta> {
  if (metaCache) return metaCache;
  // 先试已缓存的 meta（零网络），再校验版本
  const cached = await idbGet<{ epoch: string; meta: PoemMeta }>('meta');
  if (cached?.meta) {
    const ck = cacheKey(cached.meta);
    if (cached.epoch === ck) {
      epoch = ck; metaCache = cached.meta;
      stats.epoch = ck;
      stats.shards = (await idbKeys()).filter(k => k.startsWith(epoch)).length;
      startPersistence();
      return cached.meta;
    }
    await idbClear();
    if ('caches' in window) await caches.delete(CACHE_NAME);
  }
  const meta = await loadShard<PoemMeta>('meta', META_URL);
  // loadShard 用临时 epoch 写了 key，这里改成正式 epoch 并清理临时项
  const ck = cacheKey(meta);
  const tmp = `${epoch}:meta`;
  epoch = ck;
  await idbSet(`${epoch}:meta`, meta);
  await idbSet('meta', { epoch, meta });
  if (tmp !== `${epoch}:meta`) await idbDelete(tmp);
  metaCache = meta;
  stats.epoch = ck;
  stats.shards = (await idbKeys()).filter(k => k.startsWith(epoch)).length;
  startPersistence();
  return meta;
}

const tokenCache = new Map<string, LineRow[]>();
export async function getTokenLines(token: string): Promise<LineRow[]> {
  const hit = tokenCache.get(token);
  if (hit) return hit;
  const rows = await loadShard<LineRow[]>(`tokens:${token}`, `data/tokens/${token}.json`);
  tokenCache.set(token, rows);
  return rows;
}

const workCache = new Map<number, WorkRow[]>();
export async function getWorkShard(s: number): Promise<WorkRow[]> {
  const hit = workCache.get(s);
  if (hit) return hit;
  const rows = await loadShard<WorkRow[]>(`works:${s}`, `data/works/${s}.json`);
  workCache.set(s, rows);
  return rows;
}

/** 点开原句看完整原篇：[作者, 篇名, 朝代, 全文]。 */
export async function getFullWork(row: LineRow): Promise<{ author: string; title: string; dynasty: string; fullText: string }> {
  const [, s, wi] = row;
  const shard = await getWorkShard(s);
  const w = shard[wi] || ['', '', '', ''];
  return { author: w[0], title: w[1], dynasty: w[2], fullText: w[3] };
}

/** 判句索引：某令字下的全部原句文本 → 行数据（内存 Set，来自已缓存分片）。 */
const indexCache = new Map<string, Map<string, LineRow>>();
export async function getTokenIndex(token: string): Promise<Map<string, LineRow>> {
  const hit = indexCache.get(token);
  if (hit) return hit;
  const rows = await getTokenLines(token);
  const m = new Map<string, LineRow>();
  for (const r of rows) if (!m.has(r[0])) m.set(r[0], r);
  indexCache.set(token, m);
  return m;
}

export function normalizeLine(s: string): string {
  return s.replace(/[、，。；？！：,.;?!:\s　「」『』（）()《》〈〉“”‘’\-—…·｜|]/g, '');
}

/** 校验「含令字 + 命中词库原句 + 未重复」，返回行数据或错误原因。 */
export async function judgeLine(
  raw: string, token: string, used: string[],
): Promise<{ ok: true; row: LineRow; text: string } | { ok: false; reason: string }> {
  const text = normalizeLine(raw);
  if (!text) return { ok: false, reason: '请输入诗句' };
  if (!text.includes(token)) return { ok: false, reason: `句中不含令字「${token}」` };
  const idx = await getTokenIndex(token);
  const row = idx.get(text);
  if (!row) return { ok: false, reason: '不是词库收录的诗词原句' };
  if (used.includes(text)) return { ok: false, reason: '队内/全局已出过这句' };
  return { ok: true, row, text };
}

/** 预热：把当前令字分片提前塞进缓存（开局时调用，之后刷新零网络）。 */
export async function warmToken(token: string): Promise<number> {
  const rows = await getTokenLines(token);
  return rows.length;
}

/**
 * 全库原句检索索引：跨 24 个令字分片合并去重。
 * 分片本身已在 IndexedDB / Cache Storage 两层缓存里；去重句表再单独落 IndexedDB，
 * 刷新后既不重新 fetch，也不重算合并。
 */
let allLinesCache: LineRow[] | null = null;
let allLinesPending: Promise<LineRow[]> | null = null;

export async function getAllLinesIndex(): Promise<LineRow[]> {
  if (allLinesCache) return allLinesCache;
  if (allLinesPending) return allLinesPending;
  allLinesPending = (async () => {
    await getMeta();                       // 确保 epoch 已定
    const key = `${epoch}:all-lines-index`;
    const cached = await idbGet<LineRow[]>(key);
    if (cached && cached.length) {
      allLinesCache = cached;
      stats.shards = (await idbKeys()).filter(k => k.startsWith(epoch)).length;
      return cached;
    }
    const meta = metaCache!;
    const seen = new Set<string>();
    const out: LineRow[] = [];
    for (const t of meta.tokens) {
      const rows = await getTokenLines(t.char);
      for (const r of rows) {
        if (!seen.has(r[0])) { seen.add(r[0]); out.push(r); }
      }
    }
    await idbSet(key, out);
    stats.shards = (await idbKeys()).filter(k => k.startsWith(epoch)).length;
    allLinesCache = out;
    return out;
  })();
  try { return await allLinesPending; } finally { allLinesPending = null; }
}

export interface SearchHit { text: string; row: LineRow }

/** 空格分隔多片段按 AND 匹配；返回全库命中（稳定顺序，UI 自行分页）。 */
export async function searchAllLines(terms: string[]): Promise<SearchHit[]> {
  if (!terms.length) return [];
  const idx = await getAllLinesIndex();
  const out: SearchHit[] = [];
  for (const row of idx) {
    let ok = true;
    for (const t of terms) if (!row[0].includes(t)) { ok = false; break; }
    if (ok) out.push({ text: row[0], row });
  }
  return out;
}

/** 全库去重句数（供界面展示检索范围）。 */
export async function getAllLinesCount(): Promise<number> {
  return (await getAllLinesIndex()).length;
}


/** 预热进度：分片逐个落缓存，最后合并去重句表（可选的用户主动动作）。 */
export interface PrewarmProgress {
  phase: 'tokens' | 'index' | 'done';
  done: number;
  total: number;
}

/**
 * 一键预热：把 24 个令字分片 + 全库去重句表提前落 IndexedDB / Cache Storage，
 * 之后断网刷新也能查词库、开局判句与全库检索。
 * 只由用户点击触发，不自动执行，避免首次加载吞掉 100MB+ 流量。
 */
export async function prewarmLibrary(
  onProgress?: (p: PrewarmProgress) => void,
): Promise<{ tokens: number; lines: number }> {
  const meta = await getMeta();
  const total = meta.tokens.length;
  let done = 0;
  for (const t of meta.tokens) {
    await getTokenLines(t.char);
    done += 1;
    onProgress?.({ phase: 'tokens', done, total });
  }
  onProgress?.({ phase: 'index', done, total });
  const idx = await getAllLinesIndex();
  onProgress?.({ phase: 'done', done, total });
  return { tokens: total, lines: idx.length };
}
