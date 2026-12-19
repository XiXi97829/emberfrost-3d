// 联机实战验收：两个真实浏览器页面分别用键盘事件操控火男孩/冰女孩，
// 通过 WebSocket 权威服务器合作打通第一章，并验证房主/队友的过关界面与“下一章”同步。
import { launchBrowser } from './_browser.mjs';
import { aimYaw } from './_fp-aim.mjs';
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
async function makePage(tag) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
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

const host = await makePage('host');
const guest = await makePage('guest');

// 结对建房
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
await host.waitForFunction(() => window.__emberfrost && window.__emberfrost.getScreen() === 'playing', null, { timeout: 8000 });
await guest.waitForFunction(() => window.__emberfrost && window.__emberfrost.getScreen() === 'playing', null, { timeout: 8000 });
console.log('ok - 房间', code, '已开局');

// ---- 联机第一人称：开局即 FP（自己隐藏 / 队友可见 / FOV 60 / 未锁定）----
await host.waitForTimeout(350);
const fpHost0 = await host.evaluate(() => window.__emberfrost.getFp());
const fpGuest0 = await guest.evaluate(() => window.__emberfrost.getFp());
assert(fpHost0.active === true && Math.abs(fpHost0.fov - 60) < 0.01, `房主开局进入第一人称（fov=${fpHost0.fov}）`);
assert(fpGuest0.active === true && Math.abs(fpGuest0.fov - 60) < 0.01, `队友开局进入第一人称（fov=${fpGuest0.fov}）`);
assert(fpHost0.selfVisible === false && fpHost0.teammateVisible === true, '房主：自己模型不可见 / 队友模型可见');
assert(fpGuest0.selfVisible === false && fpGuest0.teammateVisible === true, '队友：自己模型不可见 / 队友模型可见');
assert(fpHost0.locked === false && fpGuest0.locked === false, '开局不自动锁指针（需玩家点击画面）');
assert(Math.abs(fpHost0.yaw - Math.atan2(-4.0, 4.6)) < 0.02 && Math.abs(fpHost0.pitch + 0.17453) < 0.01, '房主出生朝向面向场地中心 + 俯仰 −10°');
// §6.4：真实鼠标锁定 + aimYaw 对齐 45° 整数倍（机器人逻辑不改）
await aimYaw(host);
await aimYaw(guest);
const fpHost1 = await host.evaluate(() => window.__emberfrost.getFp());
assert(fpHost1.locked === true && fpHost1.lockState === 'locked', 'aimYaw 后房主指针已锁定');
assert(await guest.evaluate(() => window.__emberfrost.getFp().locked === true), 'aimYaw 后队友指针已锁定');

/**
 * 在页面内运行“键盘机器人”：完全通过合成 keydown/keyup 经 InputManager 进入真实输入链路。
 * 只适用于第一章（两桥协作 + 各跳一次石台取宝）。
 */
