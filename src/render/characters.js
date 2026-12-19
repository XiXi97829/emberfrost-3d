// 程序化角色：火男孩「焰」与冰女孩「汐」。
// 完全由基础几何体 + LatheGeometry 拼接。造型按 docs/视觉基调-v1.md A-06；
// 动作按 docs/动画手感打磨规格-v1.md A1–A10；护盾 / 水下轮廓 sprite 按 docs/特效打磨规格-v1.md VFX-06 / VFX-09。
import * as THREE from 'three';
import { getMaterialTextures, mulberry32 } from './textures.js';

const TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const _lerp = THREE.MathUtils.lerp;

function std(color, emissive, emissiveIntensity = 0.4, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: emissive ?? 0x000000,
    emissiveIntensity,
    roughness: opts.roughness ?? 0.36,
    metalness: opts.metalness ?? 0.05,
    transparent: !!opts.transparent,
    opacity: opts.opacity ?? 1,
    depthWrite: opts.depthWrite ?? true,
  });
}

function addMesh(parent, geometry, material, x = 0, y = 0, z = 0, opts = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (opts.scale) mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  if (opts.rotation) mesh.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

function lathe(points, segments = 24) {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments
  );
}

// 通用小火苗 / 水滴形绺
function wispGeometry() {
  return lathe(
    [
      [0, 0],
      [0.085, 0.03],
      [0.145, 0.13],
      [0.13, 0.26],
      [0.075, 0.38],
      [0.02, 0.47],
      [0, 0.52],
    ],
    18
  );
}

// A-06：眼白去自发光、瞳孔放大、高光移位、眼距加大、加腮红
function buildFace(rig, mouthMat, eyeZ, y = 0.88, blushColor = '#ff8a4a') {
  const eyes = new THREE.Group();
  eyes.position.set(0, y, 0);
  rig.add(eyes);
  const whiteMat = std('#fff6e6', undefined, 0.0, { roughness: 0.25 });
  const pupilMat = std('#1d1424', undefined, 0, { roughness: 0.2 });
  const shineMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  for (const side of [-1, 1]) {
    addMesh(eyes, new THREE.SphereGeometry(0.085, 16, 12), whiteMat, side * 0.125, 0, eyeZ, {
      scale: [0.86, 1.08, 0.52],
      castShadow: false,
    });
    addMesh(eyes, new THREE.SphereGeometry(0.05, 12, 10), pupilMat, side * 0.112, -0.004, eyeZ + 0.045, {
      scale: [0.95, 1.12, 0.5],
      castShadow: false,
    });
    addMesh(eyes, new THREE.SphereGeometry(0.017, 8, 8), shineMat, side * 0.072, 0.03, eyeZ + 0.07, {
      castShadow: false,
    });
    // 腮红：无 emissive，depthWrite:false，renderOrder 2
    const blushMat = new THREE.MeshBasicMaterial({ color: blushColor, transparent: true, opacity: 0.55, depthWrite: false });
    const blush = addMesh(rig, new THREE.SphereGeometry(0.05, 12, 8), blushMat, side * 0.19, 0.8, 0.225, {
      scale: [1.2, 0.6, 0.25],
      castShadow: false,
    });
    blush.renderOrder = 2;
  }
  // 微笑的嘴：Torus 的下半段弧
  addMesh(rig, new THREE.TorusGeometry(0.052, 0.013, 6, 14, Math.PI * 0.9), mouthMat, 0, y - 0.105, eyeZ + 0.068, {
    rotation: [0, 0, Math.PI + Math.PI * 0.05],
    castShadow: false,
  });
  return eyes;
}

function buildLimbs(rig, colors) {
  const armMat = std(colors.arm, colors.armEmissive, 0.16, { roughness: 0.4 });
  const handMat = std(colors.hand, colors.handEmissive, 0.26, { roughness: 0.35 });
  const legMat = std(colors.leg, colors.legEmissive, 0.08, { roughness: 0.45 });
  const bootMat = std(colors.boot, colors.bootEmissive, 0.16, { roughness: 0.35 });

  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.31, 0.7, 0.0);
    rig.add(arm);
    addMesh(arm, new THREE.CapsuleGeometry(0.055, 0.15, 5, 10), armMat, side * 0.02, -0.11, 0);
    addMesh(arm, new THREE.SphereGeometry(0.072, 12, 10), handMat, side * 0.045, -0.235, 0.01, {
      scale: [1, 1, 1.05],
    });
    arms.push(arm);
  }

  const legs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.145, 0.34, 0.0);
    rig.add(leg);
    addMesh(leg, new THREE.CapsuleGeometry(0.075, 0.13, 5, 10), legMat, 0, -0.12, 0);
    addMesh(leg, new THREE.SphereGeometry(0.1, 12, 10), bootMat, 0, -0.265, 0.045, {
      scale: [0.95, 0.6, 1.45],
    });
    legs.push(leg);
  }
  return { armL: arms[0], armR: arms[1], legL: legs[0], legR: legs[1] };
}

