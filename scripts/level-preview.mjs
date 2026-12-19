// 关卡预览截图工具：node scripts/level-preview.mjs [baseURL]
// 依次拍摄主菜单六章预览、六关进入引导、动作条与静态提示画面。
import path from 'node:path';
import fs from 'node:fs';
import { launchBrowser } from './_browser.mjs';

const BASE = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = path.resolve('shots');
fs.mkdirSync(OUT, { recursive: true });
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const wait = (ms) => page.waitForTimeout(ms);
const snap = (name) => page.screenshot({ path: path.join(OUT, name) });

await page.goto(BASE, { waitUntil: 'load' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('#boot.is-done', { state: 'attached', timeout: 20000 });
await wait(1200);

for (const i of [0, 1, 2, 3, 4, 5]) {
  if (!(await page.isVisible('#menu'))) throw new Error('menu not visible before chapter ' + i);
  await page.click(`.chapter-pill[data-level="${i}"]`);
  await wait(1300);
  await snap(`levels-v2-menu-ch${i + 1}.png`);

  await page.click('#btn-local');
  await wait(650);
  await snap(`levels-v2-l${i + 1}-intro.png`);
  await wait(1900);
  await snap(`levels-v2-l${i + 1}-guide.png`);
  await wait(5200);
  await snap(`levels-v2-l${i + 1}-hint.png`);

  // 暂停 → 返回主菜单，准备下一章
  await page.keyboard.press('Escape');
  await wait(350);
  await page.click('#btn-pause-menu');
  await wait(700);
}
console.log('errors:', errors.length, errors.slice(0, 5));
await browser.close();
