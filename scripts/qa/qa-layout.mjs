// QA 探针 · 四视口版式审计（菜单无滚动 / 紧凑键位可见 / 大厅 foot 不裁 / 过关面板不裁 / 关键字号）
// 运行：node scripts/qa/qa-layout.mjs
import { launchBrowser } from '../_browser.mjs';
import { BASE, attachErrors, tracker, writeResult, sleep, snap, auditLayout, panelScroll } from './_lib.mjs';

const browser = await launchBrowser();
const errors = [];
const t = tracker('layout');
const result = { views: {} };
const R0_guide = {};

const FONT_SELS = [
  '.hud-mode', '.hud-chapter', '.hud-level-name', '#hud-timer', '.gem-label', '.gem-count b',
  '.control-head em', '.keys-note', '.keycap', '#level-hint-short', '#level-hint-text',
  '#compact-keys .ck', '.toast', '.chapter-pill', '.menu-foot', '.side-caption small', '.side-copy b',
];

const overlapRects = (a, b) => a.x0 < b.x1 - 0.5 && a.x1 > b.x0 + 0.5 && a.y0 < b.y1 - 0.5 && a.y1 > b.y0 + 0.5;

async function forceWin(page, fire, water) {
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
  await sleep(750);
}

const VIEWS = [
  { w: 1440, h: 900, key: '1440', shots: false },
  { w: 1280, h: 720, key: '1280', shots: { game: 'qa-after-game-1280.png' } },
  { w: 1024, h: 768, key: '1024', shots: { game: 'qa-after-game-1024.png' } },
  { w: 800, h: 600, key: '800', shots: { menu: 'qa-after-menu-800.png', guide: 'qa-after-guide-800.png', game: 'qa-after-game-800.png', win: 'qa-after-win-800.png', lobby: 'qa-after-lobby-800.png' } },
];

