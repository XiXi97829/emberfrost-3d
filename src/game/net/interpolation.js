// 联机快照插值：把服务器 30Hz 的离散快照平滑成 60fps 的渲染状态。
// 位置连续插值，布尔量/收集状态取时间上更近的一份，避免视觉抖动。

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function interpolateState(prev, next, alpha) {
  if (!prev) return next;
  if (!next) return prev;
  const t = clamp01(alpha);
  const near = t < 0.5 ? prev : next;

  const players = next.players.map((pb, i) => {
    const pa = prev.players[i] || pb;
    const base = t < 0.5 ? pa : pb;
    // 复活/传送/重生时位置会跳变，此时直接取较近的一份，避免角色在屏幕上“拖影滑行”。
    const teleported =
      pa.alive !== pb.alive ||
      Math.abs(pa.x - pb.x) > 3.2 ||
      Math.abs(pa.y - pb.y) > 2.2 ||
      Math.abs(pa.z - pb.z) > 3.2;
    return {
      ...base,
      x: teleported ? base.x : lerp(pa.x, pb.x, t),
      y: teleported ? base.y : lerp(pa.y, pb.y, t),
      z: teleported ? base.z : lerp(pa.z, pb.z, t),
      vx: teleported ? base.vx : lerp(pa.vx, pb.vx, t),
      vy: teleported ? base.vy : lerp(pa.vy, pb.vy, t),
      vz: teleported ? base.vz : lerp(pa.vz, pb.vz, t),
      faceX: teleported ? base.faceX : lerp(pa.faceX, pb.faceX, t),
      faceZ: teleported ? base.faceZ : lerp(pa.faceZ, pb.faceZ, t),
      grounded: base.grounded,
      groundId: base.groundId,
      alive: base.alive,
      invuln: base.invuln,
      groundIdVisual: base.groundId,
    };
  });

  const platforms = next.platforms.map((pb, i) => {
    const pa = prev.platforms[i] || pb;
    const base = t < 0.5 ? pa : pb;
    return {
      ...base,
      x: lerp(pa.x, pb.x, t),
      y: lerp(pa.y, pb.y, t),
      z: lerp(pa.z, pb.z, t),
      t: base.t,
    };
  });

  return {
    ...near,
    tick: next.tick,
    time: lerp(prev.time, next.time, t),
    status: near.status,
    players,
    platforms,
    gems: near.gems,
    triggers: near.triggers,
    unlocked: near.unlocked,
    finish: near.finish,
  };
}
