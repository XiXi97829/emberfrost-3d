// 程序化贴图：不依赖任何外部图片素材，所有石砖、符文、月亮、光晕都在运行时用 Canvas 绘制。
import * as THREE from 'three';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  draw(ctx, w, h);
  return canvas;
}

function toTexture(canvas, { srgb = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function shade(hex, percent) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, THREE.MathUtils.clamp(hsl.l + percent, 0, 1));
  return `#${c.getHexString()}`;
}

function speckle(ctx, rand, w, h, count, light = 'rgba(255,255,255,0.06)', dark = 'rgba(0,0,0,0.08)') {
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 0.5 + rand() * 1.8;
    ctx.fillStyle = rand() > 0.5 ? light : dark;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawTileTop(palette, seed, opts = {}) {
  const rand = mulberry32(seed);
  return makeCanvas(256, 256, (ctx, W, H) => {
    ctx.fillStyle = palette.grout;
    ctx.fillRect(0, 0, W, H);
    const cell = W / 2;
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        const x = tx * cell + 1;
        const y = ty * cell + 1;
        const s = cell - 2;
        const variant = palette.variants[Math.floor(rand() * palette.variants.length)];
        const grad = ctx.createLinearGradient(x, y, x + s, y + s);
        grad.addColorStop(0, shade(variant, 0.035));
        grad.addColorStop(0.55, variant);
        grad.addColorStop(1, shade(variant, -0.035));
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, s, s);

        // 倒角高光与暗边
        ctx.strokeStyle = 'rgba(255,255,255,0.10)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 2, y + s - 2);
        ctx.lineTo(x + 2, y + 2);
        ctx.lineTo(x + s - 2, y + 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,0.16)';
        ctx.beginPath();
        ctx.moveTo(x + s - 2, y + 2);
        ctx.lineTo(x + s - 2, y + s - 2);
        ctx.lineTo(x + 2, y + s - 2);
        ctx.stroke();

        if (opts.rune) {
          // 淡淡的菱形符文镶嵌
          const cx = x + s / 2;
          const cy = y + s / 2;
          const d = s * 0.17;
          ctx.strokeStyle = palette.accent;
          ctx.globalAlpha = 0.2 + rand() * 0.12;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy - d);
          ctx.lineTo(cx + d, cy);
          ctx.lineTo(cx, cy + d);
          ctx.lineTo(cx - d, cy);
          ctx.closePath();
          ctx.stroke();
          ctx.globalAlpha = 0.14;
          ctx.beginPath();
          ctx.arc(cx, cy, d * 0.32, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
        }

        // 裂纹
        if (rand() > 0.6) {
          ctx.strokeStyle = 'rgba(0,0,0,0.14)';
          ctx.lineWidth = 1;
          let px = x + rand() * s * 0.7 + s * 0.1;
          let py = y + rand() * s * 0.8 + s * 0.05;
          ctx.beginPath();
          ctx.moveTo(px, py);
          for (let k = 0; k < 4; k++) {
            px += (rand() - 0.3) * 22;
            py += rand() * 14;
            ctx.lineTo(px, py);
          }
          ctx.stroke();
        }

        // 边角磨损与斑点
        speckle(ctx, rand, s, s, 16, 'rgba(255,255,255,0.07)', 'rgba(0,0,0,0.09)');
      }
    }
    // 重新把整体斑点铺在纹理坐标上
    ctx.save();
    ctx.translate(0, 0);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
      ctx.beginPath();
      ctx.arc(rand() * W, rand() * H, 1 + rand() * 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  });
}

function drawBrickSide(palette, seed) {
  const rand = mulberry32(seed);
  return makeCanvas(256, 256, (ctx, W, H) => {
    ctx.fillStyle = palette.mortar;
    ctx.fillRect(0, 0, W, H);
    const rows = 4;
    const rowH = H / rows;
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 === 0 ? 0 : -W / 4;
      const bw = W / 2;
      for (let c = -1; c < 3; c++) {
        const x = offset + c * bw + 2;
        const y = r * rowH + 2;
        const w = bw - 4;
        const h = rowH - 4;
        const variant = palette.variants[Math.floor(rand() * palette.variants.length)];
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, shade(variant, 0.07));
        grad.addColorStop(0.35, variant);
        grad.addColorStop(1, shade(variant, -0.08));
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, y + 1);
        ctx.lineTo(x + w, y + 1);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(0,0,0,0.32)';
        ctx.beginPath();
        ctx.moveTo(x, y + h - 1);
        ctx.lineTo(x + w, y + h - 1);
        ctx.stroke();
        if (rand() > 0.6) {
          ctx.strokeStyle = 'rgba(0,0,0,0.18)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          const cx = x + rand() * w;
          const cy = y + rand() * h * 0.6 + 4;
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + (rand() - 0.5) * 26, cy + 12 + rand() * 12);
          ctx.stroke();
        }
      }
    }
    speckle(ctx, rand, W, H, 85, 'rgba(255,255,255,0.045)', 'rgba(0,0,0,0.08)');
    // 底部暗角，增加体积感
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(255,255,255,0.04)');
    vg.addColorStop(0.55, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  });
}

