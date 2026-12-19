import './style.css';
import { GameRenderer } from './render/GameRenderer.js';
import { LEVELS } from './game/sim/levels.js';
import { Simulation } from './game/sim/Simulation.js';
import { blankInput, HAZARD_LABEL, SLOT_INDEX } from './game/sim/constants.js';
import { FP, FpLookController, booleansToWorld, spawnYaw } from './game/fp.js';
import { InputManager } from './game/input.js';
import { AudioEngine } from './game/audio.js';
import { LocalSession } from './game/net/LocalSession.js';
import { OnlineSession } from './game/net/OnlineSession.js';
import { NetClient } from './game/net/NetClient.js';
import { recordResult, starsForDeaths, getBest, hasSeenIntro, markIntroSeen } from './game/progress.js';
import {
  deriveStatusChips,
  deriveTrapped,
  deriveRescued,
  isHoldPadThreat,
  firstAction,
  padInfo,
  deriveBestSub,
  formatTime,
} from './game/hudState.js';

const $ = (id) => document.getElementById(id);

const audio = new AudioEngine();
const input = new InputManager();
const net = new NetClient();
const look = new FpLookController();
const allyProj = { x: 0, y: 0, behind: false };

let renderer = null;
let previewState = null;
let menuLevel = 0;
let screen = 'menu'; // menu | playing | paused | won | leave-confirm | restart-confirm | peer-left
let mode = 'local'; // local | online
let currentLevelIndex = 0;
let localSession = null;
let onlineSession = null;
let winNotified = false;
let pendingWin = null;
let winNextBusy = false;
let lastPeerState = null;
let lastFrame = performance.now();
let bootHidden = false;
let flashTimer = 0;
let lastMotionScreen = 'idle';

const online = {
  roomId: null,
  slot: null,
  isHost: false,
  peerReady: false,
  inGame: false,
  lobbyLevel: 0,
  connected: false,
};
let lobbyTab = 'create';
let createPending = false;
let joinPending = false;
let joinPendingTimer = 0;
let createPendingTimer = 0;
let peerModalMode = 'notify';
let hudCache = { fireGems: -1, waterGems: -1, fireDone: false, waterDone: false, timer: '' };
let hudPrev = { trapped: [false, false], statusKey: '' };

// 第一人称 HUD 脏检查缓存（DOM 与渲染状态联动）
let fpAlivePrev = true;
let fpFadeLast = -1;
let fpHintMode = '';
let fpHintTimer = 0;
const fpAlly = { text: '', dist: -2, x: -999, y: -999, ang: -999, ax: -999, ay: -999 };
const fpCursor = { tag: null, arrow: null };

// 首次引导（intro / 动作条）计时器与焦点管理
let introTimer = 0;
let actionTimer = 0;
let guideActive = false;
let activeDialog = null;
let modalReturnFocus = null;

// ---------------------------------------------------------------------------
// 基础 UI 工具
// ---------------------------------------------------------------------------
function hide(el) {
  if (el) el.classList.add('is-hidden');
}
function show(el) {
  if (el) el.classList.remove('is-hidden');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}

function clearToasts() {
  const box = $('toasts');
  if (box) box.innerHTML = '';
}

