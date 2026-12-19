// 纯逻辑、固定步长的权威模拟。浏览器本地模式与 Node 联机服务器运行同一份代码。
import {
  DT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  LEDGE_EPS,
  MOVE_SPEED,
  GROUND_ACCEL,
  AIR_ACCEL,
  GROUND_FRICTION,
  AIR_FRICTION,
  JUMP_SPEED,
  GRAVITY,
  MAX_FALL_SPEED,
  COYOTE_TIME,
  JUMP_BUFFER_TIME,
  JUMP_CUT_FACTOR,
  RESPAWN_DELAY,
  SPAWN_INVULN,
  SAFE_SAVE_INTERVAL,
  HAZARD_SURFACE_EPS,
  GEM_PICKUP_RADIUS,
  EXIT_RADIUS_X,
  EXIT_RADIUS_Z,
  EXIT_RADIUS_Y,
  HAZARD_KILLS,
  PLAYER_SLOTS,
  blankInput,
  sanitizeInput,
  approach,
} from './constants.js';
import { LEVELS, wrapLevelIndex } from './levels.js';

const R = PLAYER_RADIUS;
const H = PLAYER_HEIGHT;

function createPlayer(level, type) {
  const spawn = level.spawns[type];
  return {
    slot: type,
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: false,
    groundId: null,
    coyote: 0,
    jumpBuf: 0,
    prevJump: false,
    jumpCut: false,
    alive: true,
    invuln: 0.45,
    respawnTimer: 0,
    deaths: 0,
    faceX: spawn.faceX ?? 0,
    faceZ: spawn.faceZ ?? 1,
    safeX: spawn.x,
    safeY: spawn.y,
    safeZ: spawn.z,
    safeTimer: 0,
  };
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function createInitialState(level) {
  return {
    levelIndex: level.index,
    levelId: level.id,
    tick: 0,
    time: 0,
    status: 'playing',
    players: PLAYER_SLOTS.map((type) => createPlayer(level, type)),
    gems: level.gems.map((g) => ({ id: g.id, type: g.type, x: g.x, y: g.y, z: g.z, collected: false })),
    triggers: Object.fromEntries(level.pads.map((p) => [p.id, false])),
    padOccupied: Object.fromEntries(level.pads.map((p) => [p.id, false])),
    platforms: level.platforms.map((p) => ({
      id: p.id,
      t: 0,
      x: p.a[0],
      y: p.a[1],
      z: p.a[2],
    })),
    unlocked: { fire: false, water: false },
    finish: null,
  };
}

function overlapsXZ(x, z, w, d, px, pz, radius = R) {
  return Math.abs(px - x) < w / 2 + radius && Math.abs(pz - z) < d / 2 + radius;
}

// 逐轴水平碰撞：高度不高于脚底 + LEDGE_EPS 的方块视为可跨过的地面（含齐平的桥面）。
function moveHorizontal(p, axis, delta, boxes) {
  if (delta === 0) return;
  p[axis] += delta;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b.top <= p.y + LEDGE_EPS) continue;
    if (p.y + H <= b.bottom + 1e-6) continue;
    if (!overlapsXZ(b.x, b.z, b.w, b.d, p.x, p.z)) continue;
    if (axis === 'x') {
      p.x = delta > 0 ? Math.min(p.x, b.x - b.w / 2 - R) : Math.max(p.x, b.x + b.w / 2 + R);
      p.vx = 0;
    } else {
      p.z = delta > 0 ? Math.min(p.z, b.z - b.d / 2 - R) : Math.max(p.z, b.z + b.d / 2 + R);
      p.vz = 0;
    }
  }
}

// 垂直碰撞：用上一帧脚底高度做扫掠判定，落地时记录所站平台（groundId）。
function moveVertical(p, boxes) {
  const prevY = p.y;
  const wasGrounded = p.grounded;
  p.y += p.vy * DT;
  p.grounded = false;
  p.groundId = null;

  if (p.vy <= 0) {
    let bestTop = -Infinity;
    let bestId = null;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!overlapsXZ(b.x, b.z, b.w, b.d, p.x, p.z)) continue;
      if (prevY >= b.top - 0.08 && p.y <= b.top + 1e-6) {
        // 同高度时优先站在动态平台（桥/升降台）上：桥面与地面齐平时才能正确判定为安全。
        const isBetter =
          b.top > bestTop + 1e-5 ||
          (Math.abs(b.top - bestTop) <= 1e-5 && bestId === null && b.id != null);
        if (isBetter) {
          bestTop = b.top;
          bestId = b.id ?? null;
        }
      }
    }
    if (bestTop > -Infinity) {
      p.y = bestTop;
      p.vy = 0;
      p.grounded = true;
      p.groundId = bestId;
    }
  } else {
    let bestBottom = Infinity;
    const prevHead = prevY + H;
    const nextHead = p.y + H;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (!overlapsXZ(b.x, b.z, b.w, b.d, p.x, p.z)) continue;
      if (prevHead <= b.bottom + 0.08 && nextHead >= b.bottom - 1e-6) {
        if (b.bottom < bestBottom) bestBottom = b.bottom;
      }
    }
    if (bestBottom < Infinity) {
      p.y = bestBottom - H;
      p.vy = 0;
    }
  }
  return wasGrounded;
}

