// QA 探针 · 联机（双上下文）：#btn-leave-room / 房主重开二次确认 + Esc 取消 / 四弹窗可访问性 / /health 语义 / 四张联机截图
// 运行：node scripts/qa/qa-online.mjs
import { launchBrowser } from '../_browser.mjs';
import { BASE, attachErrors, tracker, writeResult, sleep, snap, health, dialogA11y, probeRects } from './_lib.mjs';

const browser = await launchBrowser();
const errors = [];
const t = tracker('online');
const R = {};

async function mkPage(tag) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  attachErrors(page, tag, errors);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
  await sleep(400);
  return page;
}
const host = await mkPage('host');
const guest = await mkPage('guest');
const info = async (p) => p.evaluate(() => ({ screen: window.__emberfrost.getScreen(), mode: window.__emberfrost.getMode(), online: window.__emberfrost.getOnline() }));
const st = async (p) => p.evaluate(() => { const s = window.__emberfrost.getState(); return s ? { t: +s.time.toFixed(2), px: s.players.map((q) => +q.x.toFixed(2)), triggers: s.triggers } : null; });

const h0 = await health();
console.log('   开局 /health:', JSON.stringify(h0));
t(h0.rooms === 0 && h0.players === 0, `/health 空闲态 rooms=${h0.rooms} players=${h0.players}（connections=${h0.connections}）`, h0);

// 1) 建房
await host.click('#btn-online');
await host.waitForSelector('#lobby-overlay:not(.is-hidden)', { timeout: 5000 });
await host.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 9000 });
const lobbyA11y = await host.evaluate(() => {
  const el = document.getElementById('lobby-overlay');
  const ae = document.activeElement;
  return { role: el.getAttribute('role'), ariaModal: el.getAttribute('aria-modal'), labelledby: el.getAttribute('aria-labelledby'), labelText: (() => { const l = document.getElementById(el.getAttribute('aria-labelledby')); return l ? l.textContent.trim() : null; })(), focused: ae ? ae.id || ae.tagName : null, focusInOverlay: !!(ae && el.contains(ae)) };
});
await host.click('#btn-create-room');
await host.waitForSelector('#create-room-view:not(.is-hidden)', { timeout: 5000 });
const code = (await host.textContent('#room-code')).trim();
const h1 = await health();
console.log('   建房后 /health:', JSON.stringify(h1), ' 房间码', code, ' 大厅 a11y:', JSON.stringify(lobbyA11y));
R.lobbyA11y = lobbyA11y;
R.code = code;
t(/^[A-Z0-9]{4}$/.test(code), `生成 4 位房间码 ${code}`);
t(lobbyA11y.role === 'dialog' && lobbyA11y.ariaModal === 'true' && lobbyA11y.focusInOverlay, `QA-09 大厅弹窗 role=${lobbyA11y.role}/aria-modal=${lobbyA11y.ariaModal}/焦点在弹窗内=${lobbyA11y.focusInOverlay}（${lobbyA11y.focused}）`, lobbyA11y);
t(h1.rooms === 1 && h1.players === 1, `QA-12 /health 建房后 rooms=${h1.rooms} players=${h1.players}（connections=${h1.connections}）`, h1);

// 2) 队友加入（小写房间码）
await guest.click('#btn-online');
await guest.waitForSelector('#lobby-overlay:not(.is-hidden)', { timeout: 5000 });
await guest.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 9000 });
await guest.click('#tab-join');
await guest.fill('#join-code', code.toLowerCase());
await guest.click('#btn-join-room');
await guest.waitForSelector('#join-room-view:not(.is-hidden)', { timeout: 5000 });
const h2 = await health();
console.log('   队友加入后 /health:', JSON.stringify(h2));
t(h2.rooms === 1 && h2.players === 2, `QA-12 /health 联机中 rooms=${h2.rooms} players=${h2.players} connections=${h2.connections}`, h2);

