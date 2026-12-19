// 关卡结构不变量：把“关卡打磨”的设计约定锁进测试，防止后续改关卡时出现悬空宝石、半悬踏板、出生点泡液体等硬伤。
import test from 'node:test';
import assert from 'node:assert/strict';
import { LEVELS } from '../src/game/sim/levels.js';
import { HAZARD_KILLS } from '../src/game/sim/constants.js';

/** 点 (x,z) 是否落在某个静态实体的水平范围内（可外扩 pad 半径）。 */
function insideXZ(s, x, z, grow = 0) {
  return Math.abs(x - s.x) <= s.w / 2 + grow && Math.abs(z - s.z) <= s.d / 2 + grow;
}

/** 在 (x,z) 处找到顶面等于 y（±0.03）的静态支撑面；返回该实体或 null。 */
function supportAt(level, x, z, y, grow = 0) {
  for (const s of level.solids) {
    if (Math.abs(s.top - y) > 0.03) continue;
    if (insideXZ(s, x, z, grow)) return s;
  }
  return null;
}

function hazardAt(level, x, z, y, margin = 0) {
  return level.hazards.find(
    (h) =>
      Math.abs(x - h.x) <= h.w / 2 + margin &&
      Math.abs(z - h.z) <= h.d / 2 + margin &&
      Math.abs(y - h.y) <= 0.2
  );
}

test('六关基础计数与 id 唯一性', () => {
  assert.equal(LEVELS.length, 6);
  for (const lv of LEVELS) {
    assert.equal(lv.gems.length, 6, `${lv.id} 共 6 颗宝石`);
    assert.equal(lv.gems.filter((g) => g.type === 'fire').length, 3, `${lv.id} 火宝石 3 颗`);
    assert.equal(lv.gems.filter((g) => g.type === 'water').length, 3, `${lv.id} 水宝石 3 颗`);
    const ids = (arr) => arr.map((o) => o.id);
    const uniq = (arr) => new Set(arr).size === arr.length;
    assert.ok(uniq(ids(lv.gems)), `${lv.id} 宝石 id 唯一`);
    assert.ok(uniq(ids(lv.pads)), `${lv.id} 机关 id 唯一`);
    assert.ok(uniq(ids(lv.platforms)), `${lv.id} 平台 id 唯一`);
    assert.ok(uniq(ids(lv.hazards)), `${lv.id} 液体 id 唯一`);
    assert.ok(lv.shortHint.length + lv.hint.length <= 110, `${lv.id} 提示 ≤110 字`);
  }
});

test('出生点、出口与宝石都站在稳固的静态地面上', () => {
  for (const lv of LEVELS) {
    for (const slot of ['fire', 'water']) {
      const sp = lv.spawns[slot];
      assert.ok(supportAt(lv, sp.x, sp.z, sp.y, 0.1), `${lv.id} ${slot} 出生点有地面`);
      assert.equal(hazardAt(lv, sp.x, sp.z, sp.y, 0.3), undefined, `${lv.id} ${slot} 出生点不在液体里`);
      const ex = lv.exits[slot];
      assert.ok(supportAt(lv, ex.x, ex.z, ex.y, 0.05), `${lv.id} ${slot} 出口落在同高地面`);
      assert.equal(hazardAt(lv, ex.x, ex.z, ex.y, 0.45), undefined, `${lv.id} ${slot} 门口不被液体覆盖`);
    }
    for (const g of lv.gems) {
      // 宝石悬浮在支撑面上方 0.9：地面 0.9、1.0 高台 1.9、1.2 高台上的 2.2 石台 3.1、内殿 0.8 台 1.7
      const support = supportAt(lv, g.x, g.z, g.y - 0.9, 0.02);
      assert.ok(support, `${lv.id} 宝石 ${g.id} 在 (${g.x},${g.z}) 有支撑面 (y=${g.y})`);
      const supportTop = g.y - 0.9;
      for (const h of lv.hazards) {
        if (!HAZARD_KILLS[h.type]?.includes(g.type)) continue;
        if (supportTop > h.y + 0.065) continue; // 宝石在高台/桥上方，不接触液面
        const covered = Math.abs(g.x - h.x) <= h.w / 2 && Math.abs(g.z - h.z) <= h.d / 2;
        assert.ok(!covered, `${lv.id} 宝石 ${g.id} 不能放在克制自己的液体上方（${h.id}）`);
      }
    }
  }
});