function killPlayer(state, player, index, cause, events) {
  if (!player.alive) return;
  player.alive = false;
  player.respawnTimer = RESPAWN_DELAY;
  player.vx = 0;
  player.vy = 0;
  player.vz = 0;
  player.grounded = false;
  player.groundId = null;
  player.deaths += 1;
  events.push({
    type: 'death',
    player: index,
    slot: player.slot,
    cause,
    x: player.x,
    y: player.y,
    z: player.z,
  });
}

function respawnPlayer(state, player, index, events) {
  player.x = player.safeX;
  player.y = player.safeY;
  player.z = player.safeZ;
  player.vx = 0;
  player.vy = 0;
  player.vz = 0;
  player.grounded = false;
  player.groundId = null;
  player.coyote = 0;
  player.jumpBuf = 0;
  player.prevJump = true;
  player.jumpCut = true;
  player.alive = true;
  player.invuln = SPAWN_INVULN;
  player.respawnTimer = 0;
  events.push({
    type: 'respawn',
    player: index,
    slot: player.slot,
    x: player.x,
    y: player.y,
    z: player.z,
  });
}

function updatePlayer(state, level, index, rawInput, boxes, events) {
  const p = state.players[index];
  const input = rawInput || blankInput();
  const jumpDown = !!input.jump;

  if (!p.alive) {
    p.prevJump = jumpDown;
    p.jumpBuf = 0;
    p.respawnTimer -= DT;
    if (p.respawnTimer <= 0) respawnPlayer(state, p, index, events);
    return;
  }

  if (p.invuln > 0) p.invuln = Math.max(0, p.invuln - DT);

  // 方向输入（世界轴向量：旧布尔语义 上=-z 右=+x；第一人称由客户端按视线换算后经 ax/az 上报）
  let dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let dz = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (typeof input.ax === 'number' && typeof input.az === 'number') {
    dx = input.ax;
    dz = input.az;
  }
  const len = Math.hypot(dx, dz);
  if (len > 1e-6) {
    dx /= len;
    dz /= len;
    p.faceX = dx;
    p.faceZ = dz;
  }

  if (len > 1e-6) {
    const accel = (p.grounded ? GROUND_ACCEL : AIR_ACCEL) * DT;
    p.vx = approach(p.vx, dx * MOVE_SPEED, accel);
    p.vz = approach(p.vz, dz * MOVE_SPEED, accel);
  } else {
    const friction = (p.grounded ? GROUND_FRICTION : AIR_FRICTION) * DT;
    p.vx = approach(p.vx, 0, friction);
    p.vz = approach(p.vz, 0, friction);
  }

  // 土狼时间 + 跳跃输入缓冲
  if (p.grounded) p.coyote = COYOTE_TIME;
  else p.coyote = Math.max(0, p.coyote - DT);

  const jumpPressed = jumpDown && !p.prevJump;
  p.prevJump = jumpDown;
  if (jumpPressed) p.jumpBuf = JUMP_BUFFER_TIME;
  else p.jumpBuf = Math.max(0, p.jumpBuf - DT);

  if (p.jumpBuf > 0 && p.coyote > 0) {
    p.vy = JUMP_SPEED;
    p.jumpBuf = 0;
    p.coyote = 0;
    p.grounded = false;
    p.groundId = null;
    p.jumpCut = false;
    events.push({ type: 'jump', player: index, slot: p.slot, x: p.x, y: p.y, z: p.z });
  }

  // 松开跳跃键提前收力（可变跳跃高度）
  if (!jumpDown && p.vy > 0 && !p.jumpCut) {
    p.vy *= JUMP_CUT_FACTOR;
    p.jumpCut = true;
  }

  p.vy = Math.max(-MAX_FALL_SPEED, p.vy - GRAVITY * DT);

  moveHorizontal(p, 'x', p.vx * DT, boxes);
  moveHorizontal(p, 'z', p.vz * DT, boxes);

  const wasGrounded = p.grounded;
  const vyBefore = p.vy;
  moveVertical(p, boxes);
  if (p.grounded) {
    if (!wasGrounded) {
      p.jumpCut = false;
      events.push({
        type: 'land',
        player: index,
        slot: p.slot,
        x: p.x,
        y: p.y,
        z: p.z,
        hard: vyBefore < -8,
      });
    }
  }
}