// 3) 开始
await host.waitForFunction(() => !document.getElementById('btn-start-online').disabled, null, { timeout: 6000 });
await host.click('#btn-start-online');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 9000 });
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 9000 });
await sleep(900);
const h3 = await health();
const hostUi = await host.evaluate(() => {
  const b = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { display: cs.display, vis: cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0, r: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
  };
  return { leave: b('#btn-leave-room'), restart: b('#btn-restart'), pause: b('#btn-pause'), hintFire: b('#hint-fire'), hintWater: b('#hint-water'), mode: document.getElementById('hud-mode').textContent.trim() };
});
const guestUi = await guest.evaluate(() => {
  const b = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return { display: cs.display, vis: cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0, r: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] };
  };
  return { leave: b('#btn-leave-room'), restart: b('#btn-restart'), pause: b('#btn-pause'), hintFire: b('#hint-fire'), hintWater: b('#hint-water'), mode: document.getElementById('hud-mode').textContent.trim(), ping: document.getElementById('hud-ping-text').textContent.trim() };
});
console.log('   房主 HUD:', JSON.stringify(hostUi));
console.log('   队友 HUD:', JSON.stringify(guestUi));
R.hostUi = hostUi;
R.guestUi = guestUi;
R.healthPlaying = h3;
t(hostUi.leave.vis && guestUi.leave.vis, `QA-03 联机中「离开房间」按钮双方可见（房主 ${hostUi.leave.display}，队友 ${guestUi.leave.display}）`, [hostUi.leave, guestUi.leave]);
t(hostUi.restart.vis && !guestUi.restart.vis, `GD-08 房主可见重开按钮、队友隐藏（房主 ${hostUi.restart.vis} / 队友 ${guestUi.restart.vis}）`, [hostUi.restart.vis, guestUi.restart.vis]);
t(!hostUi.pause.vis && !guestUi.pause.vis, '联机中暂停按钮隐藏', [hostUi.pause.vis, guestUi.pause.vis]);
t(hostUi.hintFire.vis && !hostUi.hintWater.vis && guestUi.hintWater.vis && !guestUi.hintFire.vis, '联机只显示本人键位卡', { host: [hostUi.hintFire.vis, hostUi.hintWater.vis], guest: [guestUi.hintFire.vis, guestUi.hintWater.vis] });
t(hostUi.mode.includes('火男孩') && guestUi.mode.includes('冰女孩'), `HUD 身份标注正确（房主"${hostUi.mode}" / 队友"${guestUi.mode}"）`, [hostUi.mode, guestUi.mode]);
t(h3.rooms === 1 && h3.players === 2, `QA-12 对局中 /health rooms=${h3.rooms} players=${h3.players} connections=${h3.connections}`, h3);
await snap(host, 'qa-after-online-host-1440.png');
await snap(guest, 'qa-after-online-guest-1440.png');

// 4) 鼠标点「离开房间」→ 确认弹窗 → Esc 取消
const leaveBox = hostUi.leave.r;
await host.mouse.click(leaveBox[0] + leaveBox[2] / 2, leaveBox[1] + leaveBox[3] / 2);
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'leave-confirm', null, { timeout: 4000 });
const leaveA11y = await dialogA11y(host, '#peer-modal', 5);
const leaveTitle = await host.textContent('#peer-title');
const leaveBtns = await host.evaluate(() => ({ cancel: document.getElementById('btn-peer-cancel').textContent.replace(/\s+/g, ' ').trim(), ok: document.getElementById('btn-peer-ok').textContent.replace(/\s+/g, ' ').trim() }));
console.log('   离开确认:', JSON.stringify({ leaveTitle, leaveBtns, leaveA11y }));
R.leaveConfirm = { leaveTitle, leaveBtns, leaveA11y };
t(leaveA11y.visible && leaveA11y.role === 'dialog' && leaveA11y.ariaModal === 'true', `QA-03 鼠标点击"离开房间"弹出确认（标题"${leaveTitle}"；按钮 ${leaveBtns.cancel} / ${leaveBtns.ok}）`, leaveA11y);
t(leaveA11y.focused === 'btn-peer-ok' && leaveA11y.trapped, `QA-09 离开确认弹窗焦点=${leaveA11y.focused}、Tab 圈定=${leaveA11y.trapped}`, leaveA11y.tabSeq.map((x) => x.id));
await snap(host, 'qa-after-online-leave-confirm-1440.png');
await host.keyboard.press('Escape');
await sleep(400);
const afterEsc = await host.evaluate(() => ({ screen: window.__emberfrost.getScreen(), hidden: document.getElementById('peer-modal').classList.contains('is-hidden') }));
t(afterEsc.screen === 'playing' && afterEsc.hidden, `Esc 取消离开确认回到对局（screen=${afterEsc.screen}）`, afterEsc);

