// 第一人称联机验收（联机独占视角 + 交互 + 第 4–6 章实拍）
// 覆盖：真实点击锁定 → 真实鼠标 yaw/pitch 增量 → 视线相对 W/A 位移 → 俯仰 ±85° 限位与 roll=0
// → Esc 解锁/再 Esc 离开确认/取消/重锁/未锁定时鼠标无效 → 队友指示器 → 第 4–6 章新房间第一人称
// 与截图 → 800×600 六章菜单无滚动。运行前需 8787 服务（BASE_URL 可覆盖）。
import { launchBrowser } from './_browser.mjs';
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787/';
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });

const browser = await launchBrowser([
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling',
]);
const errors = [];
async function makePage(tag, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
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
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 15000 });
  return page;
}
const assert = (cond, msg) => {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
  console.log('ok -', msg);
};
const getFp = (page) => page.evaluate(() => window.__emberfrost.getFp());
const getState = (page) => page.evaluate(() => window.__emberfrost.getState());
const norm = (x, z) => {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
};

const host = await makePage('host');
const guest = await makePage('guest');

async function createAndStart(levelIndex, expectName) {
  await host.click(`.chapter-pill[data-level="${levelIndex}"]`);
  await host.waitForFunction(
    (idx) => document.querySelector(`.chapter-pill[data-level="${idx}"]`).classList.contains('is-active'),
    levelIndex,
    { timeout: 4000 }
  );
  await host.waitForTimeout(220);
  await host.click('#btn-online');
  await host.waitForSelector('#lobby-overlay:not(.is-hidden)');
  await host.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 8000 });
  await host.click('#btn-create-room');
  await host.waitForSelector('#create-room-view:not(.is-hidden)');
  const code = (await host.textContent('#room-code')).trim();
  await guest.click('#btn-online');
  await guest.waitForSelector('#lobby-overlay:not(.is-hidden)');
  await guest.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 8000 });
  await guest.click('#tab-join');
  await guest.fill('#join-code', code);
  await guest.click('#btn-join-room');
  await guest.waitForSelector('#join-room-view:not(.is-hidden)');
  await host.waitForFunction(() => !document.getElementById('btn-start-online').disabled, null, { timeout: 5000 });
  await host.click('#btn-start-online');
  await host.waitForFunction(
    (idx) => window.__emberfrost.getScreen() === 'playing' && window.__emberfrost.getState()?.levelIndex === idx,
    levelIndex,
    { timeout: 8000 }
  );
  await guest.waitForFunction(
    (idx) => window.__emberfrost.getScreen() === 'playing' && window.__emberfrost.getState()?.levelIndex === idx,
    levelIndex,
    { timeout: 8000 }
  );
  assert((await host.textContent('#hud-level')).trim() === expectName, `大厅起始章节 ${levelIndex + 1} 开局 → ${expectName}（房主）`);
  assert((await guest.textContent('#hud-level')).trim() === expectName, `大厅起始章节 ${levelIndex + 1} 开局 → ${expectName}（队友）`);
}

async function leaveRoom(testCancel = false) {
  // 若锁着指针，先 Esc 解锁（Esc 在锁定中只释放鼠标，不弹确认）
  const fp = await getFp(host);
  if (fp.locked) {
    await host.keyboard.press('Escape');
    await host.waitForFunction(() => window.__emberfrost.getFp().locked === false, null, { timeout: 3000 });
    await host.waitForTimeout(320);
  }
  await host.click('#btn-leave-room');
  await host.waitForFunction(() => window.__emberfrost.getScreen() === 'leave-confirm', null, { timeout: 4000 });
  if (testCancel) {
    await host.click('#btn-peer-cancel');
    await host.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 4000 });
    await host.click('#btn-leave-room');
    await host.waitForFunction(() => window.__emberfrost.getScreen() === 'leave-confirm', null, { timeout: 4000 });
  }
  await host.click('#btn-peer-ok');
  await host.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
  await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'peer-left', null, { timeout: 5000 });
  await guest.click('#btn-peer-ok');
  await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
  await host.waitForTimeout(200);
}

