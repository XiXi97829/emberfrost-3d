// QA 探针 · 冷启动 / 热 reload / 暖进程首帧 / 首屏请求（只读）
// 运行：node scripts/qa/qa-boot.mjs
// 说明：冷启动跑两次——① 洁净计时（不截图，避免截图阻塞主线程污染耗时）；② 抓拍运行（在进度期截图，耗时不作准）。
import { launchBrowser } from '../_browser.mjs';
import { BASE, snap, attachErrors, tracker, writeResult, sleep } from './_lib.mjs';

const errors = [];
const t = tracker('boot');
const result = {};

const BOOT_SAMPLER = () => {
  window.__bootLog = [];
  const iv = setInterval(() => {
    const st = document.getElementById('boot-stage');
    const fill = document.getElementById('boot-bar-fill');
    const boot = document.getElementById('boot');
    const rec = {
      t: Math.round(performance.now()),
      stage: st ? st.textContent.trim() : '',
      w: fill ? fill.style.width : '',
      done: !!(boot && boot.classList.contains('is-done')),
    };
    const last = window.__bootLog[window.__bootLog.length - 1];
    if (!last || last.stage !== rec.stage || last.w !== rec.w || last.done !== rec.done) window.__bootLog.push(rec);
    if (rec.done) clearInterval(iv);
  }, 16);
};

const PAINT = () => {
  const p = performance.getEntriesByType('paint');
  const get = (n) => {
    const x = p.find((e) => e.name === n);
    return x ? Math.round(x.startTime) : null;
  };
  const nav = performance.getEntriesByType('navigation')[0];
  return { fcp: get('first-contentful-paint'), fp: get('first-paint'), loadEvent: nav ? Math.round(nav.loadEventEnd) : null, dcl: nav ? Math.round(nav.domContentLoadedEventEnd) : null };
};

async function coldRun({ withShot = false } = {}) {
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  attachErrors(page, withShot ? 'cold-shot' : 'cold', errors);
  const reqs = [];
  const failed = [];
  page.on('request', (r) => reqs.push(r.url()));
  page.on('requestfailed', (r) => failed.push(r.url() + ' ' + (r.failure()?.errorText || '')));
  await page.addInitScript(BOOT_SAMPLER);
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'load' });
  const loadMs = Date.now() - t0;
  let shotInfo = null;
  if (withShot) {
    try {
      await page.waitForFunction(
        () => {
          const s = document.getElementById('boot-stage');
          return s && /点亮灯火|搭建神庙/.test(s.textContent) && !document.getElementById('boot').classList.contains('is-done');
        },
        null,
        { timeout: 8000, polling: 16 }
      );
      const before = await page.evaluate(() => ({ stage: document.getElementById('boot-stage')?.textContent.trim(), w: document.getElementById('boot-bar-fill')?.style.width, t: Math.round(performance.now()), done: document.getElementById('boot').classList.contains('is-done') }));
      await snap(page, 'qa-after-boot-progress-1440.png');
      const after = await page.evaluate(() => ({ stage: document.getElementById('boot-stage')?.textContent.trim(), w: document.getElementById('boot-bar-fill')?.style.width, done: document.getElementById('boot').classList.contains('is-done'), t: Math.round(performance.now()) }));
      shotInfo = { before, after };
    } catch (e) {
      shotInfo = { error: e.message };
    }
  }
  let isDoneMs = null;
  let reloadMs = null;
  let freeAt = null;
  let doneClassAt = null;
  if (!withShot) {
    await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
    isDoneMs = Date.now() - t0;
    freeAt = await page.evaluate(() => Math.round(performance.now()));
    const logNow = await page.evaluate(() => window.__bootLog || []);
    const d = logNow.find((r) => r.done);
    doneClassAt = d ? d.t : null;
    await sleep(200);
    // 同页热 reload
    const t1 = Date.now();
    await page.reload({ waitUntil: 'load' });
    await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
    reloadMs = Date.now() - t1;
  } else {
    await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
    isDoneMs = Date.now() - t0;
  }
  const log = await page.evaluate(() => window.__bootLog || []);
  const paint = await page.evaluate(PAINT);
  const apiReady = await page.evaluate(() => !!(window.__emberfrost && window.__emberfrost.renderer));
  await ctx.close();
  await browser.close();
  return { loadMs, isDoneMs, reloadMs, freeAt, doneClassAt, log, paint, reqs, failed, shotInfo, apiReady };
}

