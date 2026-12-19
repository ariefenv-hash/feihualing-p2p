import { useEffect, useMemo, useState } from 'react';
import { getMeta, getTokenLines, getFullWork, searchAllLines, getAllLinesCount, type SearchHit } from '../lib/poems';
import type { LineRow, PoemMeta } from '../types';
import { ActionButtonGroup } from '../components/ActionButtonGroup';
import { AospRippleSurface } from '../drop-in/components/AospRippleSurface';
import { hexToRgb01 } from '../drop-in/aosp/dynamicColor';
import { useTheme } from '../App';
import { CacheBadge } from '../components/CacheBadge';

type View =
  | { kind: 'grid' }
  | { kind: 'lines'; token: string }
  | { kind: 'work'; token: string; row: LineRow; back: View; terms: string[] };
const PAGE = 50;

/** 空格分隔多片段按 AND 匹配；片段顺序不限。 */
function termsOf(q: string): string[] {
  return q.trim().split(/\s+/).filter(Boolean);
}
function matches(text: string, terms: string[]): boolean {
  return terms.every(t => text.includes(t));
}
function highlight(text: string, terms: string[]) {
  if (!terms.length) return text;
  const escaped = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`(${escaped.join('|')})`, 'g');
  return text.split(re).map((part, i) =>
    terms.includes(part) ? <span className="search-hit" key={i}>{part}</span> : part
  );
}


/** 原篇中该句所含的 24 令字，加上触发本次检索的片段，作为句内高亮词。 */
function keyTermsOf(line: string, extra: string[], tokens: PoemMeta['tokens']): string[] {
  const set = new Set<string>(extra);
  for (const t of tokens) if (line.includes(t.char)) set.add(t.char);
  return [...set].sort((a, b) => b.length - a.length);
}

/** 按标点切段保留分隔符，命中的那一句整句高亮，句内再高亮关键令字/片段。 */
function renderFullWork(fullText: string, line: string, terms: string[]) {
  const parts = fullText.split(/([、，。；？！：,.;?!:\s　「」『』（）()《》〈〉“”‘’\-—…·｜|]+)/);
  return parts.map((seg, i) => {
    const norm = seg.replace(/[、，。；？！：,.;?!:\s　「」『』（）()《》〈〉“”‘’\-—…·｜|]/g, '');
    const hit = !!norm && (norm === line || (norm.length >= 4 && line.includes(norm)) || norm.includes(line));
    return hit
      ? <span className="work-line-hit" key={i}>{highlight(seg, terms)}</span>
      : <span key={i}>{seg}</span>;
  });
}

export const AllHitsPanel: React.FC<{
  query: string;
  back: View;
  rippleColor: { r: number; g: number; b: number; a: number };
  onOpenWork: (row: LineRow, back: View, terms: string[]) => void;
  onError: (e: string) => void;
}> = ({ query, back, rippleColor, onOpenWork, onError }) => {
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(true);
  const [pg, setPg] = useState(0);
  const [count, setCount] = useState<number | null>(null);
  const terms = useMemo(() => termsOf(query), [query]);
  useEffect(() => {
    let alive = true;
    setLoading(true); setPg(0);
    searchAllLines(terms)
      .then(h => { if (alive) { setHits(h); setLoading(false); } })
      .catch(e => { if (alive) { onError(String(e)); setLoading(false); } });
    void getAllLinesCount().then(n => { if (alive) setCount(n); }).catch(() => {});
    return () => { alive = false; };
  }, [query]);  // terms 由 query 纯派生
  const pages = Math.max(1, Math.ceil(hits.length / PAGE));
  return (
    <div className="all-search" data-all-search="true" data-query={query}>
      {loading && <div className="notice" data-indexing="true">正在检索全库原句…</div>}
      {!loading && (
        <div className="hint" data-all-hits={hits.length} data-all-count={count}>
          全库命中 {hits.length.toLocaleString()} 句
          {count ? ` / ${count.toLocaleString()} 句去重原句` : ''} · 第 {pg + 1} / {pages} 页
        </div>
      )}
      <ActionButtonGroup ariaLabel="全库结果分页" items={[
        { label: '上一页', act: 'prev-all', disabled: loading || pg <= 0, onClick: () => setPg(x => x - 1) },
        { label: '下一页', act: 'next-all', disabled: loading || (pg + 1) * PAGE >= hits.length, onClick: () => setPg(x => x + 1) },
      ]} />
      <div className="line-list" data-all-line-count={hits.length}>
        {hits.slice(pg * PAGE, (pg + 1) * PAGE).map((h, i) => (
          <div key={`${h.text}-${i}`} className="line-item-wrap" data-line={h.text}>
            <AospRippleSurface className="line-item" role="button" tabIndex={0}
              ariaLabel={h.text} onClick={() => void onOpenWork(h.row, back, terms)}
              hasMask maskRadius={12} mode="framework" color={rippleColor}
              sparkleColor={{ r: 1, g: 1, b: 1, a: 0.55 }} sparkleStrength={0.3}
              distortionStrength={1} systemUiShape="circle" speedMultiplier={1} densityScale={2.1}>
              <span className="line-item-inner">
                <span>{highlight(h.text, terms)}</span>
                <span className="line-item-meta">点开看原篇</span>
              </span>
            </AospRippleSurface>
          </div>
        ))}
        {!loading && !hits.length && <div className="hint" data-empty="true">全库没有匹配的原句</div>}
      </div>
    </div>
  );
};