// ===========================================================================
// A. 第一章：第一人称交互（真实鼠标/键盘）
// ===========================================================================
await createAndStart(0, '余烬前庭');
await host.waitForTimeout(500);
await guest.waitForTimeout(500);

const fpStart = await getFp(host);
assert(fpStart.active === true && fpStart.selfVisible === false && fpStart.teammateVisible === true, '房主第一人称：自己模型隐藏 / 队友可见');
assert(fpStart.locked === false && fpStart.lockState === 'unlocked', '开局未锁定（等待玩家点击画面）');
assert(await host.evaluate(() => document.getElementById('fp-lock-hint').classList.contains('is-on')), '未锁定：显示“点击画面锁定鼠标”提示');
assert(await host.evaluate(() => !document.getElementById('fp-crosshair').classList.contains('is-on')), '未锁定：准星不显示');
await host.screenshot({ path: path.join(OUT, 'fp-l1-unlocked.png') });

// 未锁定时鼠标移动不得改变视角（负向断言）
const yawUnlocked0 = fpStart.yaw;
await host.mouse.move(600, 300);
await host.mouse.move(900, 520);
await host.waitForTimeout(120);
assert(Math.abs((await getFp(host)).yaw - yawUnlocked0) < 1e-9, '未锁定指针时移动鼠标不转动视角');

// 真实点击画面 → 指针锁定
await host.click('#fp-lock-layer');
await host.waitForFunction(() => window.__emberfrost.getFp().locked === true, null, { timeout: 3000 });
await host.waitForTimeout(140); // 越过锁后丢弃的 2 个 rAF 帧
const fpLocked = await getFp(host);
assert(fpLocked.lockState === 'locked', '点击画面后进入指针锁定');
assert(await host.evaluate(() => document.pointerLockElement === document.getElementById('canvas-host')), 'pointerLockElement 指向 3D 画布宿主 #canvas-host');

// 准星：出现且在视口中心 ±2px
const chInfo = await host.evaluate(() => {
  const el = document.getElementById('fp-crosshair');
  const b = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return { on: el.classList.contains('is-on'), cx: b.left + b.width / 2, cy: b.top + b.height / 2, vis: cs.visibility, op: parseFloat(cs.opacity) };
});
assert(chInfo.on && chInfo.vis === 'visible' && chInfo.op > 0.5, '锁定后准星可见（opacity>0.5）');
assert(Math.abs(chInfo.cx - 720) <= 2 && Math.abs(chInfo.cy - 450) <= 2, `准星位于视口中心（${chInfo.cx.toFixed(1)}, ${chInfo.cy.toFixed(1)}）`);
assert(await host.evaluate(() => !document.getElementById('fp-lock-hint').classList.contains('is-on')), '锁定后锁定提示隐藏');
// 眼高与 FOV（直读相机与规格值对照）
const eye = { eyeY: fpLocked.eyeY, selfY: fpLocked.selfY, camY: fpLocked.camera[1], offsetY: fpLocked.offsetY, fov: fpLocked.fov };
assert(Math.abs(eye.eyeY - (eye.selfY + 1.0 + eye.offsetY)) < 0.02 && Math.abs(eye.camY - eye.eyeY) < 0.03, `相机眼高 = 脚底 + 1.000 + offsetY（eyeY=${eye.eyeY.toFixed(3)}）`);
assert(Math.abs(eye.fov - 60) < 0.01, '第一人称垂直 FOV = 60°');
await host.screenshot({ path: path.join(OUT, 'fp-l1-locked.png') });

// 真实鼠标水平移动 dx=+100px → yaw −= 100×0.0010 rad
const s = fpLocked.sensRadPerPx;
assert(Math.abs(s - 0.001) < 1e-6 && Math.abs(fpLocked.sensMul - 1) < 1e-6, '默认灵敏度 0.0010 rad/px × 倍率 1.0');
const y0 = fpLocked.yaw;
const p0 = fpLocked.pitch;
await host.mouse.move(820, 450, { steps: 4 });
await host.waitForTimeout(100);
const fpX = await getFp(host);
assert(Math.abs(fpX.yaw - (y0 - 100 * s)) < 0.012, `水平鼠标 +100px → yaw −0.100 rad（实测 Δ=${(fpX.yaw - y0).toFixed(4)}）`);
assert(Math.abs(fpX.pitch - p0) < 0.004, '纯水平移动不改变俯仰');

