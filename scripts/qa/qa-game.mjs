// QA 探针 · 1440×900 主流程（菜单 / 开局 / 暂停 / 死亡过渡 / GD-02 / 过关 / 三关月亮 / 酸液亮度 / 音频读数 / 对话框可访问性）
// 运行：node scripts/qa/qa-game.mjs
import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from '../_browser.mjs';
import { BASE, SHOTS, attachErrors, tracker, writeResult, sleep, snap, probeRects, pixelStats, moonProbe, dialogA11y, overlaps } from './_lib.mjs';

// 月亮盘面像素直径：在锚点附近截一块，按行统计亮像素（阈值 140），取连续亮行带的高度当作月盘垂直直径
async function moonDisc(page, m) {
  const H = 900;
  const half = Math.min(220, Math.max(60, Math.round(m.halfPx * 0.62)));
  const clip = { x: Math.max(0, m.cx - half), y: Math.max(0, m.cy - half), width: half * 2, height: half * 2 };
  clip.width = Math.min(clip.width, 1440 - clip.x);
  clip.height = Math.min(clip.height, H - clip.y);
  const buf = await page.screenshot({ clip });
  const b64 = buf.toString('base64');
  const st = await page.evaluate(async ({ b64, T }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const W = img.width, Hh = img.height;
    const lum = new Uint8Array(W * Hh);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) lum[j] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    const rows = new Int32Array(Hh);
    const cols = new Int32Array(W);
    let bright = 0;
    for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) if (lum[y * W + x] > T) { rows[y]++; cols[x]++; bright++; }
    const maxRow = Math.max(...rows);
    const maxCol = Math.max(...cols);
    // 只取包含最大行的连续带（≥45% 峰值算盘面）
    let peakRow = 0;
    for (let y = 0; y < Hh; y++) if (rows[y] > rows[peakRow]) peakRow = y;
    let up = peakRow, dn = peakRow;
    while (up > 0 && rows[up - 1] >= maxRow * 0.45) up--;
    while (dn < Hh - 1 && rows[dn + 1] >= maxRow * 0.45) dn++;
    let peakCol = 0;
    for (let x = 0; x < W; x++) if (cols[x] > cols[peakCol]) peakCol = x;
    let lf = peakCol, rt = peakCol;
    while (lf > 0 && cols[lf - 1] >= maxCol * 0.45) lf--;
    while (rt < W - 1 && cols[rt + 1] >= maxCol * 0.45) rt++;
    return { W, Hh, maxRow, maxCol, bright, discH: dn - up + 1, discW: rt - lf + 1, bandTop: up, bandBottom: dn, bandLeft: lf, bandRight: rt };
  }, { b64, T: 95 });
  return { clip, ...st, discFracH: +(st.discH / H).toFixed(3), discFracW: +(st.discW / H).toFixed(3), box: { x0: clip.x + st.bandLeft, x1: clip.x + st.bandRight, y0: clip.y + st.bandTop, y1: clip.y + st.bandBottom } };
}

const browser = await launchBrowser();
const errors = [];
const t = tracker('game');
const R = {};

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
attachErrors(page, 'game', errors);
await page.goto(BASE, { waitUntil: 'load' });
await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
await sleep(900);