function showToast(text, tone = 'info', ms = 2200) {
  const box = $('toasts');
  if (!box) return;
  while (box.children.length >= 3) box.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast toast--${tone}`;
  const dot = document.createElement('span');
  dot.className = 'toast-dot';
  const span = document.createElement('span');
  span.className = 'toast-text';
  span.textContent = text;
  el.append(dot, span);
  box.appendChild(el);
  window.setTimeout(() => {
    el.classList.add('is-leaving');
    window.setTimeout(() => el.remove(), 260);
  }, ms);
}

function flashDamage(cause) {
  const el = $('damage-flash');
  if (!el) return;
  const colors = {
    water: 'rgba(86, 176, 255, 0.62)',
    lava: 'rgba(255, 112, 44, 0.62)',
    acid: 'rgba(122, 255, 92, 0.58)',
    void: 'rgba(140, 112, 255, 0.56)',
  };
  el.style.boxShadow = `inset 0 0 150px 34px ${colors[cause] || colors.acid}`;
  el.classList.add('is-active');
  window.clearTimeout(flashTimer);
  flashTimer = window.setTimeout(() => el.classList.remove('is-active'), 100);
}

function updateSoundButton() {
  const btn = $('btn-sound');
  if (!btn) return;
  btn.classList.toggle('is-muted', audio.muted);
  btn.classList.toggle('is-unavailable', !!audio.failed);
  btn.setAttribute('aria-label', audio.failed ? '当前环境不支持音频' : audio.muted ? '开启音效' : '静音');
  btn.title = audio.failed ? '当前环境不支持音频' : audio.muted ? '开启音效 (M)' : '静音 (M)';
}

function toggleSound() {
  const muted = audio.toggleMute();
  updateSoundButton();
  if (!muted) {
    audio.unlock();
    audio.play('ui');
  }
}

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

// ---------------------------------------------------------------------------
// 弹窗焦点管理（QA-09）：打开聚焦主按钮、Tab 圈定、关闭归还
// ---------------------------------------------------------------------------
function focusables(root) {
  if (!root) return [];
  return Array.from(
    root.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')
  ).filter((el) => !el.classList.contains('is-hidden') && el.offsetParent !== null);
}

function openDialog(modal, primary = null) {
  if (!modal) return;
  const cur = document.activeElement;
  modalReturnFocus = cur && cur !== document.body ? cur : null;
  activeDialog = modal;
  window.setTimeout(() => {
    if (activeDialog !== modal || modal.classList.contains('is-hidden')) return;
    const list = focusables(modal);
    const target = primary && list.includes(primary) ? primary : list[0];
    if (target) target.focus({ preventScroll: true });
  }, 30);
}

function closeDialog(modal) {
  if (activeDialog === modal) activeDialog = null;
  const back = modalReturnFocus;
  modalReturnFocus = null;
  // 归还触发按钮；若触发按钮在 HUD 图标区（游戏输入按钮），改为失焦，避免空格误触
  if (back && back.isConnected && back.offsetParent !== null && !back.closest('#hud')) {
    back.focus({ preventScroll: true });
    return;
  }
  const cur = document.activeElement;
  if (cur && cur !== document.body && typeof cur.blur === 'function') cur.blur();
}

function trapTab(e) {
  if (e.key !== 'Tab' || !activeDialog) return;
  const list = focusables(activeDialog);
  if (!list.length) return;
  const first = list[0];
  const last = list[list.length - 1];
  const cur = document.activeElement;
  if (!activeDialog.contains(cur)) {
    e.preventDefault();
    (e.shiftKey ? last : first).focus();
    return;
  }
  if (e.shiftKey && cur === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && cur === last) {
    e.preventDefault();
    first.focus();
  }
}

// ---------------------------------------------------------------------------
// 主菜单 / 章节预览（QA-13：章节 pill 显示本机最佳纪录）
// ---------------------------------------------------------------------------

// A-01（制作人裁决 ③）：菜单 attract 预览**专用**展示站位。
// 只改 previewState（菜单背景预览，不参与模拟），不影响真实关卡出生点（LEVELS[].spawns）、
// 联机、任何测试；进入游戏仍从真实出生点开始。
// 目的：火男孩与冰女孩在 1440×900 下都完整入画，且不被 .role-cards / 按钮 / .menu-side 遮挡
// （相机 attract 摆动 ±0.16rad 全程满足，见 scripts/polish-audit.mjs 的投影断言）。
const ATTRACT_POSE = { fireX: 2.8, waterX: 4.2 };

function makePreviewState(index) {
  const st = new Simulation(index).state;
  const sp = LEVELS[index].spawns;
  const water = st.players[1];
  const fire = st.players[0];
  Object.assign(fire, { x: ATTRACT_POSE.fireX, y: sp.water.y, z: water.z, faceX: 0, faceZ: 1 });
  Object.assign(water, { x: ATTRACT_POSE.waterX, y: sp.water.y, faceX: 0, faceZ: 1 });
  return st;
}

function syncMenuUI() {
  const level = LEVELS[menuLevel];
  document.querySelectorAll('.chapter-pill').forEach((pill) => {
    const lvl = Number(pill.dataset.level);
    const lv = LEVELS[lvl] || LEVELS[0];
    pill.classList.toggle('is-active', lvl === menuLevel);
    const small = pill.querySelector('.chapter-info small');
    if (small) {
      if (!small.dataset.defaultSub) small.dataset.defaultSub = small.textContent;
      const sub = deriveBestSub(getBest(lv.id));
      small.textContent = sub || small.dataset.defaultSub;
      small.classList.toggle('is-record', !!sub);
    }
  });
  $('level-subtitle').textContent = level.subtitle;
  $('menu-chapter-no').textContent = String(menuLevel + 1).padStart(2, '0');
  $('menu-chapter-name').textContent = level.name;
  $('lobby-chapter-name').textContent = `${level.chapter} · ${level.name}`;
}

function selectMenuLevel(index, preview = true) {
  const n = LEVELS.length;
  menuLevel = ((Math.trunc(index) % n) + n) % n;
  syncMenuUI();
  if (preview && renderer) {
    previewState = makePreviewState(menuLevel);
    if (screen === 'menu') renderer.loadLevel(menuLevel, previewState, 'attract');
  }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------
const CHIP_ICONS = {
  hold: '<svg viewBox="0 0 16 16"><path d="M8 2.2 13.4 8 8 13.8 2.6 8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="8" cy="8" r="1.5" fill="currentColor"/></svg>',
  latch: '<svg viewBox="0 0 16 16"><rect x="3.4" y="3.4" width="6.6" height="6.6" fill="none" stroke="currentColor" stroke-width="1.5" transform="rotate(45 6.7 6.7)"/><rect x="6" y="6" width="6.6" height="6.6" fill="none" stroke="currentColor" stroke-width="1.5" transform="rotate(45 9.3 9.3)"/></svg>',
  flame: '<svg viewBox="0 0 16 16"><path d="M8 1.8c1.2 2.2 3.6 3.6 3.6 6.9A3.6 3.6 0 0 1 8 14.2a3.6 3.6 0 0 1-3.6-5.5c.2 1 1 1.5 1.6 1.6C5.7 7.6 7 4.8 8 1.8z" fill="currentColor"/></svg>',
  drop: '<svg viewBox="0 0 16 16"><path d="M8 1.8c2 2.6 4 4.6 4 7.4A4 4 0 0 1 4 9.2c0-2.8 2-4.8 4-7.4z" fill="currentColor"/></svg>',
  bubble: '<svg viewBox="0 0 16 16"><circle cx="6" cy="9.4" r="3.4" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="11.2" cy="5" r="1.9" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  skull: '<svg viewBox="0 0 16 16"><path d="M8 2.2a4.6 4.6 0 0 0-4.6 4.6c0 1.6.8 2.6 1.8 3.2v1.8h5.6V10c1-.6 1.8-1.6 1.8-3.2A4.6 4.6 0 0 0 8 2.2z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><circle cx="6.3" cy="7" r="1" fill="currentColor"/><circle cx="9.7" cy="7" r="1" fill="currentColor"/></svg>',
  flag: '<svg viewBox="0 0 16 16"><path d="M4 14V2.4M4 3h8l-2 2.6L12 8H4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

function renderStatusStrip(data) {
  const strip = $('status-strip');
  const box = $('status-chips');
  if (!strip || !box) return;
  const key = data.visible ? data.chips.map((c) => `${c.id}|${c.on ? 1 : 0}|${c.tone}|${c.label}`).join('~') : '';
  strip.classList.toggle('is-empty', !data.visible);
  if (key === hudPrev.statusKey) return;
  hudPrev.statusKey = key;
  if (!data.visible) {
    box.innerHTML = '';
    return;
  }
  box.innerHTML = data.chips
    .map(
      (c) =>
        `<span class="status-chip status-chip--${escapeHtml(c.tone)}${c.on ? ' is-on' : ''}" data-kind="${escapeHtml(c.kind)}"><i class="chip-ico" aria-hidden="true">${
          CHIP_ICONS[c.icon] || CHIP_ICONS.hold
        }</i><span class="chip-label">${escapeHtml(c.label)}</span></span>`
    )
    .join('');
}

function setHudStatic(level, modeText, slot) {
  $('hud-chapter').textContent = level.chapter;
  $('hud-level').textContent = level.name;
  $('hud-mode').textContent = modeText;
  $('level-hint-short').textContent = level.shortHint || '';
  $('level-hint-text').textContent = level.hint;
  setActionBar(null);
  const totals = { fire: 0, water: 0 };
  for (const g of level.gems) totals[g.type] += 1;
  $('fire-gems-total').textContent = String(totals.fire);
  $('water-gems-total').textContent = String(totals.water);
  $('fire-gems').textContent = '0';
  $('water-gems').textContent = '0';
  $('hud-timer').textContent = '00:00';
  $('chip-fire').classList.remove('is-complete');
  $('chip-water').classList.remove('is-complete');
  hudCache = { fireGems: 0, waterGems: 0, fireDone: false, waterDone: false, timer: '00:00' };
  hudPrev = { trapped: [false, false], statusKey: '__reset__' };
  renderStatusStrip({ visible: false, chips: [] });
  const hud = $('hud');
  hud.classList.toggle('online', mode === 'online');
  hud.classList.toggle('is-host', mode === 'online' && online.isHost);
  hud.classList.toggle('own-fire', mode === 'online' && slot === 'fire');
  hud.classList.toggle('own-water', mode === 'online' && slot === 'water');
  $('chip-fire').classList.toggle('is-own', mode === 'online' && slot === 'fire');
  $('chip-water').classList.toggle('is-own', mode === 'online' && slot === 'water');
  const ping = $('hud-ping');
  ping.classList.toggle('is-hidden', mode !== 'online');
  ping.classList.remove('is-bad');
  $('hud-ping-text').textContent = '测量中…';
}

function updateHud(state) {
  if (!state) return;
  let fg = 0;
  let wg = 0;
  for (const g of state.gems) {
    if (!g.collected) continue;
    if (g.type === 'fire') fg += 1;
    else wg += 1;
  }
  if (fg !== hudCache.fireGems) {
    $('fire-gems').textContent = String(fg);
    hudCache.fireGems = fg;
  }
  if (wg !== hudCache.waterGems) {
    $('water-gems').textContent = String(wg);
    hudCache.waterGems = wg;
  }
  const fd = !!state.unlocked.fire;
  const wd = !!state.unlocked.water;
  if (fd !== hudCache.fireDone) {
    $('chip-fire').classList.toggle('is-complete', fd);
    hudCache.fireDone = fd;
  }
  if (wd !== hudCache.waterDone) {
    $('chip-water').classList.toggle('is-complete', wd);
    hudCache.waterDone = wd;
  }
  const tm = formatTime(state.finish ? state.finish.time : state.time);
  if (tm !== hudCache.timer) {
    $('hud-timer').textContent = tm;
    hudCache.timer = tm;
  }
  const level = LEVELS[currentLevelIndex];
  renderStatusStrip(deriveStatusChips(state, level, { mode, ownSlot: online.slot }));
}

/** GD-02②③：被困 / 获救的每帧轮询上升沿（纯客户端派生，不改判定）。 */
function processTrapped(state) {
  const level = LEVELS[currentLevelIndex];
  if (!state || !level) return;
  const trapped = deriveTrapped(state, level);
  const rescued = deriveRescued(state, level, hudPrev.trapped, trapped);
  const ownIdx = mode === 'online' ? (online.slot === 'water' ? 1 : 0) : -1;
  for (let i = 0; i < 2; i++) {
    const who = i === 0 ? '火男孩' : '冰女孩';
    if (trapped[i] && !hudPrev.trapped[i]) {
      if (mode === 'online') {
        showToast(i === ownIdx ? '你被困在水底 —— 让同伴重新踩住机关' : `${who}被困在水底 —— 去重新踩住机关`, 'warn', 3200);
      } else {
        showToast(`${who}被困在水底 —— 让同伴重新踩住机关`, 'warn', 3200);
      }
    }
    if (rescued[i]) {
      if (mode === 'online' && i !== ownIdx) showToast('队友获救！', 'good', 1600);
      else showToast('获救！', 'good', 1600);
      audio.play('respawn', { slot: i === 0 ? 'fire' : 'water' });
    }
  }
  hudPrev.trapped = trapped;
}

function updatePing(rtt) {
  if (mode !== 'online') return;
  const chip = $('hud-ping');
  if (!chip) return;
  $('hud-ping-text').textContent = `${Math.round(rtt)} ms`;
  chip.classList.toggle('is-bad', rtt > 160);
}

// ---------------------------------------------------------------------------
// 首次引导：入场字卡（左上 1.5s）+ 0.3s 后"现在做"动作条（6s 后交叉淡回静态 hint）
// ---------------------------------------------------------------------------
function setActionBar(text) {
  const el = $('level-hint');
  if (!el) return;
  if (text) {
    $('level-hint-short').textContent = text;
    $('level-hint-text').textContent = '';
    el.classList.add('is-action');
  } else {
    el.classList.remove('is-action');
    const level = LEVELS[currentLevelIndex];
    if (level) {
      $('level-hint-short').textContent = level.shortHint || '';
      $('level-hint-text').textContent = level.hint;
    }
  }
}

function playIntro(level) {
  $('intro-chapter').textContent = level.chapter;
  $('intro-name').textContent = level.name;
  const el = $('level-intro');
  el.classList.remove('is-showing');
  window.clearTimeout(introTimer);
  void el.offsetWidth;
  el.classList.add('is-showing');
  introTimer = window.setTimeout(() => el.classList.remove('is-showing'), 1500);
}

/** 进入关卡时调用：首次进入才播 intro + 动作条；重开/回访不重播。 */
function onLevelEntered(levelIndex) {
  const level = LEVELS[levelIndex];
  window.clearTimeout(introTimer);
  window.clearTimeout(actionTimer);
  guideActive = false;
  const el = $('level-intro');
  el.classList.remove('is-showing');
  setActionBar(null);
  if (renderer) renderer.setFocusPad(null, 0);
  if (!level || hasSeenIntro(level.id)) return;
  markIntroSeen(level.id);
  playIntro(level);
  const act = firstAction(levelIndex);
  actionTimer = window.setTimeout(() => {
    if (screen !== 'playing') return;
    setActionBar(act.text);
    guideActive = true;
    if (renderer) renderer.setFocusPad(act.padId, 6);
    actionTimer = window.setTimeout(() => {
      if (!guideActive) return;
      guideActive = false;
      setActionBar(null);
    }, 6000);
  }, 300);
}

function currentState() {
  if (mode === 'online') return onlineSession?.latest || null;
  return localSession?.state || null;
}

// ---------------------------------------------------------------------------
// 本地游戏流程
// ---------------------------------------------------------------------------
function startLocal(levelIndex) {
  look.enable(false);
  look.setModal(false);
  const n = LEVELS.length;
  const idx = ((Math.trunc(levelIndex) % n) + n) % n;
  const level = LEVELS[idx];
  mode = 'local';
  currentLevelIndex = idx;
  localSession = new LocalSession(idx);
  winNotified = false;
  winNextBusy = false;
  pendingWin = null;
  lastPeerState = null;
  audio.stopHums();
  audio.setScene('play');
  audio.setPaused(false);
  activeDialog = null;
  modalReturnFocus = null;
  hide($('menu'));
  hide($('lobby-overlay'));
  hide($('pause-modal'));
  hide($('win-modal'));
  hide($('peer-modal'));
  show($('hud'));
  setHudStatic(level, '本地双人', null);
  renderer.loadLevel(idx, localSession.state, 'play');
  clearToasts();
  onLevelEntered(idx);
  input.clear();
  input.setActive(true);
  screen = 'playing';
  audio.unlock();
  audio.play('levelStart');
}

function restartLocalLevel() {
  if (!localSession) return;
  look.enable(false);
  look.setModal(false);
  const level = LEVELS[currentLevelIndex];
  hide($('pause-modal'));
  hide($('win-modal'));
  hide($('peer-modal'));
  pendingWin = null;
  winNotified = false;
  audio.stopHums();
  audio.setScene('play');
  audio.setPaused(false);
  localSession.restart(currentLevelIndex);
  renderer.loadLevel(currentLevelIndex, localSession.state, 'play');
  setHudStatic(level, '本地双人', null);
  clearToasts();
  onLevelEntered(currentLevelIndex);
  input.clear();
  input.setActive(true);
  screen = 'playing';
  audio.play('levelStart');
}

function togglePause(silent = false) {
  if (mode !== 'local' || !localSession) return;
  if (screen === 'playing') {
    if (localSession.state.status !== 'playing') return;
    screen = 'paused';
    localSession.setInputs([blankInput(), blankInput()]);
    input.setActive(false);
    input.clear();
    show($('pause-modal'));
    audio.setPaused(true);
    if (!silent) audio.play('ui');
    openDialog($('pause-modal'), $('btn-resume'));
  } else if (screen === 'paused') {
    screen = 'playing';
    hide($('pause-modal'));
    closeDialog($('pause-modal'));
    input.setActive(true);
    input.clear();
    audio.setPaused(false);
    if (!silent) audio.play('ui');
  }
}

function goMenu() {
  look.setModal(false);
  look.enable(false);
  if (renderer) renderer.setFirstPerson(false);
  screen = 'menu';
  mode = 'local';
  localSession = null;
  winNotified = false;
  winNextBusy = false;
  pendingWin = null;
  lastPeerState = null;
  window.clearTimeout(introTimer);
  window.clearTimeout(actionTimer);
  guideActive = false;
  activeDialog = null;
  modalReturnFocus = null;
  audio.stopHums();
  audio.setScene('menu');
  audio.setPaused(false);
  input.setActive(false);
  input.clear();
  hide($('hud'));
  hide($('pause-modal'));
  hide($('win-modal'));
  hide($('peer-modal'));
  hide($('lobby-overlay'));
  $('level-intro').classList.remove('is-showing');
  show($('menu'));
  previewState = makePreviewState(menuLevel);
  renderer.loadLevel(menuLevel, previewState, 'attract');
  syncMenuUI();
}

// ---------------------------------------------------------------------------
// 模拟事件 → 特效 / 音效 / 提示（R12：特效只在 renderer.handleEvent，音频只在本 switch）
// ---------------------------------------------------------------------------
const P0_EVENTS = new Set(['death', 'respawn', 'unlock', 'win', 'platformEnd', 'padOn', 'gem']);

function processEvents(events) {
  if (!events || !events.length) return;
  // VFX-10：同帧积压 > 12 条时只保留 P0 事件
  const list = events.length > 12 ? events.filter((ev) => ev && P0_EVENTS.has(ev.type)) : events;
  for (const ev of list) {
    if (!ev || !ev.type) continue;
    renderer.handleEvent(ev);
    switch (ev.type) {
      case 'jump':
        audio.play('jump', { slot: ev.slot, player: ev.player });
        break;
      case 'land':
        audio.play('land', { hard: ev.hard, slot: ev.slot, player: ev.player });
        break;
      case 'gem':
        audio.play('gem', { slot: ev.slot, player: ev.player });
        break;
      case 'death': {
        audio.play('death', { cause: ev.cause, slot: ev.slot });
        // R18：第一人称下队友死亡不闪自己的 #damage-flash（本地同屏 !fp.active 仍全员闪）
        if (!renderer.fp.active || ev.player === renderer.fp.index) flashDamage(ev.cause);
        const who = ev.slot === 'fire' ? '火男孩' : '冰女孩';
        const msg =
          ev.cause === 'void'
            ? `${who}坠入了深渊！`
            : `${who}碰到了${HAZARD_LABEL[ev.cause] || '危险液体'}！`;
        showToast(msg, ev.slot === 'fire' ? 'fire' : 'water', 1900);
        break;
      }
      case 'respawn':
        audio.play('respawn', { slot: ev.slot });
        break;
      case 'padOn':
        audio.play('padOn', { latch: ev.latch });
        if (ev.latch) showToast('符文开关已激活，闸门正在开启', 'good', 2100);
        break;
      case 'padOff': {
        audio.play('padOff');
        // GD-02①：hold 板松开且它驱动的平台上有人 → 松手预警 toast（与 VFX-04 同一布尔、同帧）
        const st = currentState();
        const level = LEVELS[currentLevelIndex];
        if (st && level && isHoldPadThreat(st, level, ev.pad)) {
          const info = padInfo(level, ev.pad);
          showToast(`机关松开 —— ${info.target || '桥'}正在收回！`, 'warn', 1400);
        }
        break;
      }
      case 'platformEnd':
        audio.play('platformStop', { t: ev.t, platform: ev.platform });
        break;
      case 'unlock':
        audio.play('unlock', { slot: ev.slot });
        showToast(
          ev.slot === 'fire' ? '火男孩的红宝石已集齐，传送门开启！' : '冰女孩的蓝宝石已集齐，传送门开启！',
          ev.slot === 'fire' ? 'fire' : 'water',
          2600
        );
        break;
      case 'win':
        audio.play('win', { final: currentLevelIndex === LEVELS.length - 1 });
        break;
      default:
        break;
    }
  }
}

// ---------------------------------------------------------------------------
// 过关界面（GD-05）
// ---------------------------------------------------------------------------
function showWinModal() {
  pendingWin = null;
  look.setModal(true);
  const state = currentState();
  if (!state || state.status !== 'won' || !state.finish) return;
  const level = LEVELS[currentLevelIndex];
  const last = currentLevelIndex === LEVELS.length - 1;
  const finish = state.finish;
  const { isNewTimeBest, isNewDeathsBest, best } = recordResult(level.id, finish);
  const stars = starsForDeaths(finish.deaths);

  $('win-eyebrow').textContent = last ? 'TEMPLE CONQUERED' : 'CHAPTER CLEAR';
  $('win-title').textContent = last ? '全部通关' : '关卡完成';
  $('win-sub').textContent = `${level.name} · ${last ? '你们把彼此送到了神庙尽头' : '你们把彼此送到了出口'}`;

  const starEls = Array.from($('win-stars').children);
  starEls.forEach((s) => s.classList.remove('is-on'));
  void $('win-stars').offsetWidth;
  starEls.forEach((s, i) => {
    if (i < stars) s.classList.add('is-on');
  });
  $('win-stars').setAttribute('aria-label', `关卡评价：${stars} 星（共 3 星）`);

  $('win-time').textContent = formatTime(finish.time);
  const fd = finish.fireDeaths ?? 0;
  const wd = finish.waterDeaths ?? 0;
  $('win-deaths-split').textContent = `火 ${fd} · 冰 ${wd}`;
  $('win-badge-time').classList.toggle('is-hidden', !isNewTimeBest);
  $('win-badge-deaths').classList.toggle('is-hidden', !isNewDeathsBest);
  $('win-zero').classList.toggle('is-hidden', finish.deaths !== 0);
  $('win-best').textContent = `本机最佳用时 ${formatTime(best.bestTime)} · 最少失误 ${best.bestDeaths}`;

  const nextIdx = (currentLevelIndex + 1) % LEVELS.length;
  const nextLevel = LEVELS[nextIdx];
  const btnNext = $('btn-next');
  winNextBusy = false;
  btnNext.disabled = false;
  btnNext.querySelector('b').textContent = last ? '从头再战' : '下一章';
  btnNext.querySelector('small').textContent = `${nextLevel.chapter} · ${nextLevel.name}`;
  const wait = $('win-wait');
  if (mode === 'online' && !online.isHost) {
    hide(btnNext);
    show(wait);
    wait.textContent = '等待房主选择下一章…';
  } else {
    show(btnNext);
    hide(wait);
  }
  show($('btn-win-menu'));
  $('btn-win-menu').innerHTML =
    mode === 'online'
      ? '<span class="btn-text"><b>离开房间</b><small>返回主菜单</small></span>'
      : '<span class="btn-text"><b>返回主菜单</b><small>换个章节或邀请朋友</small></span>';

  audio.stopHums(0.6);
  if (renderer && renderer.onWinModalShown) renderer.onWinModalShown();
  syncMenuUI();
  clearToasts();
  show($('win-modal'));
  screen = 'won';
  input.setActive(false);
  input.clear();
  openDialog($('win-modal'), btnNext.classList.contains('is-hidden') ? $('btn-win-menu') : btnNext);
}

function onNextClick() {
  if (winNextBusy) return;
  if (mode === 'online') audio.play('ui');
  if (mode === 'local') {
    startLocal((currentLevelIndex + 1) % LEVELS.length);
    return;
  }
  if (!online.isHost || !online.roomId) return;
  winNextBusy = true;
  const btn = $('btn-next');
  btn.disabled = true;
  btn.querySelector('b').textContent = '正在载入下一章…';
  btn.querySelector('small').textContent = '请稍候';
  net.send({ type: 'next' });
}

function resetNextButton() {
  winNextBusy = false;
  const btn = $('btn-next');
  if (!btn) return;
  const last = currentLevelIndex === LEVELS.length - 1;
  const nextLevel = LEVELS[(currentLevelIndex + 1) % LEVELS.length];
  btn.disabled = false;
  btn.querySelector('b').textContent = last ? '从头再战' : '下一章';
  btn.querySelector('small').textContent = `${nextLevel.chapter} · ${nextLevel.name}`;
}

// ---------------------------------------------------------------------------
// 联机大厅 UI
// ---------------------------------------------------------------------------
function updateLobbyConn(state) {
  const wrap = $('lobby-conn-status');
  const txt = $('lobby-conn-text');
  if (!wrap || !txt) return;
  wrap.classList.remove('is-ok', 'is-error');
  if (state === 'open') {
    wrap.classList.add('is-ok');
    txt.textContent = '联机服务已连接';
  } else if (state === 'connecting') {
    txt.textContent = '正在连接联机服务…';
  } else {
    wrap.classList.add('is-error');
    txt.textContent = '联机服务未连接 · 请用 npm run dev:online 或 npm start 启动';
  }
}

function setTabsLocked(locked) {
  document.querySelectorAll('.lobby-tab').forEach((tab) => {
    tab.disabled = locked;
  });
  const bar = document.querySelector('.lobby-tabs');
  if (bar) bar.classList.toggle('is-locked', locked);
}

function setLobbyTab(tab) {
  if (online.roomId) return;
  lobbyTab = tab === 'join' ? 'join' : 'create';
  const isCreate = lobbyTab === 'create';
  $('tab-create').classList.toggle('is-active', isCreate);
  $('tab-join').classList.toggle('is-active', !isCreate);
  $('tab-create').setAttribute('aria-selected', String(isCreate));
  $('tab-join').setAttribute('aria-selected', String(!isCreate));
  $('panel-create').classList.toggle('is-hidden', !isCreate);
  $('panel-join').classList.toggle('is-hidden', isCreate);
  $('join-error').textContent = '';
  $('create-error').textContent = '';
}

function refreshStartButton() {
  const startB = $('btn-start-online');
  if (!startB) return;
  if (!online.roomId || !online.isHost) return;
  const ready = online.peerReady;
  startB.disabled = !ready;
  if (ready) {
    const lv = LEVELS[online.lobbyLevel] || LEVELS[0];
    startB.querySelector('b').textContent = '开始试炼';
    $('start-online-sub').textContent = `队友已就位 · 从「${lv.chapter} · ${lv.name}」开始`;
  } else {
    startB.querySelector('b').textContent = '等待队友加入…';
    $('start-online-sub').textContent = '2 人齐后即可开始试炼';
  }
}

function resetSeatToWaiting() {
  $('seat-water').classList.remove('is-ready');
  $('seat-water').classList.add('is-waiting');
  $('seat-water-status').textContent = '等待队友输入房间码…';
  $('seat-water-tag').textContent = 'WAITING';
}

function resetLobbyRoomState() {
  online.roomId = null;
  online.slot = null;
  online.isHost = false;
  online.peerReady = false;
  online.inGame = false;
  createPending = false;
  joinPending = false;
  if (joinPendingTimer) {
    window.clearTimeout(joinPendingTimer);
    joinPendingTimer = 0;
  }
  if (createPendingTimer) {
    window.clearTimeout(createPendingTimer);
    createPendingTimer = 0;
  }
  hide($('create-room-view'));
  show($('create-start'));
  hide($('join-room-view'));
  show($('join-form'));
  $('room-code').textContent = '----';
  $('join-room-code').textContent = '----';
  $('join-code').value = '';
  $('join-error').textContent = '';
  $('create-error').textContent = '';
  const createB = $('btn-create-room');
  if (createB) {
    createB.disabled = false;
    createB.querySelector('b').textContent = '生成房间码';
  }
  const joinB = $('btn-join-room');
  if (joinB) {
    joinB.disabled = false;
    joinB.textContent = '加入房间';
  }
  const startB = $('btn-start-online');
  if (startB) {
    startB.disabled = true;
    startB.querySelector('b').textContent = '等待队友加入…';
    $('start-online-sub').textContent = '2 人齐后即可开始试炼';
  }
  resetSeatToWaiting();
  setTabsLocked(false);
  setLobbyTab(lobbyTab);
}

function showCreateRoomView(msg) {
  online.roomId = msg.roomId;
  online.slot = 'fire';
  online.isHost = true;
  online.peerReady = false;
  online.lobbyLevel = Number.isFinite(msg.levelIndex) ? msg.levelIndex : menuLevel;
  createPending = false;
  if (createPendingTimer) {
    window.clearTimeout(createPendingTimer);
    createPendingTimer = 0;
  }
  const createB = $('btn-create-room');
  createB.disabled = false;
  createB.querySelector('b').textContent = '生成房间码';
  hide($('create-start'));
  show($('create-room-view'));
  $('room-code').textContent = msg.roomId;
  $('create-error').textContent = '';
  resetSeatToWaiting();
  refreshStartButton();
  setTabsLocked(true);
}

function showJoinRoomView(msg) {
  online.roomId = msg.roomId;
  online.slot = 'water';
  online.isHost = false;
  online.peerReady = false;
  online.lobbyLevel = Number.isFinite(msg.levelIndex) ? msg.levelIndex : 0;
  joinPending = false;
  if (joinPendingTimer) {
    window.clearTimeout(joinPendingTimer);
    joinPendingTimer = 0;
  }
  const joinB = $('btn-join-room');
  joinB.disabled = false;
  joinB.textContent = '加入房间';
  hide($('join-form'));
  show($('join-room-view'));
  $('join-room-code').textContent = msg.roomId;
  $('join-error').textContent = '';
  setTabsLocked(true);
}

async function openLobby() {
  audio.unlock();
  audio.play('uiOpen');
  audio.setScene('lobby');
  resetLobbyRoomState();
  syncMenuUI();
  setLobbyTab('create');
  updateLobbyConn(net.state === 'open' ? 'open' : 'connecting');
  show($('lobby-overlay'));
  openDialog($('lobby-overlay'), $('btn-create-room'));
  try {
    await net.connect();
  } catch {
    // 状态监听器会更新连接提示
  }
}

function closeLobby() {
  if (online.roomId && !online.inGame) {
    net.send({ type: 'leave' });
  }
  if (!online.inGame) resetLobbyRoomState();
  hide($('lobby-overlay'));
  closeDialog($('lobby-overlay'));
  audio.setScene('menu');
  audio.play('ui');
}

async function handleCreateRoom() {
  if (createPending || online.roomId) return;
  createPending = true;
  $('create-error').textContent = '';
  const b = $('btn-create-room');
  b.disabled = true;
  b.querySelector('b').textContent = '正在生成房间码…';
  try {
    await net.connect();
  } catch {
    createPending = false;
    b.disabled = false;
    b.querySelector('b').textContent = '生成房间码';
    $('create-error').textContent = '无法连接联机服务。请确认已启动服务器（npm run dev:online 或 npm start）。';
    return;
  }
  if (!createPending || online.roomId) return;
  b.querySelector('b').textContent = '正在创建房间…';
  net.send({ type: 'create', levelIndex: menuLevel });
  if (createPendingTimer) window.clearTimeout(createPendingTimer);
  createPendingTimer = window.setTimeout(() => {
    if (createPending && !online.roomId) {
      createPending = false;
      const btn = $('btn-create-room');
      btn.disabled = false;
      btn.querySelector('b').textContent = '生成房间码';
      $('create-error').textContent = '服务器没有响应，请稍后重试。';
    }
  }, 6000);
}

async function handleJoinSubmit(e) {
  if (e) e.preventDefault();
  if (joinPending || online.roomId) return;
  const raw = $('join-code').value || '';
  const code = raw.trim().toUpperCase();
  $('join-error').textContent = '';
  if (!/^[A-Z0-9]{4}$/.test(code)) {
    $('join-error').textContent = '请输入 4 位房间码（字母和数字）。';
    audio.play('uiDeny');
    return;
  }
  joinPending = true;
  const b = $('btn-join-room');
  b.disabled = true;
  b.textContent = '正在连接…';
  try {
    await net.connect();
  } catch {
    joinPending = false;
    b.disabled = false;
    b.textContent = '加入房间';
    $('join-error').textContent = '无法连接联机服务。请确认已启动服务器（npm run dev:online 或 npm start）。';
    return;
  }
  if (!joinPending || online.roomId) return;
  b.textContent = '正在加入…';
  net.send({ type: 'join', roomId: code });
  if (joinPendingTimer) window.clearTimeout(joinPendingTimer);
  joinPendingTimer = window.setTimeout(() => {
    if (joinPending && !online.roomId) {
      joinPending = false;
      const btn = $('btn-join-room');
      btn.disabled = false;
      btn.textContent = '加入房间';
      $('join-error').textContent = '服务器没有响应，请稍后重试。';
    }
  }, 6000);
}

function copyRoomCode() {
  const code = online.roomId || '';
  if (!code) return;
  const done = () => {
    audio.play('ui');
    showToast(`房间码 ${code} 已复制，发给队友吧`, 'good', 2000);
  };
  const fallback = () => {
    try {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      if (ok) {
        done();
        return;
      }
    } catch {
      /* ignore */
    }
    showToast(`请手动复制房间码：${code}`, 'warn', 3200);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).then(done).catch(fallback);
  } else {
    fallback();
  }
}

function onStartOnlineClick() {
  if (!online.isHost || !online.peerReady || !online.roomId) return;
  const b = $('btn-start-online');
  b.disabled = true;
  b.querySelector('b').textContent = '正在进入神庙…';
  $('start-online-sub').textContent = '正在同步关卡数据';
  audio.play('ui');
  net.send({ type: 'start', levelIndex: online.lobbyLevel });
}

// ---------------------------------------------------------------------------
// 联机对局流程
// ---------------------------------------------------------------------------
function handleStartedOnline(msg) {
  if (!online.roomId) return;
  const level = LEVELS[msg.levelIndex];
  if (!level) return;
  online.inGame = true;
  if (!onlineSession) {
    onlineSession = new OnlineSession(net, msg, { onPing: updatePing });
  } else {
    onlineSession.resetLevel(msg);
  }
  currentLevelIndex = msg.levelIndex;
  mode = 'online';
  winNotified = false;
  winNextBusy = false;
  pendingWin = null;
  lastPeerState = null;
  createPending = false;
  joinPending = false;
  audio.stopHums();
  audio.setScene('play');
  audio.setPaused(false);
  activeDialog = null;
  modalReturnFocus = null;
  input.clear();
  input.setActive(true);
  hide($('lobby-overlay'));
  hide($('win-modal'));
  hide($('pause-modal'));
  hide($('peer-modal'));
  hide($('menu'));
  show($('hud'));
  setHudStatic(level, `联机 ${online.roomId} · 你是${online.slot === 'fire' ? '火男孩' : '冰女孩'}`, online.slot);
  renderer.loadLevel(msg.levelIndex, msg.state, 'play');
  // 第一人称：仅服务器声明 caps.vec 才启用（旧服务器回退第三人称 + 提示，docs §8 R5）
  const capsOk = !!(msg.caps && msg.caps.vec === 1);
  const idx = SLOT_INDEX[online.slot] ?? 0;
  const yaw0 = spawnYaw(level, online.slot);
  if (capsOk) {
    renderer.setFirstPerson(true, idx, yaw0);
    look.attach($('canvas-host'));
    look.enable(true);
    look.setModal(false);
    look.yaw0 = yaw0;
    look.resetLook(yaw0, FP.PITCH0);
    look.lastError = '';
    look.lastErrorAt = -1e9;
  } else {
    renderer.setFirstPerson(false);
    look.enable(false);
    look.setModal(false);
  }
  fpAlivePrev = true;
  fpFadeLast = -1;
  clearToasts();
  if (!capsOk) showToast('服务器版本过旧，请重启 npm start（已回退第三人称）', 'warn', 3600);
  onLevelEntered(msg.levelIndex);
  screen = 'playing';
  audio.unlock();
  audio.play('levelStart');
}

function requireOnlineLeave(title, text, sendLeaveNow = false) {
  look.setModal(true);
  if (sendLeaveNow && online.roomId && net.state === 'open') {
    net.send({ type: 'leave' });
  }
  lastPeerState = onlineSession
    ? onlineSession.getRenderState(performance.now() / 1000) || onlineSession.latest
    : previewState;
  resetLobbyRoomState();
  pendingWin = null;
  peerModalMode = 'notify';
  winNextBusy = false;
  input.setActive(false);
  input.clear();
  $('peer-eyebrow').textContent = 'TEAMMATE LEFT';
  $('peer-title').textContent = title;
  $('peer-text').textContent = text;
  $('peer-ok-title').textContent = '返回主菜单';
  $('peer-ok-sub').textContent = '重新创建或加入房间';
  hide($('btn-peer-cancel'));
  hide($('win-modal'));
  hide($('pause-modal'));
  show($('peer-modal'));
  screen = 'peer-left';
  mode = 'online';
  audio.stopHums();
  audio.play('peerGone');
  openDialog($('peer-modal'), $('btn-peer-ok'));
}

function openLeaveConfirm() {
  if (screen !== 'playing' || mode !== 'online') return;
  look.setModal(true);
  peerModalMode = 'confirm';
  input.setActive(false);
  input.clear();
  if (onlineSession) onlineSession.sendInput(blankInput());
  $('peer-eyebrow').textContent = 'LEAVE ROOM';
  $('peer-title').textContent = '离开联机对局？';
  $('peer-text').textContent = '离开后房间会解散，队友将回到主菜单；当前关卡进度不会保留。';
  $('peer-ok-title').textContent = '离开房间';
  $('peer-ok-sub').textContent = '返回主菜单';
  show($('btn-peer-cancel'));
  show($('peer-modal'));
  screen = 'leave-confirm';
  audio.play('uiOpen');
  openDialog($('peer-modal'), $('btn-peer-ok'));
}

/** GD-08：联机房主重开本关（二次确认后发既有 restart 消息）。 */
function openRestartConfirm() {
  if (screen !== 'playing' || mode !== 'online' || !online.isHost || !online.roomId) return;
  look.setModal(true);
  peerModalMode = 'restart';
  input.setActive(false);
  input.clear();
  if (onlineSession) onlineSession.sendInput(blankInput());
  $('peer-eyebrow').textContent = 'RESTART LEVEL';
  $('peer-title').textContent = '重来本关？';
  $('peer-text').textContent = '本关进度与两人位置会清空，队友也会回到起点。';
  $('peer-ok-title').textContent = '重来本关';
  $('peer-ok-sub').textContent = '两人回到起点';
  show($('btn-peer-cancel'));
  show($('peer-modal'));
  screen = 'restart-confirm';
  audio.play('uiOpen');
  openDialog($('peer-modal'), $('btn-peer-ok'));
}

function confirmRestartOnline() {
  if (peerModalMode !== 'restart' || screen !== 'restart-confirm') return;
  hide($('peer-modal'));
  closeDialog($('peer-modal'));
  peerModalMode = 'notify';
  look.setModal(false);
  screen = 'playing';
  input.setActive(true);
  input.clear();
  audio.play('ui');
  net.send({ type: 'restart' });
}

function cancelLeaveConfirm() {
  if (peerModalMode !== 'confirm' && peerModalMode !== 'restart') return;
  if (screen !== 'leave-confirm' && screen !== 'restart-confirm') return;
  hide($('peer-modal'));
  closeDialog($('peer-modal'));
  peerModalMode = 'notify';
  look.setModal(false);
  screen = 'playing';
  input.setActive(true);
  input.clear();
  audio.play('ui');
}

function leaveOnlineToMenu() {
  look.setModal(false);
  look.enable(false);
  if (renderer) renderer.setFirstPerson(false);
  if (online.roomId && net.state === 'open') net.send({ type: 'leave' });
  if (onlineSession) {
    onlineSession.destroy();
    onlineSession = null;
  }
  resetLobbyRoomState();
  lastPeerState = null;
  pendingWin = null;
  winNextBusy = false;
  goMenu();
}

function setupNet() {
  net.on('status', (payload) => {
    const st = payload && payload.state;
    online.connected = st === 'open';
    updateLobbyConn(st);
  });

  net.on('room', (msg) => {
    if (msg.host) showCreateRoomView(msg);
    else showJoinRoomView(msg);
    audio.play('uiOpen');
  });

  net.on('peerJoined', () => {
    if (!online.roomId || !online.isHost) return;
    online.peerReady = true;
    $('seat-water').classList.remove('is-waiting');
    $('seat-water').classList.add('is-ready');
    $('seat-water-status').textContent = '已就位 · 等待房主开始';
    $('seat-water-tag').textContent = 'READY';
    refreshStartButton();
    audio.play('join');
  });

  net.on('peerLeft', (msg) => {
    if (!online.roomId || !online.isHost) return;
    if (msg.inGame) {
      requireOnlineLeave(
        '队友离开了房间',
        '队友已经离开，联机合作需要两个人。房间已解散，你可以回到大厅重新等待新的队友。',
        true
      );
      return;
    }
    online.peerReady = false;
    resetSeatToWaiting();
    refreshStartButton();
    showToast('队友离开了房间，等待新的队友加入…', 'warn', 2400);
    audio.play('leave');
  });

  net.on('roomClosed', () => {
    if (!online.roomId) return;
    if (online.inGame || screen === 'playing' || screen === 'won' || screen === 'leave-confirm' || screen === 'restart-confirm' || screen === 'peer-left') {
      if (screen !== 'peer-left') {
        requireOnlineLeave(
          '房主离开了房间',
          '房主已经解散了房间。你可以回到大厅，重新创建或加入一个房间。',
          false
        );
      }
      return;
    }
    resetLobbyRoomState();
    showToast('房间已关闭', 'warn', 2000);
  });

  net.on('started', (msg) => {
    handleStartedOnline(msg);
  });

  net.on('error', (msg) => {
    const code = msg.code || 'ERROR';
    const text = msg.message || '操作失败，请重试';
    if (online.roomId && online.inGame) {
      showToast(text, 'warn', 2400);
      if (winNextBusy) resetNextButton();
      return;
    }
    if (joinPending || ['ROOM_NOT_FOUND', 'ROOM_FULL', 'ROOM_CLOSED'].includes(code)) {
      joinPending = false;
      if (joinPendingTimer) {
        window.clearTimeout(joinPendingTimer);
        joinPendingTimer = 0;
      }
      const b = $('btn-join-room');
      b.disabled = false;
      b.textContent = '加入房间';
      $('join-error').textContent = text;
      audio.play('uiDeny');
      return;
    }
    if (createPending) {
      createPending = false;
      if (createPendingTimer) {
        window.clearTimeout(createPendingTimer);
        createPendingTimer = 0;
      }
      const btn = $('btn-create-room');
      btn.disabled = false;
      btn.querySelector('b').textContent = '生成房间码';
      $('create-error').textContent = text;
      return;
    }
    if (online.roomId && online.isHost) refreshStartButton();
    showToast(text, 'warn', 2400);
  });

  net.on('close', ({ intentional }) => {
    online.connected = false;
    if (intentional) return;
    if (online.inGame && onlineSession) {
      requireOnlineLeave(
        '与服务器的连接已断开',
        '联机需要保持网络连接。请返回主菜单后重新创建或加入房间。',
        false
      );
      return;
    }
    if (online.roomId) {
      resetLobbyRoomState();
      showToast('与服务器的连接已断开', 'warn', 2400);
    }
    updateLobbyConn('closed');
  });
}

// ---------------------------------------------------------------------------
// 全局键盘
// ---------------------------------------------------------------------------
function onGlobalKeyDown(e) {
  if (isTypingTarget(e.target)) {
    if (e.code === 'Escape') e.target.blur();
    return;
  }
  trapTab(e);
  if (e.repeat) return;
  const code = e.code;
  if (code === 'Escape') {
    if (screen === 'paused') {
      e.preventDefault();
      togglePause();
    } else if (screen === 'playing' && mode === 'local') {
      e.preventDefault();
      togglePause();
    } else if (screen === 'playing' && mode === 'online') {
      e.preventDefault();
      if (look.state === 'locked') {
        // 锁定中 Esc = 浏览器释放指针（不弹确认）；Firefox 会送 keydown
        if (typeof document.exitPointerLock === 'function') document.exitPointerLock();
        return;
      }
      // 同一次 Esc 的事件时序守卫（keydown 先到、pointerlockchange 后到）
      if (performance.now() - look.justUnlockedAt < FP.UNLOCK_GUARD_MS) return;
      openLeaveConfirm();
    } else if (screen === 'leave-confirm' || screen === 'restart-confirm') {
      e.preventDefault();
      cancelLeaveConfirm();
    } else if (screen === 'won') {
      // 过关界面 Esc 不误触（保持原行为）
    } else if (!$('lobby-overlay').classList.contains('is-hidden')) {
      e.preventDefault();
      closeLobby();
    }
    return;
  }
  if (code === 'KeyP') {
    if ((screen === 'playing' || screen === 'paused') && mode === 'local') {
      e.preventDefault();
      togglePause();
    }
    return;
  }
  if (code === 'KeyR') {
    if ((screen === 'playing' || screen === 'paused') && mode === 'local') {
      e.preventDefault();
      restartLocalLevel();
    }
    return;
  }
  if (code === 'KeyM') {
    e.preventDefault();
    toggleSound();
  }
  if (screen === 'menu' && $('lobby-overlay').classList.contains('is-hidden')) {
    const map = {
      Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5,
      Numpad1: 0, Numpad2: 1, Numpad3: 2, Numpad4: 3, Numpad5: 4, Numpad6: 5,
    };
    if (code in map) {
      e.preventDefault();
      audio.play('ui');
      selectMenuLevel(map[code]);
    }
  }
}

function bindUi() {
  window.addEventListener(
    'pointerdown',
    () => {
      audio.unlock();
    },
    { passive: true }
  );
  // 第一人称指针锁定：点画面（命中层 / 画布）→ requestPointerLock；未锁/非联机时 requestFpLock 直接返回
  look.attach($('canvas-host'));
  look.onLost = () => {
    input.clear();
    if (onlineSession) onlineSession.sendInput(blankInput());
  };
  $('fp-lock-layer').addEventListener('pointerdown', (e) => {
    e.preventDefault();
    requestFpLock();
  });
  $('canvas-host').addEventListener('pointerdown', () => {
    if (mode === 'online') requestFpLock();
  });
  window.addEventListener('keydown', () => audio.unlock(), { passive: true });

  document.querySelectorAll('.chapter-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      audio.unlock();
      audio.play('ui');
      selectMenuLevel(Number(pill.dataset.level));
    });
  });

  $('btn-local').addEventListener('click', () => {
    audio.unlock();
    startLocal(menuLevel);
  });
  $('btn-online').addEventListener('click', () => {
    openLobby();
  });

  $('btn-sound').addEventListener('click', toggleSound);
  $('btn-restart').addEventListener('click', () => {
    if (mode === 'local' && (screen === 'playing' || screen === 'paused')) {
      restartLocalLevel();
      return;
    }
    // GD-08：联机房主可重开本关（二次确认后发既有 restart 消息）
    if (mode === 'online' && online.isHost && screen === 'playing') openRestartConfirm();
  });
  $('btn-pause').addEventListener('click', () => {
    if (mode === 'local') togglePause();
  });
  $('btn-leave-room').addEventListener('click', openLeaveConfirm);

  $('btn-resume').addEventListener('click', () => togglePause());
  $('btn-pause-restart').addEventListener('click', () => {
    if (mode === 'local') restartLocalLevel();
  });
  $('btn-pause-menu').addEventListener('click', () => {
    audio.play('ui');
    goMenu();
  });

  $('btn-next').addEventListener('click', onNextClick);
  $('btn-win-menu').addEventListener('click', () => {
    audio.play('ui');
    if (mode === 'online') leaveOnlineToMenu();
    else goMenu();
  });

  $('btn-peer-ok').addEventListener('click', () => {
    if (peerModalMode === 'restart') {
      confirmRestartOnline();
      return;
    }
    audio.play('ui');
    leaveOnlineToMenu();
  });
  $('btn-peer-cancel').addEventListener('click', cancelLeaveConfirm);

  $('btn-lobby-close').addEventListener('click', closeLobby);
  $('tab-create').addEventListener('click', () => {
    audio.play('ui');
    setLobbyTab('create');
  });
  $('tab-join').addEventListener('click', () => {
    audio.play('ui');
    setLobbyTab('join');
  });
  $('btn-create-room').addEventListener('click', handleCreateRoom);
  $('btn-copy-code').addEventListener('click', copyRoomCode);
  $('btn-start-online').addEventListener('click', onStartOnlineClick);
  $('join-form').addEventListener('submit', handleJoinSubmit);
  $('join-code').addEventListener('input', (e) => {
    const v = String(e.target.value || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 4);
    if (e.target.value !== v) e.target.value = v;
  });
  $('btn-join-leave').addEventListener('click', () => {
    if (online.roomId) net.send({ type: 'leave' });
    audio.play('ui');
    resetLobbyRoomState();
    showToast('已离开房间', 'info', 1800);
  });

  window.addEventListener('keydown', onGlobalKeyDown);
  const releaseOnlineInput = () => {
    // 失焦/切到后台时，浏览器会暂停 requestAnimationFrame；主动告诉服务器“松开所有键”，避免角色继续冲进液体。
    if (mode === 'online' && onlineSession) onlineSession.sendInput(blankInput());
  };
  window.addEventListener('blur', () => {
    if (screen === 'playing' && mode === 'local') togglePause(true);
    audio.setFocus(false);
    if (look.state === 'locked' && document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch {
        /* ignore */
      }
    }
    releaseOnlineInput();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (screen === 'playing' && mode === 'local') togglePause(true);
      audio.setFocus(false);
      releaseOnlineInput();
    } else {
      audio.setFocus(true);
    }
  });
  window.addEventListener('focus', () => {
    audio.setFocus(true);
  });
  window.addEventListener('pagehide', () => {
    if (online.roomId) net.send({ type: 'leave' });
    audio.dispose();
  });
}

// ---------------------------------------------------------------------------
// 主循环
// ---------------------------------------------------------------------------
function silenceMotion() {
  if (lastMotionScreen === 'playing') {
    audio.updateMotion(null, 0);
    lastMotionScreen = 'idle';
  }
}

// ---------------------------------------------------------------------------
// 第一人称：指针锁定请求 / HUD 联动 / 队友指示器（只读 state，不写回模拟）
// ---------------------------------------------------------------------------
function requestFpLock() {
  if (screen !== 'playing' || mode !== 'online' || !onlineSession || !renderer) return;
  if (!renderer.fp.active || look.state !== 'unlocked' || look.modal) return;
  const latest = onlineSession.latest;
  const idx = renderer.fp.index;
  const me = latest && latest.players ? latest.players[idx] : null;
  // 黑场 / 自己死亡期间不发起锁定请求（视觉规格 §3.7 联动门控）
  if (renderer.fp.fade >= 0.5 || (me && !me.alive)) return;
  look.requestLock();
}

function syncFpChrome(state) {
  if (!renderer) return;
  const fp = renderer.fp;
  const active = !!fp.active;
  const onlineOn = mode === 'online' && !!onlineSession;
  const playing = screen === 'playing';
  const me = state && state.players ? state.players[fp.index] : null;
  const alive = me ? !!me.alive : true;
  // #fp-fade：仅当与上次写入差 > 0.004 才写 opacity
  const fade = fp.fade;
  const fadeEl = $('fp-fade');
  if (fadeEl && Math.abs(fade - fpFadeLast) > 0.004) {
    fpFadeLast = fade;
    fadeEl.style.opacity = fade.toFixed(3);
  }
  const hud = $('hud');
  if (hud) {
    hud.classList.toggle('is-fade', !alive || fade >= 0.5);
    hud.classList.toggle('fp', active);
    hud.classList.toggle('lock-on', active && look.state === 'locked');
    hud.classList.toggle('paused', screen !== 'playing' && screen !== 'menu');
  }
  const locked = look.state === 'locked';
  const crossEl = $('fp-crosshair');
  if (crossEl) crossEl.classList.toggle('is-on', active && onlineOn && playing && locked);
  const hintOn = active && onlineOn && playing && look.state === 'unlocked';
  const hintEl = $('fp-lock-hint');
  if (hintEl) {
    hintEl.classList.toggle('is-on', hintOn);
    const cool = performance.now() - look.lastErrorAt < 3000;
    const hMode = cool ? 'B' : 'A';
    if (fpHintMode !== hMode) {
      fpHintMode = hMode;
      $('fp-lock-hint-main').textContent = cool ? '再点一次画面即可锁定' : '点击画面锁定鼠标';
      $('fp-lock-hint-sub').textContent = cool ? '松开 Esc 后需稍等片刻' : 'Esc 释放鼠标';
    }
  }
  const armed = active && onlineOn && playing && look.state === 'unlocked';
  const layer = $('fp-lock-layer');
  if (layer) {
    const d = armed ? 'block' : 'none';
    if (layer.style.display !== d) layer.style.display = d;
  }
}

function updateAllyIndicators(state) {
  if (!renderer) return;
  const t0 = performance.now();
  const tag = fpCursor.tag || (fpCursor.tag = $('fp-ally-tag'));
  const arrow = fpCursor.arrow || (fpCursor.arrow = $('fp-ally-arrow'));
  let showTag = false;
  let showArrow = false;
  const fp = renderer.fp;
  const idx = fp.index;
  if (mode === 'online' && fp.active && screen === 'playing' && state && state.players && tag && arrow) {
    const mate = state.players[1 - idx];
    const me = state.players[idx];
    if (me && mate && mate.alive) {
      const cam = renderer.camera;
      const ax0 = mate.x;
      const ay0 = mate.y + 1.62;
      const az0 = mate.z;
      const dx = ax0 - cam.position.x;
      const dy = ay0 - cam.position.y;
      const dz = az0 - cam.position.z;
      const d = Math.hypot(dx, dy, dz);
      if (d >= 2.0) {
        const e = cam.matrixWorld.elements;
        const fwd = -(dx * e[8] + dy * e[9] + dz * e[10]);
        const right = dx * e[0] + dy * e[1] + dz * e[2];
        const up = dx * e[4] + dy * e[5] + dz * e[6];
        renderer.projectPoint(ax0, ay0, az0, allyProj);
        const W = window.innerWidth;
        const H = window.innerHeight;
        const px = allyProj.x;
        const py = allyProj.y;
        const inside = fwd > 0.2 && !allyProj.behind && px >= 8 && px <= W - 8 && py >= 8 && py <= H - 8;
        if (inside) {
          showTag = true;
          const nm = mate.slot === 'water' ? '冰女孩' : '火男孩';
          if (fpAlly.text !== nm) {
            fpAlly.text = nm;
            const b = tag.querySelector('b');
            if (b) b.textContent = nm;
          }
          const distInt = d > 9 ? Math.round(d) : -1;
          if (fpAlly.dist !== distInt) {
            fpAlly.dist = distInt;
            const ds = tag.querySelector('.ally-dist');
            if (ds) ds.textContent = distInt > 0 ? `${distInt}m` : '';
          }
          tag.classList.toggle('is-far', d > 14);
          if (Math.abs(px - fpAlly.x) > 0.5 || Math.abs(py - fpAlly.y) > 0.5) {
            fpAlly.x = px;
            fpAlly.y = py;
            tag.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, calc(-100% - 6px))`;
          }
        } else {
          showArrow = true;
          const inset = Math.min(48, Math.max(36, Math.min(W, H) * 0.06));
          let dirX = 0;
          let dirY = 1;
          let ax = W / 2;
          let ay = H - inset;
          if (fwd > 0.2) {
            dirX = right;
            dirY = -up;
            const len = Math.hypot(dirX, dirY) || 1;
            dirX /= len;
            dirY /= len;
            const hw = Math.max(1, W / 2 - inset);
            const hh = Math.max(1, H / 2 - inset);
            const tx = Math.abs(dirX) > 1e-4 ? hw / Math.abs(dirX) : 1e9;
            const ty = Math.abs(dirY) > 1e-4 ? hh / Math.abs(dirY) : 1e9;
            const t = Math.min(tx, ty);
            ax = W / 2 + dirX * t;
            ay = H / 2 + dirY * t;
          }
          const ang = Math.atan2(dirX, -dirY);
          if (Math.abs(ax - fpAlly.ax) > 0.5 || Math.abs(ay - fpAlly.ay) > 0.5 || Math.abs(ang - fpAlly.ang) > 0.02) {
            fpAlly.ax = ax;
            fpAlly.ay = ay;
            fpAlly.ang = ang;
            arrow.style.transform = `translate3d(${ax.toFixed(1)}px, ${ay.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${ang.toFixed(3)}rad)`;
          }
        }
      }
    }
  }
  if (tag) tag.classList.toggle('is-on', showTag);
  if (arrow) arrow.classList.toggle('is-on', showArrow);
  const t1 = performance.now();
  renderer._allyPerfBuf[renderer._allyPerfN % 240] = t1 - t0;
  renderer._allyPerfN++;
}

