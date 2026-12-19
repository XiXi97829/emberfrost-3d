// 三个手工关卡（关卡打磨版）。坐标约定：x 向右为正，z 向屏幕下方为正（上方为负），y 向上。
// 所有实体都是轴对齐包围盒（AABB），便于共享模拟与权威服务器复用。
//
// 关卡设计记号：
// - 同一关最多 3 颗宝石/角色：一颗在己方元素池（教学免疫），一颗在高台石台（练习跳跃），一颗在关键路线/内殿（检验协作）。
// - 机关 id 保持稳定（plate-fire / plate-water-top / plate-lift / plate-balcony / latch-*），
//   hudState.js 的动作条、状态胶囊与测试都按 id 对应。

function floorRect(xMin, xMax, zMin, zMax, opts = {}) {
  const { top = 0, thickness = 2.2, style = 'sand' } = opts;
  return {
    x: (xMin + xMax) / 2,
    z: (zMin + zMax) / 2,
    w: xMax - xMin,
    d: zMax - zMin,
    top,
    bottom: top - thickness,
    style,
  };
}

function floorBlock(x, z, w, d, bottom, top, style = 'stone') {
  return { x, z, w, d, top, bottom, style };
}

function makeGems(list) {
  const gems = [];
  for (const type of ['fire', 'water']) {
    (list[type] || []).forEach(([x, z, y], idx) => {
      gems.push({ id: `${type}-${idx}`, type, x, z, y });
    });
  }
  return gems;
}

function makeLevel(def) {
  return {
    ...def,
    width: 15,
    depth: 12,
    killY: -6.5,
    ...def.geometry,
    gems: makeGems(def.gemPositions),
  };
}

