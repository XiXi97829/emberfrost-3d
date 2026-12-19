import test from 'node:test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/sim/Simulation.js';
import { DT, blankInput } from '../src/game/sim/constants.js';

function stepN(sim, n, fire = blankInput(), water = blankInput()) {
  for (let i = 0; i < n; i++) sim.step([fire, water]);
}

/** 用与真实玩家相同的输入，把某个角色走到目标点附近（测试专用闭环控制器）。 */
function driveTo(sim, idx, tx, tz, opts = {}) {
  const { maxTicks = 900, tol = 0.18, stopWhen = null } = opts;
  for (let t = 0; t < maxTicks; t++) {
    if (stopWhen && stopWhen(sim.state)) return t;
    const p = sim.state.players[idx];
    const dx = tx - p.x;
    const dz = tz - p.z;
    if (Math.hypot(dx, dz) <= tol && p.grounded && Math.hypot(p.vx, p.vz) < 0.8) return t;
    const inp = blankInput();
    const wantVx = Math.max(-5.2, Math.min(5.2, dx * 6.5));
    const wantVz = Math.max(-5.2, Math.min(5.2, dz * 6.5));
    if (p.vx < wantVx - 0.28) inp.right = true;
    else if (p.vx > wantVx + 0.28) inp.left = true;
    if (p.vz < wantVz - 0.28) inp.down = true;
    else if (p.vz > wantVz + 0.28) inp.up = true;
    sim.step(idx === 0 ? [inp, blankInput()] : [blankInput(), inp]);
  }
  return maxTicks;
}

test('跳跃高度足以登上 1 格 / 1.2 格平台，但不足以越过 2.2 格高的闸门', () => {
  const sim = new Simulation(0);
  const jump = { ...blankInput(), jump: true };
  let maxY = 0;
  for (let i = 0; i < 90; i++) {
    sim.step([jump, blankInput()]);
    maxY = Math.max(maxY, sim.state.players[0].y);
  }
  assert.ok(maxY > 1.5, `max jump height ${maxY}`);
  assert.ok(maxY < 1.9, `max jump height ${maxY}`);
});

test('火男孩免疫熔岩、会被寒水击杀；冰女孩免疫寒水、会被熔岩击杀', () => {
  // 火男孩走进左下角熔岩池（红宝石处）
  const sim = new Simulation(0);
  driveTo(sim, 0, -5.3, 4.6, { tol: 0.2 });
  assert.equal(sim.state.players[0].alive, true);
  assert.equal(sim.state.gems.find((g) => g.id === 'fire-0').collected, true);

  // 冰女孩走进同一个熔岩池 → 死亡
  const events = [];
  for (let i = 0; i < 700; i++) {
    const w = sim.state.players[1];
    const inp = blankInput();
    if (w.alive) {
      const dx = -5.3 - w.x;
      const dz = 4.6 - w.z;
      if (dx < -0.28) inp.left = true;
      else if (dx > 0.28) inp.right = true;
      if (dz < -0.28) inp.up = true;
      else if (dz > 0.28) inp.down = true;
    }
    sim.step([blankInput(), inp]);
    events.push(...sim.events);
    if (sim.state.players[1].deaths >= 1) break;
  }
  assert.ok(sim.state.players[1].deaths >= 1);
  assert.ok(events.some((e) => e.type === 'death' && e.cause === 'lava'));

  // 冰女孩在自己免疫的水池里不会受伤
  const sim2 = new Simulation(0);
  driveTo(sim2, 1, 5.3, 4.6, { tol: 0.2 });
  assert.equal(sim2.state.players[1].alive, true);
  assert.equal(sim2.state.gems.find((g) => g.id === 'water-0').collected, true);
});

