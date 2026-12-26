/**
 * 飞花令综合验证（真 Chrome + Playwright，无头）。
 * 用法：先 npm run build，再 `python3 -m http.server -d dist 8943`，
 *       `node docs/verify.mjs [baseURL]`。
 * 依赖 /opt/yb/runtimes/node/24/lib/node_modules/playwright（沙盒内置，非工程依赖）。
 */
// 优先本机 playwright；沙盒环境回退到内置路径（脚本可在仓库外复跑）
let chromium;
try { ({ chromium } = await import('playwright')); }
catch { ({ chromium } = await import('/opt/yb/runtimes/node/24/lib/node_modules/playwright/index.mjs')); }

const URL = process.argv[2] || 'http://127.0.0.1:8943/';
const b = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader'],
});
const checks = [];
const ck = (n, ok, d = '') => checks.push({ n, ok: !!ok, detail: String(d) });

async function newPage(opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, ...opts });
  const p = await ctx.newPage();
  const errs = [], http = [], fails = [];
  p.on('pageerror', e => errs.push(String(e)));
  p.on('response', r => { if (r.status() >= 400) http.push(r.status() + ' ' + r.url()); });
  p.on('requestfailed', r => fails.push(r.url() + ' ' + (r.failure()?.errorText || '')));
  if (opts.persist !== undefined || opts.noPersist) {
    await p.addInitScript(({ persist, noPersist }) => {
      const s = navigator.storage;
      if (!s) return;
      try {
        Object.defineProperty(s, 'persisted', { configurable: true, value: async () => false });
        if (noPersist) Object.defineProperty(s, 'persist', { configurable: true, value: undefined });
        else Object.defineProperty(s, 'persist', { configurable: true, value: async () => persist });
      } catch { /* 某些实现只读，忽略 */ }
    }, { persist: !!opts.persist, noPersist: !!opts.noPersist });
  }
  await p.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForTimeout(700);
  return { ctx, p, errs, http, fails };
}
const badge = p => p.locator('.cache-badge');
const attr = async (p, name) => badge(p).getAttribute(`data-${name}`);
const btn = (p, act) => p.locator(`[data-act="${act}"]`).first();

// ── A. 基础与产物 ─────────────────────────────────────────
{
  const { ctx, p, errs, http, fails } = await newPage();
  ck('页面标题', (await p.title()).includes('曲水流觞'), await p.title());
  ck('顶栏 3 个导航', await p.locator('.top-bar-links a').count() === 3);
  ck('大厅渲染', (await p.locator('.lobby').count()) === 1);
  ck('缓存面板存在', await badge(p).count() === 1);
  ck('面板含持久化状态属性', (await attr(p, 'persist-status')) !== null, await attr(p, 'persist-status'));
  ck('meta 分片可访问', (await p.evaluate(async () => (await fetch('data/meta.json')).status)) === 200);
  ck('首页零 pageerror', errs.length === 0, errs.slice(0, 2).join(' | '));
  ck('首页零本地 HTTP>=400', http.length === 0, http.slice(0, 2).join(' | '));
  ck('首页零请求失败', fails.length === 0, fails.slice(0, 2).join(' | '));
  for (const w of [375, 768, 1280]) {
    await p.setViewportSize({ width: w, height: 800 }); await p.waitForTimeout(250);
    ck(w + 'px 零横向溢出', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2),
      await p.evaluate(() => document.documentElement.scrollWidth + '/' + innerWidth));
  }
  await ctx.close();
}