// ---------- ① 洁净冷启动（跑两次看波动） ----------
const cold = await coldRun();
const cold2 = await coldRun();
const stages = cold.log.filter((r) => r.stage);
const distinct = [...new Set(stages.map((s) => s.stage))];
for (const [tag, run] of [['cold#1', cold], ['cold#2', cold2]]) {
  console.log(`   ${tag} 时间线:`, JSON.stringify(run.log));
  console.log(`   ${tag} paint:`, JSON.stringify(run.paint), ` load(ms): ${run.loadMs} is-done(class 生效): ${run.doneClassAt}ms 主线程空闲(可交互): ${run.freeAt}ms waitForSelector: ${run.isDoneMs}ms reload: ${run.reloadMs}ms`);
}
console.log('   请求:', JSON.stringify(cold.reqs.slice(0, 3)));
const external = cold.reqs.slice(0, 3).filter((u) => !u.startsWith('http://127.0.0.1:8787/'));

t(stages.length >= 3 && distinct.length >= 3, `启动期阶段文案连续可见（${distinct.length} 个阶段：${distinct.join(' → ')}）`);
t(cold.log.some((r) => r.w && r.w !== '4%' && !r.done), '进度条在就绪前已推进（非静态文字）');
t(cold.freeAt <= 2500, `冷启动 #boot.is-done → 主线程空闲(可交互) ≤2500ms（实测 ${cold.doneClassAt}ms 置 is-done / ${cold.freeAt}ms 可交互；第二次 ${cold2.doneClassAt}/${cold2.freeAt}ms）`, [cold.freeAt, cold2.freeAt]);
t(cold.paint.fcp !== null && cold.paint.fcp <= 2500, `首次内容绘制 FCP ≤2500ms（实测 ${cold.paint.fcp}ms，基线 5904ms）`, cold.paint.fcp);
t(external.length === 0, `首次加载外部请求 0 条（同源 ${cold.reqs.length} 条）`, external);
t(cold.failed.length === 0, '失败请求 0 条', cold.failed);
t(cold.apiReady, '#boot.is-done 之后 window.__emberfrost 可用');
t(cold.reloadMs !== null && cold.reloadMs <= 1200, `热 reload 首帧 ≤1200ms（实测 ${cold.reloadMs}ms）`, cold.reloadMs);

// ---------- ② 抓拍运行（进度期截图） ----------
const shotRun = await coldRun({ withShot: true });
console.log('   抓拍运行 时间线(受截图阻塞，耗时不作准):', JSON.stringify(shotRun.log));
console.log('   抓拍时段:', JSON.stringify(shotRun.shotInfo));
t(!!shotRun.shotInfo?.before && shotRun.shotInfo.before.done === false && shotRun.shotInfo.before.w === '78%', `进度期抓拍时刻遮罩可见且进度条 78%（${shotRun.shotInfo?.before?.stage}；截图耗时 ${shotRun.shotInfo.after.t - shotRun.shotInfo.before.t}ms 导致结束态已变）`, shotRun.shotInfo?.before);

// ---------- ③ 暖进程第二个 context ----------
{
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p1 = await ctx.newPage();
  await p1.goto(BASE, { waitUntil: 'load' });
  await p1.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const p2 = await ctx2.newPage();
  const t2 = Date.now();
  await p2.goto(BASE, { waitUntil: 'load' });
  await p2.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
  const warm2Ms = Date.now() - t2;
  console.log('   第二个 context（进程热）→ is-done:', warm2Ms, 'ms');
  result.warm2 = { warm2Ms };
  t(warm2Ms <= 3500, `暖进程第二 context → is-done ≤3500ms（实测 ${warm2Ms}ms，基线 3384ms）`, warm2Ms);
  await browser.close();
}

t(errors.length === 0, `启动过程 console error / pageerror 0 条（实测 ${errors.length}）`, errors);
result.cold = cold;
result.cold2 = cold2;
result.shotRun = shotRun;
result.errors = errors;
result.summary = t.summary();
writeResult('qa-boot.json', result);
console.log('QA-BOOT DONE');