// 火：矮圆 + 小尾焰
function buildFireCharacter() {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  const bodyMat = std('#f24a1d', '#ff2a00', 0.16, { roughness: 0.38 });
  const bodyGeo = lathe([
    [0, 0.22],
    [0.18, 0.22],
    [0.3, 0.3],
    [0.385, 0.46],
    [0.38, 0.62],
    [0.32, 0.79],
    [0.22, 0.93],
    [0.118, 1.02],
    [0, 1.09],
  ]);
  addMesh(rig, bodyGeo, bodyMat, 0, 0, 0);

  // 亮色肚皮
  const bellyMat = std('#ff9a30', '#ff6a00', 0.2, { roughness: 0.34 });
  addMesh(rig, new THREE.SphereGeometry(0.21, 20, 14), bellyMat, 0, 0.63, 0.262, {
    scale: [0.9, 1.08, 0.36],
    castShadow: false,
  });

  const limbs = buildLimbs(rig, {
    arm: '#ff5a26',
    armEmissive: '#ff3300',
    hand: '#ffc04a',
    handEmissive: '#ff8a00',
    leg: '#b52c22',
    legEmissive: '#ff3a00',
    boot: '#7e1b22',
    bootEmissive: '#ff4a00',
  });

  const mouthMat = std('#3b1118', '#000000', 0, { roughness: 0.5 });
  const eyes = buildFace(rig, mouthMat, 0.255, 0.88, '#ff8a4a');

  // 火焰“头发”
  const wispGeo = wispGeometry();
  const flameOuter = std('#ff7a18', '#ff4a00', 0.62, { roughness: 0.32, transparent: true, opacity: 0.88 });
  const flameInner = std('#ffd968', '#ff9d00', 0.86, { roughness: 0.28 });
  const crown = [];
  const addFlame = (x, y, z, sx, sy, sz, rx, rz, inner = false) => {
    const mesh = addMesh(
      rig,
      wispGeo,
      inner ? flameInner : flameOuter,
      x,
      y,
      z,
      { scale: [sx, sy, sz], rotation: [rx, 0, rz], castShadow: false }
    );
    mesh.userData.base = { sx, sy, sz, rx, rz };
    crown.push(mesh);
    return mesh;
  };
  addFlame(0, 1.0, 0.0, 0.82, 0.95, 0.82, -0.05, 0.0);
  addFlame(-0.14, 0.98, 0.02, 0.5, 0.62, 0.5, 0.02, 0.36);
  addFlame(0.14, 0.98, 0.02, 0.5, 0.62, 0.5, 0.02, -0.36);
  addFlame(0.0, 1.02, 0.09, 0.36, 0.5, 0.36, 0.18, 0.0, true);
  // A-06 剪影分工：火「矮圆 + 小尾焰」
  addFlame(0, 0.56, -0.33, 0.5, 0.5, 0.5, 1.0, 0.0);

  // 点光收敛：3.0 / 距离 3.4
  const light = new THREE.PointLight('#ff8b45', 3.0, 3.4, 2);
  light.position.set(0, 0.9, 0.15);
  root.add(light);

  return {
    kind: 'fire',
    root,
    rig,
    ...limbs,
    eyes,
    crown,
    light,
    isFire: true,
    baseLight: 3.0,
  };
}