// ── B. 自动授权失败 → 手动按钮（用户报告的设备场景） ────────
{
  const { ctx, p, errs } = await newPage({ persist: false });
  await p.waitForTimeout(600);
  const status = await attr(p, 'persist-status');
  ck('模拟自动申请未成功 → denied', status === 'denied', status);
  ck('徽章显示「未授予」', (await badge(p).innerText()).includes('未授予'));
  ck('暴露手动申请按钮', await btn(p, 'persist-request').count() === 1);
  ck('按钮文案为申请持久存储', (await btn(p, 'persist-request').innerText()).includes('申请持久存储'));
  ck('给出可读原因', (await p.locator('[data-role="persist-reason"]').innerText()).includes('自动申请未获授权'));
  ck('给出不影响游玩的建议', (await p.locator('[data-role="persist-hint"]').innerText()).includes('不影响游玩'));
  ck('刷新状态按钮存在', await btn(p, 'persist-refresh').count() === 1);
  ck('预热词库按钮存在', await btn(p, 'cache-prewarm').count() === 1);

  // 首次交互补申请（autoEnsurePersistence 的用户手势补一次）
  await p.locator('.top-bar-title').click(); await p.waitForTimeout(500);
  const auto = Number(await attr(p, 'persist-attempts'));
  ck('首次交互后自动补申请', auto >= 2, 'attempts=' + auto);

  await btn(p, 'persist-request').click(); await p.waitForTimeout(600);
  ck('手动点击后 manualAttempts=1', await attr(p, 'persist-manual') === '1', await attr(p, 'persist-manual'));
  ck('手动失败仍为 denied', await attr(p, 'persist-status') === 'denied');
  ck('按钮变为重试申请', (await btn(p, 'persist-request').innerText()).includes('重试申请'));
  ck('手动失败给出下一步建议', (await p.locator('[data-role="persist-hint"]').innerText()).includes('添加到主屏幕'));
  ck('拒绝分支零 pageerror', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

// ── C. 手动重试成功 / 不支持分支 ──────────────────────────
{
  const { ctx, p } = await newPage({ persist: true });
  await p.waitForTimeout(600);
  ck('授权成功 → granted', await attr(p, 'persist-status') === 'granted', await attr(p, 'persist-status'));
  ck('徽章显示已授予', (await badge(p).innerText()).includes('已授予'));
  ck('已授予不再显示申请按钮', await btn(p, 'persist-request').count() === 0);
  ck('已授予不显示失败原因', await p.locator('[data-role="persist-reason"]').count() === 0);
  ck('刷新状态按钮仍在', await btn(p, 'persist-refresh').count() === 1);
  await ctx.close();

  const { ctx: c2, p: p2 } = await newPage({ noPersist: true });
  await p2.waitForTimeout(600);
  ck('不支持 API → unsupported', await attr(p2, 'persist-status') === 'unsupported', await attr(p2, 'persist-status'));
  ck('不支持时不显示申请按钮', await btn(p2, 'persist-request').count() === 0);
  ck('不支持时给出说明', (await p2.locator('[data-role="persist-reason"]').innerText()).includes('不支持'));
  await c2.close();
}

// ── D. 外观页：实验田组件口径 ─────────────────────────────
{
  const { ctx, p, errs } = await newPage();
  await p.goto(URL + '#/appearance', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(700);
  ck('外观页渲染', await p.locator('.appearance-panel').count() === 1);
  ck('两个实验田滑块 role=slider', await p.locator('.appearance-panel [role="slider"]').count() === 2,
    await p.locator('.appearance-panel [role="slider"]').count());
  ck('零原生 range 残留', await p.locator('.appearance-panel input[type="range"]').count() === 0);
  ck('滑块带 aria-label', (await p.locator('.appearance-panel [role="slider"]').first().getAttribute('aria-label')) === '压暗');
  // 关键：确认是实验田「竖柄」而非浏览器默认圆点（4dp 宽 / compact-xs 32px 高）
  const handles = await p.locator('.appearance-panel [role="slider"]').evaluateAll(
    els => els.map(el => {
      const h = el.querySelector('div.z-30');
      if (!h) return null;
      const cs = getComputedStyle(h);
      return { w: parseFloat(cs.width), h: parseFloat(cs.height), radius: cs.borderRadius, bg: cs.backgroundColor };
    }));
  ck('两个滑块均为竖柄 DOM', handles.length === 2 && handles.every(h => h !== null), JSON.stringify(handles));
  ck('竖柄宽 4px（非默认圆点）', handles.every(h => h && h.w > 0 && h.w <= 6), JSON.stringify(handles.map(h => h?.w)));
  ck('竖柄高 32px（compact-xs 真值）', handles.every(h => h && h.h >= 30 && h.h <= 36), JSON.stringify(handles.map(h => h?.h)));
  ck('竖柄取主题角色色', handles.every(h => h && h.bg.startsWith('rgb')),
    JSON.stringify(handles.map(h => h?.bg)));
  // 6dp 断隙：activeTrack 右端与 inactiveTrack 左端分离
  const gap = await p.locator('.appearance-panel [role="slider"]').first().evaluate(el => {
    const a = el.children[0], i = el.children[1];
    const ar = a.getBoundingClientRect(), ir = i.getBoundingClientRect();
    return +(ir.left - ar.right).toFixed(2);
  });
  // 母版真值：4dp 柄宽 + 双侧各 6dp leading space = 16px 总断隙
  ck('轨道断隙为实验田真值 16px', gap >= 14 && gap <= 18, 'gap=' + gap);
  ck('10 套色彩方案', await p.locator('.mode-chip[role="radio"]').count() === 10,
    await p.locator('.mode-chip[role="radio"]').count());
  ck('两个实验田表达性开关', await p.locator('.appearance-panel [role="switch"]').count() === 2);
  // 键盘改变压暗值
  const dimRow = p.locator('[data-act="dim"]');
  const before = await dimRow.getAttribute('data-dim');
  await p.locator('.appearance-panel [role="slider"]').first().focus();
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(300);
  const after = await dimRow.getAttribute('data-dim');
  ck('滑块键盘改变压暗值', before !== after, `${before} -> ${after}`);
  // 切换方案
  const roleBefore = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3-tertiary'));
  await p.locator('.mode-chip[data-act="variant-vibrant"]').click(); await p.waitForTimeout(400);
  ck('切换方案写入 data-variant', await p.locator('.appearance-panel').getAttribute('data-variant') === 'vibrant');
  const roleAfter = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--m3-tertiary'));
  // primary 在部分方案间保持同 tone40 不变，真实差异落在 tertiary / secondary-container
  ck('角色色随方案改变（tertiary）', roleBefore !== roleAfter, `${roleBefore} -> ${roleAfter}`);
  // 上传壁纸取色
  const fi = p.locator('[data-act="wallpaper-input"]');
  // 内存生成一张纯色测试图，不依赖本机素材路径
  const PNG_1x1 = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64');
  await fi.setInputFiles({ name: 'seed-test.png', mimeType: 'image/png', buffer: PNG_1x1 });
  await p.waitForTimeout(2500);
  ck('上传后出现取色候选', await p.locator('.seed-dot-wrap').count() >= 1, await p.locator('.seed-dot-wrap').count());
  ck('候选写入 data-seed', (await p.locator('.appearance-panel').getAttribute('data-seed'))?.startsWith('#') === true,
    await p.locator('.appearance-panel').getAttribute('data-seed'));
  ck('壁纸背景层就位', await p.locator('.app-backdrop').count() === 1);
  ck('外观流程零 pageerror', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

// ── E. 预热词库 ───────────────────────────────────────────
{
  const { ctx, p, errs } = await newPage();
  await btn(p, 'cache-prewarm').click();
  await p.waitForTimeout(900);
  const progress = await p.locator('[data-role="prewarm-progress"]').count();
  ck('预热显示进度条', progress === 1, 'progress=' + progress);
  let done = false;
  for (let i = 0; i < 90; i++) {
    await p.waitForTimeout(1000);
    if (await p.locator('[data-role="prewarm-result"]').count()) { done = true; break; }
  }
  ck('预热完成并给出结果', done, done ? await p.locator('[data-role="prewarm-result"]').innerText() : '超时');
  if (done) ck('预热结果含分片与句数', /令字分片/.test(await p.locator('[data-role="prewarm-result"]').innerText()));
  ck('预热零 pageerror', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

// ── F. 词库页 ─────────────────────────────────────────────
{
  const { ctx, p, errs } = await newPage();
  await p.goto(URL + '#/library', { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(2500);
  const n = await p.locator('.token-card').count();
  ck('词库页 24 个令字卡', n === 24, 'cards=' + n);
  const txt = await p.locator('main').innerText();
  ck('词库页显示真实句数', /\d{4,}/.test(txt), txt.slice(0, 100).replace(/\n/g, ' '));
  ck('词库页零 pageerror', errs.length === 0, errs.slice(0, 2).join(' | '));
  await ctx.close();
}

await b.close();
const f = checks.filter(c => !c.ok);
console.log(`\n飞花令 · 综合验证 ${checks.length - f.length}/${checks.length} PASSED`);
if (f.length) console.log(JSON.stringify(f, null, 2));
else console.log(checks.map(c => '  ✓ ' + c.n + (c.detail ? '  ' + c.detail.slice(0, 90) : '')).join('\n'));