for (const v of VIEWS) {
  const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  attachErrors(page, `layout-${v.key}`, errors);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 40000 });
  await sleep(700);
  const R = {};

  // ---- 菜单 ----
  const menu = await auditLayout(page, ['.menu-foot', '.side-caption small', '.chapter-pill']);
  R.menu = menu;
  const noScrollMenu = menu.scroll.docH <= v.h + 1 && menu.scroll.docW <= v.w + 1;
  t(noScrollMenu, `[${v.key}] 菜单无滚动（doc ${menu.scroll.docW}×${menu.scroll.docH} vs 视口 ${v.w}×${v.h}）`, menu.scroll);
  t(menu.clipped.length === 0, `[${v.key}] 菜单可见文本/按钮无出视口（clipped ${menu.clipped.length}）`, menu.clipped.slice(0, 4));
  t(!!(menu.fonts['.chapter-pill'] && menu.fonts['.chapter-pill'].vis), `[${v.key}] 三张章节 pill 可见`);
  if (v.shots?.menu) await snap(page, v.shots.menu);

  // ---- 游戏内 ----
  await page.click('#btn-local');
  await sleep(900);
  const guide = await page.evaluate(() => ({
    intro: document.getElementById('level-intro').classList.contains('is-showing'),
    action: document.getElementById('level-hint').classList.contains('is-action'),
    short: document.getElementById('level-hint-short').textContent.trim(),
    detail: document.getElementById('level-hint-text').textContent.trim(),
  }));
  R0_guide[v.key] = guide;
  if (v.shots?.guide) await snap(page, v.shots.guide);
  // 等首次进关动作条（6s）结束，再测静态两行 hint（与基线同一时点）
  try {
    await page.waitForFunction(() => !document.getElementById('level-hint').classList.contains('is-action'), null, { timeout: 9000 });
  } catch {}
  await sleep(500);
  const game = await auditLayout(page, FONT_SELS);
  R.game = game;
  const gs = await page.evaluate(() => {
    const r = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const cs = getComputedStyle(el);
      const b = el.getBoundingClientRect();
      return { display: cs.display, vis: cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0, x0: +b.left.toFixed(1), y0: +b.top.toFixed(1), x1: +b.right.toFixed(1), y1: +b.bottom.toFixed(1), text: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60) };
    };
    const hint = document.getElementById('level-hint-text');
    const hintBox = document.getElementById('level-hint');
    return {
      compact: r('#compact-keys'),
      hintFire: r('#hint-fire'),
      hintWater: r('#hint-water'),
      hintBox: r('#level-hint'),
      statusStrip: r('#status-strip'),
      hudTop: r('.hud-top'),
      hudBottom: r('.hud-bottom'),
      hintScroll: { sw: hintBox.scrollWidth, cw: hintBox.clientWidth, sh: hintBox.scrollHeight, ch: hintBox.clientHeight },
      textTrunc: hint ? hint.scrollWidth > hint.clientWidth + 1 : null,
      hintLines: (() => {
        const el = document.getElementById('level-hint');
        const body = el.querySelector('.hint-body');
        if (!body) return null;
        const short = document.getElementById('level-hint-short');
        const detail = document.getElementById('level-hint-text');
        const lh = parseFloat(getComputedStyle(detail).lineHeight) || 18;
        return { detailTop: Math.round(detail.getBoundingClientRect().top), detailBottom: Math.round(detail.getBoundingClientRect().bottom), lineH: Math.round(lh), lines: Math.round(detail.getBoundingClientRect().height / lh) };
      })(),
      docScroll: { sh: document.documentElement.scrollHeight, sw: document.documentElement.scrollWidth, y: scrollY },
    };
  });
  R.gameDom = gs;
  R.guide = guide;
  const keysShown = gs.compact.vis || (gs.hintFire.vis && gs.hintWater.vis);
  t(keysShown, `[${v.key}] 键位映射在 HUD 可见（紧凑行 ${gs.compact.vis ? '显示' : '隐藏'} / 双键位卡 ${gs.hintFire.vis && gs.hintWater.vis ? '显示' : '隐藏'}）`, { compact: gs.compact.vis, fire: gs.hintFire.vis, water: gs.hintWater.vis });
  t(gs.docScroll.sh <= v.h + 1 && gs.docScroll.sw <= v.w + 1 && gs.docScroll.y === 0, `[${v.key}] 游戏内无页面滚动（doc ${gs.docScroll.sw}×${gs.docScroll.sh}，scrollY ${gs.docScroll.y}）`, gs.docScroll);
  t(gs.hintScroll.sw <= gs.hintScroll.cw + 1 && !gs.textTrunc, `[${v.key}] 提示条未截断（scrollW ${gs.hintScroll.sw} ≤ clientW ${gs.hintScroll.cw}）`, gs.hintScroll);
  t(gs.hintLines && gs.hintLines.lines <= 2, `[${v.key}] 提示条 ≤2 行（实测 ${gs.hintLines?.lines} 行）`, gs.hintLines);
  const rects = { hint: gs.hintBox, compact: gs.compact, fire: gs.hintFire, water: gs.hintWater, top: gs.hudTop };
  const visKeys = ['hint', 'compact', 'fire', 'water', 'top'].filter((k) => rects[k] && rects[k].vis);
  const clashes = [];
  for (let i = 0; i < visKeys.length; i++) for (let j = i + 1; j < visKeys.length; j++) if (overlapRects(rects[visKeys[i]], rects[visKeys[j]])) clashes.push(`${visKeys[i]}×${visKeys[j]}`);
  t(clashes.length === 0, `[${v.key}] HUD 区块互不重叠（提示/键位行/键位卡/顶栏；冲突 ${clashes.length}）`, clashes);
  t(game.clipped.length === 0, `[${v.key}] 游戏内可见文本/按钮无出视口（clipped ${game.clipped.length}）`, game.clipped.slice(0, 4));
  if (v.shots?.game) await snap(page, v.shots.game);

  // ---- 过关面板 ----
  await forceWin(page, [-4.1, 0, -4.8], [4.1, 0, -4.8]);
  const win = await auditLayout(page, []);
  const winDom = await page.evaluate(() => {
    const b = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { x0: +r.left.toFixed(1), y0: +r.top.toFixed(1), x1: +r.right.toFixed(1), y1: +r.bottom.toFixed(1), vis: cs.display !== 'none' && +cs.opacity > 0, sh: el.scrollHeight, ch: el.clientHeight };
    };
    return { modal: b('#win-modal'), card: b('.win-panel'), next: b('#btn-next'), menu: b('#btn-win-menu'), title: document.getElementById('win-title')?.textContent, stars: document.querySelectorAll('#win-stars .star.is-on').length };
  });
  R.win = { audit: win, dom: winDom };
  t(win.clipped.length === 0, `[${v.key}] 过关面板可见文本/按钮无出视口（clipped ${win.clipped.length}）`, win.clipped.slice(0, 4));
  t(winDom.card && winDom.card.x0 >= -0.5 && winDom.card.y0 >= -0.5 && winDom.card.x1 <= v.w + 0.5 && winDom.card.y1 <= v.h + 0.5, `[${v.key}] 过关面板卡片整体在视口内（${JSON.stringify(winDom.card)}）`, winDom.card);
  t(winDom.card && winDom.card.sh <= winDom.card.ch + 1, `[${v.key}] 过关面板无需内部滚动（scrollH ${winDom.card?.sh} / clientH ${winDom.card?.ch}）`, winDom.card);
  if (v.shots?.win) await snap(page, v.shots.win);

  // ---- 联机大厅 ----
  await page.click('#btn-win-menu');
  await sleep(700);
  await page.click('#btn-online');
  await page.waitForSelector('#lobby-overlay:not(.is-hidden)', { timeout: 5000 });
  await page.waitForFunction(() => document.getElementById('lobby-conn-status').classList.contains('is-ok'), null, { timeout: 9000 });
  await page.click('#btn-create-room');
  await page.waitForSelector('#create-room-view:not(.is-hidden)', { timeout: 5000 });
  await sleep(350);
  const lobby = await auditLayout(page, []);
  const lobDom = await page.evaluate(() => {
    const b = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return { vis: cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0, x0: +r.left.toFixed(1), y0: +r.top.toFixed(1), x1: +r.right.toFixed(1), y1: +r.bottom.toFixed(1), sh: el.scrollHeight, ch: el.clientHeight };
    };
    return { panel: b('.lobby-panel'), foot: b('.lobby-foot'), conn: b('#lobby-conn-status'), code: (document.getElementById('room-code')?.textContent || '').trim(), overlayRole: document.getElementById('lobby-overlay').getAttribute('role'), ariaModal: document.getElementById('lobby-overlay').getAttribute('aria-modal'), labelledby: document.getElementById('lobby-overlay').getAttribute('aria-labelledby'), focus: document.activeElement?.id };
  });
  R.lobby = { audit: lobby, dom: lobDom };
  t(lobby.clipped.length === 0, `[${v.key}] 大厅可见文本/按钮无出视口（clipped ${lobby.clipped.length}）`, lobby.clipped.slice(0, 4));
  t(lobDom.foot && lobDom.foot.y1 <= v.h + 0.5, `[${v.key}] 大厅底部连接状态行不被裁（foot bottom ${lobDom.foot?.y1} ≤ ${v.h}）`, lobDom.foot);
  t(lobDom.panel && lobDom.panel.sh <= lobDom.panel.ch + 1, `[${v.key}] 大厅面板内容无需内部滚动（scrollH ${lobDom.panel?.sh} / clientH ${lobDom.panel?.ch}）`, lobDom.panel);
  if (v.shots?.lobby) await snap(page, v.shots.lobby);

  result.views[v.key] = R;
  await ctx.close();
}

t(errors.length === 0, `版式探针过程 console error / pageerror 0 条（实测 ${errors.length}）`, errors);
result.errors = errors;
result.summary = t.summary();
writeResult('qa-layout.json', result);
await browser.close();
console.log('QA-LAYOUT DONE');