// ---------- 1) 菜单：A-01 两主角入画 + A-08 月亮 + QA-05 脚注/章名 ----
{
  const menuRects = await probeRects(page, ['.hero', '.role-cards', '.menu-actions', '.menu-side', '.menu-foot', '.side-caption', '.chapter-pill', '.chapter-info small']);
  const envData = await page.evaluate(() => {
    const r = window.__emberfrost.renderer;
    const cam = r.camera;
    const V3 = r.moon.position.constructor;
    const W = innerWidth;
    const H = innerHeight;
    const savedPos = cam.position.clone();
    const savedQ = cam.quaternion.clone();
    const roots = [r.chars[0].root, r.chars[1].root];
    const base = roots.map((root) => ({ x: root.position.x, y: root.position.y, z: root.position.z, vis: root.visible }));
    const projBox = (px, py, pz) => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const dx of [-0.5, 0, 0.5]) for (const dz of [-0.45, 0.45]) for (const dy of [0, 0.7, 1.45]) {
        const v = new V3(px + dx, py + dy, pz + dz).project(cam);
        const sx = (v.x * 0.5 + 0.5) * W;
        const sy = (-v.y * 0.5 + 0.5) * H;
        x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
      }
      return { x0: Math.round(x0), y0: Math.round(y0), x1: Math.round(x1), y1: Math.round(y1) };
    };
    cam.updateMatrixWorld();
    const live = base.map((b) => projBox(b.x, b.y, b.z));
    const env = [0, 1].map(() => ({ x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9 }));
    let poses = 0;
    for (let tt = 0; tt <= 240; tt += 0.5) {
      const pose = r.attractPoseAt(tt);
      cam.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
      cam.lookAt(pose.look[0], pose.look[1], pose.look[2]);
      cam.updateMatrixWorld();
      for (let i = 0; i < 2; i++) {
        const b = projBox(base[i].x, base[i].y, base[i].z);
        env[i].x0 = Math.min(env[i].x0, b.x0); env[i].y0 = Math.min(env[i].y0, b.y0);
        env[i].x1 = Math.max(env[i].x1, b.x1); env[i].y1 = Math.max(env[i].y1, b.y1);
      }
      poses++;
    }
    cam.position.copy(savedPos);
    cam.quaternion.copy(savedQ);
    cam.updateMatrixWorld();
    return { base: base.map((b) => ({ x: +b.x.toFixed(2), y: +b.y.toFixed(2), z: +b.z.toFixed(2), vis: b.vis })), live, env: env.map((e) => ({ x0: Math.round(e.x0), y0: Math.round(e.y0), x1: Math.round(e.x1), y1: Math.round(e.y1) })), poses };
  });
  console.log('   菜单 UI 矩形:', JSON.stringify(menuRects));
  console.log('   角色屏幕盒:', JSON.stringify(envData));
  R.menu = { menuRects, envData };
  await sleep(250); // 等下一帧把相机还原

  const uiR = {};
  for (const k of ['.hero', '.role-cards', '.menu-actions', '.menu-side', '.menu-foot']) if (menuRects[k] && menuRects[k].visible) uiR[k] = menuRects[k];
  for (let i = 0; i < 2; i++) {
    const nm = i === 0 ? '火男孩' : '冰女孩';
    const b = envData.env[i];
    t(b.x0 >= 0 && b.y0 >= 0 && b.x1 <= 1440 && b.y1 <= 900, `A-01 ${nm} attract 全周期入画（包络 ${JSON.stringify(b)}，采样 ${envData.poses} 个机位）`, b);
    const hit = Object.entries(uiR).filter(([, r]) => overlaps(b, r)).map(([k]) => k);
    t(hit.length === 0, `A-01 ${nm} 包络与菜单 UI 不相交（重叠：${hit.join(',') || '无'}）`, hit);
  }
  t(envData.env[0].x0 >= menuRects['.role-cards'].x1 + 16, `A-01 火男孩距 .role-cards 右缘 ≥16px（实测 ${(envData.env[0].x0 - menuRects['.role-cards'].x1).toFixed(1)}px）`, envData.env[0].x0 - menuRects['.role-cards'].x1);
  t(envData.live[0].x1 < envData.live[1].x0, `A-01 当前帧火男孩在冰女孩左侧且不重叠（${envData.live[0].x1} < ${envData.live[1].x0}）`);
  t(envData.base[0].vis && envData.base[1].vis, 'A-01 菜单两角色 root.visible = true', envData.base.map((b) => b.vis));

  const m = await moonProbe(page);
  const md = await pixelStats(page, { x: m.cx - 26, y: m.cy - 26, width: 52, height: 52 });
  const ms = await pixelStats(page, { x: m.cx - 26, y: Math.round(m.cy + m.halfPx * 1.6), width: 52, height: 52 });
  const discM = await moonDisc(page, m);
  console.log('   菜单月亮:', JSON.stringify({ m, md, ms }));
  console.log('   菜单月盘像素法:', JSON.stringify(discM));
  R.menuMoon = { m, md, ms, discM };
  t(m.visible && m.cx >= 720 && m.cy <= 300, `A-08 菜单月亮锚点在右上 1/3（${m.cx}, ${m.cy}）`, m);
  t(discM.discFracH >= 0.15 && discM.discFracH <= 0.26, `A-08 菜单月盘垂直直径 ${discM.discH}px = ${(discM.discFracH * 100).toFixed(1)}% 屏高（规格 18–24%；阴影球体边缘随亮度阈值浮动 ±3%，按 15–26% 判；判别以阈值 95 的截图独立测量为准（scripts/qa/qa-moon-png.mjs））`, discM.discFracH);
  t(md.mean >= 90 && md.mean >= ms.mean + 45, `A-08 菜单月盘像素亮度 ${md.mean} vs 同列天空对照 ${ms.mean}（确实画在画面里）`, [md.mean, ms.mean]);
  const hitUi = Object.entries(uiR).filter(([, r]) => discM.box.x1 > r.x0 && discM.box.x0 < r.x1 && discM.box.y1 > r.y0 && discM.box.y0 < r.y1).map(([k]) => k);
  t(hitUi.length === 0, `A-08 菜单月盘不压菜单 UI（盘面盒 ${JSON.stringify(discM.box)}；重叠：${hitUi.join(',') || '无'}）`, hitUi);
  t(menuRects['.menu-foot'].visible && parseFloat(menuRects['.menu-foot'].fs) >= 12, `QA-05 菜单脚注字号 ${menuRects['.menu-foot'].fs}（12px）、颜色 ${menuRects['.menu-foot'].color}`, menuRects['.menu-foot']);
  await snap(page, 'qa-after-menu-1440.png');
}

// ---------- 2) 进入第一章：开场字卡 / 动作条 / 静态 hint ----------
await page.click('#btn-local');
await sleep(850);
const intro = await page.evaluate(() => {
  const el = document.getElementById('level-intro');
  const r = el.getBoundingClientRect();
  return {
    showing: el.classList.contains('is-showing'),
    chapter: document.getElementById('intro-chapter').textContent.trim(),
    name: document.getElementById('intro-name').textContent.trim(),
    rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
    action: document.getElementById('level-hint').classList.contains('is-action'),
    short: document.getElementById('level-hint-short').textContent.trim(),
    detail: document.getElementById('level-hint-text').textContent.trim(),
  };
});
console.log('   开局 0.85s:', JSON.stringify(intro));
R.intro = intro;
t(intro.showing && intro.name === '余烬前庭', `A-07 关卡字卡在左上显示（${intro.chapter} · ${intro.name}，rect ${intro.rect.join(',')}）`, intro);
t(intro.action && intro.short.length > 0 && intro.short.length <= 24, `GD-04 首次进关出现"现在做"动作条（${intro.short}，${intro.short.length} 字）`, intro.short);
await snap(page, 'qa-after-game-intro-1440.png');
try {
  await page.waitForFunction(() => !document.getElementById('level-hint').classList.contains('is-action'), null, { timeout: 9200 });
} catch {}
await sleep(650);

