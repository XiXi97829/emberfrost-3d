// 联机服务器协议集成测试：不依赖浏览器，直接启动 server/index.mjs 并用 ws 客户端验证房间规则。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8800 + Math.floor(Math.random() * 120);
const URL = `ws://127.0.0.1:${PORT}/ws`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  constructor(name) {
    this.name = name;
    this.ws = new WebSocket(URL);
    this.backlog = [];
    this.waiters = [];
    this.closed = false;
    this.ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      for (let i = 0; i < this.waiters.length; i++) {
        const w = this.waiters[i];
        if (w.type === msg.type && (!w.pred || w.pred(msg))) {
          this.waiters.splice(i, 1);
          clearTimeout(w.timer);
          w.resolve(msg);
          return;
        }
      }
      this.backlog.push(msg);
    });
    this.ws.on('close', () => {
      this.closed = true;
    });
  }
  open() {
    return new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
  }
  send(msg) {
    this.ws.send(JSON.stringify(msg));
  }
  waitFor(type, pred = null, timeout = 3000) {
    const idx = this.backlog.findIndex((m) => m.type === type && (!pred || pred(m)));
    if (idx >= 0) return Promise.resolve(this.backlog.splice(idx, 1)[0]);
    return new Promise((resolve, reject) => {
      const waiter = { type, pred, resolve, timer: null };
      waiter.timer = setTimeout(() => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new Error(`${this.name}: timeout waiting for "${type}"`));
      }, timeout);
      this.waiters.push(waiter);
    });
  }
  clearBacklog() {
    this.backlog = [];
  }
  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

let serverProc;
const clients = [];
async function newClient(name) {
  const c = new Client(name);
  clients.push(c);
  await c.open();
  return c;
}

async function waitForHealth(timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retry */
    }
    await sleep(120);
  }
  throw new Error('server did not become healthy');
}

test.before(async () => {
  serverProc = spawn(process.execPath, ['server/index.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  serverProc.stderr.on('data', (d) => {
    stderr += String(d);
  });
  serverProc.on('exit', (code) => {
    if (code && code !== 0) console.error('server exited', code, stderr);
  });
  await waitForHealth();
});

test.after(() => {
  for (const c of clients) c.close();
  if (serverProc) serverProc.kill();
});

test('房间生命周期：创建 → 错误码 → 加入 → 满员 → 开始 → 输入同步 → 掉线通知', async () => {
  const host = await newClient('host');
  host.send({ type: 'create', levelIndex: 0 });
  const room = await host.waitFor('room');
  assert.equal(room.host, true);
  assert.equal(room.slot, 'fire');
  assert.match(room.roomId, /^[A-Z0-9]{4}$/);

  const guest = await newClient('guest');
  guest.send({ type: 'join', roomId: '0000' });
  const notFound = await guest.waitFor('error');
  assert.equal(notFound.code, 'ROOM_NOT_FOUND');

  guest.send({ type: 'join', roomId: room.roomId.toLowerCase() });
  const guestRoom = await guest.waitFor('room');
  assert.equal(guestRoom.host, false);
  assert.equal(guestRoom.slot, 'water');
  assert.equal(guestRoom.roomId, room.roomId);
  const joined = await host.waitFor('peerJoined');
  assert.equal(joined.slot, 'water');

  // 第三个人尝试进入已满房间
  const third = await newClient('third');
  third.send({ type: 'join', roomId: room.roomId });
  const full = await third.waitFor('error');
  assert.equal(full.code, 'ROOM_FULL');

  // 非房主不能开始
  guest.send({ type: 'start', levelIndex: 0 });
  const notHost = await guest.waitFor('error');
  assert.equal(notHost.code, 'NOT_HOST');

  // 房主开始，双方收到同一初始状态
  host.send({ type: 'start', levelIndex: 0 });
  const hostStart = await host.waitFor('started');
  const guestStart = await guest.waitFor('started');
  assert.equal(hostStart.levelIndex, 0);
  assert.equal(guestStart.levelId, 'vestibule');
  assert.deepEqual(hostStart.state.players.map((p) => p.x), guestStart.state.players.map((p) => p.x));
  assert.equal(hostStart.state.players[0].x, -4.0);

  // 输入：火男孩向左上，冰女孩向右
  host.send({ type: 'input', input: { left: true, up: true } });
  guest.send({ type: 'input', input: { right: true, jump: true, hack: 1 } });
  host.clearBacklog();
  const snap = await host.waitFor('snapshot', (m) => m.state.tick >= 24, 4000);
  assert.ok(snap.state.players[0].x < -3.8, 'fire should move left from host input');
  assert.ok(snap.state.players[0].z < 3.8, 'fire should move up from host input');
  assert.ok(snap.state.players[1].x > 3.7, 'water should move right from guest input');
  const snap2 = await host.waitFor('snapshot', (m) => m.state.tick >= snap.state.tick + 4, 3000);
  assert.ok(snap2.state.tick > snap.state.tick, 'server keeps ticking at 60Hz');
  // 快照应是合法 JSON 状态
  assert.equal(typeof snap2.state.platforms[0].x, 'number');
  assert.equal(snap2.state.status, 'playing');

  // 队友在游戏中离开 → 房主收到 peerLeft(inGame)
  guest.send({ type: 'leave' });
  const left = await host.waitFor('peerLeft');
  assert.equal(left.inGame, true);

  // 房主离开 → 房间关闭、服务器无残留房间
  host.send({ type: 'leave' });
  await host.waitFor('left');
  await sleep(200);
  const health = await waitForHealth();
  assert.equal(health.rooms, 0);
});

