// 共享模拟常量：浏览器与 Node 权威服务器都会加载本文件，不能引入任何浏览器 API。

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;

export const PLAYER_SLOTS = ['fire', 'water'];
export const SLOT_INDEX = { fire: 0, water: 1 };

// 碰撞体（玩家视作 AABB：宽 2R，高 H）
export const PLAYER_RADIUS = 0.28;
export const PLAYER_HEIGHT = 1.12;
export const LEDGE_EPS = 0.055;

// 移动手感
export const MOVE_SPEED = 5.2;
export const GROUND_ACCEL = 62;
export const AIR_ACCEL = 36;
export const GROUND_FRICTION = 56;
export const AIR_FRICTION = 5;
export const JUMP_SPEED = 9.6;
export const GRAVITY = 27;
export const MAX_FALL_SPEED = 24;
export const COYOTE_TIME = 0.1;
export const JUMP_BUFFER_TIME = 0.12;
export const JUMP_CUT_FACTOR = 0.55;

// 复活与判定
export const RESPAWN_DELAY = 0.9;
export const SPAWN_INVULN = 1.15;
export const SAFE_SAVE_INTERVAL = 0.16;
export const HAZARD_SURFACE_EPS = 0.065;
export const GEM_PICKUP_RADIUS = 0.66;
export const EXIT_RADIUS_X = 0.55;
export const EXIT_RADIUS_Z = 0.52;
export const EXIT_RADIUS_Y = 0.3;

// 每种液体能伤害谁
export const HAZARD_KILLS = {
  lava: ['water'], // 熔岩：冰女孩致命
  water: ['fire'], // 水池：火男孩致命
  acid: ['fire', 'water'], // 酸液：双方致命
};

export const HAZARD_LABEL = {
  lava: '熔岩',
  water: '寒水',
  acid: '酸液',
  void: '深渊',
};

export function blankInput() {
  return { left: false, right: false, up: false, down: false, jump: false };
}

export function sanitizeInput(raw) {
  const out = {
    left: !!(raw && raw.left),
    right: !!(raw && raw.right),
    up: !!(raw && raw.up),
    down: !!(raw && raw.down),
    jump: !!(raw && raw.jump),
  };
  // 路线 A：可选世界轴向量 ax/az（第一人称视线相对移动）。缺席时不输出这两个键 → 旧消息字节级兼容。
  if (raw && typeof raw.ax === 'number' && typeof raw.az === 'number' && Number.isFinite(raw.ax) && Number.isFinite(raw.az)) {
    out.ax = Math.round(clamp(raw.ax, -1, 1) * 64) / 64;
    out.az = Math.round(clamp(raw.az, -1, 1) * 64) / 64;
  }
  return out;
}

export function approach(current, target, maxDelta) {
  if (current < target) return Math.min(current + maxDelta, target);
  if (current > target) return Math.max(current - maxDelta, target);
  return target;
}

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}
