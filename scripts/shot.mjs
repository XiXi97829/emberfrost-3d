// 开发期截图脚本：node scripts/shot.mjs <url> <outfile> [width] [height] [waitMs]
import { launchBrowser } from './_browser.mjs';
const [url, outfile, w = '1440', h = '900', waitMs = '2200'] = process.argv.slice(2);
const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
page.on('console', (msg) => console.log('[console]', msg.type(), msg.text()));
page.on('pageerror', (err) => console.log('[pageerror]', err.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(Number(waitMs));
const info = await page.evaluate(() => {
  const r = window.__renderer?.renderer;
  if (!r) return { noRenderer: true };
  const gl = r.getContext();
  return {
    render: r.info.render,
    memory: r.info.memory,
    programs: r.info.programs?.length,
    glRenderer: gl.getParameter(gl.RENDERER),
    glVersion: gl.getParameter(gl.VERSION),
    lost: gl.isContextLost(),
    canvas: [r.domElement.width, r.domElement.height],
  };
});
console.log(JSON.stringify(info));
await page.screenshot({ path: outfile });
await browser.close();
console.log('saved', outfile);
