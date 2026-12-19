// 打磨轮自测审计（只读探针）：冷启动进度、DPR/帧率、音频读数、GD-02 流程、800×600 布局、打磨后截图。
// 用法：BASE_URL=http://127.0.0.1:8787/ node scripts/polish-audit.mjs
import { launchBrowser } from './_browser.mjs';
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787/';
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });
const only = process.env.AUDIT_ONLY || '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(cond, msg, extra = '') {
  if (cond) console.log('ok -', msg, extra);
  else {
    failures++;
    console.log('FAIL -', msg, extra);
  }
}

function attachErrors(page, tag, errors) {
  page.on('pageerror', (e) => {
    errors.push(`${tag}: ${e.message}`);
    console.log(`[${tag} pageerror]`, e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(`${tag}: ${m.text()}`);
      console.log(`[${tag} console.error]`, m.text());
    }
  });
}

async function sampleFps(page, ms = 4000) {
  const times = await page.evaluate(
    (ms) =>
      new Promise((resolve) => {
        const arr = [];
        let last = performance.now();
        const start = last;
        function tick(now) {
          arr.push(now - last);
          last = now;
          if (now - start < ms) requestAnimationFrame(tick);
          else resolve(arr);
        }
        requestAnimationFrame(tick);
      }),
    ms
  );
  const sorted = [...times].sort((a, b) => a - b);
  const sum = times.reduce((a, b) => a + b, 0);
  const pct = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
  return {
    frames: times.length,
    fps: +(1000 / (sum / times.length)).toFixed(1),
    p50: +pct(0.5).toFixed(1),
    p95: +pct(0.95).toFixed(1),
    max: +sorted[sorted.length - 1].toFixed(1),
  };
}

const gfxInfo = (page) =>
  page.evaluate(() => {
    const r = window.__emberfrost.renderer;
    return {
      dpr: window.devicePixelRatio,
      pixelRatio: +r.renderer.getPixelRatio().toFixed(3),
      canvasW: r.canvas.width,
      canvasH: r.canvas.height,
      px: +(r.canvas.width * r.canvas.height).toFixed(0),
      bloom: r.bloomPass.enabled ? +r.bloomPass.strength.toFixed(2) : 'off',
      vfxTier: r.vfxTier,
      lowTier: r.lowTier,
      motes: r.motes.active,
      motesOpacity: +r.motes.material.opacity.toFixed(2),
    };
  });

const forceWin = async (page, fire, water) => {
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
};

// ---------------------------------------------------------------------------
// A-01 / A-08 投影探针（只读）：角色屏幕包围盒、UI 矩形、月亮锚点、截图像素亮度
// ---------------------------------------------------------------------------
const overlaps = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

/** 可见 UI 元素的 DOM 矩形（CSS px）。 */
const uiRects = (page, selectors) =>
  page.evaluate((selectors) => {
    const out = {};
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 1 || b.height < 1) continue;
      if (getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).display === 'none') continue;
      out[sel] = { x0: +b.left.toFixed(1), y0: +b.top.toFixed(1), x1: +b.right.toFixed(1), y1: +b.bottom.toFixed(1) };
    }
    return out;
  }, selectors);

/**
 * 两角色身体（rig，不含脚下光斑/护盾/水下轮廓）的世界 AABB → 屏幕包围盒。
 * sweep=true 时按 attract 机位（renderer.attractPoseAt）扫完整个 ±0.16rad 摆动周期，返回包络。
 */
const charScreenBoxes = (page, sweep) =>
  page.evaluate((sweep) => {
    const r = window.__emberfrost.renderer;
    const cam = r.camera;
    const W = innerWidth;
    const H = innerHeight;
    const V3 = cam.position.constructor;
    const worldBox = (rig) => {
      r.scene.updateMatrixWorld(true);
      const min = [1e9, 1e9, 1e9];
      const max = [-1e9, -1e9, -1e9];
      rig.traverse((o) => {
        if (!o.geometry) return;
        o.geometry.computeBoundingBox();
        const bb = o.geometry.boundingBox;
        for (let i = 0; i < 8; i++) {
          const v = new V3(i & 1 ? bb.max.x : bb.min.x, i & 2 ? bb.max.y : bb.min.y, i & 4 ? bb.max.z : bb.min.z).applyMatrix4(o.matrixWorld);
          min[0] = Math.min(min[0], v.x); min[1] = Math.min(min[1], v.y); min[2] = Math.min(min[2], v.z);
          max[0] = Math.max(max[0], v.x); max[1] = Math.max(max[1], v.y); max[2] = Math.max(max[2], v.z);
        }
      });
      return { min, max };
    };
    const project = (bb) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (let i = 0; i < 8; i++) {
        const v = new V3(i & 1 ? bb.max[0] : bb.min[0], i & 2 ? bb.max[1] : bb.min[1], i & 4 ? bb.max[2] : bb.min[2]).project(cam);
        const sx = ((v.x + 1) / 2) * W;
        const sy = ((1 - v.y) / 2) * H;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      return { x0, y0, x1, y1 };
    };
    const boxes = [worldBox(r.chars[0].rig), worldBox(r.chars[1].rig)];
    const live = boxes.map(project);
    let env = null;
    if (sweep) {
      env = boxes.map(() => ({ x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }));
      // a 周期 57.1s、dist 周期 37.0s → 取 240s、步长 0.5s（含两端极值组合）
      for (let t = 0; t <= 240; t += 0.5) {
        const pose = r.attractPoseAt(t);
        cam.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
        cam.lookAt(new V3(pose.look[0], pose.look[1], pose.look[2]));
        cam.updateMatrixWorld(true);
        for (let i = 0; i < boxes.length; i++) {
          const s = project(boxes[i]);
          env[i].x0 = Math.min(env[i].x0, s.x0);
          env[i].y0 = Math.min(env[i].y0, s.y0);
          env[i].x1 = Math.max(env[i].x1, s.x1);
          env[i].y1 = Math.max(env[i].y1, s.y1);
        }
      }
    }
    const fix = (b) => ({ x0: +b.x0.toFixed(1), y0: +b.y0.toFixed(1), x1: +b.x1.toFixed(1), y1: +b.y1.toFixed(1) });
    return { live: live.map(fix), env: env ? env.map(fix) : null };
  }, sweep);

