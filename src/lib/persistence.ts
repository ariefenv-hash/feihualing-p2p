/**
 * 持久存储授权层（浏览器 Storage API）。
 *
 * 背景：navigator.storage.persist() 属于「需要用户手势 / 站点参与度」的授权，
 * 页面加载时自动申请在部分设备、隐私模式、iOS、未安装为 PWA 的场景会被拒绝，
 * 旧版静默失败后界面只显示「未授予」，用户无从下手。
 *
 * 本层提供：
 *  ① 自动申请（加载词库时）+ 首次用户交互补一次申请，全程静默、不打扰；
 *  ② 仍未授予时由 UI 暴露手动按钮，用户手势触发重试；
 *  ③ 可订阅的状态快照：状态、尝试次数、最近触发方式、可读原因与下一步建议、配额；
 *  ④ 未授予不影响功能——词库仍由 IndexedDB + Cache Storage 两层缓存保障。
 *
 * 纯逻辑层，不 import React / DOM 组件；只使用浏览器标准接口。
 */
export type PersistenceStatus =
  | 'unknown' | 'checking' | 'granted' | 'denied' | 'unsupported' | 'error';
export type PersistenceTrigger = 'auto' | 'first-interaction' | 'manual';

export interface PersistenceSnapshot {
  status: PersistenceStatus;
  granted: boolean;
  supported: boolean;
  busy: boolean;
  quotaMB: number | null;
  usageMB: number | null;
  attempts: number;
  autoAttempts: number;
  manualAttempts: number;
  lastTrigger: PersistenceTrigger | null;
  lastAttemptAt: number | null;
  reason: string;
  hint: string;
}

const initial: PersistenceSnapshot = {
  status: 'unknown', granted: false, supported: false, busy: false,
  quotaMB: null, usageMB: null,
  attempts: 0, autoAttempts: 0, manualAttempts: 0,
  lastTrigger: null, lastAttemptAt: null,
  reason: '', hint: '',
};

let snap: PersistenceSnapshot = { ...initial };
const listeners = new Set<() => void>();

export function subscribePersistence(cb: () => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
export function getPersistenceSnapshot(): PersistenceSnapshot { return snap; }

function set(patch: Partial<PersistenceSnapshot>) {
  snap = { ...snap, ...patch };
  listeners.forEach(l => { try { l(); } catch { /* 单个订阅者异常不影响其它 */ } });
}

function insecureHint(): string {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return '当前不是安全上下文（需 HTTPS 或 localhost），存储授权可能被浏览器禁用；';
  }
  return '';
}

const FALLBACK_HINT = '不影响游玩：词库已缓存在 IndexedDB 与 Cache Storage 两层，刷新不会重新联网加载。';

function deniedCopy(trigger: PersistenceTrigger | null): { reason: string; hint: string } {
  if (trigger === 'manual') return {
    reason: '系统仍拒绝持久存储授权',
    hint: insecureHint() + '可稍后重试，或把本页「添加到主屏幕 / 安装为应用」后再试；' + FALLBACK_HINT,
  };
  return {
    reason: '自动申请未获授权（浏览器通常要求用户手势或站点参与度）',
    hint: insecureHint() + '点下方「申请持久存储」由你亲手确认；' + FALLBACK_HINT,
  };
}

async function readEstimate(): Promise<Pick<PersistenceSnapshot, 'quotaMB' | 'usageMB'>> {
  try {
    if (!navigator.storage?.estimate) return { quotaMB: null, usageMB: null };
    const e = await navigator.storage.estimate();
    return {
      quotaMB: e.quota ? +(e.quota / 1048576).toFixed(1) : null,
      usageMB: e.usage ? +(e.usage / 1048576).toFixed(1) : null,
    };
  } catch { return { quotaMB: null, usageMB: null }; }
}

/** 只读刷新：查询已授予状态与配额，不会弹任何授权、不会消耗尝试次数。 */
export async function refreshPersistence(): Promise<PersistenceSnapshot> {
  if (!navigator.storage) {
    set({ status: 'unsupported', supported: false, granted: false,
      reason: '此环境不支持 Storage Persist API', hint: insecureHint() + FALLBACK_HINT });
    return snap;
  }
  let granted = snap.granted;
  try {
    if (navigator.storage.persisted) granted = await navigator.storage.persisted();
  } catch { /* 保持上一次结果 */ }
  const est = await readEstimate();
  set({
    ...est, supported: !!navigator.storage.persist, granted,
    status: granted ? 'granted' : snap.status,
    ...(granted ? { reason: '已授予持久存储，浏览器不会在存储压力下淘汰词库缓存', hint: '' } : {}),
  });
  return snap;
}

/**
 * 申请持久存储。trigger 区分自动 / 首次交互 / 用户手动，用于给出不同的失败建议。
 * 并发调用合并为一次；已授予直接返回，不重复打扰系统。
 */
export async function ensurePersistence(trigger: PersistenceTrigger): Promise<PersistenceSnapshot> {
  if (snap.busy) return snap;
  if (snap.granted) { await refreshPersistence(); return snap; }
  set({ busy: true, status: 'checking', lastTrigger: trigger });
  const count = (k: 'autoAttempts' | 'manualAttempts') => snap[k] + 1;
  const nAuto = trigger === 'manual' ? snap.autoAttempts : count('autoAttempts');
  const nManual = trigger === 'manual' ? count('manualAttempts') : snap.manualAttempts;
  let status: PersistenceStatus;
  let reason = '';
  let hint = '';
  let granted = false;
  try {
    const storage = navigator.storage;
    if (!storage?.persist) {
      status = 'unsupported';
      reason = '此环境不支持 Storage Persist API';
      hint = insecureHint() + FALLBACK_HINT;
    } else {
      // 先只读查询，避免对已授权环境重复发起可能被拒的申请
      if (storage.persisted) granted = await storage.persisted();
      if (!granted) granted = await storage.persist();
      status = granted ? 'granted' : 'denied';
      if (granted) { reason = '已授予持久存储，浏览器不会在存储压力下淘汰词库缓存'; hint = ''; }
      else { const c = deniedCopy(trigger); reason = c.reason; hint = c.hint; }
    }
  } catch (e) {
    status = 'error';
    reason = `授权接口异常：${e instanceof Error ? e.message : String(e)}`;
    hint = insecureHint() + FALLBACK_HINT;
  }
  const est = await readEstimate();
  set({
    busy: false, status, granted,
    supported: status !== 'unsupported',
    ...est,
    attempts: snap.attempts + 1,
    autoAttempts: nAuto, manualAttempts: nManual,
    lastTrigger: trigger, lastAttemptAt: Date.now(),
    reason, hint,
  });
  return snap;
}

let armed = false;
let autoStarted = false;
/** 自动策略：应用挂载时申请一次；若被拒，在首次用户交互时再静默补一次。重复调用无副作用。 */
export function autoEnsurePersistence(): void {
  if (autoStarted) return;
  autoStarted = true;
  void ensurePersistence('auto');
  if (armed) return;
  armed = true;
  const once = () => {
    remove();
    if (!getPersistenceSnapshot().granted) void ensurePersistence('first-interaction');
  };
  const remove = () => {
    window.removeEventListener('pointerdown', once);
    window.removeEventListener('keydown', once);
  };
  window.addEventListener('pointerdown', once, { passive: true });
  window.addEventListener('keydown', once);
}