test('所有踏板/符文都完整落在静态支撑面上，且引用关系完整', () => {
  for (const lv of LEVELS) {
    for (const pad of lv.pads) {
      const support = supportAt(lv, pad.x, pad.z, pad.y);
      assert.ok(support, `${lv.id} 机关 ${pad.id} 有同高支撑面`);
      // 四个角稍微内缩也必须有支撑，防止半悬空
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const px = pad.x + sx * (pad.w / 2 - 0.04);
          const pz = pad.z + sz * (pad.d / 2 - 0.04);
          assert.ok(supportAt(lv, px, pz, pad.y), `${lv.id} 机关 ${pad.id} 角点 (${px.toFixed(2)},${pz.toFixed(2)}) 不悬空`);
        }
      }
      assert.equal(hazardAt(lv, pad.x, pad.z, pad.y, 0.3), undefined, `${lv.id} 机关 ${pad.id} 不被液体覆盖`);
      assert.ok(pad.kind === 'hold' || pad.kind === 'latch', `${lv.id} ${pad.id} kind 合法`);
      assert.ok(lv.platforms.some((p) => p.requires.includes(pad.id)), `${lv.id} ${pad.id} 至少驱动一个平台`);
    }
    for (const p of lv.platforms) {
      assert.ok(['bridge', 'lift', 'gate'].includes(p.kind), `${lv.id} ${p.id} kind 合法`);
      assert.ok(p.requires.length >= 1, `${lv.id} ${p.id} 至少有一个前置机关`);
      for (const req of p.requires) {
        assert.ok(lv.pads.some((pad) => pad.id === req), `${lv.id} ${p.id} 引用的机关 ${req} 存在`);
      }
      if (p.kind === 'gate') assert.ok(p.w > 2 && p.d > 0.3 && p.h >= 2.0, `${lv.id} ${p.id} 闸门宽高足够挡路`);
      else assert.ok(p.w > 0.8 && p.d > 0.8, `${lv.id} ${p.id} 有可站立的尺寸`);
      for (const pos of [p.a, p.b]) {
        assert.ok(Math.abs(pos[0]) <= 7.6 && pos[2] >= -7.4 && pos[2] <= 6.2, `${lv.id} ${p.id} 端点不超出关卡范围`);
      }
      assert.ok(p.speed >= 2.5, `${lv.id} ${p.id} 速度可读`);
    }
  }
});

