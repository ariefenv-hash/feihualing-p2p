import { useEffect, useState } from 'react';
import { getMeta, getTokenLines, getFullWork } from '../lib/poems';
import type { LineRow, PoemMeta } from '../types';
import { ActionButtonGroup } from '../components/ActionButtonGroup';
import { AospRippleSurface } from '../drop-in/components/AospRippleSurface';
import { hexToRgb01 } from '../drop-in/aosp/dynamicColor';
import { useTheme } from '../App';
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
  const theme = useTheme();
  const PAGE = 50;

  useEffect(() => { getMeta().then(setMeta).catch(e => setErr(String(e))); }, []);

  const rgb = theme ? hexToRgb01(theme.primary) : [0, 0.51, 0.55];
  const rippleColor = { r: rgb[0], g: rgb[1], b: rgb[2], a: 0.16 };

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

      <ActionButtonGroup ariaLabel="词库页操作" items={[
        ...(view.kind !== 'grid' ? [{ label: '返回', act: 'back', onClick: () => setView(view.kind === 'work' ? { kind: 'lines', token: view.token } : { kind: 'grid' }) }] : []),
        { label: '返回大厅', act: 'to-lobby', variant: 'filled' as const, onClick: () => { window.location.hash = '#/'; } },
      ]} />

      {view.kind === 'grid' && (
        <div className="token-grid">
          {(meta?.tokens || []).map(t => (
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

      {view.kind === 'lines' && (
        <>
          <div className="hint" data-page={page} data-total-pages={Math.ceil(rows.length / PAGE)}>
            共 {rows.length.toLocaleString()} 句 · 第 {page + 1} / {Math.ceil(rows.length / PAGE)} 页
          </div>
          <ActionButtonGroup ariaLabel="分页" items={[
            { label: '上一页', act: 'prev-page', disabled: page <= 0, onClick: () => setPage(p => p - 1) },
            { label: '下一页', act: 'next-page', disabled: (page + 1) * PAGE >= rows.length, onClick: () => setPage(p => p + 1) },
          ]} />
          <div className="line-list" data-token={view.token} data-line-count={rows.length}>
            {rows.slice(page * PAGE, (page + 1) * PAGE).map((r, i) => (
              <div key={page * PAGE + i} className="line-item-wrap" data-line={r[0]}>
                <AospRippleSurface className="line-item" role="button" tabIndex={0}
                  ariaLabel={r[0]} onClick={() => void openWork(r)}
                  hasMask maskRadius={12} mode="framework" color={rippleColor}
                  sparkleColor={{ r: 1, g: 1, b: 1, a: 0.55 }} sparkleStrength={0.3}
                  distortionStrength={1} systemUiShape="circle" speedMultiplier={1} densityScale={2.1}>
                  <span className="line-item-inner">
                    <span>{r[0]}</span>
                    <span className="line-item-meta">点开看原篇</span>
                  </span>
                </AospRippleSurface>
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