// 5) 房主重开：二次确认 → Esc 取消 → 再确认
await host.evaluate(() => { window.__emberfrost.getState().players[0].x = 1.23; });
const beforeRestart = { host: await st(host), guest: await st(guest) };
await host.click('#btn-restart');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'restart-confirm', null, { timeout: 4000 });
const restartDlg = await dialogA11y(host, '#peer-modal', 4);
const restartTitle = await host.textContent('#peer-title');
console.log('   重开确认:', JSON.stringify({ restartTitle, restartDlg }));
await snap(host, 'qa-after-online-restart-confirm-1440.png');
t(restartDlg.visible && restartDlg.focused === 'btn-peer-ok' && restartDlg.trapped, `GD-08 房主重开弹出二次确认（标题"${restartTitle}"，焦点 ${restartDlg.focused}，Tab 圈定 ${restartDlg.trapped}）`, restartDlg);
await host.keyboard.press('Escape');
await sleep(400);
const afterEsc2 = await host.evaluate(() => ({ screen: window.__emberfrost.getScreen(), t: +window.__emberfrost.getState().time.toFixed(2) }));
t(afterEsc2.screen === 'playing' && afterEsc2.t > 0.3, `Esc 取消重开确认、对局未重置（screen=${afterEsc2.screen}, t=${afterEsc2.t}）`, afterEsc2);
await host.click('#btn-restart');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'restart-confirm', null, { timeout: 4000 });
await sleep(200);
await host.click('#btn-peer-ok');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 5000 });
await sleep(700);
const afterRestart = { host: await st(host), guest: await st(guest) };
const h4 = await health();
console.log('   重开前:', JSON.stringify(beforeRestart), ' 重开后:', JSON.stringify(afterRestart), ' /health:', JSON.stringify(h4));
R.restart = { beforeRestart, afterRestart, h4 };
t(afterRestart.host.t < 1.5 && afterRestart.guest.t < 1.5, `GD-08 房主确认后两端同帧重开（房主 t=${afterRestart.host.t} / 队友 t=${afterRestart.guest.t}）`, afterRestart);
t(afterRestart.guest.px[0] < 0 && Math.abs(afterRestart.guest.px[0] + 3.5) < 0.2, `重开后角色回到出生点（队友看到火男孩 x=${afterRestart.guest.px[0]}）`, afterRestart.guest.px);
t(Object.values(afterRestart.host.triggers).every((v) => v === false), '重开后机关触发全部复位', afterRestart.host.triggers);
t(h4.rooms === 1 && h4.players === 2, `重开不解散房间（rooms=${h4.rooms} players=${h4.players}）`, h4);