// 冰：瘦高 + 顶晶
function buildWaterCharacter() {
  const root = new THREE.Group();
  const rig = new THREE.Group();
  root.add(rig);

  const bodyMat = std('#1a82f2', '#0a4dff', 0.13, { roughness: 0.3, metalness: 0.06 });
  const bodyGeo = lathe([
    [0, 0.22],
    [0.17, 0.22],
    [0.28, 0.3],
    [0.335, 0.46],
    [0.33, 0.62],
    [0.285, 0.8],
    [0.215, 0.95],
    [0.12, 1.07],
    [0, 1.14],
  ]);
  addMesh(rig, bodyGeo, bodyMat, 0, 0, 0);

  const bellyMat = std('#5bd9f2', '#1a9cff', 0.18, { roughness: 0.3 });
  addMesh(rig, new THREE.SphereGeometry(0.21, 20, 14), bellyMat, 0, 0.62, 0.245, {
    scale: [0.9, 1.06, 0.36],
    castShadow: false,
  });

  const limbs = buildLimbs(rig, {
    arm: '#35a3ff',
    armEmissive: '#0a55ff',
    hand: '#9af2ff',
    handEmissive: '#22b2ff',
    leg: '#1c50c8',
    legEmissive: '#0a3cff',
    boot: '#122f86',
    bootEmissive: '#1e6aff',
  });

  const mouthMat = std('#0a1b4a', '#000000', 0, { roughness: 0.5 });
  const eyes = buildFace(rig, mouthMat, 0.255, 0.88, '#7fd8ff');

  // 水滴形的头发与发冠
  const wispGeo = wispGeometry();
  const hairMat = std('#2fc6f2', '#0f9fff', 0.34, { roughness: 0.28, metalness: 0.08, transparent: true, opacity: 0.94 });
  const hairBright = std('#8eeeff', '#2fc8ff', 0.46, { roughness: 0.26 });
  const hair = [];
  const addHair = (geo, mat, x, y, z, sx, sy, sz, rx, rz) => {
    const mesh = addMesh(rig, geo, mat, x, y, z, { scale: [sx, sy, sz], rotation: [rx, 0, rz] });
    mesh.userData.base = { sx, sy, sz, rx, rz };
    hair.push(mesh);
    return mesh;
  };
  // 头顶的圆润湿发
  addHair(new THREE.SphereGeometry(0.235, 20, 14), hairMat, 0, 1.0, -0.015, 1.0, 0.6, 0.98, 0, 0);
  // 高马尾状水滴
  addHair(wispGeo, hairMat, 0.0, 1.02, -0.1, 0.9, 1.14, 0.9, -0.52, 0.0);
  addHair(wispGeo, hairMat, -0.155, 0.99, -0.06, 0.54, 0.74, 0.54, -0.38, 0.42);
  addHair(wispGeo, hairMat, 0.155, 0.99, -0.06, 0.54, 0.74, 0.54, -0.38, -0.42);
  // 额前小水滴刘海
  addHair(wispGeo, hairMat, -0.12, 0.96, 0.19, 0.34, 0.42, 0.34, 0.75, 0.25);
  addHair(wispGeo, hairMat, 0.12, 0.96, 0.19, 0.34, 0.42, 0.34, 0.75, -0.25);
  // 发冠上的亮色水珠 + A-06 剪影分工：冰「瘦高 + 顶晶」
  addHair(new THREE.OctahedronGeometry(0.055, 0), hairBright, 0, 1.13, 0.165, 1, 1.25, 1, 0, 0);
  addHair(new THREE.OctahedronGeometry(0.075, 0), hairBright, 0, 1.19, 0, 0.8, 1.6, 0.8, 0, 0);

  const light = new THREE.PointLight('#58c8ff', 2.8, 3.4, 2);
  light.position.set(0, 0.9, 0.15);
  root.add(light);

  return {
    kind: 'water',
    root,
    rig,
    ...limbs,
    eyes,
    hair,
    light,
    isFire: false,
    baseLight: 2.8,
  };
}

let _glowDiscMat = null;

