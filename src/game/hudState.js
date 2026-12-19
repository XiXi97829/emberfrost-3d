// HUD 派生层（纯函数）：只读 sim state + 关卡数据，不碰 DOM / 引擎 / 网络。
// 状态胶囊栏、被困/获救判定、松手预警判据、首次动作条都从这里派生，便于 tests/ 单测。
import { starsForDeaths } from './progress.js';

// 首次进入某关时的"现在做"动作条（≤24 字）与要高亮的那一块板（UI 常量，不改关卡几何）。
export const FIRST_ACTIONS = [
  { padId: 'plate-fire', text: '冰女孩 → 踩橙色圆盘，给火男孩升桥' },
  { padId: 'plate-lift', text: '冰女孩 → 踩金色圆盘，升起升降台' },
  { padId: 'plate-lift', text: '冰女孩 → 踩金色圆盘，升起升降台' },
  { padId: 'plate-a', text: '冰踩金盘 升火升桥' },
  { padId: 'plate-lift', text: '冰踩金盘 升圣台' },
  { padId: 'plate-lift', text: '冰踩金盘 送火升圣台' },
];

// 状态栏里机关与平台的叫法（颜色 + 物件，与关卡 hint 用词一致）。
const PAD_INFO = {
  vestibule: {
    'plate-fire': { pad: '橙盘', target: '左桥', tone: 'gold' },
    'plate-water-top': { pad: '青盘', target: '右桥', tone: 'gold' },
  },
  aqueduct: {
    'plate-lift': { pad: '金盘', target: '升降台', tone: 'gold' },
    'plate-balcony': { pad: '青盘', target: '青桥', tone: 'gold' },
    'latch-high': { pad: '金符文', target: '高桥', tone: 'gold' },
  },
  sanctum: {
    'plate-lift': { pad: '金盘', target: '升降台', tone: 'gold' },
    'plate-center': { pad: '金盘', target: '双桥', tone: 'gold' },
    'latch-left': { pad: '左符文', target: '火闸', tone: 'gold' },
    'latch-right': { pad: '右符文', target: '冰闸', tone: 'gold' },
  },
  copper: {
    'plate-a': { pad: '金盘', target: '火升桥', tone: 'gold' },
    'plate-c': { pad: '金盘', target: '冰升桥', tone: 'gold' },
    'latch-left': { pad: '青符文', target: '冰闸', tone: 'gold' },
    'latch-right': { pad: '橙符文', target: '火闸', tone: 'gold' },
    'latch-vault': { pad: '金符文', target: '双闸', tone: 'gold' },
  },
  abyss: {
    'plate-lift': { pad: '金盘', target: '升降台', tone: 'gold' },
    'latch-center': { pad: '金符文', target: '双桥', tone: 'gold' },
    'latch-left': { pad: '橙符文', target: '火闸', tone: 'gold' },
    'latch-right': { pad: '青符文', target: '冰闸', tone: 'gold' },
  },
  apex: {
    'plate-lift': { pad: '金盘', target: '升降台', tone: 'gold' },
    'plate-center': { pad: '金盘', target: '双桥', tone: 'gold' },
    'latch-apex': { pad: '金符文', target: '终门', tone: 'gold' },
    'latch-left': { pad: '橙符文', target: '火闸', tone: 'gold' },
    'latch-right': { pad: '青符文', target: '冰闸', tone: 'gold' },
  },
};

