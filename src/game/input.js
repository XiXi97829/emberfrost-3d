// 键盘 + 手柄输入。输入只描述“意图”（左右上下跳），由模拟层统一解释，保证本地与联机行为一致。
import { blankInput } from './sim/constants.js';

const FIRE_KEYS = { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS', jump: 'Space' };
const WATER_KEYS = {
  left: 'ArrowLeft',
  right: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  jump: ['ShiftRight', 'Numpad0', 'NumpadEnter'],
};
const WATER_JUMP_CODES = ['ShiftRight', 'Numpad0', 'NumpadEnter'];

const PREVENT_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftRight',
  'Numpad0',
  'NumpadEnter',
]);

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export class InputManager {
  constructor() {
    this.keys = new Set();
    this.active = false;
    this.gamepadEnabled = true;
    this._onKeyDown = this._onKeyDown.bind(this);
    this._onKeyUp = this._onKeyUp.bind(this);
    this._onBlur = this._onBlur.bind(this);
    this._onVisibility = this._onVisibility.bind(this);
    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    document.addEventListener('visibilitychange', this._onVisibility);
  }

  _onKeyDown(e) {
    if (isTypingTarget(e.target)) return;
    if (this.active && PREVENT_CODES.has(e.code)) e.preventDefault();
    this.keys.add(e.code);
  }

  _onKeyUp(e) {
    this.keys.delete(e.code);
  }

  _onBlur() {
    this.keys.clear();
  }

  _onVisibility() {
    if (document.hidden) this.keys.clear();
  }

  /** 进入游戏时设为 true，避免菜单中按空格/方向键时页面滚动。 */
  setActive(active) {
    this.active = !!active;
    if (!active) this.keys.clear();
  }

  clear() {
    this.keys.clear();
  }

  _keyboardFire() {
    const inp = blankInput();
    for (const [act, code] of Object.entries(FIRE_KEYS)) {
      if (this.keys.has(code)) inp[act] = true;
    }
    return inp;
  }

  _keyboardWater() {
    const inp = blankInput();
    for (const act of ['left', 'right', 'up', 'down']) {
      if (this.keys.has(WATER_KEYS[act])) inp[act] = true;
    }
    inp.jump = WATER_JUMP_CODES.some((c) => this.keys.has(c));
    return inp;
  }

  _readPad(pad) {
    const inp = blankInput();
    if (!pad || !pad.connected) return inp;
    const ax = pad.axes[0] || 0;
    const ay = pad.axes[1] || 0;
    const dz = 0.34;
    if (ax < -dz) inp.left = true;
    if (ax > dz) inp.right = true;
    if (ay < -dz) inp.up = true;
    if (ay > dz) inp.down = true;
    const b = pad.buttons || [];
    const pressed = (i) => !!(b[i] && (b[i].pressed || b[i].value > 0.5));
    if (pressed(14)) inp.left = true;
    if (pressed(15)) inp.right = true;
    if (pressed(12)) inp.up = true;
    if (pressed(13)) inp.down = true;
    if (pressed(0) || pressed(1)) inp.jump = true;
    return inp;
  }

  _pads() {
    if (!this.gamepadEnabled || typeof navigator === 'undefined' || !navigator.getGamepads) return [];
    try {
      return Array.from(navigator.getGamepads()).filter(Boolean);
    } catch {
      return [];
    }
  }

  /** 本地双人：返回 [火男孩输入, 冰女孩输入]。 */
  getLocalInputs() {
    const fire = this._keyboardFire();
    const water = this._keyboardWater();
    const pads = this._pads();
    if (pads[0]) {
      const p = this._readPad(pads[0]);
      fire.left ||= p.left;
      fire.right ||= p.right;
      fire.up ||= p.up;
      fire.down ||= p.down;
      fire.jump ||= p.jump;
    }
    if (pads[1]) {
      const p = this._readPad(pads[1]);
      water.left ||= p.left;
      water.right ||= p.right;
      water.up ||= p.up;
      water.down ||= p.down;
      water.jump ||= p.jump;
    }
    return [fire, water];
  }

  /** 联机：自己操控的角色可以任选一套键位（WASD+空格 或 方向键+右Shift），也支持第一个手柄。 */
  getSoloInput() {
    const a = this._keyboardFire();
    const b = this._keyboardWater();
    const out = blankInput();
    for (const k of Object.keys(out)) out[k] = a[k] || b[k];
    const pads = this._pads();
    if (pads[0]) {
      const p = this._readPad(pads[0]);
      for (const k of Object.keys(out)) out[k] = out[k] || p[k];
    }
    return out;
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onBlur);
    document.removeEventListener('visibilitychange', this._onVisibility);
  }
}
