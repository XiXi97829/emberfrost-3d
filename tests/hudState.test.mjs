// HUD 派生纯函数与结算记录的单元测试（不依赖浏览器 / 引擎）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/game/sim/levels.js';
import { Simulation } from '../src/game/sim/Simulation.js';
import {
  deriveTrapped,
  deriveRescued,
  isHoldPadThreat,
  deriveStatusChips,
  deriveBestSub,
  firstAction,
  padUnderPlayer,
  isInExit,
  formatTime,
} from '../src/game/hudState.js';
import { recordResult, starsForDeaths } from '../src/game/progress.js';

// 内存版 localStorage（Node 无 DOM）
function makeStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

test('GD-02 被困判定：桥沉底时判定为被困，托回液面后解除', () => {
  const level = LEVELS[0];
  const state = new Simulation(0).state;
  // 火男孩站在桥面（bridge-fire，index 0），桥沉到底 t=0，顶面 y=-1.15
  const p = state.players[0];
  p.x = -3.5;
  p.y = -1.15;
  p.z = -0.5;
  p.alive = true;
  p.grounded = true;
  p.groundId = 'bridge-fire';
  assert.deepEqual(deriveTrapped(state, level), [true, false], '沉底 → 被困');
  // 托回液面（y=0）→ 不再被困
  p.y = 0;
  assert.deepEqual(deriveTrapped(state, level), [false, false], '回到液面 → 解除');
  // 站着不动（无 groundId）不算被困
  p.y = -1.15;
  p.groundId = null;
  assert.deepEqual(deriveTrapped(state, level), [false, false], '没有站在平台上不算被困');
});

test('GD-02 获救上升沿：先前被困、现在存活且回到液面附近', () => {
  const level = LEVELS[0];
  const state = new Simulation(0).state;
  const p = state.players[0];
  p.x = -3.5;
  p.y = 0;
  p.z = -0.5;
  p.alive = true;
  p.grounded = true;
  p.groundId = 'bridge-fire';
  const was = [true, false];
  const now = deriveTrapped(state, level);
  assert.deepEqual(deriveRescued(state, level, was, now), [true, false], '被托回液面 → 获救');
  // 仍然沉底 → 没有获救
  p.y = -1.15;
  const still = deriveTrapped(state, level);
  assert.deepEqual(deriveRescued(state, level, was, still), [false, false]);
  // 死亡不算获救
  p.y = 0;
  p.alive = false;
  assert.deepEqual(deriveRescued(state, level, was, now), [false, false]);
});

test('GD-02① 松手预警判据：hold 板松开且其驱动平台上有人', () => {
  const level = LEVELS[0];
  const state = new Simulation(0).state;
  state.triggers['plate-fire'] = false;
  assert.equal(isHoldPadThreat(state, level, 'plate-fire'), false, '桥上无人不预警');
  const p = state.players[0];
  p.alive = true;
  p.grounded = true;
  p.groundId = 'bridge-fire';
  assert.equal(isHoldPadThreat(state, level, 'plate-fire'), true, '桥上有人 → 预警');
  assert.equal(isHoldPadThreat(state, level, 'plate-water-top'), false, '另一块板不受影响');
  p.groundId = null;
  assert.equal(isHoldPadThreat(state, level, 'plate-fire'), false, '离开平台 → 不预警');
});

