import { useState } from 'react';
import { VARIANT_LABELS } from '../lib/appearance';
import { ActionButtonGroup } from '../components/ActionButtonGroup';
import { ThemedSwitch } from '../components/ThemedSwitch';
import { AospRippleSurface } from '../drop-in/components/AospRippleSurface';
import { AospExpressiveSlider } from '../drop-in/components/AospExpressiveSlider';
import { hexToRgb01, type ThemeVariant } from '../drop-in/aosp/dynamicColor';
import { useTheme, useAppearance } from '../App';

export const Appearance: React.FC = () => {
  const { a, wallpaper, setAppearance, upload, clearBg, reset } = useAppearance();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const theme = useTheme();
  const rgb = theme ? hexToRgb01(theme.primary) : [0, 0.51, 0.55];
  const rippleColor = { r: rgb[0], g: rgb[1], b: rgb[2], a: 0.16 };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true); setErr('');
    try { await upload(f); }
    catch (e) { setErr(String(e)); }
    finally { setBusy(false); }
  };

  return (
    <section className="panel appearance-panel" data-variant={a.variant} data-dark={a.isDark}
      data-wallpaper={!!wallpaper} data-seed={a.seed}>
      <div className="panel-title">外观</div>
      {busy && <div className="notice">正在取色…</div>}
      {err && <div className="notice" data-error="true">{err}</div>}

      <div className="appearance-row">
        <span className="appearance-label">壁纸</span>
        <label className="field appearance-file">
          <input type="file" accept="image/*" data-act="wallpaper-input"
            onChange={e => void onFile(e.currentTarget.files?.[0])} />
        </label>
        <ActionButtonGroup ariaLabel="壁纸操作" items={[
          { label: '清除壁纸', act: 'wallpaper-clear', disabled: !wallpaper, onClick: () => void clearBg() },
          { label: '恢复默认', act: 'appearance-reset', variant: 'outlined' as const, onClick: () => void reset() },
        ]} />
      </div>

      {a.seeds.length > 0 && (
        <div className="appearance-row" data-seed-count={a.seeds.length}>
          <span className="appearance-label">取色候选</span>
          <div className="seed-row">
            {a.seeds.map((s, i) => (
              <span key={`${s}-${i}`} className="seed-dot-wrap" data-seed-value={s} data-selected={s === a.seed}>
                <AospRippleSurface className="seed-dot" role="button" tabIndex={0}
                  ariaLabel={`种子色 ${s}`} onClick={() => setAppearance({ seed: s })}
                  hasMask maskRadius={18} mode="framework" color={rippleColor}
                  sparkleColor={{ r: 1, g: 1, b: 1, a: 0.55 }} sparkleStrength={0.3}
                  distortionStrength={1} systemUiShape="circle" speedMultiplier={1} densityScale={2.1}>
                  <span className="seed-dot-color" style={{ background: s }} />
                </AospRippleSurface>
              </span>
            ))}
          </div>
          <span className="hint" data-current-seed={a.seed}>{a.seed}</span>
        </div>
      )}

      <div className="appearance-row">
        <span className="appearance-label">色彩方案</span>
        <div className="mode-row" role="group" aria-label="色彩方案">
          {VARIANT_LABELS.map(([v, label]) => (
            <button key={v} className="mode-chip" role="radio" aria-checked={a.variant === v}
              data-selected={a.variant === v} data-act={`variant-${v}`}
              onClick={() => setAppearance({ variant: v as ThemeVariant })}>{label}</button>
          ))}
        </div>
      </div>

      <div className="appearance-row">
        <span className="appearance-label">深色</span>
        <ThemedSwitch checked={a.isDark} onChange={v => setAppearance({ isDark: v })} label="深色" />
        <span className="appearance-label">单色系</span>
        <ThemedSwitch checked={a.isMonochrome} onChange={v => setAppearance({ isMonochrome: v })} label="单色系" />
      </div>

      <div className="appearance-row" data-act="dim" data-dim={a.dim}>
        <div className="appearance-slider-host">
          <AospExpressiveSlider label="压暗" value={Math.round(a.dim * 100)} min={0} max={85} step={5}
            unit="%" size="xs" compact accentHex={theme?.primary ?? '#00838F'}
            theme={theme ?? undefined} onChange={v => setAppearance({ dim: v / 100 })} />
        </div>
      </div>
      <div className="appearance-row" data-act="blur" data-blur={a.blur}>
        <div className="appearance-slider-host">
          <AospExpressiveSlider label="模糊" value={a.blur} min={0} max={24} step={2}
            unit="px" size="xs" compact accentHex={theme?.primary ?? '#00838F'}
            theme={theme ?? undefined} onChange={v => setAppearance({ blur: v })} />
        </div>
      </div>

      <ActionButtonGroup ariaLabel="外观页操作" items={[
        { label: '返回大厅', act: 'to-lobby', variant: 'filled' as const, onClick: () => { window.location.hash = '#/'; } },
      ]} />
    </section>
  );
};
