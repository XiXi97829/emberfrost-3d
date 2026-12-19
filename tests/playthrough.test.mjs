import test from 'node:test';
import assert from 'node:assert/strict';
import { runLevel, moveTo, waitUntil, holdStill } from './bot.mjs';

// 关卡打磨版脚本机器人：真实输入驱动共享模拟，验证三关均可零死亡通关且宝石全部可达。
// ---------------- L1 ----------------
function* fireL1(ctx, sim) {
  yield* moveTo(ctx, sim, 0, -5.5, 4.45, { tol: 0.2, label: 'fire:lava-gem' });
  yield* moveTo(ctx, sim, 0, -3.6, 2.0, { tol: 0.16, label: 'fire:bridge-foot' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['plate-fire'] && s.platforms[0].t > 0.995, 'fire:plate-fire');
  yield* moveTo(ctx, sim, 0, -3.6, -2.95, { tol: 0.22, label: 'fire:cross-bridge' });
  yield* moveTo(ctx, sim, 0, -1.7, -3.5, { tol: 0.11, label: 'fire:top-plate' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[1].z < -3.2 && s.players[1].grounded, 'fire:water-across');
  yield* moveTo(ctx, sim, 0, -1.9, -5.2, { tol: 0.15, label: 'fire:door-gem' });
  yield* moveTo(ctx, sim, 0, -3.55, -5.65, { tol: 0.16, label: 'fire:to-plinth' });
  yield* moveTo(ctx, sim, 0, -4.42, -5.7, { tol: 0.1, label: 'fire:plinth-edge' });
  yield* moveTo(ctx, sim, 0, -5.45, -5.7, { tol: 0.15, jumpFirst: true, label: 'fire:jump-plinth' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 0.9, 'fire:land-plinth', 300);
  yield* moveTo(ctx, sim, 0, -4.15, -5.5, { tol: 0.18, label: 'fire:off-plinth' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y < 0.2, 'fire:back-floor', 240);
  yield* moveTo(ctx, sim, 0, -3.2, -5.05, { tol: 0.11, label: 'fire:exit' });
  yield* holdStill(ctx, 0, 700);
}
function* waterL1(ctx, sim) {
  yield* moveTo(ctx, sim, 1, 5.5, 4.45, { tol: 0.2, label: 'water:water-gem' });
  yield* moveTo(ctx, sim, 1, -1.7, 3.2, { tol: 0.11, label: 'water:plate-fire' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['plate-water-top'] && s.platforms[1].t > 0.995, 'water:top-plate');
  yield* moveTo(ctx, sim, 1, 3.6, 2.0, { tol: 0.18, label: 'water:bridge-foot' });
  yield* moveTo(ctx, sim, 1, 3.6, -2.95, { tol: 0.22, label: 'water:cross-bridge' });
  yield* moveTo(ctx, sim, 1, 1.9, -5.2, { tol: 0.15, label: 'water:door-gem' });
  yield* moveTo(ctx, sim, 1, 3.55, -5.65, { tol: 0.16, label: 'water:to-plinth' });
  yield* moveTo(ctx, sim, 1, 4.42, -5.7, { tol: 0.1, label: 'water:plinth-edge' });
  yield* moveTo(ctx, sim, 1, 5.45, -5.7, { tol: 0.15, jumpFirst: true, label: 'water:jump-plinth' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 0.9, 'water:land-plinth', 300);
  yield* moveTo(ctx, sim, 1, 4.15, -5.5, { tol: 0.18, label: 'water:off-plinth' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y < 0.2, 'water:back-floor', 240);
  yield* moveTo(ctx, sim, 1, 3.2, -5.05, { tol: 0.11, label: 'water:exit' });
  yield* holdStill(ctx, 1, 700);
}

// ---------------- L2 ----------------
function* fireL2(ctx, sim) {
  yield* moveTo(ctx, sim, 0, -5.3, 4.6, { tol: 0.2, label: 'fire:lava-gem' });
  yield* moveTo(ctx, sim, 0, -4.2, 1.95, { tol: 0.12, label: 'fire:board-lift' });
  yield* waitUntil(ctx, sim, 0, (s) => s.platforms[0].t > 0.995, 'fire:lift-up');
  yield* moveTo(ctx, sim, 0, -3.2, 0.25, { tol: 0.15, label: 'fire:step-balcony' });
  yield* moveTo(ctx, sim, 0, -3.25, -0.95, { tol: 0.14, label: 'fire:balcony-gem' });
  yield* moveTo(ctx, sim, 0, -4.2, -0.55, { tol: 0.11, label: 'fire:plate-balcony' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-high'] && s.platforms[2].t > 0.995 && s.players[1].z < -2.7 && s.players[1].grounded, 'fire:latch-high & high-bridge');
  yield* moveTo(ctx, sim, 0, -4.2, -3.2, { tol: 0.2, label: 'fire:cross-high-bridge' });
  yield* moveTo(ctx, sim, 0, -3.4, -3.3, { tol: 0.16, label: 'fire:east-of-pool' });
  yield* moveTo(ctx, sim, 0, -3.35, -5.55, { tol: 0.16, label: 'fire:north' });
  yield* moveTo(ctx, sim, 0, -4.42, -5.55, { tol: 0.1, label: 'fire:plinth-edge' });
  yield* moveTo(ctx, sim, 0, -5.55, -5.55, { tol: 0.15, jumpFirst: true, label: 'fire:jump-plinth' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 1.8, 'fire:land-plinth', 300);
  yield* moveTo(ctx, sim, 0, -4.3, -5.5, { tol: 0.18, label: 'fire:off-plinth' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y < 1.3, 'fire:back-terrace', 240);
  yield* moveTo(ctx, sim, 0, -3.5, -5.05, { tol: 0.11, label: 'fire:exit' });
  yield* holdStill(ctx, 0, 800);
}
function* waterL2(ctx, sim) {
  yield* moveTo(ctx, sim, 1, 5.3, 4.6, { tol: 0.2, label: 'water:water-gem' });
  yield* moveTo(ctx, sim, 1, 4.2, 2.2, { tol: 0.16, label: 'water:wait-spot' });
  yield* waitUntil(ctx, sim, 1, (s) => Math.abs(s.players[0].x + 4.2) < 0.25 && Math.abs(s.players[0].z - 1.95) < 0.25 && s.players[0].grounded && s.players[0].y < 0.2, 'water:fire-on-lift');
  yield* moveTo(ctx, sim, 1, 2.8, 3.1, { tol: 0.11, label: 'water:plate-lift' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['plate-balcony'] && s.platforms[1].t > 0.995, 'water:bridge-up');
  yield* moveTo(ctx, sim, 1, 4.0, 2.0, { tol: 0.18, label: 'water:bridge-foot' });
  yield* moveTo(ctx, sim, 1, 4.0, -2.95, { tol: 0.22, label: 'water:cross-bridge' });
  yield* moveTo(ctx, sim, 1, 2.3, -3.2, { tol: 0.11, label: 'water:latch-high' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['latch-high'], 'water:latch-high-on');
  yield* moveTo(ctx, sim, 1, 2.78, -5.5, { tol: 0.12, label: 'water:plinth-east' });
  yield* moveTo(ctx, sim, 1, 1.75, -5.55, { tol: 0.14, jumpFirst: true, label: 'water:jump-plinth' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 0.9, 'water:land-plinth', 300);
  yield* moveTo(ctx, sim, 1, 2.95, -5.55, { tol: 0.16, label: 'water:off-plinth' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y < 0.2, 'water:back-floor', 240);
  yield* moveTo(ctx, sim, 1, 5.85, -5.8, { tol: 0.16, label: 'water:far-gem' });
  yield* moveTo(ctx, sim, 1, 4.0, -5.05, { tol: 0.11, label: 'water:exit' });
  yield* holdStill(ctx, 1, 800);
}

// ---------------- L3 ----------------
function* fireL3(ctx, sim) {
  yield* moveTo(ctx, sim, 0, -5.3, 4.6, { tol: 0.2, label: 'fire:lava-gem' });
  yield* moveTo(ctx, sim, 0, 0.0, 2.1, { tol: 0.12, label: 'fire:board-lift' });
  yield* waitUntil(ctx, sim, 0, (s) => s.platforms[0].t > 0.995, 'fire:lift-up');
  yield* moveTo(ctx, sim, 0, 0.72, -0.45, { tol: 0.15, label: 'fire:sanctum-gem' });
  yield* moveTo(ctx, sim, 0, 0.0, -3.25, { tol: 0.11, label: 'fire:plate-center' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[1].x < -2.2 && s.players[1].z < -2.7 && s.players[1].y < 0.2 && s.players[1].grounded, 'fire:water-on-island');
  yield* moveTo(ctx, sim, 0, 2.35, -3.25, { tol: 0.18, label: 'fire:drop-right-island' });
  yield* moveTo(ctx, sim, 0, 4.55, -3.1, { tol: 0.1, label: 'fire:latch-edge' });
  yield* moveTo(ctx, sim, 0, 5.7, -3.1, { tol: 0.14, jumpFirst: true, label: 'fire:jump-latch-dais' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 0.85, 'fire:land-latch-dais', 300);
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-right'], 'fire:latch-right-on');
  yield* moveTo(ctx, sim, 0, 4.2, -3.25, { tol: 0.14, label: 'fire:off-latch-dais' });
  yield* waitUntil(ctx, sim, 0, (s) => s.platforms[4].t > 0.995, 'fire:gate-fire-open');
  yield* moveTo(ctx, sim, 0, 4.2, -5.0, { tol: 0.16, jumpFirst: true, label: 'fire:jump-inner-dais' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 0.75, 'fire:land-inner-dais', 300);
  yield* moveTo(ctx, sim, 0, 5.8, -5.9, { tol: 0.16, label: 'fire:inner-gem' });
  yield* moveTo(ctx, sim, 0, 4.2, -5.45, { tol: 0.11, label: 'fire:exit' });
  yield* holdStill(ctx, 0, 900);
}
function* waterL3(ctx, sim) {
  yield* moveTo(ctx, sim, 1, 5.3, 4.6, { tol: 0.2, label: 'water:water-gem' });
  yield* moveTo(ctx, sim, 1, 4.7, 2.2, { tol: 0.16, label: 'water:wait-spot' });
  yield* waitUntil(ctx, sim, 1, (s) => Math.abs(s.players[0].x) < 0.25 && Math.abs(s.players[0].z - 2.1) < 0.25 && s.players[0].grounded && s.players[0].y < 0.2, 'water:fire-on-lift');
  yield* moveTo(ctx, sim, 1, 3.0, 3.1, { tol: 0.11, label: 'water:plate-lift' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['plate-center'] && s.platforms[1].t > 0.995 && s.platforms[2].t > 0.995, 'water:bridges-up');
  yield* moveTo(ctx, sim, 1, -4.2, 2.0, { tol: 0.18, label: 'water:left-bridge-foot' });
  yield* moveTo(ctx, sim, 1, -4.2, -2.95, { tol: 0.22, label: 'water:cross-left-bridge' });
  yield* moveTo(ctx, sim, 1, -4.62, -3.05, { tol: 0.1, label: 'water:latch-dais-edge' });
  yield* moveTo(ctx, sim, 1, -5.7, -3.1, { tol: 0.14, jumpFirst: true, label: 'water:jump-latch-dais' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 0.85, 'water:land-latch-dais', 300);
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['latch-left'], 'water:latch-left-on');
  yield* moveTo(ctx, sim, 1, -2.55, -3.15, { tol: 0.15, label: 'water:front-gem' });
  yield* moveTo(ctx, sim, 1, -4.2, -3.25, { tol: 0.12, label: 'water:wait-gate' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['latch-right'] && s.platforms[3].t > 0.995, 'water:gate-water-open');
  yield* moveTo(ctx, sim, 1, -4.2, -5.0, { tol: 0.16, jumpFirst: true, label: 'water:jump-inner-dais' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 0.75, 'water:land-inner-dais', 300);
  yield* moveTo(ctx, sim, 1, -5.8, -5.9, { tol: 0.16, label: 'water:inner-gem' });
  yield* moveTo(ctx, sim, 1, -4.2, -5.45, { tol: 0.11, label: 'water:exit' });
  yield* holdStill(ctx, 1, 900);
}


test('第一章「余烬前庭」：双翼前庭 + 双祠（石台跳跃/克制池）零死亡通关', () => {
  const sim = runLevel(0, fireL1, waterL1);
  assert.equal(sim.state.status, 'won');
  assert.equal(sim.state.finish.deaths, 0);
  assert.ok(sim.state.gems.every((g) => g.collected));
  assert.ok(sim.state.finish.time < 40);
});

test('第二章「熔流工坊」：升降台 → 青桥 → 右岸金符文高桥，三段互助零死亡通关', () => {
  const sim = runLevel(1, fireL2, waterL2);
  assert.equal(sim.state.status, 'won');
  assert.equal(sim.state.finish.deaths, 0);
  assert.ok(sim.state.gems.every((g) => g.collected));
  assert.equal(sim.state.triggers['latch-high'], true, '右岸金符文必须被踩下以升起高桥');
  assert.ok(sim.state.platforms[2].t > 0.99, '高桥最终保持升起');
});

test('第三章「熔心圣所」：双桥 → 石台双符文 → 内殿高台，零死亡通关', () => {
  const sim = runLevel(2, fireL3, waterL3);
  assert.equal(sim.state.status, 'won');
  assert.equal(sim.state.finish.deaths, 0);
  assert.ok(sim.state.gems.every((g) => g.collected));
  assert.equal(sim.state.triggers['latch-left'], true);
  assert.equal(sim.state.triggers['latch-right'], true);
  assert.ok(sim.state.platforms[3].t > 0.99 && sim.state.platforms[4].t > 0.99, '两道闸门最终均开启');
  assert.ok(sim.state.players.every((p) => p.y > 0.7), '两人最终都站在内殿高台上');
});

// ---------------- L4 赤铜回廊（双垂直升降桥 + 三符文） ----------------
function* fireL4(ctx, sim) {
  yield* moveTo(ctx, sim, 0, -5.5, 4.7, { tol: 0.2, label: 'fire:lava-gem' });
  yield* moveTo(ctx, sim, 0, -4.2, 1.0, { tol: 0.16, label: 'fire:board-lift' });
  yield* waitUntil(ctx, sim, 0, (s) => s.platforms[0].t > 0.995 && s.players[0].grounded && s.players[0].y > 1.1, 'fire:lifted', 900);
  yield* moveTo(ctx, sim, 0, -4.0, -2.95, { tol: 0.16, label: 'fire:onto-left-bank' });
  yield* moveTo(ctx, sim, 0, -6.0, -3.6, { tol: 0.2, label: 'fire:bank-lava-gem' });
  yield* moveTo(ctx, sim, 0, -4.85, -3.05, { tol: 0.1, label: 'fire:latch-left' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-left'], 'fire:latch-left-on');
  yield* moveTo(ctx, sim, 0, -3.0, -3.05, { tol: 0.1, label: 'fire:latch-vault' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-vault'], 'fire:latch-vault-on');
  yield* waitUntil(ctx, sim, 0, (s) => Math.abs(s.players[1].x - 4.2) < 0.3 && Math.abs(s.players[1].z - 0.9) < 0.4 && s.players[1].grounded && s.players[1].y < 0.2, 'fire:water-on-lift', 1200);
  yield* moveTo(ctx, sim, 0, -3.0, -4.1, { tol: 0.09, label: 'fire:hold-plate-c' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-right'] && s.platforms[2].t > 0.995, 'fire:gate-fire-open', 1800);
  yield* moveTo(ctx, sim, 0, -5.8, -6.0, { tol: 0.2, label: 'fire:inner-gem' });
  yield* moveTo(ctx, sim, 0, -4.2, -6.35, { tol: 0.1, label: 'fire:exit' });
  yield* holdStill(ctx, 0, 900);
}
function* waterL4(ctx, sim) {
  yield* moveTo(ctx, sim, 1, 5.5, 4.7, { tol: 0.2, label: 'water:water-gem' });
  yield* moveTo(ctx, sim, 1, -2.4, 4.15, { tol: 0.14, label: 'water:wait-spot' });
  yield* waitUntil(ctx, sim, 1, (s) => Math.abs(s.players[0].x + 4.2) < 0.25 && Math.abs(s.players[0].z - 1.0) < 0.35 && s.players[0].grounded && s.players[0].y < 0.2, 'water:fire-on-lift', 1200);
  yield* moveTo(ctx, sim, 1, -2.4, 3.2, { tol: 0.1, label: 'water:plate-a' });
  yield* waitUntil(ctx, sim, 1, (s) => s.platforms[0].t > 0.995 && s.players[0].grounded && s.players[0].y > 1.1 && s.players[0].z < -2.75, 'water:fire-on-bank', 1200);
  yield* moveTo(ctx, sim, 1, 4.2, 2.2, { tol: 0.14, label: 'water:lift-water-approach' });
  yield* moveTo(ctx, sim, 1, 4.2, 0.9, { tol: 0.14, label: 'water:board-lift-water' });
  yield* waitUntil(ctx, sim, 1, (s) => s.platforms[1].t > 0.995 && s.players[1].grounded && s.players[1].y > 1.1, 'water:water-lifted', 1800);
  yield* moveTo(ctx, sim, 1, 4.0, -2.95, { tol: 0.16, label: 'water:onto-right-bank' });
  yield* moveTo(ctx, sim, 1, 6.0, -3.6, { tol: 0.2, label: 'water:bank-water-gem' });
  yield* moveTo(ctx, sim, 1, 4.85, -3.05, { tol: 0.1, label: 'water:latch-right' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['latch-right'], 'water:latch-right-on');
  yield* waitUntil(ctx, sim, 1, (s) => s.platforms[3].t > 0.995, 'water:gate-water-open', 900);
  yield* moveTo(ctx, sim, 1, 5.8, -6.0, { tol: 0.2, label: 'water:inner-gem' });
  yield* moveTo(ctx, sim, 1, 4.2, -6.35, { tol: 0.1, label: 'water:exit' });
  yield* holdStill(ctx, 1, 900);
}

// ---------------- L5 寒渊深井（金符放双桥 + 双阶石台） ----------------
function* fireL5(ctx, sim) {
  yield* moveTo(ctx, sim, 0, -5.5, 4.7, { tol: 0.2, label: 'fire:lava-gem' });
  yield* moveTo(ctx, sim, 0, 0, 2.0, { tol: 0.16, label: 'fire:board-lift' });
  yield* waitUntil(ctx, sim, 0, (s) => s.platforms[0].t > 0.995 && s.players[0].grounded && s.players[0].y > 1.3, 'fire:lift-up', 900);
  yield* moveTo(ctx, sim, 0, 0, -0.6, { tol: 0.15, label: 'fire:onto-sanctum' });
  yield* moveTo(ctx, sim, 0, 0, -3.3, { tol: 0.1, label: 'fire:latch-center' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-center'], 'fire:latch-center-on');
  yield* moveTo(ctx, sim, 0, 2.5, -3.1, { tol: 0.18, label: 'fire:drop-right-island' });
  yield* moveTo(ctx, sim, 0, 3.55, -3.1, { tol: 0.12, label: 'fire:tower-west' });
  yield* moveTo(ctx, sim, 0, 4.55, -3.1, { tol: 0.14, jumpFirst: true, label: 'fire:jump-tower1' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 0.5, 'fire:land-tower1', 300);
  yield* moveTo(ctx, sim, 0, 5.85, -3.1, { tol: 0.14, jumpFirst: true, label: 'fire:jump-tower2' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 1.1, 'fire:land-tower2', 300);
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-right'], 'fire:latch-right-on');
  yield* moveTo(ctx, sim, 0, 3.3, -3.1, { tol: 0.2, label: 'fire:off-tower' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-left'] && s.platforms[4].t > 0.995, 'fire:gate-fire-open', 1800);
  yield* moveTo(ctx, sim, 0, 3.3, -3.95, { tol: 0.1, label: 'fire:wait-dais-edge' });
  yield* moveTo(ctx, sim, 0, 4.4, -5.0, { tol: 0.16, jumpFirst: true, label: 'fire:jump-inner-dais' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 0.75, 'fire:land-inner-dais', 300);
  yield* moveTo(ctx, sim, 0, 5.8, -5.9, { tol: 0.2, label: 'fire:inner-gem' });
  yield* moveTo(ctx, sim, 0, 4.2, -5.45, { tol: 0.1, label: 'fire:exit' });
  yield* holdStill(ctx, 0, 900);
}
function* waterL5(ctx, sim) {
  yield* moveTo(ctx, sim, 1, 5.5, 4.7, { tol: 0.2, label: 'water:water-gem' });
  yield* moveTo(ctx, sim, 1, 3.6, 4.6, { tol: 0.14, label: 'water:wait-spot' });
  yield* waitUntil(ctx, sim, 1, (s) => Math.abs(s.players[0].x) < 0.25 && Math.abs(s.players[0].z - 2.0) < 0.25 && s.players[0].grounded && s.players[0].y < 0.2, 'water:fire-on-lift', 1200);
  yield* moveTo(ctx, sim, 1, 3.0, 3.1, { tol: 0.09, label: 'water:plate-lift' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['plate-lift'] && s.triggers['latch-center'] && s.platforms[1].t > 0.995 && s.platforms[2].t > 0.995, 'water:bridges-up', 1800);
  yield* moveTo(ctx, sim, 1, -4.2, 2.0, { tol: 0.18, label: 'water:left-bridge-foot' });
  yield* moveTo(ctx, sim, 1, -4.2, -2.2, { tol: 0.14, label: 'water:left-bridge-cross' });
  yield* moveTo(ctx, sim, 1, -4.55, -3.1, { tol: 0.14, jumpFirst: true, label: 'water:jump-tower1' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 0.5, 'water:land-tower1', 300);
  yield* moveTo(ctx, sim, 1, -5.85, -3.1, { tol: 0.14, jumpFirst: true, label: 'water:jump-tower2' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 1.1, 'water:land-tower2', 300);
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['latch-left'], 'water:latch-left-on');
  yield* moveTo(ctx, sim, 1, -3.25, -3.1, { tol: 0.2, label: 'water:off-tower' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['latch-right'] && s.platforms[3].t > 0.995, 'water:gate-water-open', 1800);
  yield* moveTo(ctx, sim, 1, -3.2, -3.95, { tol: 0.1, label: 'water:wait-dais-edge' });
  yield* moveTo(ctx, sim, 1, -4.2, -5.0, { tol: 0.16, jumpFirst: true, label: 'water:jump-inner-dais' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 0.75, 'water:land-inner-dais', 300);
  yield* moveTo(ctx, sim, 1, -5.8, -5.9, { tol: 0.2, label: 'water:inner-gem' });
  yield* moveTo(ctx, sim, 1, -4.2, -5.45, { tol: 0.1, label: 'water:exit' });
  yield* holdStill(ctx, 1, 900);
}

// ---------------- L6 熔光之巅（金符+金盘双板 + 内外四道闸门） ----------------
function* fireL6(ctx, sim) {
  yield* moveTo(ctx, sim, 0, -5.5, 4.7, { tol: 0.2, label: 'fire:lava-gem' });
  yield* moveTo(ctx, sim, 0, 0, 2.0, { tol: 0.16, label: 'fire:board-lift' });
  yield* waitUntil(ctx, sim, 0, (s) => s.platforms[0].t > 0.995 && s.players[0].grounded && s.players[0].y > 1.3, 'fire:lift-up', 900);
  yield* moveTo(ctx, sim, 0, 0, -0.6, { tol: 0.15, label: 'fire:onto-sanctum' });
  yield* moveTo(ctx, sim, 0, -0.6, -3.2, { tol: 0.09, label: 'fire:latch-apex' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-apex'], 'fire:latch-apex-on');
  yield* moveTo(ctx, sim, 0, 0.32, -3.2, { tol: 0.09, label: 'fire:hold-plate-center' });
  yield* waitUntil(ctx, sim, 0, (s) => s.platforms[1].t > 0.995 && s.platforms[2].t > 0.995 && s.players[1].y > 0.45 && s.players[1].grounded, 'fire:water-crossed', 1800);
  yield* moveTo(ctx, sim, 0, 2.5, -3.2, { tol: 0.18, label: 'fire:drop-right-island' });
  yield* moveTo(ctx, sim, 0, 3.55, -3.1, { tol: 0.12, label: 'fire:tower-west' });
  yield* moveTo(ctx, sim, 0, 4.55, -3.1, { tol: 0.14, jumpFirst: true, label: 'fire:jump-tower1' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 0.5, 'fire:land-tower1', 300);
  yield* moveTo(ctx, sim, 0, 5.85, -3.1, { tol: 0.14, jumpFirst: true, label: 'fire:jump-tower2' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 1.1, 'fire:land-tower2', 300);
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-right'], 'fire:latch-right-on');
  yield* moveTo(ctx, sim, 0, 3.3, -3.1, { tol: 0.2, label: 'fire:off-tower' });
  yield* waitUntil(ctx, sim, 0, (s) => s.triggers['latch-left'] && s.platforms[4].t > 0.995, 'fire:gate-fire-open', 1800);
  yield* moveTo(ctx, sim, 0, 3.3, -3.95, { tol: 0.1, label: 'fire:wait-dais-edge' });
  yield* moveTo(ctx, sim, 0, 4.4, -5.0, { tol: 0.16, jumpFirst: true, label: 'fire:jump-inner-dais' });
  yield* waitUntil(ctx, sim, 0, (s) => s.players[0].grounded && s.players[0].y > 0.75, 'fire:land-inner-dais', 300);
  yield* moveTo(ctx, sim, 0, 5.8, -5.9, { tol: 0.2, label: 'fire:inner-gem' });
  yield* moveTo(ctx, sim, 0, 4.2, -5.45, { tol: 0.1, label: 'fire:exit' });
  yield* holdStill(ctx, 0, 900);
}
function* waterL6(ctx, sim) {
  yield* moveTo(ctx, sim, 1, 5.5, 4.7, { tol: 0.2, label: 'water:water-gem' });
  yield* moveTo(ctx, sim, 1, 3.6, 4.6, { tol: 0.14, label: 'water:wait-spot' });
  yield* waitUntil(ctx, sim, 1, (s) => Math.abs(s.players[0].x) < 0.25 && Math.abs(s.players[0].z - 2.0) < 0.25 && s.players[0].grounded && s.players[0].y < 0.2, 'water:fire-on-lift', 1200);
  yield* moveTo(ctx, sim, 1, 3.0, 3.1, { tol: 0.09, label: 'water:plate-lift' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['plate-lift'] && s.triggers['latch-apex'] && s.triggers['plate-center'] && s.platforms[1].t > 0.995 && s.platforms[2].t > 0.995, 'water:bridges-up', 1800);
  yield* moveTo(ctx, sim, 1, -4.2, 2.0, { tol: 0.18, label: 'water:left-bridge-foot' });
  yield* moveTo(ctx, sim, 1, -4.2, -2.2, { tol: 0.14, label: 'water:left-bridge-cross' });
  yield* moveTo(ctx, sim, 1, -4.55, -3.1, { tol: 0.14, jumpFirst: true, label: 'water:jump-tower1' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 0.5, 'water:land-tower1', 300);
  yield* moveTo(ctx, sim, 1, -5.85, -3.1, { tol: 0.14, jumpFirst: true, label: 'water:jump-tower2' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 1.1, 'water:land-tower2', 300);
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['latch-left'], 'water:latch-left-on');
  yield* moveTo(ctx, sim, 1, -3.3, -3.1, { tol: 0.2, label: 'water:off-tower' });
  yield* waitUntil(ctx, sim, 1, (s) => s.triggers['latch-right'] && s.platforms[3].t > 0.995, 'water:gate-water-open', 1800);
  yield* moveTo(ctx, sim, 1, -3.2, -3.95, { tol: 0.1, label: 'water:wait-dais-edge' });
  yield* moveTo(ctx, sim, 1, -4.2, -5.0, { tol: 0.16, jumpFirst: true, label: 'water:jump-inner-dais' });
  yield* waitUntil(ctx, sim, 1, (s) => s.players[1].grounded && s.players[1].y > 0.75, 'water:land-inner-dais', 300);
  yield* moveTo(ctx, sim, 1, -5.8, -5.9, { tol: 0.2, label: 'water:inner-gem' });
  yield* moveTo(ctx, sim, 1, -4.2, -5.45, { tol: 0.1, label: 'water:exit' });
  yield* holdStill(ctx, 1, 900);
}

test('第四章「赤铜回廊」：双垂直升降桥 + 三符文，零死亡 6/6 通关（≤75s）', () => {
  const sim = runLevel(3, fireL4, waterL4, { maxTicks: 5400 });
  assert.equal(sim.state.status, 'won');
  assert.equal(sim.state.finish.deaths, 0);
  assert.ok(sim.state.gems.every((g) => g.collected), '6/6 宝石');
  assert.ok(sim.state.finish.time <= 75, `用时 ${sim.state.finish.time.toFixed(1)}s ≤75s`);
  assert.ok(sim.state.triggers['latch-vault'] && sim.state.triggers['latch-left'] && sim.state.triggers['latch-right'], '三枚符文均触发');
  assert.ok(sim.state.platforms[2].t > 0.99 && sim.state.platforms[3].t > 0.99, '两道闸门最终开启');
  assert.ok(sim.state.players.every((p) => p.grounded), '结束时两人都落地');
});
test('第五章「寒渊深井」：金符放双桥 + 双阶石台，零死亡 6/6 通关（≤75s）', () => {
  const sim = runLevel(4, fireL5, waterL5, { maxTicks: 5400 });
  assert.equal(sim.state.status, 'won');
  assert.equal(sim.state.finish.deaths, 0);
  assert.ok(sim.state.gems.every((g) => g.collected), '6/6 宝石');
  assert.ok(sim.state.finish.time <= 75, `用时 ${sim.state.finish.time.toFixed(1)}s ≤75s`);
  assert.ok(sim.state.triggers['latch-center'] && sim.state.triggers['latch-left'] && sim.state.triggers['latch-right'], '三枚符文均触发');
  assert.ok(sim.state.platforms[3].t > 0.99 && sim.state.platforms[4].t > 0.99, '两道闸门最终开启');
  assert.ok(sim.state.players.every((p) => p.grounded));
});
test('第六章「熔光之巅」：金符+金盘双板 + 内外四道闸，零死亡 6/6 通关（≤75s）', () => {
  const sim = runLevel(5, fireL6, waterL6, { maxTicks: 5400 });
  assert.equal(sim.state.status, 'won');
  assert.equal(sim.state.finish.deaths, 0);
  assert.ok(sim.state.gems.every((g) => g.collected), '6/6 宝石');
  assert.ok(sim.state.finish.time <= 75, `用时 ${sim.state.finish.time.toFixed(1)}s ≤75s`);
  assert.ok(sim.state.triggers['latch-apex'] && sim.state.triggers['latch-left'] && sim.state.triggers['latch-right'], '三枚符文均触发');
  assert.ok(sim.state.platforms[3].t > 0.99 && sim.state.platforms[4].t > 0.99 && sim.state.platforms[5].t > 0.99 && sim.state.platforms[6].t > 0.99, '四道闸门最终开启');
  assert.ok(sim.state.players.every((p) => p.grounded));
});