function updatePlatforms(state, level, events) {
  for (let i = 0; i < level.platforms.length; i++) {
    const def = level.platforms[i];
    const st = state.platforms[i];
    const wanted = def.requires.every((id) => !!state.triggers[id]) ? 1 : 0;
    const [ax, ay, az] = def.a;
    const [bx, by, bz] = def.b;
    const length = Math.hypot(bx - ax, by - ay, bz - az) || 1;
    const step = (def.speed * DT) / length;
    const prevT = st.t;
    if (st.t < wanted) st.t = Math.min(wanted, st.t + step);
    else if (st.t > wanted) st.t = Math.max(wanted, st.t - step);

    const oldX = st.x;
    const oldY = st.y;
    const oldZ = st.z;
    st.x = lerp(ax, bx, st.t);
    st.y = lerp(ay, by, st.t);
    st.z = lerp(az, bz, st.t);

    const moved = st.x !== oldX || st.y !== oldY || st.z !== oldZ;
    if (moved) {
      const dx = st.x - oldX;
      const dy = st.y - oldY;
      const dz = st.z - oldZ;
      for (const p of state.players) {
        if (p.alive && p.grounded && p.groundId === def.id) {
          p.x += dx;
          p.y += dy;
          p.z += dz;
        }
      }
      if (prevT !== st.t) {
        if (st.t === 1 || st.t === 0) {
          events.push({ type: 'platformEnd', platform: def.id, t: st.t });
        }
      }
    }
  }
}

function evaluatePads(state, level, events) {
  for (const pad of level.pads) {
    let occupied = false;
    for (const p of state.players) {
      if (!p.alive || !p.grounded || p.groundId) continue;
      if (Math.abs(p.y - pad.y) > 0.09) continue;
      if (
        Math.abs(p.x - pad.x) <= pad.w / 2 + 0.06 &&
        Math.abs(p.z - pad.z) <= pad.d / 2 + 0.06
      ) {
        occupied = true;
        break;
      }
    }

    if (pad.kind === 'latch') {
      const wasOccupied = !!state.padOccupied[pad.id];
      if (occupied && !wasOccupied && !state.triggers[pad.id]) {
        state.triggers[pad.id] = true;
        events.push({ type: 'padOn', pad: pad.id, latch: true, x: pad.x, y: pad.y, z: pad.z });
      }
      state.padOccupied[pad.id] = occupied;
    } else {
      if (occupied !== !!state.triggers[pad.id]) {
        state.triggers[pad.id] = occupied;
        events.push({
          type: occupied ? 'padOn' : 'padOff',
          pad: pad.id,
          latch: false,
          x: pad.x,
          y: pad.y,
          z: pad.z,
        });
      }
    }
  }
}

function isHazardSource(p) {
  // 站在任何移动平台上（桥、升降台）时，脚底不低于液体表面，视为安全。
  return !!(p.grounded && p.groundId);
}

function checkHazards(state, level, index, events) {
  const p = state.players[index];
  if (!p.alive) return;

  const exemptFromLiquid = isHazardSource(p);
  if (!exemptFromLiquid) {
    for (const h of level.hazards) {
      const kills = HAZARD_KILLS[h.type];
      if (!kills || !kills.includes(p.slot)) continue;
      if (p.y > h.y + HAZARD_SURFACE_EPS) continue;
      if (
        Math.abs(p.x - h.x) <= h.w / 2 - 0.01 &&
        Math.abs(p.z - h.z) <= h.d / 2 - 0.01
      ) {
        killPlayer(state, p, index, h.type, events);
        return;
      }
    }
  }

  if (p.y < level.killY) {
    killPlayer(state, p, index, 'void', events);
  }
}

function collectGems(state, index, events) {
  const p = state.players[index];
  if (!p.alive) return;
  for (let i = 0; i < state.gems.length; i++) {
    const g = state.gems[i];
    if (g.collected || g.type !== p.slot) continue;
    const dx = p.x - g.x;
    const dz = p.z - g.z;
    if (dx * dx + dz * dz > GEM_PICKUP_RADIUS * GEM_PICKUP_RADIUS) continue;
    if (g.y < p.y - 0.25 || g.y > p.y + 1.45) continue;
    g.collected = true;
    events.push({
      type: 'gem',
      player: index,
      slot: p.slot,
      gem: g.id,
      gemType: g.type,
      x: g.x,
      y: g.y,
      z: g.z,
    });
  }
}

