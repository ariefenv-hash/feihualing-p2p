import { extractWallpaperSeeds, type ThemeVariant } from '../drop-in/aosp/dynamicColor';

/** 外观配置：种子色、变体、明暗、壁纸与压暗/模糊。除壁纸本体外全部落 localStorage。 */
export interface Appearance {
  seed: string;
  variant: ThemeVariant;
  isDark: boolean;
  isMonochrome: boolean;
  dim: number;          // 0 ~ 0.85
  blur: number;         // 0 ~ 24 px
  seeds: string[];      // 壁纸真源取色候选
  hasWallpaper: boolean;
}

export const DEFAULT_APPEARANCE: Appearance = {
  seed: '#00838F', variant: 'tonal_spot', isDark: false, isMonochrome: false,
  dim: 0.35, blur: 6, seeds: [], hasWallpaper: false,
};

const K = 'fhl.appearance';
const DB = 'fhl-appearance';
const STORE = 'kv';
const IMG_KEY = 'wallpaper';

export function readAppearance(): Appearance {
  try {
    const raw = JSON.parse(localStorage.getItem(K) || 'null');
    if (!raw) return { ...DEFAULT_APPEARANCE };
    return {
      ...DEFAULT_APPEARANCE, ...raw,
      seeds: Array.isArray(raw.seeds) ? raw.seeds : [],
    };
  } catch { return { ...DEFAULT_APPEARANCE }; }
}
export function writeAppearance(a: Appearance) {
  localStorage.setItem(K, JSON.stringify(a));
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => { if (!q.result.objectStoreNames.contains(STORE)) q.result.createObjectStore(STORE); };
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, mode);
    const q = fn(tx.objectStore(STORE));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
    tx.oncomplete = () => db.close();
  });
}
export const readWallpaper = () => idb<string | undefined>('readonly', s => s.get(IMG_KEY));
export const writeWallpaper = (v: string) => idb<IDBValidKey>('readwrite', s => s.put(v, IMG_KEY));
export const clearWallpaper = () => idb<undefined>('readwrite', s => s.delete(IMG_KEY));

/** 上传图片 → 缩到 112px 长边 → MCU QuantizerWsmeans + Score 真源取色；同时产出可落库的预览图。 */
export async function processWallpaper(file: File): Promise<{ preview: string; seeds: string[] }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((res, rej) => {
      img.onload = () => res(); img.onerror = () => rej(new Error('图片解码失败'));
      img.src = url;
    });
    const scale = Math.min(1, 112 / Math.max(img.naturalWidth, img.naturalHeight));
    const sw = Math.max(1, Math.round(img.naturalWidth * scale));
    const sh = Math.max(1, Math.round(img.naturalHeight * scale));
    const cv = document.createElement('canvas'); cv.width = sw; cv.height = sh;
    const ctx = cv.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, sw, sh);
    // 真源取色：QuantizerWsmeans + Score.score，最多 4 个候选
    const seeds = extractWallpaperSeeds(ctx.getImageData(0, 0, sw, sh).data, 4);
    // 预览图另按 1280px 长边压缩，避免大图占满本地存储
    const pScale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const pc = document.createElement('canvas');
    pc.width = Math.max(1, Math.round(img.naturalWidth * pScale));
    pc.height = Math.max(1, Math.round(img.naturalHeight * pScale));
    pc.getContext('2d')!.drawImage(img, 0, 0, pc.width, pc.height);
    return { preview: pc.toDataURL('image/jpeg', 0.82), seeds };
  } finally { URL.revokeObjectURL(url); }
}

export const VARIANT_LABELS: [ThemeVariant, string][] = [
  ['tonal_spot', '柔和'], ['vibrant', '鲜活'], ['expressive', '表现'],
  ['spritz', '清透'], ['rainbow', '虹彩'], ['fruit_salad', '果彩'],
  ['fidelity', '忠实'], ['content', '内容'], ['monochromatic', '单色系'], ['cmf', 'CMF'],
];