// 真实鼠标垂直移动 dy=−50px → pitch += 50×0.0010 rad
await host.mouse.move(820, 400, { steps: 5 });
await host.waitForTimeout(100);
const fpY = await getFp(host);
assert(Math.abs(fpY.pitch - (p0 - -50 * s)) < 0.012, `垂直鼠标 −50px → pitch +0.050 rad（实测 Δ=${(fpY.pitch - p0).toFixed(4)}）`);

// 队友指示器：视野外→边缘箭头，视野内→名牌（转正对队友后断言名牌 + 文本）
const ally0 = await host.evaluate(() => {
  const tag = document.getElementById('fp-ally-tag');
  const arrow = document.getElementById('fp-ally-arrow');
  return { tagOn: tag.classList.contains('is-on'), arrowOn: arrow.classList.contains('is-on') };
});
assert(ally0.tagOn !== ally0.arrowOn, `队友指示器工作（${ally0.tagOn ? '视野内名牌' : '视野外边缘箭头'}）`);
// 向右转：鼠标 x 820→1400（+580px → yaw −0.580rad）→ 面向 +X 的队友
for (const x of [920, 1020, 1120, 1220, 1320, 1400]) await host.mouse.move(x, 400);
await host.waitForTimeout(160);
const ally = await host.evaluate(() => {
  const tag = document.getElementById('fp-ally-tag');
  const arrow = document.getElementById('fp-ally-arrow');
  return {
    tagOn: tag.classList.contains('is-on'),
    tagVis: getComputedStyle(tag).visibility,
    tagOp: parseFloat(getComputedStyle(tag).opacity),
    tagText: tag.textContent.replace(/\s+/g, ' ').trim(),
    arrowOn: arrow.classList.contains('is-on'),
  };
});
assert(ally.tagOn && ally.tagVis === 'visible' && ally.tagOp > 0.5 && /冰女孩/.test(ally.tagText), `转正对队友后显示名牌（“${ally.tagText}”）`);
assert(ally.arrowOn === false, '队友在视野内时不显示边缘箭头');

// 视线相对移动：当前 yaw≈−1.40（面向 +X 略偏 −Z）
const fpAim = await getFp(host);
const before = (await getState(host)).players[0];
await host.keyboard.down('KeyW');
await host.waitForTimeout(380);
await host.keyboard.up('KeyW');
await host.waitForTimeout(320);
const afterW = (await getState(host)).players[0];
const [fwdX, fwdZ] = [-Math.sin(fpAim.yaw), -Math.cos(fpAim.yaw)];
const dW = [afterW.x - before.x, afterW.z - before.z];
const lenW = Math.hypot(dW[0], dW[1]);
const dotW = (dW[0] / (lenW || 1)) * fwdX + (dW[1] / (lenW || 1)) * fwdZ;
assert(lenW > 0.8 && dotW > 0.93, `W 沿当前视线前进（位移 ${lenW.toFixed(2)}u，方向点积 ${dotW.toFixed(3)}，yaw=${fpAim.yaw.toFixed(3)}）`);

// A 键 = 视线左向（right = (cos yaw, −sin yaw) → left = (−cos yaw, sin yaw)）
await host.keyboard.down('KeyA');
await host.waitForTimeout(220);
await host.keyboard.up('KeyA');
await host.waitForTimeout(320);
const afterA = (await getState(host)).players[0];
const [leftX, leftZ] = [-Math.cos(fpAim.yaw), Math.sin(fpAim.yaw)];
const dA = [afterA.x - afterW.x, afterA.z - afterW.z];
const lenA = Math.hypot(dA[0], dA[1]);
const dotA = (dA[0] / (lenA || 1)) * leftX + (dA[1] / (lenA || 1)) * leftZ;
assert(lenA > 0.5 && dotA > 0.9, `A 沿视线左方向移动（位移 ${lenA.toFixed(2)}u，方向点积 ${dotA.toFixed(3)}）`);
await host.screenshot({ path: path.join(OUT, 'fp-l1-moved.png') });