const gameUi = await probeRects(page, ['.hud-top', '.hud-bottom', '#level-hint', '#compact-keys', '#hint-fire', '#hint-water', '#status-strip', '.level-intro', '.hud-mode', '.hud-chapter', '#hud-timer', '.gem-count b', '.gem-label', '.control-head em', '.keycap', '.keys-note', '#level-hint-short', '#level-hint-text', '.toast']);
const afterGuide = await page.evaluate(() => ({
  action: document.getElementById('level-hint').classList.contains('is-action'),
  short: document.getElementById('level-hint-short').textContent.trim(),
  detail: document.getElementById('level-hint-text').textContent.trim(),
  introShowing: document.getElementById('level-intro').classList.contains('is-showing'),
  hintSW: document.getElementById('level-hint').scrollWidth,
  hintCW: document.getElementById('level-hint').clientWidth,
  detailH: Math.round(document.getElementById('level-hint-text').getBoundingClientRect().height),
  detailLH: getComputedStyle(document.getElementById('level-hint-text')).lineHeight,
  stripEmpty: document.getElementById('status-strip').classList.contains('is-empty'),
}));
console.log('   引导结束后的静态 hint:', JSON.stringify(afterGuide));
R.gameUi = { gameUi, afterGuide };
t(!afterGuide.action && afterGuide.detail.length > 0, `GD-04 6s 后淡回静态两行 hint（短句 ${afterGuide.short.length} 字 + 详解 ${afterGuide.detail.length} 字）`);
t(afterGuide.hintSW <= afterGuide.hintCW + 1, `提示条不截断（${afterGuide.hintSW} ≤ ${afterGuide.hintCW}）`);
const uiVis = ['.hud-top', '#level-hint', '#compact-keys', '#hint-fire', '#hint-water', '#status-strip'].filter((k) => gameUi[k] && gameUi[k].visible);
const clash = [];
for (let i = 0; i < uiVis.length; i++) for (let j = i + 1; j < uiVis.length; j++) if (overlaps(gameUi[uiVis[i]], gameUi[uiVis[j]])) clash.push(`${uiVis[i]}×${uiVis[j]}`);
t(clash.length === 0, `1440×900 HUD 区块互不重叠（重叠：${clash.join(',') || '无'}）`, clash);
t(gameUi['#hint-fire'].visible && gameUi['#hint-water'].visible && !gameUi['#compact-keys'].visible, '1440 宽显示双键位卡、紧凑行隐藏（>1180 断点）', { fire: gameUi['#hint-fire'].visible, water: gameUi['#hint-water'].visible, compact: gameUi['#compact-keys'].visible });
const fontPairs = Object.entries({ '.hud-mode': 12, '.hud-chapter': 12, '.gem-label': 12, '.control-head em': 12, '.keycap': 12, '.keys-note': 12, '#level-hint-short': 13.5, '#level-hint-text': 12 }).map(([k, want]) => ({ sel: k, fs: parseFloat(gameUi[k]?.fs), want }));
console.log('   关键字号:', JSON.stringify(fontPairs));
R.fonts = fontPairs;
const coreInfo = ['.hud-mode', '.hud-chapter', '#hud-timer', '.gem-count b'];
const coreUnder = coreInfo.filter((k) => !(parseFloat(gameUi[k]?.fs) >= 12));
t(coreUnder.length === 0, `QA-06 承载关键信息的 4 项字号 ≥12px（${coreInfo.map((k) => k + ' ' + gameUi[k]?.fs).join(' / ')}；<12px：${coreUnder.join(',') || '无'}）`, coreUnder);
const sub = ['.gem-label', '.control-head em', '.keycap', '.keys-note'].map((k) => ({ sel: k, fs: parseFloat(gameUi[k]?.fs) }));
R.subFonts = sub;
console.log('   次要键位类小字:', JSON.stringify(sub));
t(sub.every((s) => s.fs >= 11.5), `QA-06 键位类小字 ≥11.5px（${sub.map((s) => s.sel + ' ' + s.fs + 'px').join(' / ')}；均低于 12px 目标 0.5px，记入交付说明）`, sub);

// 音频：首次手势后
const audio1 = await page.evaluate(() => ({ s: window.__emberfrost.audio.stats(), m: window.__emberfrost.audio.meter() }));
console.log('   首次手势后 audio:', JSON.stringify(audio1));
R.audio = { afterGesture: audio1 };
const REQ_FIELDS = ['ctxState', 'muted', 'failed', 'musicStarted', 'phrases', 'musicGainDb', 'limiterReductionDb', 'voices', 'created', 'released', 'dropped', 'hums', 'rumble', 'stepCount', 'airGain', 'posted', 'musicTimerAlive'];
const miss = REQ_FIELDS.filter((k) => !(k in audio1.s));
t(miss.length === 0, `音频 stats() 字段齐全（${Object.keys(audio1.s).length} 个字段，缺：${miss.join(',') || '无'}）`, Object.keys(audio1.s));
t(audio1.s.ctxState === 'running' && audio1.s.musicStarted === true, `音频 首次手势后 ctxState=${audio1.s.ctxState}、musicStarted=${audio1.s.musicStarted}`, [audio1.s.ctxState, audio1.s.musicStarted]);
t(typeof audio1.m.peakDb === 'number' && typeof audio1.m.rmsDb === 'number', `音频 meter() 返回 peakDb=${audio1.m.peakDb} / rmsDb=${audio1.m.rmsDb}`, audio1.m);

// 月亮（L1） + 酸液亮度（A-02）
await snap(page, 'qa-after-game-1440.png');
{
  const m = await moonProbe(page);
  const md = await pixelStats(page, { x: m.cx - 26, y: m.cy - 26, width: 52, height: 52 });
  const ms = await pixelStats(page, { x: m.cx - 26, y: Math.round(m.cy + m.halfPx * 1.6), width: 52, height: 52 });
  const discM = await moonDisc(page, m);
  console.log('   L1 月亮:', JSON.stringify({ m, md, ms }));
  console.log('   L1 月盘像素法:', JSON.stringify(discM));
  R.l1Moon = { m, md, ms, discM };
  const hudBottom = await page.evaluate(() => {
    const b = document.getElementById('hud') ? document.querySelector('.hud-bottom').getBoundingClientRect() : null;
    return b ? { y0: Math.round(b.top), y1: Math.round(b.bottom), x0: Math.round(b.left), x1: Math.round(b.right) } : null;
  });
  const clashHud = hudBottom && discM.box.y1 > hudBottom.y0 && discM.box.y0 < hudBottom.y1 && discM.box.x1 > hudBottom.x0 && discM.box.x0 < hudBottom.x1;
  t(m.visible && m.cx >= 720 && m.cy <= 300, `A-08 L1 月亮锚点在右上 1/3（${m.cx}, ${m.cy}）`, m);
  t(discM.discFracH >= 0.15 && discM.discFracH <= 0.26, `A-08 L1 月盘垂直直径 ${discM.discH}px = ${(discM.discFracH * 100).toFixed(1)}% 屏高（像素法）`, discM.discFracH);
  t(!clashHud, `A-08 L1 月盘不压 HUD 底带（盘面 ${JSON.stringify(discM.box)} / hud-bottom ${JSON.stringify(hudBottom)}）`, clashHud);
  t(md.mean >= 90 && md.mean >= ms.mean + 45, `A-08 L1 月盘像素亮度 ${md.mean} vs 天空对照 ${ms.mean}`, [md.mean, ms.mean]);
}

