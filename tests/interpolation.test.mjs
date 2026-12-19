import test from 'node:test';
import assert from 'node:assert/strict';
import { interpolateState } from '../src/game/net/interpolation.js';

function makeState(overrides = {}) {
  return {
    tick: 1,
    time: 1,
    status: 'playing',
    players: [
      { slot: 'fire', x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, faceX: 0, faceZ: 1, grounded: true, groundId: null, alive: true, invuln: 0 },
      { slot: 'water', x: 2, y: 0, z: 0, vx: 0, vy: 0, vz: 0, faceX: 0, faceZ: 1, grounded: true, groundId: null, alive: true, invuln: 0 },
    ],
    platforms: [{ id: 'lift', t: 0, x: 0, y: 0, z: 0 }],
    gems: [],
    triggers: { a: false },
    unlocked: { fire: false, water: false },
    finish: null,
    ...overrides,
  };
}

test('快照插值：普通移动平滑插值，复活/传送时不做跨屏拖影', () => {
  const a = makeState({ time: 1, tick: 10 });
  const b = makeState({ time: 1.06, tick: 14 });
  b.players[0].x = 2;
  b.players[0].vx = 5;
  b.players[1].z = 1;
  b.platforms[0].x = 1.2;
  b.platforms[0].t = 1;
  b.triggers = { a: true };
  b.time = 1.1;

  const mid = interpolateState(a, b, 0.5);
  assert.equal(mid.players[0].x, 1);
  assert.equal(mid.players[0].vx, 2.5);
  assert.equal(mid.players[1].z, 0.5);
  assert.equal(mid.platforms[0].x, 0.6);
  assert.equal(mid.time, 1.05);
  assert.equal(mid.tick, 14);

  // 复活/传送：起点与终点距离过大或存活状态变化时，取较近的一份，不插值
  const dead = makeState();
  dead.players[0].alive = false;
  dead.players[0].x = -5;
  const respawned = makeState();
  respawned.players[0].alive = true;
  respawned.players[0].x = 4;
  const early = interpolateState(dead, respawned, 0.25);
  assert.equal(early.players[0].x, -5);
  assert.equal(early.players[0].alive, false);
  const late = interpolateState(dead, respawned, 0.75);
  assert.equal(late.players[0].x, 4);
  assert.equal(late.players[0].alive, true);

  assert.equal(interpolateState(null, b, 0.5), b);
  assert.equal(interpolateState(a, null, 0.5), a);
});
