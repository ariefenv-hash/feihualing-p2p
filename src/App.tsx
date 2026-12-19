import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { buildM3Theme, type M3ThemeTokens } from './drop-in/aosp/dynamicColor';
import { getCacheStats } from './lib/poems';
import { local } from './lib/storage';
import { Lobby } from './pages/Lobby';
import { Waiting } from './pages/Waiting';
import { Game } from './pages/Game';
import { TokenLibrary } from './pages/TokenLibrary';
import { Rules } from './pages/Rules';
import { TopBar } from './components/TopBar';
import type { Mode } from './types';

export const ThemeCtx = createContext<M3ThemeTokens | null>(null);
export const useTheme = () => useContext(ThemeCtx);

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
  return { page: 'lobby' };
}

export default function App() {
  const [route, setRoute] = useState(parseHash());
  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // 主题全盘接入：drop-in 的 HCT/ColorSpec2021 真源派生，变量名即外部主题层契约
  const theme = useMemo(() => buildM3Theme('#00838F', 'tonal_spot', false), []);
  useEffect(() => {
    const vars: Record<string, string> = {};
    for (const [k, v] of Object.entries(theme)) {
      if (typeof v === 'string' && v.startsWith('#')) {
        vars['--m3-' + k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())] = v;
      }
    }
    for (const [k, v] of Object.entries(vars)) document.documentElement.style.setProperty(k, v);
  }, [theme]);

  const [cacheEpoch, setCacheEpoch] = useState('');
  useEffect(() => {
    const t = setInterval(() => setCacheEpoch(getCacheStats().epoch), 1500);
    return () => clearInterval(t);
  }, []);

  let page = <Lobby />;
  if (route.page === 'library') page = <TokenLibrary />;
  else if (route.page === 'rules') page = <Rules />;
  else if (route.page === 'room' && route.code) {
    const sess = readSession();
    if (sess && sess.code === route.code) page = <Waiting {...sess} />;
    else page = <Lobby missingCode={route.code} />;
  }

  return (
    <ThemeCtx.Provider value={theme}>
      <div className="app-shell" data-theme-epoch={cacheEpoch}>
        <TopBar />
        <main className="app-main">{page}</main>
        <footer className="app-footer">
          <span>纯静态 · Trystero P2P · 无后端</span>
          <span className="cache-hint" data-cache-epoch={cacheEpoch}>
            {cacheEpoch ? '词库已本地缓存' : '词库待首次加载'}
          </span>
        </footer>
      </div>
    </ThemeCtx.Provider>
  );
}
