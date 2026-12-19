// 联机大厅 + 联机对局（双浏览器上下文）端到端验收：
// 建房 / 错误房间码 / 加入 / 开始 / 双向输入同步 / 离开确认 / 队友离开提示 / 返回菜单
import { launchBrowser } from './_browser.mjs';
import path from 'node:path';
import fs from 'node:fs';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787/';
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });

const browser = await launchBrowser();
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
const host = await makePage('host');
const guest = await makePage('guest');
const wait = (ms) => host.waitForTimeout(ms);
const assert = (cond, msg) => {
  if (!cond) throw new Error('ASSERT FAILED: ' + msg);
  console.log('ok -', msg);
};
const info = async (page) => page.evaluate(() => ({ screen: window.__emberfrost.getScreen(), mode: window.__emberfrost.getMode(), online: window.__emberfrost.getOnline() }));

// 1) 房主创建房间
await host.click('#btn-online');
await host.waitForSelector('#lobby-overlay:not(.is-hidden)', { timeout: 5000 });
await host.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 8000 });
assert((await host.textContent('#lobby-conn-text')).includes('已连接'), '房主大厅显示联机服务已连接');
await host.click('#btn-create-room');
await host.waitForSelector('#create-room-view:not(.is-hidden)', { timeout: 5000 });
const code = (await host.textContent('#room-code')).trim();
assert(/^[A-Z0-9]{4}$/.test(code), `生成 4 位房间码 ${code}`);
assert(await host.isDisabled('#btn-start-online'), '队友未加入时开始按钮禁用');
await host.screenshot({ path: path.join(OUT, 'e2e-online-01-host-lobby.png') });

// 2) 队友进入大厅，先测错误房间码，再加入
await guest.click('#btn-online');
await guest.waitForSelector('#lobby-overlay:not(.is-hidden)', { timeout: 5000 });
await guest.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 8000 });
await guest.click('#tab-join');
await guest.fill('#join-code', '0000');
await guest.click('#btn-join-room');
await guest.waitForFunction(() => document.getElementById('join-error').textContent.length > 0, null, { timeout: 5000 });
assert((await guest.textContent('#join-error')).includes('房间不存在'), '错误房间码有中文错误提示');
assert(!(await guest.isDisabled('#btn-join-room')), '加入失败后按钮恢复可用');
await guest.fill('#join-code', code);
await guest.click('#btn-join-room');
await guest.waitForSelector('#join-room-view:not(.is-hidden)', { timeout: 5000 });
assert((await guest.textContent('#join-room-code')).trim() === code, '队友成功加入房间并看到同一房间码');
await guest.screenshot({ path: path.join(OUT, 'e2e-online-02-guest-lobby.png') });

// 3) 房主看到队友就绪，可以开始
await host.waitForFunction(() => document.getElementById('btn-start-online') && !document.getElementById('btn-start-online').disabled, null, { timeout: 5000 });
assert((await host.textContent('#seat-water-status')).includes('已就位'), '房主看到冰女孩已就位');
assert((await host.textContent('#btn-start-online b')) === '开始试炼', '开始按钮文案更新为开始试炼');
await host.screenshot({ path: path.join(OUT, 'e2e-online-03-host-ready.png') });

// 4) 开始游戏
await host.click('#btn-start-online');
await host.waitForFunction(() => window.__emberfrost && window.__emberfrost.getScreen() === 'playing', null, { timeout: 8000 });
await guest.waitForFunction(() => window.__emberfrost && window.__emberfrost.getScreen() === 'playing', null, { timeout: 8000 });
const hostInfo = await info(host);
const guestInfo = await info(guest);
assert(hostInfo.mode === 'online' && guestInfo.mode === 'online', '双方进入 online 模式');
assert(hostInfo.online.slot === 'fire' && hostInfo.online.isHost === true, '房主操控火男孩');
assert(guestInfo.online.slot === 'water' && guestInfo.online.isHost === false, '队友操控冰女孩');
assert((await host.textContent('#hud-mode')).includes('火男孩'), '房主 HUD 标注“你是火男孩”');
assert((await guest.textContent('#hud-mode')).includes('冰女孩'), '队友 HUD 标注“你是冰女孩”');
await wait(700);
await host.screenshot({ path: path.join(OUT, 'e2e-online-04-host-game.png') });
await guest.screenshot({ path: path.join(OUT, 'e2e-online-05-guest-game.png') });

// 5) 输入双向同步：队友向右走，房主应当从快照里看到冰女孩 x 增加；房主按 A，队友应看到火男孩 x 减少
const gBefore = await guest.evaluate(() => ({ x: window.__emberfrost.getState().players[1].x }));
await guest.keyboard.down('ArrowRight');
await wait(320);
await guest.keyboard.up('ArrowRight');
await wait(450);
const gAfterOnHost = await host.evaluate(() => ({ x: window.__emberfrost.getState().players[1].x, t: window.__emberfrost.getState().time }));
assert(gAfterOnHost.x > gBefore.x + 0.8, `队友输入同步到房主 (冰女孩 x ${gBefore.x.toFixed(2)} → ${gAfterOnHost.x.toFixed(2)})`);
const fBefore = await host.evaluate(() => ({ x: window.__emberfrost.getState().players[0].x }));
await host.keyboard.down('a');
await wait(300);
await host.keyboard.up('a');
await wait(450);
const fAfterOnGuest = await guest.evaluate(() => ({ x: window.__emberfrost.getState().players[0].x }));
assert(fAfterOnGuest.x < fBefore.x - 0.8, `房主输入同步到队友 (火男孩 x ${fBefore.x.toFixed(2)} → ${fAfterOnGuest.x.toFixed(2)})`);
const pingTxt = await host.textContent('#hud-ping-text');
assert(/\d+ ms/.test(pingTxt), `延迟显示正常 (${pingTxt})`);
await wait(300);
await host.screenshot({ path: path.join(OUT, 'e2e-online-06-after-move.png') });

// 6) 联机中的离开确认（Esc 打开，取消后继续）
await host.keyboard.press('Escape');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'leave-confirm', null, { timeout: 3000 });
assert(await host.isVisible('#peer-modal'), 'Esc 弹出离开房间确认');
assert(await host.isVisible('#btn-peer-cancel'), '离开确认提供“继续游戏”按钮');
await host.screenshot({ path: path.join(OUT, 'e2e-online-07-leave-confirm.png') });
await host.click('#btn-peer-cancel');
await wait(250);
assert((await host.evaluate(() => window.__emberfrost.getScreen())) === 'playing', '取消离开后继续对局');

// 7) 队友离开：房主看到“队友离开了房间”，返回主菜单后房间被清理
await guest.keyboard.press('Escape');
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'leave-confirm', null, { timeout: 3000 });
await guest.click('#btn-peer-ok');
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'peer-left', null, { timeout: 5000 });
assert((await host.textContent('#peer-title')) === '队友离开了房间', '房主收到队友离开提示');
assert(await host.isVisible('#peer-modal'), '队友离开提示弹窗可见');
await wait(350);
await host.screenshot({ path: path.join(OUT, 'e2e-online-08-peer-left.png') });
await host.click('#btn-peer-ok');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
assert(await host.isVisible('#menu'), '房主回到主菜单');

// 8) 服务器房间已清理
await wait(500);
const health = await (await fetch('http://127.0.0.1:8787/health')).json();
assert(health.rooms === 0, `服务器房间已清理 (rooms=${health.rooms})`);

assert(errors.length === 0, `两个页面均无控制台错误（${errors.length} 条）`);
await browser.close();
console.log('\nONLINE BASIC E2E PASS');