// 俯仰限位 ±85°（同一条 mousemove 处理器；因视口高度不足以用真实鼠标跨 ±1.48rad，循环派发 movementY）
await host.evaluate(() => {
  for (let i = 0; i < 30; i++) document.dispatchEvent(new MouseEvent('mousemove', { movementX: 0, movementY: 100, bubbles: true }));
});
await host.waitForTimeout(80);
const fpDown = await getFp(host);
assert(Math.abs(fpDown.pitch + 1.48353) < 0.002 && Math.abs(fpDown.pitchDeg + 85) < 0.15, `俯仰下限钳制 −85°（${fpDown.pitchDeg.toFixed(2)}°）`);
await host.evaluate(() => {
  for (let i = 0; i < 40; i++) document.dispatchEvent(new MouseEvent('mousemove', { movementX: 0, movementY: -100, bubbles: true }));
});
await host.waitForTimeout(80);
const fpUp = await getFp(host);
assert(Math.abs(fpUp.pitch - 1.48353) < 0.002 && Math.abs(fpUp.pitchDeg - 85) < 0.15, `俯仰上限钳制 +85°（${fpUp.pitchDeg.toFixed(2)}°）`);
assert(Math.abs(fpUp.roll) < 1e-6, '第一人称相机无横滚（roll = 0）');

// Esc：锁定中 → 仅释放鼠标（不弹离开确认）
await host.keyboard.press('Escape');
await host.waitForFunction(() => window.__emberfrost.getFp().locked === false, null, { timeout: 3000 });
await host.waitForTimeout(200);
const afterEsc1 = await host.evaluate(() => ({
  screen: window.__emberfrost.getScreen(),
  modalHidden: document.getElementById('peer-modal').classList.contains('is-hidden'),
  hintOn: document.getElementById('fp-lock-hint').classList.contains('is-on'),
  hintVis: getComputedStyle(document.getElementById('fp-lock-hint')).visibility,
  crossOn: document.getElementById('fp-crosshair').classList.contains('is-on'),
}));
assert(afterEsc1.screen === 'playing' && afterEsc1.modalHidden, '锁定中按 Esc：只释放鼠标，不弹离开确认');
assert(afterEsc1.hintOn && afterEsc1.hintVis === 'visible' && !afterEsc1.crossOn, '解锁后重新显示锁定提示并隐藏准星');

// 解锁状态：鼠标移动不再转视角（负向断言）
const yawAfterUnlock = (await getFp(host)).yaw;
await host.mouse.move(300, 260);
await host.mouse.move(760, 640);
await host.waitForTimeout(100);
assert(Math.abs((await getFp(host)).yaw - yawAfterUnlock) < 1e-9, '解锁后鼠标移动不转动视角');

// 再按 Esc（越过 250ms 守卫窗）→ 离开确认 → 取消
await host.waitForTimeout(320);
await host.keyboard.press('Escape');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'leave-confirm', null, { timeout: 3000 });
assert(await host.isVisible('#peer-modal'), '解锁后再按 Esc → 打开离开房间确认');
await host.click('#btn-peer-cancel');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 3000 });
await host.waitForTimeout(120);
assert((await getFp(host)).lockState === 'unlocked', '取消离开后回到对局且保持未锁定（需再次点击画面）');

// 重新点击画面 → 再次锁定；Esc 冷却窗已过
await host.waitForTimeout(300);
await host.click('#fp-lock-layer');
await host.waitForFunction(() => window.__emberfrost.getFp().locked === true, null, { timeout: 3000 });
await host.waitForTimeout(140);
const yawRelock0 = (await getFp(host)).yaw;
await host.mouse.move(740, 450, { steps: 2 });
await host.waitForTimeout(80);
assert((await getFp(host)).locked === true && Math.abs((await getFp(host)).yaw - yawRelock0) > 0.005, '重新点击画面可再次锁定并转动视角');

