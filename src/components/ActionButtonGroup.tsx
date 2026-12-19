import { useCallback, useEffect, useRef, useState } from 'react';
import { AospRippleSurface } from '../drop-in/components/AospRippleSurface';
import { hexToRgb01, type M3ThemeTokens } from '../drop-in/aosp/dynamicColor';
import { stepSpring, type SpringState } from '../drop-in/aosp/spring';
import { M3_SPRING_STANDARD_FAST } from '../drop-in/aosp/spring';
import { useTheme } from '../App';
import { Bolt } from '../drop-in/icons';

/**
 * 操作按钮组：按压展开 + 邻钮让位（整排守恒）取自实验田
 * MaterialButtonGroupDemo.StandardGroup 的逐式语义；涟漪走 AospRippleSurface
 * 的 WebGL2 RippleShader 真移植。视觉由 --m3-* 主题层注入，本层只管结构与状态。
 */
export interface ActionItem {
  label: string;
  onClick: () => void;
  variant?: 'filled' | 'tonal' | 'outlined';
  disabled?: boolean;
  act?: string;
  pressed?: boolean;
  /** 18dp 图标（Widget.Material3.Button iconSize），缺省用官方内联 Bolt */
  icon?: React.ReactNode;
}

const TONAL = {
  height: 40,
  surfaceHeight: 32,
  padX: 24,
  iconSize: 18,
  gap: 8,
  radiusPill: 16,
} as const;

interface SqueezeState {
  spring: SpringState;
  dec: number;
  pressed: boolean;
}

interface Measured { original: number; allowedDec: number }