function nearAnyHazard(p, level) {
  for (const h of level.hazards) {
    if (
      Math.abs(p.x - h.x) <= h.w / 2 + 0.22 &&
      Math.abs(p.z - h.z) <= h.d / 2 + 0.22 &&
      p.y <= h.y + 0.14
    ) {
      return true;
    }
  }
  return false;
}

function updateCheckpoint(state, level, index) {
  const p = state.players[index];
  if (!p.alive || !p.grounded || p.groundId) {
    p.safeTimer = 0;
    return;
  }
  if (nearAnyHazard(p, level)) {
    p.safeTimer = 0;
    return;
  }
  p.safeTimer += DT;
  if (p.safeTimer >= SAFE_SAVE_INTERVAL) {
    p.safeTimer = 0;
    p.safeX = p.x;
    p.safeY = p.y;
    p.safeZ = p.z;
  }
}

function atExit(p, exit) {
  return (
    p.alive &&
    p.grounded &&
    Math.abs(p.x - exit.x) <= EXIT_RADIUS_X &&
    Math.abs(p.z - exit.z) <= EXIT_RADIUS_Z &&
    Math.abs(p.y - exit.y) <= EXIT_RADIUS_Y
  );
}

function updateUnlocks(state, events) {
  for (const slot of PLAYER_SLOTS) {
    if (state.unlocked[slot]) continue;
    const ok = state.gems.every((g) => g.type !== slot || g.collected);
    if (ok) {
      state.unlocked[slot] = true;
      events.push({ type: 'unlock', slot });
    }
  }
}

export class Simulation {
  constructor(levelIndex = 0) {
    this.events = [];
    this.levelIndex = wrapLevelIndex(levelIndex);
    this.level = LEVELS[this.levelIndex];
    this.state = createInitialState(this.level);
  }

  reset(levelIndex = this.levelIndex) {
    this.levelIndex = wrapLevelIndex(levelIndex);
    this.level = LEVELS[this.levelIndex];
    this.state = createInitialState(this.level);
    this.events = [];
  }

  restart() {
    this.reset(this.levelIndex);
  }

  /** 推进一个固定步长（1/60s）。inputs 为 [fireInput, waterInput]。 */
  step(inputs = []) {
    this.events = [];
    const state = this.state;
    const level = this.level;
    if (state.status !== 'playing') return;

    state.tick += 1;
    state.time += DT;

    const fireInput = sanitizeInput(inputs[0]);
    const waterInput = sanitizeInput(inputs[1]);

    // 1) 机关平台先动，并带着站在上面的玩家一起移动
    updatePlatforms(state, level, this.events);

    // 2) 碰撞体 = 静态方块 + 当前动态平台
    const boxes = this._collectBoxes();
    updatePlayer(state, level, 0, fireInput, boxes, this.events);
    updatePlayer(state, level, 1, waterInput, boxes, this.events);

    // 3) 踏板 / 符文开关
    evaluatePads(state, level, this.events);

    // 4) 液体、深渊
    for (let i = 0; i < state.players.length; i++) checkHazards(state, level, i, this.events);

    // 5) 宝石、存档点
    for (let i = 0; i < state.players.length; i++) {
      collectGems(state, i, this.events);
      updateCheckpoint(state, level, i);
    }

    // 6) 出口解锁
    updateUnlocks(state, this.events);

    // 7) 双人同时到达出口 → 过关
    if (
      state.unlocked.fire &&
      state.unlocked.water &&
      atExit(state.players[0], level.exits.fire) &&
      atExit(state.players[1], level.exits.water)
    ) {
      state.status = 'won';
      state.finish = {
        time: state.time,
        deaths: state.players.reduce((sum, p) => sum + p.deaths, 0),
        fireDeaths: state.players[0].deaths,
        waterDeaths: state.players[1].deaths,
      };
      this.events.push({ type: 'win', ...state.finish });
    }
  }

  _collectBoxes() {
    const boxes = [];
    const level = this.level;
    for (const s of level.solids) {
      boxes.push({ id: null, x: s.x, y: 0, z: s.z, w: s.w, d: s.d, top: s.top, bottom: s.bottom });
    }
    for (let i = 0; i < level.platforms.length; i++) {
      const def = level.platforms[i];
      const st = this.state.platforms[i];
      // 完全沉入地面的闸门/桥不参与碰撞，避免地下残留“空气墙”
      if (st.y + 0.02 < 0 && def.kind === 'gate') continue;
      boxes.push({
        id: def.id,
        x: st.x,
        y: st.y,
        z: st.z,
        w: def.w,
        d: def.d,
        top: st.y,
        bottom: st.y - def.h,
      });
    }
    return boxes;
  }
}

export { createInitialState, LEVELS, wrapLevelIndex };
