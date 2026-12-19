// 3D 世界渲染：天空/月亮/星环、浮空神庙、元素液体着色器、机关、传送门、角色、粒子与镜头。
// 渲染层不参与游戏判定；它只消费模拟状态，并把事件转成特效。
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { getMaterialTextures, applyBoxUV, mulberry32 } from './textures.js';
import {
  createCharacter,
  updateCharacter,
  resetCharacterPose,
  characterEvent,
} from './characters.js';
import { ParticleSystem, AmbientMotes } from './particles.js';
import { LEVELS } from '../game/sim/levels.js';
import { isHoldPadThreat } from '../game/hudState.js';
import { FP } from '../game/fp.js';

const TAU = Math.PI * 2;

// A-01 / R4：菜单 attract 机位参数（单一出处；_updateCamera 与 attractPoseAt() 共用，
// polish-audit 用同一来源采样整段摆动，避免脚本里复制一份公式）。
const ATTRACT_CAM = {
  aAmp: 0.16,
  aRate: 0.11,
  dist: 16.6,
  distAmp: 0.5,
  distRate: 0.17,
  lookX: 1.1,
  lookY: 1.0,
  lookZ: 0.6,
  yOffset: 8.6,
};

// A-08（制作人裁决）：月亮 = 相机相对天空锚点。每帧放在相机前方 MOON.dist，
// 屏幕锚点 (ndcX, ndcY) 固定在右上 1/3；月盘直径 = 屏高 × screenFrac。
// makeMoonTexture 里月盘半径 98 / 画布 512 → 月盘直径占 sprite 边长 discFrac。
const MOON = { dist: 65, ndcX: 0.6, ndcY: 0.53, screenFrac: 0.2, discFrac: (98 * 2) / 512 };

const ELEMENT = {
  fire: { primary: '#ff5a1f', bright: '#ffd166', light: '#ff8b45', frame: 'ember', tint: '#ffd0b5' },
  water: { primary: '#1c7dff', bright: '#7ff1ff', light: '#58c8ff', frame: 'frost', tint: '#b8dcff' },
};

const HAZARD = {
  lava: { colors: ['#ff2a06', '#ff7a16', '#ffe27a'], type: 0, opacity: 0.94, light: '#ff6a1a', volume: '#5a1408' },
  water: { colors: ['#0637e8', '#18a8ff', '#bdf8ff'], type: 1, opacity: 0.9, light: '#2aa8ff', volume: '#06235f' },
  acid: { colors: ['#0a3a20', '#1f8a48', '#83d66b'], type: 2, opacity: 0.92, light: '#3fd15c', volume: '#0c3a18' },
};

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform float uTime;
  varying vec3 vDir;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.03 + vec2(7.1, 13.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 lowSky = mix(uTop * 0.72, uMid * 0.64, smoothstep(-0.92, -0.28, h));
    vec3 col = lowSky;
    col = mix(col, uHorizon, smoothstep(-0.24, 0.06, h) * 0.78);
    col = mix(col, uMid, smoothstep(0.06, 0.32, h));
    col = mix(col, uTop, smoothstep(0.3, 0.88, h));

    vec2 q = vec2(d.x * 2.2 + d.z * 1.1, h * 3.4 + d.z * 0.7);
    float n = fbm(q * 1.6 + fbm(q * 0.8 + vec2(0.0, uTime * 0.006)) * 0.6);
    float haze = smoothstep(-0.86, -0.3, h) * (1.0 - smoothstep(-0.22, 0.06, h));
    col += (uHorizon * 0.36 + uGlow * 0.22) * haze * (0.38 + 0.5 * smoothstep(0.3, 0.8, n));

    float band = pow(1.0 - clamp(abs(h + 0.36) * 3.0, 0.0, 1.0), 2.0);
    col += (uHorizon * 0.42 + uGlow * 0.34) * band * (0.3 + 0.55 * smoothstep(0.28, 0.8, n)) * 0.3;

    float neb = smoothstep(0.52, 0.86, fbm(vec2(d.x * 3.0 - d.z * 1.3, h * 2.7 + d.z * 0.8) + vec2(uTime * 0.004, 0.0)));
    col += uGlow * neb * 0.045 * smoothstep(0.02, 0.4, h);

    gl_FragColor = vec4(col, 1.0);
  }
