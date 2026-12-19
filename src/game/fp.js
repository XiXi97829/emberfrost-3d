// 第一人称视角（仅联机对局生效）：镜头数值表 + 视角数学纯函数 + 指针锁定控制器。
// 数值唯一出处：docs/第一人称镜头手感规格-v1.md（FP 表）；改数只改这张表。
// 模块加载期不碰任何 DOM/引擎 API（纯函数半区可被 Node 单测直接 import）。
import { clamp } from './sim/constants.js';

const TAU = Math.PI * 2;

export const FP = {
  EYE: 1.000, // 眼高（脚底起算，只沉不浮）
  FOV: 60, // 第一人称垂直 FOV（deg）；第三人称基准 38
  FOV_THIRD: 38,
  PITCH0: -0.17453, // 出生/重生俯仰 −10°
  PITCH_LIMIT: 1.48353, // ±85°（rad）
  SENS: 0.0010, // rad / CSS px（乘倍率 m）
  SENS_MUL_MIN: 0.5,
  SENS_MUL_MAX: 2.0,
  SENS_MUL_DEFAULT: 1.0,
  SENS_KEY: 'emberfrost.fpSens',
  BOB_HZ0: 1.45,
  BOB_HZ_V: 0.28,
  BOB_AMP_Y: 0.028,
  BOB_AMP_X: 0.016,
  BOB_W_UP: 8,
  BOB_W_DOWN: 16,
  BOB_V_MIN: 0.35,
  LAND_S_MIN: 0.05,
  LAND_V0: 4.5,
  LAND_VSPAN: 10,
  LAND_P0: 0.030,
  LAND_P1: 0.055,
  LAND_W0: 26,
  LAND_W1: 6,
  LAND_CUTOFF: 6,
  DEATH_T: 0.16,
  DEATH_DROP: 0.450,
  DEATH_FADE: 0.18,
  RESPAWN_FADE: 0.25,
  ENTER_FADE: 0.25,
  WON_BLEND: 0.45,
  WON_FOV_T: 0.40,
  SHAKE_P: 0.10,
  SHAKE_P2: 0.35,
  SHAKE_Y: 0.06,
  SHAKE_P_MAX: 0.035,
  SHAKE_Y_MAX: 0.025,
  DT_CLAMP: 0.05,
  MOVE_CLAMP_PX: 120,
  VEC_Q: 64,
  UNLOCK_GUARD_MS: 250,
  LOCK_SKIP_FRAMES: 2,
};

/** 读取灵敏度倍率：非法/越界回落 1.0，clamp 0.5–2.0。 */
export function loadSensMul() {
  let m = FP.SENS_MUL_DEFAULT;
  try {
    const raw = localStorage.getItem(FP.SENS_KEY);
    if (raw !== null && raw !== '') m = parseFloat(raw);
  } catch {
    /* ignore */
  }
  if (!Number.isFinite(m)) m = FP.SENS_MUL_DEFAULT;
  return Math.min(FP.SENS_MUL_MAX, Math.max(FP.SENS_MUL_MIN, m));
}

/** 鼠标增量 → yaw/pitch（原地改 look；yaw 不在此 wrap，由调用方每帧 wrap）。 */
export function applyMouseLook(look, dx, dy, mul = 1) {
  const m = Number.isFinite(mul) ? Math.min(FP.SENS_MUL_MAX, Math.max(FP.SENS_MUL_MIN, mul)) : FP.SENS_MUL_DEFAULT;
  const s = FP.SENS * m;
  look.yaw -= dx * s;
  look.pitch -= dy * s;
  if (look.pitch > FP.PITCH_LIMIT) look.pitch = FP.PITCH_LIMIT;
  if (look.pitch < -FP.PITCH_LIMIT) look.pitch = -FP.PITCH_LIMIT;
}