/** A-08：月亮屏幕锚点 / 月盘直径（占屏高比例）——直接读 renderer.moon 与相机投影。 */
const moonProbe = (page) =>
  page.evaluate(() => {
    const r = window.__emberfrost.renderer;
    const cam = r.camera;
    const W = innerWidth;
    const H = innerHeight;
    const moon = r.moon;
    const ndc = moon.position.clone().project(cam);
    // 透视缩放按「相机空间深度」而不是欧氏距离（月亮在视野右上角，二者差了 ~7%）
    const dist = -moon.position.clone().applyMatrix4(cam.matrixWorldInverse).z;
    const discWorld = moon.scale.x * ((98 * 2) / 512); // 月盘直径 = sprite 边长 × (2×98/512)
    const halfPx = ((discWorld / 2 / dist) / (2 * Math.tan((cam.fov * Math.PI) / 360))) * H;
    const cx = ((ndc.x + 1) / 2) * W;
    const cy = ((1 - ndc.y) / 2) * H;
    return {
      cx: +cx.toFixed(1),
      cy: +cy.toFixed(1),
      half: +halfPx.toFixed(1),
      fracOfH: +((halfPx * 2) / H).toFixed(3),
      visible: moon.visible,
      opacity: +moon.material.opacity.toFixed(2),
      box: { x0: +(cx - halfPx).toFixed(1), y0: +(cy - halfPx).toFixed(1), x1: +(cx + halfPx).toFixed(1), y1: +(cy + halfPx).toFixed(1) },
    };
  });

/** 截图像素平均亮度（独立来源：真的画出来了才亮）——clip 为 CSS 像素区域。 */
const clipLuma = async (page, clip) => {
  const buf = await page.screenshot({ clip });
  const b64 = buf.toString('base64');
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    return +(s / (d.length / 4)).toFixed(1);
  }, b64);
};

/** A-08 断言组：右上 1/3 锚点 + 屏高 18–24% + 不压 UI + 真的亮（像素）。 */
async function checkMoon(page, tag, uis) {
  const m = await moonProbe(page);
  const W = page.viewportSize().width;
  const H = page.viewportSize().height;
  check(m.visible && m.cx >= W / 2 && m.cy <= H / 3, `${tag}：月亮锚点在右上 1/3（${m.cx}, ${m.cy}）`);
  check(m.fracOfH >= 0.18 && m.fracOfH <= 0.24, `${tag}：月盘直径 ${(m.fracOfH * 100).toFixed(1)}% 屏高（18–24%）`);
  const hit = Object.entries(uis).filter(([, r]) => overlaps(m.box, r));
  check(hit.length === 0, `${tag}：月亮不压 UI${hit.length ? '（重叠：' + hit.map(([k]) => k).join(',') + '）' : ''}`);
  const disc = await clipLuma(page, { x: Math.round(m.cx - 26), y: Math.round(m.cy - 26), width: 52, height: 52 });
  // 对照：月亮正下方 1.6 个半径处（同一列的天空，未被 UI 覆盖）
  const sky = await clipLuma(page, { x: Math.round(m.cx - 26), y: Math.round(m.cy + m.half * 1.6), width: 52, height: 52 });
  check(disc >= 90 && disc >= sky + 45, `${tag}：月盘像素亮度 ${disc}（同列天空对照 ${sky}）—— 实际画在画面上`);
  return m;
}

