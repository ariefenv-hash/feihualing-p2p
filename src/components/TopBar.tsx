import { useTheme } from '../App';

export const TopBar: React.FC = () => {
  const theme = useTheme();
  return (
    <header className="top-bar" data-theme-seed={theme?.seedHex}>
      <a className="top-bar-title" href="#/">曲水流觞 · 飞花令</a>
      <nav className="top-bar-links">
        <a href="#/rules">玩法说明</a>
        <a href="#/library">令字词库</a>
        <a href="#/appearance">外观</a>
      </nav>
    </header>
  );
};