const PALETTES = {
  sand: {
    top: {
      base: '#c2a37d',
      variants: ['#b79572', '#c6a680', '#d2b48c', '#bd9b78'],
      grout: '#8a6a4e',
      accent: '#ffd693',
    },
    side: {
      variants: ['#55455d', '#65526c', '#4d3f55', '#6d596a'],
      mortar: '#281f36',
    },
  },
  frost: {
    top: {
      base: '#6f8fa2',
      variants: ['#6d8b9d', '#7d9ba9', '#7391a1', '#88a5ae'],
      grout: '#3d5a6e',
      accent: '#a8f5ff',
    },
    side: {
      variants: ['#284458', '#34566a', '#244052', '#3a5d70'],
      mortar: '#10212e',
    },
  },
  ember: {
    top: {
      base: '#b4785d',
      variants: ['#b0765a', '#bb8164', '#a86e55', '#c28a6c'],
      grout: '#7a5140',
      accent: '#ffd27a',
    },
    side: {
      variants: ['#4d2b39', '#5f3747', '#472736', '#683d4c'],
      mortar: '#24111b',
    },
  },
  sanctum: {
    top: {
      base: '#8a7a9d',
      variants: ['#877898', '#9384a4', '#7e6f90', '#9c8dac'],
      grout: '#57496b',
      accent: '#ffd27a',
    },
    side: {
      variants: ['#332443', '#43314f', '#2c1f3c', '#4b3858'],
      mortar: '#150d21',
    },
  },
  mechanism: {
    top: {
      base: '#6c647f',
      variants: ['#6a627d', '#746c87', '#625a75', '#7d7590'],
      grout: '#433c56',
      accent: '#ffc46a',
    },
    side: {
      variants: ['#342f45', '#433d54', '#2c283c', '#4c455e'],
      mortar: '#161322',
    },
  },
  abyss: {
    top: {
      base: '#3a3148',
      variants: ['#372f45', '#3d344b', '#332b41', '#41384f'],
      grout: '#241d33',
      accent: '#8a6fff',
    },
    side: {
      variants: ['#241d30', '#2d253b', '#1e1829', '#332a43'],
      mortar: '#0f0b17',
    },
  },
};

let _cache = null;

/** 构建全部贴图与基础材质（全局单例缓存）。 */
export function getMaterialTextures() {
  if (_cache) return _cache;
  const tops = {};
  const sides = {};
  const seeds = { sand: 11, frost: 23, ember: 37, sanctum: 41, mechanism: 53, abyss: 67 };
  for (const key of Object.keys(PALETTES)) {
    const p = PALETTES[key];
    tops[key] = toTexture(drawTileTop(p.top, seeds[key] + 100, { rune: key !== 'sand' && key !== 'abyss' }));
    sides[key] = toTexture(drawBrickSide(p.side, seeds[key]));
  }
  _cache = { tops, sides, topMaterials: {}, sideMaterials: {} };

  for (const key of Object.keys(PALETTES)) {
    _cache.topMaterials[key] = new THREE.MeshStandardMaterial({
      map: tops[key],
      roughness: 0.82,
      metalness: 0.05,
      color: 0xffffff,
    });
    _cache.sideMaterials[key] = new THREE.MeshStandardMaterial({
      map: sides[key],
      roughness: 0.9,
      metalness: 0.03,
      color: 0xffffff,
    });
  }
  _cache.icons = {
    hold: makePadIcon('hold'),
    latch: makePadIcon('latch'),
  };
  _cache.glow = makeGlowTexture();
  _cache.moon = makeMoonTexture();
  _cache.fireGlyph = makeRuneGlyph('fire');
  _cache.waterGlyph = makeRuneGlyph('water');
  return _cache;
}