// 死亡 → 黑场塌陷 → 重生（真实键盘直行走入酸液河；视角经同一 mousemove 处理器对齐 −45°）
const fpCur = await getFp(host);
{
  let rem = Math.round((fpCur.yaw - -Math.PI / 4) / fpCur.sensRadPerPx);
  await host.evaluate((r0) => {
    let r = r0;
    while (Math.abs(r) > 0) {
      const step = Math.max(-120, Math.min(120, r));
      document.dispatchEvent(new MouseEvent('mousemove', { movementX: step, movementY: 0, bubbles: true }));
      r -= step;
    }
  }, rem);
}
await host.waitForTimeout(100);
await host.evaluate(() => {
  window.__deathLog = [];
  window.__deathTimer = setInterval(() => {
    const f = window.__emberfrost.getFp();
    const st = window.__emberfrost.getState();
    const me = st && st.players[f.index];
    const ch = document.getElementById('fp-crosshair');
    const cs = getComputedStyle(ch);
    window.__deathLog.push({
      fade: f.fade,
      cam: f.camera[1],
      alive: me ? me.alive : true,
      isFade: document.getElementById('hud').classList.contains('is-fade'),
      roll: f.roll,
      crossVis: cs.visibility,
      crossOp: parseFloat(cs.opacity),
    });
  }, 16);
});
await host.keyboard.down('KeyW');
await host.waitForFunction(() => window.__emberfrost.getState()?.players[0].alive === false, null, { timeout: 4000 });
await host.keyboard.up('KeyW');
await host.waitForFunction(() => window.__emberfrost.getState()?.players[0].alive === true, null, { timeout: 3000 });
await host.waitForTimeout(650);
const death = await host.evaluate(() => {
  clearInterval(window.__deathTimer);
  const log = window.__deathLog || [];
  return {
    n: log.length,
    maxFade: Math.max(...log.map((s) => s.fade)),
    minCam: Math.min(...log.map((s) => s.cam)),
    maxRoll: Math.max(...log.map((s) => Math.abs(s.roll))),
    sawDead: log.some((s) => !s.alive),
    sawIsFade: log.some((s) => s.isFade),
    fadeHidesCross: log.filter((s) => s.isFade).every((s) => s.crossVis === 'hidden' || s.crossOp < 0.05),
  };
});
assert(death.sawDead && death.maxFade > 0.92, `死亡触发黑场（${death.n} 帧采样，max fade=${death.maxFade.toFixed(2)}）`);
assert(death.sawIsFade && death.fadeHidesCross, '黑场 ≥0.5 期间 HUD 进入 is-fade 且隐藏准星');
assert(death.maxRoll < 1e-6, '死亡/重生全过程相机无横滚（roll=0）');
assert(death.minCam < 0.78, `死亡塌陷使相机下沉（min camY=${death.minCam.toFixed(3)}，眼高 1.0→约 0.55）`);
const fpAfter = await getFp(host);
assert(Math.abs(fpAfter.yaw - Math.atan2(-4.0, 4.6)) < 0.02 && Math.abs(fpAfter.pitch + 0.17453) < 0.02, `重生后视角朝向重置为面向场地中心 −10°（yaw=${fpAfter.yaw.toFixed(3)}）`);
assert(fpAfter.fade < 0.06 && Math.abs(fpAfter.fov - 60) < 0.01 && fpAfter.active === true, '重生淡入完成且仍处于第一人称 FOV 60');
await host.waitForTimeout(220);
assert(await host.evaluate(() => document.getElementById('fp-crosshair').classList.contains('is-on')), '复活后准星恢复显示');

// 用 HUD 离开按钮走完整确认（同时测试取消一次）
await leaveRoom(true);
console.log('ok - 第 1 章第一人称交互与离开/重锁流程完成');