function getGlowDiscMat(kind) {
  const tex = getMaterialTextures().glow;
  if (!_glowDiscMat) _glowDiscMat = {};
  if (!_glowDiscMat[kind]) {
    _glowDiscMat[kind] = new THREE.MeshBasicMaterial({
      map: tex,
      color: kind === 'fire' ? '#ff7a36' : '#4fc6ff',
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
  }
  return _glowDiscMat[kind];
}

export function createCharacter(kind) {
  const ch = kind === 'fire' ? buildFireCharacter() : buildWaterCharacter();
  const tex = getMaterialTextures().glow;
  // A-06 ④：整体视觉放大 1.12（纯视觉，不改碰撞体）
  ch.root.scale.setScalar(1.12);

  // 脚下柔和元素光斑（直径 1.30 / opacity 0.16，按地面混合缩放淡出）
  const glowMat = getGlowDiscMat(kind);
  ch.glowDisc = new THREE.Mesh(new THREE.PlaneGeometry(1.30, 1.30), glowMat);
  ch.glowDisc.rotation.x = -Math.PI / 2;
  ch.glowDisc.position.y = 0.022;
  ch.glowDisc.renderOrder = 3;
  ch.root.add(ch.glowDisc);

  // VFX-06 护盾：挂 root（不挂 rig，避开重生弹入缩放），3Hz 脉动
  ch.shield = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex,
      color: kind === 'fire' ? '#ff8a4a' : '#6fdcff',
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    })
  );
  ch.shield.scale.set(1.9, 1.9, 1);
  ch.shield.position.y = 0.62;
  ch.shield.renderOrder = 6;
  ch.shield.visible = false;
  ch.root.add(ch.shield);

  // VFX-09 水下轮廓：元素主色、depthTest:false、opacity ≤ 0.42、0.4s 淡入
  ch.submergedGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex,
      color: kind === 'fire' ? '#ff5a1f' : '#1c7dff',
      transparent: true,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
      blending: THREE.AdditiveBlending,
      opacity: 0,
    })
  );
  ch.submergedGlow.scale.set(1.35, 1.35, 1);
  ch.submergedGlow.position.y = 0.45;
  ch.submergedGlow.renderOrder = 6;
  ch.submergedGlow.visible = false;
  ch.root.add(ch.submergedGlow);

  // 第一人称自光照（docs/第一人称联机技术方案-v1.md §4 / 美术规格 §3.5）：
  // 己方点光 / 脚下光斑 / 水下轮廓移挂到独立 Group fpAura（不带任何几何），每帧同步位置；
  // root 仍整体 visible=false（负向断言），shield 留在 root 里随可见性隐藏。
  ch.fpAura = new THREE.Group();
  ch.fpAura.scale.setScalar(1.12);
  ch.fpAura.position.set(0, 0, 0);
  ch.fpAura.add(ch.light, ch.glowDisc, ch.submergedGlow);

  ch.facing = 0;
  ch.phase = 0;
  ch.speed = 0;
  ch.air = 0;
  ch.rise = 0;
  ch.fall = 0;
  ch.landT = 0;
  ch.landDur = 0.24;
  ch.landS = 0;
  ch.stopDur = 0.07;
  ch.jumpKick = 0;
  ch.spawnT = 0;
  ch.deathT = 0;
  ch.cheer = 0;
  ch.lean = 0;
  ch.brakeK = 0;
  ch.prevSpeed = 0;
  ch.prevGrounded = false;
  ch.prevVy = 0;
  ch.groundBlend = 1;
  ch.subTarget = 0;
  ch.shieldPulse = 0;
  ch.lowTier = false;
  ch.seed = kind === 'fire' ? 0.4 : 2.1;
  ch._rng = mulberry32(kind === 'fire' ? 4021 : 9317);
  ch.nextBlink = 1.2 + ch._rng() * 2.0;
  ch.blinkUntil = 0;
  ch.blinkDur = 0.11;
  ch.rig.rotation.order = 'YXZ';
  return ch;
}

export function resetCharacterPose(ch) {
  ch.facing = 0;
  ch.phase = 0;
  ch.speed = 0;
  ch.air = 0;
  ch.rise = 0;
  ch.fall = 0;
  ch.landT = 0;
  ch.landS = 0;
  ch.jumpKick = 0;
  ch.spawnT = 0;
  ch.deathT = 0;
  ch.cheer = 0;
  ch.lean = 0;
  ch.brakeK = 0;
  ch.prevSpeed = 0;
  ch.prevGrounded = false;
  ch.prevVy = 0;
  ch.groundBlend = 1;
  ch.shieldPulse = 0;
  ch.rig.scale.set(1, 1, 1);
  ch.rig.position.set(0, 0, 0);
  ch.rig.rotation.set(0, 0, 0);
  ch.root.rotation.set(0, 0, 0);
  ch.shield.material.opacity = 0;
  ch.shield.visible = false;
  ch.submergedGlow.material.opacity = 0;
  ch.submergedGlow.visible = false;
  ch.submergedGlow.scale.set(1.35, 1.35, 1);
  ch.fpAura.position.set(0, 0, 0);
  ch.fpAura.visible = true;
  ch.fpAura.scale.setScalar(1.12);
  ch.subTarget = 0;
}