// ===========================================================================
// A. 冷启动（全新 profile）：进度可见性 + 耗时
// ===========================================================================
if (!only || only === 'boot') {
  console.log('\n== A. 冷启动 ==');
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  attachErrors(page, 'cold', errors);
  await page.addInitScript(() => {
    window.__bootLog = [];
    const iv = setInterval(() => {
      const st = document.getElementById('boot-stage');
      const fill = document.getElementById('boot-bar-fill');
      const boot = document.getElementById('boot');
      const rec = { t: Math.round(performance.now()), stage: st ? st.textContent : '', w: fill ? fill.style.width : '', done: !!(boot && boot.classList.contains('is-done')) };
      const last = window.__bootLog[window.__bootLog.length - 1];
      if (!last || last.stage !== rec.stage || last.w !== rec.w || last.done !== rec.done) window.__bootLog.push(rec);
      if (rec.done) clearInterval(iv);
    }, 16);
  });
  const t0 = Date.now();
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 30000 });
  const coldMs = Date.now() - t0;
  const log = await page.evaluate(() => window.__bootLog);
  const paint = await page.evaluate(() => {
    const p = performance.getEntriesByType('paint');
    const fcp = p.find((x) => x.name === 'first-contentful-paint');
    return { fcp: fcp ? Math.round(fcp.startTime) : null };
  });
  const stages = log.filter((r) => r.stage);
  console.log('   冷启动时间线:', JSON.stringify(log));
  console.log('   FCP(ms):', paint.fcp, ' #boot.is-done(ms):', coldMs);
  check(stages.length >= 3, `冷启动阶段文案连续可见（${stages.length} 个阶段，进度条随阶段推进）`);
  check(log.some((r) => r.w && r.w !== '4%' && !r.done), '进度条在完成前已推进（非静态）');
  check(!!(await page.evaluate(() => !!window.__emberfrost && !!window.__emberfrost.renderer)), '#boot.is-done 出现前 window.__emberfrost 已就绪');
  check(coldMs <= 2500 || stages.length >= 3, `冷启动 ${coldMs}ms（目标 ≤2500ms；至少满足连续可见进度）`);

  // ---- A-01（制作人裁决 ③）：菜单两主角入画且不被 UI 遮挡 ----
  await sleep(700);
  const ui = await uiRects(page, ['.hero', '.role-cards', '.menu-actions', '.menu-side', '.menu-foot']);
  console.log('   菜单 UI 矩形:', JSON.stringify(ui));
  const { live, env } = await charScreenBoxes(page, true);
  console.log('   角色屏幕包围盒 live:', JSON.stringify(live), ' 摆动包络:', JSON.stringify(env));
  for (let i = 0; i < 2; i++) {
    const name = i === 0 ? '火男孩' : '冰女孩';
    const box = env[i];
    const inView = box.x0 >= 0 && box.y0 >= 0 && box.x1 <= 1440 && box.y1 <= 900;
    check(inView, `${name} 全程完整入画（摆动包络 ${JSON.stringify(box)}）`);
    const hit = Object.entries(ui).filter(([, r]) => overlaps(box, r));
    check(hit.length === 0, `A-01：${name} 屏幕包围盒与菜单 UI 不相交${hit.length ? '（重叠：' + hit.map(([k]) => k).join(',') + '）' : ''}`);
  }
  check(env[0].x0 >= ui['.role-cards'].x1 + 16, `A-01：火男孩距 .role-cards 右缘 ≥16px（${(env[0].x0 - ui['.role-cards'].x1).toFixed(1)}px，包络最左 ${env[0].x0} / 卡片右缘 ${ui['.role-cards'].x1}）`);
  check(live[0].x1 < live[1].x0, `A-01：火男孩在冰女孩左侧且不互相重叠（${live[0].x1} < ${live[1].x0}）`);
  await sleep(150); // 等一帧把相机从扫描位姿还原
  await page.screenshot({ path: path.join(OUT, 'after-menu-1440.png') });
  // ---- A-08：菜单月亮 ----
  await checkMoon(page, '菜单', ui);
  // ---- 真实出生点未被预览站位影响 ----
  await page.click('#btn-local');
  await sleep(900);
  const spawn = await page.evaluate(() => {
    const s = window.__emberfrost.getState();
    return {
      fire: [+s.players[0].x.toFixed(2), +s.players[0].y.toFixed(2), +s.players[0].z.toFixed(2)],
      water: [+s.players[1].x.toFixed(2), +s.players[1].y.toFixed(2), +s.players[1].z.toFixed(2)],
      screen: window.__emberfrost.getScreen(),
    };
  });
  console.log('   进入游戏后的出生点:', JSON.stringify(spawn));
  check(
    spawn.screen === 'playing' && spawn.fire[0] === -4 && spawn.fire[2] === 4.1 && spawn.water[0] === 4 && spawn.water[2] === 4.1,
    `A-01：点"本地双人"仍从真实出生点开始（火 ${spawn.fire} / 冰 ${spawn.water}）`
  );
  check(errors.length === 0, '冷启动 0 console error');
  await browser.close();
}

// ===========================================================================
// B. DPR=2 / DPR=1 帧率与缓冲尺寸
// ===========================================================================
if (!only || only === 'perf') {
  console.log('\n== B. DPR / 帧率（1440×900，无头环境仅作相对基线） ==');
  for (const dsf of [1, 2]) {
    const browser = await launchBrowser();
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: dsf });
    const page = await ctx.newPage();
    const errors = [];
    attachErrors(page, `dpr${dsf}`, errors);
    await page.goto(BASE, { waitUntil: 'load' });
    await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 30000 });
    const first = await gfxInfo(page);
    await page.click('#btn-local');
    await sleep(1300);
    const info = await gfxInfo(page);
    const s = await sampleFps(page, 4000);
    const after = await gfxInfo(page);
    console.log(`   dpr=${dsf} 首帧:`, JSON.stringify(first));
    console.log(`   dpr=${dsf} 1.3s:`, JSON.stringify(info));
    console.log(`   dpr=${dsf} 帧率:`, JSON.stringify(s), '采样后:', JSON.stringify(after));
    check(info.px <= 2.06e6, `dpr=${dsf} 画布像素 ${info.px} ≤ 2.05M`);
    if (dsf === 2) {
      check(info.pixelRatio <= 1.0 + 1e-6, `dpr=2 首帧从 ≤1.0 起步（实际 ${info.pixelRatio}）`);
      check(s.fps >= 30, `dpr=2 游戏内 fps ${s.fps} ≥ 30`);
      await page.screenshot({ path: path.join(OUT, 'after-dpr2-game-1440.png') });
    } else {
      check(Math.abs(info.pixelRatio - 1.0) < 1e-6, `dpr=1 不超采样（pixelRatio=${info.pixelRatio}）`);
      check(s.fps >= 30, `dpr=1 游戏内 fps ${s.fps} ≥ 30（基线 53.4）`);
    }
    check(errors.length === 0, `dpr=${dsf} 0 console error`);
    await browser.close();
  }
}

