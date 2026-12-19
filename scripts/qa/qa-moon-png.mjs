// QA 探针 · 从已落盘截图独立量月盘尺寸与亮度（不依赖运行时对象；阈值多档，避免阴影边缘误判）
// 运行：node scripts/qa/qa-moon-png.mjs
// 说明：1440×900 截图上，月亮锚点由 moonProbe 实测为 (1152, 212)（像素 ≈ (1152, 211.5)）。
import fs from 'node:fs';
import path from 'node:path';
import { launchBrowser } from '../_browser.mjs';
import { SHOTS, tracker, writeResult } from './_lib.mjs';

// 阳性对照：加 --baseline 参数对打磨前截图（无月亮）复测同一测量代码，必须判红（亮度≈天空、直径远低于 15%）
const BASE = process.argv.includes('--baseline');
const FILES = BASE
  ? [
      ['qa-baseline-menu-1440.png', '菜单(基线)'],
      ['qa-baseline-game-1440.png', 'L1(基线)'],
    ]
  : [
      ['qa-after-menu-1440.png', '菜单'],
      ['qa-after-game-1440.png', 'L1'],
      ['qa-after-l2-1440.png', 'L2'],
      ['qa-after-l3-1440.png', 'L3'],
    ];
const ANCHOR = { x: 1152, y: 212 };
const THRESH = [95, 120, 140];

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
await page.goto('about:blank');
const t = tracker('moon-png');
const R = {};

const measure = async (b64) => {
  return page.evaluate(
    async ({ b64, THRESH, ANCHOR }) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const cv = document.createElement('canvas');
      cv.width = img.width;
      cv.height = img.height;
      const g = cv.getContext('2d');
      g.drawImage(img, 0, 0);
      const W = img.width, H = img.height;
      const d = g.getImageData(0, 0, W, H).data;
      const lum = new Float32Array(W * H);
      for (let i = 0, j = 0; i < d.length; i += 4, j++) lum[j] = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      const R = 200;
      const x0 = Math.max(0, Math.min(W - 1, Math.round(ANCHOR.x) - R));
      const y0 = Math.max(0, Math.min(H - 1, Math.round(ANCHOR.y) - R));
      const w = Math.min(W - x0, R * 2);
      const h = Math.min(H - y0, R * 2);
      const out = { W, H, clip: { x0, y0, w, h }, thresh: {} };
      for (const T of THRESH) {
        const rows = new Int32Array(h);
        const cols = new Int32Array(w);
        let bright = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (lum[(y0 + y) * W + (x0 + x)] > T) {
              rows[y]++;
              cols[x]++;
              bright++;
            }
          }
        }
        const maxRow = Math.max(...rows);
        const maxCol = Math.max(...cols);
        let pr = 0;
        for (let y = 0; y < h; y++) if (rows[y] > rows[pr]) pr = y;
        let up = pr, dn = pr;
        while (up > 0 && rows[up - 1] >= maxRow * 0.45) up--;
        while (dn < h - 1 && rows[dn + 1] >= maxRow * 0.45) dn++;
        let pc = 0;
        for (let x = 0; x < w; x++) if (cols[x] > cols[pc]) pc = x;
        let lf = pc, rt = pc;
        while (lf > 0 && cols[lf - 1] >= maxCol * 0.45) lf--;
        while (rt < w - 1 && cols[rt + 1] >= maxCol * 0.45) rt++;
        out.thresh[T] = {
          maxRow, maxCol, bright,
          discH: dn - up + 1,
          discW: rt - lf + 1,
          fracH: +((dn - up + 1) / H).toFixed(3),
          fracW: +((rt - lf + 1) / H).toFixed(3),
          box: { x0: x0 + lf, x1: x0 + rt, y0: y0 + up, y1: y0 + dn },
        };
      }
      // 盘心亮度（锚点附近 52×52 平均）+ 同列天空对照
      const avg = (cx, cy, n) => {
        let s = 0, c = 0;
        for (let y = Math.max(0, cy - n); y < Math.min(H, cy + n); y++) for (let x = Math.max(0, cx - n); x < Math.min(W, cx + n); x++) { s += lum[y * W + x]; c++; }
        return +(s / c).toFixed(1);
      };
      out.discMean = avg(ANCHOR.x, ANCHOR.y, 26);
      out.skyMean = avg(ANCHOR.x, Math.min(H - 30, ANCHOR.y + 330), 26);
      return out;
    },
    { b64, THRESH, ANCHOR }
  );
};

for (const [file, label] of FILES) {
  const p = path.join(SHOTS, file);
  if (!fs.existsSync(p)) {
    t(false, `${label} 截图缺失 ${file}`);
    continue;
  }
  const b64 = fs.readFileSync(p).toString('base64');
  const m = await measure(b64);
  R[label] = { file, ...m };
  console.log(`   [${label}] ${file}: 盘心亮度 ${m.discMean} vs 天空 ${m.skyMean}`);
  for (const T of THRESH) {
    const x = m.thresh[T];
    console.log(`      阈值 ${T}: 垂直直径 ${x.discH}px=${(x.fracH * 100).toFixed(1)}% 屏高 / 水平 ${x.discW}px=${(x.fracW * 100).toFixed(1)}% / 亮像素 ${x.bright} / 盒 ${JSON.stringify(x.box)}`);
  }
  const a = m.thresh[95];
  t(m.discMean >= 90 && m.discMean >= m.skyMean + 45, `${label} 月盘真画在画面上（亮度 ${m.discMean} vs 天空 ${m.skyMean}）`, [m.discMean, m.skyMean]);
  t(a.fracH >= 0.15 && a.fracH <= 0.26, `${label} 月盘垂直直径（阈值 95）${(a.fracH * 100).toFixed(1)}% 屏高（规格 18–24%，含暗缘容差 15–26%）`, a.fracH);
  // 水平带会被月环与同屏亮物（浮空岛/晶体/门柱）污染，不作判据，仅打印
  console.log(`      （水平 ${(a.fracW * 100).toFixed(1)}% 屏高，含月环/亮物，不作判据）`);
}

R.summary = t.summary();
writeResult(BASE ? 'qa-moon-png.baseline.json' : 'qa-moon-png.json', R);
await browser.close();
console.log('QA-MOON-PNG DONE');