test('GD-03 状态胶囊栏：机关段 / 队友段 / 本地段全部从 state 派生', () => {
  const level = LEVELS[0];
  const state = new Simulation(0).state;
  let res = deriveStatusChips(state, level, { mode: 'local' });
  assert.equal(res.visible, false, '开局空手时整条隐藏');
  state.triggers['plate-fire'] = true;
  state.platforms[0].t = 0.5;
  res = deriveStatusChips(state, level, { mode: 'local' });
  assert.equal(res.visible, true);
  assert.match(res.chips[0].label, /橙盘 → 左桥 升起中/);
  state.platforms[0].t = 1;
  res = deriveStatusChips(state, level, { mode: 'local' });
  assert.match(res.chips[0].label, /已升起/);

  // 联机：队友优先级 被困 > 阵亡 > 按住机关 > 已就位 > 移动/待机
  const s2 = new Simulation(0).state;
  let on = deriveStatusChips(s2, level, { mode: 'online', ownSlot: 'fire' });
  assert.equal(on.visible, true, '联机时队友芯片常驻');
  assert.match(on.chips[0].label, /冰女孩 · 待机/);
  assert.equal(on.chips[0].on, false, '待机为空心');
  const mate = s2.players[1];
  mate.vx = 3;
  on = deriveStatusChips(s2, level, { mode: 'online', ownSlot: 'fire' });
  assert.match(on.chips[0].label, /冰女孩 · 移动中/);
  mate.vx = 0;
  // 按住机关
  const pad = level.pads.find((p) => p.id === 'plate-fire');
  Object.assign(mate, { x: pad.x, y: pad.y, z: pad.z, grounded: true, groundId: null });
  on = deriveStatusChips(s2, level, { mode: 'online', ownSlot: 'fire' });
  assert.match(on.chips[0].label, /冰女孩 · 按住【橙盘】/);
  assert.equal(on.chips[0].on, true, '按住机关为实心');
  // 阵亡优先于按住
  Object.assign(mate, { alive: false, respawnTimer: 0.9 });
  on = deriveStatusChips(s2, level, { mode: 'online', ownSlot: 'fire' });
  assert.match(on.chips[0].label, /冰女孩 · 阵亡，0\.9s 后复活/);
  // 被困优先于阵亡
  Object.assign(mate, { alive: true, x: -3.5, y: -1.15, z: -0.5, grounded: true, groundId: 'bridge-fire' });
  on = deriveStatusChips(s2, level, { mode: 'online', ownSlot: 'fire' });
  assert.match(on.chips[0].label, /冰女孩 · 被困水底/);
  // 已就位
  Object.assign(mate, { x: level.exits.water.x, y: 0, z: level.exits.water.z, grounded: true, groundId: null });
  on = deriveStatusChips(s2, level, { mode: 'online', ownSlot: 'fire' });
  assert.match(on.chips[0].label, /冰女孩 · 已就位，等你/);
  // 自己就位、队友未就位 → 自己 HUD 出现"你已就位，等队友"
  const me = s2.players[0];
  Object.assign(me, { x: level.exits.fire.x, y: 0, z: level.exits.fire.z, grounded: true });
  Object.assign(mate, { x: 0, y: 0, z: 4, grounded: true, groundId: null });
  on = deriveStatusChips(s2, level, { mode: 'online', ownSlot: 'fire' });
  assert.ok(on.chips.some((c) => c.label === '你已就位，等队友'), '单人已就位提示');
});

test('GD-04 首次动作条：六关文案 ≤24 字且高亮的板存在', () => {
  LEVELS.forEach((lv, i) => {
    const act = firstAction(i);
    assert.ok(act.text.length <= 24, `L${i + 1} 动作条 ≤24 字（实际 ${act.text.length}）`);
    assert.ok(lv.pads.some((p) => p.id === act.padId), `L${i + 1} 高亮的板 ${act.padId} 存在`);
  });
});