function frame(now) {
  window.requestAnimationFrame(frame);
  if (!renderer) return;
  let dt = (now - lastFrame) / 1000;
  lastFrame = now;
  if (!Number.isFinite(dt) || dt < 0) dt = 0;
  if (dt > 0.05) dt = 0.05;
  look.tick();

  if (pendingWin && screen === 'playing') {
    pendingWin.delay -= dt;
    if (pendingWin.delay <= 0) {
      showWinModal();
    }
  }

  if (screen === 'menu') {
    if (previewState) renderer.draw(dt, previewState, 'attract');
    syncFpChrome(null);
    updateAllyIndicators(null);
    silenceMotion();
    if (!bootHidden) {
      bootHidden = true;
      const boot = $('boot');
      if (boot) boot.classList.add('is-done');
    }
    return;
  }

  if (screen === 'playing') {
    if (mode === 'local' && localSession) {
      localSession.setInputs(input.getLocalInputs());
      const events = localSession.update(dt);
      if (events.length) processEvents(events);
      const st = localSession.state;
      renderer.draw(dt, st, 'play');
      syncFpChrome(st);
      updateAllyIndicators(null);
      updateHud(st);
      processTrapped(st);
      audio.updateMotion(st, dt);
      lastMotionScreen = 'playing';
      if (st.status === 'won' && !winNotified) {
        winNotified = true;
        pendingWin = { delay: 0.95 };
      }
    } else if (mode === 'online' && onlineSession) {
      const inp = input.getSoloInput();
      // 路线 A：第一人称把布尔意图按当前视线换算成世界向量再上报（仅 fp.active 时写入 ax/az）
      if (renderer.fp.active) booleansToWorld(look.ang.yaw, inp, inp);
      onlineSession.sendInput(inp);
      const events = onlineSession.drainEvents();
      if (events.length) processEvents(events);
      const latest = onlineSession.latest;
      if (latest) {
        updateHud(latest);
        processTrapped(latest);
        const me = latest.players[renderer.fp.index];
        const alive = !!(me && me.alive);
        // 重生看门狗：alive false→true 跳变 → 视角复位到面向中心 + −10°
        if (alive && !fpAlivePrev) look.resetLook(look.yaw0, FP.PITCH0);
        fpAlivePrev = alive;
        if (latest.status === 'won' && !winNotified) {
          winNotified = true;
          pendingWin = { delay: 0.95 };
        }
      }
      look.wrapYaw();
      if (renderer.fp.active) renderer.setLook(look.ang.yaw, look.ang.pitch);
      const rs = onlineSession.getRenderState(performance.now() / 1000);
      if (rs) renderer.draw(dt, rs, 'play');
      syncFpChrome(rs || latest);
      updateAllyIndicators(rs || latest);
      audio.updateMotion(rs || latest, dt);
      lastMotionScreen = 'playing';
    }
    return;
  }

  if (screen === 'paused') {
    silenceMotion();
    syncFpChrome(localSession ? localSession.state : null);
    updateAllyIndicators(null);
    if (localSession) {
      renderer.draw(dt, localSession.state, 'paused');
      updateHud(localSession.state);
    }
    return;
  }

  if (screen === 'won') {
    silenceMotion();
    let st = null;
    if (mode === 'local' && localSession) st = localSession.state;
    else if (mode === 'online' && onlineSession) st = onlineSession.getRenderState(performance.now() / 1000);
    if (st) {
      renderer.draw(dt, st, 'won');
      updateHud(st);
    }
    syncFpChrome(st);
    updateAllyIndicators(null);
    return;
  }

  if (screen === 'leave-confirm' || screen === 'restart-confirm') {
    silenceMotion();
    if (onlineSession) {
      onlineSession.sendInput(blankInput());
      const ev = onlineSession.drainEvents();
      if (ev.length) processEvents(ev);
      const rs = onlineSession.getRenderState(performance.now() / 1000);
      if (rs) renderer.draw(dt, rs, 'paused');
      syncFpChrome(rs);
    } else {
      syncFpChrome(null);
    }
    updateAllyIndicators(null);
    return;
  }

  if (screen === 'peer-left') {
    silenceMotion();
    if (lastPeerState) renderer.draw(dt, lastPeerState, 'paused');
    else if (previewState) renderer.draw(dt, previewState, 'attract');
    syncFpChrome(lastPeerState);
    updateAllyIndicators(null);
  }
}

