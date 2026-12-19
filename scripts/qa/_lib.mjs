// QA 验收探针共用工具（只读：不改源码/服务/数据）。
// 用法：node scripts/qa/xxx.mjs（可设 BASE_URL，默认 http://127.0.0.1:8787/）
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const SHOTS = path.join(ROOT, 'shots');
export const LOGS = path.join(ROOT, 'scripts/qa/logs');
export const BASE = process.env.BASE_URL || 'http://127.0.0.1:8787/';
fs.mkdirSync(LOGS, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 断言收集器：不抛异常，跑完统一汇总（便于一次跑完拿到全部读数）。 */
export function tracker(tag) {
  const items = [];
  const t = (cond, msg, actual) => {
    const ok = !!cond;
    items.push({ ok, msg, actual: actual === undefined ? null : actual });
    console.log(`${ok ? '  ok  ' : '  FAIL'} ${msg}${actual !== undefined ? '   → ' + JSON.stringify(actual) : ''}`);
    return ok;
  };
  t.items = items;
  t.summary = () => {
    const fail = items.filter((i) => !i.ok);
    console.log(`\n[${tag}] ${items.length - fail.length}/${items.length} 通过，失败 ${fail.length}`);
    for (const f of fail) console.log(`   ✗ ${f.msg}  ${JSON.stringify(f.actual)}`);
    return { tag, total: items.length, pass: items.length - fail.length, fail: fail.length, items };
  };
  return t;
}

export function writeResult(name, data) {
  const p = path.join(LOGS, name);
  fs.writeFileSync(p, JSON.stringify(data, null, 2));
  console.log('结果已写入', p);
  return p;
}

export function attachErrors(page, tag, errors) {
  page.on('pageerror', (e) => {
    errors.push(`${tag}:pageerror:${e.message}`);
    console.log(`[${tag} pageerror]`, e.message);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') {
      errors.push(`${tag}:console:${m.text()}`);
      console.log(`[${tag} console.error]`, m.text());
    }
  });
}

export async function snap(page, name) {
  const p = path.join(SHOTS, name);
  await page.screenshot({ path: p });
  console.log('   [shot]', name);
  return p;
}

export async function health() {
  const r = await fetch('http://127.0.0.1:8787/health');
  return r.json();
}

/** 截图像素亮度统计（在页面内解码 PNG；独立来源：画面里真的亮/暗才能量到）。 */
export async function pixelStats(page, clip) {
  const vp = page.viewportSize();
  const c = {
    x: Math.max(0, Math.round(clip.x)),
    y: Math.max(0, Math.round(clip.y)),
    width: Math.min(vp.width - Math.max(0, Math.round(clip.x)), Math.round(clip.width)),
    height: Math.min(vp.height - Math.max(0, Math.round(clip.y)), Math.round(clip.height)),
  };
  if (c.width < 4 || c.height < 4) return { error: 'empty clip', clip: c };
  const buf = await page.screenshot({ clip: c });
  const b64 = buf.toString('base64');
  const st = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = img.height;
    const g = cv.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    const n = d.length / 4;
    const arr = new Uint8Array(n);
    let sum = 0;
    for (let i = 0, j = 0; i < d.length; i += 4, j++) {
      const l = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
      arr[j] = l;
      sum += l;
    }
    const sorted = Array.from(arr).sort((a, b) => a - b);
    const q = (p) => sorted[Math.min(n - 1, Math.max(0, Math.floor((n - 1) * p)))];
    let hi = 0;
    for (let j = 0; j < n; j++) if (arr[j] > 147.9) hi++; // >58% of 255
    return {
      mean: +(sum / n).toFixed(1),
      p50: q(0.5),
      p95: q(0.95),
      max: sorted[n - 1],
      px: n,
      pctOver58: +((hi / n) * 100).toFixed(2),
    };
  }, b64);
  return { clip: c, ...st };
}

/** 菜单/游戏中若干 selector 的矩形 + 字号。 */
export async function probeRects(page, sels) {
  return page.evaluate((sels) => {
    const out = {};
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) {
        out[sel] = null;
        continue;
      }
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const visible = cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0 && r.width > 0 && r.height > 0;
      out[sel] = {
        visible,
        fs: cs.fontSize,
        color: cs.color,
        r: [+r.left.toFixed(1), +r.top.toFixed(1), +r.right.toFixed(1), +r.bottom.toFixed(1)],
        x0: +r.left.toFixed(1),
        y0: +r.top.toFixed(1),
        x1: +r.right.toFixed(1),
        y1: +r.bottom.toFixed(1),
      };
    }
    return out;
  }, sels);
}

export const overlaps = (a, b) => a.x0 < b.x1 - 0.5 && a.x1 > b.x0 + 0.5 && a.y0 < b.y1 - 0.5 && a.y1 > b.y0 + 0.5;