/** 事件 → 动画状态。land：A5 落地严重度 s = clamp((|vLand| − 4.5)/10, 0, 1)（vLand 取落地前记录的速度）。 */
export function characterEvent(ch, ev) {
  if (!ch || !ev) return;
  if (ev.type === 'land') {
    const v = Math.abs(ch.prevVy || 0);
    let s;
    if (v > 0.5) s = clamp((v - 4.5) / 10, 0, 1);
    else s = ev.hard ? 0.49 : 0.27;
    ch.landS = s;
    if (s >= 0.05) {
      ch.landDur = 0.20 + 0.08 * s;
      ch.landT = ch.landDur;
      ch.stopDur = 0.04 + 0.06 * s;
    } else {
      ch.landT = 0;
    }
  } else if (ev.type === 'jump') {
    ch.jumpKick = 0.95;
  } else if (ev.type === 'death') {
    ch.deathT = 0.16;
    ch.landT = 0;
    ch.cheer = 0;
  } else if (ev.type === 'respawn') {
    ch.spawnT = 0.18;
    ch.deathT = 0;
    ch.shieldPulse = 0;
  }
}

/**
 * opts: { frozen, cheer, submerged } —— frozen（paused/won）只停运动肢体，保留呼吸/眨眼/元素。
 */
export function updateCharacter(ch, dt, time, p, active = true, opts = {}) {
  ch.root.position.set(p.x, p.y, p.z);
  ch.fpAura.position.set(p.x, p.y, p.z);
  const safeDt = Math.min(dt, 0.05);
  const frozen = !!opts.frozen;

  // 守卫分两级：!active（菜单/非游玩态）直接隐藏；!alive 先跑 0.16s 消散（A10 ②）
  if (!active) {
    ch.root.visible = false;
    return;
  }
  if (!p.alive) {
    if (ch.deathT > 0) {
      ch.deathT = Math.max(0, ch.deathT - safeDt);
      const k = 1 - ch.deathT / 0.16; // 0 → 1
      ch.rig.scale.set(1 + 0.18 * k, 1 - 0.45 * k, 1 + 0.18 * k);
      ch.rig.position.y = 0.22 * k;
      ch.rig.rotation.x = -0.35 * k;
      ch.rig.rotation.y += 8 * safeDt;
      ch.root.visible = true;
      ch.glowDisc.visible = false;
      ch.shield.visible = false;
      ch.shield.material.opacity = 0;
      ch.submergedGlow.visible = false;
      ch.submergedGlow.material.opacity = 0;
      ch.subTarget = 0;
      return;
    }
    ch.root.visible = false;
    return;
  }
  ch.root.visible = true;

  // ---- 重生弹入（0.18s：0.55 → 过冲 1.06 → 1.0，A10 ③）----
  let spawnScale = 1;
  if (ch.spawnT > 0) {
    ch.spawnT = Math.max(0, ch.spawnT - safeDt);
    const u = 1 - ch.spawnT / 0.18;
    if (u < 0.85) spawnScale = 0.55 + 0.51 * (u / 0.85);
    else spawnScale = 1.06 - 0.06 * ((u - 0.85) / 0.15);
  }

  // ---- 速度平滑（A6③：加/减速非对称 rate 16/22）----
  const rawSpeed = Math.hypot(p.vx || 0, p.vz || 0);
  const speedTarget = frozen ? 0 : Math.min(1, rawSpeed / 5.2);
  const rate = speedTarget > ch.speed ? 16 : 22;
  ch.speed += (speedTarget - ch.speed) * (1 - Math.exp(-rate * safeDt));

  const low = !!ch.lowTier;
  // ---- 步频（A2：4.2 + speed*3.4，low 档 2.8）----
  if (p.grounded && !frozen) ch.phase += safeDt * (4.2 + rawSpeed * (low ? 2.8 : 3.4));

  // ---- 转向：角速度上限 12 rad/s + 侧倾（A6① ②）----
  const targetAngle = Math.atan2(p.faceX, p.faceZ);
  let diff = targetAngle - ch.facing;
  while (diff > Math.PI) diff -= TAU;
  while (diff < -Math.PI) diff += TAU;
  if (!frozen) {
    ch.facing += clamp(diff * (1 - Math.exp(-14 * safeDt)), -12 * safeDt, 12 * safeDt);
  }
  ch.root.rotation.y = ch.facing;
  const diffRate = safeDt > 1e-5 ? diff / safeDt : 0;
  const rigLean = clamp(diffRate * 0.05, -0.14, 0.14) * (1 - ch.air);
  ch.lean += (rigLean - ch.lean) * (1 - Math.exp(-12 * safeDt));

  // ---- 空中三段（A4）：rise / apex / fall 由 p.vy 派生 ----
  const vy = p.vy || 0;
  if (!frozen) {
    ch.air += ((p.grounded ? 0 : 1) - ch.air) * (1 - Math.exp(-16 * safeDt));
    const rRate = low ? 12 : 16;
    const fRate = low ? 9 : 12;
    ch.rise += (clamp(vy / 9.6, 0, 1) - ch.rise) * (1 - Math.exp(-rRate * safeDt));
    ch.fall += (clamp(-vy / 13, 0, 1) - ch.fall) * (1 - Math.exp(-fRate * safeDt));
  }
  const apex = Math.max(0, 1 - ch.rise - ch.fall);

  ch.jumpKick *= Math.exp(-9 * safeDt);

  // ---- 急停刹车（A6④）----
  if (!frozen) {
    if (ch.prevSpeed > 3 && rawSpeed < 0.6) ch.brakeK = 1;
    ch.prevSpeed = rawSpeed;
    ch.brakeK *= Math.exp(-16 * safeDt);
  }

  // ---- 落地三段包络（A5：压 60ms → 停 40+60s → 回弹至 0.20+0.08s，过冲 +1.5–3%）----
  let landSquash = 0;
  let landEnv = 0;
  if (ch.landT > 0) {
    ch.landT = Math.max(0, ch.landT - safeDt);
    const elapsed = ch.landDur - ch.landT;
    const press = 0.06;
    const stop = ch.stopDur;
    const s = ch.landS;
    if (elapsed < press) {
      const u = elapsed / press;
      landSquash = -0.26 * s * (1 - Math.pow(1 - u, 2));
    } else if (elapsed < press + stop) {
      landSquash = -0.26 * s;
    } else {
      const bounce = Math.max(0.001, ch.landDur - press - stop);
      const u = Math.min(1, (elapsed - press - stop) / bounce);
      const q = Math.cos(u * Math.PI) * Math.pow(1 - u, 0.6);
      landSquash = 0.26 * s * q;
    }
    landEnv = Math.max(0, -landSquash) / 0.26;
  }

  // ---- 拉伸 + 呼吸挤体积（A7①）----
  const stretch = ch.air * (0.09 * ch.rise + 0.02 * apex + 0.05 * ch.fall) + ch.jumpKick * 0.05 + landSquash;
  const breathS = Math.sin(time * 1.7 + ch.seed) * 0.012 * (1 - ch.speed) * (1 - ch.air);
  let sy = 1 + stretch;
  let sxz = 1 - stretch * 0.45;
  sy *= 1 + breathS;
  sxz *= 1 - breathS * 0.5;
  sy = clamp(sy, 0.8, 1.14);
  ch.rig.scale.set(sxz * spawnScale, sy * spawnScale, sxz * spawnScale);

  // ---- 起伏（A3：触地最低、并腿最高）+ 刹车下压 + 欢呼小跳 ----
  const bob = (1 - Math.abs(Math.sin(ch.phase))) * (low ? 0.05 : 0.065) * ch.speed;
  let rigY = p.grounded ? bob : 0.02;
  rigY -= 0.03 * ch.brakeK;
  if (opts.cheer && p.grounded) rigY += Math.abs(Math.sin(time * 8.7)) * 0.16 * ch.cheer;
  ch.rig.position.y = rigY;
  // 前倾 + 步态滚转 + 侧倾（A2④ / A6②），合成 |z| ≤ 0.30
  ch.rig.rotation.x = (0.035 + 0.075 * ch.speed) * (1 - ch.air) - 0.045 * ch.brakeK;
  const roll = 0.075 * ch.speed * Math.sin(ch.phase + Math.PI / 2) * (1 - ch.air);
  ch.rig.rotation.z = clamp(roll + ch.lean, -0.3, 0.3);

  // ---- 腿部 ----
  const lock = clamp(rawSpeed / 0.35, 0, 1);
  const amp = (0.55 + 0.45 * ch.speed) * clamp(rawSpeed / 1.2, 0, 1) * lock;
  const sPh = Math.sin(ch.phase);
  const idleK = (1 - clamp(rawSpeed / 0.4, 0, 1)) * (1 - ch.air);
  const legLRun = sPh * 1.0 * amp + 0.06 * idleK;
  const legRRun = -sPh * 1.0 * amp - 0.06 * idleK;
  const airLegL = -0.62 * ch.rise - 0.45 * apex - 0.10 * ch.fall;
  const airLegR = 0.30 * ch.rise + 0.25 * apex + 0.14 * ch.fall;
  ch.legL.rotation.x = _lerp(legLRun, airLegL, ch.air);
  ch.legR.rotation.x = _lerp(legRRun, airLegR, ch.air);
  // 落地双腿外张读作屈膝（A5③）
  ch.legL.rotation.z = 0.18 * landEnv;
  ch.legR.rotation.z = -0.18 * landEnv;

  // ---- 手臂（A1：与同侧腿反相；z 轴划弧是俯视机位下唯一看得见的摆臂）----
  const armAmp = 0.72 * Math.pow(Math.max(ch.speed, 0.0001), 0.7) * lock;
  const armSwing = -sPh * armAmp;
  const airArmX = -2.35 * ch.rise - 1.95 * apex - 2.50 * ch.fall;
  const airArmZ = 0.42 * ch.rise + 0.30 * apex + 0.62 * ch.fall;
  let armLx = _lerp(armSwing, airArmX, ch.air);
  let armRx = _lerp(-armSwing, airArmX, ch.air);
  const shoulder = 0.022 * Math.sin(time * 1.7 + ch.seed - 0.5) * (1 - ch.speed);
  let armLz = -(_lerp(0.20, airArmZ, ch.air) + 0.12 * ch.speed * Math.sin(ch.phase + Math.PI / 2) * lock) - shoulder;
  let armRz = _lerp(0.20, airArmZ, ch.air) + 0.12 * ch.speed * Math.sin(ch.phase + Math.PI / 2) * lock + shoulder;
  // 欢呼姿态（A9③）
  if (ch.cheer > 0.001) {
    armLx = _lerp(armLx, -2.6, ch.cheer);
    armRx = _lerp(armRx, -2.6, ch.cheer);
    armLz = _lerp(armLz, -0.55, ch.cheer);
    armRz = _lerp(armRz, 0.55, ch.cheer);
  }
  ch.armL.rotation.x = armLx;
  ch.armR.rotation.x = armRx;
  ch.armL.rotation.z = armLz;
  ch.armR.rotation.z = armRz;

  // ---- 眨眼随机化（A7③：2.6–5.4s、0.09–0.13s、25% 连眨）----
  const blinking = time < ch.blinkUntil;
  if (!blinking && time >= ch.nextBlink) {
    ch.blinkDur = 0.09 + ch._rng() * 0.04;
    ch.blinkUntil = time + ch.blinkDur;
    const gap = 2.6 + ch._rng() * 2.8;
    ch.nextBlink = ch._rng() < 0.25 ? ch.blinkUntil + 0.16 : time + gap;
  }
  const blinkTarget = time < ch.blinkUntil ? 0.12 : 1;
  const blinkRate = blinkTarget < ch.eyes.scale.y ? 32 : 22;
  ch.eyes.scale.y += (blinkTarget - ch.eyes.scale.y) * (1 - Math.exp(-blinkRate * safeDt));

  // ---- 元素响应（A7④：lag 取本地 +Z 分量；火焰冠 / 水发）----
  const vLocal = (p.vx || 0) * Math.sin(ch.facing) + (p.vz || 0) * Math.cos(ch.facing);
  const lag = clamp(vLocal / 5.2, -1, 1);
  if (ch.isFire) {
    const impulse = ch.rise - landEnv;
    for (let i = 0; i < ch.crown.length; i++) {
      const mesh = ch.crown[i];
      const b = mesh.userData.base;
      const k = 1 + 0.16 * Math.sin(time * 11.5 + i * 2.1 + ch.seed) + 0.08 * Math.sin(time * 17.3 + i * 1.3);
      const sway = 0.13 * Math.sin(time * 8.2 + i * 1.9) + ch.air * 0.06;
      mesh.scale.set(b.sx * (1 + 0.05 * Math.sin(time * 9 + i)), b.sy * k, b.sz * (1 + 0.05 * Math.cos(time * 8 + i)));
      mesh.rotation.z = b.rz + sway;
      mesh.rotation.x = b.rx - 0.30 * lag + 0.10 * impulse + 0.06 * Math.sin(time * 6.5 + i);
    }
  } else {
    for (let i = 0; i < ch.hair.length; i++) {
      const mesh = ch.hair[i];
      const b = mesh.userData.base;
      const sway = 0.09 * Math.sin(time * 3.6 + i * 1.4 + ch.seed) + Math.sin(ch.phase) * 0.06 * ch.speed;
      mesh.rotation.z = b.rz + sway;
      mesh.rotation.x = b.rx - 0.22 * lag + 0.07 * ch.air - 0.08 * ch.speed + 0.035 * Math.sin(time * 3.1 + i);
      mesh.scale.y = b.sy * (1 + 0.04 * Math.sin(time * 3.4 + i * 1.2));
    }
  }

  // ---- 元素点光源轻微闪烁 ----
  ch.light.intensity = ch.baseLight * (0.9 + 0.1 * Math.sin(time * (ch.isFire ? 12.5 : 6.2) + ch.seed) + 0.04 * Math.sin(time * 23.1));

  // ---- 脚下光斑：按地面混合缩放淡出（不再硬切）----
  ch.groundBlend += ((p.grounded ? 1 : 0) - ch.groundBlend) * (1 - Math.exp(-12 * safeDt));
  ch.glowDisc.visible = ch.groundBlend > 0.15;
  if (ch.glowDisc.visible) {
    const pulse = 1 + 0.05 * Math.sin(time * 3.1 + ch.seed);
    const sc = pulse * (1 - 0.35 * (1 - ch.groundBlend));
    ch.glowDisc.scale.set(sc, sc, 1);
  }

  // ---- 欢呼混合（A9③：2.8s 后按 rate 2 衰减回 idle 由渲染层传 cheer=0 控制）----
  const cheerTarget = opts.cheer ? 1 : 0;
  ch.cheer += (cheerTarget - ch.cheer) * (1 - Math.exp(-(cheerTarget ? 7 : 2) * safeDt));

  // ---- 护盾（VFX-06：invuln > 0.45 时 3Hz 脉动，末段淡出）----
  const inv = p.invuln > 0.45 ? 1 : 0;
  let shieldTarget = inv ? 0.28 + 0.12 * Math.sin(time * TAU * 3) : 0;
  if (ch.shieldPulse > 0) {
    ch.shieldPulse = Math.max(0, ch.shieldPulse - safeDt / 0.3);
    shieldTarget = Math.min(0.55, shieldTarget + 0.25 * ch.shieldPulse);
  }
  const so = ch.shield.material.opacity + (shieldTarget - ch.shield.material.opacity) * (1 - Math.exp(-18 * safeDt));
  ch.shield.material.opacity = so;
  ch.shield.visible = so > 0.012;

  // ---- 水下轮廓（VFX-09：opacity ≤ 0.42，约 0.4s 淡入；FP 覆写：峰 0.315、scale 1.15）----
  const sub = !!opts.submerged;
  const fpSub = !!opts.fp;
  const subRate = sub ? 6.0 : 10;
  const subExact = fpSub ? 0.42 * 0.75 : 0.42;
  const go = ch.submergedGlow.material.opacity + ((sub ? subExact : 0) - ch.submergedGlow.material.opacity) * (1 - Math.exp(-subRate * safeDt));
  ch.submergedGlow.material.opacity = go;
  ch.submergedGlow.visible = go > 0.012;
  const subScale = fpSub ? 1.15 : 1.35;
  if (ch.submergedGlow.scale.x !== subScale) ch.submergedGlow.scale.set(subScale, subScale, 1);
}

export function disposeCharacter(ch) {
  const roots = ch.fpAura ? [ch.root, ch.fpAura] : [ch.root];
  for (const root of roots) {
    root.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
  }
  const mats = new Set();
  for (const root of roots) {
    root.traverse((obj) => {
      if (obj.material && obj.material !== getGlowDiscMat(ch.kind)) {
        if (Array.isArray(obj.material)) obj.material.forEach((m) => mats.add(m));
        else mats.add(obj.material);
      }
    });
  }
  mats.forEach((m) => m.dispose());
}