async function startBot(page, kind) {
  await page.evaluate((kind) => {
    (async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const ember = window.__emberfrost;
    const pressed = new Set();
    const FIRE = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', jump: 'Space' };
    const WATER = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown', jump: 'ShiftRight' };
    const map = kind === 'fire' ? FIRE : WATER;
    const idx = kind === 'fire' ? 0 : 1;
    function setCode(codeName, on) {
      if (on && !pressed.has(codeName)) {
        pressed.add(codeName);
        window.dispatchEvent(new KeyboardEvent('keydown', { code: codeName, bubbles: true, cancelable: true }));
      } else if (!on && pressed.has(codeName)) {
        pressed.delete(codeName);
        window.dispatchEvent(new KeyboardEvent('keyup', { code: codeName, bubbles: true }));
      }
    }
    function releaseAll() {
      for (const c of Array.from(pressed)) setCode(c, false);
    }
    function apply(flags) {
      for (const act of ['left', 'right', 'up', 'down', 'jump']) {
        if (flags[act] !== undefined) setCode(map[act], !!flags[act]);
      }
    }
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    async function moveTo(tx, tz, opts = {}) {
      const { tol = 0.16, maxMs = 14000, label = 'move', jumpFirst = false, jumpEvery = 0 } = opts;
      const started = performance.now();
      for (;;) {
        const s = ember.getState();
        if (!s) throw new Error(label + ': no state');
        const p = s.players[idx];
        const dx = tx - p.x;
        const dz = tz - p.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= tol) break;
        if (performance.now() - started > maxMs) {
          throw new Error(`${label} timeout at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) alive=${p.alive}`);
        }
        if (!p.alive) {
          releaseAll();
          await sleep(30);
          continue;
        }
        const flags = { left: false, right: false, up: false, down: false, jump: false };
        if (!p.grounded) {
          // 空中不做速度匹配刹车（联机快照约 60ms 才更新一次，刹车修正会把角色带偏）；只按位置误差按住方向
          if (dx > 0.08) flags.right = true;
          else if (dx < -0.08) flags.left = true;
          if (dz > 0.08) flags.down = true;
          else if (dz < -0.08) flags.up = true;
        } else {
          const gain = 4.6;
          const wantVx = clamp(dx * gain, -5.2, 5.2);
          const wantVz = clamp(dz * gain, -5.2, 5.2);
          if (p.vx < wantVx - 0.4) flags.right = true;
          else if (p.vx > wantVx + 0.4) flags.left = true;
          if (p.vz < wantVz - 0.4) flags.down = true;
          else if (p.vz > wantVz + 0.4) flags.up = true;
        }
        const el = performance.now() - started;
        if (jumpFirst && el < 230) flags.jump = true;
        if (jumpEvery > 0) flags.jump = el % jumpEvery > 35;
        apply(flags);
        await sleep(26);
      }
      releaseAll();
    }
    async function waitUntil(pred, label, maxMs = 18000) {
      releaseAll();
      const started = performance.now();
      for (;;) {
        const s = ember.getState();
        if (s && pred(s)) return;
        if (performance.now() - started > maxMs) {
          const s2 = ember.getState();
          throw new Error(`${label} wait timeout; players=${JSON.stringify((s2?.players || []).map((p) => [p.slot, +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), p.alive, p.grounded]))} trig=${JSON.stringify(s2?.triggers)}`);
        }
        await sleep(26);
      }
    }

    try {
      if (kind === 'fire') {
        await moveTo(-5.5, 4.45, { tol: 0.2, label: 'fire:lava-gem' });
        await moveTo(-3.6, 2.0, { tol: 0.16, label: 'fire:bridge-foot' });
        await waitUntil((s) => s.triggers['plate-fire'] && s.platforms[0].t > 0.995, 'fire:plate-fire');
        await moveTo(-3.6, -2.95, { tol: 0.22, label: 'fire:cross-bridge' });
        await moveTo(-1.7, -3.5, { tol: 0.11, label: 'fire:left-chapel-plate' });
        await waitUntil((s) => s.players[1].z < -3.2 && s.players[1].grounded, 'fire:water-across');
        await moveTo(-1.9, -5.2, { tol: 0.15, label: 'fire:door-gem' });
        await moveTo(-3.55, -5.65, { tol: 0.16, label: 'fire:to-plinth' });
        await moveTo(-4.42, -5.7, { tol: 0.1, label: 'fire:plinth-edge' });
        await moveTo(-5.45, -5.7, { tol: 0.15, jumpFirst: true, label: 'fire:jump-plinth' });
        await waitUntil((s) => s.players[0].grounded && s.players[0].y > 0.9, 'fire:land-plinth', 1500);
        await moveTo(-4.15, -5.5, { tol: 0.18, label: 'fire:off-plinth' });
        await waitUntil((s) => s.players[0].grounded && s.players[0].y < 0.2, 'fire:back-floor', 1500);
        await moveTo(-3.2, -5.05, { tol: 0.11, label: 'fire:exit' });
      } else {
        await moveTo(5.5, 4.45, { tol: 0.2, label: 'water:water-gem' });
        await moveTo(-1.7, 3.2, { tol: 0.11, label: 'water:plate-fire' });
        await waitUntil((s) => s.triggers['plate-water-top'] && s.platforms[1].t > 0.995, 'water:top-plate');
        await moveTo(3.6, 2.0, { tol: 0.18, label: 'water:bridge-foot' });
        await moveTo(3.6, -2.95, { tol: 0.22, label: 'water:cross-bridge' });
        await moveTo(1.9, -5.2, { tol: 0.15, label: 'water:door-gem' });
        await moveTo(3.55, -5.65, { tol: 0.16, label: 'water:to-plinth' });
        await moveTo(4.42, -5.7, { tol: 0.1, label: 'water:plinth-edge' });
        await moveTo(5.45, -5.7, { tol: 0.15, jumpFirst: true, label: 'water:jump-plinth' });
        await waitUntil((s) => s.players[1].grounded && s.players[1].y > 0.9, 'water:land-plinth', 1500);
        await moveTo(4.15, -5.5, { tol: 0.18, label: 'water:off-plinth' });
        await waitUntil((s) => s.players[1].grounded && s.players[1].y < 0.2, 'water:back-floor', 1500);
        await moveTo(3.2, -5.05, { tol: 0.11, label: 'water:exit' });
      }
      // 站在门口等待结算
      releaseAll();
      window.__botDone = true;
    } catch (err) {
      releaseAll();
      window.__botError = String(err && err.message ? err.message : err);
    }
    })().catch((e) => { window.__botError = String(e && e.message ? e.message : e); });
  }, kind);
}