// ===========================================================================
// B. 第 4–6 章：全新房间以该章开局 → 第一人称实拍 + 双方存活 + 章节校验
// ===========================================================================
for (const [lvl, name] of [
  [3, '赤铜回廊'],
  [4, '寒渊深井'],
  [5, '熔光之巅'],
]) {
  await createAndStart(lvl, name);
  await host.waitForFunction(() => window.__emberfrost.getFp().active === true, null, { timeout: 4000 });
  await guest.waitForFunction(() => window.__emberfrost.getFp().active === true, null, { timeout: 4000 });
  await host.waitForTimeout(1000);
  const hs = await getState(host);
  const fh = await getFp(host);
  const fg = await getFp(guest);
  assert(fh.active && fg.active && Math.abs(fh.fov - 60) < 0.01 && Math.abs(fg.fov - 60) < 0.01, `${name}：双方进入第一人称（FOV 60）`);
  assert(hs.players[0].alive && hs.players[1].alive, `${name}：开局 1s 内双方都在出生点存活（无输入不移动/不落水）`);
  assert(Math.abs(hs.players[0].x - -3.8) < 0.6 && Math.abs(hs.players[1].x - 4.0) < 0.6, `${name}：开局站位正确（火≈-3.8 冰≈4.0）`);
  if (lvl === 5) {
    // 终章再验一次真实点击锁定 + 准星实拍
    await host.click('#fp-lock-layer');
    await host.waitForFunction(() => window.__emberfrost.getFp().locked === true, null, { timeout: 3000 });
    await host.waitForTimeout(200);
    await host.screenshot({ path: path.join(OUT, 'fp-l6-locked.png') });
    assert(await host.evaluate(() => document.getElementById('fp-crosshair').classList.contains('is-on')), '第 6 章：锁定后准星显示');
  }
  await host.screenshot({ path: path.join(OUT, `fp-l${lvl + 1}-host.png`) });
  await guest.screenshot({ path: path.join(OUT, `fp-l${lvl + 1}-guest.png`) });
  console.log('ok -', `${name} 第一人称实拍已保存（shots/fp-l${lvl + 1}-host/guest.png）`);
  await leaveRoom(false);
}

// ===========================================================================
// C. 800×600 六章菜单：无滚动、六个 pill 都在视口内、可选中第 6 章
// ===========================================================================
{
  const ctx = await browser.newContext({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`menu800: ${e.message}`));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 15000 });
  await page.waitForTimeout(500);
  await page.click('.chapter-pill[data-level="5"]');
  await page.waitForFunction(() => document.querySelector('.chapter-pill[data-level="5"]').classList.contains('is-active'), null, { timeout: 3000 });
  await page.waitForTimeout(350);
  const info = await page.evaluate(() => {
    const inner = document.querySelector('.menu-inner');
    const pills = Array.from(document.querySelectorAll('.chapter-pill')).map((p) => {
      const b = p.getBoundingClientRect();
      return { lvl: p.dataset.level, l: b.left, t: b.top, r: b.right, b: b.bottom, vis: b.width > 0 && b.height > 0 };
    });
    return {
      scrollH: inner.scrollHeight,
      clientH: inner.clientHeight,
      pills,
      subtitle: document.getElementById('level-subtitle').textContent,
      sideName: document.getElementById('menu-chapter-name').textContent,
    };
  });
  assert(info.pills.length === 6 && info.pills.every((p) => p.vis && p.l >= 28 && p.r <= 772 && p.t >= 0 && p.b <= 600), '800×600：六个章节按钮全部在视口内且左右留白 ≥28');
  assert(info.scrollH <= info.clientH + 1, `800×600：六章菜单无滚动（${info.scrollH} ≤ ${info.clientH}）`);
  assert(info.sideName === '熔光之巅', '800×600：可选中第 6 章并更新预览标题');
  await page.screenshot({ path: path.join(OUT, 'fp-menu-800.png') });
  await ctx.close();
  console.log('ok -', '800×600 六章菜单截图已保存（shots/fp-menu-800.png）');
}

assert(errors.length === 0, `全部页面无控制台错误（${errors.length} 条）`);
await browser.close();
console.log('\nFP E2E PASS');
