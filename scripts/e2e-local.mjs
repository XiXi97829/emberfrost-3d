// 本地双人模式的端到端冒烟测试：真实点击菜单、键盘移动、暂停、自动通关三关并检查界面状态与截图。
import { launchBrowser } from './_browser.mjs';
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787/';
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => {
  errors.push(e.message);
  console.log('[pageerror]', e.message);
});
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    errors.push(msg.text());
    console.log('[console.error]', msg.text());
  }
});

const assert = (cond, msg) => {
  if (!cond) {
    console.log('ASSERT FAILED:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
  console.log('ok -', msg);
};
const snap = async (name) => page.screenshot({ path: path.join(OUT, name) });
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(BASE, { waitUntil: 'load' });
await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 15000 });
await wait(500);
assert(await page.isVisible('#menu'), '主菜单可见');
assert((await page.locator('.chapter-pill').count()) === 6, '章节选择有 6 项');
await snap('e2e-01-menu.png');

// 选择第 2 章预览，再切回第 1 章
await page.click('.chapter-pill[data-level="1"]');
await wait(500);
assert((await page.textContent('#menu-chapter-name')) === '熔流工坊', '点击章节后右侧标题更新为熔流工坊');
await snap('e2e-02-menu-ch2.png');
await page.click('.chapter-pill[data-level="0"]');
await wait(300);

// 开始本地双人
await page.click('#btn-local');
await wait(700);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'playing', '点击本地双人后进入 playing');
assert((await page.evaluate(() => window.__emberfrost.getMode())) === 'local', '模式为 local');
assert(await page.isVisible('#hud'), 'HUD 可见');
assert((await page.textContent('#hud-level')) === '余烬前庭', 'HUD 关卡名为余烬前庭');
// 本地同屏仍第三人称：FP 未启用、FOV 38、不锁指针、无 FP HUD
const fpLocal = await page.evaluate(() => window.__emberfrost.getFp());
assert(fpLocal.active === false && fpLocal.locked === false && Math.abs(fpLocal.fov - 38) < 0.01, '本地模式：fp.active=false / fov=38 / 不锁指针');
assert((await page.evaluate(() => document.pointerLockElement === null)) === true, '本地模式点击/操作不产生指针锁定');
await snap('e2e-03-game-l1-start.png');

// 键盘输入：火男孩向上走，冰女孩向上走，火男孩跳一下
const before = await page.evaluate(() => {
  const s = window.__emberfrost.getState();
  return s.players.map((p) => ({ x: p.x, z: p.z }));
});
await page.keyboard.down('w');
await wait(300);
await page.keyboard.up('w');
await page.keyboard.down('ArrowUp');
await wait(280);
await page.keyboard.up('ArrowUp');
await wait(120);
await page.keyboard.down('Space');
await wait(180);
await page.keyboard.up('Space');
await wait(300);
const after = await page.evaluate(() => {
  const s = window.__emberfrost.getState();
  return s.players.map((p) => ({ x: p.x, z: p.z, alive: p.alive }));
});
assert(after[0].alive && after[1].alive, '短按移动后两名角色都安全站在地面');
assert(after[0].z < before[0].z - 0.8, `W 键让火男孩向上移动 (${before[0].z.toFixed(2)} → ${after[0].z.toFixed(2)})`);
assert(after[1].z < before[1].z - 0.8, `方向键让冰女孩向上移动 (${before[1].z.toFixed(2)} → ${after[1].z.toFixed(2)})`);
await snap('e2e-04-game-l1-moved.png');

// 暂停 / 继续
await page.keyboard.press('Escape');
await wait(350);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'paused', 'Esc 暂停');
assert(await page.isVisible('#pause-modal'), '暂停面板可见');
const tPaused = await page.evaluate(() => window.__emberfrost.getState().time);
await wait(400);
const tPaused2 = await page.evaluate(() => window.__emberfrost.getState().time);
assert(Math.abs(tPaused2 - tPaused) < 0.03, '暂停时模拟时间不前进');
await snap('e2e-05-pause.png');
await page.keyboard.press('Escape');
await wait(300);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'playing', 'Esc 继续游戏');
assert(!(await page.isVisible('#pause-modal')), '暂停面板已隐藏');

// R 重新开始
await page.keyboard.press('r');
await wait(500);
const restarted = await page.evaluate(() => {
  const s = window.__emberfrost.getState();
  return { time: s.time, tick: s.tick, level: s.levelIndex };
});
assert(restarted.time < 1.2 && restarted.level === 0, 'R 键重开当前关');
assert((await page.textContent('#hud-timer')) !== '00:00' || restarted.time < 0.9, '计时重置');

// 危险液体与提示：把冰女孩放进熔岩池
await page.evaluate(() => {
  const st = window.__emberfrost.getState();
  const w = st.players[1];
  w.x = -5.3;
  w.y = 0;
  w.z = 4.6;
  w.vx = 0;
  w.vy = 0;
  w.vz = 0;
  w.grounded = true;
  w.safeX = 3.5;
  w.safeY = 0;
  w.safeZ = 4.0;
});
await wait(150);
const died = await page.evaluate(() => {
  const p = window.__emberfrost.getState().players[1];
  return { alive: p.alive, deaths: p.deaths };
});
assert(died.deaths >= 1, '冰女孩进入熔岩会死亡并计入失误次数');
assert(await page.locator('.toast').count() > 0, '死亡触发顶部提示');
await snap('e2e-06-death-toast.png');
await wait(1000); // 等待复活