test('大厅队友退出与房主离开：未开局时房间保留，房主离开时通知队友', async () => {
  const host = await newClient('host2');
  host.send({ type: 'create', levelIndex: 2 });
  const room = await host.waitFor('room');
  assert.equal(room.levelIndex, 2);

  const guest = await newClient('guest2');
  guest.send({ type: 'join', roomId: room.roomId });
  await guest.waitFor('room');
  await host.waitFor('peerJoined');

  // 未开局队友退出：房间保留并可被新队友加入
  guest.close();
  const peerLeft = await host.waitFor('peerLeft');
  assert.equal(peerLeft.inGame, false);

  const guest2 = await newClient('guest3');
  guest2.send({ type: 'join', roomId: room.roomId });
  const rejoined = await guest2.waitFor('room');
  assert.equal(rejoined.roomId, room.roomId);
  await host.waitFor('peerJoined');

  // 房主离开：队友收到 roomClosed(hostLeft)
  host.send({ type: 'leave' });
  const closed = await guest2.waitFor('roomClosed');
  assert.equal(closed.reason, 'hostLeft');
  await sleep(200);
  const health = await waitForHealth();
  assert.equal(health.rooms, 0);
});

test('开始前校验：没有队友时房主不能开始；重开/下一关仅房主可用', async () => {
  const host = await newClient('host3');
  host.send({ type: 'create', levelIndex: 1 });
  await host.waitFor('room');
  host.send({ type: 'start' });
  const e1 = await host.waitFor('error');
  assert.equal(e1.code, 'NO_PEER');
  host.send({ type: 'next' });
  const e2 = await host.waitFor('error');
  assert.equal(e2.code, 'NOT_STARTED');
  host.send({ type: 'leave' });
  await host.waitFor('left');
});

test('/health 语义：players 为房内真人数，connections 为 WS 连接数', async () => {
  const before = await waitForHealth();
  const host = await newClient('health-host');
  host.send({ type: 'create', levelIndex: 0 });
  const room = await host.waitFor('room');
  const mid = await waitForHealth();
  assert.equal(mid.rooms, 1);
  assert.equal(mid.players, 1, '房间里只有房主 1 人');
  assert.ok(mid.connections >= mid.players, 'connections 覆盖所有 WS 连接');
  const guest = await newClient('health-guest');
  guest.send({ type: 'join', roomId: room.roomId });
  await guest.waitFor('room');
  const full = await waitForHealth();
  assert.equal(full.players, 2, '两人在房内');
  // 未入房的空闲连接只增加 connections，不增加 players
  const idle = await newClient('health-idle');
  const withIdle = await waitForHealth();
  assert.equal(withIdle.players, 2, '空闲连接不计入房内玩家');
  assert.equal(withIdle.connections, full.connections + 1, 'connections 计空闲连接');
  idle.close();
  host.send({ type: 'leave' });
  await host.waitFor('left');
  await guest.waitFor('roomClosed');
  await sleep(250);
  const after = await waitForHealth();
  assert.equal(after.rooms, 0);
  assert.equal(after.players, 0, '离开房间后房内玩家归 0（连接可能仍短暂存在）');
  assert.ok(after.connections >= after.players, 'connections 始终不小于房内玩家数');
  void before;
});