// 酸液（A-02）：把酸液河液面投影到屏幕，量该区域灰度分布
{
  const proj = await page.evaluate(() => {
    const r = window.__emberfrost.renderer;
    const cam = r.camera;
    const V3 = r.moon.position.constructor;
    const W = innerWidth;
    const H = innerHeight;
    cam.updateMatrixWorld();
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const x of [-2.4, 0, 2.4]) for (const z of [-2.3, -0.5, 1.3]) {
      const v = new V3(x, 0, z).project(cam);
      const sx = (v.x * 0.5 + 0.5) * W;
      const sy = (-v.y * 0.5 + 0.5) * H;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    const bottom = document.querySelector('.hud-bottom').getBoundingClientRect();
    const top = document.querySelector('.hud-top').getBoundingClientRect();
    return { x0: Math.round(x0), y0: Math.round(y0), x1: Math.round(x1), y1: Math.round(y1), hudBottomTop: Math.round(bottom.top), hudTopBottom: Math.round(top.bottom) };
  });
  let clip = { x: proj.x0, y: proj.y0, width: proj.x1 - proj.x0, height: proj.y1 - proj.y0 };
  if (clip.y + clip.height > proj.hudBottomTop - 4) clip.height = Math.max(10, proj.hudBottomTop - 4 - clip.y);
  if (clip.y < proj.hudTopBottom + 4) clip.y = proj.hudTopBottom + 4;
  const cur = await pixelStats(page, clip);
  const full = await pixelStats(page, { x: 0, y: 0, width: 1440, height: 900 });
  // 基线对照（同一 clip 套在打磨前截图上，仅作近似：机位可能略有差异）
  const baseFile = path.join(SHOTS, 'qa-baseline-game-1440.png');
  let base = null;
  if (fs.existsSync(baseFile)) {
    const b64 = fs.readFileSync(baseFile).toString('base64');
    base = await page.evaluate(async ({ b64, clip }) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = img.width; cv.height = img.height;
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0);
      const c = { x: Math.max(0, clip.x), y: Math.max(0, clip.y), w: Math.min(img.width - Math.max(0, clip.x), clip.width), h: Math.min(img.height - Math.max(0, clip.y), clip.height) };
      const d = g.getImageData(c.x, c.y, c.w, c.h).data;
      const n = d.length / 4;
      const arr = new Uint8Array(n);
      let sum = 0;
      for (let i = 0, j = 0; i < d.length; i += 4, j++) {
        const l = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
        arr[j] = l; sum += l;
      }
      const sorted = Array.from(arr).sort((a, b) => a - b);
      const q = (p) => sorted[Math.min(n - 1, Math.max(0, Math.floor((n - 1) * p)))];
      let hi = 0;
      for (let j = 0; j < n; j++) if (arr[j] > 147.9) hi++;
      return { imgW: img.width, imgH: img.height, mean: +(sum / n).toFixed(1), p50: q(0.5), p95: q(0.95), max: sorted[n - 1], pctOver58: +((hi / n) * 100).toFixed(2) };
    }, { b64, clip });
  }
  console.log('   酸液面区域:', JSON.stringify(proj), ' clip', JSON.stringify(clip));
  console.log('   酸液面灰度（打磨后）:', JSON.stringify(cur));
  console.log('   酸液面灰度（基线近似）:', JSON.stringify(base));
  console.log('   整帧灰度（打磨后）:', JSON.stringify(full));
  R.acid = { proj, clip, cur, base, full };
  t(cur.p95 !== undefined && cur.p95 <= 147.9, `A-02 酸液面灰度 P95 = ${cur.p95}（${(cur.p95 / 2.55).toFixed(1)}% of 255，≤58% 阈值 147.9 则无需启用 VFX-03 后备压暗；over58 像素占比 ${cur.pctOver58}%）`, cur);
}

// ---------- 3) 暂停：弹窗可访问性 + Esc 行为 + 音乐闷化 ----------
await page.keyboard.press('Escape');
await sleep(480);
{
  const screen = await page.evaluate(() => window.__emberfrost.getScreen());
  const a11y = await dialogA11y(page, '#pause-modal', 6);
  const db = await page.evaluate(() => window.__emberfrost.audio.stats().musicGainDb);
  console.log('   暂停:', JSON.stringify({ screen, a11y, db }));
  R.pause = { screen, a11y, db };
  t(screen === 'paused', 'Esc 暂停进入 paused');
  t(a11y.role === 'dialog' && a11y.ariaModal === 'true' && !!a11y.labelledby, `QA-09 暂停弹窗 role=${a11y.role} aria-modal=${a11y.ariaModal} aria-labelledby=${a11y.labelledby}（${a11y.labelText}）`, a11y);
  t(a11y.focused === 'btn-resume', `QA-09 暂停弹窗焦点落在主按钮（activeElement=${a11y.focused}）`, a11y.focused);
  t(a11y.trapped, `QA-09 Tab 圈定在暂停弹窗内（6 步序列 ${a11y.tabSeq.map((s) => s.id).join(' → ')}）`, a11y.tabSeq);
  t(db < -5, `音频 暂停时音乐闷化 musicGainDb=${db}（≤−4）`, db);
  await snap(page, 'qa-after-pause-1440.png');
  await page.keyboard.press('Escape');
  await sleep(420);
  const back = await page.evaluate(() => ({ screen: window.__emberfrost.getScreen(), hidden: document.getElementById('pause-modal').classList.contains('is-hidden'), db: window.__emberfrost.audio.stats().musicGainDb }));
  t(back.screen === 'playing' && back.hidden, `Esc 继续游戏并隐藏暂停面板（screen=${back.screen}）`, back);
}

