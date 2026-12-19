// 本地最佳纪录（仅存于浏览器 localStorage，不参与联机权威逻辑）。
const KEY = 'emberfrost3d.progress.v1';
// 首次引导（入场字卡 + "现在做"动作条）已看过的关卡，独立 key，不影响评分记录。
const INTRO_KEY = 'emberfrost3d.introSeen.v1';

export function loadProgress() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export function getBest(levelId) {
  const all = loadProgress();
  return all[levelId] || null;
}

export function starsForDeaths(deaths) {
  if (deaths === 0) return 3;
  if (deaths <= 2) return 2;
  return 1;
}

/**
 * 记录一次通关，返回 { isNewBest, isNewTimeBest, isNewDeathsBest, best }。
 * - 评星只看失误次数；最佳纪录分别按"用时更短"与"失误更少"计算（两种进步各自给正反馈）。
 * - isNewBest 保留旧语义（用时新低，含首次通关），供旧调用方兼容。
 * - 记录结构不变：{ bestTime, bestDeaths, plays }。
 */
export function recordResult(levelId, finish) {
  const all = loadProgress();
  const prev = all[levelId] || null;
  const time = Math.max(0, finish.time || 0);
  const deaths = Math.max(0, finish.deaths || 0);
  const isNewTimeBest = !prev || time < prev.bestTime - 0.005;
  const isNewDeathsBest = !prev || deaths < (prev.bestDeaths ?? Infinity);
  const best = {
    bestTime: isNewTimeBest ? time : prev.bestTime,
    bestDeaths: isNewDeathsBest ? deaths : Math.min(deaths, prev.bestDeaths ?? deaths),
    plays: (prev?.plays || 0) + 1,
  };
  all[levelId] = best;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    /* ignore quota / privacy mode */
  }
  return { isNewBest: isNewTimeBest, isNewTimeBest, isNewDeathsBest, best };
}

export function clearProgress() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// 首次进入某关的引导标记（独立 localStorage key）
// ---------------------------------------------------------------------------
function loadIntroSeen() {
  try {
    const raw = localStorage.getItem(INTRO_KEY);
    if (!raw) return {};
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export function hasSeenIntro(levelId) {
  return !!loadIntroSeen()[levelId];
}

export function markIntroSeen(levelId) {
  const seen = loadIntroSeen();
  if (seen[levelId]) return;
  seen[levelId] = 1;
  try {
    localStorage.setItem(INTRO_KEY, JSON.stringify(seen));
  } catch {
    /* ignore */
  }
}

export function clearIntroSeen() {
  try {
    localStorage.removeItem(INTRO_KEY);
  } catch {
    /* ignore */
  }
}
