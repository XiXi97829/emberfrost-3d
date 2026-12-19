// QA 探针 · 帧率（dpr=1 / dpr=2 @1440×900）+ 画布/像素比 + 内存（rAF 采样 4s，同基线法）
// 运行：node scripts/qa/qa-perf.mjs
import { launchBrowser } from '../_browser.mjs';
import { BASE, attachErrors, tracker, writeResult, sleep } from './_lib.mjs';

const browser = await launchBrowser();
const errors = [];
const t = tracker('perf');
const result = {};

const SAMPLE = (ms) =>
  new Promise((resolve) => {
    const deltas = [];
    let start = performance.now();
    let last = start;
    function tick(now) {
      deltas.push(now - last);
      last = now;
      if (now - start < ms) requestAnimationFrame(tick);
      else {
        const sorted = deltas.slice().sort((a, b) => a - b);
        const n = sorted.length;
        const q = (p) => sorted[Math.min(n - 1, Math.max(0, Math.floor((n - 1) * p)))];
        const sum = deltas.reduce((a, b) => a + b, 0);
        resolve({
          frames: n,
          spanMs: Math.round(now - start),
          fps: +(1000 / (sum / n)).toFixed(1),
          p50: +q(0.5).toFixed(1),
          p95: +q(0.95).toFixed(1),
          max: +sorted[n - 1].toFixed(1),
          over33: deltas.filter((d) => d > 33.4).length,
          over50: deltas.filter((d) => d > 50).length,
        });
      }
    }
    requestAnimationFrame(tick);
  });

async function gamePerf(dsf, tag) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: dsf });
  const page = await ctx.newPage();
  attachErrors(page, tag, errors);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
  await sleep(500);
  await page.click('#btn-local');
  await sleep(150); // 首帧附近：看起步档位
  const early = await page.evaluate(() => {
    const r = window.__emberfrost.renderer;
    const w = r.renderer;
    return {
      pixelRatio: w.getPixelRatio(),
      canvas: [w.domElement.width, w.domElement.height],
      dprLevel: r.dprLevel,
      maxDpr: +Number(r.maxDpr).toFixed(3),
      lowTier: r.lowTier,
      devicePixelRatio: window.devicePixelRatio,
      cushion: w.getContext().drawingBufferWidth + 'x' + w.getContext().drawingBufferHeight,
    };
  });
  await sleep(1300);
  const fps = await page.evaluate(SAMPLE, 4000);
  const late = await page.evaluate(() => {
    const r = window.__emberfrost.renderer;
    const w = r.renderer;
    return { pixelRatio: w.getPixelRatio(), canvas: [w.domElement.width, w.domElement.height], dprLevel: r.dprLevel, lowTier: r.lowTier, megapixels: +(((w.domElement.width * w.domElement.height) / 1e6)).toFixed(3) };
  });
  const mem = await page.evaluate(() => {
    const info = window.__emberfrost.renderer.renderer.info;
    return { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs ? info.programs.length : null, jsHeapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
  });
  console.log(`   [${tag}] 起步:`, JSON.stringify(early));
  console.log(`   [${tag}] 4s 采样:`, JSON.stringify(fps));
  console.log(`   [${tag}] 末态:`, JSON.stringify(late), ' 内存:', JSON.stringify(mem));
  await ctx.close();
  return { early, fps, late, mem };
}

// ---------- dpr=1 ----------
const d1 = await gamePerf(1, 'dpr1');
// ---------- dpr=2 ----------
const d2 = await gamePerf(2, 'dpr2');

t(d1.fps.fps >= 53.4, `dpr=1 游戏内 fps ≥ 基线 53.4（实测 ${d1.fps.fps}，p50 ${d1.fps.p50} / p95 ${d1.fps.p95} / max ${d1.fps.max}）`, d1.fps.fps);
t(d2.fps.fps >= 30, `dpr=2 游戏内 fps ≥ 30（目标 50；实测 ${d2.fps.fps}，p50 ${d2.fps.p50} / p95 ${d2.fps.p95} / max ${d2.fps.max}）`, d2.fps.fps);
t(d2.fps.fps >= 50, `dpr=2 游戏内 fps ≥ 50（质量目标；实测 ${d2.fps.fps}）`, d2.fps.fps);
t(d2.fps.p95 <= 33, `dpr=2 p95 帧 ≤ 33ms（实测 ${d2.fps.p95}ms）`, d2.fps.p95);
t(d2.early.pixelRatio === 1 && d2.early.canvas[0] === 1440 && d2.early.canvas[1] === 900, `dpr=2 首帧按 A-11 从 1.0 起步（pixelRatio ${d2.early.pixelRatio}，画布 ${d2.early.canvas.join('×')}）`, d2.early);
t(d2.early.lowTier === true, 'dpr=2 走动画低档位（lowTier=true，静态判据 devicePixelRatio≥1.5）', d2.early.lowTier);
t(d1.early.lowTier === false, 'dpr=1 走动画高档位（lowTier=false）', d1.early.lowTier);
t(d2.late.canvas[0] * d2.late.canvas[1] <= 2.05e6 + 1440, `dpr=2 画布像素不超过 2.05M 护栏（实测 ${d2.late.megapixels}M px，${d2.late.canvas.join('×')}）`, d2.late.megapixels);
result.dpr1 = d1;
result.dpr2 = d2;

// ---------- 内存：6 次 R + 4 次 暂停→菜单→再进 ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  attachErrors(page, 'mem', errors);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
  await sleep(400);
  const read = () =>
    page.evaluate(() => {
      const info = window.__emberfrost.renderer.renderer.info;
      return { geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs ? info.programs.length : null, jsHeapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
    });
  await page.click('#btn-local');
  await sleep(1200);
  const m0 = await read();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('r');
    await sleep(650);
  }
  const m1 = await read();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Escape');
    await sleep(350);
    await page.click('#btn-pause-menu');
    await sleep(500);
    await page.click('#btn-local');
    await sleep(800);
  }
  const m2 = await read();
  const scene = await page.evaluate(() => {
    const s = window.__emberfrost.renderer.scene;
    let objs = 0;
    s.traverse(() => objs++);
    return { sceneObjects: objs };
  });
  console.log('   内存 首次进游戏:', JSON.stringify(m0), ' 6×R:', JSON.stringify(m1), ' 4×暂停往返:', JSON.stringify(m2), scene);
  t(m2.geometries <= m0.geometries && m2.textures <= m0.textures && (m2.programs ?? 0) <= (m0.programs ?? 0), `6×R + 4×往返后 geometries/textures/programs 不高于首次（${m0.geometries}/${m0.textures}/${m0.programs} → ${m2.geometries}/${m2.textures}/${m2.programs}）`, { m0, m1, m2 });
  result.memory = { m0, m1, m2, scene };
  await ctx.close();
}

t(errors.length === 0, `性能探针过程 console error / pageerror 0 条（实测 ${errors.length}）`, errors);
result.errors = errors;
result.summary = t.summary();
writeResult('qa-perf.json', result);
await browser.close();
console.log('QA-PERF DONE');