// 6) 房主刷新 → 队友收到「房主离开了房间」
await host.reload({ waitUntil: 'load' });
await host.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'peer-left', null, { timeout: 6000 });
await sleep(350);
const hostLeftTitle = await guest.textContent('#peer-title');
const hostLeftA11y = await guest.evaluate(() => {
  const el = document.getElementById('peer-modal');
  const ae = document.activeElement;
  return { role: el.getAttribute('role'), ariaModal: el.getAttribute('aria-modal'), focused: ae ? ae.id || ae.tagName : null, inModal: !!(ae && el.contains(ae)), text: document.getElementById('peer-text').textContent.trim() };
});
console.log('   房主刷新后 队友侧:', hostLeftTitle, JSON.stringify(hostLeftA11y));
R.hostLeft = { title: hostLeftTitle, a11y: hostLeftA11y };
t(hostLeftTitle === '房主离开了房间', `房主刷新后队友收到「${hostLeftTitle}」`, hostLeftTitle);
t(hostLeftA11y.role === 'dialog' && hostLeftA11y.ariaModal === 'true' && hostLeftA11y.inModal, `QA-09 通知类弹窗 role/aria-modal/焦点在弹窗内（${hostLeftA11y.focused}）`, hostLeftA11y);
await snap(guest, 'qa-after-online-hostleft-1440.png');
await guest.click('#btn-peer-ok');
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
await sleep(500);
const h5 = await health();
t(h5.rooms === 0, `房主刷新后房间已清理（rooms=${h5.rooms} players=${h5.players} connections=${h5.connections}）`, h5);

// 7) 再来一局，队友硬断线 → 房主收到「队友离开了房间」
await host.click('#btn-online');
await host.waitForSelector('#lobby-overlay:not(.is-hidden)', { timeout: 5000 });
await host.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 9000 });
await host.click('#btn-create-room');
await host.waitForSelector('#create-room-view:not(.is-hidden)', { timeout: 5000 });
const code2 = (await host.textContent('#room-code')).trim();
await guest.click('#btn-online');
await guest.waitForSelector('#lobby-overlay:not(.is-hidden)', { timeout: 5000 });
await guest.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 9000 });
await guest.click('#tab-join');
await guest.fill('#join-code', code2);
await guest.click('#btn-join-room');
await guest.waitForSelector('#join-room-view:not(.is-hidden)', { timeout: 5000 });
await host.waitForFunction(() => !document.getElementById('btn-start-online').disabled, null, { timeout: 6000 });
await host.click('#btn-start-online');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 9000 });
await guest.waitForFunction(() => window.__emberfrost.getScreen() === 'playing', null, { timeout: 9000 });
await sleep(800);
const tClose = Date.now();
await guest.evaluate(() => window.__emberfrost.net.ws.close());
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'peer-left', null, { timeout: 6000 });
const noticeMs = Date.now() - tClose;
await sleep(350);
const peerTitle = await host.textContent('#peer-title');
const peerText = await host.textContent('#peer-text');
const hostConnAfter = await health();
console.log('   队友硬断线:', { noticeMs, peerTitle, peerText, hostConnAfter });
R.peerGone = { noticeMs, peerTitle, peerText, hostConnAfter };
t(peerTitle === '队友离开了房间' && noticeMs <= 2000, `队友硬断线后房主 ${noticeMs}ms 内收到「${peerTitle}」`, { noticeMs, peerTitle });
await snap(host, 'qa-after-online-peer-disconnected-1440.png');
await host.click('#btn-peer-ok');
await host.waitForFunction(() => window.__emberfrost.getScreen() === 'menu', null, { timeout: 5000 });
await sleep(600);
const hEnd = await health();
console.log('   收尾 /health:', JSON.stringify(hEnd));
R.healthEnd = hEnd;
t(hEnd.rooms === 0 && hEnd.players === 0, `收尾 /health rooms=${hEnd.rooms} players=${hEnd.players} connections=${hEnd.connections}`, hEnd);

t(errors.length === 0, `联机探针 console error / pageerror 0 条（实测 ${errors.length}）`, errors);
R.errors = errors;
R.summary = t.summary();
writeResult('qa-online.json', R);
await browser.close();
console.log('QA-ONLINE DONE');