// ---------------------------------------------------------------------------
// 启动（QA-01：先让遮罩画出进度条与阶段文案，再分阶段异步初始化）
// ---------------------------------------------------------------------------
function setBootStage(text, pct) {
  const stage = $('boot-stage');
  const fill = $('boot-bar-fill');
  const bar = $('boot-bar');
  if (stage) stage.textContent = text;
  if (fill) fill.style.width = `${pct}%`;
  if (bar) bar.setAttribute('aria-valuenow', String(pct));
}

function nextPaint() {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => window.setTimeout(resolve, 0));
  });
}

async function boot() {
  setBootStage('正在点亮神庙…', 4);
  await nextPaint();
  setBootStage('载入引擎…', 14);
  await nextPaint();
  const host = $('canvas-host');
  try {
    renderer = new GameRenderer(host);
  } catch (err) {
    console.error('[init] WebGL renderer failed:', err);
    const bootEl = $('boot');
    if (bootEl) bootEl.classList.add('is-done');
    show($('fatal'));
    return;
  }
  setBootStage('搭建神庙…', 46);
  await nextPaint();
  previewState = makePreviewState(menuLevel);
  renderer.loadLevel(menuLevel, previewState, 'attract');
  setBootStage('点亮灯火…', 78);
  await nextPaint();
  // 在遮罩仍可见时先编译着色器并画出第一帧（进度条此时停在 78%，不出现"假就绪"）
  renderer.draw(0.016, previewState, 'attract');
  syncMenuUI();
  updateSoundButton();
  bindUi();
  setupNet();
  input.setActive(false);
  // 轻量调试句柄：方便自动化验收与后续接入联机大厅的 e2e 测试（不参与游戏逻辑）
  window.__emberfrost = {
    renderer,
    net,
    audio,
    input,
    getScreen: () => screen,
    getMode: () => mode,
    getOnline: () => ({ ...online, roomId: online.roomId }),
    getState: () => (mode === 'online' ? onlineSession?.latest : localSession?.state) || null,
    getHudDebug: () => ({ trapped: [...hudPrev.trapped], screen, guideActive }),
    getFp: () => {
      const r = renderer;
      const f = r.fp;
      return {
        // —— 动画规格 §7.2 定稿键 ——
        active: f.active,
        locked: look.state === 'locked',
        eyeHeight: FP.EYE,
        offsetY: f.offsetY,
        bobX: f.bobX,
        bobY: f.bobY,
        bobPhase: f.bobPhase,
        bobW: f.bobW,
        landS: f.landS,
        landDip: f.landDip,
        landT: f.landT,
        yaw: look.ang.yaw,
        pitch: look.ang.pitch,
        pitchLimitRad: FP.PITCH_LIMIT,
        sensMul: look.mul,
        sensRadPerPx: FP.SENS * look.mul,
        shakePitch: f.shakePitch,
        shakeYaw: f.shakeYaw,
        fade: f.fade,
        phase: f.phase,
        wonT: f.wonT,
        fov: r.camera.fov,
        roll: r.camera.rotation.z,
        // —— 技术方案 §6.1 追加（只读）——
        index: f.index,
        slot: f.index === 0 ? 'fire' : 'water',
        eyeY: f.lastEyeY,
        selfY: f.lastSelfY,
        pitchDeg: (look.ang.pitch * 180) / Math.PI,
        lockState: look.state,
        lockError: look.lastError,
        selfVisible: r.chars[f.index].root.visible,
        teammateVisible: r.chars[1 - f.index].root.visible,
        camera: [r.camera.position.x, r.camera.position.y, r.camera.position.z],
        screen,
        mode,
      };
    },
    getPerf: () => renderer.fpPerf(),
  };
  setBootStage('就绪', 100);
  await nextPaint();
  lastFrame = performance.now();
  window.requestAnimationFrame(frame);
  // 兜底：如果第一帧因特殊原因未触发，也确保启动遮罩不会卡住页面
  window.setTimeout(() => {
    if (!bootHidden) {
      bootHidden = true;
      const bootEl = $('boot');
      if (bootEl) bootEl.classList.add('is-done');
    }
  }, 2500);
}

boot();