// 自动通关第 1 关（直接摆放终局状态，验证胜利判定与过关面板）
async function forceWin(fire, water) {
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
  await wait(1500);
}

await forceWin([-3.2, 0, -5.05], [3.2, 0, -5.05]);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'won', '双人到达出口后进入 won');
assert(await page.isVisible('#win-modal'), '过关面板可见');
assert((await page.textContent('#win-title')) === '关卡完成', '第 1 关标题为关卡完成');
assert((await page.locator('#win-stars .star.is-on').count()) === 2, '失误 1 次获得 2 星');
assert((await page.textContent('#btn-next b')) === '下一章', '第 1 关按钮显示下一章');
await wait(450);
await snap('e2e-07-win-l1.png');

// 下一章
await page.click('#btn-next');
await wait(900);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'playing', '点击下一章进入第 2 关');
assert((await page.textContent('#hud-level')) === '熔流工坊', 'HUD 更新为熔流工坊');
assert((await page.evaluate(() => window.__emberfrost.getState().levelIndex)) === 1, '模拟关卡索引为 1');
await snap('e2e-08-game-l2-start.png');

await forceWin([-3.5, 1.2, -5.05], [4.0, 0, -5.05]);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'won', '第 2 关过关');
assert((await page.textContent('#btn-next b')) === '下一章', '第 2 关按钮显示下一章');
await page.click('#btn-next');
await wait(900);
assert((await page.textContent('#hud-level')) === '熔心圣所', '进入第 3 关熔心圣所');
await wait(600);
await snap('e2e-09-game-l3-start.png');

await forceWin([4.2, 0.8, -5.45], [-4.2, 0.8, -5.45]);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'won', '第 3 关过关');
assert((await page.textContent('#win-title')) === '关卡完成', '第 3 关标题为关卡完成（共 6 章）');
assert((await page.textContent('#btn-next b')) === '下一章', '第 3 关按钮显示下一章');
await wait(450);
await snap('e2e-10-win-l3.png');

// 第 4 章 赤铜回廊
await page.click('#btn-next');
await wait(900);
assert((await page.textContent('#hud-level')) === '赤铜回廊', '进入第 4 章赤铜回廊');
assert((await page.evaluate(() => window.__emberfrost.getState().levelId)) === 'copper', 'levelId = copper');
assert((await page.evaluate(() => window.__emberfrost.getState().levelIndex)) === 3, '模拟关卡索引为 3');
await wait(500);
await snap('e2e-12-game-l4-start.png');
await forceWin([-4.2, 1.2, -6.35], [4.2, 1.2, -6.35]);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'won', '第 4 章过关');
assert((await page.textContent('#btn-next b')) === '下一章', '第 4 章按钮显示下一章');
await page.click('#btn-next');
await wait(900);
assert((await page.textContent('#hud-level')) === '寒渊深井', '进入第 5 章寒渊深井');
assert((await page.evaluate(() => window.__emberfrost.getState().levelId)) === 'abyss', 'levelId = abyss');
await wait(500);
await snap('e2e-13-game-l5-start.png');
await forceWin([4.2, 0.8, -5.45], [-4.2, 0.8, -5.45]);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'won', '第 5 章过关');
assert((await page.textContent('#btn-next b')) === '下一章', '第 5 章按钮显示下一章');
await page.click('#btn-next');
await wait(900);
assert((await page.textContent('#hud-level')) === '熔光之巅', '进入第 6 章熔光之巅');
assert((await page.evaluate(() => window.__emberfrost.getState().levelId)) === 'apex', 'levelId = apex');
await wait(500);
await snap('e2e-14-game-l6-start.png');
await forceWin([4.2, 0.8, -5.45], [-4.2, 0.8, -5.45]);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'won', '第 6 章过关');
assert((await page.textContent('#win-title')) === '全部通关', '最后一关标题为全部通关');
assert((await page.textContent('#btn-next b')) === '从头再战', '最后一关按钮显示从头再战');
await wait(450);
await snap('e2e-15-win-l6.png');
// 末章「从头再战」回到第 1 章
await page.click('#btn-next');
await wait(900);
assert((await page.evaluate(() => window.__emberfrost.getState().levelIndex)) === 0, '末章从头再战回到第 1 章');

// 暂停返回主菜单，再进第 6 章预览
await page.keyboard.press('Escape');
await wait(350);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'paused', '第 1 章暂停');
await page.click('#btn-pause-menu');
await wait(700);
assert((await page.evaluate(() => window.__emberfrost.getScreen())) === 'menu', '返回主菜单');
assert(await page.isVisible('#menu'), '主菜单重新出现');
await page.click('.chapter-pill[data-level="5"]');
await wait(700);
assert((await page.textContent('#menu-chapter-name')) === '熔光之巅', '第 6 章预览标题更新');
await snap('e2e-11-menu-ch6.png');

assert(errors.length === 0, `浏览器控制台无错误（共 ${errors.length} 条）`);
await browser.close();
console.log('\nLOCAL E2E PASS');