export const LEVELS = [
  // =========================================================================
  // 第一章 · 余烬前庭
  // 山门双翼前庭 → 酸液河双桥 → 左火祠/右水祠（各带高台石台与一口克制池）→ 双门
  // 三段协作：冰踩橙盘升左桥 → 火过桥踩左祠青盘升右桥 → 冰过桥；各自取宝进门。
  // =========================================================================
  makeLevel({
    id: 'vestibule',
    index: 0,
    chapter: '第一章',
    name: '余烬前庭',
    subtitle: '在酸液河与双祠之间，学会把后背交给同伴',
    shortHint: '冰女孩踩橙盘升左桥 · 左祠青盘升右桥',
    hint: '火男孩过左桥，在左祠踩青盘升右桥；各取三颗宝石（含石台）后同时进门。',
    theme: {
      skyTop: '#060a22',
      skyMid: '#22164c',
      horizon: '#733b78',
      glow: '#e06a42',
      fog: '#1c143c',
      moon: '#ffd9a8',
      accent: '#ffb066',
      ambient: '#7f86d8',
      ground: '#2a1a34',
    },
    spawns: {
      fire: { x: -4.0, y: 0, z: 4.1, faceX: 0, faceZ: 1 },
      water: { x: 4.0, y: 0, z: 4.1, faceX: 0, faceZ: 1 },
    },
    cameraCenter: { x: 0, y: 0.75, z: -0.5 },
    geometry: {
      solids: [
        // 前庭：中央主台 + 左右双翼（熔岩翼 / 寒水翼）
        floorRect(-4.6, 4.6, 1.5, 5.5, { top: 0, thickness: 2.2, style: 'sand' }),
        floorRect(-6.7, -4.4, 2.6, 5.5, { top: 0, thickness: 2.2, style: 'ember' }),
        floorRect(4.4, 6.7, 2.6, 5.5, { top: 0, thickness: 2.2, style: 'frost' }),
        // 对岸：左火祠 / 右水祠，中间留出 1.9 宽的天井供浮空方尖碑悬立
        floorRect(-6.7, -0.95, -6.5, -2.5, { top: 0, thickness: 2.6, style: 'ember' }),
        floorRect(0.95, 6.7, -6.5, -2.5, { top: 0, thickness: 2.6, style: 'frost' }),
        // 两祠各一座石台（top 1.0，宝石在台上，需跳跃领取）
        floorBlock(-5.5, -5.75, 1.5, 1.2, 0, 1.0, 'sanctum'),
        floorBlock(5.5, -5.75, 1.5, 1.2, 0, 1.0, 'sanctum'),
        // 中央浮空方尖碑（悬在双祠之间的天井里，up 3.4 / bottom -1.3）
        floorBlock(0, -5.75, 1.45, 1.1, -1.3, 3.4, 'obelisk'),
      ],
      hazards: [
        { id: 'acid-river', type: 'acid', x: 0, z: -0.5, w: 13.4, d: 4.0, y: 0, deep: true, bedY: -1.75 },
        { id: 'lava-pool', type: 'lava', x: -5.5, z: 4.45, w: 1.6, d: 1.3, y: 0 },
        { id: 'water-pool', type: 'water', x: 5.5, z: 4.45, w: 1.6, d: 1.3, y: 0 },
        // 克制池：火祠里的寒水（火男孩需绕开）、水祠里的熔岩（冰女孩需绕开）
        { id: 'fire-chapel-pool', type: 'water', x: -5.2, z: -4.15, w: 1.6, d: 1.2, y: 0 },
        { id: 'water-chapel-pool', type: 'lava', x: 5.2, z: -4.15, w: 1.6, d: 1.2, y: 0 },
      ],
      pads: [
        { id: 'plate-fire', kind: 'hold', x: -1.7, z: 3.2, y: 0, w: 1.4, d: 1.4, color: '#ff9b4a' },
        { id: 'plate-water-top', kind: 'hold', x: -1.7, z: -3.5, y: 0, w: 1.4, d: 1.4, color: '#5fd8ff' },
      ],
      platforms: [
        {
          id: 'bridge-fire',
          kind: 'bridge',
          a: [-3.6, -1.15, -0.5],
          b: [-3.6, 0.0, -0.5],
          w: 2.0,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['plate-fire'],
          color: '#ff9b4a',
        },
        {
          id: 'bridge-water',
          kind: 'bridge',
          a: [3.6, -1.15, -0.5],
          b: [3.6, 0.0, -0.5],
          w: 2.0,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['plate-water-top'],
          color: '#5fd8ff',
        },
      ],
      exits: {
        fire: { x: -3.2, z: -5.05, y: 0 },
        water: { x: 3.2, z: -5.05, y: 0 },
      },
      decor: [
        { type: 'brazier', x: -2.05, z: -6.1, y: 0, tint: 'fire', light: true },
        { type: 'brazier', x: 2.05, z: -6.1, y: 0, tint: 'water', light: true },
        // 桥头与祠角的立柱
        { type: 'pillar', x: -4.32, z: 1.95, y: 0, style: 'sanctum', h: 2.2, tint: 'fire' },
        { type: 'pillar', x: 4.32, z: 1.95, y: 0, style: 'sanctum', h: 2.2, tint: 'water' },
        { type: 'pillar', x: -6.2, z: -2.95, y: 0, style: 'ember', h: 2.4, tint: 'fire' },
        { type: 'pillar', x: 6.2, z: -2.95, y: 0, style: 'frost', h: 2.4, tint: 'water' },
        // 出生点符文石碑
        { type: 'runeStone', x: -4.2, z: 5.05, y: 0, tint: 'fire', rot: 0 },
        { type: 'runeStone', x: 4.2, z: 5.05, y: 0, tint: 'water', rot: 0 },
        // 两祠后墙的短幡
        { type: 'banner', x: -1.35, z: -6.32, y: 0, tint: 'fire', h: 1.05, rot: 0 },
        { type: 'banner', x: 1.35, z: -6.32, y: 0, tint: 'water', h: 1.05, rot: 0 },
      ],
    },
    gemPositions: {
      fire: [
        [-5.5, 4.45, 0.9],
        [-5.5, -5.75, 1.9],
        [-1.9, -5.2, 0.9],
      ],
      water: [
        [5.5, 4.45, 0.9],
        [5.5, -5.75, 1.9],
        [1.9, -5.2, 0.9],
      ],
    },
  }),

  // =========================================================================
  // 第二章 · 熔流工坊
  // 左侧升降台 → 露台 → 露台青盘放右桥（冰过桥）→ 右岸金符文升“高桥”（火从露台登高台）
  // 三段互助，两个错层石台宝石，右岸熔岩池与火台寒水池作为绕行/跳跃考验。
  // =========================================================================
  makeLevel({
    id: 'aqueduct',
    index: 1,
    chapter: '第二章',
    name: '熔流工坊',
    subtitle: '升降台、青桥与右岸的金色符文',
    shortHint: '金盘升升降台 · 青盘放青桥 · 右岸金符文升高桥',
    hint: '冰女孩踩金盘送火男孩上露台，火踩青盘放青桥；冰过桥踩金符文升高桥后各自取宝离开。',
    theme: {
      skyTop: '#031a24',
      skyMid: '#0c3a4a',
      horizon: '#1f7a86',
      glow: '#f0a05a',
      fog: '#0d2137',
      moon: '#b6e9ff',
      accent: '#ffc06a',
      ambient: '#6f9bd8',
      ground: '#162236',
    },
    spawns: {
      fire: { x: -3.8, y: 0, z: 4.0, faceX: 0, faceZ: 1 },
      water: { x: 4.0, y: 0, z: 4.5, faceX: 0, faceZ: 1 },
    },
    cameraCenter: { x: 0, y: 0.95, z: -0.5 },
    geometry: {
      solids: [
        // 底层大厅
        floorRect(-6.5, 6.5, 1.5, 5.5, { top: 0, thickness: 2.2, style: 'sand' }),
        // 右岸水台（低位 y=0）
        floorRect(0.8, 6.5, -6.5, -2.5, { top: 0, thickness: 2.6, style: 'frost' }),
        // 左岸火台（高位 y=1.2），中间留出 3.2 宽的断口，左岸前缘只到 x=-2.4
        floorRect(-6.5, -2.4, -6.5, -2.5, { top: 1.2, thickness: 3.4, style: 'ember' }),
        // 露台（升降台顶部落脚点，与火台之间由“高桥”跨越）
        floorBlock(-4.2, -0.55, 2.4, 1.8, 0.8, 1.2, 'balcony'),
        // 两座高台石台（宝石在台上，需跳跃）
        floorBlock(-5.75, -5.55, 1.5, 1.3, 1.2, 2.2, 'sanctum'),
        floorBlock(1.75, -5.55, 1.4, 1.2, 0, 1.0, 'sanctum'),
      ],
      hazards: [
        { id: 'acid-river', type: 'acid', x: 0, z: -0.5, w: 13, d: 4.0, y: 0, deep: true, bedY: -1.75 },
        { id: 'lava-pool', type: 'lava', x: -5.3, z: 4.6, w: 1.5, d: 1.2, y: 0 },
        { id: 'water-pool', type: 'water', x: 5.3, z: 4.6, w: 1.5, d: 1.2, y: 0 },
        // 火台寒水池（火男孩绕行/跳跃）
        { id: 'terrace-pool', type: 'water', x: -4.8, z: -4.15, w: 1.2, d: 1.0, y: 1.2 },
        // 右岸熔岩池（冰女孩绕行/跳跃，挡在落脚点与远角宝石之间）
        { id: 'right-lava', type: 'lava', x: 5.2, z: -3.65, w: 1.4, d: 1.2, y: 0 },
      ],
      pads: [
        { id: 'plate-lift', kind: 'hold', x: 2.8, z: 3.1, y: 0, w: 1.4, d: 1.4, color: '#ffcf6b' },
        { id: 'plate-balcony', kind: 'hold', x: -4.2, z: -0.55, y: 1.2, w: 1.3, d: 1.2, color: '#5fd8ff' },
        // 右岸金符文：冰女孩过桥后踩下，永久升起跨向火台的高桥（latch 一次性）
        { id: 'latch-high', kind: 'latch', x: 2.3, z: -3.2, y: 0, w: 1.3, d: 1.3, color: '#ffcf6b' },
      ],
      platforms: [
        {
          id: 'lift',
          kind: 'lift',
          a: [-4.2, 0.0, 1.1],
          b: [-4.2, 1.2, 1.1],
          w: 2.2,
          d: 2.2,
          h: 0.55,
          speed: 2.9,
          requires: ['plate-lift'],
          color: '#ffcf6b',
        },
        {
          id: 'bridge-water',
          kind: 'bridge',
          a: [4.0, -1.15, -0.5],
          b: [4.0, 0.0, -0.5],
          w: 1.9,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['plate-balcony'],
          color: '#5fd8ff',
        },
        {
          // 从酸液河升起的窄高桥：连接露台北缘 (-1.45) 与火台南缘 (-2.5)
          id: 'high-bridge',
          kind: 'bridge',
          a: [-4.2, -1.15, -1.95],
          b: [-4.2, 1.2, -1.95],
          w: 2.2,
          d: 1.9,
          h: 0.4,
          speed: 7.0,
          requires: ['latch-high'],
          color: '#ffcf6b',
        },
      ],
      exits: {
        fire: { x: -3.5, z: -5.05, y: 1.2 },
        water: { x: 4.0, z: -5.05, y: 0 },
      },
      decor: [
        { type: 'brazier', x: -2.75, z: -3.0, y: 1.2, tint: 'fire', light: true },
        { type: 'brazier', x: 2.95, z: -6.1, y: 0, tint: 'water', light: true },
        // 桥头/露台立柱
        { type: 'pillar', x: 5.35, z: 2.05, y: 0, style: 'sanctum', h: 2.2, tint: 'water' },
        { type: 'pillar', x: 6.2, z: -2.9, y: 0, style: 'frost', h: 2.3, tint: 'water' },
        { type: 'pillar', x: -6.2, z: -2.9, y: 1.2, style: 'ember', h: 2.3, tint: 'fire' },
        // 升降台与右桥的机制铭牌
        { type: 'runeStone', x: -2.55, z: 2.15, y: 0, tint: 'gold', rot: 0 },
        { type: 'runeStone', x: 5.35, z: -2.72, y: 0, tint: 'water', rot: 0 },
        // 工坊机械：右台后缘的齿轮与管线、火台后缘的管线
        { type: 'gear', x: 5.78, z: -6.37, y: 0, cy: 1.28, r: 0.56, speed: 0.42 },
        { type: 'gear', x: 3.15, z: -6.36, y: 0, cy: 2.08, r: 0.38, speed: -0.6 },
        {
          type: 'pipe',
          points: [
            [0.98, 0.16, -6.34],
            [0.98, 1.18, -6.34],
            [2.62, 1.18, -6.34],
            [2.62, 0.72, -6.34],
          ],
          radius: 0.095,
        },
        {
          type: 'pipe',
          points: [
            [3.92, 0.16, -6.34],
            [3.92, 1.18, -6.34],
            [5.25, 1.18, -6.34],
            [5.25, 0.55, -6.34],
          ],
          radius: 0.095,
        },
        {
          type: 'pipe',
          points: [
            [-2.55, 1.36, -6.34],
            [-2.55, 2.0, -6.34],
            [-3.55, 2.0, -6.34],
            [-3.55, 1.36, -6.34],
          ],
          radius: 0.085,
        },
      ],
    },
    gemPositions: {
      fire: [
        [-5.3, 4.6, 0.9],
        [-3.2, -0.95, 2.1],
        [-5.75, -5.55, 3.1],
      ],
      water: [
        [5.3, 4.6, 0.9],
        [5.85, -5.8, 0.9],
        [1.75, -5.55, 1.9],
      ],
    },
  }),

  // =========================================================================
  // 第三章 · 熔心圣所
  // 升降台登中央圣台 → 圣台金盘升双桥 → 冰过左桥跳上石台踩左橙符文（开火闸）
  // → 火从圣台跳向右岛跳上石台踩右青符文（开冰闸）→ 各自跳上内殿高台取宝进门。
  // 两侧各一座 0.8 高的内殿、一座 1.0 高的符文石台与一口内殿元素池。
  // =========================================================================
  makeLevel({
    id: 'sanctum',
    index: 2,
    chapter: '第三章',
    name: '熔心圣所',
    subtitle: '登上圣台，用两枚符文为彼此开闸',
    shortHint: '金盘升圣台双桥 · 左橙符文开火闸 · 右青符文开冰闸',
    hint: '冰女孩踩金盘升升降台，火男孩上圣台踩金盘升双桥；各过桥跳上石台踩符文开闸，取宝再跳入内殿。',
    theme: {
      skyTop: '#12060f',
      skyMid: '#40102e',
      horizon: '#a8324f',
      glow: '#ff5a2a',
      fog: '#2c1024',
      moon: '#ffc08a',
      accent: '#ffb066',
      ambient: '#c07ad0',
      ground: '#2b1830',
    },
    spawns: {
      fire: { x: -3.9, y: 0, z: 4.1, faceX: 0, faceZ: 1 },
      water: { x: 3.9, y: 0, z: 4.1, faceX: 0, faceZ: 1 },
    },
    cameraCenter: { x: 0, y: 0.95, z: -0.55 },
    geometry: {
      solids: [
        // 底层大厅
        floorRect(-6.5, 6.5, 1.5, 5.5, { top: 0, thickness: 2.2, style: 'sand' }),
        // 两座侧岛（前院基座；内缘 x=±1.9，与圣台留出 0.7 的天井/跳台距离）
        floorRect(-6.5, -1.9, -6.5, -2.5, { top: 0, thickness: 2.8, style: 'frost' }),
        floorRect(1.9, 6.5, -6.5, -2.5, { top: 0, thickness: 2.8, style: 'ember' }),
        // 中央圣台（y=1.4）
        floorBlock(0, -1.8, 2.4, 4.4, 0.7, 1.4, 'sanctum'),
        // 两座内殿高台（y=0.8，闸门之后；门与内殿宝石在台上）
        floorBlock(-4.2, -5.45, 4.6, 2.1, 0, 0.8, 'sanctum'),
        floorBlock(4.2, -5.45, 4.6, 2.1, 0, 0.8, 'sanctum'),
        // 前院符文石台（y=1.0）：左橙符文 / 右青符文，必须跳上去踩
        floorBlock(-5.7, -3.1, 1.5, 1.2, 0, 1.0, 'sanctum'),
        floorBlock(5.7, -3.1, 1.5, 1.2, 0, 1.0, 'sanctum'),
      ],
      hazards: [
        { id: 'acid-river', type: 'acid', x: 0, z: -0.5, w: 13, d: 4.0, y: 0, deep: true, bedY: -1.75 },
        { id: 'lava-pool', type: 'lava', x: -5.3, z: 4.6, w: 1.5, d: 1.2, y: 0 },
        { id: 'water-pool', type: 'water', x: 5.3, z: 4.6, w: 1.5, d: 1.2, y: 0 },
        // 内殿元素池：左内殿熔岩（冰女孩绕开）、右内殿寒水（火男孩绕开）
        { id: 'left-dais-lava', type: 'lava', x: -2.85, z: -5.9, w: 1.2, d: 1.0, y: 0.8 },
        { id: 'right-dais-water', type: 'water', x: 2.85, z: -5.9, w: 1.2, d: 1.0, y: 0.8 },
      ],
      pads: [
        { id: 'plate-lift', kind: 'hold', x: 3.0, z: 3.1, y: 0, w: 1.4, d: 1.4, color: '#ffcf6b' },
        { id: 'plate-center', kind: 'hold', x: 0, z: -3.25, y: 1.4, w: 1.4, d: 1.4, color: '#ffcf6b' },
        { id: 'latch-left', kind: 'latch', x: -5.7, z: -3.1, y: 1.0, w: 1.1, d: 1.1, color: '#ff9b4a' },
        { id: 'latch-right', kind: 'latch', x: 5.7, z: -3.1, y: 1.0, w: 1.1, d: 1.1, color: '#5fd8ff' },
      ],
      platforms: [
        {
          id: 'lift',
          kind: 'lift',
          a: [0, 0.0, 1.6],
          b: [0, 1.4, 1.6],
          w: 2.2,
          d: 2.8,
          h: 0.5,
          speed: 3.2,
          requires: ['plate-lift'],
          color: '#ffcf6b',
        },
        {
          id: 'bridge-left',
          kind: 'bridge',
          a: [-4.2, -1.15, -0.5],
          b: [-4.2, 0.0, -0.5],
          w: 1.9,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['plate-center'],
          color: '#ffcf6b',
        },
        {
          id: 'bridge-right',
          kind: 'bridge',
          a: [4.2, -1.15, -0.5],
          b: [4.2, 0.0, -0.5],
          w: 1.9,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['plate-center'],
          color: '#ffcf6b',
        },
        {
          id: 'gate-water',
          kind: 'gate',
          a: [-4.2, 2.2, -4.0],
          b: [-4.2, -0.25, -4.0],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-right'],
          color: '#63d8ff',
        },
        {
          id: 'gate-fire',
          kind: 'gate',
          a: [4.2, 2.2, -4.0],
          b: [4.2, -0.25, -4.0],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-left'],
          color: '#ffa85c',
        },
      ],
      exits: {
        fire: { x: 4.2, z: -5.45, y: 0.8 },
        water: { x: -4.2, z: -5.45, y: 0.8 },
      },
      decor: [
        // 内殿门前的一对火盆
        { type: 'brazier', x: -5.65, z: -4.85, y: 0.8, tint: 'water', light: true },
        { type: 'brazier', x: 5.65, z: -4.85, y: 0.8, tint: 'fire', light: true },
        // 入口两侧的圣所守卫像
        { type: 'guardian', x: -6.05, z: 2.05, y: 0, tint: 'fire', h: 1.9, rot: 0.16 },
        { type: 'guardian', x: 6.05, z: 2.05, y: 0, tint: 'water', h: 1.9, rot: -0.16 },
        // 内殿入口两侧的小水晶簇
        { type: 'crystal', x: -2.1, z: -4.72, y: 0.8, tint: 'violet', scale: 0.42 },
        { type: 'crystal', x: 2.1, z: -4.72, y: 0.8, tint: 'violet', scale: 0.42 },
        // 圣台上方悬浮的熔心金水晶
        { type: 'crystal', x: 0, z: -2.55, y: 3.65, tint: 'gold', scale: 0.92 },
        // 圣台中央与底层大厅的仪式符文环
        { type: 'runeRing', x: 0, z: -3.25, y: 1.4, radius: 1.02, tint: 'gold' },
        { type: 'runeRing', x: 0, z: 4.15, y: 0, radius: 1.15, tint: 'violet' },
      ],
    },
    gemPositions: {
      fire: [
        [-5.3, 4.6, 0.9],
        [0.72, -0.45, 2.3],
        [5.8, -5.9, 1.7],
      ],
      water: [
        [5.3, 4.6, 0.9],
        [-2.55, -3.15, 0.9],
        [-5.8, -5.9, 1.7],
      ],
    },
  }),

  // =========================================================================
  // 第四章 · 赤铜回廊（copper，index 3）—— docs/第一人称玩法与关卡扩展设计-v1.md §三
  // 垂直升降桥（浮桥整面升到 +1.2 高岸）+ 三符文（金/青/橙）缺一不开闸；协作链 5 阶段。
  // =========================================================================
  makeLevel({
    id: 'copper',
    index: 3,
    chapter: '第四章',
    name: '赤铜回廊',
    subtitle: '两座升降桥，一炉接一炉',
    shortHint: '金盘升火桥 · 青符开冰闸 · 橙符开火闸',
    hint: '冰踩金盘送火乘升桥上左岸，火踩青、金符文并按住金盘送冰上右岸；冰踩橙符文开火闸，各取三宝进门。',
    theme: {
      skyTop: '#140b06',
      skyMid: '#32180d',
      horizon: '#94502e',
      glow: '#ff7f36',
      fog: '#241009',
      moon: '#ffe9c9',
      accent: '#ffa24a',
      ambient: '#c79a78',
      ground: '#2a1710',
    },
    spawns: {
      fire: { x: -3.8, y: 0, z: 4.0, faceX: 0, faceZ: 1 },
      water: { x: 4.0, y: 0, z: 4.5, faceX: 0, faceZ: 1 },
    },
    cameraCenter: { x: 0, y: 0.75, z: -0.5 },
    geometry: {
      solids: [
        // 大厅
        floorRect(-6.5, 6.5, 1.5, 5.5, { top: 0, thickness: 2.2, style: 'sand' }),
        // 左高岸（火侧 +1.2）与右高岸（冰侧 +1.2）；内殿即高岸后方同层地面
        floorRect(-6.5, -1.9, -6.5, -2.5, { top: 1.2, thickness: 3.4, style: 'ember' }),
        floorRect(1.9, 6.5, -6.5, -2.5, { top: 1.2, thickness: 3.4, style: 'frost' }),
      ],
      hazards: [
        { id: 'acid-river', type: 'acid', x: 0, z: -0.5, w: 13, d: 4.0, y: 0, deep: true, bedY: -1.75 },
        { id: 'lava-pool', type: 'lava', x: -5.5, z: 4.7, w: 1.4, d: 1.0, y: 0 },
        { id: 'water-pool', type: 'water', x: 5.5, z: 4.7, w: 1.4, d: 1.0, y: 0 },
        { id: 'left-bank-lava', type: 'lava', x: -6.0, z: -3.6, w: 0.9, d: 1.0, y: 1.2 },
        { id: 'right-bank-water', type: 'water', x: 6.0, z: -3.6, w: 0.9, d: 1.0, y: 1.2 },
        { id: 'left-inner-lava', type: 'lava', x: -5.8, z: -6.0, w: 1.0, d: 0.7, y: 1.2 },
        { id: 'right-inner-water', type: 'water', x: 5.8, z: -6.0, w: 1.0, d: 0.7, y: 1.2 },
      ],
      pads: [
        { id: 'plate-a', kind: 'hold', x: -2.4, z: 3.2, y: 0, w: 1.4, d: 1.4, color: '#ffcf6b' },
        { id: 'plate-c', kind: 'hold', x: -3.0, z: -4.1, y: 1.2, w: 1.0, d: 0.9, color: '#ffcf6b' },
        { id: 'latch-left', kind: 'latch', x: -4.85, z: -3.05, y: 1.2, w: 1.0, d: 1.0, color: '#5fd8ff' },
        { id: 'latch-right', kind: 'latch', x: 4.85, z: -3.05, y: 1.2, w: 1.0, d: 1.0, color: '#ff9b4a' },
        { id: 'latch-vault', kind: 'latch', x: -3.0, z: -3.05, y: 1.2, w: 1.0, d: 1.0, color: '#ffcf6b' },
      ],
      platforms: [
        {
          id: 'lift-fire',
          kind: 'lift',
          a: [-4.2, 0.0, -0.4],
          b: [-4.2, 1.2, -0.4],
          w: 1.8,
          d: 4.2,
          h: 0.4,
          speed: 2.6,
          requires: ['plate-a'],
          color: '#ffcf6b',
        },
        {
          id: 'lift-water',
          kind: 'lift',
          a: [4.2, 0.0, -0.4],
          b: [4.2, 1.2, -0.4],
          w: 1.8,
          d: 4.2,
          h: 0.4,
          speed: 2.6,
          requires: ['plate-c'],
          color: '#5fd8ff',
        },
        {
          id: 'gate-fire',
          kind: 'gate',
          a: [-4.2, 2.5, -4.9],
          b: [-4.2, -0.3, -4.9],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-vault', 'latch-right'],
          color: '#ffa85c',
        },
        {
          id: 'gate-water',
          kind: 'gate',
          a: [4.2, 2.5, -4.9],
          b: [4.2, -0.3, -4.9],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-vault', 'latch-left'],
          color: '#63d8ff',
        },
      ],
      exits: {
        fire: { x: -4.2, z: -6.35, y: 1.2 },
        water: { x: 4.2, z: -6.35, y: 1.2 },
      },
      decor: [
        { type: 'brazier', x: -2.05, z: -6.15, y: 1.2, tint: 'fire', light: true },
        { type: 'brazier', x: 2.05, z: -6.15, y: 1.2, tint: 'water', light: true },
        { type: 'pillar', x: -6.3, z: -2.72, y: 1.2, style: 'ember', h: 2.3, tint: 'fire' },
        { type: 'pillar', x: 6.3, z: -2.72, y: 1.2, style: 'frost', h: 2.3, tint: 'water' },
        { type: 'pillar', x: -6.05, z: 2.35, y: 0, style: 'mechanism', h: 2.2, tint: 'gold' },
        { type: 'pillar', x: 6.05, z: 2.35, y: 0, style: 'mechanism', h: 2.2, tint: 'gold' },
        { type: 'runeStone', x: -5.6, z: 1.85, y: 0, tint: 'gold', rot: 0 },
        { type: 'runeStone', x: 5.6, z: 1.85, y: 0, tint: 'water', rot: 0 },
        { type: 'gear', x: 5.65, z: -6.36, y: 1.2, cy: 2.6, r: 0.42, speed: 0.4 },
        { type: 'gear', x: -5.65, z: -6.36, y: 1.2, cy: 2.6, r: 0.42, speed: -0.36 },
        {
          type: 'pipe',
          points: [
            [-6.3, 0.5, 5.35],
            [-6.3, 1.0, 5.35],
            [-3.6, 1.0, 5.35],
            [-3.6, 0.5, 5.35],
          ],
          radius: 0.095,
        },
        {
          type: 'pipe',
          points: [
            [6.3, 0.5, 5.35],
            [6.3, 1.0, 5.35],
            [3.6, 1.0, 5.35],
            [3.6, 0.5, 5.35],
          ],
          radius: 0.095,
        },
      ],
    },
    gemPositions: {
      fire: [
        [-5.5, 4.7, 0.9],
        [-6.0, -3.6, 2.1],
        [-5.8, -6.0, 2.1],
      ],
      water: [
        [5.5, 4.7, 0.9],
        [6.0, -3.6, 2.1],
        [5.8, -6.0, 2.1],
      ],
    },
  }),

  // =========================================================================
  // 第五章 · 寒渊深井（abyss，index 4）—— 设计案 §四
  // 圣台金符文永久放双桥；两侧双阶石台（0.6→1.2）才是符文与第二颗宝石所在；中央为深渊。
  // =========================================================================
  makeLevel({
    id: 'abyss',
    index: 4,
    chapter: '第五章',
    name: '寒渊深井',
    subtitle: '双阶石台上的符文，比桥更冷',
    shortHint: '金盘升圣台 · 金符放双桥 · 塔顶符文开闸',
    hint: '冰踩金盘送火上圣台，火踩金符放双桥；冰过左桥、火跳右岛，各爬双阶石台踩符文开闸，取宝进门。',
    theme: {
      skyTop: '#05070e',
      skyMid: '#101a30',
      horizon: '#2a4d78',
      glow: '#6fa6d6',
      fog: '#0c1524',
      moon: '#cfe4ff',
      accent: '#9fd0ff',
      ambient: '#7c8fc4',
      ground: '#141a2a',
    },
    spawns: {
      fire: { x: -3.8, y: 0, z: 4.0, faceX: 0, faceZ: 1 },
      water: { x: 4.0, y: 0, z: 4.5, faceX: 0, faceZ: 1 },
    },
    cameraCenter: { x: 0, y: 0.75, z: -0.5 },
    geometry: {
      solids: [
        floorRect(-6.5, 6.5, 1.5, 5.5, { top: 0, thickness: 2.2, style: 'sand' }),
        // 左岛（冰侧）/ 右岛（火侧）
        floorRect(-6.5, -1.9, -6.5, -2.5, { top: 0, thickness: 2.8, style: 'frost' }),
        floorRect(1.9, 6.5, -6.5, -2.5, { top: 0, thickness: 2.8, style: 'ember' }),
        // 中央圣台（1.4）
        floorBlock(0, -1.8, 2.4, 4.4, 0.7, 1.4, 'sanctum'),
        // 左右内殿（0.8）
        floorBlock(-4.2, -5.45, 4.6, 2.1, 0, 0.8, 'sanctum'),
        floorBlock(4.2, -5.45, 4.6, 2.1, 0, 0.8, 'sanctum'),
        // 左塔：一阶 0.6 / 二阶 1.2
        floorBlock(-4.55, -3.1, 1.1, 1.1, 0, 0.6, 'sanctum'),
        floorBlock(-5.85, -3.1, 1.3, 1.1, 0, 1.2, 'sanctum'),
        // 右塔：一阶 0.6 / 二阶 1.2
        floorBlock(4.55, -3.1, 1.1, 1.1, 0, 0.6, 'sanctum'),
        floorBlock(5.85, -3.1, 1.3, 1.1, 0, 1.2, 'sanctum'),
      ],
      hazards: [
        { id: 'acid-river', type: 'acid', x: 0, z: -0.5, w: 13, d: 4.0, y: 0, deep: true, bedY: -1.75 },
        { id: 'lava-pool', type: 'lava', x: -5.5, z: 4.7, w: 1.4, d: 1.0, y: 0 },
        { id: 'water-pool', type: 'water', x: 5.5, z: 4.7, w: 1.4, d: 1.0, y: 0 },
        { id: 'left-dais-lava', type: 'lava', x: -2.85, z: -5.9, w: 1.2, d: 1.0, y: 0.8 },
        { id: 'right-dais-water', type: 'water', x: 2.85, z: -5.9, w: 1.2, d: 1.0, y: 0.8 },
      ],
      pads: [
        { id: 'plate-lift', kind: 'hold', x: 3.0, z: 3.1, y: 0, w: 1.4, d: 1.4, color: '#ffcf6b' },
        { id: 'latch-center', kind: 'latch', x: 0, z: -3.3, y: 1.4, w: 1.2, d: 1.1, color: '#ffcf6b' },
        { id: 'latch-left', kind: 'latch', x: -5.85, z: -3.1, y: 1.2, w: 1.0, d: 0.9, color: '#ff9b4a' },
        { id: 'latch-right', kind: 'latch', x: 5.85, z: -3.1, y: 1.2, w: 1.0, d: 0.9, color: '#5fd8ff' },
      ],
      platforms: [
        {
          id: 'lift',
          kind: 'lift',
          a: [0, 0.0, 1.6],
          b: [0, 1.4, 1.6],
          w: 2.2,
          d: 2.8,
          h: 0.5,
          speed: 3.2,
          requires: ['plate-lift'],
          color: '#ffcf6b',
        },
        {
          id: 'bridge-left',
          kind: 'bridge',
          a: [-4.2, -1.15, -0.5],
          b: [-4.2, 0.0, -0.5],
          w: 1.9,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['latch-center'],
          color: '#ffcf6b',
        },
        {
          id: 'bridge-right',
          kind: 'bridge',
          a: [4.2, -1.15, -0.5],
          b: [4.2, 0.0, -0.5],
          w: 1.9,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['latch-center'],
          color: '#ffcf6b',
        },
        {
          id: 'gate-water',
          kind: 'gate',
          a: [-4.2, 2.2, -4.0],
          b: [-4.2, -0.25, -4.0],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-right'],
          color: '#63d8ff',
        },
        {
          id: 'gate-fire',
          kind: 'gate',
          a: [4.2, 2.2, -4.0],
          b: [4.2, -0.25, -4.0],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-left'],
          color: '#ffa85c',
        },
      ],
      exits: {
        fire: { x: 4.2, z: -5.45, y: 0.8 },
        water: { x: -4.2, z: -5.45, y: 0.8 },
      },
      decor: [
        { type: 'runeRing', x: 3.0, z: 3.1, y: 0, radius: 1.05, tint: 'gold' },
        { type: 'pillar', x: -2.2, z: -2.8, y: 0, style: 'sanctum', h: 2.5, tint: 'fire' },
        { type: 'pillar', x: 2.2, z: -2.8, y: 0, style: 'sanctum', h: 2.5, tint: 'water' },
        { type: 'pillar', x: -2.25, z: -6.1, y: 0.8, style: 'frost', h: 2.4, tint: 'water' },
        { type: 'pillar', x: 2.25, z: -6.1, y: 0.8, style: 'frost', h: 2.4, tint: 'fire' },
        { type: 'crystal', x: -6.15, z: -2.85, y: 0, tint: 'violet', scale: 0.42 },
        { type: 'crystal', x: 6.15, z: -2.85, y: 0, tint: 'violet', scale: 0.42 },
        { type: 'crystal', x: 0, z: 4.95, y: 0, tint: 'violet', scale: 0.4 },
        { type: 'brazier', x: -5.05, z: -6.1, y: 0.8, tint: 'water', light: true },
        { type: 'brazier', x: 5.05, z: -6.1, y: 0.8, tint: 'fire', light: true },
        { type: 'guardian', x: -6.1, z: -4.75, y: 0.8, tint: 'water', h: 1.85, rot: 0.16 },
        { type: 'guardian', x: 6.1, z: -4.75, y: 0.8, tint: 'fire', h: 1.85, rot: -0.16 },
        { type: 'runeStone', x: -2.55, z: -2.9, y: 0, tint: 'water', rot: 0 },
        { type: 'runeStone', x: 2.55, z: -2.9, y: 0, tint: 'fire', rot: 0 },
      ],
    },
    gemPositions: {
      fire: [
        [-5.5, 4.7, 0.9],
        [5.85, -3.1, 2.1],
        [5.8, -5.9, 1.7],
      ],
      water: [
        [5.5, 4.7, 0.9],
        [-5.85, -3.1, 2.1],
        [-5.8, -5.9, 1.7],
      ],
    },
  }),

  // =========================================================================
  // 第六章 · 熔光之巅（apex，index 5）—— 设计案 §五
  // 圣台「金符 + 金盘」双板连踩；双阶石台符文；每侧内外两道闸共 4 门；协作链 7 阶段。
  // =========================================================================
  makeLevel({
    id: 'apex',
    index: 5,
    chapter: '第六章',
    name: '熔光之巅',
    subtitle: '四道闸门之后，是终局的熔光',
    shortHint: '金符解终门 · 圣台金盘双桥 · 塔顶符文开闸',
    hint: '冰踩金盘送火上圣台，火踩金符再踩金盘放双桥；冰过左桥、火跳右岛，各爬石台踩符文开闸取宝进门。',
    theme: {
      skyTop: '#07070c',
      skyMid: '#16181f',
      horizon: '#98734c',
      glow: '#ffd9a0',
      fog: '#14141b',
      moon: '#fff6e4',
      accent: '#ffd9a6',
      ambient: '#a6a2b4',
      ground: '#232028',
    },
    spawns: {
      fire: { x: -3.8, y: 0, z: 4.0, faceX: 0, faceZ: 1 },
      water: { x: 4.0, y: 0, z: 4.5, faceX: 0, faceZ: 1 },
    },
    cameraCenter: { x: 0, y: 0.75, z: -0.5 },
    geometry: {
      solids: [
        floorRect(-6.5, 6.5, 1.5, 5.5, { top: 0, thickness: 2.2, style: 'sand' }),
        floorRect(-6.5, -1.9, -6.5, -2.5, { top: 0, thickness: 2.8, style: 'frost' }),
        floorRect(1.9, 6.5, -6.5, -2.5, { top: 0, thickness: 2.8, style: 'ember' }),
        floorBlock(0, -1.8, 2.4, 4.4, 0.7, 1.4, 'sanctum'),
        floorBlock(-4.2, -5.45, 4.6, 2.1, 0, 0.8, 'sanctum'),
        floorBlock(4.2, -5.45, 4.6, 2.1, 0, 0.8, 'sanctum'),
        floorBlock(-4.55, -3.1, 1.1, 1.1, 0, 0.6, 'sanctum'),
        floorBlock(-5.85, -3.1, 1.3, 1.1, 0, 1.2, 'sanctum'),
        floorBlock(4.55, -3.1, 1.1, 1.1, 0, 0.6, 'sanctum'),
        floorBlock(5.85, -3.1, 1.3, 1.1, 0, 1.2, 'sanctum'),
      ],
      hazards: [
        { id: 'acid-river', type: 'acid', x: 0, z: -0.5, w: 13, d: 4.0, y: 0, deep: true, bedY: -1.75 },
        { id: 'lava-pool', type: 'lava', x: -5.5, z: 4.7, w: 1.4, d: 1.0, y: 0 },
        { id: 'water-pool', type: 'water', x: 5.5, z: 4.7, w: 1.4, d: 1.0, y: 0 },
        { id: 'left-dais-lava', type: 'lava', x: -2.85, z: -5.9, w: 1.2, d: 1.0, y: 0.8 },
        { id: 'right-dais-water', type: 'water', x: 2.85, z: -5.9, w: 1.2, d: 1.0, y: 0.8 },
      ],
      pads: [
        { id: 'plate-lift', kind: 'hold', x: 3.0, z: 3.1, y: 0, w: 1.4, d: 1.4, color: '#ffcf6b' },
        { id: 'plate-center', kind: 'hold', x: 0.32, z: -3.2, y: 1.4, w: 1.15, d: 1.15, color: '#ffcf6b' },
        { id: 'latch-apex', kind: 'latch', x: -0.6, z: -3.2, y: 1.4, w: 0.85, d: 1.05, color: '#ffcf6b' },
        { id: 'latch-left', kind: 'latch', x: -5.85, z: -3.1, y: 1.2, w: 1.0, d: 0.9, color: '#ff9b4a' },
        { id: 'latch-right', kind: 'latch', x: 5.85, z: -3.1, y: 1.2, w: 1.0, d: 0.9, color: '#5fd8ff' },
      ],
      platforms: [
        {
          id: 'lift',
          kind: 'lift',
          a: [0, 0.0, 1.6],
          b: [0, 1.4, 1.6],
          w: 2.2,
          d: 2.8,
          h: 0.5,
          speed: 3.2,
          requires: ['plate-lift'],
          color: '#ffcf6b',
        },
        {
          id: 'bridge-left',
          kind: 'bridge',
          a: [-4.2, -1.15, -0.5],
          b: [-4.2, 0.0, -0.5],
          w: 1.9,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['plate-center'],
          color: '#ffcf6b',
        },
        {
          id: 'bridge-right',
          kind: 'bridge',
          a: [4.2, -1.15, -0.5],
          b: [4.2, 0.0, -0.5],
          w: 1.9,
          d: 4.2,
          h: 0.45,
          speed: 8.0,
          requires: ['plate-center'],
          color: '#ffcf6b',
        },
        {
          id: 'gate-water',
          kind: 'gate',
          a: [-4.2, 2.2, -4.0],
          b: [-4.2, -0.25, -4.0],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-right'],
          color: '#63d8ff',
        },
        {
          id: 'gate-fire',
          kind: 'gate',
          a: [4.2, 2.2, -4.0],
          b: [4.2, -0.25, -4.0],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-left'],
          color: '#ffa85c',
        },
        {
          id: 'gate-vault-water',
          kind: 'gate',
          a: [-4.2, 3.0, -4.75],
          b: [-4.2, -0.3, -4.75],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-apex'],
          color: '#ffd9a0',
        },
        {
          id: 'gate-vault-fire',
          kind: 'gate',
          a: [4.2, 3.0, -4.75],
          b: [4.2, -0.3, -4.75],
          w: 4.6,
          d: 0.45,
          h: 2.2,
          speed: 7.0,
          requires: ['latch-apex'],
          color: '#ffd9a0',
        },
      ],
      exits: {
        fire: { x: 4.2, z: -5.45, y: 0.8 },
        water: { x: -4.2, z: -5.45, y: 0.8 },
      },
      decor: [
        { type: 'brazier', x: -5.15, z: -6.05, y: 0.8, tint: 'water', light: true },
        { type: 'brazier', x: 5.15, z: -6.05, y: 0.8, tint: 'fire', light: true },
        { type: 'guardian', x: -6.15, z: -4.75, y: 0.8, tint: 'water', h: 1.95, rot: 0.16 },
        { type: 'guardian', x: 6.15, z: -4.75, y: 0.8, tint: 'fire', h: 1.95, rot: -0.16 },
        { type: 'pillar', x: -1.02, z: -3.8, y: 1.4, style: 'sanctum', h: 2.5, tint: 'gold' },
        { type: 'pillar', x: 1.02, z: -3.8, y: 1.4, style: 'sanctum', h: 2.5, tint: 'gold' },
        { type: 'pillar', x: -1.02, z: 0.2, y: 1.4, style: 'sanctum', h: 2.5, tint: 'gold' },
        { type: 'pillar', x: 1.02, z: 0.2, y: 1.4, style: 'sanctum', h: 2.5, tint: 'gold' },
        { type: 'crystal', x: 0, z: -1.8, y: 3.9, tint: 'gold', scale: 0.9 },
        { type: 'runeRing', x: 0.32, z: -3.2, y: 1.4, radius: 0.86, tint: 'gold' },
        { type: 'runeRing', x: 0, z: 4.15, y: 0, radius: 1.15, tint: 'violet' },
        { type: 'banner', x: -3.3, z: 5.3, y: 0, tint: 'fire', h: 1.1 },
        { type: 'banner', x: 3.3, z: 5.3, y: 0, tint: 'water', h: 1.1 },
      ],
    },
    gemPositions: {
      fire: [
        [-5.5, 4.7, 0.9],
        [5.85, -3.1, 2.1],
        [5.8, -5.9, 1.7],
      ],
      water: [
        [5.5, 4.7, 0.9],
        [-5.85, -3.1, 2.1],
        [-5.8, -5.9, 1.7],
      ],
    },
  }),
];

export function getLevelCount() {
  return LEVELS.length;
}

export function wrapLevelIndex(index) {
  const n = LEVELS.length;
  return ((Math.trunc(index) % n) + n) % n;
}