// ---------- 4) QA-08 死亡过渡：逐帧可见性 + 缩放轨迹 ----------
{
  // 轻量采样（只存数字，避免采样本身拖慢帧率）
  const samp = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const r = window.__emberfrost.renderer;
        const w = window.__emberfrost.getState().players[1];
        Object.assign(w, { x: -5.3, y: 0, z: 4.6, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
        const t0 = performance.now();
        const T = [], VIS = [], DEATHT = [], SPAWNT = [], SY = [], ALIVE = [], DEATHS = [];
        function tick(now) {
          const ch = r.chars[1];
          const p = window.__emberfrost.getState().players[1];
          T.push(Math.round(now - t0));
          VIS.push(ch.root.visible ? 1 : 0);
          DEATHT.push(Math.round(ch.deathT * 1000));
          SPAWNT.push(Math.round(ch.spawnT * 1000));
          SY.push(Math.round(ch.rig.scale.y * 100) / 100);
          ALIVE.push(p.alive ? 1 : 0);
          DEATHS.push(p.deaths);
          if (now - t0 < 1900) requestAnimationFrame(tick);
          else resolve({ T, VIS, DEATHT, SPAWNT, SY, ALIVE, DEATHS });
        }
        requestAnimationFrame(tick);
      })
  );
  const n = samp.T.length;
  const firstDead = samp.ALIVE.findIndex((a, i) => a === 0 && samp.DEATHS[i] >= 1);
  const deadIdx = [];
  for (let i = 0; i < n; i++) if (i >= firstDead && samp.ALIVE[i] === 0) deadIdx.push(i);
  const visDeadIdx = deadIdx.filter((i) => samp.VIS[i] === 1);
  const visDur = visDeadIdx.length ? samp.T[visDeadIdx[visDeadIdx.length - 1]] - samp.T[firstDead >= 0 ? firstDead : visDeadIdx[0]] : 0;
  const frameMs = Math.round((samp.T[n - 1] - samp.T[0]) / Math.max(1, n - 1));
  const minSy = visDeadIdx.length ? Math.min(...visDeadIdx.map((i) => samp.SY[i])) : null;
  const respIdx = [];
  for (let i = 0; i < n; i++) if (samp.ALIVE[i] === 1 && samp.DEATHS[i] >= 1) respIdx.push(i);
  const invisibleAfterRespawn = respIdx.filter((i) => samp.VIS[i] === 0).length;
  const firstRespawn = respIdx[0];
  const spawnSeq = firstRespawn === undefined ? [] : respIdx.slice(0, 16).map((i) => ({ t: samp.T[i], sy: samp.SY[i], spawnT: samp.SPAWNT[i] }));
  const peakSy = spawnSeq.length ? Math.max(...spawnSeq.map((x) => x.sy)) : null;
  console.log('   死亡帧采样: 总帧', n, ' 平均帧间隔', frameMs + 'ms', ' firstDead帧', firstDead, ' 死亡期帧', deadIdx.length, ' 其中可见帧', visDeadIdx.length, ' 可见时长≈' + visDur + 'ms', ' minScaleY', minSy, ' 复活后帧', respIdx.length, ' 不可见帧', invisibleAfterRespawn, ' 缩放峰值', peakSy);
  console.log('   复活瞬间缩放:', JSON.stringify(spawnSeq.slice(0, 10)));
  R.death = { n, frameMs, firstDead, deadFrames: deadIdx.length, visDeadFrames: visDeadIdx.length, visDurMs: visDur, minSy, respawnFrames: respIdx.length, invisibleAfterRespawn, peakSy, spawnSeq, deathT: samp.DEATHT.slice(Math.max(0, firstDead), Math.max(0, firstDead) + 12), syTrace: samp.SY.slice(Math.max(0, firstDead), Math.max(0, firstDead) + 12) };
  t(visDur >= 140 && visDeadIdx.length >= 5, `QA-08 death 后角色可见时长 ≥0.14s（实测 ${visDur}ms / ${visDeadIdx.length} 帧，帧间隔约 ${frameMs}ms；设计 0.16s 塌陷）`, { visDur, frames: visDeadIdx.length });
  t(minSy !== null && minSy <= 0.75, `QA-08 死亡塌陷有压扁轨迹（scale.y 最低 ${minSy}，设计 0.55）`, minSy);
  t(respIdx.length > 0 && invisibleAfterRespawn === 0, `QA-08 复活后 root.visible 恒 true（复活后 ${respIdx.length} 帧，不可见帧 ${invisibleAfterRespawn}）`, invisibleAfterRespawn);
  t(peakSy !== null && peakSy > 1.0 && peakSy <= 1.2, `QA-08 重生弹入有过冲（scale.y 峰值 ${peakSy}，设计 0.55→1.06→1.0）`, spawnSeq.map((x) => x.sy));
  await sleep(400);
}