`;

const MIST_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MIST_FRAG = /* glsl */ `
  uniform vec3 uDeep;
  uniform vec3 uGlow;
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.04 + vec2(11.3, 5.7); a *= 0.5; }
    return v;
  }

  void main() {
    vec2 q = vUv * vec2(220.0, 220.0) + vec2(uTime * 0.09, -uTime * 0.07);
    float n = fbm(q * 0.07 + fbm(q * 0.035) * 0.8);
    float m = fbm(q * 0.18 - vec2(uTime * 0.03, 0.0));
    vec3 col = mix(uDeep, uGlow, smoothstep(0.32, 0.8, n));
    col += uGlow * pow(smoothstep(0.5, 0.9, m), 2.0) * 0.35;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const HAZARD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HAZARD_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform vec3 uColorC;
  uniform vec2 uSize;
  uniform float uType;
  uniform float uOpacity;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.03 + vec2(17.1, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vUv * uSize;
    float t = uTime;
    vec3 col;

    if (uType < 0.5) {
      // 熔岩：暗色硬壳 + 流动的亮橙色裂缝
      vec2 q = p * 0.95 + vec2(0.18 * sin(t * 0.3), -t * 0.1);
      float warp = fbm(q * 1.1 + vec2(0.0, t * 0.06));
      float n = fbm(q * 2.1 + vec2(warp * 1.6, -t * 0.08));
      float vein = abs(fbm(q * 3.4 + vec2(n * 1.7, warp) - vec2(0.0, t * 0.16)) - 0.5);
      float crust = smoothstep(0.015, 0.115, vein);
      float hot = smoothstep(0.32, 0.8, n + 0.14 * (1.0 - crust));
      col = mix(uColorA * 0.85, uColorB, hot);
      col = mix(col, uColorC, (1.0 - crust) * 0.62 + smoothstep(0.78, 0.98, hot) * 0.25);
      col += uColorC * pow(1.0 - crust, 3.5) * 0.15;
    } else if (uType < 1.5) {
      // 寒水：清透的蓝色 + 流动的高光水纹
      vec2 q = p * vec2(1.15, 1.35);
      float w = fbm(q * 1.8 + vec2(t * 0.1, -t * 0.06));
      float caustic = abs(fbm(q * 2.9 + vec2(w * 1.5 + t * 0.16, w * 1.5 - t * 0.12)) - 0.5);
      float lines = smoothstep(0.075, 0.0, caustic);
      float deep = smoothstep(0.22, 0.8, w);
      col = mix(uColorA * 0.75, uColorB, deep);
      col += uColorC * lines * 0.5;
      col += uColorC * pow(smoothstep(0.58, 0.92, w), 2.2) * 0.12;
    } else {
      // 酸液：冒泡的毒绿（A-02 降频、去硬 ring、降亮）
      vec2 q = p * vec2(0.62, 0.85);
      float n = fbm(q * 1.45 + vec2(t * 0.06, -t * 0.045));
      float bub = fbm(q * 1.9 + vec2(-t * 0.11, t * 0.07) + n * 1.2);
      float ring = smoothstep(0.62, 0.78, bub);
      col = mix(uColorA * 0.72, uColorB, smoothstep(0.3, 0.76, n));
      col = mix(col, uColorC, ring * 0.38);
    }

    // 靠近池边的自发光描边（A-02：权重 0.32→0.15、宽度 0.04→0.028）
    vec2 e = min(vUv, 1.0 - vUv);
    float edge = 1.0 - smoothstep(0.0, 0.028, min(e.x, e.y));
    col += (uType < 0.5 ? uColorB : uColorC) * edge * 0.15;

    gl_FragColor = vec4(col, uOpacity);
  }
`;

const PORTAL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const PORTAL_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uOpen;
  uniform float uSeed;
  varying vec2 vUv;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.02 + vec2(5.3, 8.1); a *= 0.5; }
    return v;
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 1.0) discard;
    float a = atan(p.y, p.x);
    float t = uTime;
    // A-04 三态分离：锁定态几乎冻结（0.15 倍速），解锁后全速旋涡
    float tt = t * (0.15 + 0.85 * uOpen);

    float sw = fbm(vec2(a * 1.7 + r * 3.0 - tt * 0.7, r * 4.0 - tt * 0.45 + uSeed));
    float sw2 = fbm(vec2(a * 2.5 - r * 3.8 + tt * 0.5, r * 5.0 + tt * 0.3));
    float flow = sw * 0.65 + sw2 * 0.45;
    float m = mix(smoothstep(0.55, 0.88, flow), smoothstep(0.30, 0.78, flow), uOpen);

    vec3 lockedA = vec3(0.018, 0.016, 0.030);
    vec3 lockedB = vec3(0.11, 0.10, 0.17);
    vec3 A = mix(lockedA, uColorA, uOpen);
    vec3 B = mix(lockedB, uColorB, uOpen);

    vec3 col = mix(A * 0.6, B, m);
    float arms = pow(0.5 + 0.5 * sin(a * 3.0 + r * 7.0 - tt * 2.1 + sw * 4.0), 3.0);
    col += B * arms * (0.85 * uOpen * m);

    float rim = smoothstep(0.76, 1.0, r);
    col += B * rim * (0.15 + 0.85 * uOpen);
    col = mix(col, B * 1.35, smoothstep(0.42, 0.0, r) * (0.08 + 0.62 * uOpen));

    gl_FragColor = vec4(col, 0.97);
  }
`;

// A-05 / GD-01 引线：沿管长 UV 注入流向脉冲（板 → 平台，uSpeed 0.55 ≈ 1.6 单位/秒）
const BEAM_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uBase;
  uniform float uPulse;
  varying vec2 vUv;
  void main() {
    float w = pow(max(0.0, sin((vUv.x - uTime * 0.55) * 6.2831853)), 8.0);
    float a = clamp(uBase + uPulse * w, 0.0, 1.0);
    gl_FragColor = vec4(uColor * (1.0 + 0.9 * w), a);
  }
`;

const tmpV1 = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();
const tmpColor = new THREE.Color();
const fpProjV = new THREE.Vector3();

function setScaledColor(target, base, factor) {
  const f = Math.max(0, factor);
  target.setRGB(Math.min(base.r * f, 4), Math.min(base.g * f, 4), Math.min(base.b * f, 4));
}

function makeWispGeometry() {
  const pts = [
    [0, 0],
    [0.085, 0.03],
    [0.145, 0.13],
    [0.13, 0.26],
    [0.075, 0.38],
    [0.02, 0.47],
    [0, 0.52],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, 16);
}

function disposeGroup(group) {
  group.traverse((obj) => {
    if (obj.geometry && !(obj.geometry.userData && obj.geometry.userData.shared)) obj.geometry.dispose();
    const list = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
    for (const m of list) {
      if (m.userData && m.userData.shared) continue;
      m.dispose();
    }
  });
}

export class GameRenderer {
  constructor(container) {
    this.container = container;
    this.w = Math.max(1, container.clientWidth || window.innerWidth);
    this.h = Math.max(1, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.dpr = window.devicePixelRatio || 1;
    this.maxDpr = 1;
    this.dprLevel = 1;
    this._dprInited = false;
    this.dprSafeUntil = 0;
    this.dprSlowFrames = 0;
    this.dprDownPending = false;
    this.dprUpPending = false;
    this.frameTimes = new Float32Array(240);
    this.frameCount = 0;
    this.frameMean60 = 16.7;
    this.vfxTier = 'A';
    this.vfxTierT = 0;
    this.lowTier = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.w, this.h, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    this.canvas = this.renderer.domElement;

    this.mats = getMaterialTextures();
    const maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    for (const map of [this.mats.tops, this.mats.sides]) {
      for (const key of Object.keys(map)) map[key].anisotropy = maxAniso;
    }
    for (const key of Object.keys(this.mats.topMaterials)) this.mats.topMaterials[key].userData.shared = true;
    for (const key of Object.keys(this.mats.sideMaterials)) this.mats.sideMaterials[key].userData.shared = true;
    this.wispGeo = makeWispGeometry();
    this.wispGeo.userData.shared = true;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog('#1c143c', 26, 76);
    this.camera = new THREE.PerspectiveCamera(38, this.w / this.h, 0.1, 240);
    // 第三人称基准 FOV（粒子像素换算用它，避免 FP 60 时 resize 后粒子尺寸走样）
    this.baseFov = FP.FOV_THIRD;
    // 第一人称相机状态（docs/第一人称联机技术方案-v1.md §1.2；全部标量、每帧零分配）
    this.fp = {
      active: false,
      index: 0,
      eye: FP.EYE,
      yaw: 0,
      pitch: FP.PITCH0,
      bobPhase: 0,
      bobW: 0,
      vS: 0,
      bobY: 0,
      bobX: 0,
      landT: -1,
      landS: 0,
      landDip: 0,
      landP: 0,
      vyPeak: 0,
      prevGrounded: true,
      offsetY: 0,
      deathAge: 0,
      deathU: 0,
      deathDrop: 0,
      shakePitch: 0,
      shakeYaw: 0,
      roll: 0,
      fade: 0,
      fadeT: 0,
      fadeDur: FP.RESPAWN_FADE,
      fadeHold: 0,
      respawnFade: false,
      prevAlive: true,
      lastEyeY: 0,
      lastSelfY: 0,
      phase: 'off',
      wonT: -1,
    };
    // 性能环形缓冲（预分配；FP 相机段 + 队友指示段）
    this._fpPerfBuf = new Float32Array(240);
    this._fpPerfN = 0;
    this._fpPerfSum = 0;
    this._allyPerfBuf = new Float32Array(240);
    this._allyPerfN = 0;
    this._allyPerfSum = 0;

    this.time = 0;
    this.levelIndex = 0;
    this.level = LEVELS[0];
    this.theme = this.level.theme;
    this.world = null;
    this.worldGroup = null;
    this.mode = 'attract';
    this.camSeeded = false;
    this.camPos = new THREE.Vector3();
    this.camLook = new THREE.Vector3();
    this.focus = [new THREE.Vector3(), new THREE.Vector3()];
    this.focusInit = false;
    this.distSmooth = null;
    this.leadX = 0;
    this.leadZ = 0;
    this.winT = 0;
    this.shake = 0;
    this.shakeT = 0;
    this.shakeKind = '';
    this.shakeEnabled = true;
    this.celebrate = 0;
    this.celebrateT = 0;
    this.winModalShown = false;
    this.winEchoAcc = 0;
    this.voidEcho = null;
    this.gemEcho = [];
    this._delayed = [];
    this.hazardPulse = null;
    this.focusPad = null;
    this.focusUntil = 0;
    this._evDedupe = [];
    this._subState = [false, false];
    this._subPrev = [false, false];
    this._subInit = false;
    this._state = null;
    this._slabClones = 0;

    this._setupLights();
    this._setupSky();
    this.particles = new ParticleSystem(this.scene, 520);
    this.motes = new AmbientMotes(this.scene, 48);

    this.chars = [createCharacter('fire'), createCharacter('water')];
    this.chars[0].root.visible = false;
    this.chars[1].root.visible = false;
    this.scene.add(this.chars[0].root, this.chars[1].root);
    this.scene.add(this.chars[0].fpAura, this.chars[1].fpAura);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(this.w, this.h), 0.32, 0.45, 0.9);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this._onResize = this._onResize.bind(this);
    window.addEventListener('resize', this._onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this._onResize());
      this.resizeObserver.observe(container);
    }
    this._onResize();
  }

  _setupLights() {
    this.hemi = new THREE.HemisphereLight('#7f86d8', '#2a1a34', 1.15);
    this.scene.add(this.hemi);

    this.key = new THREE.DirectionalLight('#ffd9b5', 2.55);
    this.key.position.set(-7.5, 19, 10.5);
    this.key.target.position.set(0, 0, -0.8);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.camera.left = -12.5;
    this.key.shadow.camera.right = 12.5;
    this.key.shadow.camera.top = 12.5;
    this.key.shadow.camera.bottom = -12.5;
    this.key.shadow.camera.near = 1;
    this.key.shadow.camera.far = 48;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.04;
    this.scene.add(this.key, this.key.target);

    this.fill = new THREE.DirectionalLight('#7f86d8', 0.85);
    this.fill.position.set(10, 8, -9);
    this.scene.add(this.fill);
  }

  _setupSky() {
    const skyMat = new THREE.ShaderMaterial({
      uniforms: {
        uTop: { value: new THREE.Color('#060a22') },
        uMid: { value: new THREE.Color('#22164c') },
        uHorizon: { value: new THREE.Color('#733b78') },
        uGlow: { value: new THREE.Color('#e06a42') },
        uTime: { value: 0 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMat = skyMat;
    const sky = new THREE.Mesh(new THREE.SphereGeometry(130, 40, 24), skyMat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.scene.add(sky);

    // 星空
    const rand = mulberry32(20261216);
    const count = 560;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const toneA = new THREE.Color('#fff2dc');
    const toneB = new THREE.Color('#a9c8ff');
    const toneC = new THREE.Color('#ffc9d8');
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * TAU;
      const r = 78 + rand() * 34;
      const y = Math.abs(u) * 0.95 + 0.02;
      const s = Math.sqrt(1 - y * y) * (rand() > 0.3 ? 1 : -1);
      const x = Math.cos(phi) * s * r;
      const z = Math.sin(phi) * s * r;
      pos[i * 3] = x;
      pos[i * 3 + 1] = y * r * 0.85 + 6;
      pos[i * 3 + 2] = z;
      const pick = rand();
      tmpColor.copy(pick < 0.55 ? toneA : pick < 0.85 ? toneB : toneC);
      const b = 0.45 + rand() * 0.7;
      col[i * 3] = tmpColor.r * b;
      col[i * 3 + 1] = tmpColor.g * b;
      col[i * 3 + 2] = tmpColor.b * b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.starMat = new THREE.PointsMaterial({
      map: this.mats.glow,
      size: 0.52,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.82,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const stars = new THREE.Points(starGeo, this.starMat);
    stars.renderOrder = -9;
    stars.frustumCulled = false;
    this.scene.add(stars);

    // 月亮与星环
    this.moonMat = new THREE.SpriteMaterial({
      map: this.mats.moon,
      color: '#ffd9a8',
      transparent: true,
      depthWrite: false,
      // A-08（制作人裁决）：月亮是相机相对天空锚点，必须永远在画面上（不做深度遮挡判定），
      // 否则游戏机位俯角 ~48° 时射线会先撞到 y=-10.5 的深渊雾海面而把月亮整块吃掉。
      depthTest: false,
      fog: false,
      toneMapped: false,
      opacity: 0.92,
    });
    this.moon = new THREE.Sprite(this.moonMat);
    // A-08：位置/尺寸由 _placeMoon() 每帧按相机重算（相机相对天空锚点），此处只留初值
    this.moon.position.set(0, 0, -MOON.dist);
    this.moon.scale.set(24, 24, 1);
    this.moon.renderOrder = -8;
    this.scene.add(this.moon);

    // 深渊雾海
    this.mistMat = new THREE.ShaderMaterial({
      uniforms: {
        uDeep: { value: new THREE.Color('#12102a') },
        uGlow: { value: new THREE.Color('#482a55') },
        uTime: { value: 0 },
      },
      vertexShader: MIST_VERT,
      fragmentShader: MIST_FRAG,
      depthWrite: true,
      fog: false,
    });
    const mist = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), this.mistMat);
    mist.rotation.x = -Math.PI / 2;
    mist.position.set(0, -10.5, -6);
    mist.renderOrder = -5;
    this.scene.add(mist);
  }

  _applyTheme() {
    const t = this.theme;
    this.skyMat.uniforms.uTop.value.set(t.skyTop);
    this.skyMat.uniforms.uMid.value.set(t.skyMid);
    this.skyMat.uniforms.uHorizon.value.set(t.horizon);
    this.skyMat.uniforms.uGlow.value.set(t.glow);
    this.scene.fog.color.set(t.fog);
    this.scene.fog.near = 26;
    this.scene.fog.far = 78;
    this.hemi.color.set(t.ambient);
    this.hemi.groundColor.set(t.ground);
    this.hemi.intensity = 0.82;
    this.key.color.set('#ffd9b5');
    this.key.intensity = 1.95;
    this.fill.color.set(t.ambient);
    this.fill.intensity = 0.55;
    this.moonMat.color.set(t.moon);
    this.mistMat.uniforms.uDeep.value.set(t.skyTop).lerp(new THREE.Color(t.skyMid), 0.35).multiplyScalar(1.0);
    this.mistMat.uniforms.uGlow.value.set(t.skyMid).lerp(new THREE.Color(t.horizon), 0.4).multiplyScalar(0.72);
    const c = this.level.cameraCenter;
    this.motes.setTheme(t.accent, '#63d8ff', c, 15, 13);
  }

  // ---------------------------------------------------------------------------
  // 关卡加载
  // ---------------------------------------------------------------------------
  loadLevel(levelIndex, initialState, mode = 'play') {
    this.levelIndex = levelIndex;
    this.level = LEVELS[levelIndex];
    this.theme = this.level.theme;
    this._applyTheme();

    if (this.worldGroup) {
      this.scene.remove(this.worldGroup);
      disposeGroup(this.worldGroup);
    }
    this.worldGroup = new THREE.Group();
    this.scene.add(this.worldGroup);
    this.particles.reset();
    this._slabClones = 0;
    this.world = this._buildWorld(this.level, initialState);

    resetCharacterPose(this.chars[0]);
    resetCharacterPose(this.chars[1]);
    this.camSeeded = false;
    this.shake = 0;
    this.shakeT = 0;
    this.shakeKind = '';
    this.celebrate = 0;
    this.celebrateT = 0;
    this.winModalShown = false;
    this.winEchoAcc = 0;
    this.gemEcho.length = 0;
    this._delayed.length = 0;
    this.voidEcho = null;
    this.hazardPulse = null;
    this._evDedupe.length = 0;
    this.focusInit = false;
    this.distSmooth = null;
    this.leadX = 0;
    this.leadZ = 0;
    this.winT = 0;
    this._subInit = false;
    this._subPrev = [false, false];
    this.mode = mode;
    // 第一人称安全阀：任何 loadLevel（本地/联机/重开/下一章/菜单）都回到第三人称 + 基准 FOV
    this.fp.active = false;
    this.fp.wonT = -1;
    this.fp.phase = 'off';
    this.fp.fade = 0;
    this.fp.fadeT = this.fp.fadeDur;
    this.fp.deathAge = 0;
    this.fp.deathDrop = 0;
    this.fp.deathU = 0;
    this.fp.offsetY = 0;
    this.fp.bobPhase = 0;
    this.fp.bobW = 0;
    this.fp.bobY = 0;
    this.fp.bobX = 0;
    this.fp.landT = -1;
    this.fp.landDip = 0;
    this.fp.shakePitch = 0;
    this.fp.shakeYaw = 0;
    this.fp.roll = 0;
    this.fp.prevAlive = true;
    this.fp.prevGrounded = true;
    if (this.camera.fov !== this.baseFov) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    // R9 / A-11：档位切换只在安全空档（关卡加载后 1.5s 内、重生后 0.2s）应用
    this.dprSafeUntil = this.time + 1.5;
  }

  _buildWorld(level, state) {
    const group = this.worldGroup;
    const W = this.mats;
    const rand = mulberry32(4107 + level.index * 113);
    const world = {
      level,
      hazards: [],
      emitters: [],
      hazardLights: [],
      gems: [],
      pads: new Map(),
      platforms: [],
      doors: {},
      beams: [],
      braziers: [],
      floaters: [],
      spinners: [],
      gemMats: {},
    };
    world.gemMats.fire = {
      core: new THREE.MeshStandardMaterial({ color: '#ff5b2e', emissive: '#ff2d00', emissiveIntensity: 2.5, roughness: 0.2, metalness: 0.3 }),
      inner: new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffe7a8').multiplyScalar(1.6), toneMapped: false }),
      wire: new THREE.LineBasicMaterial({ color: new THREE.Color('#ff8a4a').multiplyScalar(1.4), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      glow: '#ff7a36',
    };
    world.gemMats.water = {
      core: new THREE.MeshStandardMaterial({ color: '#35c6ff', emissive: '#0a6cff', emissiveIntensity: 2.6, roughness: 0.18, metalness: 0.32 }),
      inner: new THREE.MeshBasicMaterial({ color: new THREE.Color('#e8fbff').multiplyScalar(1.6), toneMapped: false }),
      wire: new THREE.LineBasicMaterial({ color: new THREE.Color('#66dcff').multiplyScalar(1.4), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      glow: '#4fd4ff',
    };

    for (const s of level.solids) {
      if (s.style === 'obelisk') this._addObelisk(group, s, world);
      else this._addSlab(group, s, rand);
    }
    for (const h of level.hazards) this._addHazard(group, h, world, rand);
    for (const g of level.gems) this._addGem(group, g, world);
    level.platforms.forEach((def, i) => {
      const st = state?.platforms?.[i] ?? { x: def.a[0], y: def.a[1], z: def.a[2], t: 0 };
      this._addPlatform(group, def, st, world);
    });
    for (const pad of level.pads) this._addPad(group, pad, world);
    for (const slot of ['fire', 'water']) {
      world.doors[slot] = this._addDoor(group, level.exits[slot], slot);
    }
    this._addBeams(group, level, world);
    for (const d of level.decor || []) {
      this._addDecorItem(group, d, world, rand);
    }
    this._addBackdrop(group, rand);
    return world;
  }

  _addSlab(group, solid, rand) {
    const style = solid.style === 'balcony' ? 'sand' : solid.style in this.mats.topMaterials ? solid.style : 'sand';
    const w = solid.w;
    const h = solid.top - solid.bottom;
    const d = solid.d;
    const topMat = this.mats.topMaterials[style];
    const sideMat = this.mats.sideMaterials[style];
    const geo = new THREE.BoxGeometry(w, h, d);
    applyBoxUV(geo, w, h, d, 2);
    // A-03④：破 2×2 重复——主地面板（w*d ≥ 20）顶面 4 个顶点（uv 索引 8–11）各加偏移，并克隆顶面材质做微偏（每关 ≤ 4 份）
    let slabTopMat = topMat;
    if (w * d >= 20 && this._slabClones < 4) {
      const uv = geo.attributes.uv;
      for (let i = 0; i < 4; i++) {
        const idx = 8 + i;
        uv.setXY(idx, uv.getX(idx) + ((0.37 * (i + 1)) % 1), uv.getY(idx) + ((0.23 * (i + 1)) % 1));
      }
      uv.needsUpdate = true;
      slabTopMat = topMat.clone();
      const k = 0.96 + rand() * 0.08;
      slabTopMat.color.setRGB(k, k, k);
      this._slabClones++;
    }
    const mesh = new THREE.Mesh(geo, [sideMat, sideMat, slabTopMat, sideMat, sideMat, sideMat]);
    mesh.position.set(solid.x, (solid.top + solid.bottom) / 2, solid.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // 顶部下沿的石质檐口
    if (w * d >= 2.5) {
      const lipGeo = new THREE.BoxGeometry(w + 0.14, 0.16, d + 0.14);
      applyBoxUV(lipGeo, w + 0.14, 0.16, d + 0.14, 2);
      const lip = new THREE.Mesh(lipGeo, [sideMat, sideMat, sideMat, sideMat, sideMat, sideMat]);
      lip.position.set(solid.x, solid.top - 0.14, solid.z);
      lip.castShadow = true;
      lip.receiveShadow = true;
      group.add(lip);
    }

    // 浮岛底部的倒悬岩锥
    if (w * d >= 10 && h >= 1.5) {
      const rockMat = new THREE.MeshStandardMaterial({
        color: style === 'frost' ? '#1b2c40' : style === 'ember' ? '#3a2130' : '#261d38',
        roughness: 1,
        metalness: 0,
      });
      const n = 3 + Math.floor(rand() * 2);
      for (let i = 0; i < n; i++) {
        const rad = 0.55 + rand() * 0.85;
        const hh = 1.5 + rand() * 2.2;
        const cg = new THREE.ConeGeometry(rad, hh, 7, 1);
        const cone = new THREE.Mesh(cg, rockMat);
        cone.rotation.x = Math.PI;
        cone.rotation.y = rand() * TAU;
        cone.position.set(
          solid.x + (rand() - 0.5) * Math.max(0.5, w * 0.55),
          solid.bottom + 0.12 - hh / 2,
          solid.z + (rand() - 0.5) * Math.max(0.5, d * 0.55)
        );
        group.add(cone);
      }
    }
  }

  _addHazard(group, h, world, rand) {
    const spec = HAZARD[h.type];
    const colA = new THREE.Color(spec.colors[0]).multiplyScalar(0.82);
    const colB = new THREE.Color(spec.colors[1]).multiplyScalar(0.92);
    const colC = new THREE.Color(spec.colors[2]).multiplyScalar(1.24);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: rand() * 10 },
        uColorA: { value: colA },
        uColorB: { value: colB },
        uColorC: { value: colC },
        uSize: { value: new THREE.Vector2(h.w, h.d) },
        uType: { value: spec.type },
        uOpacity: { value: spec.opacity },
      },
      vertexShader: HAZARD_VERT,
      fragmentShader: HAZARD_FRAG,
      transparent: true,
      depthWrite: false,
    });
    const surfY = h.deep ? h.y - 0.03 : h.y + 0.022;
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(h.w, h.d), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.set(h.x, surfY, h.z);
    plane.renderOrder = 2;
    group.add(plane);

    if (h.deep) {
      const bedY = h.bedY ?? h.y - 1.75;
      // 河床
      const bedGeo = new THREE.BoxGeometry(h.w, 0.6, h.d);
      applyBoxUV(bedGeo, h.w, 0.6, h.d, 2);
      const side = this.mats.sideMaterials.abyss;
      const bed = new THREE.Mesh(bedGeo, side);
      bed.position.set(h.x, bedY - 0.3, h.z);
      bed.receiveShadow = true;
      group.add(bed);
      // 半透明液体体积
      const volMat = new THREE.MeshBasicMaterial({
        color: spec.volume,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      });
      const vol = new THREE.Mesh(new THREE.BoxGeometry(h.w - 0.04, surfY - bedY, h.d - 0.04), volMat);
      vol.position.set(h.x, (surfY + bedY) / 2, h.z);
      vol.renderOrder = 1;
      group.add(vol);
    } else {
      // 浅池的雕花石沿
      const rimMat = this.mats.sideMaterials.mechanism;
      const rimH = 0.075;
      const rimW = 0.13;
      const y = h.y + rimH / 2 - 0.018;
      const rims = [
        [h.w + rimW * 2, rimH, rimW, h.x, y, h.z - h.d / 2 - rimW / 2 + 0.025],
        [h.w + rimW * 2, rimH, rimW, h.x, y, h.z + h.d / 2 + rimW / 2 - 0.025],
        [rimW, rimH, h.d + 0.02, h.x - h.w / 2 - rimW / 2 + 0.025, y, h.z],
        [rimW, rimH, h.d + 0.02, h.x + h.w / 2 + rimW / 2 - 0.025, y, h.z],
      ];
      for (const [rw, rh, rd, rx, ry, rz] of rims) {
        const rg = new THREE.BoxGeometry(rw, rh, rd);
        applyBoxUV(rg, rw, rh, rd, 2);
        const rim = new THREE.Mesh(rg, rimMat);
        rim.position.set(rx, ry, rz);
        rim.castShadow = false;
        rim.receiveShadow = true;
        group.add(rim);
      }
    }

    if (h.deep || h.w * h.d >= 2.2) {
      const light = new THREE.PointLight(spec.light, h.deep ? 9 : 5, 7.5, 2);
      light.position.set(h.x, h.y + 1.2, h.z);
      group.add(light);
      world.hazardLights.push({ light, base: light.intensity, seed: rand() * 10, type: h.type });
    }
    world.hazards.push({ def: h, mat, seed: rand() * 10 });
    world.emitters.push({
      def: h,
      type: h.type,
      acc: rand() * 0.4,
      rate: h.type === 'lava' ? 0.16 : h.type === 'acid' ? 0.34 : 0.42,
    });
  }

  _addGem(group, g, world) {
    const m = world.gemMats[g.type];
    const holder = new THREE.Group();
    holder.position.set(g.x, g.y, g.z);
    const glowMat = new THREE.SpriteMaterial({
      map: this.mats.glow,
      color: m.glow,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.scale.set(1.55, 1.55, 1);
    // §3.3 / VFX-05：火 = 尖菱形八面体；水 = 圆润多面体 Icosahedron
    const isWater = g.type === 'water';
    const core = new THREE.Mesh(isWater ? new THREE.IcosahedronGeometry(0.255, 0) : new THREE.OctahedronGeometry(0.25, 0), m.core);
    core.scale.set(1, isWater ? 1.1 : 1.36, 1);
    core.castShadow = true;
    const inner = new THREE.Mesh(isWater ? new THREE.IcosahedronGeometry(0.115, 0) : new THREE.OctahedronGeometry(0.115, 0), m.inner);
    inner.scale.set(1, isWater ? 1.12 : 1.42, 1);
    const wire = new THREE.LineSegments(
      new THREE.EdgesGeometry(isWater ? new THREE.IcosahedronGeometry(0.38, 0) : new THREE.OctahedronGeometry(0.38, 0)),
      m.wire
    );
    wire.scale.set(1, isWater ? 1.08 : 1.3, 1);
    holder.add(glow, core, inner, wire);
    group.add(holder);
    world.gems.push({ id: g.id, def: g, holder, core, inner, wire, glowMat, seed: world.gems.length * 1.37 });
  }

  _addPlatform(group, def, st, world) {
    const baseColor = new THREE.Color(def.color);
    const trimMat = new THREE.MeshBasicMaterial({ color: baseColor.clone().multiplyScalar(1.6), toneMapped: false });
    const runeMat = new THREE.MeshBasicMaterial({
      color: baseColor.clone().multiplyScalar(1.8),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mechTop = this.mats.topMaterials.mechanism;
    const mechSide = this.mats.sideMaterials.mechanism;
    const g = new THREE.Group();
    let topCap = null;

    if (def.kind === 'gate') {
      const geo = new THREE.BoxGeometry(def.w, def.h, def.d);
      applyBoxUV(geo, def.w, def.h, def.d, 2);
      const slab = new THREE.Mesh(geo, [mechSide, mechSide, mechTop, mechSide, mechSide, mechSide]);
      slab.castShadow = true;
      slab.receiveShadow = true;
      g.add(slab);
      const capGeo = new THREE.BoxGeometry(def.w + 0.16, 0.16, def.d + 0.16);
      applyBoxUV(capGeo, def.w + 0.16, 0.16, def.d + 0.16, 2);
      topCap = new THREE.Mesh(capGeo, [mechSide, mechSide, mechTop, mechSide, mechSide, mechSide]);
      topCap.position.y = def.h / 2 + 0.06;
      topCap.castShadow = true;
      g.add(topCap);
      const stripH = def.h * 0.64;
      for (const zs of [1, -1]) {
        const zz = zs * (def.d / 2 + 0.016);
        for (const xs of [-1, 1]) {
          const strip = new THREE.Mesh(new THREE.BoxGeometry(0.075, stripH, 0.03), trimMat);
          strip.position.set(xs * def.w * 0.3, 0, zz);
          g.add(strip);
        }
        for (const ys of [-1, 1]) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(def.w * 0.72, 0.055, 0.03), trimMat);
          bar.position.set(0, ys * def.h * 0.33, zz);
          g.add(bar);
        }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.045, 8, 30), runeMat);
        ring.position.set(0, 0, zz + zs * 0.016);
        g.add(ring);
        const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.03, 8, 22), trimMat);
        innerRing.position.set(0, 0, zz + zs * 0.024);
        g.add(innerRing);
      }
      // 闸门顶部的小尖饰
      for (const xs of [-1, 1]) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 4), trimMat);
        spike.position.set(xs * (def.w / 2 - 0.2), def.h / 2 + 0.24, 0);
        spike.rotation.y = Math.PI / 4;
        g.add(spike);
      }
    } else {
      const geo = new THREE.BoxGeometry(def.w, def.h, def.d);
      applyBoxUV(geo, def.w, def.h, def.d, 2);
      const slab = new THREE.Mesh(geo, [mechSide, mechSide, mechTop, mechSide, mechSide, mechSide]);
      slab.castShadow = true;
      slab.receiveShadow = true;
      g.add(slab);
      const topY = def.h / 2 + 0.016;
      const railW = 0.06;
      const railH = 0.05;
      const inset = 0.085;
      const rails = [
        [def.w - 0.08, railH, railW, 0, topY, def.d / 2 - inset],
        [def.w - 0.08, railH, railW, 0, topY, -def.d / 2 + inset],
        [railW, railH, def.d - 0.3, def.w / 2 - inset, topY, 0],
        [railW, railH, def.d - 0.3, -def.w / 2 + inset, topY, 0],
      ];
      for (const [rw, rh, rd, rx, ry, rz] of rails) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, rd), trimMat);
        rail.position.set(rx, ry, rz);
        g.add(rail);
      }
      const rune = new THREE.Mesh(new THREE.CircleGeometry(0.32, 28), runeMat);
      rune.rotation.x = -Math.PI / 2;
      rune.position.y = def.h / 2 + 0.024;
      rune.renderOrder = 3;
      g.add(rune);
      // 顶面四角的小晶石
      for (const xs of [-1, 1]) {
        for (const zs of [-1, 1]) {
          const stud = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), trimMat);
          stud.position.set(xs * (def.w / 2 - 0.2), def.h / 2 + 0.085, zs * (def.d / 2 - 0.2));
          g.add(stud);
        }
      }
    }

    g.position.set(st.x, st.y - def.h / 2, st.z);
    group.add(g);
    const entity = { def, group: g, trimMat, runeMat, topCap, baseColor, seed: world.platforms.length * 0.9 };
    world.platforms.push(entity);
  }

  _addPad(group, pad, world) {
    const baseColor = new THREE.Color(pad.color);
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#292435',
      emissive: baseColor.clone(),
      emissiveIntensity: 1.2,
      roughness: 0.35,
      metalness: 0.35,
    });
    const plateMat = new THREE.MeshStandardMaterial({ color: '#3c3650', roughness: 0.55, metalness: 0.35 });
    const iconMat = new THREE.MeshBasicMaterial({
      map: this.mats.icons[pad.kind],
      color: baseColor.clone().multiplyScalar(1.3),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const root = new THREE.Group();
    root.position.set(pad.x, pad.y, pad.z);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.72, 0.06, 28), plateMat);
    base.position.y = 0.03;
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);
    if (pad.kind === 'latch') {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.045, 0.11), plateMat);
        tooth.position.set(Math.cos(a) * 0.66, 0.035, Math.sin(a) * 0.66);
        tooth.rotation.y = -a;
        root.add(tooth);
      }
    }
    const plateGroup = new THREE.Group();
    root.add(plateGroup);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.045, 28), plateMat);
    disc.position.y = 0.088;
    disc.receiveShadow = true;
    plateGroup.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.048, 10, 40), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.096;
    plateGroup.add(ring);
    const icon = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.58), iconMat);
    icon.rotation.x = -Math.PI / 2;
    icon.position.y = 0.118;
    icon.renderOrder = 3;
    plateGroup.add(icon);
    group.add(root);
    world.pads.set(pad.id, {
      def: pad,
      root,
      plateGroup,
      ringMat,
      iconMat,
      baseColor,
      seed: world.pads.size * 1.7 + (pad.kind === 'latch' ? 0.8 : 0),
      down: 0,
      warn: 0,
      sparkAcc: 0,
    });
  }

  _addDoor(group, exit, slot) {
    const elem = ELEMENT[slot];
    const baseColor = new THREE.Color(elem.primary);
    const brightColor = new THREE.Color(elem.bright).multiplyScalar(1.35);
    const frameMat = new THREE.MeshStandardMaterial({
      map: this.mats.sides[elem.frame],
      color: new THREE.Color(elem.tint),
      roughness: 0.82,
      metalness: 0.06,
    });
    const trimMat = new THREE.MeshBasicMaterial({ color: baseColor.clone().multiplyScalar(1.5), toneMapped: false });
    const finialMat = new THREE.MeshStandardMaterial({
      color: '#2a2238',
      emissive: baseColor.clone(),
      emissiveIntensity: 1.5,
      roughness: 0.25,
      metalness: 0.3,
    });
    const portalMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColorA: { value: new THREE.Color(elem.primary) },
        uColorB: { value: new THREE.Color(elem.bright).multiplyScalar(1.25) },
        uOpen: { value: 0 },
        uSeed: { value: slot === 'fire' ? 1.7 : 4.3 },
      },
      vertexShader: PORTAL_VERT,
      fragmentShader: PORTAL_FRAG,
      transparent: true,
      depthWrite: false,
    });

    const root = new THREE.Group();
    root.position.set(exit.x, exit.y, exit.z);

    const addBox = (w, h, d, x, y, z, mat, cast = true) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      applyBoxUV(geo, w, h, d, 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    };

    addBox(1.95, 0.12, 0.86, 0, 0.06, 0.02, frameMat);
    for (const side of [-1, 1]) {
      addBox(0.24, 1.86, 0.36, side * 0.68, 1.05, 0, frameMat);
      addBox(0.36, 0.14, 0.46, side * 0.68, 0.19, 0, frameMat);
      addBox(0.36, 0.14, 0.46, side * 0.68, 1.91, 0, frameMat);
      // 立柱正面的发光细线
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 1.32, 0.03), trimMat);
      strip.position.set(side * 0.68, 1.08, 0.19);
      root.add(strip);
    }
    addBox(1.86, 0.28, 0.46, 0, 2.08, 0, frameMat);
    addBox(1.14, 0.16, 0.4, 0, 2.3, 0, frameMat);
    addBox(1.0, 0.05, 0.1, 0, 2.375, 0.17, trimMat, false);

    // 传送门椭圆与光环
    const portal = new THREE.Mesh(new THREE.CircleGeometry(0.5, 48), portalMat);
    portal.scale.set(0.86, 1.5, 1);
    portal.position.set(0, 1.08, 0.035);
    portal.renderOrder = 2;
    root.add(portal);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.03, 8, 52), trimMat);
    ring.scale.set(0.86, 1.5, 1);
    ring.position.set(0, 1.08, 0.055);
    root.add(ring);

    // 顶部晶石
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), finialMat);
    finial.scale.set(0.85, 1.35, 0.85);
    finial.position.set(0, 2.56, 0);
    finial.castShadow = true;
    root.add(finial);

    // 入口处的地面小灯带
    const lightStrip = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.025, 0.07), trimMat);
    lightStrip.position.set(0, 0.132, 0.33);
    root.add(lightStrip);

    // A-04④ 门楣三槽：横梁（y 2.30、z 0.21）沿 x = -0.22 / 0 / +0.22；每门只新建 2 个材质
    const slotDim = new THREE.MeshStandardMaterial({ color: '#2a2238', roughness: 0.4, metalness: 0.3 });
    const slotLit = new THREE.MeshStandardMaterial({
      color: '#1a1622',
      emissive: baseColor.clone(),
      emissiveIntensity: 2.0,
      roughness: 0.25,
      metalness: 0.3,
      toneMapped: false,
    });
    const slotGeo = new THREE.OctahedronGeometry(0.055, 0);
    const slots = [];
    for (const sx of [-0.22, 0, 0.22]) {
      const gemSlot = new THREE.Mesh(slotGeo, slotDim);
      gemSlot.scale.set(1, 1.35, 1);
      gemSlot.position.set(sx, 2.3, 0.21);
      root.add(gemSlot);
      slots.push(gemSlot);
    }

    group.add(root);
    return {
      slot,
      root,
      portalMat,
      trimMat,
      finialMat,
      baseColor,
      brightColor,
      finial,
      slots,
      slotDim,
      slotLit,
      openMix: 0,
      inMix: 0,
      emitAcc: 0,
      implodeAcc: 0,
      column: 0,
      colAcc: 0,
      seed: slot === 'fire' ? 0.5 : 2.3,
      exit,
    };
  }

  _addBeams(group, level, world) {
    for (const pad of level.pads) {
      const defs = level.platforms.filter((p) => p.requires.includes(pad.id));
      const col = new THREE.Color(pad.color);
      for (const def of defs) {
        const start = new THREE.Vector3(pad.x, pad.y + 0.28, pad.z);
        const end = new THREE.Vector3(
          (def.a[0] + def.b[0]) / 2,
          Math.max(def.a[1], def.b[1]) + 0.42,
          (def.a[2] + def.b[2]) / 2
        );
        const mid = new THREE.Vector3(
          (start.x + end.x) / 2,
          Math.max(start.y, end.y) + 2.1,
          (start.z + end.z) / 2
        );
        const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
        const geo = new THREE.TubeGeometry(curve, 30, 0.024, 5, false);
        // A-05：idle 下限 0.30 / active 峰值 0.70（base 0.30 + pulse 0.42），沿管长 UV 流向脉冲
        const mat = new THREE.ShaderMaterial({
          uniforms: {
            uColor: { value: col.clone().multiplyScalar(1.18) },
            uTime: { value: 0 },
            uBase: { value: 0.30 },
            uPulse: { value: 0.0 },
          },
          vertexShader: BEAM_VERT,
          fragmentShader: BEAM_FRAG,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
          fog: false,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.renderOrder = 4;
        group.add(mesh);
        world.beams.push({ padId: pad.id, platId: def.id, mat, opacity: 0.30, pulse: 0 });
      }
    }
    // A-05 / GD-01②：待升轮廓——平台未激活时在 b 位置画同尺寸空盒描边（边 0.60 / 面 0.12）
    for (const def of level.platforms) {
      if (def.kind === 'gate') continue; // 闸门从地下升起，不做待升轮廓
      const col = new THREE.Color(def.color);
      const box = new THREE.BoxGeometry(def.w, def.h, def.d);
      const edges = new THREE.EdgesGeometry(box);
      const edgeMat = new THREE.LineBasicMaterial({
        color: col.clone().multiplyScalar(1.25),
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      });
      const edgeMesh = new THREE.LineSegments(edges, edgeMat);
      const fillMat = new THREE.MeshBasicMaterial({
        color: col.clone().multiplyScalar(0.9),
        transparent: true,
        opacity: 0.12,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        fog: false,
      });
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(def.w, def.d), fillMat);
      fill.rotation.x = -Math.PI / 2;
      fill.position.y = def.h / 2 + 0.01;
      fill.renderOrder = 2;
      const ghost = new THREE.Group();
      ghost.add(edgeMesh, fill);
      const topY = def.b[1] + 0.03; // 高于液面
      ghost.position.set(def.b[0], topY - def.h / 2, def.b[2]);
      group.add(ghost);
      box.dispose();
      const pe = world.platforms.find((p) => p.def === def);
      if (pe) {
        pe.ghost = ghost;
        pe.ghostEdge = edgeMat;
        pe.ghostFill = fillMat;
        pe.ghostMix = 1;
      }
    }
  }

  _addBrazier(group, d, world) {
    const root = new THREE.Group();
    root.position.set(d.x, d.y, d.z);
    const stone = this.mats.sideMaterials.mechanism;
    const bronze = new THREE.MeshStandardMaterial({ color: '#b97a3e', emissive: '#5a2a0c', emissiveIntensity: 0.45, roughness: 0.4, metalness: 0.65 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.44, 0.22, 8), stone);
    base.position.y = 0.11;
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 0.66, 8), stone);
    stem.position.y = 0.55;
    stem.castShadow = true;
    root.add(stem);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.17, 0.12, 10), bronze);
    collar.position.y = 0.86;
    root.add(collar);

    // 火盆
    const bowlPts = [
      [0.02, 0.0],
      [0.3, 0.03],
      [0.4, 0.18],
      [0.36, 0.25],
      [0.29, 0.2],
      [0.12, 0.07],
      [0.02, 0.04],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 16), bronze);
    bowl.position.y = 0.9;
    bowl.castShadow = true;
    root.add(bowl);

    const warm = d.tint === 'water';
    const c1 = new THREE.Color(warm ? '#4fd6ff' : '#ff7a1c');
    const c2 = new THREE.Color(warm ? '#c8fbff' : '#ffe27a');
    const flameMat = new THREE.MeshBasicMaterial({
      color: c1.clone().multiplyScalar(1.0),
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: c2.clone().multiplyScalar(1.2),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const flames = [];
    const addFlame = (mat, x, z, sx, sy, rz) => {
      const f = new THREE.Mesh(this.wispGeo, mat);
      f.position.set(x, 1.02, z);
      f.scale.set(sx, sy, sx);
      f.rotation.z = rz;
      f.userData.base = { sx, sy, rz, x, z };
      root.add(f);
      flames.push(f);
    };
    addFlame(flameMat, 0, 0, 1.25, 1.15, 0);
    addFlame(flameMat, -0.15, 0.02, 0.8, 0.78, 0.35);
    addFlame(flameMat, 0.15, 0.02, 0.8, 0.82, -0.35);
    addFlame(coreMat, 0, 0.04, 0.55, 0.72, 0);

    const glowMat = new THREE.SpriteMaterial({
      map: this.mats.glow,
      color: warm ? '#54ccff' : '#ff8a3a',
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const glow = new THREE.Sprite(glowMat);
    glow.position.set(0, 1.25, 0);
    glow.scale.set(0.95, 0.95, 1);
    root.add(glow);

    let light = null;
    if (d.light) {
      light = new THREE.PointLight(warm ? '#59ccff' : '#ff9a4a', 4.2, 6.5, 2);
      light.position.set(0, 1.45, 0.2);
      root.add(light);
    }
    group.add(root);
    world.braziers.push({ root, flames, glowMat, light, base: light ? light.intensity : 0, seed: world.braziers.length * 2.3, def: d });
  }

  // =========================================================================
  // 关卡装饰（非碰撞，只做空间识别与仪式感）
  // 支持：brazier / pillar / banner / runeStone / crystal / runeRing / gear / pipe / guardian
  // =========================================================================
  _decorTint(tint) {
    switch (tint) {
      case 'water':
        return { main: '#4fc8ff', bright: '#c8f7ff', glyph: 'water' };
      case 'gold':
        return { main: '#ffcf6b', bright: '#fff0c2', glyph: 'gold' };
      case 'violet':
        return { main: '#b47cff', bright: '#ead9ff', glyph: 'gold' };
      case 'fire':
      default:
        return { main: '#ff7a3a', bright: '#ffd27a', glyph: 'fire' };
    }
  }

  _addDecorItem(group, d, world, rand) {
    switch (d.type) {
      case 'brazier':
        this._addBrazier(group, d, world);
        break;
      case 'pillar':
        this._addDecorPillar(group, d, world);
        break;
      case 'banner':
        this._addDecorBanner(group, d, world);
        break;
      case 'runeStone':
        this._addDecorRuneStone(group, d, world);
        break;
      case 'crystal':
        this._addDecorCrystal(group, d, world);
        break;
      case 'runeRing':
        this._addDecorRuneRing(group, d, world);
        break;
      case 'gear':
        this._addDecorGear(group, d, world);
        break;
      case 'pipe':
        this._addDecorPipe(group, d, world);
        break;
      case 'guardian':
        this._addDecorGuardian(group, d, world);
        break;
      default:
        void rand;
        break;
    }
  }

  _addDecorPillar(group, d) {
    const style = d.style && this.mats.sideMaterials[d.style] ? d.style : 'sanctum';
    const side = this.mats.sideMaterials[style];
    const tint = this._decorTint(d.tint || 'gold');
    const h = d.h || 2.3;
    const root = new THREE.Group();
    root.position.set(d.x, d.y, d.z);
    const gold = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffcf6b').multiplyScalar(0.95), toneMapped: false });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.43, 0.16, 8), side);
    base.position.y = 0.08;
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);
    const shaftH = Math.max(0.6, h - 0.48);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, shaftH, 10), side);
    shaft.position.y = 0.16 + shaftH / 2;
    shaft.castShadow = true;
    root.add(shaft);
    for (const ry of [0.26, h - 0.34]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.032, 6, 18), gold);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ry;
      root.add(ring);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.14, 0.58), side);
    cap.position.y = h - 0.08;
    cap.castShadow = true;
    cap.receiveShadow = true;
    root.add(cap);
    const cap2 = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.46), side);
    cap2.position.y = h + 0.02;
    cap2.castShadow = true;
    root.add(cap2);
    const orb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.13, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint.main).multiplyScalar(1.22), toneMapped: false })
    );
    orb.position.y = h + 0.25;
    orb.scale.set(1, 1.35, 1);
    root.add(orb);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.mats.glow,
        color: tint.main,
        transparent: true,
        opacity: 0.26,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      })
    );
    glow.position.y = h + 0.25;
    glow.scale.set(0.85, 0.85, 1);
    root.add(glow);
    group.add(root);
  }

  _addDecorBanner(group, d) {
    const tint = this._decorTint(d.tint || 'fire');
    const clothH = d.h || 1.05;
    const poleH = clothH + 0.62;
    const root = new THREE.Group();
    root.position.set(d.x, d.y, d.z);
    root.rotation.y = d.rot || 0;
    const metal = new THREE.MeshStandardMaterial({ color: '#413a52', roughness: 0.5, metalness: 0.55 });
    const gold = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffcf6b').multiplyScalar(0.9), toneMapped: false });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.042, poleH, 6), metal);
    pole.position.set(-0.42, poleH / 2, 0);
    pole.castShadow = true;
    root.add(pole);
    const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.075, 0), gold);
    finial.position.set(-0.42, poleH + 0.08, 0);
    root.add(finial);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.82, 6), metal);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(-0.015, poleH - 0.08, 0);
    arm.castShadow = true;
    root.add(arm);
    const clothMat = new THREE.MeshStandardMaterial({
      color: tint.main,
      emissive: tint.main,
      emissiveIntensity: 0.12,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.58, clothH, 1, 6), clothMat);
    cloth.position.set(-0.02, poleH - 0.14 - clothH / 2, 0.025);
    root.add(cloth);
    for (const ty of [poleH - 0.16, poleH - 0.16 - clothH]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.04, 0.055), gold);
      bar.position.set(-0.02, ty, 0.03);
      root.add(bar);
    }
    const glyphTex = tint.glyph === 'water' ? this.mats.waterGlyph : this.mats.fireGlyph;
    const glyphMat = new THREE.MeshBasicMaterial({
      map: glyphTex,
      color: new THREE.Color(tint.bright).multiplyScalar(1.05),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide,
    });
    const glyph = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.32), glyphMat);
    glyph.position.set(-0.02, poleH - 0.14 - clothH * 0.42, 0.056);
    root.add(glyph);
    group.add(root);
  }

  _addDecorRuneStone(group, d) {
    const tint = this._decorTint(d.tint || 'gold');
    const side = this.mats.sideMaterials.sanctum;
    const root = new THREE.Group();
    root.position.set(d.x, d.y, d.z);
    root.rotation.y = d.rot || 0;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.12, 0.5), side);
    base.position.y = 0.06;
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.82, 0.22), side);
    slab.position.y = 0.5;
    slab.castShadow = true;
    root.add(slab);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.27, 0.22, 4), this.mats.sideMaterials.mechanism);
    cap.rotation.y = Math.PI / 4;
    cap.position.y = 1.02;
    cap.castShadow = true;
    root.add(cap);
    const glyphTex = tint.glyph === 'water' ? this.mats.waterGlyph : tint.glyph === 'fire' ? this.mats.fireGlyph : this.mats.icons.latch;
    const glyphMat = new THREE.MeshBasicMaterial({
      map: glyphTex,
      color: new THREE.Color(tint.bright).multiplyScalar(1.1),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const glyph = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), glyphMat);
    glyph.position.set(0, 0.56, 0.125);
    root.add(glyph);
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.mats.glow,
        color: tint.main,
        transparent: true,
        opacity: 0.2,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      })
    );
    glow.position.set(0, 0.56, 0.14);
    glow.scale.set(0.72, 0.72, 1);
    root.add(glow);
    group.add(root);
  }

  _addDecorCrystal(group, d, world) {
    const tint = this._decorTint(d.tint || 'gold');
    const s = d.scale || 0.8;
    const root = new THREE.Group();
    root.position.set(d.x, d.y, d.z);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(tint.main).multiplyScalar(1.16), toneMapped: false });
    const matB = new THREE.MeshBasicMaterial({ color: new THREE.Color(tint.bright).multiplyScalar(1.1), toneMapped: false });
    const main = new THREE.Mesh(new THREE.OctahedronGeometry(0.32 * s, 0), matB);
    main.scale.set(0.82, 1.9, 0.82);
    main.position.y = 0.58 * s;
    root.add(main);
    const side1 = new THREE.Mesh(new THREE.OctahedronGeometry(0.18 * s, 0), mat);
    side1.scale.set(0.85, 1.75, 0.85);
    side1.position.set(-0.26 * s, 0.36 * s, 0.04 * s);
    side1.rotation.z = 0.34;
    root.add(side1);
    const side2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.14 * s, 0), mat);
    side2.scale.set(0.85, 1.65, 0.85);
    side2.position.set(0.24 * s, 0.3 * s, -0.03 * s);
    side2.rotation.z = -0.3;
    root.add(side2);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.09 * s, 0), new THREE.MeshBasicMaterial({ color: '#fff3d8', toneMapped: false }));
    core.scale.set(0.8, 1.7, 0.8);
    core.position.y = 0.62 * s;
    root.add(core);
    if (!d.air) {
      const rock = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.3 * s, 0),
        new THREE.MeshStandardMaterial({ color: '#2a2238', roughness: 0.95, metalness: 0.02 })
      );
      rock.scale.set(1.3, 0.55, 1.1);
      rock.position.y = 0.06 * s;
      rock.castShadow = true;
      root.add(rock);
    }
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.mats.glow,
        color: tint.main,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      })
    );
    glow.position.y = 0.58 * s;
    glow.scale.set(1.3 * s, 1.3 * s, 1);
    root.add(glow);
    group.add(root);
    world.spinners.push({ mesh: root, axis: 'y', base: d.rot || 0, speed: 0.32 });
  }

  _addDecorRuneRing(group, d, world) {
    const tint = this._decorTint(d.tint || 'gold');
    const R = d.radius || 1;
    const root = new THREE.Group();
    root.position.set(d.x, d.y + 0.04, d.z);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(tint.main).multiplyScalar(1.0),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const mat2 = new THREE.MeshBasicMaterial({
      color: new THREE.Color(tint.bright).multiplyScalar(1.0),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const outer = new THREE.Mesh(new THREE.TorusGeometry(R, 0.028, 6, 64), mat);
    outer.rotation.x = Math.PI / 2;
    outer.renderOrder = 3;
    root.add(outer);
    const inner = new THREE.Mesh(new THREE.TorusGeometry(R * 0.64, 0.018, 6, 48), mat2);
    inner.rotation.x = Math.PI / 2;
    inner.position.y = 0.008;
    inner.renderOrder = 3;
    root.add(inner);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), i % 2 ? mat2 : mat);
      gem.scale.set(1, 1.2, 1);
      gem.position.set(Math.cos(a) * R * 1.0, 0.02, Math.sin(a) * R * 1.0);
      gem.renderOrder = 3;
      root.add(gem);
    }
    group.add(root);
    world.spinners.push({ mesh: root, axis: 'y', base: d.rot || 0, speed: 0.1 });
  }

  _addDecorGear(group, d, world) {
    const cy = d.cy ?? 1.2;
    const r = d.r ?? 0.6;
    const root = new THREE.Group();
    root.position.set(d.x, d.y, d.z);
    root.rotation.y = d.rot || 0;
    const mech = this.mats.sideMaterials.mechanism;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.16, 0.5), mech);
    base.position.y = 0.08;
    base.castShadow = true;
    base.receiveShadow = true;
    root.add(base);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, cy + 0.06, 0.16), mech);
    post.position.y = (cy + 0.06) / 2;
    post.castShadow = true;
    root.add(post);
    const rimMat = new THREE.MeshStandardMaterial({ color: '#b58245', emissive: '#3a210a', emissiveIntensity: 0.3, roughness: 0.42, metalness: 0.6 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#2f3441', roughness: 0.46, metalness: 0.55 });
    const gg = new THREE.Group();
    gg.position.set(0, cy, 0.06);
    const addG = (geo, mat, x, y, z, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.z = rz;
      m.castShadow = true;
      gg.add(m);
      return m;
    };
    addG(new THREE.TorusGeometry(r, r * 0.16, 8, 28), rimMat, 0, 0, 0);
    addG(new THREE.TorusGeometry(r * 0.62, r * 0.075, 6, 24), ironMat, 0, 0, -0.01);
    const hub = addG(new THREE.CylinderGeometry(r * 0.28, r * 0.28, 0.22, 12), rimMat, 0, 0, 0);
    hub.rotation.x = Math.PI / 2;
    hub.rotation.z = 0;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      addG(new THREE.BoxGeometry(r * 0.62, r * 0.13, r * 0.12), ironMat, Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46, 0, a);
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      addG(new THREE.BoxGeometry(r * 0.28, r * 0.24, r * 0.16), rimMat, Math.cos(a) * r * 1.12, Math.sin(a) * r * 1.12, 0, a);
    }
    const hubGem = addG(
      new THREE.OctahedronGeometry(r * 0.15, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffcf6b').multiplyScalar(1.3), toneMapped: false }),
      0,
      0,
      0.14
    );
    hubGem.castShadow = false;
    root.add(gg);
    group.add(root);
    world.spinners.push({ mesh: gg, axis: 'z', base: 0, speed: d.speed ?? 0.45 });
  }

  _addDecorPipe(group, d) {
    const pts = (d.points || []).map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    if (pts.length < 2) return;
    const r = d.radius || 0.09;
    const mat = new THREE.MeshStandardMaterial({
      color: '#8c6d4b',
      emissive: '#2c1c0c',
      emissiveIntensity: 0.2,
      roughness: 0.46,
      metalness: 0.55,
    });
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dir = new THREE.Vector3().subVectors(b, a);
      const len = dir.length();
      if (len < 1e-4) continue;
      dir.normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(up, dir);
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
      seg.position.copy(a).add(b).multiplyScalar(0.5);
      seg.quaternion.copy(q);
      seg.castShadow = true;
      group.add(seg);
      for (const p of [a, b]) {
        const collar = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.32, r * 1.32, r * 0.7, 8), mat);
        collar.position.copy(p);
        collar.quaternion.copy(q);
        group.add(collar);
      }
    }
    for (let i = 1; i < pts.length - 1; i++) {
      const joint = new THREE.Mesh(new THREE.SphereGeometry(r * 1.22, 8, 6), mat);
      joint.position.copy(pts[i]);
      group.add(joint);
    }
  }

  _addDecorGuardian(group, d) {
    const tint = this._decorTint(d.tint || 'fire');
    const k = (d.h || 1.9) / 1.9;
    const root = new THREE.Group();
    root.position.set(d.x, d.y, d.z);
    root.rotation.y = d.rot || 0;
    const stone = this.mats.sideMaterials.sanctum;
    const dark = this.mats.sideMaterials.mechanism;
    const add = (geo, mat, x, y, z, opts = {}) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x * k, y * k, z * k);
      if (opts.scale) m.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
      if (opts.rot) m.rotation.set(opts.rot[0], opts.rot[1], opts.rot[2]);
      m.castShadow = opts.castShadow !== false;
      root.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(0.68, 0.14, 0.56), dark, 0, 0.07, 0);
    add(new THREE.BoxGeometry(0.52, 0.12, 0.44), stone, 0, 0.2, 0);
    add(new THREE.CylinderGeometry(0.23, 0.34, 0.92, 6), stone, 0, 0.76, 0);
    add(new THREE.BoxGeometry(0.13, 0.54, 0.15), stone, -0.31, 0.82, 0.02, { rot: [0, 0, 0.1] });
    add(new THREE.BoxGeometry(0.13, 0.54, 0.15), stone, 0.31, 0.82, 0.02, { rot: [0, 0, -0.1] });
    add(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint.main).multiplyScalar(1.25), toneMapped: false }),
      0,
      0.98,
      0.28,
      { scale: [1, 1.5, 0.45], castShadow: false }
    );
    add(new THREE.SphereGeometry(0.2, 14, 10), stone, 0, 1.32, 0, { scale: [1, 0.96, 0.96] });
    add(new THREE.ConeGeometry(0.25, 0.34, 6), dark, 0, 1.58, 0);
    const halo = add(
      new THREE.TorusGeometry(0.34, 0.034, 6, 28),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint.main).multiplyScalar(1.2), toneMapped: false }),
      0,
      1.36,
      -0.16,
      { castShadow: false }
    );
    halo.renderOrder = 2;
    for (const sx of [-1, 1]) {
      add(
        new THREE.SphereGeometry(0.034, 8, 6),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(tint.bright).multiplyScalar(1.35), toneMapped: false }),
        sx * 0.075,
        1.35,
        0.185,
        { castShadow: false }
      );
    }
    add(new THREE.CylinderGeometry(0.028, 0.036, 1.9, 6), dark, 0.42, 0.96, 0.06);
    add(
      new THREE.OctahedronGeometry(0.11, 0),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint.main).multiplyScalar(1.25), toneMapped: false }),
      0.42,
      1.98,
      0.06,
      { scale: [1, 1.4, 1], castShadow: false }
    );
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: this.mats.glow,
        color: tint.main,
        transparent: true,
        opacity: 0.24,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      })
    );
    glow.position.set(0, 1.05 * k, 0.2 * k);
    glow.scale.set(1.1 * k, 1.1 * k, 1);
    root.add(glow);
    group.add(root);
  }

  _addObelisk(group, s, world) {
    const root = new THREE.Group();
    root.position.set(s.x, s.bottom, s.z);
    const top = s.top;
    const side = this.mats.sideMaterials.sanctum;
    const sideDark = this.mats.sideMaterials.mechanism;
    const addBox = (w, h, d, x, y, z, mat, cast = true) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      applyBoxUV(geo, w, h, d, 2);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    };
    addBox(s.w + 0.28, 0.22, s.d + 0.22, 0, 0.11, 0, sideDark);
    addBox(s.w + 0.06, 0.2, s.d + 0.04, 0, 0.32, 0, side);
    const coneH = 0.85;
    const collarH = 0.16;
    const baseY = 0.42;
    const collarBottom = top - coneH - collarH;
    const shaftH = collarBottom - baseY;
    addBox(s.w * 0.68, shaftH, s.d * 0.68, 0, baseY + shaftH / 2, 0, side);
    addBox(s.w * 0.84, collarH, s.d * 0.84, 0, collarBottom + collarH / 2, 0, sideDark);
    const radius = Math.max(s.w * 0.84, s.d * 0.84) / Math.SQRT2;
    const coneGeo = new THREE.ConeGeometry(radius, coneH, 4, 1);
    applyBoxUV(coneGeo, s.w, coneH, s.d, 2);
    const cone = new THREE.Mesh(coneGeo, sideDark);
    cone.rotation.y = Math.PI / 4;
    cone.position.y = top - coneH / 2;
    cone.castShadow = true;
    root.add(cone);

    // 正面的金色符文与两枚元素徽记
    const gold = new THREE.Color('#ffd27a').multiplyScalar(1.5);
    const goldMat = new THREE.MeshBasicMaterial({ color: gold, toneMapped: false });
    const faceZ = s.d * 0.34 + 0.012;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.07, shaftH * 0.62, 0.02), goldMat);
    bar.position.set(0, baseY + shaftH * 0.56, faceZ);
    root.add(bar);
    for (const zs of [1, -1]) {
      for (const [tex, x, tint] of [
        [this.mats.fireGlyph, -0.17, '#ffb36a'],
        [this.mats.waterGlyph, 0.17, '#8fe6ff'],
      ]) {
        const gmat = new THREE.MeshBasicMaterial({
          map: tex,
          color: new THREE.Color(tint).multiplyScalar(1.35),
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const glyph = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), gmat);
        glyph.position.set(x, baseY + shaftH * 0.62, zs * (faceZ + 0.01));
        if (zs < 0) glyph.rotation.y = Math.PI;
        root.add(glyph);
      }
      const trim = new THREE.Mesh(new THREE.BoxGeometry(s.w * 0.5, 0.05, 0.025), goldMat);
      trim.position.set(0, collarBottom + collarH * 0.5 + 0.22, zs * (s.d * 0.34 + 0.012));
      root.add(trim);
    }

    // 塔尖悬浮水晶
    const gemMat = new THREE.MeshStandardMaterial({ color: '#ffe3a0', emissive: '#ffac3a', emissiveIntensity: 2.2, roughness: 0.2, metalness: 0.3 });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.17, 0), gemMat);
    gem.position.y = top + 0.42;
    root.add(gem);
    world.floaters.push({ mesh: gem, baseY: top + 0.42, amp: 0.1, speed: 1.5, spin: 1.1, seed: 0.4 });
    group.add(root);
  }

  _addBackdrop(group, rand) {
    const rockA = new THREE.MeshStandardMaterial({ color: '#2a2140', roughness: 1, metalness: 0 });
    const rockB = new THREE.MeshStandardMaterial({ color: '#3a2b4f', roughness: 1, metalness: 0 });
    const rockNear = new THREE.MeshStandardMaterial({ color: '#1d1830', roughness: 1, metalness: 0 });
    const t = this.theme;
    const crystalA = new THREE.MeshBasicMaterial({ color: new THREE.Color(t.accent).multiplyScalar(0.95), toneMapped: false });
    const crystalB = new THREE.MeshBasicMaterial({ color: new THREE.Color('#63d8ff').multiplyScalar(0.9), toneMapped: false });
    // A-08：远景 6 颗（挂晶体）+ 前景 4 颗（更暗、做框景）= 10 颗
    const farCount = 6;
    const nearCount = 4;
    for (let i = 0; i < farCount; i++) {
      const angle = (i / farCount) * TAU + (rand() - 0.5) * 0.5;
      const radius = 22 + rand() * 10;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius * 0.82 - 3;
      const y = -3.5 + rand() * 6.0;
      const s = 1.2 + rand() * 1.0;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), rand() > 0.5 ? rockA : rockB);
      rock.scale.set(s, s * (0.5 + rand() * 0.25), s * 0.85);
      rock.position.set(x, y, z);
      rock.rotation.set(rand() * TAU, rand() * TAU, rand() * 0.5);
      group.add(rock);
      for (let k = 0; k < 2; k++) {
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.24 + rand() * 0.16, 0), k === 0 ? crystalA : crystalB);
        c.scale.set(0.8, 1.7 + rand() * 0.8, 0.8);
        c.position.set(x + (rand() - 0.5) * s * 0.9, y + s * 0.52 + 0.25, z + (rand() - 0.5) * s * 0.7);
        c.rotation.z = (rand() - 0.5) * 0.5;
        group.add(c);
      }
    }
    for (let i = 0; i < nearCount; i++) {
      const angle = (i / nearCount) * TAU + 0.6 + (rand() - 0.5) * 0.4;
      const radius = 9.5 + rand() * 3.0;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius * 0.82 - 3;
      const y = -7.6 + rand() * 3.0;
      const s = 1.4 + rand() * 0.8;
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1, 0), rockNear);
      rock.scale.set(s, s * (0.5 + rand() * 0.25), s * 0.85);
      rock.position.set(x, y, z);
      rock.rotation.set(rand() * TAU, rand() * TAU, rand() * 0.5);
      group.add(rock);
    }
  }

  // ---------------------------------------------------------------------------
  // 每帧绘制
  // ---------------------------------------------------------------------------
  _hazardAt(p) {
    if (!p || !p.alive) return null;
    for (const h of this.level.hazards) {
      if (p.y >= h.y - 0.05) continue;
      if (Math.abs(p.x - h.x) <= h.w / 2 && Math.abs(p.z - h.z) <= h.d / 2) return h;
    }
    return null;
  }

  /** VFX-09 水下判据：y + 0.9 < 液面 且 xz 在液体范围内。 */
  _isSubmerged(p) {
    if (!p || !p.alive) return false;
    for (const h of this.level.hazards) {
      if (p.y + 0.9 >= h.y) continue;
      if (Math.abs(p.x - h.x) <= h.w / 2 && Math.abs(p.z - h.z) <= h.d / 2) return true;
    }
    return false;
  }

  /** VFX-07 就位近似判据（仅视觉，不参与 atExit 判定）。 */
  _inExit(p, exit) {
    return !!(
      p &&
      p.alive &&
      p.grounded &&
      Math.abs(p.x - exit.x) <= 0.5 &&
      Math.abs(p.z - exit.z) <= 0.48 &&
      Math.abs(p.y - exit.y) <= 0.28
    );
  }

  /** VFX-09：水下轮廓 sprite 由 characters.js 管；这里管气泡 / 被困首帧 / 获救环。 */
  _updateSubmergedFx(dt, state, sub, tier) {
    for (let i = 0; i < 2; i++) {
      const p = state.players[i];
      const ch = this.chars[i];
      const now = sub[i];
      const prev = this._subInit ? this._subPrev[i] : now;
      const h = this._hazardAt(p);
      if (now && !prev && h) {
        // 被困首帧：12 粒潜于液面下大气泡 + 8 粒液面下贴面环（不穿面）
        const col = h.type === 'water' ? '#bdf8ff' : '#83d66b';
        this.particles.burst(
          { x: p.x, y: p.y + 0.4, z: p.z },
          { color: col, count: 12, speed: 0.35, life: 0.55, size: 0.09, sizeEnd: 0.03, gravity: 0.8, up: 0.5, drag: 2.2, brightness: 0.85 * 1.1, p0: true }
        );
        this.particles.groundRing(p.x, Math.min(p.y + 0.5, h.y - 0.12), p.z, {
          color: col, count: 8, speed: 1.0, life: 0.45, size: 0.12, brightness: 0.8, flat: 1.2, alpha: 0.8, p0: true,
        });
      }
      if (now && h) {
        if (tier !== 'C') {
          ch._bubAcc = (ch._bubAcc || 0) + dt * 5;
          const col = tmpColor.set(h.type === 'water' ? '#bdf8ff' : '#83d66b').multiplyScalar(0.85);
          while (ch._bubAcc >= 1) {
            ch._bubAcc -= 1;
            this.particles.spawn({
              position: { x: p.x + (Math.random() - 0.5) * 0.3, y: p.y + 0.3 + Math.random() * 0.3, z: p.z + (Math.random() - 0.5) * 0.3 },
              velocity: { x: (Math.random() - 0.5) * 0.15, y: 0.4, z: (Math.random() - 0.5) * 0.15 },
              color: { r: col.r, g: col.g, b: col.b },
              life: 0.45,
              sizeStart: 0.06,
              sizeEnd: 0.02,
              alpha: 0.9,
              gravity: 0.8,
              drag: 1.2,
            });
          }
        }
      }
      if (!now && prev && p.alive && p.grounded) {
        // 获救：复用 respawn 环 14 粒（元素色明度 ×1.3）+ 6 粒下落水珠 + 护盾脉冲
        const el = ELEMENT[p.slot];
        this.particles.groundRing(p.x, p.y + 0.06, p.z, {
          color: el.primary, color2: el.bright, count: 14, speed: 2.2, life: 0.55, size: 0.13, brightness: 1.5 * 1.3, flat: 1.5, p0: true,
        });
        this.particles.burst(
          { x: p.x, y: p.y + 0.6, z: p.z },
          { color: '#bdf8ff', color2: '#7ff1ff', count: 6, speed: 1.2, life: 0.4, size: 0.09, gravity: -9, up: 0.4, drag: 0.4, brightness: 1.4, p0: true }
        );
        ch.shieldPulse = 1;
      }
      this._subPrev[i] = now;
    }
    this._subInit = true;
  }

  draw(dt, state, mode = 'play') {
    if (!this.world || !state) return;
    dt = Math.max(0, Math.min(dt, 0.05));
    this.time += dt;
    const time = this.time;
    const world = this.world;
    this.mode = mode;
    this._state = state;
    const tier = this.vfxTier;
    const isAttract = mode === 'attract';
    const frozen = mode === 'paused' || mode === 'won';
    const cheerOn = state.status === 'won';
    // A-01③：菜单 attract 曝光 0.92，游戏 1.0
    this.renderer.toneMappingExposure = isAttract ? 0.92 : 1.0;
    const scaleN = (n) => (tier === 'A' ? n : tier === 'B' ? Math.max(1, Math.round(n * 0.6)) : Math.max(1, Math.round(n * 0.5)));

    // 延迟回调（unlock 的 f13 双环等）
    if (this._delayed.length) {
      for (let i = this._delayed.length - 1; i >= 0; i--) {
        const d = this._delayed[i];
        d.t -= dt;
        if (d.t <= 0) {
          this._delayed.splice(i, 1);
          try {
            d.fn();
          } catch {
            /* ignore */
          }
        }
      }
    }

    this.skyMat.uniforms.uTime.value = time;
    this.mistMat.uniforms.uTime.value = time;

    // ---- 角色 ----
    const sub = this._subState;
    const hideSelf = this.fp.active && mode !== 'attract' && state.status !== 'won';
    const fpIdx = this.fp.index;
    for (let i = 0; i < 2; i++) {
      const p = state.players[i];
      sub[i] = this._isSubmerged(p);
      updateCharacter(this.chars[i], dt, time, p, true, { frozen, cheer: cheerOn, submerged: sub[i], fp: hideSelf && i === fpIdx });
    }
    // 第一人称：自己模型不可见（负向断言），fpAura 镜像 root 本应可见（自光照保留，不双灯）
    for (let i = 0; i < 2; i++) {
      const ch = this.chars[i];
      if (hideSelf && i === fpIdx) {
        ch.root.visible = false;
        ch.fpAura.visible = true;
      } else {
        ch.fpAura.visible = ch.root.visible;
      }
    }
    this._updateSubmergedFx(dt, state, sub, tier);

    // ---- 液体 ----
    for (const h of world.hazards) h.mat.uniforms.uTime.value = time + h.seed;

    // ---- 宝石 ----
    for (let i = 0; i < world.gems.length; i++) {
      const ge = world.gems[i];
      const sg = state.gems[i];
      const collected = sg ? sg.collected : false;
      ge.holder.visible = !collected;
      if (collected) continue;
      const s = ge.seed;
      ge.holder.position.y = ge.def.y + Math.sin(time * 2.1 + s) * 0.08;
      ge.core.rotation.y = time * 1.5 + s;
      ge.inner.rotation.y = -time * 2.3 + s;
      ge.wire.rotation.y = time * 0.7 + s;
      ge.wire.rotation.x = Math.sin(time * 0.8 + s) * 0.25;
      const pulse = 1 + 0.045 * Math.sin(time * 3.2 + s);
      ge.holder.scale.setScalar(pulse);
      ge.glowMat.opacity = 0.42 + 0.09 * Math.sin(time * 3.6 + s);
    }

    // ---- 机关平台 ----
    for (let i = 0; i < world.platforms.length; i++) {
      const pe = world.platforms[i];
      const def = pe.def;
      const st = state.platforms[i];
      pe.group.position.set(st.x, st.y - def.h / 2, st.z);
      if (def.kind === 'gate') {
        const f = 0.22 + st.t * 1.65 + 0.1 * Math.sin(time * 4.2 + pe.seed);
        setScaledColor(pe.trimMat.color, pe.baseColor, f);
        setScaledColor(pe.runeMat.color, pe.baseColor, 0.25 + st.t * 2.1 + 0.15 * Math.sin(time * 5 + pe.seed));
        pe.runeMat.opacity = 0.85;
      } else {
        const f = 0.72 + st.t * 0.5 + 0.1 * Math.sin(time * 3.1 + pe.seed);
        setScaledColor(pe.trimMat.color, pe.baseColor, f);
        setScaledColor(pe.runeMat.color, pe.baseColor, f * 1.15);
        pe.runeMat.opacity = 0.72 + 0.2 * Math.sin(time * 2.4 + pe.seed);
      }
      // A-05 待升轮廓：未激活显示，激活后 200ms 线性淡出到 0
      if (pe.ghost) {
        const show = st.t < 0.05;
        pe.ghostMix = show ? Math.min(1, pe.ghostMix + dt / 0.1) : Math.max(0, pe.ghostMix - dt / 0.2);
        pe.ghost.visible = pe.ghostMix > 0.002;
        if (pe.ghost.visible) {
          pe.ghostEdge.opacity = 0.6 * pe.ghostMix;
          pe.ghostFill.opacity = 0.12 * pe.ghostMix;
        }
      }
    }

    // ---- 踏板 / 符文开关（A-05：idle 1.15 / active 2.0 / 下沉 0.06；VFX-04 预警 3Hz）----
    for (const [id, pe] of world.pads) {
      const active = !!state.triggers[id];
      const targetDown = active ? 0.06 : 0;
      pe.down += (targetDown - pe.down) * (1 - Math.exp(-22 * dt));
      pe.plateGroup.position.y = -pe.down;
      const focused = this.focusPad === id && time < this.focusUntil;
      const warn = pe.warn > 0;
      let ringI = active ? 2.0 + 0.3 * Math.sin(time * 5.2 + pe.seed) : 1.15 + 0.1 * Math.sin(time * 2 + pe.seed);
      if (warn) ringI += 1.0 * (0.5 + 0.5 * Math.sin(time * Math.PI * 2 * 3));
      if (focused) ringI += 0.9 * (0.5 + 0.5 * Math.sin(time * 7.5));
      pe.ringMat.emissiveIntensity = ringI;
      setScaledColor(pe.iconMat.color, pe.baseColor, active ? 2.0 : 1.15);
      pe.iconMat.opacity = active ? 1.0 : 0.78;
      if (warn) {
        pe.iconMat.color.lerp(tmpColor.set('#ff4a2a'), 0.7);
        pe.warn = Math.max(0, pe.warn - dt);
        pe.sparkAcc += dt;
        if (pe.sparkAcc >= 0.12) {
          pe.sparkAcc = 0;
          this.particles.burst(
            { x: pe.def.x, y: pe.def.y + 0.12, z: pe.def.z },
            { color: '#ff7a3a', count: tier === 'C' ? 1 : 3, speed: 1.4, up: 0.3, life: 0.25, size: 0.08, gravity: -0.5, brightness: 1.3, p0: false }
          );
        }
      }
    }

    // ---- 引线光束（A-05：idle 0.30 / active 0.70 + 流向脉冲；focus 板额外提亮）----
    for (const b of world.beams) {
      const active = !!state.triggers[b.padId];
      const focused = this.focusPad === b.padId && time < this.focusUntil;
      const baseTarget = focused ? 0.34 : 0.30;
      const pulseTarget = active || focused ? 0.42 : 0.0;
      b.opacity += (baseTarget - b.opacity) * (1 - Math.exp(-6 * dt));
      b.pulse += (pulseTarget - b.pulse) * (1 - Math.exp(-6 * dt));
      b.mat.uniforms.uBase.value = b.opacity;
      b.mat.uniforms.uPulse.value = b.pulse;
      b.mat.uniforms.uTime.value = time;
      b.mat.opacity = b.opacity;
    }

    // ---- 传送门（A-04 双态 + 门楣三槽；VFX-07 就位 / 门柱）----
    const allReady =
      state.unlocked.fire && state.unlocked.water && this._inExit(state.players[0], this.level.exits.fire) && this._inExit(state.players[1], this.level.exits.water);
    for (const slot of ['fire', 'water']) {
      const door = world.doors[slot];
      const unlocked = !!state.unlocked[slot];
      door.openMix += ((unlocked ? 1 : 0) - door.openMix) * (1 - Math.exp(-5.5 * dt));
      const open = door.openMix;
      door.portalMat.uniforms.uTime.value = time;
      door.portalMat.uniforms.uOpen.value = open;
      const pulse = 0.5 + 0.5 * Math.sin(time * 4.6 + door.seed);
      const inExit = this._inExit(state.players[slot === 'fire' ? 0 : 1], door.exit) && unlocked;
      door.inMix += ((inExit ? 1 : 0) - door.inMix) * (1 - Math.exp(-9 * dt));
      const inK = door.inMix;
      // 就位：门环 0.8s 周期脉动（双人就位追加 0.55）
      const readyPulse = inK * (allReady ? 0.55 : 0.35) * (0.5 + 0.5 * Math.sin((time * Math.PI * 2) / 0.8));
      setScaledColor(door.trimMat.color, door.baseColor, 0.12 + open * 1.30 + open * pulse * 0.20 + readyPulse);
      door.finialMat.emissiveIntensity = 0.10 + open * 1.85 + open * pulse * 0.25 + inK * 0.4;
      door.finial.rotation.y = time * 1.1 + door.seed;
      door.finial.position.y = 2.56 + Math.sin(time * 1.8 + door.seed) * 0.045;
      // 门楣三槽：只读 state.gems 统计本 slot 已收集数（不写回）
      let got = 0;
      for (let gi = 0; gi < state.gems.length; gi++) {
        const g = state.gems[gi];
        if (g.type === slot && g.collected) got++;
      }
      for (let si = 0; si < door.slots.length; si++) {
        const mat = si < got ? door.slotLit : door.slotDim;
        if (door.slots[si].material !== mat) door.slots[si].material = mat;
      }
      if (open > 0.55) {
        door.emitAcc += dt * 9;
        while (door.emitAcc > 1) {
          door.emitAcc -= 1;
          const col = tmpColor.set(ELEMENT[slot].bright).multiplyScalar(1.7);
          this.particles.spawn({
            position: { x: door.exit.x + (Math.random() - 0.5) * 0.8, y: door.exit.y + 0.4 + Math.random() * 1.1, z: door.exit.z + 0.1 + (Math.random() - 0.5) * 0.2 },
            velocity: { x: (Math.random() - 0.5) * 0.5, y: 0.8 + Math.random() * 1.2, z: 0.2 + Math.random() * 0.4 },
            color: { r: col.r, g: col.g, b: col.b },
            life: 0.9 + Math.random() * 0.5,
            sizeStart: 0.1 + Math.random() * 0.08,
            sizeEnd: 0.02,
            alpha: 0.95,
            gravity: 0.8,
            drag: 0.6,
          });
        }
      }
      // VFX-07：就位门心内收微粒（5 粒/秒；双人就位 8 粒/秒）
      if (inK > 0.3 && tier !== 'C') {
        door.implodeAcc += dt * (allReady ? 8 : 5);
        while (door.implodeAcc >= 1) {
          door.implodeAcc -= 1;
          this.particles.implode(
            { x: door.exit.x, y: door.exit.y + 1.08, z: door.exit.z + 0.1 },
            { color: ELEMENT[slot].bright, count: 1, radius: 0.55, life: 0.3, size: 0.08, brightness: 1.5 * 1.1, p0: true }
          );
        }
      }
      // VFX-07：unlock 后 0.6s 门柱上升流（10 粒/秒；C 档 5 粒/秒）
      if (door.column > 0) {
        door.column = Math.max(0, door.column - dt);
        door.colAcc += dt * (tier === 'C' ? 5 : 10);
        while (door.colAcc >= 1) {
          door.colAcc -= 1;
          const col = tmpColor.set(ELEMENT[slot].bright).multiplyScalar(1.6 * 1.1);
          this.particles.spawn({
            position: { x: door.exit.x + (Math.random() - 0.5) * 0.6, y: door.exit.y + 0.15 + Math.random() * 0.4, z: door.exit.z + 0.12 + (Math.random() - 0.5) * 0.3 },
            velocity: { x: (Math.random() - 0.5) * 0.3, y: 1.8, z: 0.2 },
            color: { r: col.r, g: col.g, b: col.b },
            life: 0.8,
            sizeStart: 0.1,
            sizeEnd: 0.02,
            alpha: 0.95,
            gravity: 0.2,
            drag: 1.0,
          });
        }
      }
    }

    // ---- 火盆火焰 ----
    for (const br of world.braziers) {
      for (let i = 0; i < br.flames.length; i++) {
        const f = br.flames[i];
        const b = f.userData.base;
        const k = 1 + 0.16 * Math.sin(time * 10.5 + i * 2.1 + br.seed) + 0.08 * Math.sin(time * 16.7 + i * 1.3);
        f.scale.set(b.sx * (1 + 0.06 * Math.sin(time * 7 + i)), b.sy * k, b.sx * (1 + 0.06 * Math.cos(time * 7.4 + i)));
        f.rotation.z = b.rz + 0.12 * Math.sin(time * 8 + i * 1.7 + br.seed);
        f.rotation.x = 0.06 * Math.sin(time * 6.3 + i);
      }
      br.glowMat.opacity = 0.16 + 0.04 * Math.sin(time * 9 + br.seed);
      if (br.light) br.light.intensity = br.base * (0.88 + 0.1 * Math.sin(time * 11 + br.seed) + 0.05 * Math.sin(time * 19.3 + br.seed));
    }

    // ---- 悬浮水晶 ----
    for (const f of world.floaters) {
      f.mesh.position.y = f.baseY + Math.sin(time * f.speed + f.seed) * f.amp;
      f.mesh.rotation.y = time * f.spin + f.seed;
    }

    // ---- 关卡装饰的缓慢旋转（齿轮 / 符文环 / 水晶簇）----
    for (const sp of world.spinners || []) {
      sp.mesh.rotation[sp.axis] = sp.base + time * sp.speed;
    }

    // ---- 液体点光源呼吸（+ VFX-06 死亡脉冲）----
    if (this.hazardPulse) {
      this.hazardPulse.t -= dt;
      if (this.hazardPulse.t <= 0) this.hazardPulse = null;
    }
    for (const hl of world.hazardLights) {
      let inten = hl.base * (0.88 + 0.1 * Math.sin(time * (hl.type === 'lava' ? 2.6 : 1.8) + hl.seed) + 0.04 * Math.sin(time * 6.1 + hl.seed));
      if (this.hazardPulse && this.hazardPulse.light === hl) inten *= 1 + 0.45 * (this.hazardPulse.t / 0.35);
      hl.light.intensity = inten;
    }

    // ---- 火盆与液体表面的粒子（B 档 ×0.6，C 档停掉环境发射器）----
    if (tier !== 'C') {
      const envK = tier === 'B' ? 0.6 : 1;
      for (const br of world.braziers) {
        br.emitAcc = (br.emitAcc || 0) + dt * 5.2 * envK;
        while (br.emitAcc > 1) {
          br.emitAcc -= 1;
          const warm = br.def.tint === 'water';
          const col = tmpColor.set(warm ? (Math.random() > 0.4 ? '#6fe0ff' : '#c8fbff') : Math.random() > 0.4 ? '#ff9a3a' : '#ffe28a').multiplyScalar(1.8);
          this.particles.spawn({
            position: { x: br.def.x + (Math.random() - 0.5) * 0.28, y: br.def.y + 1.35 + Math.random() * 0.2, z: br.def.z + (Math.random() - 0.5) * 0.28 },
            velocity: { x: (Math.random() - 0.5) * 0.5, y: 1.1 + Math.random() * 1.2, z: (Math.random() - 0.5) * 0.5 },
            color: { r: col.r, g: col.g, b: col.b },
            life: 0.9 + Math.random() * 0.8,
            sizeStart: 0.1 + Math.random() * 0.08,
            sizeEnd: 0.015,
            alpha: 0.9,
            gravity: 0.7,
            drag: 0.7,
          });
        }
      }
      for (const em of world.emitters) {
        em.acc -= dt;
        if (em.acc > 0) continue;
        em.acc += (em.rate / envK) * (0.6 + Math.random() * 0.8);
        const h = em.def;
        const px = h.x + (Math.random() - 0.5) * (h.w - 0.3);
        const pz = h.z + (Math.random() - 0.5) * (h.d - 0.3);
        if (em.type === 'lava') {
          const col = tmpColor.set(Math.random() > 0.5 ? '#ff9a2e' : '#ffe08a').multiplyScalar(2.0);
          this.particles.spawn({
            position: { x: px, y: h.y + 0.08, z: pz },
            velocity: { x: (Math.random() - 0.5) * 0.5, y: 0.6 + Math.random() * 1.3, z: (Math.random() - 0.5) * 0.5 },
            color: { r: col.r, g: col.g, b: col.b },
            life: 1.0 + Math.random() * 0.8,
            sizeStart: 0.11 + Math.random() * 0.09,
            sizeEnd: 0.015,
            alpha: 0.9,
            gravity: 0.6,
            drag: 0.8,
          });
        } else if (em.type === 'acid') {
          const col = tmpColor.set(Math.random() > 0.4 ? '#8dff5a' : '#e2ff9a').multiplyScalar(1.7);
          this.particles.spawn({
            position: { x: px, y: h.y + 0.03, z: pz },
            velocity: { x: (Math.random() - 0.5) * 0.25, y: 0.35 + Math.random() * 0.6, z: (Math.random() - 0.5) * 0.25 },
            color: { r: col.r, g: col.g, b: col.b },
            life: 0.7 + Math.random() * 0.6,
            sizeStart: 0.08 + Math.random() * 0.06,
            sizeEnd: 0.012,
            alpha: 0.8,
            gravity: 0.3,
            drag: 1.1,
          });
        } else {
          const col = tmpColor.set('#a8f0ff').multiplyScalar(1.3);
          this.particles.spawn({
            position: { x: px, y: h.y + 0.03, z: pz },
            velocity: { x: (Math.random() - 0.5) * 0.2, y: 0.3 + Math.random() * 0.45, z: (Math.random() - 0.5) * 0.2 },
            color: { r: col.r, g: col.g, b: col.b },
            life: 0.6 + Math.random() * 0.5,
            sizeStart: 0.06 + Math.random() * 0.05,
            sizeEnd: 0.012,
            alpha: 0.7,
            gravity: 0.25,
            drag: 1.2,
          });
        }
      }
    }

    // ---- VFX-06 深渊流光余波（0.3s，8 粒/秒）----
    if (this.voidEcho) {
      const e = this.voidEcho;
      e.t -= dt;
      if (e.t <= 0) this.voidEcho = null;
      else {
        e.acc = (e.acc || 0) + dt * 8;
        while (e.acc >= 1) {
          e.acc -= 1;
          const col = tmpColor.set(Math.random() > 0.5 ? '#e6dcff' : '#9b8cff').multiplyScalar(1.9 * 1.1);
          this.particles.spawn({
            position: { x: e.x + (Math.random() - 0.5) * 0.5, y: e.y, z: e.z + (Math.random() - 0.5) * 0.5 },
            velocity: { x: (Math.random() - 0.5) * 0.4, y: 3.2, z: (Math.random() - 0.5) * 0.4 },
            color: { r: col.r, g: col.g, b: col.b },
            life: 0.5,
            sizeStart: 0.11,
            sizeEnd: 0.02,
            alpha: 0.95,
            gravity: -1.0,
            drag: 1.4,
          });
        }
      }
    }

    // ---- VFX-05 最后一块宝石的上升光屑（≤3 项轻队列，6 粒/秒 × 0.5s）----
    for (let i = this.gemEcho.length - 1; i >= 0; i--) {
      const e = this.gemEcho[i];
      e.t -= dt;
      if (e.t <= 0) {
        this.gemEcho.splice(i, 1);
        continue;
      }
      e.acc = (e.acc || 0) + dt * 6;
      while (e.acc >= 1) {
        e.acc -= 1;
        const col = tmpColor.set(ELEMENT[e.slot].bright).multiplyScalar(1.8);
        this.particles.spawn({
          position: { x: e.x + (Math.random() - 0.5) * 0.5, y: e.y + 0.2, z: e.z + (Math.random() - 0.5) * 0.5 },
          velocity: { x: (Math.random() - 0.5) * 0.3, y: 1.2, z: (Math.random() - 0.5) * 0.3 },
          color: { r: col.r, g: col.g, b: col.b },
          life: 0.55,
          sizeStart: 0.09,
          sizeEnd: 0.02,
          alpha: 0.95,
          gravity: 0.4,
          drag: 1.0,
        });
      }
    }

    // ---- VFX-01 过关庆祝：固定时间表（t=0 双门共鸣 → 0.10 金环 → 0.22/0.34 左右对称礼花 → 0.46 收束）----
    if (this.celebrate > 0) {
      this.celebrate -= dt;
      const prevT = this.celebrateT;
      this.celebrateT += dt;
      const c = this.level.cameraCenter;
      const exF = this.level.exits.fire;
      const exW = this.level.exits.water;
      const stopped = this.winModalShown || this.celebrateT > 0.95;
      const once = (t, fn) => {
        if (prevT < t && this.celebrateT >= t) fn();
      };
      if (!stopped) {
        once(0, () => {
          const pairs = [
            ['fire', exF],
            ['water', exW],
          ];
          for (const [slot, exit] of pairs) {
            const el = ELEMENT[slot];
            const o = { x: exit.x, y: exit.y + 1.15, z: exit.z + 0.15 };
            this.particles.burst(o, {
              color: el.primary, color2: el.bright, count: tier === 'C' ? 12 : 22, speed: 3.0, life: 0.9, size: 0.18, gravity: 0.6, up: 1.6, drag: 1.6, brightness: 1.9 * 1.1, p0: true,
            });
            this.particles.groundRing(exit.x, exit.y + 0.1, exit.z, {
              color: el.bright, color2: el.primary, count: 10, speed: 2.6, life: 0.6, size: 0.14, gravity: 0.2, brightness: 1.5 * 1.1, flat: 0.6, p0: true,
            });
          }
        });
        if (tier === 'A') {
          once(0.10, () => {
            this.particles.burst({ x: c.x, y: 3.4, z: c.z }, {
              color: '#ffcf6b', color2: '#ffe6b0', count: 26, speed: 4.2, life: 0.8, size: 0.16, gravity: 0.2, up: 0.2, ring: true, flat: 0.9, brightness: 2.0, p0: true,
            });
          });
        }
        once(0.22, () => {
          const n = tier === 'C' ? 16 : 28;
          this.particles.burst({ x: c.x - 3.9, y: 3.5, z: c.z + 0.6 }, {
            color: '#ff8a3a', color2: '#ffe28a', count: n, speed: 5.0, life: 1.1, size: 0.2, gravity: -2.6, up: 2.0, drag: 1.5, brightness: 1.8 * 1.1, p0: true,
          });
          this.particles.burst({ x: c.x + 3.9, y: 3.5, z: c.z + 0.6 }, {
            color: '#45c8ff', color2: '#d6fbff', count: n, speed: 5.0, life: 1.1, size: 0.2, gravity: -2.6, up: 2.0, drag: 1.5, brightness: 1.8 * 1.1, p0: true,
          });
        });
        if (tier === 'A') {
          once(0.34, () => {
            this.particles.burst({ x: c.x - 3.3, y: 4.3, z: c.z + 0.6 }, {
              color: '#45c8ff', color2: '#d6fbff', count: 22, speed: 4.2, life: 1.0, size: 0.18, gravity: -2.4, up: 1.8, drag: 1.5, brightness: 1.7 * 1.1, p0: true,
            });
            this.particles.burst({ x: c.x + 3.3, y: 4.3, z: c.z + 0.6 }, {
              color: '#ff8a3a', color2: '#ffe28a', count: 22, speed: 4.2, life: 1.0, size: 0.18, gravity: -2.4, up: 1.8, drag: 1.5, brightness: 1.7 * 1.1, p0: true,
            });
          });
          once(0.46, () => {
            this.particles.burst({ x: c.x, y: 3.0, z: c.z + 0.4 }, {
              color: '#ffe6b0', count: 12, speed: 2.2, life: 0.8, size: 0.14, gravity: -3.0, up: 0.8, brightness: 1.8 * 1.1, p0: true,
            });
          });
        }
      } else {
        // 余韵：从弹窗出现时刻起算，≤ 8 粒/秒（非 P0，主爆不再生成）
        if (tier !== 'C') {
          this.winEchoAcc += dt * 8;
          while (this.winEchoAcc >= 1) {
            this.winEchoAcc -= 1;
            const slot = Math.random() < 0.5 ? 'fire' : 'water';
            const exit = this.level.exits[slot];
            const col = tmpColor.set(ELEMENT[slot].bright).multiplyScalar(1.5);
            this.particles.spawn({
              position: { x: exit.x + (Math.random() - 0.5) * 0.7, y: exit.y + 0.5 + Math.random() * 1.0, z: exit.z + 0.12 },
              velocity: { x: (Math.random() - 0.5) * 0.3, y: 1.0 + Math.random() * 0.4, z: 0.1 },
              color: { r: col.r, g: col.g, b: col.b },
              life: 1.1,
              sizeStart: 0.1,
              sizeEnd: 0.02,
              alpha: 0.9,
              gravity: 0.4,
              drag: 0.8,
            });
          }
        }
      }
    }

    this.motes.setAttract(isAttract);
    this.motes.update(time);
    const heads = [
      { x: state.players[0].x, y: state.players[0].y + 0.95, z: state.players[0].z },
      { x: state.players[1].x, y: state.players[1].y + 0.95, z: state.players[1].z },
    ];
    this.particles.update(dt, heads);
    this._updateCamera(dt, state, mode);
    this._perfTick(dt);
    this.composer.render();
  }

  _updateCamera(dt, state, mode) {
    // 第一人称分支：仅 fp.active 时进入（联机 play / paused 冻结；过关走显式交接）
    if (this.fp.active && (mode === 'play' || mode === 'paused') && state.status !== 'won') {
      this._updateFpCamera(dt, state, mode === 'paused');
      return;
    }
    if (this.fp.active && state.status === 'won' && mode !== 'attract') {
      this._fpHandoffToWon(dt);
    }
    const center = this.level.cameraCenter;
    const t = this.time;
    const dtc = 1 - Math.exp(-(this.camSeeded ? 4.4 : 999) * dt);

    if (mode === 'attract') {
      // R4 / A-01：a=0.16·sin(0.11t)、dist 16.6+0.5·sin(0.17t)、目标 lookX,+1.0,+0.6、y+8.6
      this._attractPose(t, tmpV1, tmpV2);
      const k = 1 - Math.exp(-(this.camSeeded ? 2.2 : 999) * dt);
      this.camPos.lerp(tmpV1, k);
      this.camLook.lerp(tmpV2, k);
    } else {
      const ps = state.players;
      // A8①：hold-last focus（死亡期间不更新，目标点恒取两人中点）
      if (!this.focusInit) {
        for (let i = 0; i < 2; i++) this.focus[i].set(ps[i].x, ps[i].y, ps[i].z);
        this.focusInit = true;
        this.winT = 0;
        this.distSmooth = null;
      }
      for (let i = 0; i < 2; i++) {
        const p = ps[i];
        if (p.alive) this.focus[i].lerp(tmpV1.set(p.x, p.y, p.z), 1 - Math.exp(-12 * dt));
      }
      const dx = Math.abs(ps[0].x - ps[1].x);
      const dz = Math.abs(ps[0].z - ps[1].z);
      const spread = Math.max(dx, dz * 1.1, 0.5 * (dx + dz));
      const baseDist = Math.min(22.8, 18.2 + Math.max(0, spread - 3.5) * 0.9);
      let tx;
      let ty;
      let tz;
      let distTarget;
      let distRate;
      if (state.status === 'won') {
        // A9：目标由 level.exits 现算；两拍收束（0–0.45s 拉远，2.8s 后缓推近）
        this.winT += dt;
        const ef = this.level.exits.fire;
        const ew = this.level.exits.water;
        const mx = (ef.x + ew.x) / 2;
        const my = (ef.y + ew.y) / 2;
        const mz = (ef.z + ew.z) / 2;
        if (this.winT < 2.8) {
          tx = mx;
          ty = my + 0.6;
          tz = mz + 2.3;
          distTarget = baseDist + 1.4;
        } else {
          tx = mx;
          ty = my + 0.9;
          tz = mz + 1.6;
          distTarget = baseDist - 0.4;
        }
        distRate = this.winT < 0.45 ? 2.2 : this.winT >= 2.8 ? 1.2 : 4.4;
      } else {
        const mx = (this.focus[0].x + this.focus[1].x) / 2;
        const my = (this.focus[0].y + this.focus[1].y) / 2;
        const mz = (this.focus[0].z + this.focus[1].z) / 2;
        // A8②：前瞻（两人都活着且同向）
        let leadX = 0;
        let leadZ = 0;
        if (ps[0].alive && ps[1].alive) {
          const vx = (ps[0].vx + ps[1].vx) / 2;
          const vz = (ps[0].vz + ps[1].vz) / 2;
          const sameX = ps[0].vx * ps[1].vx >= 0 || Math.abs(ps[0].vx) < 0.5 || Math.abs(ps[1].vx) < 0.5;
          const sameZ = ps[0].vz * ps[1].vz >= 0 || Math.abs(ps[0].vz) < 0.5 || Math.abs(ps[1].vz) < 0.5;
          if (sameX) leadX = THREE.MathUtils.clamp(vx * 0.1, -0.55, 0.55);
          if (sameZ) leadZ = THREE.MathUtils.clamp(vz * 0.1, -0.55, 0.55);
        }
        this.leadX += (leadX - this.leadX) * (1 - Math.exp(-6 * dt));
        this.leadZ += (leadZ - this.leadZ) * (1 - Math.exp(-6 * dt));
        tx = center.x * 0.58 + THREE.MathUtils.clamp(mx, center.x - 3.3, center.x + 3.3) * 0.42 + this.leadX;
        tz = center.z * 0.6 + THREE.MathUtils.clamp(mz, center.z - 2.6, center.z + 2.6) * 0.4 + this.leadZ;
        ty = center.y * 0.55 + my * 0.3 + 0.45;
        distTarget = baseDist;
        distRate = 2.2; // A8④：dist 解耦
      }
      if (this.distSmooth == null) this.distSmooth = distTarget;
      this.distSmooth += (distTarget - this.distSmooth) * (1 - Math.exp(-distRate * dt));
      const dist = this.distSmooth;
      tmpV2.set(tx, ty, tz);
      tmpV1.set(tx, ty + dist * 0.745, tz + dist * 0.667);
      this.camPos.lerp(tmpV1, dtc);
      this.camLook.lerp(tmpV2, dtc);
    }
    this.camSeeded = true;

    this.camera.position.copy(this.camPos);
    // A8③：多频正弦波形（26/41/32Hz，衰减 rate 8）+ kind='down' 单向冲量
    this.shakeT += dt;
    if (this.shake > 0.001) {
      const ts = this.shakeT;
      const s = this.shake;
      this.camera.position.x += s * Math.sin(ts * 163 + 1.7);
      this.camera.position.y += s * 0.55 * Math.sin(ts * 257 + 0.3);
      this.camera.position.z += s * 0.40 * Math.sin(ts * 205 + 2.9);
      if (this.shakeKind === 'down') this.camera.position.y -= 0.6 * s * Math.exp(-18 * ts);
      this.shake *= Math.exp(-8 * dt);
    } else {
      this.shake = 0;
    }
    this.camera.lookAt(this.camLook);
    this._placeMoon();
  }

  /** 第一人称开关：main 只在联机开局调 true、离开/回菜单/旧服务器调 false。 */
  setFirstPerson(active, index = 0, yaw0 = 0) {
    const fp = this.fp;
    if (active) {
      fp.active = true;
      fp.index = index | 0;
      fp.yaw = yaw0;
      fp.pitch = FP.PITCH0;
      fp.bobPhase = 0;
      fp.bobW = 0;
      fp.vS = 0;
      fp.bobY = 0;
      fp.bobX = 0;
      fp.landT = -1;
      fp.landS = 0;
      fp.landDip = 0;
      fp.landP = 0;
      fp.vyPeak = 0;
      fp.prevGrounded = true;
      fp.deathAge = 0;
      fp.deathDrop = 0;
      fp.deathU = 0;
      fp.shakePitch = 0;
      fp.shakeYaw = 0;
      fp.roll = 0;
      fp.prevAlive = true;
      fp.fade = 1;
      fp.fadeT = 0;
      fp.fadeDur = FP.ENTER_FADE;
      fp.fadeHold = 0;
      fp.respawnFade = false;
      fp.wonT = -1;
      fp.phase = 'enter';
      this.shake = 0;
      this.shakeT = 0;
      this.shakeKind = '';
      if (this.camera.fov !== FP.FOV) {
        this.camera.fov = FP.FOV;
        this.camera.updateProjectionMatrix();
      }
    } else {
      fp.active = false;
      fp.index = 0;
      fp.wonT = -1;
      fp.phase = 'off';
      fp.fade = 0;
      fp.fadeT = fp.fadeDur;
      fp.offsetY = 0;
      fp.bobY = 0;
      fp.bobX = 0;
      fp.roll = 0;
      fp.shakePitch = 0;
      fp.shakeYaw = 0;
      if (this.camera.fov !== this.baseFov) {
        this.camera.fov = this.baseFov;
        this.camera.updateProjectionMatrix();
      }
    }
  }

  /** 每帧由 main 在 draw 之前写入（限位已在输入侧夹好，这里不二次平滑）。 */
  setLook(yaw, pitch) {
    this.fp.yaw = yaw;
    this.fp.pitch = pitch;
  }

  /**
   * 第一人称相机（docs/第一人称联机技术方案-v1.md §1.4 逐行实现）。
   * 零分配、只写标量；只读当帧插值态的 players[fp.index]。frozen=true（paused）冻结全部计时器。
   */
  _updateFpCamera(dt, state, frozen) {
    const t0 = performance.now();
    const fp = this.fp;
    const p = state.players[fp.index];
    const dtC = frozen ? 0 : Math.min(dt, FP.DT_CLAMP);

    // ---- 生死 / 重生 / 黑场 ----
    if (!p.alive && fp.prevAlive) {
      fp.deathAge = 0;
      fp.bobW = 0;
      fp.landT = -1;
      fp.landDip = 0;
      fp.landP = 0;
      fp.vyPeak = 0;
      this.shake = 0;
      this.shakeT = 0;
    } else if (p.alive && !fp.prevAlive) {
      fp.bobPhase = 0;
      fp.bobW = 0;
      fp.vS = 0;
      fp.landT = -1;
      fp.landDip = 0;
      fp.landP = 0;
      fp.vyPeak = 0;
      fp.prevGrounded = true;
      fp.deathAge = 0;
      fp.deathDrop = 0;
      fp.deathU = 0;
      fp.fadeT = 0;
      fp.fadeDur = FP.RESPAWN_FADE;
      fp.respawnFade = true;
      this.shake = 0;
      this.shakeT = 0;
    }
    fp.prevAlive = p.alive;
    if (!frozen) {
      fp.deathAge = p.alive ? 0 : Math.min(FP.DEATH_FADE, fp.deathAge + dtC);
      fp.fadeT = Math.min(fp.fadeDur, fp.fadeT + dtC);
    }
    const deathU = Math.min(1, fp.deathAge / FP.DEATH_T);
    const deathDrop = -FP.DEATH_DROP * (1 - (1 - deathU) * (1 - deathU));
    const fade = p.alive ? Math.max(0, 1 - fp.fadeT / fp.fadeDur) : Math.min(1, fp.deathAge / FP.DEATH_FADE);

    // ---- 头部摆动：c = 1.45 + 0.28·vS Hz；滞空/静止冻结相位 ----
    const spd = Math.hypot(p.vx || 0, p.vz || 0);
    fp.vS += (spd - fp.vS) * (1 - Math.exp(-10 * dtC));
    const sV = Math.min(1, Math.max(0, fp.vS / 5.2));
    const bobTgt = p.grounded && p.alive ? 1 : 0;
    fp.bobW += (bobTgt - fp.bobW) * (1 - Math.exp(-(bobTgt ? FP.BOB_W_UP : FP.BOB_W_DOWN) * dtC));
    if (p.grounded && p.alive && fp.vS > FP.BOB_V_MIN) {
      fp.bobPhase += dtC * TAU * (FP.BOB_HZ0 + FP.BOB_HZ_V * fp.vS);
    }
    const bobY = -FP.BOB_AMP_Y * sV * fp.bobW * (0.5 - 0.5 * Math.cos(fp.bobPhase));
    const bobX = FP.BOB_AMP_X * sV * fp.bobW * Math.sin(fp.bobPhase * 0.5);

    // ---- 落地下沉：滞空期记录 vyPeak（插值接地帧的 vy 已被拉向 0）----
    if (!p.grounded) {
      const fv = -(p.vy || 0);
      if (fv > fp.vyPeak) fp.vyPeak = fv;
      fp.prevGrounded = false;
    } else if (!fp.prevGrounded && p.alive) {
      fp.prevGrounded = true;
      const s = Math.min(1, Math.max(0, (fp.vyPeak - FP.LAND_V0) / FP.LAND_VSPAN));
      fp.vyPeak = 0;
      if (s >= FP.LAND_S_MIN) {
        const P = FP.LAND_P0 + FP.LAND_P1 * s;
        if (!(fp.landT >= 0) || P >= -fp.landDip) {
          fp.landT = 0;
          fp.landS = s;
          fp.landP = P;
        }
      }
    }
    if (fp.landT >= 0) {
      if (!frozen) fp.landT += dtC;
      const w = FP.LAND_W0 - FP.LAND_W1 * fp.landS;
      if (fp.landT >= FP.LAND_CUTOFF / w) {
        fp.landT = -1;
        fp.landDip = 0;
      } else {
        const wt = w * fp.landT;
        fp.landDip = -fp.landP * wt * Math.exp(1 - wt);
      }
    }

    // ---- 眼位：只沉不浮 ----
    const offsetY = bobY + fp.landDip + deathDrop;
    const eyeY = p.y + FP.EYE + offsetY;

    // ---- 震屏：双通道角量；FP 下位移震屏 ≡ 0（'down' 位移冲量不施加）----
    if (!frozen) {
      this.shakeT += dtC;
      this.shake = this.shake > 0.001 ? this.shake * Math.exp(-8 * dtC) : 0;
    }
    const S = this.shake;
    let shakePitch = 0;
    let shakeYaw = 0;
    if (S > 0.0001) {
      const ts = this.shakeT;
      shakePitch = S * FP.SHAKE_P * (Math.sin(163 * ts + 1.7) + FP.SHAKE_P2 * Math.sin(257 * ts + 0.3));
      if (shakePitch > FP.SHAKE_P_MAX) shakePitch = FP.SHAKE_P_MAX;
      else if (shakePitch < -FP.SHAKE_P_MAX) shakePitch = -FP.SHAKE_P_MAX;
      shakeYaw = S * FP.SHAKE_Y * Math.sin(205 * ts + 2.9);
      if (shakeYaw > FP.SHAKE_Y_MAX) shakeYaw = FP.SHAKE_Y_MAX;
      else if (shakeYaw < -FP.SHAKE_Y_MAX) shakeYaw = -FP.SHAKE_Y_MAX;
    }

    // ---- 写相机：roll 恒 0；位移只含 p + EYE + offsetY + bobX ----
    this.camera.position.set(p.x + Math.cos(fp.yaw) * bobX, eyeY, p.z - Math.sin(fp.yaw) * bobX);
    this.camera.rotation.set(fp.pitch + shakePitch, fp.yaw + shakeYaw, 0, 'YXZ');

    fp.offsetY = offsetY;
    fp.bobY = bobY;
    fp.bobX = bobX;
    fp.roll = 0;
    fp.fade = fade;
    fp.deathU = deathU;
    fp.deathDrop = deathDrop;
    fp.shakePitch = shakePitch;
    fp.shakeYaw = shakeYaw;
    fp.lastEyeY = eyeY;
    fp.lastSelfY = p.y;
    if (!p.alive) fp.phase = 'dead';
    else if (frozen) fp.phase = 'frozen';
    else if (fp.fadeT < fp.fadeDur) fp.phase = fp.respawnFade ? 'respawn' : 'enter';
    else {
      fp.phase = 'play';
      fp.respawnFade = false;
    }
    this.camPos.copy(this.camera.position);
    // 己方自光照随眼位塌陷下沉（黑场 0.18s 盖住前与 0.16s 塌陷同轴）
    this.chars[fp.index].fpAura.position.y = p.y + deathDrop;
    this._placeMoon();

    // 性能采样（预分配环形缓冲，零分配）
    const t1 = performance.now();
    this._fpPerfBuf[this._fpPerfN % 240] = t1 - t0;
    this._fpPerfN++;
  }

  /** 过关交接：0.40s 内 FOV 60→38 线性；0.45s 后交还第三人称（docs §1.7）。 */
  _fpHandoffToWon(dt) {
    const fp = this.fp;
    if (fp.wonT < 0) {
      fp.wonT = 0;
      this.camSeeded = true;
      this.winT = 0;
      this.distSmooth = null;
      this.focusInit = false;
      const cy = Math.cos(fp.pitch);
      const sy = Math.sin(fp.pitch);
      const fx = -Math.sin(fp.yaw) * cy;
      const fy = sy;
      const fz = -Math.cos(fp.yaw) * cy;
      this.camLook.set(this.camPos.x + fx * 4, this.camPos.y + fy * 4, this.camPos.z + fz * 4);
      fp.bobW = 0;
      fp.landT = -1;
      fp.landDip = 0;
      fp.shakePitch = 0;
      fp.shakeYaw = 0;
      fp.phase = 'won';
      this.shake = 0;
      this.shakeT = 0;
    }
    fp.wonT += dt;
    if (fp.wonT <= FP.WON_FOV_T + 1e-6) {
      const u = Math.min(1, fp.wonT / FP.WON_FOV_T);
      const fov = FP.FOV + (this.baseFov - FP.FOV) * u;
      if (this.camera.fov !== fov) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
    }
    if (fp.wonT >= FP.WON_BLEND) {
      fp.active = false;
      fp.wonT = -1;
      if (this.camera.fov !== this.baseFov) {
        this.camera.fov = this.baseFov;
        this.camera.updateProjectionMatrix();
      }
    }
  }

  /** 只读投影：世界点 → CSS 像素（out 由调用方复用，零分配）。 */
  projectPoint(x, y, z, out) {
    fpProjV.set(x, y, z).project(this.camera);
    out.x = (fpProjV.x * 0.5 + 0.5) * this.w;
    out.y = (-fpProjV.y * 0.5 + 0.5) * this.h;
    out.behind = fpProjV.z > 1;
    return out;
  }

  /** 只读性能读数：FP 相机段 / 队友指示段 p95 与均值。 */
  fpPerf() {
    const n = Math.min(240, this._fpPerfN);
    const buf = this._fpPerfBuf;
    let sum = 0;
    for (let i = 0; i < n; i++) sum += buf[i];
    const sorted = new Float32Array(n);
    for (let i = 0; i < n; i++) sorted[i] = buf[i];
    sorted.sort();
    const p95 = n ? sorted[Math.min(n - 1, Math.floor(n * 0.95))] : 0;
    const an = Math.min(240, this._allyPerfN);
    const abuf = this._allyPerfBuf;
    let asum = 0;
    for (let i = 0; i < an; i++) asum += abuf[i];
    const asorted = new Float32Array(an);
    for (let i = 0; i < an; i++) asorted[i] = abuf[i];
    asorted.sort();
    const ap95 = an ? asorted[Math.min(an - 1, Math.floor(an * 0.95))] : 0;
    return {
      mean: n ? sum / n : 0,
      p95,
      samples: n,
      frameMean60: this.frameMean60,
      vfxTier: this.vfxTier,
      dprLevel: this.dprLevel,
      allyMean: an ? asum / an : 0,
      allyP95: ap95,
      allySamples: an,
    };
  }

  /** FP 下近距震屏门槛（§8 R17）：只挡 addShake 这一次调用，粒子/音频照旧。 */
  _fpShakeOk(x, z, far) {
    if (!this.fp.active) return true;
    const dx = x - this.camera.position.x;
    const dz = z - this.camera.position.z;
    return dx * dx + dz * dz <= far * far;
  }

  /** A-01 / R4：attract 机位目标姿态（t = 秒），写入传入的向量（每帧零分配）。 */
  _attractPose(t, outPos, outLook) {
    const c = this.level.cameraCenter;
    const A = ATTRACT_CAM;
    const a = A.aAmp * Math.sin(t * A.aRate);
    const dist = A.dist + A.distAmp * Math.sin(t * A.distRate);
    const lx = c.x + A.lookX;
    const ly = c.y + A.lookY;
    const lz = c.z + A.lookZ;
    outLook.set(lx, ly, lz);
    outPos.set(lx + Math.sin(a) * dist, ly + A.yOffset, lz + Math.cos(a) * dist);
  }

  /** 同一机位的只读快照（供 polish-audit 采样整段摆动；不在每帧路径上）。 */
  attractPoseAt(t) {
    const p = new THREE.Vector3();
    const l = new THREE.Vector3();
    this._attractPose(t, p, l);
    return { pos: [p.x, p.y, p.z], look: [l.x, l.y, l.z] };
  }

  /**
   * A-08（制作人裁决）：月亮 = 相机相对天空锚点。
   * 每帧把月亮放到「相机前方 MOON.dist」+ 屏幕右上锚点 (ndcX, ndcY)，月盘直径 = 屏高 × screenFrac
   * （只跟相机朝向/视场走，不参与玩法；镜头拖动/震屏时月亮始终稳定在天空同一位置）。
   */
  _placeMoon() {
    const cam = this.camera;
    const dist = MOON.dist;
    const tanV = Math.tan((cam.fov * Math.PI) / 360);
    const tanH = tanV * cam.aspect;
    cam.updateMatrixWorld();
    // 相机本地坐标：+x 右 / +y 上 / −z 前
    tmpV1.set(MOON.ndcX * tanH * dist, MOON.ndcY * tanV * dist, -dist);
    cam.localToWorld(tmpV1);
    this.moon.position.copy(tmpV1);
    const h = (MOON.screenFrac * 2 * tanV * dist) / MOON.discFrac;
    this.moon.scale.set(h, h, 1);
  }

  /** VFX-10：震屏幅度收敛（×0.65、上限 0.42、单次上限 0.3、可关），kind 透传。 */
  addShake(v, kind = '') {
    if (!this.shakeEnabled) return;
    const prev = this.shake;
    const amp = this.vfxTier === 'B' ? v * 0.7 : v; // VFX §5 B 档：震屏幅度 ×0.7
    this.shake = Math.min(0.42, Math.max(prev * 0.65, Math.min(0.3, amp)));
    if (this.shake > prev || kind) {
      this.shakeT = 0;
      this.shakeKind = kind || '';
    }
  }

  /** VFX-01：弹窗出现时调用，立即停发主爆，余韵从此刻起算。 */
  onWinModalShown() {
    this.winModalShown = true;
  }

  /** GD-04③：首次"现在做"动作条期间只高亮这一块板（ring / icon / 引线）。 */
  setFocusPad(padId, seconds = 6) {
    this.focusPad = padId || null;
    this.focusUntil = padId ? this.time + seconds : 0;
  }

  // ---------------------------------------------------------------------------
  // 事件 → 粒子 / 角色动画 / 镜头反馈
  // ---------------------------------------------------------------------------
  _eventKey(ev) {
    const id = ev.player ?? ev.slot ?? ev.pad ?? ev.platform ?? '';
    return `${ev.type}:${id}`;
  }

  handleEvent(ev) {
    if (!this.world || !ev || !ev.type) return;
    const P = this.particles;
    const tier = this.vfxTier;
    // VFX-10：同帧同名事件 50ms 去重（≤8 项小数组）
    const bucket = Math.round(this.time * 20);
    const key = this._eventKey(ev);
    for (let i = 0; i < this._evDedupe.length; i++) {
      const d = this._evDedupe[i];
      if (d.k === key && d.b === bucket) return;
    }
    if (this._evDedupe.length >= 8) this._evDedupe.shift();
    this._evDedupe.push({ k: key, b: bucket });
    const p0Keep = tier === 'C' ? 0.5 : 1;

    switch (ev.type) {
      case 'jump': {
        const ch = this.chars[ev.player];
        characterEvent(ch, ev);
        const fire = ch.isFire;
        const c1 = fire ? '#ff5a1f' : '#1c7dff';
        const c2 = fire ? '#ffd166' : '#7ff1ff';
        P.groundRing(ev.x, ev.y + 0.05, ev.z, {
          color: c1, color2: c2, count: tier === 'C' ? 4 : tier === 'B' ? 5 : 8, speed: 1.9, life: 0.28, size: 0.085, brightness: 1.15 * 1.1, p0: false,
        });
        P.burst({ x: ev.x, y: ev.y + 0.1, z: ev.z }, {
          color: c1, color2: c2, count: tier === 'C' ? 1 : tier === 'B' ? 2 : 3, speed: 1.2, up: 0.45, gravity: -0.5, life: 0.35, size: 0.09, brightness: 1.15 * 1.1, p0: false,
        });
        break;
      }
      case 'land': {
        const ch = this.chars[ev.player];
        characterEvent(ch, ev);
        const s = ch && Number.isFinite(ch.landS) ? ch.landS : ev.hard ? 0.49 : 0.27;
        if (s < 0.05) {
          // 微台阶：只给 2 粒微尘，不出环、不震屏（与动画 A5 同一阈值）
          P.burst({ x: ev.x, y: ev.y + 0.06, z: ev.z }, {
            color: '#e8d2b8', count: 2, speed: 0.8, life: 0.3, size: 0.08, gravity: -1.5, up: 0.05, flat: 1.3, brightness: 0.9, p0: false,
          });
          break;
        }
        const fire = ch.isFire;
        const el = fire ? '#ff5a1f' : '#1c7dff';
        const k = tier === 'A' ? 1 : tier === 'B' ? 0.6 : 0.5;
        P.groundRing(ev.x, ev.y + 0.05, ev.z, {
          color: '#e8d2b8', color2: el, count: Math.max(2, Math.round(Math.round(5 + 11 * s) * k)), speed: 1.2 + 1.0 * s, life: 0.34 + 0.1 * s, size: 0.09 + 0.03 * s, up: 0.02, gravity: 0, brightness: 1.0 + 0.08 * s, p0: false,
        });
        P.burst({ x: ev.x, y: ev.y + 0.05, z: ev.z }, {
          color: '#e8d2b8', count: Math.max(1, Math.round(Math.round(2 + 5 * s) * k)), speed: 1.2 + 0.5 * s, life: 0.38, size: 0.12, gravity: -(2.0 + 1.2 * s), up: 0.08, flat: 1.4, brightness: 0.95, p0: false,
        });
        // 落地震屏由动画 A5 统一出（VFX-08 不重复）；FP 下 6u 外的队友落地不震自己（§8 R17）
        if (this._fpShakeOk(ev.x, ev.z, 6)) this.addShake(0.18 * s, 'down');
        break;
      }
      case 'gem': {
        const fire = ev.gemType === 'fire';
        const c1 = fire ? '#ff8a36' : '#45d2ff';
        const c2 = fire ? '#ffe7a8' : '#dcfbff';
        const st = this._state;
        let left = 0;
        if (st && st.gems) {
          for (const g of st.gems) if (g.type === ev.gemType && !g.collected && g.id !== ev.gem) left++;
        }
        const last = left === 0;
        const o = { x: ev.x, y: ev.y, z: ev.z };
        P.implode(o, {
          color: c1, color2: c2, count: last ? 18 : tier === 'C' ? 8 : tier === 'B' ? 8 : 12, radius: last ? 1.15 : 0.9, life: last ? 0.38 : 0.32, size: last ? 0.12 : 0.1, brightness: 1.6 * 1.1, p0: true,
        });
        if (last) {
          P.burst(o, {
            color: c1, color2: c2, count: tier === 'C' ? 8 : 16, speed: 4.4, life: 0.62, size: 0.16, gravity: -1.8, up: 1.0, brightness: 2.2 * 1.1, p0: true,
          });
          if (tier !== 'C') {
            // 白芯窗口：仅最后一块核爆 2 粒（f0–f18）
            P.burst(o, { color: '#fff6d8', count: 2, speed: 2.0, life: 0.3, size: 0.1, gravity: -0.5, up: 0.4, brightness: 1.0, p0: true });
          }
          P.groundRing(ev.x, ev.y - 0.35, ev.z, {
            color: '#ffd166', color2: '#fff6d8', count: tier === 'C' ? 7 : 14, speed: 3.0, life: 0.6, size: 0.14, brightness: 2.0 * 1.1, p0: true,
          });
          if (tier !== 'C' && this.gemEcho.length < 3) this.gemEcho.push({ x: ev.x, y: ev.y, z: ev.z, slot: ev.gemType, t: 0.5, acc: 0 });
          if (this._fpShakeOk(ev.x, ev.z, 2.5)) this.addShake(0.12);
        } else {
          P.burst(o, {
            color: c1, color2: c2, count: tier === 'C' ? 6 : tier === 'B' ? 16 : 10, speed: 3.2, life: 0.5, size: 0.15, gravity: -1.8, up: 1.0, brightness: 2.0 * 1.1, p0: true,
          });
          P.burst(o, {
            color: fire ? '#ffe7a8' : '#c8f7ff', count: tier === 'C' ? 5 : tier === 'B' ? 8 : 10, speed: 1.8, life: 0.55, size: 0.11, gravity: 0.6, up: 0.3, ring: true, flat: 0.5, brightness: 1.8 * 1.1, p0: true,
          });
          if (this._fpShakeOk(ev.x, ev.z, 2.5)) this.addShake(0.05);
        }
        break;
      }
      case 'death': {
        const ch = this.chars[ev.player];
        characterEvent(ch, ev);
        const cause = ev.cause || 'acid';
        const o = { x: ev.x, y: cause === 'void' ? Math.max(ev.y + 0.6, -2.4) : ev.y + 0.55, z: ev.z };
        if (cause === 'lava') {
          P.burst(o, { color: '#ff5a1f', color2: '#ffe08a', count: Math.round(26 * p0Keep), speed: 3.6, life: 0.9, size: 0.2, gravity: 1.4, up: 1.7, drag: 1.0, brightness: 1.8 * 1.1, p0: true });
          P.burst({ x: ev.x, y: ev.y + 0.1, z: ev.z }, { color: '#ffd166', count: Math.round(12 * p0Keep), speed: 2.2, life: 0.45, size: 0.13, gravity: 0, up: 0.2, ring: true, flat: 1.6, brightness: 1.6 * 1.1, p0: true });
          if (this._fpShakeOk(ev.x, ev.z, 6)) this.addShake(0.2);
        } else if (cause === 'water') {
          P.burst(o, { color: '#1c7dff', color2: '#bdf8ff', count: Math.round(22 * p0Keep), speed: 3.2, life: 0.5, size: 0.12, gravity: -12, up: 0.5, drag: 0.8, brightness: 1.7 * 1.1, p0: true });
          P.burst({ x: ev.x, y: ev.y + 0.1, z: ev.z }, { color: '#7ff1ff', count: Math.round(10 * p0Keep), speed: 2.0, life: 0.45, size: 0.12, gravity: 0, up: 0.2, ring: true, flat: 1.6, brightness: 1.5 * 1.1, p0: true });
          if (this._fpShakeOk(ev.x, ev.z, 6)) this.addShake(0.18);
        } else if (cause === 'acid') {
          P.burst(o, { color: '#1f8a48', color2: '#83d66b', count: Math.round(20 * p0Keep), speed: 1.8, life: 1.0, size: 0.28, gravity: -3.5, up: 0.7, drag: 1.8, brightness: 1.5 * 1.1, p0: true });
          P.burst({ x: ev.x, y: ev.y + 0.05, z: ev.z }, { color: '#83d66b', count: Math.round(10 * p0Keep), speed: 1.6, life: 0.45, size: 0.13, gravity: 0, up: 0.1, ring: true, flat: 1.6, brightness: 1.3 * 1.1, alpha: 0.85, p0: true });
          if (this._fpShakeOk(ev.x, ev.z, 6)) this.addShake(0.2);
        } else {
          P.burst(o, { color: '#9b8cff', color2: '#e6dcff', count: Math.round(24 * p0Keep), speed: 5.2, life: 0.7, size: 0.14, gravity: -1.0, up: 3.4, drag: 2.2, brightness: 1.9 * 1.1, p0: true });
          this.voidEcho = { x: o.x, y: o.y, z: ev.z, t: 0.3, acc: 0 };
          if (this._fpShakeOk(ev.x, ev.z, 6)) this.addShake(0.14);
        }
        // 液体光源脉冲：同 type 且最近的一盏
        let best = null;
        let bd = 1e9;
        for (const hl of this.world.hazardLights) {
          if (hl.type !== cause) continue;
          const d = Math.abs(hl.light.position.x - ev.x) + Math.abs(hl.light.position.z - ev.z);
          if (d < bd) {
            bd = d;
            best = hl;
          }
        }
        if (best) this.hazardPulse = { light: best, t: 0.35 };
        break;
      }
      case 'respawn': {
        const ch = this.chars[ev.player];
        characterEvent(ch, ev);
        const fire = ev.slot === 'fire';
        P.groundRing(ev.x, ev.y + 0.06, ev.z, {
          color: fire ? '#ff5a1f' : '#1c7dff', color2: fire ? '#ffd166' : '#7ff1ff', count: 14, speed: 2.2, life: 0.55, size: 0.13, brightness: 1.5 * 1.1, flat: 1.5, p0: true,
        });
        P.burst({ x: ev.x, y: ev.y + 0.4, z: ev.z }, {
          color: fire ? '#ff9a4a' : '#6fdcff', count: 4, speed: 1.0, up: 0.8, life: 0.4, size: 0.09, gravity: 0.4, brightness: 1.4 * 1.1, p0: true,
        });
        break;
      }
      case 'padOn': {
        const pad = this.level.pads.find((p) => p.id === ev.pad);
        const color = pad?.color || '#ffcf6b';
        const latch = !!ev.latch;
        P.groundRing(ev.x, ev.y + 0.06, ev.z, {
          color, color2: '#fff2cf', count: latch ? 18 : 12, speed: latch ? 2.8 : 2.2, life: 0.5, size: 0.13, brightness: 1.5 * 1.1, p0: true,
        });
        P.burst({ x: ev.x, y: ev.y + 0.12, z: ev.z }, {
          color: latch ? '#ffcf6b' : color, count: 6, speed: 0.9, up: 1.0, life: 0.4, size: 0.085, gravity: 0.5, brightness: 1.4 * 1.1, p0: true,
        });
        this.addShake(latch ? 0.08 : 0.03);
        break;
      }
      case 'padOff': {
        const pe = this.world.pads.get(ev.pad);
        const pad = this.level.pads.find((p) => p.id === ev.pad);
        const threat = pad && pad.kind === 'hold' && isHoldPadThreat(this._state, this.level, ev.pad);
        if (threat && pe) {
          // VFX-04③ 预警态：3Hz 橙红脉动 0.5s（与 GD-02① toast 同一布尔、同帧）
          pe.warn = 0.5;
          pe.sparkAcc = 0;
          this.addShake(0.04);
        } else {
          P.burst({ x: ev.x, y: ev.y + 0.1, z: ev.z }, {
            color: '#d8c8b0', count: 5, speed: 1.1, life: 0.35, size: 0.09, gravity: -0.5, up: 0.2, brightness: 0.9, p0: false,
          });
        }
        break;
      }
      case 'platformEnd': {
        const def = this.level.platforms.find((p) => p.id === ev.platform);
        if (!def) break;
        const end = ev.t === 1 ? def.b : def.a;
        const y = end[1] + (def.h ?? 0.45) / 2 + 0.02;
        if (ev.t === 1) {
          P.groundRing(end[0], y, end[2], {
            color: '#e8d2b8', color2: '#ffcf6b', count: 12, speed: 2.4, life: 0.45, size: 0.12, brightness: 1.05 * 1.1, p0: true,
          });
          P.burst({ x: end[0], y: y + 0.1, z: end[2] }, {
            color: '#ffcf6b', count: 4, speed: 1.2, up: 0.6, life: 0.5, size: 0.09, gravity: 0.4, brightness: 1.4 * 1.1, p0: true,
          });
          if (this._fpShakeOk(end[0], end[2], 6)) this.addShake(0.035);
        } else {
          P.groundRing(end[0], y, end[2], { color: '#d8c8b0', count: 6, speed: 1.1, life: 0.3, size: 0.09, up: 0.1, brightness: 1.0, p0: true });
        }
        break;
      }
      case 'unlock': {
        const door = this.world.doors[ev.slot];
        const elem = ELEMENT[ev.slot];
        const origin = { x: door.exit.x, y: door.exit.y + 1.1, z: door.exit.z + 0.1 };
        P.burst(origin, { color: elem.primary, color2: elem.bright, count: 38, speed: 3.8, life: 1.1, size: 0.2, gravity: 1.6, up: 2.2, brightness: 1.9 * 1.1, p0: true });
        P.burst(origin, { color: elem.bright, count: 18, speed: 2.3, life: 0.7, size: 0.15, gravity: 0.8, up: 0.5, ring: true, brightness: 2.0 * 1.1, p0: true });
        // 白芯窗口：unlock 首 0.3s 3 粒
        P.burst(origin, { color: '#fff6d8', count: 3, speed: 1.8, life: 0.3, size: 0.11, gravity: 0.2, up: 0.3, brightness: 1.0, p0: true });
        // f13 延迟双环 + 外喷
        this._delayed.push({
          t: 13 / 60,
          fn: () => {
            P.groundRing(door.exit.x, door.exit.y + 0.1, door.exit.z, {
              color: elem.bright, color2: elem.primary, count: 12, speed: 2.8, life: 0.6, size: 0.14, brightness: 1.6 * 1.1, p0: true,
            });
            P.burst(origin, { color: elem.primary, color2: elem.bright, count: 22, speed: 3.4, up: 2.0, life: 0.95, size: 0.18, gravity: 0.8, drag: 1.4, brightness: 1.9 * 1.1, p0: true });
          },
        });
        door.column = 0.6;
        this.addShake(0.12);
        break;
      }
      case 'win': {
        this.celebrate = 1.15;
        this.celebrateT = 0;
        this.winModalShown = false;
        this.winEchoAcc = 0;
        this.addShake(0.12);
        break;
      }
      default:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // 性能：R9 / A-11 渲染分辨率分档 + VFX §5 质量档（B / C）
  // ---------------------------------------------------------------------------
  _computeMaxDpr() {
    const d = window.devicePixelRatio || 1;
    const w = Math.max(1, this.w || window.innerWidth || 1);
    const h = Math.max(1, this.h || window.innerHeight || 1);
    return Math.max(0.8, Math.min(d, 1.25, Math.sqrt(2.05e6 / (w * h))));
  }

  _setDprLevel(pr) {
    const next = Math.max(0.8, Math.min(this.maxDpr, pr));
    if (Math.abs(next - this.dprLevel) < 0.005) return;
    this.dprLevel = next;
    this.renderer.setPixelRatio(next);
    this.composer.setPixelRatio(next);
    this.renderer.setSize(this.w, this.h, false);
    this.composer.setSize(this.w, this.h);
    const dbh = this.h * next;
    const scale = dbh / (2 * Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2)));
    this.particles.setScale(scale);
    this.lowTier = (window.devicePixelRatio || 1) >= 1.5 || this.w * this.h * next * next >= 2.0e6;
    for (const ch of this.chars) ch.lowTier = this.lowTier;
  }

  _applyVfxTier() {
    if (this.vfxTier === 'B') {
      this.bloomPass.strength = 0.26;
      this.bloomPass.radius = 0.36;
      this.motes.setTier('B');
      this.particles.softCap = 400;
    } else if (this.vfxTier === 'C') {
      this.bloomPass.enabled = false;
      this.motes.setTier('C');
      this.particles.softCap = 240;
      this.shakeEnabled = false;
    }
  }

  _perfTick(dt) {
    const ms = dt * 1000;
    if (!(ms > 0)) return;
    this.frameTimes[this.frameCount % 240] = ms;
    this.frameCount++;
    if (this.frameCount < 60) return;
    // 60 帧均值 → VFX 质量档（只降不升）
    if (this.frameCount % 10 === 0 || this.vfxTier === 'B') {
      const n60 = Math.min(60, this.frameCount);
      let sum = 0;
      for (let i = 0; i < n60; i++) sum += this.frameTimes[(this.frameCount - 1 - i + 240) % 240];
      this.frameMean60 = sum / n60;
      const fps = 1000 / this.frameMean60;
      if (this.vfxTier === 'A' && fps < 48) {
        this.vfxTier = 'B';
        this.vfxTierT = 0;
        this._applyVfxTier();
      } else if (this.vfxTier === 'B') {
        if (fps < 38) this.vfxTierT += 0.2;
        else this.vfxTierT = Math.max(0, this.vfxTierT - 0.1);
        if (this.vfxTierT >= 3) {
          this.vfxTier = 'C';
          this._applyVfxTier();
        }
      }
    }
    // R9 / A-11：近 240 帧 p95 帧间隔，每 15 帧评估一次
    if (this.frameCount % 15 !== 0) return;
    const n = Math.min(240, this.frameCount);
    const tmp = this._p95Buf || (this._p95Buf = new Float32Array(240));
    for (let i = 0; i < n; i++) tmp[i] = this.frameTimes[(this.frameCount - 1 - i + 240) % 240];
    const arr = tmp.subarray(0, n);
    arr.sort();
    const p95 = arr[Math.min(n - 1, Math.floor(n * 0.95))];
    const safe = this.time < this.dprSafeUntil;
    if (p95 > 28) {
      this.dprSlowFrames += 15;
      if (this.dprSlowFrames >= 45 && this.dprLevel > 1.0 + 1e-3) {
        this.dprSlowFrames = 0;
        if (safe) this._setDprLevel(1.0);
        else this.dprDownPending = true;
      }
    } else {
      this.dprSlowFrames = Math.max(0, this.dprSlowFrames - 30);
    }
    if (this.dprDownPending && safe) {
      this.dprDownPending = false;
      this._setDprLevel(1.0);
    }
    if (n >= 240 && p95 < 15 && this.dprLevel < this.maxDpr - 1e-3) {
      if (safe) this._setDprLevel(this.maxDpr);
      else this.dprUpPending = true;
    }
    if (this.dprUpPending && safe) {
      this.dprUpPending = false;
      if (this.dprLevel < this.maxDpr - 1e-3) this._setDprLevel(this.maxDpr);
    }
  }

  _onResize() {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.w = w;
    this.h = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dpr = window.devicePixelRatio || 1;
    this.maxDpr = this._computeMaxDpr();
    let pr = this.dprLevel;
    if (!this._dprInited) {
      this._dprInited = true;
      // R9：devicePixelRatio ≥ 2 首帧从 min(1.0, maxDpr) 起步；其余从 maxDpr 起步
      pr = this.dpr >= 2 ? Math.min(1.0, this.maxDpr) : this.maxDpr;
    }
    // resize 保留已降档等级（不超过 maxDpr）
    pr = Math.max(0.8, Math.min(pr, this.maxDpr));
    this.dprLevel = pr;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    const dbh = h * pr;
    const scale = dbh / (2 * Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2)));
    this.particles.setScale(scale);
    // 动画 A2 静态分档：devicePixelRatio ≥ 1.5 或 画布像素 ≥ 2.0M（不用 renderer.getPixelRatio）
    this.lowTier = (window.devicePixelRatio || 1) >= 1.5 || w * h * pr * pr >= 2.0e6;
    for (const ch of this.chars) ch.lowTier = this.lowTier;
  }
}