// ===========================================================================
// C. 音频读数 + GD-02 流程 + 打磨后截图（1440×900，dpr1）
// ===========================================================================
if (!only || only === 'game') {
  console.log('\n== C. 音频读数 / GD-02 / 截图（1440×900） ==');
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  attachErrors(page, 'game', errors);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 30000 });
  await sleep(600);
  const st0 = await page.evaluate(() => window.__emberfrost.audio.stats());
  check(st0.ctxState === 'none' && st0.musicStarted === false, '手势前不建 AudioContext / 不建音乐节点');

  await page.click('#btn-local');
  await sleep(900);
  await page.screenshot({ path: path.join(OUT, 'after-l1-guide-1440.png') });
  const guide = await page.evaluate(() => ({
    intro: document.getElementById('level-intro').classList.contains('is-showing'),
    action: document.getElementById('level-hint').classList.contains('is-action'),
    text: document.getElementById('level-hint-short').textContent,
    chips: document.getElementById('status-strip').classList.contains('is-empty'),
  }));
  console.log('   首次进关引导:', JSON.stringify(guide));
  check(guide.action && guide.text.length <= 24, `首次进关出现"现在做"动作条：${guide.text}`);
  await page.waitForFunction(() => !document.getElementById('level-hint').classList.contains('is-action'), null, { timeout: 9000 });
  await sleep(400);
  const hudUi = await uiRects(page, ['.hud-top', '.hud-bottom']);
  await page.screenshot({ path: path.join(OUT, 'after-l1-1440.png') });
  await checkMoon(page, 'L1 游戏', hudUi);
  const afterGuide = await page.evaluate(() => ({
    action: document.getElementById('level-hint').classList.contains('is-action'),
    short: document.getElementById('level-hint-short').textContent,
    detail: document.getElementById('level-hint-text').textContent,
  }));
  check(!afterGuide.action && afterGuide.short.length > 0 && afterGuide.detail.length > 0, '6s 后淡回静态两行 hint');

  const st1 = await page.evaluate(() => window.__emberfrost.audio.stats());
  console.log('   首次手势后 audio.stats():', JSON.stringify(st1));
  check(st1.ctxState === 'running' && st1.musicStarted === true, '首次点击后 ctx running 且 musicStarted=true');
  check(st1.posted.levelStart >= 1, '点击"本地双人"只发 levelStart（不再叠 ui）');

  // --- GD-02：踩板 → 升桥 → 松手预警 → 被困 → 获救 ---
  await page.evaluate(() => {
    const st = window.__emberfrost.getState();
    Object.assign(st.players[1], { x: -1.7, y: 0, z: 3.3, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
  });
  await page.waitForFunction(() => window.__emberfrost.getState().platforms[0].t > 0.995, null, { timeout: 3000 });
  await sleep(300);
  const stPlat = await page.evaluate(() => window.__emberfrost.audio.stats());
  check(stPlat.posted.platformStop >= 1, `platformEnd → platformStop 已发声（posted=${stPlat.posted.platformStop}）`);
  // 把火男孩放到升起的桥面，然后让冰女孩离开机关
  await page.evaluate(() => {
    const st = window.__emberfrost.getState();
    Object.assign(st.players[0], { x: -3.5, y: 0, z: -0.5, vx: 0, vy: 0, vz: 0, grounded: true, groundId: 'bridge-fire', alive: true });
    Object.assign(st.players[1], { x: 2.2, y: 0, z: 3.6, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
  });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((t) => t.textContent.includes('机关松开')), null, { timeout: 2500 });
  console.log('   ok - 松手预警 toast 已出现（机关松开 —— 左桥正在收回！）');
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((t) => t.textContent.includes('被困')), null, { timeout: 3000 });
  const trapInfo = await page.evaluate(() => ({
    toasts: Array.from(document.querySelectorAll('.toast')).map((t) => t.textContent),
    chips: Array.from(document.querySelectorAll('.status-chip')).map((c) => c.textContent),
    stripEmpty: document.getElementById('status-strip').classList.contains('is-empty'),
    player: (() => {
      const p = window.__emberfrost.getState().players[0];
      return { alive: p.alive, y: +p.y.toFixed(2), groundId: p.groundId };
    })(),
  }));
  console.log('   被困状态:', JSON.stringify(trapInfo));
  check(trapInfo.player.alive && trapInfo.player.y < -0.1, '沉底玩家仍存活（判定未改）');
  check(trapInfo.chips.some((c) => c.includes('被困')), '状态胶囊栏显示"被困"');
  check(!trapInfo.stripEmpty, '状态栏可见（opacity 1）');
  await page.screenshot({ path: path.join(OUT, 'after-trapped-1440.png') });
  // 同伴重踩 → 获救
  await page.evaluate(() => {
    const st = window.__emberfrost.getState();
    Object.assign(st.players[1], { x: -1.7, y: 0, z: 3.3, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
  });
  await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((t) => t.textContent.includes('获救')), null, { timeout: 3000 });
  console.log('   ok - 获救 toast 已出现（获救！）');
  // 获救在 p.y 越过 -0.10 的那一帧触发，此时左桥还在上升（0.14s 行程、8 单位/秒）：
  // 先等桥升到位再取样，否则读到的是触发瞬间的 y（竞态，每帧差值 ≈ 0.13）。
  await page.waitForFunction(() => {
    const s = window.__emberfrost.getState();
    return s.platforms[0].t > 0.995 && s.players[0].y >= -0.05;
  }, null, { timeout: 3000 });
  const rescued = await page.evaluate(() => {
    const p = window.__emberfrost.getState().players[0];
    return { alive: p.alive, y: +p.y.toFixed(2), deaths: p.deaths };
  });
  check(rescued.alive && rescued.y > -0.05 && rescued.deaths === 0, `被托回液面且未计死亡（y=${rescued.y}, deaths=${rescued.deaths}）`);

  // --- 死亡：音乐让位 + meter ---
  await page.evaluate(() => {
    const st = window.__emberfrost.getState();
    Object.assign(st.players[1], { x: -5.3, y: 0, z: 4.6, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
  });
  await sleep(220);
  const stDeath = await page.evaluate(() => ({ s: window.__emberfrost.audio.stats(), m: window.__emberfrost.audio.meter() }));
  console.log('   死亡后 220ms:', JSON.stringify({ posted: stDeath.s.posted, musicGainDb: stDeath.s.musicGainDb, meter: stDeath.m }));
  check(stDeath.s.posted.death >= 1, 'death 音效已发声');
  check(stDeath.s.musicGainDb <= -4, `死亡时音乐让位 musicGainDb=${stDeath.s.musicGainDb} ≤ -4`);
  check(typeof stDeath.m.peakDb === 'number' && typeof stDeath.m.rmsDb === 'number', `meter() 可读 peakDb=${stDeath.m.peakDb} rmsDb=${stDeath.m.rmsDb}`);
  await page.screenshot({ path: path.join(OUT, 'after-death-1440.png') });
  await sleep(1700);
  const stBack = await page.evaluate(() => window.__emberfrost.audio.stats());
  check(Math.abs(stBack.musicGainDb) <= 0.5, `让位结束后音乐回到 0dB（${stBack.musicGainDb}）`);

  // --- 连按 30 次跳跃：节点不泄漏 ---
  await page.evaluate(() => {
    const a = window.__emberfrost.audio;
    for (let i = 0; i < 30; i++) a.play('jump', { slot: 'fire' });
  });
  await sleep(3000);
  const stSpam = await page.evaluate(() => window.__emberfrost.audio.stats());
  console.log('   30 次 jump 后:', JSON.stringify({ created: stSpam.created, released: stSpam.released, dropped: stSpam.dropped, voices: stSpam.voices }));
  check(stSpam.created - stSpam.released <= 24, `created−released=${stSpam.created - stSpam.released} ≤ 24（无节点泄漏）`);
  const required = ['ctxState', 'muted', 'failed', 'musicStarted', 'phrases', 'musicGainDb', 'limiterReductionDb', 'voices', 'created', 'released', 'dropped', 'hums', 'rumble', 'stepCount', 'airGain', 'posted', 'musicTimerAlive'];
  const missing = required.filter((k) => !(k in stSpam));
  check(missing.length === 0, `stats() 字段齐全${missing.length ? '，缺 ' + missing.join(',') : ''}`);

  // --- 暂停：音乐闷化 -7.5dB ---
  await page.keyboard.press('Escape');
  await sleep(500);
  const pausedInfo = await page.evaluate(() => ({
    screen: window.__emberfrost.getScreen(),
    db: window.__emberfrost.audio.stats().musicGainDb,
    active: document.activeElement ? document.activeElement.id : '',
    role: document.getElementById('pause-modal').getAttribute('role'),
    modal: document.getElementById('pause-modal').getAttribute('aria-modal'),
  }));
  console.log('   暂停:', JSON.stringify(pausedInfo));
  check(pausedInfo.screen === 'paused' && Math.abs(pausedInfo.db + 7.5) <= 0.5, `暂停音乐 −7.5dB（${pausedInfo.db}）`);
  check(pausedInfo.active === 'btn-resume', `暂停弹窗焦点落在主按钮（${pausedInfo.active}）`);
  check(pausedInfo.role === 'dialog' && pausedInfo.modal === 'true', '暂停弹窗具备 role=dialog / aria-modal');
  await page.screenshot({ path: path.join(OUT, 'after-pause-1440.png') });
  // QA-09：Tab 焦点圈定在弹窗内
  const tabSeq = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    tabSeq.push(await page.evaluate(() => ({ id: document.activeElement.id, inModal: !!document.activeElement.closest('#pause-modal') })));
  }
  console.log('   暂停弹窗 Tab 序列:', JSON.stringify(tabSeq));
  check(tabSeq.every((x) => x.inModal), 'Tab 焦点圈定在暂停弹窗内');
  await page.keyboard.press('Escape');
  await sleep(1100);
  const resumedDb = await page.evaluate(() => window.__emberfrost.audio.stats().musicGainDb);
  check(Math.abs(resumedDb) <= 0.5, `恢复后音乐回到 0dB（${resumedDb}）`);

  // --- 过关面板（GD-05）+ L2 / L3 截图 ---
  await forceWin(page, [-3.2, 0, -5.05], [3.2, 0, -5.05]);
  await sleep(1300);
  const win = await page.evaluate(() => ({
    title: document.getElementById('win-title').textContent,
    split: document.getElementById('win-deaths-split').textContent,
    rule: document.getElementById('win-rule').textContent,
    badges: Array.from(document.querySelectorAll('.win-badge')).filter((b) => !b.classList.contains('is-hidden')).map((b) => b.textContent),
    active: document.activeElement ? document.activeElement.id : '',
    hasGemsStat: !!document.getElementById('win-gems'),
    bodyHas66: document.getElementById('win-modal').textContent.includes('6 / 6'),
  }));
  console.log('   过关面板:', JSON.stringify(win));
  check(!win.hasGemsStat && !win.bodyHas66, '结算面板不再出现恒真的"6 / 6"');
  check(win.split.includes('火') && win.split.includes('冰'), `分人失误：${win.split}`);
  check(win.rule.includes('3★'), '明示评星规则');
  check(win.badges.length >= 1, `新纪录徽标：${win.badges.join('/')}`);
  check(win.active === 'btn-next', `过关弹窗焦点落在主按钮（${win.active}）`);
  await sleep(400);
  await page.screenshot({ path: path.join(OUT, 'after-win-1440.png') });

  await page.click('#btn-next');
  await sleep(1400);
  await page.screenshot({ path: path.join(OUT, 'after-l2-1440.png') });
  await checkMoon(page, 'L2 游戏', await uiRects(page, ['.hud-top', '.hud-bottom']));
  await forceWin(page, [-3.5, 1.2, -5.05], [4.0, 0, -5.05]);
  await sleep(1200);
  await page.click('#btn-next');
  await sleep(1400);
  await page.screenshot({ path: path.join(OUT, 'after-l3-1440.png') });
  await checkMoon(page, 'L3 游戏', await uiRects(page, ['.hud-top', '.hud-bottom']));
  await forceWin(page, [4.2, 0.8, -5.45], [-4.2, 0.8, -5.45]);
  await sleep(1200);
  const l3win = await page.evaluate(() => ({ title: document.getElementById('win-title').textContent, btn: document.querySelector('#btn-next b').textContent, level: document.getElementById('hud-level').textContent }));
  check(l3win.title === '关卡完成' && l3win.btn === '下一章', `L3 结算（共 6 章后不再是末章）：${l3win.title}/${l3win.btn}`);
  // 第 4–6 章：下一章依次进入并截图（forceWin 仅作 UI 流程校验，玩法可达由 Node 飞测证明）
  await page.click('#btn-next');
  await sleep(1400);
  const l4info = await page.evaluate(() => ({ level: document.getElementById('hud-level').textContent, id: window.__emberfrost.getState().levelId, idx: window.__emberfrost.getState().levelIndex }));
  check(l4info.id === 'copper' && l4info.idx === 3, `进入第 4 章 赤铜回廊（${l4info.level} / ${l4info.id}）`);
  await page.screenshot({ path: path.join(OUT, 'after-l4-1440.png') });
  await forceWin(page, [-4.2, 1.2, -6.35], [4.2, 1.2, -6.35]);
  await sleep(1100);
  await page.click('#btn-next');
  await sleep(1400);
  const l5info = await page.evaluate(() => ({ level: document.getElementById('hud-level').textContent, id: window.__emberfrost.getState().levelId }));
  check(l5info.id === 'abyss', `进入第 5 章 寒渊深井（${l5info.level}）`);
  await page.screenshot({ path: path.join(OUT, 'after-l5-1440.png') });
  await forceWin(page, [4.2, 0.8, -5.45], [-4.2, 0.8, -5.45]);
  await sleep(1100);
  await page.click('#btn-next');
  await sleep(1400);
  const l6info = await page.evaluate(() => ({ level: document.getElementById('hud-level').textContent, id: window.__emberfrost.getState().levelId }));
  check(l6info.id === 'apex', `进入第 6 章 熔光之巅（${l6info.level}）`);
  await page.screenshot({ path: path.join(OUT, 'after-l6-1440.png') });
  await forceWin(page, [4.2, 0.8, -5.45], [-4.2, 0.8, -5.45]);
  await sleep(1200);
  const l6win = await page.evaluate(() => ({ title: document.getElementById('win-title').textContent, btn: document.querySelector('#btn-next b').textContent }));
  check(l6win.title === '全部通关' && l6win.btn === '从头再战', `L6 结算标题/按钮文案保持：${l6win.title}/${l6win.btn}`);
  await page.click('#btn-win-menu');
  await sleep(800);
  const menuAfter = await page.evaluate(() => ({
    screen: window.__emberfrost.getScreen(),
    pillCount: document.querySelectorAll('.chapter-pill').length,
    pills: Array.from(document.querySelectorAll('.chapter-pill .chapter-info small')).map((s) => s.textContent),
  }));
  console.log('   回菜单后章节 pill:', JSON.stringify(menuAfter.pills));
  check(menuAfter.screen === 'menu' && menuAfter.pills.length === 6 && menuAfter.pills.some((p) => p.startsWith('最佳 ')), 'QA-13：六章 pill 显示本机最佳纪录');
  await page.screenshot({ path: path.join(OUT, 'after-menu-record-1440.png') });

  check(errors.length === 0, `游戏流程 0 console error（${errors.length}）`);
  await browser.close();
}

// ===========================================================================
// D. 静音启动：不建音乐节点
// ===========================================================================
if (!only || only === 'muted') {
  console.log('\n== D. 静音启动 ==');
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  attachErrors(page, 'muted', errors);
  await page.addInitScript(() => {
    try {
      localStorage.setItem('emberfrost3d.muted', '1');
    } catch {
      /* ignore */
    }
  });
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 30000 });
  await page.click('#btn-local');
  await sleep(600);
  const s1 = await page.evaluate(() => window.__emberfrost.audio.stats());
  console.log('   静音点击后:', JSON.stringify({ muted: s1.muted, musicStarted: s1.musicStarted, created: s1.created, ctxState: s1.ctxState }));
  check(s1.muted === true && s1.musicStarted === false && s1.created === 0, '静音状态启动：musicStarted=false 且 created=0');
  await page.keyboard.press('m');
  await sleep(1000);
  const s2 = await page.evaluate(() => ({ s: window.__emberfrost.audio.stats(), ls: localStorage.getItem('emberfrost3d.muted') }));
  console.log('   取消静音后:', JSON.stringify({ muted: s2.s.muted, musicStarted: s2.s.musicStarted, created: s2.s.created, ls: s2.ls }));
  check(s2.s.musicStarted === true && s2.s.created > 0, '取消静音 1s 内启动音乐');
  check(s2.ls === '0', '静音状态写回 localStorage');
  check(errors.length === 0, '静音流程 0 console error');
  await browser.close();
}

// ===========================================================================
// E. 800×600 布局审计
// ===========================================================================
if (!only || only === 'layout') {
  console.log('\n== E. 800×600 布局审计 ==');
  const browser = await launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  attachErrors(page, 'layout800', errors);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 30000 });
  await sleep(500);
  const menu = await page.evaluate(() => {
    const inner = document.querySelector('.menu-inner');
    const items = Array.from(document.querySelectorAll('#menu .hero > *')).filter((e) => e.offsetParent !== null);
    const rects = items.map((e) => e.getBoundingClientRect());
    const maxBottom = Math.max(...rects.map((r) => r.bottom));
    const minLeft = Math.min(...rects.map((r) => r.left));
    const maxRight = Math.max(...rects.map((r) => r.right));
    return {
      scrollH: inner.scrollHeight,
      clientH: inner.clientHeight,
      maxBottom: +maxBottom.toFixed(1),
      gapBottom: +(innerHeight - maxBottom).toFixed(1),
      minLeft: +minLeft.toFixed(1),
      rightGap: +(innerWidth - maxRight).toFixed(1),
      footVisible: !!document.querySelector('.menu-foot').offsetParent,
      roleKeysHidden: Array.from(document.querySelectorAll('.role-card .keys')).every((k) => !k.offsetParent),
    };
  });
  console.log('   菜单 800×600:', JSON.stringify(menu));
  check(menu.scrollH <= menu.clientH + 1, `菜单无滚动（scrollHeight ${menu.scrollH} ≤ clientHeight ${menu.clientH}）`);
  check(menu.gapBottom >= 18, `最底元素距窗口底 ${menu.gapBottom}px ≥ 18`);
  check(menu.minLeft >= 28 && menu.rightGap >= 28, `左右留白 ${menu.minLeft}/${menu.rightGap} ≥ 28`);
  check(menu.roleKeysHidden, '低高度菜单折叠角色键位行');
  // A-01：800×600 下两人仍完整入画、不被卡片遮挡（预览站位改动的回归）
  const ui800 = await uiRects(page, ['.hero', '.role-cards', '.menu-actions', '.menu-foot']);
  const ch800 = await charScreenBoxes(page, true);
  console.log('   800×600 角色包围盒 live:', JSON.stringify(ch800.live), ' 摆动包络:', JSON.stringify(ch800.env));
  for (let i = 0; i < 2; i++) {
    const name = i === 0 ? '火男孩' : '冰女孩';
    const b = ch800.env[i];
    check(b.x0 >= 0 && b.x1 <= 800 && b.y0 >= 0 && b.y1 <= 600, `800×600：${name} 全程完整入画（${JSON.stringify(b)}）`);
    const hit = Object.entries(ui800).filter(([, r]) => overlaps(b, r));
    check(hit.length === 0, `800×600：${name} 不被菜单 UI 遮挡${hit.length ? '（重叠：' + hit.map(([k]) => k).join(',') + '）' : ''}`);
  }
  await sleep(150);
  await page.screenshot({ path: path.join(OUT, 'after-menu-800.png') });

  await page.click('#btn-local');
  await sleep(1400);
  const game = await page.evaluate(() => {
    const vis = (id) => {
      const el = document.getElementById(id);
      return !!(el && el.offsetParent !== null);
    };
    const hint = document.getElementById('level-hint').getBoundingClientRect();
    const keys = document.getElementById('compact-keys').getBoundingClientRect();
    const mode = document.getElementById('hud-mode');
    const ms = mode ? getComputedStyle(mode) : null;
    return {
      compactKeys: vis('compact-keys'),
      controlCards: vis('hint-fire') || vis('hint-water'),
      keysText: document.getElementById('compact-keys').textContent.replace(/\s+/g, ' ').trim(),
      hintBottom: +hint.bottom.toFixed(1),
      keysBottom: +keys.bottom.toFixed(1),
      hintFont: getComputedStyle(document.getElementById('level-hint')).fontSize,
      modeFont: ms ? ms.fontSize : 'hidden',
      modeDisplay: ms ? ms.display : 'none',
      overflowX: document.documentElement.scrollWidth > innerWidth,
    };
  });
  console.log('   游戏内 800×600:', JSON.stringify(game));
  check(game.compactKeys && !game.controlCards, 'QA-04：≤1180 显示紧凑键位行，原控制卡隐藏');
  check(game.keysText.includes('WASD') && game.keysText.includes('方向键'), `紧凑键位文案：${game.keysText}`);
  check(game.keysBottom <= 600 - 10 && game.hintBottom <= 600 - 10, '底带不出屏');
  check(parseFloat(game.modeFont) >= 12, `hud-mode 字号 ${game.modeFont} ≥ 12px`);
  await page.screenshot({ path: path.join(OUT, 'after-game-800.png') });

  await forceWin(page, [-3.2, 0, -5.05], [3.2, 0, -5.05]);
  await sleep(1200);
  const win800 = await page.evaluate(() => {
    const panel = document.querySelector('#win-modal .win-panel').getBoundingClientRect();
    const btns = Array.from(document.querySelectorAll('#win-modal .btn')).filter((b) => b.offsetParent !== null).map((b) => b.getBoundingClientRect().bottom);
    return { top: +panel.top.toFixed(1), bottom: +panel.bottom.toFixed(1), maxBtnBottom: +Math.max(...btns).toFixed(1), left: +panel.left.toFixed(1), right: +panel.right.toFixed(1) };
  });
  console.log('   过关面板 800×600:', JSON.stringify(win800));
  check(win800.top >= 0 && win800.bottom <= 600 && win800.maxBtnBottom <= 600, '过关面板与按钮完整在视口内');
  await page.screenshot({ path: path.join(OUT, 'after-win-800.png') });
  await page.click('#btn-win-menu');
  await sleep(700);

  await page.click('#btn-online');
  await page.waitForSelector('#lobby-overlay:not(.is-hidden)');
  await page.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 8000 });
  await page.click('#btn-create-room');
  await page.waitForSelector('#create-room-view:not(.is-hidden)', { timeout: 5000 });
  await sleep(300);
  const lobby = await page.evaluate(() => {
    const panel = document.querySelector('.lobby-panel');
    const foot = document.querySelector('.lobby-foot').getBoundingClientRect();
    const conn = document.getElementById('lobby-conn-status').getBoundingClientRect();
    const clipped = [];
    for (const el of document.querySelectorAll('.lobby-panel *')) {
      if (!el.offsetParent) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.bottom > innerHeight + 0.5 || r.right > innerWidth + 0.5 || r.top < -0.5 || r.left < -0.5) clipped.push(el.className || el.id || el.tagName);
    }
    return {
      panelScroll: panel.scrollHeight,
      panelClient: panel.clientHeight,
      footBottom: +foot.bottom.toFixed(1),
      connBottom: +conn.bottom.toFixed(1),
      clipped: clipped.slice(0, 6),
    };
  });
  console.log('   大厅 800×600:', JSON.stringify(lobby));
  check(lobby.footBottom <= 600 && lobby.connBottom <= 600, `QA-07：大厅 foot 完整可见（bottom ${lobby.footBottom}）`);
  check(lobby.clipped.length === 0, `大厅无裁切元素${lobby.clipped.length ? '：' + lobby.clipped.join(',') : ''}`);
  await page.screenshot({ path: path.join(OUT, 'after-lobby-800.png') });
  await page.keyboard.press('Escape');
  await sleep(300);
  check(errors.length === 0, '800×600 流程 0 console error');
  await browser.close();
}

