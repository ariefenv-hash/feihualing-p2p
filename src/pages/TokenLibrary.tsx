import { useEffect, useState } from 'react';
import { getMeta, getTokenLines, getFullWork } from '../lib/poems';
import type { LineRow, PoemMeta } from '../types';
import { SemanticButton } from '../components/SemanticButton';
import { CacheBadge } from '../components/CacheBadge';

type View = { kind: 'grid' } | { kind: 'lines'; token: string } | { kind: 'work'; token: string; row: LineRow };

export const TokenLibrary: React.FC = () => {
  const [meta, setMeta] = useState<PoemMeta | null>(null);
  const [view, setView] = useState<View>({ kind: 'grid' });
  const [rows, setRows] = useState<LineRow[]>([]);
  const [work, setWork] = useState<{ author: string; title: string; dynasty: string; fullText: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [page, setPage] = useState(0);
  const PAGE = 50;

  useEffect(() => { getMeta().then(setMeta).catch(e => setErr(String(e))); }, []);

  const openToken = async (tk: string) => {
    setBusy(true); setErr('');
    try { setRows(await getTokenLines(tk)); setPage(0); setView({ kind: 'lines', token: tk }); }
    catch (e) { setErr(String(e)); } finally { setBusy(false); }
  };
  const openWork = async (row: LineRow) => {
    setBusy(true);
    try { setWork(await getFullWork(row)); setView({ kind: 'work', token: view.kind === 'lines' ? view.token : '花', row }); }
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

      <div className="action-row">
        {view.kind !== 'grid' && <SemanticButton onClick={() => setView(view.kind === 'work' ? { kind: 'lines', token: view.token } : { kind: 'grid' })}>返回</SemanticButton>}
        <SemanticButton onClick={() => { window.location.hash = '#/'; }}>返回大厅</SemanticButton>
      </div>

      {view.kind === 'grid' && (
        <div className="token-grid">
          {(meta?.tokens || []).map(t => (
            <button key={t.char} type="button" className="token-card" data-token={t.char}
              data-count={t.count} onClick={() => void openToken(t.char)}>
              <span className="token-card-char">{t.char}</span>
              <span className="token-card-count">{t.count.toLocaleString()} 句</span>
            </button>
          ))}
        </div>
      )}

      {view.kind === 'lines' && (
        <>
          <div className="hint" data-page={page} data-total-pages={Math.ceil(rows.length / PAGE)}>
            共 {rows.length.toLocaleString()} 句 · 第 {page + 1} / {Math.ceil(rows.length / PAGE)} 页
          </div>
          <div className="action-row">
            <SemanticButton disabled={page <= 0} onClick={() => setPage(p => p - 1)}>上一页</SemanticButton>
            <SemanticButton disabled={(page + 1) * PAGE >= rows.length} onClick={() => setPage(p => p + 1)}>下一页</SemanticButton>
          </div>
          <div className="line-list" data-token={view.token} data-line-count={rows.length}>
            {rows.slice(page * PAGE, (page + 1) * PAGE).map((r, i) => (
              <div key={page * PAGE + i} className="line-item" data-line={r[0]} onClick={() => void openWork(r)}>
                <span>{r[0]}</span>
                <span className="line-item-meta">点开看原篇</span>
              </div>
            ))}
          </div>
        </>
      )}

      {view.kind === 'work' && work && (
        <div className="full-work" data-full-work={work.title}>
          <div className="panel-title">{work.title} · {work.author}（{work.dynasty}）</div>
          <div>{work.fullText}</div>
        </div>
      )}
    </section>
  );
};