export function formatTime(sec) {
  let s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  s %= 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function padInfo(level, padId) {
  const row = PAD_INFO[level?.id]?.[padId];
  if (row) return row;
  return { pad: padId, target: '', tone: 'gold' };
}

export function firstAction(levelIndex) {
  return FIRST_ACTIONS[levelIndex] || FIRST_ACTIONS[0];
}

/** 某块板驱动的平台 id 集合（静态数据派生）。 */
export function padDrivenPlatformIds(level, padId) {
  const ids = new Set();
  if (!level) return ids;
  for (const def of level.platforms) {
    if (def.requires && def.requires.includes(padId)) ids.add(def.id);
  }
  return ids;
}

/**
 * GD-02① 松手预警判据（与 VFX-04 同一个布尔）：
 * hold 型板被松开、且它驱动的平台上此刻站着一名 alive && grounded 的玩家。
 */
export function isHoldPadThreat(state, level, padId) {
  if (!state || !level) return false;
  const pad = level.pads.find((p) => p.id === padId);
  if (!pad || pad.kind !== 'hold') return false;
  const ids = padDrivenPlatformIds(level, padId);
  if (!ids.size) return false;
  for (const p of state.players) {
    if (p && p.alive && p.grounded && p.groundId && ids.has(p.groundId)) return true;
  }
  return false;
}

/**
 * GD-02② 被困判定（纯客户端派生，不改判定）：
 * 玩家站在移动平台上（grounded && groundId），脚底低于任一液体表面 0.1 以上，且处于该液体 xz 范围内。
 */
export function deriveTrapped(state, level) {
  const out = [false, false];
  if (!state || !level) return out;
  for (let i = 0; i < 2; i++) {
    const p = state.players[i];
    if (!p || !p.alive || !p.grounded || !p.groundId) continue;
    for (const h of level.hazards) {
      if (Math.abs(p.x - h.x) > h.w / 2 + 0.25) continue;
      if (Math.abs(p.z - h.z) > h.d / 2 + 0.25) continue;
      if (p.y < h.y - 0.1) {
        out[i] = true;
        break;
      }
    }
  }
  return out;
}

/** GD-02③ 获救上升沿：先前被困、现在不再被困、仍然存活，且被托回液面附近（脚底 ≥ 液面 - 0.10，与被困阈值一致）。 */
export function deriveRescued(state, level, wasTrapped, nowTrapped) {
  const out = [false, false];
  if (!state || !level || !wasTrapped) return out;
  for (let i = 0; i < 2; i++) {
    if (!wasTrapped[i] || nowTrapped[i]) continue;
    const p = state.players[i];
    if (!p || !p.alive || !p.grounded) continue;
    // 托回液面以上 0.08：对仍在其 xz 范围内的液体做检查
    let ok = true;
    for (const h of level.hazards) {
      if (Math.abs(p.x - h.x) > h.w / 2 + 0.25) continue;
      if (Math.abs(p.z - h.z) > h.d / 2 + 0.25) continue;
      // 与被困判定同一阈值（0.10）：避免 [-0.10, -0.08) 死区在低帧率下漏掉获救上升沿
      if (p.y < h.y - 0.1) ok = false;
    }
    if (ok) out[i] = true;
  }
  return out;
}

export function isInExit(p, exit) {
  if (!p || !exit || !p.alive || !p.grounded) return false;
  return Math.abs(p.x - exit.x) <= 0.55 && Math.abs(p.z - exit.z) <= 0.52 && Math.abs(p.y - exit.y) <= 0.3;
}

/** 玩家当前踩在哪块板上（与 sim evaluatePads 同一几何判据，纯只读）。 */
export function padUnderPlayer(p, level) {
  if (!p || !level || !p.alive || !p.grounded || p.groundId) return null;
  for (const pad of level.pads) {
    if (Math.abs(p.y - pad.y) > 0.09) continue;
    if (Math.abs(p.x - pad.x) <= pad.w / 2 + 0.06 && Math.abs(p.z - pad.z) <= pad.d / 2 + 0.06) return pad;
  }
  return null;
}

const SLOT_WHO = { fire: '火男孩', water: '冰女孩' };
const SLOT_ICON = { fire: 'flame', water: 'drop' };

function mechChips(state, level) {
  const chips = [];
  if (!state || !level) return chips;
  for (const pad of level.pads) {
    if (!state.triggers || !state.triggers[pad.id]) continue;
    const info = padInfo(level, pad.id);
    if (pad.kind === 'latch') {
      chips.push({
        id: `pad-${pad.id}`,
        kind: 'mech',
        on: true,
        tone: info.tone,
        icon: 'latch',
        label: `${info.pad} → ${info.target} 已开启`,
      });
    } else {
      // 该板驱动的平台是否都已到位
      let allUp = true;
      const ids = padDrivenPlatformIds(level, pad.id);
      for (const def of level.platforms) {
        if (!ids.has(def.id)) continue;
        const idx = level.platforms.indexOf(def);
        const st = state.platforms[idx];
        if (!st || st.t < 0.999) allUp = false;
      }
      chips.push({
        id: `pad-${pad.id}`,
        kind: 'mech',
        on: true,
        tone: info.tone,
        icon: 'hold',
        label: `${info.pad} → ${info.target} ${allUp ? '已升起' : '升起中'}`,
      });
    }
  }
  return chips;
}

/**
 * GD-03 / A-10 / GD-06 状态胶囊栏数据。
 * opts: { mode: 'local'|'online', ownSlot: 'fire'|'water' }
 * 返回 { visible, chips: [{ id, kind, on, tone, icon, label }] }
 */
export function deriveStatusChips(state, level, opts = {}) {
  const chips = [];
  if (!state || !level) return { visible: false, chips };
  const mode = opts.mode === 'online' ? 'online' : 'local';
  const trapped = deriveTrapped(state, level);
  const ps = state.players;
  const fireIn = isInExit(ps[0], level.exits.fire);
  const waterIn = isInExit(ps[1], level.exits.water);

  for (const c of mechChips(state, level)) chips.push(c);

  if (mode === 'online') {
    const ownIdx = opts.ownSlot === 'water' ? 1 : 0;
    const own = ps[ownIdx];
    const mate = ps[1 - ownIdx];
    if (trapped[ownIdx]) {
      chips.push({ id: 'self-trapped', kind: 'self', on: true, tone: own.slot, icon: 'bubble', label: '你被困在水底' });
    }
    const ownIn = ownIdx === 0 ? fireIn : waterIn;
    const mateIn = ownIdx === 0 ? waterIn : fireIn;
    if (ownIn && !mateIn) {
      chips.push({ id: 'self-ready', kind: 'self', on: true, tone: own.slot, icon: 'flag', label: '你已就位，等队友' });
    }
    const who = SLOT_WHO[mate.slot];
    if (trapped[1 - ownIdx]) {
      chips.push({ id: 'mate', kind: 'mate', on: true, tone: mate.slot, icon: 'bubble', label: `${who} · 被困水底` });
    } else if (!mate.alive) {
      const t = Math.max(0, mate.respawnTimer || 0).toFixed(1);
      chips.push({ id: 'mate', kind: 'mate', on: true, tone: mate.slot, icon: 'skull', label: `${who} · 阵亡，${t}s 后复活` });
    } else {
      const pad = padUnderPlayer(mate, level);
      if (pad) {
        const info = padInfo(level, pad.id);
        chips.push({
          id: 'mate',
          kind: 'mate',
          on: true,
          tone: info.tone,
          icon: pad.kind === 'latch' ? 'latch' : 'hold',
          label: `${who} · 按住【${info.pad}】`,
        });
      } else if (mateIn) {
        chips.push({ id: 'mate', kind: 'mate', on: true, tone: mate.slot, icon: 'flag', label: `${who} · 已就位，等你` });
      } else {
        const moving = Math.hypot(mate.vx || 0, mate.vz || 0) > 0.4;
        chips.push({
          id: 'mate',
          kind: 'mate',
          on: false,
          tone: mate.slot,
          icon: SLOT_ICON[mate.slot],
          label: `${who} · ${moving ? '移动中' : '待机'}`,
        });
      }
    }
  } else {
    for (let i = 0; i < 2; i++) {
      const p = ps[i];
      const who = SLOT_WHO[p.slot];
      if (trapped[i]) {
        chips.push({ id: `p${i}-trapped`, kind: 'self', on: true, tone: p.slot, icon: 'bubble', label: `${who} · 被困水底` });
      } else if (!p.alive) {
        chips.push({ id: `p${i}-dead`, kind: 'self', on: true, tone: p.slot, icon: 'skull', label: `${who} · 阵亡，${Math.max(0, p.respawnTimer || 0).toFixed(1)}s 后复活` });
      }
    }
    const otherIn = (i) => (i === 0 ? waterIn : fireIn);
    if (fireIn && !waterIn && ps[0].alive) {
      chips.push({ id: 'ready-fire', kind: 'self', on: true, tone: 'fire', icon: 'flag', label: '火男孩 · 已就位，等队友' });
    }
    if (waterIn && !fireIn && ps[1].alive) {
      chips.push({ id: 'ready-water', kind: 'self', on: true, tone: 'water', icon: 'flag', label: '冰女孩 · 已就位，等队友' });
    }
    void otherIn;
  }
  return { visible: chips.length > 0, chips };
}

/** QA-13 / R7：章节 pill 的本机最佳纪录副文案；无纪录返回 null（保留原副标题）。 */
export function deriveBestSub(best) {
  if (!best || !Number.isFinite(best.bestTime)) return null;
  const stars = starsForDeaths(best.bestDeaths ?? 0);
  const filled = '★'.repeat(stars);
  const hollow = '☆'.repeat(3 - stars);
  return `最佳 ${formatTime(best.bestTime)} · ${filled}${hollow}`;
}