/** 布尔意图 + 当前 yaw → 世界轴单位向量（写 out.ax / out.az；空输入写 undefined）。 */
export function booleansToWorld(yaw, inp, out) {
  const f = (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
  const r = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
  if (!f && !r) {
    out.ax = undefined;
    out.az = undefined;
    return out;
  }
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  // forward = (-sin, -cos)，right = (cos, -sin)
  let dx = -sy * f + cy * r;
  let dz = -cy * f - sy * r;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len;
  dz /= len;
  out.ax = Math.round(dx * FP.VEC_Q) / FP.VEC_Q;
  out.az = Math.round(dz * FP.VEC_Q) / FP.VEC_Q;
  return out;
}

/** 出生朝向：面向关卡中心。 */
export function spawnYaw(level, slot) {
  const p = level.spawns[slot];
  const c = level.cameraCenter;
  return Math.atan2(p.x - c.x, p.z - c.z);
}

/** 把 yaw wrap 到 [−π, π)。 */
export function wrapPi(y) {
  if (y >= -Math.PI && y < Math.PI) return y;
  let v = ((y + Math.PI) % TAU + TAU) % TAU - Math.PI;
  if (v >= Math.PI) v -= TAU;
  return v;
}

/**
 * 指针锁定 + 鼠标视角控制器（仅浏览器实例化；模块加载期零 DOM 访问）。
 * 未锁定 / 未启用时 mousemove 一律忽略 → "未锁指针 / 非联机模式不得转动视角"。
 */
export class FpLookController {
  constructor() {
    this.enabled = false;
    this.locked = false;
    this.modal = false;
    this.state = 'idle'; // idle | unlocked | locked | modal
    this.ang = { yaw: 0, pitch: FP.PITCH0 };
    this.yaw0 = 0;
    this.mul = FP.SENS_MUL_DEFAULT;
    this.target = null;
    this.justUnlockedAt = -1e9;
    this.lastError = '';
    this.lastErrorAt = -1e9;
    this.dropFrames = 0;
    this.onLost = null;
    this._wasLocked = false;
    this._onChange = this._onPointerLockChange.bind(this);
    this._onError = this._onPointerLockError.bind(this);
    this._onMove = this._onMouseMove.bind(this);
  }

  attach(el) {
    if (!el || this.target === el) return;
    this.detach();
    this.target = el;
    document.addEventListener('pointerlockchange', this._onChange);
    document.addEventListener('pointerlockerror', this._onError);
    document.addEventListener('mousemove', this._onMove);
  }

  detach() {
    if (typeof document === 'undefined') return;
    document.removeEventListener('pointerlockchange', this._onChange);
    document.removeEventListener('pointerlockerror', this._onError);
    document.removeEventListener('mousemove', this._onMove);
    this.target = null;
  }

  /** 联机开局启用 / 离开禁用（禁用时自动退出锁定）。 */
  enable(on) {
    const next = !!on;
    this.enabled = next;
    if (next) {
      this.mul = loadSensMul();
      if (this.state === 'idle') this.state = this.modal ? 'modal' : 'unlocked';
    } else {
      this.state = 'idle';
      this.locked = false;
      this.modal = false;
      this.dropFrames = 0;
      this._wasLocked = false;
      if (typeof document !== 'undefined' && this.target && document.pointerLockElement === this.target) {
        try {
          document.exitPointerLock();
        } catch {
          /* ignore */
        }
      }
    }
  }

  /** 模态弹窗打开 → 解锁并阻止瞬间重锁；关闭 → 回 unlocked（不自动重锁，需玩家再点画面）。 */
  setModal(m) {
    const next = !!m;
    if (this.modal === next) return;
    this.modal = next;
    if (next) {
      if (typeof document !== 'undefined' && this.target && document.pointerLockElement === this.target) {
        try {
          document.exitPointerLock();
        } catch {
          /* ignore */
        }
      }
      this.locked = false;
      if (this.state === 'locked' || this.state === 'unlocked') this.state = 'modal';
    } else if (this.state === 'modal') {
      this.state = this.enabled ? 'unlocked' : 'idle';
    }
  }

  requestLock() {
    if (!this.enabled || !this.target) return;
    if (typeof document !== 'undefined' && document.pointerLockElement === this.target) return;
    try {
      const r = this.target.requestPointerLock();
      if (r && typeof r.catch === 'function') r.catch(() => {});
    } catch (err) {
      this.lastError = String((err && err.message) || err);
      this.lastErrorAt = performance.now();
    }
  }

  resetLook(yaw, pitch = FP.PITCH0) {
    this.ang.yaw = Number.isFinite(yaw) ? yaw : 0;
    this.ang.pitch = Number.isFinite(pitch) ? clamp(pitch, -FP.PITCH_LIMIT, FP.PITCH_LIMIT) : FP.PITCH0;
  }

  wrapYaw() {
    this.ang.yaw = wrapPi(this.ang.yaw);
  }

  setSensMul(m) {
    const v = Number.isFinite(m) ? clamp(m, FP.SENS_MUL_MIN, FP.SENS_MUL_MAX) : FP.SENS_MUL_DEFAULT;
    this.mul = v;
    try {
      localStorage.setItem(FP.SENS_KEY, String(v));
    } catch {
      /* ignore */
    }
    return v;
  }

  /** 每帧由 main 调用一次：重新锁定后丢弃前 N 个 rAF 帧的 movement。 */
  tick() {
    if (this.dropFrames > 0) this.dropFrames--;
  }

  _onPointerLockChange() {
    const el = typeof document !== 'undefined' ? document.pointerLockElement : null;
    const isLocked = !!this.target && el === this.target;
    if (isLocked) {
      this.locked = true;
      this._wasLocked = true;
      this.state = 'locked';
      this.dropFrames = FP.LOCK_SKIP_FRAMES;
      this.lastError = '';
    } else {
      this.locked = false;
      this.justUnlockedAt = performance.now();
      this.state = this.modal ? 'modal' : this.enabled ? 'unlocked' : 'idle';
      const was = this._wasLocked;
      this._wasLocked = false;
      if (was && typeof this.onLost === 'function') {
        try {
          this.onLost();
        } catch {
          /* ignore */
        }
      }
    }
  }

  _onPointerLockError() {
    this.lastError = 'pointerlockerror';
    this.lastErrorAt = performance.now();
  }

  _onMouseMove(e) {
    if (this.state !== 'locked' || !this.enabled || !this.locked) return;
    if (this.dropFrames > 0) return;
    let dx = Number(e.movementX) || 0;
    let dy = Number(e.movementY) || 0;
    if (dx > FP.MOVE_CLAMP_PX) dx = FP.MOVE_CLAMP_PX;
    else if (dx < -FP.MOVE_CLAMP_PX) dx = -FP.MOVE_CLAMP_PX;
    if (dy > FP.MOVE_CLAMP_PX) dy = FP.MOVE_CLAMP_PX;
    else if (dy < -FP.MOVE_CLAMP_PX) dy = -FP.MOVE_CLAMP_PX;
    if (dx === 0 && dy === 0) return;
    applyMouseLook(this.ang, dx, dy, this.mul);
  }
}