export const TokenLibrary: React.FC = () => {
  const [meta, setMeta] = useState<PoemMeta | null>(null);
  const [view, setView] = useState<View>({ kind: 'grid' });
  const [rows, setRows] = useState<LineRow[]>([]);
  const [work, setWork] = useState<{ author: string; title: string; dynasty: string; fullText: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [page, setPage] = useState(0);
  const [tokenQuery, setTokenQuery] = useState('');
  const [tokenDebounced, setTokenDebounced] = useState('');
  const [lineQuery, setLineQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const theme = useTheme();

  useEffect(() => { getMeta().then(setMeta).catch(e => setErr(String(e))); }, []);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(lineQuery), 140);
    return () => clearTimeout(t);
  }, [lineQuery]);
  useEffect(() => {
    const t = setTimeout(() => setTokenDebounced(tokenQuery), 180);
    return () => clearTimeout(t);
  }, [tokenQuery]);

  const rgb = theme ? hexToRgb01(theme.primary) : [0, 0.51, 0.55];
  const rippleColor = { r: rgb[0], g: rgb[1], b: rgb[2], a: 0.16 };

  const termList = useMemo(() => termsOf(debounced), [debounced]);
  const filteredRows = useMemo(
    () => termList.length ? rows.filter(r => matches(r[0], termList)) : rows,
    [rows, termList]
  );
  const tokenTerms = useMemo(() => termsOf(tokenQuery), [tokenQuery]);
  const allTerms = useMemo(() => termsOf(tokenDebounced), [tokenDebounced]);
  const filteredTokens = useMemo(
    () => (meta?.tokens || []).filter(t => tokenTerms.every(q => t.char.includes(q) || String(t.count).includes(q))),
    [meta, tokenTerms]
  );
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE));
  const showAllSearch = tokenTerms.length > 0 && filteredTokens.length === 0;

  const openToken = async (tk: string) => {
    setBusy(true); setErr(''); setLineQuery(''); setDebounced(''); setPage(0);
    try { setRows(await getTokenLines(tk)); setView({ kind: 'lines', token: tk }); }
    catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };
  const openWork = async (row: LineRow, back: View, extra: string[]) => {
    setBusy(true);
    try {
      const terms = keyTermsOf(row[0], extra, meta?.tokens || []);
      setWork(await getFullWork(row));
      setView({ kind: 'work', token: '', row, back, terms });
    }
    catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };

  return (
    <section className="panel" data-view={view.kind}>
      <div className="panel-title">令字词库</div>
      <div className="hint">选择一个令字，查看所有含该字的诗词原句；点开原句可阅读完整诗词原篇。</div>
      <div className="hint">仅教材与唐诗、宋词、元曲等原句，歌词白话不收。</div>
      <div className="hint" data-index-note={meta?.indexedEntries}>
        24 个令字，2.2 万句诗词原句（展示约数；一句含多个令字会被重复计入不同组）。
        真源：{meta ? `${meta.totalLines.toLocaleString()} 句去重原句 / ${meta.indexedEntries.toLocaleString()} 条索引` : '加载中…'}
      </div>
      <CacheBadge />
      {busy && <div className="notice">分片加载中…</div>}
      {err && <div className="notice" data-error="true">{err}</div>}

      <ActionButtonGroup ariaLabel="词库页操作" items={[
        ...(view.kind !== 'grid' ? [{ label: '返回', act: 'back', onClick: () => setView(view.kind === 'work' ? (view.back.kind === 'lines' ? view.back : { kind: 'grid' }) : { kind: 'grid' }) }] : []),
        { label: '返回大厅', act: 'to-lobby', variant: 'filled' as const, onClick: () => { window.location.hash = '#/'; } },
      ]} />

      {view.kind === 'grid' && (
        <>
          <div className="search-bar" data-scope="tokens">
            <label className="field">
              <span>查找令字或直接检索全库原句（空格分隔多个片段）</span>
              <input value={tokenQuery} placeholder="令字，或任意诗句片段" data-act="token-search"
                onChange={e => setTokenQuery(e.target.value)} />
            </label>
            <ActionButtonGroup ariaLabel="令字搜索" items={[
              { label: '清除', act: 'clear-token-search', disabled: !tokenQuery, onClick: () => { setTokenQuery(''); setTokenDebounced(''); } },
            ]} />
          </div>
          {tokenTerms.length > 0 && (
            <div className="hint" data-token-hits={filteredTokens.length}>
              {filteredTokens.length
                ? `命中 ${filteredTokens.length} / 24 个令字`
                : `未命中令字，直接检索全库原句`}
              {filteredTokens.length === 1 && (
                <span className="search-shortcut-wrap" data-act="search-enter">
                  <AospRippleSurface className="search-shortcut" role="button" tabIndex={0}
                    ariaLabel={`进入令字 ${filteredTokens[0].char}`}
                    onClick={() => void openToken(filteredTokens[0].char)}
                    hasMask maskRadius={12} mode="framework" color={rippleColor}
                    sparkleColor={{ r: 1, g: 1, b: 1, a: 0.55 }} sparkleStrength={0.3}
                    distortionStrength={1} systemUiShape="circle" speedMultiplier={1} densityScale={2.1}>
                    进入「{filteredTokens[0].char}」
                  </AospRippleSurface>
                </span>
              )}
            </div>
          )}
          {filteredTokens.length > 0 && (
            <div className="token-grid">
              {filteredTokens.map(t => (
                <div key={t.char} className="token-card-wrap" data-token={t.char} data-count={t.count}>
                  <AospRippleSurface className="token-card" role="button" tabIndex={0}
                    ariaLabel={`令字 ${t.char}`} onClick={() => void openToken(t.char)}
                    hasMask maskRadius={16} mode="framework"
                    color={rippleColor} sparkleColor={{ r: 1, g: 1, b: 1, a: 0.55 }}
                    sparkleStrength={0.3} distortionStrength={1} systemUiShape="circle"
                    speedMultiplier={1} densityScale={2.1}>
                    <span className="token-card-inner">
                      <span className="token-card-char">{t.char}</span>
                      <span className="token-card-count">{t.count.toLocaleString()} 句</span>
                    </span>
                  </AospRippleSurface>
                </div>
              ))}
            </div>
          )}
          {showAllSearch && <AllHitsPanel query={tokenDebounced} back={{ kind: 'grid' }} rippleColor={rippleColor} onOpenWork={(row, back, terms) => void openWork(row, back, terms)} onError={setErr} />}
        </>
      )}

      {view.kind === 'lines' && (
        <>
          <div className="search-bar" data-scope="lines" data-token={view.token}>
            <label className="field">
              <span>在「{view.token}」的原句中查找（空格分隔多个片段，同时满足）</span>
              <input value={lineQuery} placeholder={`含「${view.token}」的原句片段`} data-act="line-search"
                onChange={e => { setLineQuery(e.target.value); setPage(0); }} />
            </label>
            <ActionButtonGroup ariaLabel="原句搜索" items={[
              { label: '清除', act: 'clear-line-search', disabled: !lineQuery, onClick: () => { setLineQuery(''); setDebounced(''); setPage(0); } },
            ]} />
          </div>
          <div className="hint" data-page={page} data-total-pages={totalPages} data-hits={filteredRows.length}>
            {termList.length
              ? `命中 ${filteredRows.length.toLocaleString()} / ${rows.length.toLocaleString()} 句 · 第 ${page + 1} / ${totalPages} 页`
              : `共 ${rows.length.toLocaleString()} 句 · 第 ${page + 1} / ${totalPages} 页`}
          </div>
          <ActionButtonGroup ariaLabel="分页" items={[
            { label: '上一页', act: 'prev-page', disabled: page <= 0, onClick: () => setPage(p => p - 1) },
            { label: '下一页', act: 'next-page', disabled: (page + 1) * PAGE >= filteredRows.length, onClick: () => setPage(p => p + 1) },
          ]} />
          <div className="line-list" data-token={view.token} data-line-count={rows.length}>
            {filteredRows.slice(page * PAGE, (page + 1) * PAGE).map((r, i) => (
              <div key={page * PAGE + i} className="line-item-wrap" data-line={r[0]}>
                <AospRippleSurface className="line-item" role="button" tabIndex={0}
                  ariaLabel={r[0]} onClick={() => void openWork(r, view, [view.token, ...termList])}
                  hasMask maskRadius={12} mode="framework" color={rippleColor}
                  sparkleColor={{ r: 1, g: 1, b: 1, a: 0.55 }} sparkleStrength={0.3}
                  distortionStrength={1} systemUiShape="circle" speedMultiplier={1} densityScale={2.1}>
                  <span className="line-item-inner">
                    <span>{highlight(r[0], termList)}</span>
                    <span className="line-item-meta">点开看原篇</span>
                  </span>
                </AospRippleSurface>
              </div>
            ))}
            {!filteredRows.length && <div className="hint" data-empty="true">该令字下没有匹配的原句</div>}
          </div>
        </>
      )}

      {view.kind === 'work' && work && (
        <div className="full-work" data-full-work={work.title} data-work-line={view.row[0]}
          data-work-keys={view.terms.join(',')}>
          <div className="panel-title">{work.title} · {work.author}（{work.dynasty}）</div>
          <div className="hint" data-work-hint="true">
            本句「{view.row[0]}」已标出
            {view.terms.length ? ` · 关键令字/片段：${view.terms.join('、')}` : ''}
          </div>
          <div className="full-work-text">{renderFullWork(work.fullText, view.row[0], view.terms)}</div>
        </div>
      )}
    </section>
  );
};