await startBot(host, 'fire');
await startBot(guest, 'water');
await host.screenshot({ path: path.join(OUT, 'e2e-online-play-01-mid.png') });

// 等待两边机器人完成/出错，同时等待过关界面
const startedAt = Date.now();
let botError = null;
while (Date.now() - startedAt < 90000) {
  const hb = await host.evaluate(() => ({ done: !!window.__botDone, error: window.__botError || null, screen: window.__emberfrost.getScreen(), time: window.__emberfrost.getState()?.time }));
  const gb = await guest.evaluate(() => ({ done: !!window.__botDone, error: window.__botError || null, screen: window.__emberfrost.getScreen() }));
  if (hb.error || gb.error) {
    botError = `host=${hb.error} guest=${gb.error}`;
    break;
  }
  if (hb.screen === 'won' && gb.screen === 'won') break;
  await host.waitForTimeout(400);
}
if (botError) throw new Error('online bot failed: ' + botError);
assert((await host.evaluate(() => window.__emberfrost.getScreen())) === 'won', '联机第一章通关，房主进入过关界面');
assert((await guest.evaluate(() => window.__emberfrost.getScreen())) === 'won', '联机第一章通关，队友进入过关界面');
const hs = await host.evaluate(() => window.__emberfrost.getState());
console.log('   通关数据:', JSON.stringify({ time: +hs.time.toFixed(1), finish: hs.finish }));
assert(hs.gems.every((g) => g.collected), '服务器权威状态中 6 颗宝石全部收集');
assert(hs.finish && hs.finish.deaths === 0, '机器人零死亡通关');
// 过关交接：0.45s 后交还第三人称（fp.active=false、fov=38），过关弹窗期间指针已释放
await host.waitForTimeout(800);
const fpHostWin = await host.evaluate(() => window.__emberfrost.getFp());
assert(fpHostWin.active === false && Math.abs(fpHostWin.fov - 38) < 0.01, `过关后交还第三人称（active=${fpHostWin.active}, fov=${fpHostWin.fov}）`);
assert((await host.evaluate(() => document.pointerLockElement === null)) === true, '过关弹窗期间指针已解锁（按钮可点）');
assert((await guest.evaluate(() => document.pointerLockElement === null)) === true, '队友过关弹窗期间指针已解锁');
assert(fpHostWin.selfVisible === true, '过关运镜里自己模型恢复可见');

// 房主看到“下一章”，队友看到“等待房主选择下一章…”
assert(await host.isVisible('#btn-next'), '房主过关面板显示“下一章”按钮');
assert((await host.textContent('#btn-next b')) === '下一章', '房主按钮文案为下一章');
assert(!(await guest.isVisible('#btn-next')), '队友看不到“下一章”按钮');
assert(await guest.isVisible('#win-wait'), '队友看到“等待房主选择下一章…”提示');
await host.waitForTimeout(500);
await host.screenshot({ path: path.join(OUT, 'e2e-online-play-02-host-win.png') });
await guest.screenshot({ path: path.join(OUT, 'e2e-online-play-03-guest-win.png') });

// 房主点下一章 → 两边同步进入第二章
await host.click('#btn-next');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'playing' && window.__emberfrost.getState()?.levelIndex === 1, null, { timeout: 8000 });
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'playing' && window.__emberfrost.getState()?.levelIndex === 1, null, { timeout: 8000 });
assert((await host.textContent('#hud-level')) === '熔流工坊', '房主同步进入第二章熔流工坊');
assert((await guest.textContent('#hud-level')) === '熔流工坊', '队友同步进入第二章熔流工坊');
await host.waitForTimeout(900);
await host.screenshot({ path: path.join(OUT, 'e2e-online-play-04-l2-host.png') });
await guest.screenshot({ path: path.join(OUT, 'e2e-online-play-05-l2-guest.png') });

// 清理：房主离开房间 → 队友回到主菜单或看到提示，最后双方回主菜单
await host.keyboard.press('Escape');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'leave-confirm', null, { timeout: 4000 });
await host.click('#btn-peer-ok');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'peer-left', null, { timeout: 5000 });
assert((await guest.textContent('#peer-title')) === '房主离开了房间', '队友收到房主解散房间提示');
await guest.click('#btn-peer-ok');
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });

assert(errors.length === 0, `两个页面均无控制台错误（${errors.length} 条）`);
await browser.close();
console.log('\nONLINE PLAYTHROUGH E2E PASS');
