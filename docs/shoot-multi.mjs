/**
 * 曲水流觞 · 飞花令 多视角实拍（真 Chrome + Playwright + 真组件/真主题/真词库数据）。
 *
 * 口径：沙盒出网对公共 MQTT 中继 403，本机 WebRTC 数据通道未建立，
 * 故房间状态经页面自带只读调试接口 __fhlDebug 注入（profile.getAll / shared.set），
 * UI 仍由原 React 组件按状态真实渲染，不是画出来的假页面。
 *
 * 前置：python3 -m http.server -d dist 8943
 * 用法：node docs/shoot-multi.mjs
 */
let chromium;
try { ({ chromium } = await import('playwright')); }
catch { ({ chromium } = await import('/opt/yb/runtimes/node/24/lib/node_modules/playwright/index.mjs')); }

const BASE = 'http://127.0.0.1:8943/';
const OUT = new URL('.', import.meta.url).pathname;
const RELAY = JSON.stringify({ urls: ['ws://127.0.0.1:8884/mqtt'], redundancy: 1 });
const log = (...a) => console.log(...a);
const shot = async (p, name) => { await p.screenshot({ path: OUT + name, fullPage: true }); log('  📷', name); };

const b = await chromium.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader',
    '--disable-features=WebRtcHideLocalIpsWithMdns', '--allow-loopback-in-peer-connection'],
});

async function newPlayer(tag) {
  const ctx = await b.newContext({ viewport: { width: 1180, height: 900 }, locale: 'zh-CN' });
  await ctx.addInitScript((relay) => {
    try { localStorage.setItem('fhl.relay', relay); } catch { /* about:blank */ }
  }, RELAY);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(String(e)));
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForTimeout(600);
  return { tag, ctx, p, errs };
}

/** 注入成员快照 + 共享状态快照，返回本端 selfId。 */
async function inject(P, { members, state }) {
  return P.p.evaluate(async ({ members, state }) => {
    const d = window.__fhlDebug;
    if (!d) throw new Error('__fhlDebug 未就绪');
    const selfId = d.self.userId;
    const fake = { ...members };
    // 保证本端在快照里
    if (!fake[selfId]) fake[selfId] = { name: '访客', team: 'A', ready: false };
    Object.defineProperty(d.profile, 'getAll', { value: () => fake, configurable: true });
    await d.profile.set(fake[selfId]);          // 触发 onChange → setProfiles
    if (state) await d.shared.set({ ...state }); // 触发 shared.onChange → setState
    return selfId;
  }, { members, state });
}

const A = await newPlayer('房主');
const B = await newPlayer('加入者');
const C = await newPlayer('小孩');
const D = await newPlayer('长辈');

// ── 1. 大厅 ─────────────────────────────────────────────
await shot(A.p, 'shot-01-大厅-房主创建前.png');
await A.p.locator('input[placeholder="你的名字"]').first().fill('爷爷');
await A.p.locator('[data-act="create"]').click();
await A.p.waitForTimeout(1600);
const code = await A.p.locator('.room-code').getAttribute('data-room-code');
log('房号', code);
if (!code) throw new Error('未拿到房号');

for (const P of [B, C, D]) {
  await P.p.locator('input[placeholder="A3F9KQ"]').fill(code);
  await P.p.locator('[data-act="join"]').click();
  await P.p.waitForTimeout(1400);
}

const selfA = await A.p.evaluate(() => window.__fhlDebug?.self?.userId);
const selfB = await B.p.evaluate(() => window.__fhlDebug?.self?.userId);
const selfC = await C.p.evaluate(() => window.__fhlDebug?.self?.userId);
const selfD = await D.p.evaluate(() => window.__fhlDebug?.self?.userId);
log('selfIds', { selfA, selfB, selfC, selfD });

const MEMBERS = {
  [selfA]: { name: '爷爷', team: 'A', ready: true },
  [selfB]: { name: '小满', team: 'A', ready: true },
  [selfC]: { name: '阿团', team: 'B', ready: true },
  [selfD]: { name: '姑姑', team: 'B', ready: true },
};
const WAITING = {
  code, hostId: selfA, mode: '3v3', phase: 'waiting', token: '', round: 0,
  usedLines: [], scores: { A: 0, B: 0 }, result: null, turn: null,
};