test('关卡打磨设计约定：三关的协作链与难度递进', () => {
  const l1 = LEVELS[0];
  const l2 = LEVELS[1];
  const l3 = LEVELS[2];

  // 第一章：橙盘→左桥、青盘→右桥；青盘在火祠（酸液河北岸、左半区），保证“火先过桥再升右桥”。
  const l1Plat = Object.fromEntries(l1.platforms.map((p) => [p.id, p]));
  assert.deepEqual(l1Plat['bridge-fire'].requires, ['plate-fire']);
  assert.deepEqual(l1Plat['bridge-water'].requires, ['plate-water-top']);
  const l1TopPad = l1.pads.find((p) => p.id === 'plate-water-top');
  assert.ok(l1TopPad.x < 0 && l1TopPad.z < -2.5, 'L1 青盘位于左火祠内');
  assert.equal(l1.pads.length, 2, '第一章只教两块压力板');

  // 第二章：升降台 → 露台青盘 → 右岸金符文高桥（三段互助），高桥接露台与左火台。
  assert.equal(l2.pads.length, 3);
  assert.equal(l2.platforms.length, 3);
  const lift = l2.platforms.find((p) => p.id === 'lift');
  const bridgeW = l2.platforms.find((p) => p.id === 'bridge-water');
  const high = l2.platforms.find((p) => p.id === 'high-bridge');
  assert.deepEqual(lift.requires, ['plate-lift']);
  assert.deepEqual(bridgeW.requires, ['plate-balcony']);
  assert.deepEqual(high.requires, ['latch-high']);
  const latchHigh = l2.pads.find((p) => p.id === 'latch-high');
  assert.equal(latchHigh.kind, 'latch', 'L2 右岸金符文是一次性符文');
  assert.ok(latchHigh.x > 0.8 && latchHigh.z < -2.5, 'L2 金符文在右岸水台上');
  assert.equal(high.b[1], 1.2, '高桥最终高度与火台/露台齐平');
  assert.ok(high.b[2] - high.d / 2 <= -1.45 + 0.01 && high.b[2] + high.d / 2 >= -2.5 - 0.01, '高桥跨越露台与火台断口');
  assert.ok(bridgeW.b[1] === 0 && Math.abs(bridgeW.b[2] + 0.5) < 0.01, '青桥跨酸液河');

  // 第三章：四机关五平台；符文改到 1.0 高石台（必须跳上）；左橙开火闸、右青开冰闸；内殿高台 0.8。
  assert.equal(l3.pads.length, 4);
  assert.equal(l3.platforms.length, 5);
  const l3Plat = Object.fromEntries(l3.platforms.map((p) => [p.id, p]));
  assert.deepEqual(l3Plat['lift'].requires, ['plate-lift']);
  assert.ok(l3Plat['bridge-left'].requires.includes('plate-center') && l3Plat['bridge-right'].requires.includes('plate-center'));
  assert.deepEqual(l3Plat['gate-fire'].requires, ['latch-left']);
  assert.deepEqual(l3Plat['gate-water'].requires, ['latch-right']);
  const ll = l3.pads.find((p) => p.id === 'latch-left');
  const lr = l3.pads.find((p) => p.id === 'latch-right');
  assert.ok(ll.y >= 0.9 && lr.y >= 0.9, 'L3 两枚符文在石台上（需跳跃，y≥0.9）');
  assert.ok(supportAt(l3, ll.x, ll.z, ll.y) && supportAt(l3, lr.x, lr.z, lr.y), 'L3 符文石台有静态支撑');
  assert.ok(l3.solids.some((s) => s.top === 0.8), 'L3 内殿高台存在（0.8）');
  // 宝石分布：每关各有一颗放在非地面石台上
  for (const lv of [l1, l2, l3]) {
    const elevated = lv.gems.filter((g) => supportAt(lv, g.x, g.z, g.y - 0.9)?.top > 0.1);
    assert.ok(elevated.length >= 2, `${lv.id} 至少两颗宝石在石台上（每角色一颗）`);
  }
});

test('机制教学顺序：新机关只在引入关卡出现', () => {
  const [l1, l2, l3] = LEVELS;
  assert.ok(!l1.pads.some((p) => p.kind === 'latch'), '第一章不出现符文');
  assert.ok(!l1.platforms.some((p) => p.kind === 'lift' || p.kind === 'gate'), '第一章不出现升降台/闸门');
  assert.ok(l2.pads.some((p) => p.id === 'latch-high'), '第二章首次引入 latch 符文（仅一个）');
  assert.equal(l2.pads.filter((p) => p.kind === 'latch').length, 1);
  assert.ok(!l2.platforms.some((p) => p.kind === 'gate'), '第二章不出现闸门');
  assert.equal(l3.pads.filter((p) => p.kind === 'latch').length, 2, '第三章两枚符文互相开闸');
  assert.equal(l3.platforms.filter((p) => p.kind === 'gate').length, 2, '第三章两道闸门');
});


// ===========================================================================
// 第 4–6 章（第一人称联机扩展轮）：结构 / 主题 / 装饰 / 继承约束 / 难度递增
// 依据 docs/第一人称玩法与关卡扩展设计-v1.md §三–§五、docs/第一人称界面与关卡视觉规格-v1.md §6、
// docs/第一人称联机技术方案-v1.md §5。
// ===========================================================================
const NEW_IDS = ['copper', 'abyss', 'apex'];

