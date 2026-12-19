// 测试用“脚本机器人”：用生成器描述每个玩家的行动，逐帧驱动真实模拟完成整关。
// 仅用于自动化验证关卡可解性与联机逻辑，不会进入浏览器包。
import { Simulation } from '../src/game/sim/Simulation.js';
import { blankInput } from '../src/game/sim/constants.js';

export function createContext() {
  return { inputs: [blankInput(), blankInput()] };
}

function neutral(ctx, i) {
  ctx.inputs[i] = blankInput();
}

export function* waitTicks(ctx, sim, ticks) {
  for (let t = 0; t < ticks; t++) {
    neutral(ctx, 0);
    neutral(ctx, 1);
    yield;
  }
}

export function* holdStill(ctx, i, ticks) {
  for (let t = 0; t < ticks; t++) {
    neutral(ctx, i);
    yield;
  }
}

export function* waitUntil(ctx, sim, i, pred, label = 'condition', maxTicks = 1800) {
  for (let t = 0; t < maxTicks; t++) {
    if (pred(sim.state)) return;
    neutral(ctx, i);
    yield;
  }
  const p = sim.state.players[i];
  throw new Error(`waitUntil timeout: ${label} (pos ${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
}

/**
 * 简单的逐轴反馈控制器：朝目标点移动。
 * opts.jumpEvery: 每 N 帧循环一次“按住跳跃 N-1 帧、松开 1 帧”，用于边走边跳。
 * opts.jumpFirst: 起步时起跳一次。opts.tol: 到达容差。opts.axis: 'x'|'z'|null 仅控制某一轴。
 */
export function* moveTo(ctx, sim, i, tx, tz, opts = {}) {
  const { tol = 0.16, jumpEvery = 0, jumpFirst = false, maxTicks = 1200, label = '' } = opts;
  let t = 0;
  for (; t < maxTicks; t++) {
    const p = sim.state.players[i];
    const dx = tx - p.x;
    const dz = tz - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= tol) {
      neutral(ctx, i);
      return;
    }
    // 逐轴速度闭环：根据“期望速度”决定按键，天然带减速，不会冲过头。
    const inp = blankInput();
    const gain = 6.5;
    const wantVx = Math.max(-5.2, Math.min(5.2, dx * gain));
    const wantVz = Math.max(-5.2, Math.min(5.2, dz * gain));
    if (p.vx < wantVx - 0.28) inp.right = true;
    else if (p.vx > wantVx + 0.28) inp.left = true;
    if (p.vz < wantVz - 0.28) inp.down = true;
    else if (p.vz > wantVz + 0.28) inp.up = true;
    if (jumpFirst && t < 26) inp.jump = true;
    if (jumpEvery > 0) inp.jump = t % jumpEvery !== jumpEvery - 1;
    ctx.inputs[i] = inp;
    yield;
  }
  const p = sim.state.players[i];
  throw new Error(
    `moveTo timeout${label ? ' (' + label + ')' : ''}: target (${tx}, ${tz}), at (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}), alive=${p.alive}, grounded=${p.grounded}`
  );
}

/** 持续走向某点直到条件满足（例如一直往前挤进传送门）。 */
export function* moveUntil(ctx, sim, i, tx, tz, pred, opts = {}) {
  const { maxTicks = 900, label = '', jumpEvery = 0, tol = 0.05 } = opts;
  for (let t = 0; t < maxTicks; t++) {
    if (pred(sim.state)) {
      neutral(ctx, i);
      return;
    }
    const p = sim.state.players[i];
    const dx = tx - p.x;
    const dz = tz - p.z;
    const inp = blankInput();
    if (dx > tol) inp.right = true;
    else if (dx < -tol) inp.left = true;
    if (dz > tol) inp.down = true;
    else if (dz < -tol) inp.up = true;
    if (jumpEvery > 0) inp.jump = t % jumpEvery !== jumpEvery - 1;
    ctx.inputs[i] = inp;
    yield;
  }
  throw new Error(`moveUntil timeout${label ? ' (' + label + ')' : ''}`);
}

export function* enterExit(ctx, sim, i, x, z) {
  yield* moveTo(ctx, sim, i, x, z, { tol: 0.1, label: 'exit' });
  for (let t = 0; t < 240; t++) {
    neutral(ctx, i);
    yield;
  }
}

export function runLevel(levelIndex, fireBot, waterBot, opts = {}) {
  const { maxTicks = 4200, verbose = false } = opts;
  const sim = new Simulation(levelIndex);
  const ctx = createContext();
  const gens = [fireBot(ctx, sim), waterBot(ctx, sim)];
  const done = [false, false];
  for (let tick = 0; tick < maxTicks; tick++) {
    for (let i = 0; i < 2; i++) {
      if (done[i]) continue;
      const r = gens[i].next();
      if (r.done) {
        done[i] = true;
        neutral(ctx, i);
      }
    }
    sim.step(ctx.inputs);
    if (sim.state.status === 'won') {
      if (verbose) console.log(`Level ${levelIndex} won at tick ${sim.state.tick}`, sim.state.finish);
      return sim;
    }
    if (done[0] && done[1]) break;
  }
  const s = sim.state;
  throw new Error(
    `Level ${levelIndex} not completed after ${s.tick} ticks. ` +
      s.players.map((p) => `${p.slot}: (${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}) alive=${p.alive} grounded=${p.grounded}`).join('; ') +
      ` triggers=${JSON.stringify(s.triggers)} unlocked=${JSON.stringify(s.unlocked)} gems=${s.gems.filter((g) => g.collected).length}/6`
  );
}