/** 版式审计：可见文本/控件是否出视口 + 页面是否出现滚动条。 */
export async function auditLayout(page, sels = []) {
  return page.evaluate((sels) => {
    const vw = innerWidth;
    const vh = innerHeight;
    const out = {
      vw,
      vh,
      scroll: {
        docH: document.documentElement.scrollHeight,
        docW: document.documentElement.scrollWidth,
        y: Math.round(scrollY),
        x: Math.round(scrollX),
      },
      clipped: [],
      fonts: {},
    };
    const vis = (el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    for (const el of document.querySelectorAll('body *')) {
      if (['CANVAS', 'SCRIPT', 'STYLE', 'SVG', 'PATH', 'BR'].includes(el.tagName)) continue;
      if (el.closest('.is-hidden')) continue;
      if (el.getAttribute('aria-hidden') === 'true') continue;
      if (!vis(el)) continue;
      const ownText = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim().length);
      const interactive = ['BUTTON', 'INPUT', 'A', 'LABEL', 'SELECT', 'TEXTAREA'].includes(el.tagName);
      if (!ownText && !interactive) continue;
      const r = el.getBoundingClientRect();
      if (r.bottom > vh + 0.5 || r.right > vw + 0.5 || r.top < -0.5 || r.left < -0.5) {
        out.clipped.push({
          tag: el.tagName,
          id: el.id || '',
          cls: String(el.className || '').slice(0, 36),
          text: (el.textContent || '').trim().slice(0, 22),
          r: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)],
        });
      }
    }
    for (const sel of sels) {
      const el = document.querySelector(sel);
      if (!el) {
        out.fonts[sel] = null;
        continue;
      }
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      out.fonts[sel] = { fs: cs.fontSize, color: cs.color, vis: vis(el), x0: +r.left.toFixed(1), y0: +r.top.toFixed(1), x1: +r.right.toFixed(1), y1: +r.bottom.toFixed(1) };
    }
    return out;
  }, sels);
}

/** 面板是否内部滚动（内容超出面板）。 */
export async function panelScroll(page, sel) {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    return { scrollH: el.scrollHeight, clientH: el.clientHeight, scrollW: el.scrollWidth, clientW: el.clientWidth, overflows: el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 };
  }, sel);
}

/** 对话框可访问性快照：role / aria-modal / aria-labelledby / 焦点 / Tab 圈定。 */
export async function dialogA11y(page, modalSel, tabs = 6) {
  const info = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    const ae = document.activeElement;
    return {
      visible: cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0,
      role: el.getAttribute('role'),
      ariaModal: el.getAttribute('aria-modal'),
      labelledby: el.getAttribute('aria-labelledby'),
      labelText: (() => {
        const id = el.getAttribute('aria-labelledby');
        const l = id ? document.getElementById(id) : null;
        return l ? l.textContent.trim() : null;
      })(),
      focused: ae ? ae.id || ae.tagName : null,
      focusInModal: !!(ae && el.contains(ae)),
    };
  }, modalSel);
  const tabSeq = [];
  for (let i = 0; i < tabs; i++) {
    await page.keyboard.press('Tab');
    tabSeq.push(
      await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        const ae = document.activeElement;
        return { id: ae ? ae.id || ae.tagName : null, inside: !!(ae && el && el.contains(ae)) };
      }, modalSel)
    );
  }
  info.tabSeq = tabSeq;
  info.trapped = tabSeq.every((s) => s.inside);
  return info;
}

/** 月亮探针：锚点 NDC → 屏幕像素 + 月盘直径占屏高比例 + depthTest/opacity。 */
export async function moonProbe(page) {
  return page.evaluate(() => {
    const r = window.__emberfrost.renderer;
    const cam = r.camera;
    const m = r.moon;
    const V3 = m.position.constructor;
    const c = new V3();
    m.getWorldPosition(c);
    cam.updateMatrixWorld();
    const W = innerWidth;
    const H = innerHeight;
    const cn = c.clone().project(cam);
    const e = cam.matrixWorld.elements;
    const half = m.scale.x / 2;
    const p1 = new V3(c.x + e[0] * half, c.y + e[1] * half, c.z + e[2] * half).project(cam);
    const cx = (cn.x * 0.5 + 0.5) * W;
    const cy = (-cn.y * 0.5 + 0.5) * H;
    const px = (p1.x * 0.5 + 0.5) * W;
    return {
      visible: m.visible && m.material.opacity > 0.1 && !m.material.visible === false,
      opacity: m.material.opacity,
      depthTest: m.material.depthTest,
      cx: Math.round(cx),
      cy: Math.round(cy),
      halfPx: Math.round(Math.abs(px - cx)),
      fracOfH: +((Math.abs(px - cx) * 2) / H).toFixed(3),
    };
  });
}