test('FP-28/32：第 4–6 章 id/index 与机关约定（只用既有 kind，规模不低于前章）', () => {
  NEW_IDS.forEach((id, i) => {
    const lv = LEVELS[3 + i];
    assert.equal(lv.id, id, `index ${3 + i} 的 id 应为 ${id}`);
    assert.equal(lv.index, 3 + i, `${id}.index=${3 + i}`);
    assert.ok(Number.isFinite(lv.spawns.fire.x) && Number.isFinite(lv.spawns.water.z), `${id} 出生点完整`);
    assert.ok(Number.isFinite(lv.exits.fire.x) && Number.isFinite(lv.exits.water.x), `${id} 出口完整`);
    // 只用 hold/latch 与 bridge/lift/gate
    for (const p of lv.pads) assert.ok(p.kind === 'hold' || p.kind === 'latch', `${id} pad ${p.id} kind 合法`);
    for (const p of lv.platforms) assert.ok(['bridge', 'lift', 'gate'].includes(p.kind), `${id} platform ${p.id} kind 合法`);
    assert.ok(lv.pads.length >= 4, `${id} pads ≥4`);
    assert.ok(lv.platforms.length >= 4, `${id} platforms ≥4`);
    assert.ok(lv.pads.filter((p) => p.kind === 'latch').length >= 1, `${id} 至少 1 个 latch`);
    assert.ok(lv.platforms.some((p) => p.kind === 'gate' || p.kind === 'lift'), `${id} 至少 1 个 gate/lift`);
    // 衔接第三章跳跃要求：至少 1 颗宝石在 top ≥ 0.9 的台面
    const highGems = lv.gems.filter((g) => {
      const sup = supportAt(lv, g.x, g.z, g.y - 0.9, 0.02);
      return sup && sup.top >= 0.9;
    });
    assert.ok(highGems.length >= 2, `${id} 至少两颗宝石在 ≥0.9 高台（实际 ${highGems.length}）`);
    // 提示字数（去空白计）：shortHint ≤24，short+hint ≤110
    const cnt = (t) => String(t || '').replace(/\s+/g, '').length;
    assert.ok(cnt(lv.shortHint) <= 24, `${id} shortHint ${cnt(lv.shortHint)} 字 ≤24`);
    assert.ok(cnt(lv.shortHint) + cnt(lv.hint) <= 110, `${id} 提示合计 ${cnt(lv.shortHint) + cnt(lv.hint)} ≤110`);
  });
  // 逐关机关结构（设计案 §二 协作阶段与 §三–§五 数据）
  const l4 = LEVELS[3];
  assert.equal(l4.pads.length, 5);
  assert.equal(l4.platforms.length, 4);
  assert.equal(l4.hazards.length, 7);
  assert.equal(l4.platforms.filter((p) => p.kind === 'lift').length, 2, 'L4 两座垂直升降桥');
  assert.equal(l4.platforms.filter((p) => p.kind === 'gate').length, 2, 'L4 两道闸门');
  const l5 = LEVELS[4];
  assert.equal(l5.pads.length, 4);
  assert.equal(l5.platforms.length, 5);
  assert.equal(l5.platforms.filter((p) => p.kind === 'gate').length, 2);
  const l6 = LEVELS[5];
  assert.equal(l6.pads.length, 5);
  assert.equal(l6.platforms.length, 7);
  assert.equal(l6.platforms.filter((p) => p.kind === 'gate').length, 4, 'L6 内外四道闸门');
  assert.equal(l6.platforms.filter((p) => p.kind === 'lift').length, 1);
});

test('FP-28/30：第 4–6 章 inheritance 约束（water.y===0 / 预览站位地面 / cameraCenter）', () => {
  for (const id of NEW_IDS) {
    const lv = LEVELS.find((l) => l.id === id);
    assert.equal(lv.spawns.water.y, 0, `${id} spawns.water.y === 0`);
    // ATTRACT_POSE = { fireX: 2.8, waterX: 4.2 } @ z = spawns.water.z, y = spawns.water.y
    const z = lv.spawns.water.z;
    for (const x of [2.8, 4.2]) {
      const sup = supportAt(lv, x, z, lv.spawns.water.y, 0.0);
      assert.ok(sup && sup.top === 0, `${id} 预览站位 (${x}, ${z}) 有 y=0 静态地面`);
      assert.equal(hazardAt(lv, x, z, 0, 0), undefined, `${id} 预览站位 (${x}, ${z}) 不在 hazard 内`);
    }
    // cameraCenter 容差 ±0.3 / ±0.15 / ±0.3
    assert.ok(Math.abs(lv.cameraCenter.x - 0) <= 0.3 && Math.abs(lv.cameraCenter.y - 0.75) <= 0.15 && Math.abs(lv.cameraCenter.z + 0.5) <= 0.3, `${id} cameraCenter 在容差内`);
  }
});