// ---------------------------------------------------------------------------
// 第一人称路线 A（ax/az 协议）：白名单 / 容错 / 旧客户端兼容 / started caps
// ---------------------------------------------------------------------------
test('FP-43 ①：旧格式 5 布尔消息经 sanitizeInput 输出无 ax/az，逐位与升级前一致', async () => {
  const { sanitizeInput, blankInput } = await import('../src/game/sim/constants.js');
  const legacy = sanitizeInput({ left: true, right: false, up: 1, down: 0, jump: 'yes' });
  assert.deepEqual(legacy, { left: true, right: false, up: true, down: false, jump: true });
  assert.deepEqual(Object.keys(legacy).sort(), ['down', 'jump', 'left', 'right', 'up']);
  // 旧消息驱动的 ws 输入仍按世界轴移动
  const host = await newClient('vec-host');
  host.send({ type: 'create', levelIndex: 0 });
  const room = await host.waitFor('room');
  const guest = await newClient('vec-guest');
  guest.send({ type: 'join', roomId: room.roomId });
  await guest.waitFor('room');
  await host.waitFor('peerJoined');
  host.send({ type: 'start', levelIndex: 0 });
  const started = await host.waitFor('started');
  const gStart = await guest.waitFor('started');
  assert.equal(started.caps.vec, 1, 'started 携带 caps:{vec:1}');
  assert.equal(gStart.caps.vec, 1, '两端 started 均带 caps.vec');
  host.send({ type: 'input', input: { ...blankInput(), right: true } });
  host.clearBacklog();
  const snap = await host.waitFor('snapshot', (m) => m.state.tick >= 20, 4000);
  assert.ok(snap.state.players[0].x > -3.7, '旧布尔 right 仍驱动 +x 移动');
  host.send({ type: 'leave' });
  await host.waitFor('left');
  await guest.waitFor('roomClosed');
  await sleep(150);
});

test('FP-43 ②：ax/az 向量输入被服务器接受并驱动移动；多余字段/非法字段被白名单剔除', async () => {
  const { sanitizeInput } = await import('../src/game/sim/constants.js');
  const clean = sanitizeInput({ left: false, right: false, up: false, down: false, jump: false, ax: 0.5, az: -0.5, yaw: 1.2, __proto__: { hacked: 1 }, constructor: 'x' });
  assert.deepEqual(Object.keys(clean).sort(), ['ax', 'az', 'down', 'jump', 'left', 'right', 'up']);
  assert.equal(clean.ax, 0.5);
  assert.equal(clean.az, -0.5);
  assert.equal(clean.yaw, undefined);
  // 非有限/超界
  const c2 = sanitizeInput({ ax: 5, az: -5 });
  assert.equal(c2.ax, 1);
  assert.equal(c2.az, -1);
  const c3 = sanitizeInput({ ax: NaN, az: Infinity });
  assert.equal('ax' in c3, false);
  const c4 = sanitizeInput(null);
  assert.deepEqual(c4, { left: false, right: false, up: false, down: false, jump: false });

  const host = await newClient('vec2-host');
  host.send({ type: 'create', levelIndex: 0 });
  const room = await host.waitFor('room');
  const guest = await newClient('vec2-guest');
  guest.send({ type: 'join', roomId: room.roomId });
  await guest.waitFor('room');
  await host.waitFor('peerJoined');
  host.send({ type: 'start', levelIndex: 0 });
  await host.waitFor('started');
  await guest.waitFor('started');
  // 火男孩持续向右上（世界 +x / -z）对角向量，多余字段一并发送
  for (let i = 0; i < 12; i++) {
    host.send({ type: 'input', input: { left: false, right: false, up: false, down: false, jump: false, ax: 0.707, az: -0.707, yaw: 9, extra: { a: 1 } } });
    await sleep(20);
  }
  await sleep(300);
  host.send({ type: 'input', input: { left: false, right: false, up: false, down: false, jump: false, ax: 0, az: 0 } });
  host.clearBacklog();
  const snap = await host.waitFor('snapshot', (m) => m.state.tick >= 30, 4000);
  const p = snap.state.players[0];
  assert.ok(p.x > -3.7 && p.z < 3.9, `向量输入驱动 +x/-z（x=${p.x.toFixed(2)}, z=${p.z.toFixed(2)}）`);
  host.send({ type: 'leave' });
  await host.waitFor('left');
  await guest.waitFor('roomClosed');
  await sleep(150);
});

test('FP-49：畸形消息不崩服务器，之后同一进程仍能完成开局', async () => {
  const host = await newClient('robust-host');
  host.send({ type: 'create', levelIndex: 0 });
  const room = await host.waitFor('room');
  // 未知类型 / 非对象 input / 巨大嵌套
  host.send({ type: 'input', input: null });
  host.send({ type: 'input', input: 'str' });
  host.send({ type: 'input', input: { ax: 'nan', az: {}, jump: [], nested: { a: { b: { c: 1 } } } } });
  host.send({ type: 'unknown-type' });
  // 非 JSON 文本直接走 ws 原始发送
  host.ws.send('not-json{{{');
  await sleep(150);
  const err = await host.waitFor('error');
  assert.equal(err.code, 'BAD_MESSAGE');
  const guest = await newClient('robust-guest');
  guest.send({ type: 'join', roomId: room.roomId });
  await guest.waitFor('room');
  await host.waitFor('peerJoined');
  host.send({ type: 'start', levelIndex: 0 });
  const st = await host.waitFor('started');
  assert.equal(st.levelIndex, 0);
  assert.equal(host.closed, false, '同一连接仍存活');
  host.send({ type: 'leave' });
  await host.waitFor('left');
  await guest.waitFor('roomClosed');
  await sleep(150);
});
