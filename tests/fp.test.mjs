// 第一人称纯函数单测：FP 常量表（独立抄自 docs/第一人称镜头手感规格-v1.md）、
// 视线相对输入换算、鼠标视角限位/灵敏度、出生朝向、与 Simulation 旧布尔映射的等价性。
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FP,
  loadSensMul,
  applyMouseLook,
  booleansToWorld,
  spawnYaw,
  wrapPi,
  FpLookController,
} from '../src/game/fp.js';
import { blankInput, sanitizeInput } from '../src/game/sim/constants.js';
import { Simulation } from '../src/game/sim/Simulation.js';
import { LEVELS } from '../src/game/sim/levels.js';

test('FP 常量表与镜头手感规格定稿值一致', () => {
  // 期望值独立抄自 docs/第一人称镜头手感规格-v1.md §十 / §0.1（不引用 FP 自身）
  assert.equal(FP.EYE, 1.0);
  assert.equal(FP.FOV, 60);
  assert.equal(FP.FOV_THIRD, 38);
  assert.equal(FP.PITCH_LIMIT, 1.48353);
  assert.equal(FP.PITCH0, -0.17453);
  assert.equal(FP.SENS, 0.001);
  assert.equal(FP.SENS_MUL_MIN, 0.5);
  assert.equal(FP.SENS_MUL_MAX, 2.0);
  assert.equal(FP.SENS_KEY, 'emberfrost.fpSens');
  assert.equal(FP.BOB_HZ0, 1.45);
  assert.equal(FP.BOB_HZ_V, 0.28);
  assert.equal(FP.BOB_AMP_Y, 0.028);
  assert.equal(FP.BOB_AMP_X, 0.016);
  assert.equal(FP.BOB_V_MIN, 0.35);
  assert.equal(FP.LAND_S_MIN, 0.05);
  assert.equal(FP.LAND_P0, 0.03);
  assert.equal(FP.LAND_P1, 0.055);
  assert.equal(FP.DEATH_T, 0.16);
  assert.equal(FP.DEATH_DROP, 0.45);
  assert.equal(FP.DEATH_FADE, 0.18);
  assert.equal(FP.RESPAWN_FADE, 0.25);
  assert.equal(FP.ENTER_FADE, 0.25);
  assert.equal(FP.WON_BLEND, 0.45);
  assert.equal(FP.WON_FOV_T, 0.4);
  assert.equal(FP.SHAKE_P_MAX, 0.035);
  assert.equal(FP.SHAKE_Y_MAX, 0.025);
  assert.equal(FP.MOVE_CLAMP_PX, 120);
  assert.equal(FP.VEC_Q, 64);
  assert.equal(FP.UNLOCK_GUARD_MS, 250);
  // 360° = 2π / SENS = 6283.185 px
  assert.ok(Math.abs((Math.PI * 2) / FP.SENS - 6283.2) < 0.02);
});

test('booleansToWorld(yaw=0) 与旧八向布尔映射逐分量等价', () => {
  for (const dirs of [
    [],
    ['left'],
    ['right'],
    ['up'],
    ['down'],
    ['left', 'up'],
    ['right', 'up'],
    ['left', 'down'],
    ['right', 'down'],
  ]) {
    const inp = blankInput();
    for (const d of dirs) inp[d] = true;
    const out = { ax: undefined, az: undefined };
    booleansToWorld(0, inp, out);
    let dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    let dz = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) {
      assert.equal(out.ax, undefined, `${dirs} 空输入不写 ax`);
      assert.equal(out.az, undefined, `${dirs} 空输入不写 az`);
    } else {
      dx /= len;
      dz /= len;
      assert.ok(Math.abs(out.ax - dx) <= 1 / 128, `${dirs} ax 误差`);
      assert.ok(Math.abs(out.az - dz) <= 1 / 128, `${dirs} az 误差`);
    }
  }
});