// ── 2. 等待房：房主视角 / 加入者视角 ─────────────────────
await inject(A, { members: MEMBERS, state: WAITING });
await inject(B, { members: MEMBERS, state: WAITING });
await A.p.waitForTimeout(700); await B.p.waitForTimeout(700);
log('房主成员', await A.p.locator('.member-row').count(), '开局按钮', await A.p.locator('[data-act="host-start"]').count());
log('加入者成员', await B.p.locator('.member-row').count(), '开局按钮', await B.p.locator('[data-act="host-start"]').count());
await shot(A.p, 'shot-02-等待房-房主视角.png');
await shot(B.p, 'shot-03-等待房-加入者视角.png');

// ── 3. 对局：令字「春」，两句真诗，比分 2:1 ─────────────
const fs = await import('node:fs/promises');
const rows = JSON.parse(await fs.readFile('dist/data/tokens/春.json', 'utf8'));
const lines = rows.filter(r => r[0].length >= 5 && r[0].length <= 9).slice(0, 2).map(r => r[0]);
log('令字诗句', lines);
const PLAYING = {
  ...WAITING, phase: 'playing', token: '春', round: 2,
  usedLines: lines, scores: { A: 2, B: 1 },
  turn: { userId: selfB, team: 'A', deadline: Date.now() + 52000 },
};
await inject(A, { members: MEMBERS, state: PLAYING });
await inject(B, { members: MEMBERS, state: PLAYING });
await A.p.waitForTimeout(800); await B.p.waitForTimeout(800);
log('phase A/B', await A.p.locator('section[data-phase]').getAttribute('data-phase'),
  await B.p.locator('section[data-phase]').getAttribute('data-phase'));
await shot(A.p, 'shot-04-对局-房主视角.png');
await shot(B.p, 'shot-05-对局-轮到自己.png');
log('B 提交区提示', (await B.p.locator('.field').first().innerText()).slice(0, 60).replace(/\n/g, ' '));

// 点开原篇（真读 dist/data/works）
await B.p.locator('[data-used-line]').first().click();
await B.p.waitForTimeout(1300);
log('原篇卡片', await B.p.locator('[data-full-work]').count());
await shot(B.p, 'shot-06-对局-点开原篇.png');

// ── 4. 结算视图 ─────────────────────────────────────────
await inject(C, { members: MEMBERS, state: { ...PLAYING, phase: 'over', result: 'A 队胜 · 共出 12 句', turn: null } });
await C.p.waitForTimeout(600);
await shot(C.p, 'shot-07-对局-结算.png');

// ── 5. 词库 / 说明 / 外观 / 移动端 ───────────────────────
await D.p.goto(BASE + '#/library', { waitUntil: 'domcontentloaded' }); await D.p.waitForTimeout(2200);
await shot(D.p, 'shot-08-令字词库.png');
await D.p.locator('.token-card').first().click(); await D.p.waitForTimeout(1300);
await shot(D.p, 'shot-09-词库-选中令字.png');

await C.p.goto(BASE + '#/rules', { waitUntil: 'domcontentloaded' }); await C.p.waitForTimeout(600);
await shot(C.p, 'shot-10-玩法说明.png');

await D.p.goto(BASE + '#/appearance', { waitUntil: 'domcontentloaded' }); await D.p.waitForTimeout(700);
await D.p.locator('[role="switch"]').last().click(); await D.p.waitForTimeout(500);
await shot(D.p, 'shot-11-外观-深色.png');

await B.p.setViewportSize({ width: 390, height: 844 });
await B.p.goto(BASE, { waitUntil: 'domcontentloaded' }); await B.p.waitForTimeout(700);
await shot(B.p, 'shot-12-移动端大厅.png');

log('\n=== pageerror ===');
for (const P of [A, B, C, D]) log(P.tag, P.errs.length, P.errs.slice(0, 2).join(' | '));
await b.close();
