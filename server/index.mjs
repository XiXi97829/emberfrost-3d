// 冰火人：熔光神庙 3D —— 权威联机服务器（HTTP 静态站点 + WebSocket 房间）
// 用法：npm run build && npm start   → http://localhost:8787
// 开发：npm run dev:online           → 前端 5173，本服务 8787（Vite 代理 /ws）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Simulation } from '../src/game/sim/Simulation.js';
import { LEVELS, wrapLevelIndex } from '../src/game/sim/levels.js';
import { DT, blankInput, sanitizeInput } from '../src/game/sim/constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 8787);
const SNAPSHOT_HZ = 30;
const SNAPSHOT_INTERVAL = 1 / SNAPSHOT_HZ;
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

// ---------------------------------------------------------------------------
// HTTP：优先托管构建产物 dist/，并提供 /health 供部署探活
// ---------------------------------------------------------------------------
const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    // players = 房间内真人玩家数（按座位计）；connections = WebSocket 连接数（含未入房的空闲连接）
    let seated = 0;
    for (const room of rooms.values()) {
      if (room.host) seated += 1;
      if (room.guest) seated += 1;
    }
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        players: seated,
        connections: wss.clients.size,
        uptime: Math.round(process.uptime()),
      })
    );
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }
  serveStatic(url.pathname, req, res);
});

function serveStatic(pathname, req, res) {
  if (!fs.existsSync(DIST)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(
      '<!doctype html><meta charset="utf-8"><title>冰火人：熔光神庙 3D</title>' +
        '<body style="background:#080614;color:#f4e8d8;font-family:system-ui;padding:40px;line-height:1.8">' +
        '<h2>联机服务已启动，但还没有构建前端</h2>' +
        '<p>请运行 <code>npm run build</code> 后刷新本页；开发时请使用 <code>npm run dev:online</code> 并访问 <code>http://localhost:5173</code>。</p></body>'
    );
    return;
  }
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }
  let rel = decoded === '/' ? '/index.html' : decoded;
  let filePath = path.normalize(path.join(DIST, rel));
  if (!filePath.startsWith(DIST + path.sep) && filePath !== DIST) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  let stat = null;
  try {
    stat = fs.statSync(filePath);
  } catch {
    stat = null;
  }
  if (!stat || stat.isDirectory()) {
    // SPA 回退：无扩展名的路径回退到 index.html
    if (!path.extname(filePath)) {
      filePath = path.join(DIST, 'index.html');
      try {
        stat = fs.statSync(filePath);
      } catch {
        stat = null;
      }
    }
  }
  if (!stat) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const isAsset = filePath.includes(`${path.sep}assets${path.sep}`);
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

// ---------------------------------------------------------------------------
// 房间与权威模拟
// ---------------------------------------------------------------------------
/** @type {Map<string, Room>} */
const rooms = new Map();

/**
 * @typedef {Object} Room
 * @property {string} id
 * @property {import('ws').WebSocket} host
 * @property {import('ws').WebSocket|null} guest
 * @property {boolean} started
 * @property {boolean} open
 * @property {boolean} finished
 * @property {Simulation|null} sim
 * @property {any[]} inputs
 * @property {any[]} pendingEvents
 * @property {number} levelIndex
 * @property {number} snapAcc
 * @property {number} acc
 * @property {bigint} lastTime
 * @property {NodeJS.Timeout|null} timer
 * @property {number} lastActivity
 */

function genRoomId() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error('Unable to allocate room code');
}

function send(ws, msg) {
  if (!ws || ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    /* ignore */
  }
}

function metaOf(ws) {
  return ws.__emberfrost || null;
}

function setMeta(ws, meta) {
  ws.__emberfrost = meta;
}

function touch(room) {
  room.lastActivity = Date.now();
}

function broadcast(room, msg, except = null) {
  if (room.host && room.host !== except) send(room.host, msg);
  if (room.guest && room.guest !== except) send(room.guest, msg);
}

function sendError(ws, code, message) {
  send(ws, { type: 'error', code, message });
}

function createRoom(ws) {
  const id = genRoomId();
  /** @type {Room} */
  const room = {
    id,
    host: ws,
    guest: null,
    started: false,
    open: true,
    finished: false,
    sim: null,
    inputs: [blankInput(), blankInput()],
    pendingEvents: [],
    levelIndex: 0,
    snapAcc: 0,
    acc: 0,
    lastTime: process.hrtime.bigint(),
    timer: null,
    lastActivity: Date.now(),
  };
  rooms.set(id, room);
  setMeta(ws, { roomId: id, slot: 0 });
  room.timer = setInterval(() => tickRoom(room), 16);
  return room;
}

function resetSimulation(room, levelIndex) {
  room.levelIndex = wrapLevelIndex(levelIndex);
  room.sim = new Simulation(room.levelIndex);
  room.inputs = [blankInput(), blankInput()];
  room.pendingEvents = [];
  room.started = true;
  room.open = false;
  room.finished = false;
  room.acc = 0;
  room.snapAcc = 0;
  room.lastTime = process.hrtime.bigint();
  touch(room);
  broadcast(room, {
    type: 'started',
    levelIndex: room.levelIndex,
    levelId: LEVELS[room.levelIndex].id,
    state: room.sim.state,
    caps: { vec: 1 }, // 协议能力：接受 input.ax / input.az（旧客户端忽略未知字段）
    serverTime: Date.now(),
  });
}