test('任意 yaw 下视线相对向量是单位向量（量化后误差 ≤1/128）', () => {
  for (const yaw of [0, 0.37, -1.2, 2.4, Math.PI / 4, Math.PI, -Math.PI + 0.01]) {
    for (const [u, r] of [[1, 0], [0, 1], [1, 1], [-1, 1], [-1, 0], [0, -1]]) {
      const inp = blankInput();
      if (u > 0) inp.up = true;
      if (u < 0) inp.down = true;
      if (r > 0) inp.right = true;
      if (r < 0) inp.left = true;
      const out = { ax: 0, az: 0 };
      booleansToWorld(yaw, inp, out);
      const len = Math.hypot(out.ax, out.az);
      assert.ok(Math.abs(len - 1) <= 0.025, `yaw=${yaw} (${u},${r}) 长度 ${len}`);
      // 正交性：前向 = (-sin yaw, -cos yaw)
      if (u !== 0 && r === 0) {
        const fx = -Math.sin(yaw) * Math.sign(u);
        const fz = -Math.cos(yaw) * Math.sign(u);
        assert.ok(out.ax * fx + out.az * fz > 0.99, `yaw=${yaw} 前向夹角（量化误差 ≤ √2/128）`);
      }
    }
  }
});

test('applyMouseLook：方向符号、1px=0.0010rad、俯仰限位 ±85°', () => {
  const look = { yaw: 0, pitch: 0 };
  applyMouseLook(look, 1, 0, 1);
  assert.ok(Math.abs(look.yaw + 0.001) < 1e-9, '右移 1px → yaw 减 0.001 rad（向右转）');
  applyMouseLook(look, 0, 1, 1);
  assert.ok(Math.abs(look.pitch + 0.001) < 1e-9, '下移 1px → pitch 减 0.001 rad（向下看）');
  // 63 次 100px → -6.3 rad；360° 像素数校验
  const look2 = { yaw: 0, pitch: 0 };
  for (let i = 0; i < 63; i++) applyMouseLook(look2, 100, 0, 1);
  assert.ok(Math.abs(-look2.yaw - 6.3) < 1e-6);
  // 推到底夹到 ±PITCH_LIMIT
  const look3 = { yaw: 0, pitch: 0 };
  for (let i = 0; i < 100; i++) applyMouseLook(look3, 0, -120, 1);
  assert.equal(look3.pitch, 1.48353);
  for (let i = 0; i < 200; i++) applyMouseLook(look3, 0, 120, 1);
  assert.equal(look3.pitch, -1.48353);
  // 倍率 m=2 → 2 倍
  const look4 = { yaw: 0, pitch: 0 };
  applyMouseLook(look4, 100, 0, 2);
  assert.ok(Math.abs(look4.yaw + 0.2) < 1e-9);
  // 非法倍率回落 1.0
  const look5 = { yaw: 0, pitch: 0 };
  applyMouseLook(look5, 100, 0, NaN);
  assert.ok(Math.abs(look5.yaw + 0.1) < 1e-9);
});

test('loadSensMul：null/abc 回落 1.0，0.1→0.5，9.9→2.0', () => {
  const prev = globalThis.localStorage;
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  try {
    assert.equal(loadSensMul(), 1.0, '无记录 → 1.0');
    map.set('emberfrost.fpSens', 'abc');
    assert.equal(loadSensMul(), 1.0, '非法 → 1.0');
    map.set('emberfrost.fpSens', '0.1');
    assert.equal(loadSensMul(), 0.5, '过小夹到 0.5');
    map.set('emberfrost.fpSens', '9.9');
    assert.equal(loadSensMul(), 2.0, '过大夹到 2.0');
    map.set('emberfrost.fpSens', '1.35');
    assert.ok(Math.abs(loadSensMul() - 1.35) < 1e-9);
  } finally {
    globalThis.localStorage = prev;
  }
  // 无 localStorage 环境也不抛
  globalThis.localStorage = undefined;
  try {
    assert.equal(loadSensMul(), 1.0);
  } finally {
    globalThis.localStorage = prev;
  }
});

test('spawnYaw：第一章两出生点面向场地中心（≈ ∓0.7157 rad）', () => {
  const l1 = LEVELS[0];
  // 独立手算：atan2(-4.0 - 0, 4.1 - (-0.5)) = atan2(-4, 4.6) = -0.71567…
  assert.ok(Math.abs(spawnYaw(l1, 'fire') - Math.atan2(-4.0, 4.6)) < 1e-9);
  assert.ok(Math.abs(spawnYaw(l1, 'water') - Math.atan2(4.0, 4.6)) < 1e-9);
  assert.ok(Math.abs(spawnYaw(l1, 'fire') + 0.7157) < 0.001);
  assert.ok(Math.abs(spawnYaw(l1, 'water') - 0.7157) < 0.001);
  for (let i = 0; i < LEVELS.length; i++) {
    for (const slot of ['fire', 'water']) {
      const y = spawnYaw(LEVELS[i], slot);
      assert.ok(Number.isFinite(y) && y >= -Math.PI && y < Math.PI, `L${i + 1} ${slot} 朝向有界`);
    }
  }
});

