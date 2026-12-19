/** 6 位房间码：大写字母+数字，剔除易混淆字符 (0/O/1/I/L) */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{6}$/;

export function genRoomCode(): string {
  const buf = new Uint32Array(6);
  crypto.getRandomValues(buf);
  return Array.from(buf, n => ALPHABET[n % ALPHABET.length]).join('');
}

/** 大小写归一 + 长度与字符校验（非法字符含易混淆字符一律拒绝，避免同码歧义）。 */
export function normalizeRoomCode(raw: string): string | null {
  const code = raw.trim().toUpperCase();
  return ROOM_CODE_RE.test(code) ? code : null;
}