// ===========================================================================
// F. 联机大厅 / 联机游戏截图（1440×900）
// ===========================================================================
if (!only || only === 'online') {
  console.log('\n== F. 联机截图（1440×900） ==');
  const browser = await launchBrowser();
  const errors = [];
  const mk = async (tag) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    attachErrors(page, tag, errors);
    await page.goto(BASE, { waitUntil: 'load' });
    await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 30000 });
    return page;
  };
  const host = await mk('host');
  const guest = await mk('guest');
  await host.click('#btn-online');
  await host.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 8000 });
  await host.click('#btn-create-room');
  await host.waitForSelector('#create-room-view:not(.is-hidden)', { timeout: 5000 });
  const code = (await host.textContent('#room-code')).trim();
  await guest.click('#btn-online');
  await guest.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 8000 });
  await guest.click('#tab-join');
  await guest.fill('#join-code', code);
  await guest.click('#btn-join-room');
  await guest.waitForSelector('#join-room-view:not(.is-hidden)', { timeout: 5000 });
  await host.waitForFunction(() => !document.getElementById('btn-start-online').disabled, null, { timeout: 5000 });
  await sleep(300);
  await host.screenshot({ path: path.join(OUT, 'after-lobby-online-1440.png') });
  await host.click('#btn-start-online');
  await host.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 8000 });
  await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 8000 });
  await sleep(1000);
  const hud = await host.evaluate(() => ({
    leaveVisible: document.getElementById('btn-leave-room').offsetParent !== null,
    restartVisible: document.getElementById('btn-restart').offsetParent !== null,
    pauseVisible: document.getElementById('btn-pause').offsetParent !== null,
    chips: Array.from(document.querySelectorAll('.status-chip')).map((c) => c.textContent),
    compactHidden: getComputedStyle(document.getElementById('compact-keys')).display,
    ownKeys: Array.from(document.querySelectorAll('#compact-keys .ck')).filter((c) => c.offsetParent !== null).map((c) => c.textContent.replace(/\s+/g, ' ').trim()),
  }));
  const guestHud = await guest.evaluate(() => ({
    restartVisible: document.getElementById('btn-restart').offsetParent !== null,
    leaveVisible: document.getElementById('btn-leave-room').offsetParent !== null,
  }));
  console.log('   联机房主 HUD:', JSON.stringify(hud), ' 队友:', JSON.stringify(guestHud));
  check(hud.leaveVisible, 'QA-03：联机 #btn-leave-room 可见');
  check(hud.restartVisible && !hud.pauseVisible && !guestHud.restartVisible, 'GD-08：仅房主显示重开按钮，联机无暂停按钮');
  check(hud.chips.some((c) => c.includes('冰女孩')), `GD-03：状态栏显示队友状态（${hud.chips.join(' | ')}）`);
  await host.screenshot({ path: path.join(OUT, 'after-online-game-1440.png') });

  // GD-08：房主重开本关（二次确认 → restart → 两端回起点）
  await host.click('#btn-restart');
  await host.waitForFunction(() => window.__emberfrost.getScreen() === 'restart-confirm', null, { timeout: 3000 });
  const confirm = await host.evaluate(() => ({
    title: document.getElementById('peer-title').textContent,
    text: document.getElementById('peer-text').textContent,
    ok: document.getElementById('peer-ok-title').textContent,
    cancelVisible: document.getElementById('btn-peer-cancel').offsetParent !== null,
    active: document.activeElement ? document.activeElement.id : '',
  }));
  console.log('   重开确认:', JSON.stringify(confirm));
  check(confirm.title === '重来本关？' && confirm.cancelVisible, 'GD-08：重开走二次确认（可 Esc 取消）');
  await host.keyboard.press('Escape');
  await sleep(250);
  check((await host.evaluate(() => window.__emberfrost.getScreen())) === 'playing', 'GD-08：确认期间 Esc 可取消');
  // 先让队友走远一点，再确认重开
  await guest.keyboard.down('ArrowLeft');
  await sleep(350);
  await guest.keyboard.up('ArrowLeft');
  await host.click('#btn-restart');
  await host.waitForFunction(() => window.__emberfrost.getScreen() === 'restart-confirm', null, { timeout: 3000 });
  await host.click('#btn-peer-ok');
  await host.waitForFunction(() => window.__emberfrost.getScreen() === 'playing' && window.__emberfrost.getState().time < 1.5, null, { timeout: 6000 });
  await guest.waitForFunction(() => window.__emberfrost.getState().time < 1.5, null, { timeout: 6000 });
  const rs = await host.evaluate(() => {
    const s = window.__emberfrost.getState();
    return { t: +s.time.toFixed(2), wx: +s.players[1].x.toFixed(2), trig: Object.values(s.triggers).some(Boolean), screen: window.__emberfrost.getScreen() };
  });
  console.log('   重开后:', JSON.stringify(rs));
  check(rs.wx > 3.0 && rs.t < 2.0 && !rs.trig, 'GD-08：房主确认后两端复位（不退出房间）');
  // 清理：房主离开 → 队友回菜单
  await host.keyboard.press('Escape');
  await host.waitForFunction(() => window.__emberfrost.getScreen() === 'leave-confirm', null, { timeout: 4000 });
  await host.click('#btn-peer-ok');
  await host.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
  await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'peer-left', null, { timeout: 5000 });
  await guest.click('#btn-peer-ok');
  await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
  check(errors.length === 0, `联机流程 0 console error（${errors.length}）`);
  await browser.close();
}

console.log(failures === 0 ? '\nPOLISH AUDIT PASS' : `\nPOLISH AUDIT FAILED: ${failures}`);
process.exitCode = failures === 0 ? 0 : 1;
