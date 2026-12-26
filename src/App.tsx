import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { buildM3Theme, type M3ThemeTokens } from './drop-in/aosp/dynamicColor';
import { getCacheStats } from './lib/poems';
import { autoEnsurePersistence, refreshPersistence } from './lib/persistence';
import {
  DEFAULT_APPEARANCE, readAppearance, writeAppearance, readWallpaper, writeWallpaper,
  clearWallpaper, processWallpaper, type Appearance,
} from './lib/appearance';
import { Lobby } from './pages/Lobby';
import { Waiting } from './pages/Waiting';
import { Game } from './pages/Game';
import { TokenLibrary } from './pages/TokenLibrary';
import { Rules } from './pages/Rules';
import { Appearance as AppearancePage } from './pages/Appearance';
import { TopBar } from './components/TopBar';
import type { Mode } from './types';

export const ThemeCtx = createContext<M3ThemeTokens | null>(null);
export const useTheme = () => useContext(ThemeCtx);

export interface AppearanceCtxValue {
  a: Appearance;
  wallpaper: string | null;
  setAppearance: (patch: Partial<Appearance>) => void;
  upload: (file: File) => Promise<void>;
  clearBg: () => Promise<void>;
  reset: () => Promise<void>;
}
export const AppearanceCtx = createContext<AppearanceCtxValue | null>(null);
export const useAppearance = () => useContext(AppearanceCtx)!;

/** 创建意图：大厅把 mode/昵称/是否创建者交给房间页，避免重复 joinRoom。 */
export interface Session {
  code: string; name: string; mode: Mode; creator: boolean;
}
export function readSession(): Session | null {
  try { return JSON.parse(sessionStorage.getItem('fhl.session') || 'null'); }
  catch { return null; }
}
export function writeSession(s: Session | null) {
  if (s) sessionStorage.setItem('fhl.session', JSON.stringify(s));
  else sessionStorage.removeItem('fhl.session');
}

function parseHash(): { page: string; code?: string } {
  const h = window.location.hash.replace(/^#\/?/, '');
  if (h.startsWith('room/')) return { page: 'room', code: h.slice(5).toUpperCase() };
  if (h.startsWith('library')) return { page: 'library' };
  if (h.startsWith('rules')) return { page: 'rules' };
  if (h.startsWith('appearance')) return { page: 'appearance' };
  return { page: 'lobby' };
}

export default function App() {
  const [route, setRoute] = useState(parseHash());
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // 存储授权在应用挂载即启动：大厅也显示准确状态，自动失败时全局可见手动入口
  useEffect(() => { void refreshPersistence(); autoEnsurePersistence(); }, []);

  const [a, setA] = useState<Appearance>(readAppearance);
  const [wallpaper, setWallpaper] = useState<string | null>(null);
  useEffect(() => { void readWallpaper().then(v => setWallpaper(v || null)).catch(() => {}); }, []);
  useEffect(() => { writeAppearance(a); }, [a]);

  // 主题全盘接入：drop-in 的 HCT/ColorSpec2021 真源派生，变量名即外部主题层契约
  const theme = useMemo(
    () => buildM3Theme(a.seed, a.variant, a.isDark, { isMonochrome: a.isMonochrome }),
    [a.seed, a.variant, a.isDark, a.isMonochrome]
  );
  useEffect(() => {
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(theme)) {
      if (typeof v === 'string' && v.startsWith('#')) {
        vars['--m3-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())] = v;
      }
    }
    for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
    document.documentElement.style.colorScheme = theme.isDark ? 'dark' : 'light';
  }, [theme]);

  const setAppearance = (patch: Partial<Appearance>) => setA(x => ({ ...x, ...patch }));
  const upload = async (file: File) => {
    const { preview, seeds } = await processWallpaper(file);
    await writeWallpaper(preview);
    setWallpaper(preview);
    setA(x => ({ ...x, seeds, seed: seeds[0] || x.seed, hasWallpaper: true }));
  };
  const clearBg = async () => {
    await clearWallpaper();
    setWallpaper(null);
    setA(x => ({ ...x, seeds: [], hasWallpaper: false }));
  };
  const reset = async () => {
    await clearBg();
    setA({ ...DEFAULT_APPEARANCE });
  };

  const [cacheEpoch, setCacheEpoch] = useState('');
  useEffect(() => {
    const t = setInterval(() => setCacheEpoch(getCacheStats().epoch), 1500);
    return () => clearInterval(t);
  }, []);

  let page = <Lobby />;
  if (route.page === 'library') page = <TokenLibrary />;
  else if (route.page === 'rules') page = <Rules />;
  else if (route.page === 'appearance') page = <AppearancePage />;
  else if (route.page === 'room' && route.code) {
    const sess = readSession();
    if (sess && sess.code === route.code) page = <Waiting {...sess} />;
    else page = <Lobby missingCode={route.code} />;
  }

  const ctxValue: AppearanceCtxValue = { a, wallpaper, setAppearance, upload, clearBg, reset };

  return (
    <ThemeCtx.Provider value={theme}>
      <AppearanceCtx.Provider value={ctxValue}>
        <div className="app-shell" data-theme-epoch={cacheEpoch} data-wallpaper={!!wallpaper}
          data-backdrop-dim={a.dim} data-backdrop-blur={a.blur}>
          {wallpaper && (
            <>
              <div className="app-backdrop" style={{
                backgroundImage: `url(${wallpaper})`,
                filter: `blur(${a.blur}px)`,
              }} />
              <div className="app-dim" style={{ backgroundColor: `rgba(0,0,0,${a.dim})` }} />
            </>
          )}
          <TopBar />
          <main className="app-main">{page}</main>
          <footer className="app-footer">
            <span className="cache-hint" data-cache-epoch={cacheEpoch}>
              {cacheEpoch ? '词库已本地缓存' : '词库待首次加载'}
            </span>
          </footer>
        </div>
      </AppearanceCtx.Provider>
    </ThemeCtx.Provider>
  );
}
