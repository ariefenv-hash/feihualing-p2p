import { AospExpressiveSwitch } from '../drop-in/components/AospExpressiveSwitch';
import type { M3ThemeTokens } from '../drop-in/aosp/dynamicColor';
import { hexToRgb01 } from '../drop-in/aosp/dynamicColor';
import { useTheme } from '../App';

/** 全盘接入：准备态开关直接复用实验田 AOSP17 Md3Switch 真源组件。 */
export const ThemedSwitch: React.FC<{
  checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean;
}> = ({ checked, onChange, label, disabled }) => {
  const theme = useTheme() as M3ThemeTokens;
  if (!theme) return null;
  const [r, g, b] = hexToRgb01(theme.primary);
  const color = { r, g, b, a: 0.24 };
  return (
    <AospExpressiveSwitch
      checked={checked} onChange={onChange} ariaLabel={label} disabled={disabled}
      mode="framework" waveColor={color} sparkleColor={{ r: 1, g: 1, b: 1, a: 0.55 }}
      sparkleStrength={0.3} distortionStrength={1} systemUiShape="circle"
      speedMultiplier={1} densityScale={2.1} accentHex={theme.primary}
    />
  );
};