test('死亡后在安全存档点复活，已收集的宝石进度保留', () => {
  const sim = new Simulation(0);
  // 冰女孩先拿到右下角水池里的蓝宝石
  driveTo(sim, 1, 5.3, 4.6, { tol: 0.2 });
  assert.equal(sim.state.gems.find((g) => g.id === 'water-0').collected, true);

  // 再一路向左走向熔岩池，直到死亡
  let waterDeaths = 0;
  for (let i = 0; i < 900 && waterDeaths === 0; i++) {
    const w = sim.state.players[1];
    const inp = blankInput();
    if (w.alive) {
      const dx = -5.3 - w.x;
      const dz = 4.6 - w.z;
      if (dx < -0.15) inp.left = true;
      else if (dx > 0.15) inp.right = true;
      if (dz > 0.15) inp.down = true;
      else if (dz < -0.15) inp.up = true;
    }
    sim.step([blankInput(), inp]);
    waterDeaths = sim.state.players[1].deaths;
  }
  assert.ok(waterDeaths >= 1, 'water girl should die in lava');
  const safe = { x: sim.state.players[1].safeX, y: sim.state.players[1].safeY, z: sim.state.players[1].safeZ };

  stepN(sim, 75); // 等待复活延迟
  const w = sim.state.players[1];
  assert.equal(w.alive, true);
  assert.deepEqual({ x: w.x, y: w.y, z: w.z }, safe);
  assert.equal(sim.state.gems.find((g) => g.id === 'water-0').collected, true);
});

test('酸液河 4 格宽，不架桥无法跳过；站在压力板上能升起桥梁', () => {
  const sim = new Simulation(0);
  const jump = { ...blankInput(), jump: true, up: true };
  for (let i = 0; i < 180; i++) sim.step([jump, blankInput()]);
  assert.ok(sim.state.players[0].deaths >= 1, 'Fire must not be able to jump over the acid river');

  const sim2 = new Simulation(0);
  driveTo(sim2, 1, -1.7, 3.3, { tol: 0.1 });
  assert.equal(sim2.state.triggers['plate-fire'], true);
  stepN(sim2, 20);
  assert.ok(sim2.state.platforms[0].t > 0.99, 'bridge should be up while plate is held');
});

test('离开压力板后桥梁收回；宝石未集齐时出口不解锁', () => {
  const sim = new Simulation(0);
  driveTo(sim, 1, -1.7, 3.3, { tol: 0.1 });
  assert.equal(sim.state.triggers['plate-fire'], true);
  // 冰女孩向北离开压力板（向酸液河方向只走一小段）
  stepN(sim, 24, blankInput(), { ...blankInput(), up: true });
  assert.equal(sim.state.triggers['plate-fire'], false);
  stepN(sim, 30);
  assert.ok(sim.state.platforms[0].t < 0.01, 'bridge should retract after plate is released');
  assert.equal(sim.state.unlocked.fire, false);
  assert.equal(sim.state.unlocked.water, false);
});

test('两人同时站在各自出口且宝石集齐才会过关；过关后输入不再改变状态', () => {
  const sim = new Simulation(0);
  const s = sim.state;
  for (const g of s.gems) g.collected = true;
  s.unlocked.fire = true;
  s.unlocked.water = true;
  const level = sim.level;
  Object.assign(s.players[0], { x: level.exits.fire.x, y: level.exits.fire.y, z: level.exits.fire.z });
  // 先只让火男孩到出口：不能过关
  stepN(sim, 5);
  assert.equal(s.status, 'playing');
  Object.assign(s.players[1], { x: level.exits.water.x, y: level.exits.water.y, z: level.exits.water.z });
  stepN(sim, 5);
  assert.equal(s.status, 'won');
  assert.ok(s.finish && s.finish.time > 0);
  const tick = s.tick;
  sim.step([{ ...blankInput(), jump: true }, blankInput()]);
  assert.equal(s.tick, tick, 'simulation must freeze after winning');
  assert.deepEqual(JSON.parse(JSON.stringify(s)).status, 'won');
});

test('模拟可序列化、可从快照恢复并保持确定性', () => {
  const a = new Simulation(0);
  const b = new Simulation(0);
  const inp = [
    { ...blankInput(), left: true, up: true },
    { ...blankInput(), right: true },
  ];
  let snapshot;
  for (let i = 0; i < 120; i++) {
    a.step(inp);
    if (i === 60) snapshot = JSON.parse(JSON.stringify(a.state));
    else if (i > 60) b.step(inp);
    if (i === 60) b.state = snapshot;
  }
  assert.equal(a.state.tick, b.state.tick);
  assert.deepEqual(a.state, b.state);
  assert.ok(DT > 0.016 && DT < 0.017);
});