function startLevel(room, levelIndex) {
  resetSimulation(room, levelIndex);
}

function tickRoom(room) {
  if (!rooms.has(room.id) || !room.started || !room.sim) return;
  const now = process.hrtime.bigint();
  let elapsed = Number(now - room.lastTime) / 1e9;
  room.lastTime = now;
  if (room.finished) {
    room.acc = 0;
    return;
  }
  // 防止进程卡顿后一次补太多帧
  if (elapsed > 0.2) elapsed = 0.2;
  room.acc += elapsed;
  let steps = 0;
  let justWon = false;
  while (room.acc >= DT && steps < 8) {
    room.sim.step(room.inputs);
    room.acc -= DT;
    steps += 1;
    if (room.sim.events.length) {
      for (const ev of room.sim.events) room.pendingEvents.push(ev);
    }
    if (room.sim.state.status === 'won') {
      justWon = true;
      room.finished = true;
      room.acc = 0;
      break;
    }
  }
  if (steps === 0) return;
  room.snapAcc += steps * DT;
  if (justWon || room.snapAcc >= SNAPSHOT_INTERVAL) {
    room.snapAcc = 0;
    broadcast(room, {
      type: 'snapshot',
      tick: room.sim.state.tick,
      state: room.sim.state,
      events: room.pendingEvents,
      serverTime: Date.now(),
    });
    room.pendingEvents = [];
  }
}

function removeGuestFromRoom(room) {
  const guest = room.guest;
  if (guest) {
    setMeta(guest, null);
    room.guest = null;
  }
  return guest;
}

function closeRoom(room, reason, notifyGuest = true) {
  if (room.timer) clearInterval(room.timer);
  room.timer = null;
  room.started = false;
  rooms.delete(room.id);
  const host = room.host;
  const guest = room.guest;
  if (host) setMeta(host, null);
  if (guest) {
    setMeta(guest, null);
    if (notifyGuest && guest.readyState === 1) {
      send(guest, { type: 'roomClosed', reason });
    }
  }
  room.guest = null;
}

function leaveRoom(ws, explicit = false) {
  const meta = metaOf(ws);
  if (!meta) {
    if (explicit) send(ws, { type: 'left' });
    return;
  }
  const room = rooms.get(meta.roomId);
  if (!room) {
    setMeta(ws, null);
    if (explicit) send(ws, { type: 'left' });
    return;
  }
  touch(room);
  if (meta.slot === 0) {
    // 房主离开：房间解散，通知队友回到大厅
    const guest = room.guest;
    closeRoom(room, 'hostLeft', true);
    if (explicit) send(ws, { type: 'left' });
    if (guest) console.log(`[room ${room.id}] closed (host left)`);
    return;
  }
  // 队友离开
  setMeta(ws, null);
  if (room.guest === ws) room.guest = null;
  const inGame = room.started;
  if (inGame) {
    room.open = false; // 已开始的房间不再接受新队友
  }
  if (room.host && room.host.readyState === 1) {
    send(room.host, { type: 'peerLeft', inGame, roomId: room.id });
  }
  if (explicit) send(ws, { type: 'left' });
  console.log(`[room ${room.id}] guest left (${inGame ? 'in game' : 'in lobby'})`);
}

function handleMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(String(raw));
  } catch {
    sendError(ws, 'BAD_MESSAGE', '消息格式错误');
    return;
  }
  if (!msg || typeof msg.type !== 'string') {
    sendError(ws, 'BAD_MESSAGE', '消息格式错误');
    return;
  }
  switch (msg.type) {
    case 'ping':
      send(ws, { type: 'pong', t: msg.t });
      break;

    case 'create': {
      if (metaOf(ws)) {
        sendError(ws, 'ALREADY_IN_ROOM', '你已经在房间里了');
        return;
      }
      const levelIndex = wrapLevelIndex(Number(msg.levelIndex) || 0);
      const room = createRoom(ws);
      room.levelIndex = levelIndex;
      send(ws, { type: 'room', roomId: room.id, playerId: 0, slot: 'fire', host: true, levelIndex });
      console.log(`[room ${room.id}] created`);
      break;
    }

    case 'join': {
      if (metaOf(ws)) {
        sendError(ws, 'ALREADY_IN_ROOM', '你已经在房间里了');
        return;
      }
      const code = String(msg.roomId || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
      const room = rooms.get(code);
      if (!room) {
        sendError(ws, 'ROOM_NOT_FOUND', '房间不存在，请检查 4 位房间码');
        return;
      }
      if (!room.host || room.host.readyState !== 1) {
        sendError(ws, 'ROOM_NOT_FOUND', '房主已离开，房间已关闭');
        return;
      }
      if (!room.open) {
        sendError(ws, 'ROOM_CLOSED', '该房间已开始或已关闭，请让房主重新创建');
        return;
      }
      if (room.guest) {
        sendError(ws, 'ROOM_FULL', '房间已满（最多 2 人）');
        return;
      }
      room.guest = ws;
      setMeta(ws, { roomId: room.id, slot: 1 });
      touch(room);
      send(ws, { type: 'room', roomId: room.id, playerId: 1, slot: 'water', host: false, levelIndex: room.levelIndex });
      send(room.host, { type: 'peerJoined', roomId: room.id, slot: 'water' });
      console.log(`[room ${room.id}] guest joined`);
      break;
    }

    case 'start': {
      const meta = metaOf(ws);
      const room = meta ? rooms.get(meta.roomId) : null;
      if (!room || meta.slot !== 0) {
        sendError(ws, 'NOT_HOST', '只有房主可以开始游戏');
        return;
      }
      if (!room.guest || room.guest.readyState !== 1) {
        sendError(ws, 'NO_PEER', '队友还没有加入房间');
        return;
      }
      if (room.started) {
        sendError(ws, 'ALREADY_STARTED', '游戏已经开始了');
        return;
      }
      const idx = wrapLevelIndex(Number.isFinite(Number(msg.levelIndex)) ? Number(msg.levelIndex) : room.levelIndex);
      startLevel(room, idx);
      console.log(`[room ${room.id}] started at level ${idx}`);
      break;
    }

    case 'input': {
      const meta = metaOf(ws);
      const room = meta ? rooms.get(meta.roomId) : null;
      if (!room || !room.sim) return;
      if (meta.slot === 0 || meta.slot === 1) {
        room.inputs[meta.slot] = sanitizeInput(msg.input);
        touch(room);
      }
      break;
    }

    case 'restart': {
      const meta = metaOf(ws);
      const room = meta ? rooms.get(meta.roomId) : null;
      if (!room || meta.slot !== 0) {
        sendError(ws, 'NOT_HOST', '只有房主可以重新开始');
        return;
      }
      if (!room.started) {
        sendError(ws, 'NOT_STARTED', '游戏尚未开始');
        return;
      }
      const idx = wrapLevelIndex(Number.isFinite(Number(msg.levelIndex)) ? Number(msg.levelIndex) : room.levelIndex);
      startLevel(room, idx);
      console.log(`[room ${room.id}] restarted at level ${idx}`);
      break;
    }

    case 'next': {
      const meta = metaOf(ws);
      const room = meta ? rooms.get(meta.roomId) : null;
      if (!room || meta.slot !== 0) {
        sendError(ws, 'NOT_HOST', '只有房主可以选择下一关');
        return;
      }
      if (!room.started || !room.sim) {
        sendError(ws, 'NOT_STARTED', '游戏尚未开始');
        return;
      }
      if (room.sim.state.status !== 'won' && !msg.force) {
        sendError(ws, 'NOT_FINISHED', '当前关卡尚未完成');
        return;
      }
      const idx = wrapLevelIndex(room.levelIndex + 1);
      startLevel(room, idx);
      console.log(`[room ${room.id}] next level ${idx}`);
      break;
    }

    case 'leave': {
      leaveRoom(ws, true);
      break;
    }

    case 'pong':
      break;

    default:
      sendError(ws, 'BAD_MESSAGE', '未知的消息类型');
  }
}

// ---------------------------------------------------------------------------
// WebSocket 接入
// ---------------------------------------------------------------------------
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  ws.on('message', (raw) => {
    try {
      handleMessage(ws, raw);
    } catch (err) {
      console.error('[ws] handler error:', err);
      sendError(ws, 'SERVER_ERROR', '服务器内部错误，请重试');
    }
  });
  ws.on('close', () => {
    leaveRoom(ws, false);
  });
  ws.on('error', () => {
    // close 事件会负责清理
  });
});

// 心跳：清理半开连接
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    try {
      ws.ping();
    } catch {
      /* ignore */
    }
  }
}, 30000);

// 清理长时间无活动的空房间
const cleaner = setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    const empty = !room.guest && !room.started;
    if (empty && now - room.lastActivity > 15 * 60 * 1000) {
      closeRoom(room, 'expired', false);
    }
  }
}, 60000);

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(cleaner);
  for (const room of rooms.values()) {
    if (room.timer) clearInterval(room.timer);
    broadcast(room, { type: 'roomClosed', reason: 'serverShutdown' });
  }
  rooms.clear();
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other process or set PORT=xxxx.`);
  } else {
    console.error('[server] error:', err);
  }
  process.exit(1);
});

server.listen(PORT, () => {
  const hasDist = fs.existsSync(path.join(DIST, 'index.html'));
  console.log('');
  console.log('  ❖ 冰火人：熔光神庙 3D —— 联机服务已启动');
  console.log(`  ▸ 本地地址: http://localhost:${PORT}`);
  console.log(`  ▸ WebSocket: ws://localhost:${PORT}/ws`);
  console.log(`  ▸ 前端托管: ${hasDist ? 'dist/（已构建）' : '未找到 dist/，请先 npm run build；开发请用 npm run dev:online'}`);
  console.log('');
});

export { server, wss, rooms };
