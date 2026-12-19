// QA 探针 · 关卡入场字卡（A-07 / R1）在三关首次进入时的可见时段 + introSeen 存储
// 运行：node scripts/qa/qa-intro.mjs
import { launchBrowser } from '../_browser.mjs';
import { BASE, attachErrors, tracker, writeResult, sleep } from './_lib.mjs';

const browser = await launchBrowser();
const errors = [];
const t = tracker('intro');
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
attachErrors(page, 'intro', errors);
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
await sleep(700);

// 在页面内装一个观察器：记录 #level-intro 的 is-showing 每次翻转的时刻
await page.evaluate(() => {
  window.__introLog = [];
  const el = document.getElementById('level-intro');
  let last = null;
  const t0 = performance.now();
  const iv = setInterval(() => {
    const on = el.classList.contains('is-showing');
    if (on !== last) {
      window.__introLog.push({ t: Math.round(performance.now()), on, name: document.getElementById('intro-name').textContent, chapter: document.getElementById('intro-chapter').textContent });
      last = on;
    }
  }, 20);
  window.__introStop = () => clearInterval(iv);
});

const readLog = async (label) => {
  const log = await page.evaluate(() => window.__introLog.slice());
  const seen = await page.evaluate(() => localStorage.getItem('emberfrost3d.introSeen.v1'));
  console.log(`   [${label}] intro 翻转:`, JSON.stringify(log));
  console.log(`   [${label}] introSeen:`, seen);
  return { log, seen };
};

const R = {};

// L1
await page.click('#btn-local');
await sleep(2100);
R.l1 = await readLog('L1');
t(R.l1.log.some((e) => e.on), 'L1 首次进入显示关卡字卡', R.l1.log);

// 过关 → 下一章
const forceWin = async (fire, water) => {
  await page.evaluate(
    ({ fire, water }) => {
      const st = window.__emberfrost.getState();
      for (const g of st.gems) g.collected = true;
      st.unlocked.fire = true;
      st.unlocked.water = true;
      Object.assign(st.players[0], { x: fire[0], y: fire[1], z: fire[2], vx: 0, vy: 0, vz: 0, alive: true, grounded: true, respawnTimer: 0 });
      Object.assign(st.players[1], { x: water[0], y: water[1], z: water[2], vx: 0, vy: 0, vz: 0, alive: true, grounded: true, respawnTimer: 0 });
    },
    { fire, water }
  );
  await page.waitForFunction(() => window.__emberfrost.getScreen() === 'won', null, { timeout: 6000 });
  await page.waitForSelector('#win-modal:not(.is-hidden)', { timeout: 6000 });
  await sleep(300);
};
await page.evaluate(() => { window.__introLog.length = 0; });
// 抓 who 把 is-showing 加上/摘掉（仅页面内 monkey-patch，不改源码）
await page.evaluate(() => {
  window.__introOps = [];
  if (!window.__dtnPatched) {
    window.__dtnPatched = true;
    const rec = (op, list) => {
      const st = window.__emberfrost && window.__emberfrost.getState ? window.__emberfrost.getState() : null;
      window.__introOps.push({ t: Math.round(performance.now()), op, screen: window.__emberfrost.getScreen(), simT: st ? +st.time.toFixed(2) : null, top: (new Error().stack || '').split('\n').slice(2, 5).map((x) => x.trim().replace(/http:\/\/127\.0\.0\.1:8787\/assets\/index-[A-Za-z0-9]+\.js:/, '')).join(' <- ') });
    };
    const oAdd = DOMTokenList.prototype.add;
    const oRem = DOMTokenList.prototype.remove;
    DOMTokenList.prototype.add = function (...a) {
      if (a.includes('is-showing')) rec('add', this);
      return oAdd.apply(this, a);
    };
    DOMTokenList.prototype.remove = function (...a) {
      if (a.includes('is-showing')) rec('remove', this);
      return oRem.apply(this, a);
    };
  }
});
await forceWin([-4.1, 0, -4.8], [4.1, 0, -4.8]);
await page.click('#btn-next');
await sleep(2600);
R.l2 = await readLog('L2');
R.l2.ops = await page.evaluate(() => window.__introOps.splice(0));
for (const o of R.l2.ops) console.log('   [L2 op]', JSON.stringify(o));
t(R.l2.log.some((e) => e.on), 'L2 首次进入显示关卡字卡', R.l2.log);

await page.evaluate(() => { window.__introLog.length = 0; });
await forceWin([-3.2, 1.2, -5.05], [4.0, 0, -5.05]);
await page.click('#btn-next');
await sleep(2600);
R.l3 = await readLog('L3');
t(R.l3.log.some((e) => e.on), 'L3 首次进入显示关卡字卡', R.l3.log);

// 时长：每个 on 到下一个 off 的间隔
for (const k of ['l1', 'l2', 'l3']) {
  const log = R[k].log;
  const on = log.find((e) => e.on);
  const off = log.find((e) => !e.on && e.t > (on ? on.t : 0));
  R[k].durationMs = on && off ? off.t - on.t : null;
  console.log(`   [${k}] 字卡可见时长 ≈ ${R[k].durationMs} ms（设计 1500ms）`);
}

// 重开（R）不应重播
await page.evaluate(() => { window.__introLog.length = 0; });
await page.keyboard.press('r');
await sleep(1500);
const afterR = await page.evaluate(() => window.__introLog.slice());
console.log('   R 重开后 intro 翻转:', JSON.stringify(afterR));
t(!afterR.some((e) => e.on), 'R 重开不重播字卡', afterR);

t(errors.length === 0, `console error / pageerror 0 条（实测 ${errors.length}）`, errors);
R.errors = errors;
R.summary = t.summary();
writeResult('qa-intro.json', R);
await browser.close();
console.log('QA-INTRO DONE');