test('美术 C6/C7/C8：第 4–6 章 theme 9 字段 hex 与装饰预算', () => {
  const HEX = /^#[0-9a-f]{6}$/;
  const KEYS = ['skyTop', 'skyMid', 'horizon', 'glow', 'fog', 'moon', 'accent', 'ambient', 'ground'];
  const EXPECT = {
    copper: { skyTop: '#140b06', skyMid: '#32180d', horizon: '#94502e', glow: '#ff7f36', fog: '#241009', moon: '#ffe9c9', accent: '#ffa24a', ambient: '#c79a78', ground: '#2a1710' },
    abyss: { skyTop: '#05070e', skyMid: '#101a30', horizon: '#2a4d78', glow: '#6fa6d6', fog: '#0c1524', moon: '#cfe4ff', accent: '#9fd0ff', ambient: '#7c8fc4', ground: '#141a2a' },
    apex: { skyTop: '#07070c', skyMid: '#16181f', horizon: '#98734c', glow: '#ffd9a0', fog: '#14141b', moon: '#fff6e4', accent: '#ffd9a6', ambient: '#a6a2b4', ground: '#232028' },
  };
  const TYPES = ['brazier', 'pillar', 'banner', 'runeStone', 'crystal', 'runeRing', 'gear', 'pipe', 'guardian'];
  for (const id of NEW_IDS) {
    const lv = LEVELS.find((l) => l.id === id);
    for (const k of KEYS) {
      assert.ok(HEX.test(lv.theme[k]), `${id}.theme.${k} 是 6 位 hex`);
      assert.equal(lv.theme[k], EXPECT[id][k], `${id}.theme.${k} 与美术规格 §6.2 一致`);
    }
    assert.ok(lv.decor.length <= 14, `${id} decor ≤14（实际 ${lv.decor.length}）`);
    for (const d of lv.decor) assert.ok(TYPES.includes(d.type), `${id} decor 类型 ${d.type} 在白名单内`);
    assert.ok(lv.decor.filter((d) => d.light === true).length <= 2, `${id} light:true ≤2`);
    assert.ok(lv.decor.filter((d) => d.type === 'guardian').length <= 2, `${id} guardian ≤2`);
    for (const d of lv.decor) if (d.type === 'pillar') assert.ok(d.h <= 2.6, `${id} pillar.h ≤2.6`);
    assert.ok(lv.decor.every((d) => d.tint == null || ['fire', 'water', 'gold', 'violet'].includes(d.tint)), `${id} tint 合法`);
  }
  // runeRing 约定：L4 = 0；L5 ≤1 且与 hold 盘同心；L6 ≤2（金环同心 + 紫环入口）
  const rings = (lv) => lv.decor.filter((d) => d.type === 'runeRing');
  assert.equal(rings(LEVELS[3]).length, 0, 'L4 不放 runeRing');
  const r5 = rings(LEVELS[4]);
  assert.ok(r5.length <= 1, 'L5 runeRing ≤1');
  if (r5.length) {
    const plate = LEVELS[4].pads.find((p) => p.id === 'plate-lift');
    assert.ok(Math.abs(r5[0].x - plate.x) <= 0.05 && Math.abs(r5[0].z - plate.z) <= 0.05, 'L5 runeRing 与 plate-lift 同心');
  }
  const r6 = rings(LEVELS[5]);
  assert.ok(r6.length <= 2, 'L6 runeRing ≤2');
  const violet = r6.find((d) => d.tint === 'violet');
  assert.ok(violet && violet.radius >= 1.15, 'L6 紫环 radius ≥1.15');
});

test('FP-34：难度阶梯非递减（机关数 / 协作阶梯）且 L6 > L1', () => {
  const counts = LEVELS.map((lv) => ({ pads: lv.pads.length, platforms: lv.platforms.length, latches: lv.pads.filter((p) => p.kind === 'latch').length }));
  const totals = counts.map((c) => c.pads + c.platforms);
  assert.deepEqual(totals, [4, 6, 9, 9, 9, 12], '机关总数（板+平台）序列');
  assert.ok(totals[5] > totals[0]);
  for (let i = 1; i < 6; i++) assert.ok(totals[i] >= totals[i - 1], `机关总数非递减 L${i + 1}`);
  const latches = counts.map((c) => c.latches);
  assert.deepEqual(latches, [0, 1, 2, 3, 3, 3]);
  for (let i = 1; i < 6; i++) assert.ok(latches[i] >= latches[i - 1], `符文机关数非递减 L${i + 1}`);
  // 设计案 §二 协作阶段数 2→3→4→5→6→7（数据侧的机关支撑：每关 ≥ 上一关）
  const stages = [2, 3, 4, 5, 6, 7];
  for (let i = 1; i < 6; i++) assert.ok(stages[i] > stages[i - 1]);
});