function makePadIcon(kind) {
  const canvas = makeCanvas(128, 128, (ctx, W, H) => {
    ctx.clearRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (kind === 'hold') {
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(0, -38);
      ctx.lineTo(34, 0);
      ctx.lineTo(0, 38);
      ctx.lineTo(-34, 0);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.fill();
      // 四角小点
      ctx.lineWidth = 6;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 44, Math.sin(a) * 44);
        ctx.lineTo(Math.cos(a) * 50, Math.sin(a) * 50);
        ctx.stroke();
      }
    } else {
      ctx.lineWidth = 8;
      for (let i = 0; i < 2; i++) {
        ctx.save();
        ctx.rotate(Math.PI / 4 + (i * Math.PI) / 4);
        ctx.strokeRect(-27, -27, 54, 54);
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeGlowTexture() {
  const canvas = makeCanvas(128, 128, (ctx, W, H) => {
    const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeMoonTexture() {
  const canvas = makeCanvas(512, 512, (ctx, W, H) => {
    ctx.clearRect(0, 0, W, H);
    const cx = W / 2;
    const cy = H / 2;
    // 外圈光晕
    const halo = ctx.createRadialGradient(cx, cy, 60, cx, cy, 250);
    halo.addColorStop(0, 'rgba(255,235,205,0.42)');
    halo.addColorStop(0.35, 'rgba(255,210,190,0.16)');
    halo.addColorStop(0.7, 'rgba(220,170,255,0.05)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, W, H);

    // 背后的星环
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.32);
    ctx.strokeStyle = 'rgba(255,226,196,0.34)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.ellipse(0, 0, 188, 46, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,226,196,0.18)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 206, 56, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // 星球本体
    const disc = ctx.createRadialGradient(cx - 28, cy - 32, 8, cx, cy, 102);
    disc.addColorStop(0, '#fff6e8');
    disc.addColorStop(0.55, '#f3dcc4');
    disc.addColorStop(0.85, '#cfa9b4');
    disc.addColorStop(1, '#9d7ea8');
    ctx.fillStyle = disc;
    ctx.beginPath();
    ctx.arc(cx, cy, 98, 0, Math.PI * 2);
    ctx.fill();

    // 月面阴影与环形山
    const rand = mulberry32(7);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 98, 0, Math.PI * 2);
    ctx.clip();
    for (let i = 0; i < 14; i++) {
      const a = rand() * Math.PI * 2;
      const rr = rand() * 78;
      const x = cx + Math.cos(a) * rr;
      const y = cy + Math.sin(a) * rr;
      const cr = 6 + rand() * 19;
      ctx.fillStyle = i % 2 ? 'rgba(120,88,126,0.2)' : 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.ellipse(x, y, cr, cr * 0.82, rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const shadeGrad = ctx.createLinearGradient(cx - 100, cy - 100, cx + 100, cy + 100);
    shadeGrad.addColorStop(0, 'rgba(0,0,0,0)');
    shadeGrad.addColorStop(0.62, 'rgba(30,18,70,0.08)');
    shadeGrad.addColorStop(1, 'rgba(20,12,60,0.62)');
    ctx.fillStyle = shadeGrad;
    ctx.fillRect(cx - 100, cy - 100, 200, 200);
    ctx.restore();

    // 星环前半段（覆盖在星球上）
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.32);
    ctx.strokeStyle = 'rgba(255,232,208,0.72)';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.ellipse(0, 0, 188, 46, 0, 0.08, Math.PI - 0.08);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,232,208,0.32)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(0, 0, 206, 56, 0, 0.12, Math.PI - 0.12);
    ctx.stroke();
    ctx.restore();
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRuneGlyph(kind) {
  const canvas = makeCanvas(128, 128, (ctx, W, H) => {
    ctx.clearRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (kind === 'fire') {
      // 抽象火焰纹
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(0, -46);
      ctx.bezierCurveTo(22, -20, 36, -4, 24, 22);
      ctx.bezierCurveTo(14, 42, -16, 42, -26, 22);
      ctx.bezierCurveTo(-36, 4, -18, -10, -12, -26);
      ctx.bezierCurveTo(-4, -14, 2, -18, 0, -46);
      ctx.stroke();
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(0, 8);
      ctx.bezierCurveTo(12, 20, 12, 30, 0, 34);
      ctx.bezierCurveTo(-12, 30, -12, 20, 0, 8);
      ctx.stroke();
    } else {
      // 抽象水滴纹
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(0, -46);
      ctx.bezierCurveTo(14, -20, 34, 2, 30, 20);
      ctx.bezierCurveTo(26, 38, 10, 44, 0, 44);
      ctx.bezierCurveTo(-10, 44, -26, 38, -30, 20);
      ctx.bezierCurveTo(-34, 2, -14, -20, 0, -46);
      ctx.closePath();
      ctx.stroke();
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(0, 20, 13, 0.2, Math.PI - 0.2);
      ctx.stroke();
    }
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 按世界尺寸重映射 BoxGeometry 的 UV，使贴图每 scale 个世界单位重复一次。 */
export function applyBoxUV(geometry, w, h, d, scale = 2) {
  const uv = geometry.attributes.uv;
  const faces = [
    [d / scale, h / scale], // +x
    [d / scale, h / scale], // -x
    [w / scale, d / scale], // +y
    [w / scale, d / scale], // -y
    [w / scale, h / scale], // +z
    [w / scale, h / scale], // -z
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = faces[f];
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
  }
  uv.needsUpdate = true;
  return geometry;
}

export { PALETTES };