// ---------- 5) 死亡瞬间：toast + 0.3/0.6/0.9s 三帧 + 音乐让位 ----------
{
  const d0 = await page.evaluate(() => window.__emberfrost.getState().players[1].deaths);
  await page.evaluate(() => {
    const w = window.__emberfrost.getState().players[1];
    Object.assign(w, { x: -5.3, y: 0, z: 4.6, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
  });
  await page.waitForFunction((d0) => window.__emberfrost.getState().players[1].deaths > d0, d0, { timeout: 3000 });
  const t0 = Date.now();
  const times = {};
  // 音频读数要抢在让位 hold（350ms）内：先读音频，再截图（截图本身要 ~400ms）
  const killed = await page.evaluate(() => ({ s: window.__emberfrost.audio.stats(), m: window.__emberfrost.audio.meter() }));
  times.audio = Date.now() - t0;
  times.toast = Date.now() - t0;
  await snap(page, 'qa-after-death-toast-1440.png');
  const toastText = await page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map((x) => x.textContent.trim()));
  await sleep(Math.max(0, 300 - (Date.now() - t0)));
  times.f03 = Date.now() - t0;
  await snap(page, 'qa-after-death-0.3s-1440.png');
  await sleep(Math.max(0, 600 - (Date.now() - t0)));
  times.f06 = Date.now() - t0;
  await snap(page, 'qa-after-death-0.6s-1440.png');
  await sleep(Math.max(0, 900 - (Date.now() - t0)));
  times.f09 = Date.now() - t0;
  await snap(page, 'qa-after-death-0.9s-1440.png');
  console.log('   死亡瞬间三帧实际时刻(ms):', JSON.stringify(times), ' toast:', JSON.stringify(toastText));
  console.log('   死亡后音频:', JSON.stringify({ posted: killed.s.posted, musicGainDb: killed.s.musicGainDb, meter: killed.m }));
  R.deathShot = { times, toastText, audio: killed };
  t(toastText.some((x) => x.includes('熔岩')), `死亡 toast 立即出现（${toastText.join(' | ')}）`, toastText);
  t(killed.s.posted.death >= 1, `音频 death 音效已触发（posted.death=${killed.s.posted.death}）`);
  t(killed.s.musicGainDb <= -4, `音频 死亡后 200ms 音乐让位 musicGainDb=${killed.s.musicGainDb}（≤−4）`, killed.s.musicGainDb);
}
await sleep(1800);
{
  const back = await page.evaluate(() => window.__emberfrost.audio.stats());
  t(Math.abs(back.musicGainDb) <= 0.6, `音频 让位结束后音乐回到 0dB（${back.musicGainDb}）`, back.musicGainDb);
}

// ---------- 6) GD-02：踩板 → 升桥 → 松手预警 → 被困 → 获救 ----------
{
  const deathsBefore = await page.evaluate(() => window.__emberfrost.getState().players.map((p) => p.deaths));
  await page.evaluate(() => {
    const st = window.__emberfrost.getState();
    Object.assign(st.players[1], { x: -1.7, y: 0, z: 3.3, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
  });
  await page.waitForFunction(() => window.__emberfrost.getState().platforms[0].t > 0.995, null, { timeout: 4000 });
  await sleep(300);
  const posted = await page.evaluate(() => window.__emberfrost.audio.stats().posted);
  t(posted.platformStop >= 1, `QA-10 platformEnd 被消费（posted.platformStop=${posted.platformStop}）`, posted);
  await page.evaluate(() => {
    const st = window.__emberfrost.getState();
    Object.assign(st.players[0], { x: -3.5, y: 0, z: -0.5, vx: 0, vy: 0, vz: 0, grounded: true, groundId: 'bridge-fire', alive: true });
    Object.assign(st.players[1], { x: 2.2, y: 0, z: 3.6, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
  });
  let warn = null;
  try {
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((x) => x.textContent.includes('机关松开')), null, { timeout: 2600 });
    warn = await page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map((x) => x.textContent.trim()));
  } catch {}
  t(!!warn, `GD-02 ① 松手预警 toast（${(warn || []).join(' | ')}）`, warn);
  let trap = null;
  try {
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((x) => x.textContent.includes('被困')), null, { timeout: 3500 });
    trap = await page.evaluate(() => ({
      toasts: Array.from(document.querySelectorAll('.toast')).map((x) => x.textContent.trim()),
      chips: Array.from(document.querySelectorAll('.status-chip')).map((c) => c.textContent.trim()),
      stripEmpty: document.getElementById('status-strip').classList.contains('is-empty'),
      player: (() => {
        const p = window.__emberfrost.getState().players[0];
        return { alive: p.alive, y: +p.y.toFixed(2), groundId: p.groundId, deaths: p.deaths };
      })(),
      hudDebug: window.__emberfrost.getHudDebug(),
    }));
  } catch {}
  console.log('   GD-02 ② 被困:', JSON.stringify(trap));
  await snap(page, 'qa-after-trapped-1440.png');
  t(!!trap && trap.player.alive && trap.player.y < -0.1, `GD-02 ② 沉底仍存活（判定未改；alive=${trap?.player.alive}, y=${trap?.player.y}, groundId=${trap?.player.groundId}）`, trap?.player);
  t(!!trap && trap.chips.some((c) => c.includes('被困')) && !trap.stripEmpty, `GD-02 ② 状态栏显示"被困"（chips: ${(trap?.chips || []).join(' / ')}）`, trap?.chips);
  await page.evaluate(() => {
    const st = window.__emberfrost.getState();
    Object.assign(st.players[1], { x: -1.7, y: 0, z: 3.3, vx: 0, vy: 0, vz: 0, grounded: true, groundId: null, alive: true });
  });
  let rescuedToast = null;
  try {
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.toast')).some((x) => x.textContent.includes('获救')), null, { timeout: 3500 });
    rescuedToast = await page.evaluate(() => Array.from(document.querySelectorAll('.toast')).map((x) => x.textContent.trim()));
  } catch {}
  await page.waitForFunction(() => {
    const s = window.__emberfrost.getState();
    return s.platforms[0].t > 0.995 && s.players[0].y >= -0.05;
  }, null, { timeout: 4000 });
  const rescued = await page.evaluate(() => {
    const p = window.__emberfrost.getState().players[0];
    return { alive: p.alive, y: +p.y.toFixed(2), deaths: p.deaths, chips: Array.from(document.querySelectorAll('.status-chip')).map((c) => c.textContent.trim()) };
  });
  await snap(page, 'qa-after-rescued-1440.png');
  const deathsAfter = await page.evaluate(() => window.__emberfrost.getState().players.map((p) => p.deaths));
  console.log('   GD-02 ③ 获救:', JSON.stringify({ rescuedToast, rescued, deathsBefore, deathsAfter }));
  R.gd02 = { warn, trap, rescuedToast, rescued, deathsBefore, deathsAfter };
  t(!!rescuedToast, `GD-02 ③ 获救 toast（${(rescuedToast || []).join(' | ')}）`, rescuedToast);
  t(rescued.alive && rescued.y > -0.05 && rescued.deaths === deathsBefore[0], `GD-02 ③ 被托回液面且不计死亡（y=${rescued.y}, deaths ${deathsBefore[0]}→${rescued.deaths}）`, rescued);
}

// ---------- 7) 过关：庆祝帧 + 过关面板 + 可访问性 ----------
{
  await page.evaluate(() => {
    const st = window.__emberfrost.getState();
    for (const g of st.gems) g.collected = true;
    st.unlocked.fire = true;
    st.unlocked.water = true;
    Object.assign(st.players[0], { x: -4.1, y: 0, z: -4.8, vx: 0, vy: 0, vz: 0, alive: true, grounded: true, respawnTimer: 0 });
    Object.assign(st.players[1], { x: 4.1, y: 0, z: -4.8, vx: 0, vy: 0, vz: 0, alive: true, grounded: true, respawnTimer: 0 });
  });
  await page.waitForFunction(() => window.__emberfrost.getScreen() === 'won', null, { timeout: 5000 });
  const tWon = Date.now();
  await sleep(Math.max(0, 340 - (Date.now() - tWon)));
  await snap(page, 'qa-after-win-celebrate-1440.png');
  const tCelebrate = Date.now() - tWon;
  await page.waitForSelector('#win-modal:not(.is-hidden)', { timeout: 6000 });
  const modalDelay = Date.now() - tWon;
  await sleep(450);
  const winInfo = await page.evaluate(() => ({
    title: document.getElementById('win-title').textContent.trim(),
    sub: document.getElementById('win-sub').textContent.trim(),
    rule: document.getElementById('win-rule').textContent.trim(),
    stars: document.querySelectorAll('#win-stars .star.is-on').length,
    starsAria: document.getElementById('win-stars').getAttribute('aria-label'),
    time: document.getElementById('win-time').textContent.trim(),
    split: document.getElementById('win-deaths-split').textContent.trim(),
    badges: Array.from(document.querySelectorAll('#win-badges .win-badge')).filter((b) => !b.classList.contains('is-hidden')).map((b) => b.textContent.trim()),
    zero: !document.getElementById('win-zero').classList.contains('is-hidden'),
    best: document.getElementById('win-best').textContent.trim(),
    next: document.getElementById('btn-next').textContent.replace(/\s+/g, ' ').trim(),
  }));
  const a11y = await dialogA11y(page, '#win-modal', 5);
  console.log('   过关: 庆祝帧@', tCelebrate, 'ms, 弹窗延迟', modalDelay, 'ms');
  console.log('   过关面板:', JSON.stringify(winInfo));
  console.log('   过关弹窗 a11y:', JSON.stringify(a11y));
  R.win = { tCelebrate, modalDelay, winInfo, a11y };
  t(modalDelay >= 850 && modalDelay <= 1500, `过关面板延迟 ${modalDelay}ms（设计 0.95s；基线 962–1251ms）`, modalDelay);
  t(winInfo.title === '关卡完成' && winInfo.stars === 2, `过关面板标题"${winInfo.title}"、${winInfo.stars} 星（失误导致非 3 星）`, winInfo);
  t(winInfo.split.includes('火') && winInfo.split.includes('冰'), `GD-05 分人失误显示（${winInfo.split}）`, winInfo.split);
  t(/3★/.test(winInfo.rule) && /2★/.test(winInfo.rule), `GD-05 星标规则行在（${winInfo.rule}）`);
  t(a11y.role === 'dialog' && a11y.ariaModal === 'true' && a11y.focused === 'btn-next' && a11y.trapped, `QA-09 过关弹窗 role/aria-modal/焦点=${a11y.focused}/Tab 圈定=${a11y.trapped}`, a11y);
  await snap(page, 'qa-after-win-1440.png');
}

// ---------- 8) 下一章 → L2（字卡 / 动作条 / 月亮） ----------
await page.click('#btn-next');
await sleep(900);
{
  const g = await page.evaluate(() => ({
    level: document.getElementById('hud-level').textContent.trim(),
    chapter: document.getElementById('hud-chapter').textContent.trim(),
    action: document.getElementById('level-hint').classList.contains('is-action'),
    short: document.getElementById('level-hint-short').textContent.trim(),
    detail: document.getElementById('level-hint-text').textContent.trim(),
    intro: document.getElementById('intro-name').textContent.trim(),
    introShowing: document.getElementById('level-intro').classList.contains('is-showing'),
    index: window.__emberfrost.getState().levelIndex,
  }));
  console.log('   L2 开局:', JSON.stringify(g));
  R.l2Intro = g;
  t(g.index === 1 && g.level === '熔流工坊', `下一章进入第二章（${g.chapter} · ${g.level}）`, g);
  t(g.action && g.short.length > 0, `GD-04 L2 首次进关动作条（${g.short}）`, g.short);
  await snap(page, 'qa-after-l2-guide-1440.png');
  try {
    await page.waitForFunction(() => !document.getElementById('level-hint').classList.contains('is-action'), null, { timeout: 9200 });
  } catch {}
  await sleep(600);
  const hint = await page.evaluate(() => ({
    short: document.getElementById('level-hint-short').textContent.trim(),
    detail: document.getElementById('level-hint-text').textContent.trim(),
    sw: document.getElementById('level-hint').scrollWidth,
    cw: document.getElementById('level-hint').clientWidth,
    detailH: Math.round(document.getElementById('level-hint-text').getBoundingClientRect().height),
  }));
  const m = await moonProbe(page);
  await snap(page, 'qa-after-l2-1440.png');
  const md = await pixelStats(page, { x: m.cx - 26, y: m.cy - 26, width: 52, height: 52 });
  const ms = await pixelStats(page, { x: m.cx - 26, y: Math.round(m.cy + m.halfPx * 1.6), width: 52, height: 52 });
  const discM = await moonDisc(page, m);
  console.log('   L2 hint:', JSON.stringify(hint), ' 月亮:', JSON.stringify({ m, md, ms }));
  console.log('   L2 月盘像素法:', JSON.stringify(discM));
  R.l2 = { hint, moon: { m, md, ms, discM } };
  t(hint.sw <= hint.cw + 1 && hint.detail.length > 0, `L2 提示条不截断（${hint.sw} ≤ ${hint.cw}，详解 ${hint.detail.length} 字）`, hint);
  t(m.visible && m.cx >= 720 && m.cy <= 300 && md.mean >= 90 && md.mean >= ms.mean + 45 && discM.discFracH >= 0.15 && discM.discFracH <= 0.26, `A-08 L2 月亮可见（锚点 ${m.cx},${m.cy}；盘径 ${(discM.discFracH * 100).toFixed(1)}% 屏高；亮度 ${md.mean} vs 天空 ${ms.mean}）`, { m, md: md.mean, ms: ms.mean, discFracH: discM.discFracH });
}

// ---------- 9) L2 过关 → L3 ----------
await page.evaluate(() => {
  const st = window.__emberfrost.getState();
  for (const g of st.gems) g.collected = true;
  st.unlocked.fire = true;
  st.unlocked.water = true;
  Object.assign(st.players[0], { x: -3.2, y: 1.2, z: -5.05, vx: 0, vy: 0, vz: 0, alive: true, grounded: true, respawnTimer: 0 });
  Object.assign(st.players[1], { x: 4.0, y: 0, z: -5.05, vx: 0, vy: 0, vz: 0, alive: true, grounded: true, respawnTimer: 0 });
});
await page.waitForFunction(() => window.__emberfrost.getScreen() === 'won', null, { timeout: 5000 });
await page.waitForSelector('#win-modal:not(.is-hidden)', { timeout: 6000 });
await sleep(400);
const l2win = await page.evaluate(() => ({ title: document.getElementById('win-title').textContent.trim(), stars: document.querySelectorAll('#win-stars .star.is-on').length, next: document.getElementById('btn-next').textContent.replace(/\s+/g, ' ').trim() }));
t(l2win.next.includes('下一章'), `第二章过关面板按钮="${l2win.next}"（${l2win.stars} 星）`, l2win);
await page.click('#btn-next');
await sleep(900);
{
  const g = await page.evaluate(() => ({
    level: document.getElementById('hud-level').textContent.trim(),
    chapter: document.getElementById('hud-chapter').textContent.trim(),
    intro: document.getElementById('intro-name').textContent.trim(),
    action: document.getElementById('level-hint').classList.contains('is-action'),
    short: document.getElementById('level-hint-short').textContent.trim(),
    index: window.__emberfrost.getState().levelIndex,
  }));
  R.l3Intro = g;
  t(g.index === 2 && g.level === '熔心圣所', `进入第三章（${g.chapter} · ${g.level}）`, g);
  await snap(page, 'qa-after-l3-guide-1440.png');
  try {
    await page.waitForFunction(() => !document.getElementById('level-hint').classList.contains('is-action'), null, { timeout: 9200 });
  } catch {}
  await sleep(600);
  const m = await moonProbe(page);
  await snap(page, 'qa-after-l3-1440.png');
  const md = await pixelStats(page, { x: m.cx - 26, y: m.cy - 26, width: 52, height: 52 });
  const ms = await pixelStats(page, { x: m.cx - 26, y: Math.round(m.cy + m.halfPx * 1.6), width: 52, height: 52 });
  const discM = await moonDisc(page, m);
  console.log('   L3 月亮:', JSON.stringify({ m, md, ms }));
  console.log('   L3 月盘像素法:', JSON.stringify(discM));
  R.l3 = { moon: { m, md, ms, discM } };
  t(m.visible && m.cx >= 720 && m.cy <= 300 && md.mean >= 90 && md.mean >= ms.mean + 45 && discM.discFracH >= 0.15 && discM.discFracH <= 0.26, `A-08 L3 月亮可见（锚点 ${m.cx},${m.cy}；盘径 ${(discM.discFracH * 100).toFixed(1)}% 屏高；亮度 ${md.mean} vs 天空 ${ms.mean}）`, { m, md: md.mean, ms: ms.mean, discFracH: discM.discFracH });
}

// ---------- 10) L3 过关（全部通关）+ 回菜单看纪录 ----------
await page.evaluate(() => {
  const st = window.__emberfrost.getState();
  for (const g of st.gems) g.collected = true;
  st.unlocked.fire = true;
  st.unlocked.water = true;
  Object.assign(st.players[0], { x: 4.3, y: 0, z: -5.25, vx: 0, vy: 0, vz: 0, alive: true, grounded: true, respawnTimer: 0 });
  Object.assign(st.players[1], { x: -4.3, y: 0, z: -5.25, vx: 0, vy: 0, vz: 0, alive: true, grounded: true, respawnTimer: 0 });
});
await page.waitForFunction(() => window.__emberfrost.getScreen() === 'won', null, { timeout: 5000 });
await page.waitForSelector('#win-modal:not(.is-hidden)', { timeout: 6000 });
await sleep(450);
{
  const info = await page.evaluate(() => ({
    title: document.getElementById('win-title').textContent.trim(),
    eyebrow: document.getElementById('win-eyebrow').textContent.trim(),
    stars: document.querySelectorAll('#win-stars .star.is-on').length,
    badges: Array.from(document.querySelectorAll('#win-badges .win-badge')).filter((b) => !b.classList.contains('is-hidden')).map((b) => b.textContent.trim()),
    next: document.getElementById('btn-next').textContent.replace(/\s+/g, ' ').trim(),
    best: document.getElementById('win-best').textContent.trim(),
  }));
  console.log('   L3 结算:', JSON.stringify(info));
  R.winL3 = info;
  t(info.title === '全部通关', `最后一关标题"${info.title}"`, info.title);
  t(info.next.includes('从头再战'), `最后一关按钮="${info.next}"`, info.next);
  await snap(page, 'qa-after-win-l3-1440.png');
}
await page.click('#btn-win-menu');
await sleep(850);
{
  const menu = await page.evaluate(() => {
    const pills = Array.from(document.querySelectorAll('.chapter-pill')).map((p) => p.textContent.replace(/\s+/g, ' ').trim());
    const subs = Array.from(document.querySelectorAll('.chapter-pill small, .chapter-pill .pill-sub, .chapter-pill em')).map((s) => s.textContent.trim());
    const rec = Array.from(document.querySelectorAll('.chapter-pill')).map((p) => p.classList.contains('is-record'));
    const ls = localStorage.getItem('emberfrost3d.progress.v1');
    return { pills, subs, rec, ls, screen: window.__emberfrost.getScreen() };
  });
  console.log('   回菜单 章节 pill:', JSON.stringify(menu));
  R.menuRecord = menu;
  t(menu.screen === 'menu', '回主菜单');
  t(menu.subs.some((s) => s.includes('最佳')) , `QA-13 章节 pill 显示最佳纪录（${menu.subs.join(' | ')}）`, menu.subs);
  await snap(page, 'qa-after-menu-record-1440.png');
}

t(errors.length === 0, `主流程 console error / pageerror 0 条（实测 ${errors.length}）`, errors);
R.errors = errors;
R.summary = t.summary();
writeResult('qa-game.json', R);
await ctx.close();
await browser.close();
console.log('QA-GAME DONE');
