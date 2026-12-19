// 第一人称联机 E2E 共用前置：用真实鼠标（pointer lock）把 yaw 对齐到最近 45° 整数倍。
// 依据 docs/第一人称联机技术方案-v1.md §6.4：机器人逻辑不改，只把视角/罗盘重新对齐。
// 整段位移 ≤ 22.5° = 392.6px（1440×900 视口内不出界），按单事件钳制 ±120px 分段（每段 ≤100px）。
export async function aimYaw(page) {
  const fpNow = await page.evaluate(() => window.__emberfrost.getFp());
  if (fpNow.lockState === 'idle') throw new Error('aimYaw: 当前不在联机第一人称对局（lockState=idle）');
  if (!fpNow.locked) {
    let lastErr = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      await page.click('#fp-lock-layer');
      try {
        await page.waitForFunction(() => window.__emberfrost.getFp().locked === true, null, { timeout: 2000 });
        lastErr = '';
        break;
      } catch (e) {
        lastErr = await page.evaluate(() => window.__emberfrost.getFp().lockError || 'timeout');
        // Chrome 在 Esc 后约 1s 内拒绝重锁：等过冷却再点一次（R14）
        await page.waitForTimeout(1100);
      }
    }
    if (lastErr) throw new Error(`aimYaw: pointer lock failed (${lastErr})`);
    await page.waitForTimeout(80); // 吞掉「重新锁定丢弃前 2 个 rAF 帧的 movement」
  }
  const y = await page.evaluate(() => window.__emberfrost.getFp().yaw);
  const s = await page.evaluate(() => window.__emberfrost.getFp().sensRadPerPx);
  if (!(s > 0)) throw new Error(`aimYaw: bad sensRadPerPx ${s}`);
  const q = Math.PI / 4;
  const target = Math.round(y / q) * q;
  let dxTotal = Math.round((y - target) / s); // yaw' = yaw − dx·s
  let x = 720;
  while (Math.abs(dxTotal) > 0) {
    const step = Math.max(-100, Math.min(100, dxTotal));
    x += step;
    await page.mouse.move(x, 450);
    await page.waitForTimeout(30);
    dxTotal -= step;
  }
  await page.waitForTimeout(80);
  const after = await page.evaluate(() => window.__emberfrost.getFp().yaw);
  const res = Math.abs(after / q - Math.round(after / q)) * q;
  if (res > 1e-3) {
    throw new Error(`aimYaw 残差过大 yaw=${after} (residual ${res.toFixed(5)} rad)`);
  }
  return after;
}
