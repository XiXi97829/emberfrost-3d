// 联机对局会话：封装快照缓冲、输入节流上报、插值渲染状态与延迟测量。
import { interpolateState } from './interpolation.js';

const INPUT_INTERVAL = 1000 / 30;
const INTERP_DELAY = 0.085;

export class OnlineSession {
  constructor(client, payload, { onPing } = {}) {
    this.client = client;
    this.levelIndex = payload.levelIndex;
    this.levelId = payload.levelId;
    this.snapshots = [];
    this.latest = null;
    this.events = [];
    this.lastBoolKey = '';
    this.lastVecKey = '';
    this.lastSentAt = 0;
    this.seq = 0;
    this.rtt = null;
    this.onPing = onPing || null;
    this.lastSnapAt = performance.now();

    this._push(payload.state);
    this._offSnapshot = client.on('snapshot', (msg) => this._onSnapshot(msg));
    this._offPong = client.on('pong', (msg) => this._onPong(msg));
    this._pingTimer = window.setInterval(() => this._ping(), 2000);
    // 首次测量稍作延迟，避开进关瞬间的着色器编译卡顿，避免显示虚高的首包延迟
    this._firstPingTimer = window.setTimeout(() => this._ping(), 650);
  }

  _push(state) {
    const now = performance.now() / 1000;
    this.snapshots.push({ t: now, state });
    while (this.snapshots.length > 26) this.snapshots.shift();
    this.latest = state;
  }

  _onSnapshot(msg) {
    if (!msg || !msg.state) return;
    this._push(msg.state);
    if (Array.isArray(msg.events) && msg.events.length) {
      this.events.push(...msg.events);
    }
    this.lastSnapAt = performance.now();
  }

  resetLevel(payload) {
    this.levelIndex = payload.levelIndex;
    this.levelId = payload.levelId;
    this.snapshots = [];
    this.latest = null;
    this.events = [];
    this._push(payload.state);
    this.lastBoolKey = '';
    this.lastVecKey = '';
    this.lastSentAt = 0;
    this.seq = 0;
    this.lastSnapAt = performance.now();
  }

  _ping() {
    this.client.send({ type: 'ping', t: performance.now() });
  }

  _onPong(msg) {
    if (msg && typeof msg.t === 'number') {
      const rtt = Math.max(0, performance.now() - msg.t);
      this.rtt = rtt;
      if (this.onPing) this.onPing(rtt);
    }
  }

  /** 每帧调用；内部按 30Hz 或输入变化时发送，不依赖画面帧率。 */
  sendInput(input) {
    const now = performance.now();
    const boolKey = `${input.left ? 1 : 0}${input.right ? 1 : 0}${input.up ? 1 : 0}${input.down ? 1 : 0}${input.jump ? 1 : 0}`;
    // 路线 A：可选 ax/az（世界轴单位向量）量化进 key，避免浮点尾数抖动触发重发
    const hasVec = typeof input.ax === 'number' && typeof input.az === 'number';
    const qx = hasVec ? Math.round(Math.min(1, Math.max(-1, input.ax)) * 64) : 0;
    const qz = hasVec ? Math.round(Math.min(1, Math.max(-1, input.az)) * 64) : 0;
    const vecKey = hasVec ? `${qx},${qz}` : '';
    const boolChanged = boolKey !== this.lastBoolKey;
    const vecChanged = vecKey !== this.lastVecKey;
    const due = now - this.lastSentAt >= INPUT_INTERVAL;
    if (boolChanged || (vecChanged && due) || due) {
      const payload = {
        left: !!input.left,
        right: !!input.right,
        up: !!input.up,
        down: !!input.down,
        jump: !!input.jump,
      };
      if (hasVec) {
        payload.ax = qx / 64;
        payload.az = qz / 64;
      }
      this.client.send({ type: 'input', seq: ++this.seq, input: payload });
      this.lastBoolKey = boolKey;
      this.lastVecKey = vecKey;
      this.lastSentAt = now;
    }
  }

  /** 取出并清空自上次调用以来收到的事件。 */
  drainEvents() {
    if (!this.events.length) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  /** 返回当前应渲染的状态（按固定延迟插值平滑）。 */
  getRenderState(nowSec = performance.now() / 1000) {
    const snaps = this.snapshots;
    if (!snaps.length) return this.latest;
    const target = nowSec - INTERP_DELAY;
    if (snaps.length === 1 || target <= snaps[0].t) return snaps[0].state;
    const last = snaps[snaps.length - 1];
    if (target >= last.t) return last.state;
    // 从后往前找包住 target 的两个快照
    for (let i = snaps.length - 1; i > 0; i--) {
      const b = snaps[i];
      const a = snaps[i - 1];
      if (target >= a.t) {
        const span = Math.max(0.001, b.t - a.t);
        const alpha = Math.min(1, Math.max(0, (target - a.t) / span));
        return interpolateState(a.state, b.state, alpha);
      }
    }
    return last.state;
  }

  destroy() {
    if (this._pingTimer) window.clearInterval(this._pingTimer);
    if (this._firstPingTimer) window.clearTimeout(this._firstPingTimer);
    this._pingTimer = null;
    this._firstPingTimer = null;
    if (this._offSnapshot) this._offSnapshot();
    if (this._offPong) this._offPong();
    this._offSnapshot = null;
    this._offPong = null;
    this.events = [];
  }
}
