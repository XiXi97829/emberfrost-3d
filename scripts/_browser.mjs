// 自动化脚本共用的浏览器启动器：优先 CHROME_PATH，其次常见的 Chrome / Edge 安装位置。
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean);

export function findChrome() {
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      /* ignore */
    }
  }
  throw new Error('找不到 Chrome/Chromium/Edge。请设置环境变量 CHROME_PATH 指向浏览器可执行文件。');
}

export const BASE_ARGS = ['--ignore-gpu-blocklist', '--enable-webgl', '--window-size=1440,940'];

export async function launchBrowser(extraArgs = []) {
  return chromium.launch({
    executablePath: findChrome(),
    headless: !process.env.HEADED,
    args: [...BASE_ARGS, ...extraArgs],
  });
}