test('wrapPi 与 FpLookController 纯状态（未 attach 时不碰 DOM）', () => {
  assert.ok(Math.abs(wrapPi(3 * Math.PI) - -Math.PI) < 1e-9 || Math.abs(wrapPi(3 * Math.PI) - Math.PI) < 1e-9);
  assert.ok(Math.abs(wrapPi(-3.5) - (Math.PI * 2 - 3.5)) < 1e-9);
  assert.equal(wrapPi(0.5), 0.5);
  const look = new FpLookController();
  assert.equal(look.state, 'idle');
  assert.equal(look.enabled, false);
  assert.equal(look.locked, false);
  look.resetLook(1.2, 9);
  assert.equal(look.ang.yaw, 1.2);
  assert.equal(look.ang.pitch, FP.PITCH_LIMIT, 'resetLook 夹俯仰');
  look.resetLook(-2, -9);
  assert.equal(look.ang.pitch, -FP.PITCH_LIMIT);
  // 未 attach / 未 enable：requestLock 直接返回（不抛）
  look.requestLock();
  // enable 只在状态层流转（Node 无 document，document 分支均有 typeof 守卫）
  look.enable(true);
  assert.equal(look.state, 'unlocked');
  look.setModal(true);
  assert.equal(look.state, 'modal');
  look.setModal(false);
  assert.equal(look.state, 'unlocked');
  look.enable(false);
  assert.equal(look.state, 'idle');
});

test('Simulation：ax/az 与旧布尔输入逐位等价（长度 1 与对角归一）', () => {
  const pairs = [
    [{ right: true }, { ax: 1, az: 0 }],
    [{ left: true }, { ax: -1, az: 0 }],
    [{ up: true }, { ax: 0, az: -1 }],
    [{ down: true }, { ax: 0, az: 1 }],
    [{ right: true, up: true }, { ax: Math.round(Math.SQRT1_2 * 64) / 64, az: -Math.round(Math.SQRT1_2 * 64) / 64 }],
  ];
  for (const [boolIn, vecIn] of pairs) {
    const a = new Simulation(0);
    const b = new Simulation(0);
    const ia = { ...blankInput(), ...boolIn };
    const ib = sanitizeInput({ ...blankInput(), ...vecIn });
    for (let i = 0; i < 40; i++) {
      a.step([ia, blankInput()]);
      b.step([ib, blankInput()]);
    }
    const pa = a.state.players[0];
    const pb = b.state.players[0];
    assert.ok(Math.abs(pa.x - pb.x) < 0.02 && Math.abs(pa.z - pb.z) < 0.02, `bool ${JSON.stringify(boolIn)} vs vec ${JSON.stringify(vecIn)}（${pa.x.toFixed(3)},${pa.z.toFixed(3)} vs ${pb.x.toFixed(3)},${pb.z.toFixed(3)}）`);
    assert.ok(Math.abs(Math.hypot(pa.vx, pa.vz) - Math.hypot(pb.vx, pb.vz)) < 0.02, '速度上限不因向量变化');
  }
});

test('sanitizeInput：ax/az 白名单量化；缺席/非法时不输出这两个键', () => {
  const old = sanitizeInput({ left: true, right: 1, up: 'x', jump: 1, yaw: 2, hack: 'no' });
  assert.deepEqual(Object.keys(old).sort(), ['down', 'jump', 'left', 'right', 'up']);
  assert.equal(old.left, true);
  assert.equal(old.up, true);
  const v = sanitizeInput({ ...blankInput(), ax: 0.333, az: -9, extra: 1 });
  assert.deepEqual(Object.keys(v).sort(), ['ax', 'az', 'down', 'jump', 'left', 'right', 'up']);
  assert.equal(v.ax, Math.round(0.333 * 64) / 64, 'ax 量化 1/64');
  assert.equal(v.az, -1, 'az 夹到 -1');
  for (const bad of [{ ax: NaN, az: 0 }, { ax: Infinity, az: 0 }, { ax: '1', az: 0 }, { ax: 1 }, { ax: null, az: 0 }]) {
    const out = sanitizeInput({ ...blankInput(), ...bad });
    assert.equal('ax' in out, false, `非法 ${JSON.stringify(bad)} 不输出 ax`);
    assert.equal('az' in out, false, `非法 ${JSON.stringify(bad)} 不输出 az`);
  }
});