test('GD-07 提示文案：≤2 行预算（shortHint + hint ≤110 字）且无旧颜色词', () => {
  for (const lv of LEVELS) {
    const total = (lv.shortHint || '').length + (lv.hint || '').length;
    assert.ok(total <= 110, `${lv.id} 文案 ${total} 字 ≤110`);
    assert.ok(!/红桥|蓝桥|蓝色机关|蓝色压力板|红色/.test(lv.hint + lv.shortHint), `${lv.id} 无旧叫法`);
  }
  // 颜色词与关卡色值一一对应（允许金在 L3 出现两次，用位置词区分）
  const expect = [
    ['橙', '青'],
    ['金', '青'],
    ['金', '橙', '青'],
    ['金', '青', '橙'], // 第 4 章：金盘/青符/橙符/金符
    ['金'], // 第 5 章文案只提金盘/金符（青/橙写在 HUD pad 标签）
    ['金'], // 第 6 章同上
  ];
  LEVELS.forEach((lv, i) => {
    const text = lv.hint + lv.shortHint;
    for (const c of expect[i]) assert.ok(text.includes(c), `L${i + 1} 提到 ${c}`);
  });
});

test('QA-13 章节 pill 副文案：有纪录显示 最佳 mm:ss · ★★☆，无纪录返回 null', () => {
  assert.equal(deriveBestSub(null), null);
  assert.equal(deriveBestSub({ bestTime: 72, bestDeaths: 1 }), '最佳 01:12 · ★★☆');
  assert.equal(deriveBestSub({ bestTime: 5, bestDeaths: 0 }), '最佳 00:05 · ★★★');
  assert.equal(deriveBestSub({ bestTime: 100, bestDeaths: 4 }), '最佳 01:40 · ★☆☆');
  assert.equal(formatTime(61.9), '01:01');
  assert.equal(starsForDeaths(0), 3);
  assert.equal(starsForDeaths(2), 2);
  assert.equal(starsForDeaths(3), 1);
});

test('GD-05 recordResult：用时新低 / 失误新低两个布尔各自独立', () => {
  const prev = globalThis.localStorage;
  globalThis.localStorage = makeStorage();
  try {
    const first = recordResult('unit-test', { time: 30, deaths: 1 });
    assert.equal(first.isNewTimeBest, true, '首次通关算用时新低');
    assert.equal(first.isNewDeathsBest, true, '首次通关算失误新低');
    assert.equal(first.isNewBest, true, 'isNewBest 兼容旧语义');
    // 更慢但失误更少 → 只亮失误新低
    const second = recordResult('unit-test', { time: 40, deaths: 0 });
    assert.equal(second.isNewTimeBest, false, '用时更慢不算用时新低');
    assert.equal(second.isNewDeathsBest, true, '失误更少 → 失误新低');
    assert.equal(second.best.bestTime, 30, '最佳用时保持');
    assert.equal(second.best.bestDeaths, 0, '最佳失误更新');
    assert.equal(second.best.plays, 2, '游玩次数累加');
    // 更快但失误更多 → 只亮用时新低
    const third = recordResult('unit-test', { time: 20, deaths: 2 });
    assert.equal(third.isNewTimeBest, true);
    assert.equal(third.isNewDeathsBest, false);
    assert.equal(third.best.bestTime, 20);
    assert.equal(third.best.bestDeaths, 0);
    // 都更差 → 都不亮
    const fourth = recordResult('unit-test', { time: 50, deaths: 3 });
    assert.equal(fourth.isNewTimeBest, false);
    assert.equal(fourth.isNewDeathsBest, false);
    // 结构不变
    assert.deepEqual(Object.keys(fourth.best).sort(), ['bestDeaths', 'bestTime', 'plays']);
  } finally {
    globalThis.localStorage = prev;
  }
});

test('辅助判据：padUnderPlayer / isInExit', () => {
  const level = LEVELS[0];
  const st = new Simulation(0).state;
  const p = st.players[0];
  const pad = level.pads[0];
  Object.assign(p, { x: pad.x, y: pad.y, z: pad.z, grounded: true, groundId: null, alive: true });
  assert.equal(padUnderPlayer(p, level)?.id, 'plate-fire');
  Object.assign(p, { x: level.exits.fire.x, y: 0, z: level.exits.fire.z, grounded: true });
  assert.equal(isInExit(p, level.exits.fire), true);
  assert.equal(isInExit(p, level.exits.water), false);
});