export const ActionButtonGroup: React.FC<{ items: ActionItem[]; ariaLabel: string }> = ({ items, ariaLabel }) => {
  const theme = useTheme() as M3ThemeTokens;
  const wrapRefs = useRef<Array<HTMLDivElement | null>>([]);
  const labelRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const measured = useRef<Measured[]>(items.map(() => ({ original: 0, allowedDec: 0 })));
  const states = useRef<SqueezeState[]>(items.map(() => ({
    spring: { value: 0, velocity: 0, target: 0 }, dec: 0, pressed: false,
  })));
  const widthChangeMax = useRef(0);
  const rafRef = useRef<number | null>(null);
  const [, forceRender] = useState(0);
  const n = items.length;

  // 组级两遍扫描：第一遍单边增量，第二遍 widthChangeMax = 单边×2
  const computeGroupConfig = useCallback(() => {
    const m = measured.current;
    let singleEdge = Number.MAX_VALUE;
    for (let i = 0; i < m.length; i++) {
      const prevAllowed = i > 0 ? m[i - 1].allowedDec : 0;
      const nextAllowed = i < m.length - 1 ? m[i + 1].allowedDec : 0;
      const increase = Math.min(0.15 * m[i].original, prevAllowed + nextAllowed);
      const perEdge = i !== 0 && i !== m.length - 1 ? increase / 2 : increase;
      singleEdge = Math.min(singleEdge, perEdge);
    }
    widthChangeMax.current = Math.max(0, Math.floor(singleEdge * 2));
  }, []);

  const measure = useCallback(() => {
    for (let i = 0; i < wrapRefs.current.length; i++) {
      const wrap = wrapRefs.current[i];
      const label = labelRefs.current[i];
      if (!wrap || !label) continue;
      const original = wrap.offsetWidth;
      // allowedWidthDecrease = getMeasuredWidth() − getTextLayoutWidth() − 图标及间距
      measured.current[i] = {
        original,
        allowedDec: Math.max(0, original - label.offsetWidth - (TONAL.iconSize + TONAL.gap)),
      };
    }
    computeGroupConfig();
  }, [computeGroupConfig]);

  useEffect(() => {
    measure();
    if ('fonts' in document) void document.fonts.ready.then(() => measure()).catch(() => {});
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure, n]);

  const applySqueeze = useCallback((pressedIndex: number, increaseSize: number) => {
    const st = states.current;
    const hasPrev = pressedIndex > 0;
    const hasNext = pressedIndex < st.length - 1;
    if (hasPrev && hasNext) {
      st[pressedIndex - 1].dec = Math.min(Math.trunc(increaseSize / 2), measured.current[pressedIndex - 1].allowedDec);
      st[pressedIndex + 1].dec = Math.min(Math.trunc((increaseSize + 1) / 2), measured.current[pressedIndex + 1].allowedDec);
    } else if (hasNext) {
      st[pressedIndex + 1].dec = Math.min(increaseSize, measured.current[pressedIndex + 1].allowedDec);
    } else if (hasPrev) {
      st[pressedIndex - 1].dec = Math.min(increaseSize, measured.current[pressedIndex - 1].allowedDec);
    }
  }, []);

  const writeFrame = useCallback(() => {
    for (let i = 0; i < states.current.length; i++) {
      const wrap = wrapRefs.current[i];
      if (!wrap) continue;
      const w = Math.trunc(measured.current[i].original + states.current[i].spring.value - states.current[i].dec);
      wrap.style.width = `${w}px`;
    }
  }, []);

  const tick = useCallback((now: number, last: number) => {
    const dt = Math.min((now - last) / 1000, 0.032);
    let active = false;
    for (let i = 0; i < states.current.length; i++) {
      if (stepSpring(states.current[i].spring, dt, M3_SPRING_STANDARD_FAST, 0.02)) active = true;
      applySqueeze(i, Math.trunc(states.current[i].spring.value));
    }
    writeFrame();
    if (active) rafRef.current = requestAnimationFrame(t => tick(t, now));
    else { rafRef.current = null; writeFrame(); }
  }, [applySqueeze, writeFrame]);

  const setPressed = useCallback((i: number, pressed: boolean) => {
    const st = states.current;
    if (!st[i] || st[i].pressed === pressed) return;
    st[i].pressed = pressed;
    const effectiveMax = i === 0 || i === st.length - 1
      ? Math.trunc(widthChangeMax.current / 2) : widthChangeMax.current;
    const currentWidth = measured.current[i].original - st[i].dec;
    const percentChange = Math.trunc(0.15 * currentWidth);
    st[i].spring.target = pressed ? Math.min(effectiveMax, percentChange) : 0;
    if (rafRef.current === null) rafRef.current = requestAnimationFrame(t => tick(t, t - 16));
    forceRender(x => x + 1);
  }, [tick]);

  useEffect(() => () => { if (rafRef.current !== null) cancelAnimationFrame(rafRef.current); }, []);

  if (!theme) return null;
  const [pr, pg, pb] = hexToRgb01(theme.primary);

  return (
    <div className="action-button-group" role="group" aria-label={ariaLabel} data-button-group="true">
      {items.map((it, i) => {
        const variant = it.variant || 'tonal';
        const rippleColor = variant === 'filled'
          ? { r: 1, g: 1, b: 1, a: 0.24 }
          : { r: pr, g: pg, b: pb, a: 0.16 };
        return (
          <div
            key={`${it.label}-${i}`}
            className="action-button-wrap"
            ref={el => { wrapRefs.current[i] = el; }}
            data-act={it.act}
            data-variant={variant}
            data-disabled={!!it.disabled}
            onPointerDown={() => { if (!it.disabled) setPressed(i, true); }}
            onPointerUp={() => setPressed(i, false)}
            onPointerLeave={() => setPressed(i, false)}
            onPointerCancel={() => setPressed(i, false)}
          >
            <AospRippleSurface
              className="action-button-surface"
              role="button"
              tabIndex={it.disabled ? -1 : 0}
              ariaLabel={it.label}
              ariaPressed={it.pressed}
              onClick={() => { if (!it.disabled) it.onClick(); }}
              hasMask
              maskRadius={TONAL.radiusPill}
              mode="framework"
              color={rippleColor}
              sparkleColor={{ r: 1, g: 1, b: 1, a: 0.55 }}
              sparkleStrength={0.3}
              distortionStrength={1}
              systemUiShape="circle"
              speedMultiplier={1}
              densityScale={2.1}
              style={{ width: '100%', height: TONAL.height, touchAction: 'manipulation' }}
            >
              <span className="action-button-content">
                <span className="action-button-icon">{it.icon ?? <Bolt size={TONAL.iconSize} strokeWidth={2} aria-hidden="true" />}</span>
                <span className="action-button-label" ref={el => { labelRefs.current[i] = el; }}>
                  {it.label}
                </span>
              </span>
            </AospRippleSurface>
          </div>
        );
      })}
    </div>
  );
};
