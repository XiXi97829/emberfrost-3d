// 浏览器 WebSocket 客户端：负责连接、重连前的状态、消息分发与离线队列。
export function defaultWsUrl() {
  try {
    const q = new URLSearchParams(window.location.search).get('server');
    if (q) return q;
  } catch {
    /* ignore */
  }
  const env = import.meta.env && import.meta.env.VITE_WS_URL;
  if (env) return env;
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class NetClient {
  constructor(url = defaultWsUrl()) {
    this.url = url;
    this.ws = null;
    this.state = 'disconnected'; // disconnected | connecting | open | closed | error
    this.listeners = new Map();
    this.queue = [];
    this.connectPromise = null;
    this._closing = false;
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => {
      const set = this.listeners.get(type);
      if (set) set.delete(fn);
    };
  }

  _emit(type, payload) {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of Array.from(set)) {
      try {
        fn(payload);
      } catch (err) {
        console.error('[net] listener error', err);
      }
    }
  }

  connect() {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.connectPromise) return this.connectPromise;

    this._closing = false;
    this.state = 'connecting';
    this._emit('status', { state: 'connecting' });

    this.connectPromise = new Promise((resolve, reject) => {
      let settled = false;
      let ws;
      try {
        ws = new WebSocket(this.url);
      } catch (err) {
        this.state = 'error';
        this.connectPromise = null;
        this._emit('status', { state: 'error' });
        reject(err);
        return;
      }
      this.ws = ws;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.connectPromise = null;
        this.state = 'error';
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        this._emit('status', { state: 'error' });
        reject(new Error('connect timeout'));
      }, 6000);

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.state = 'open';
        this.connectPromise = null;
        const pending = this.queue;
        this.queue = [];
        for (const msg of pending) this._rawSend(msg);
        resolve();
        this._emit('status', { state: 'open' });
      };

      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg && typeof msg.type === 'string') this._emit(msg.type, msg);
      };

      ws.onerror = () => {
        // 浏览器随后会触发 onclose，由 onclose 统一收尾
      };

      ws.onclose = (ev) => {
        clearTimeout(timer);
        if (this.ws === ws) this.ws = null;
        const intentional = this._closing;
        this._closing = false;
        this.state = 'closed';
        this.connectPromise = null;
        if (!settled) {
          settled = true;
          this._emit('status', { state: 'error' });
          reject(new Error('connect failed'));
        } else {
          this._emit('status', { state: 'closed', code: ev.code });
        }
        this._emit('close', { code: ev.code, intentional });
      };
    });

    return this.connectPromise;
  }

  _rawSend(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
      } catch (err) {
        console.warn('[net] send failed', err);
      }
    }
  }

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._rawSend(msg);
    } else if (this.state === 'connecting') {
      this.queue.push(msg);
    }
  }

  disconnect() {
    this.queue = [];
    if (!this.ws) {
      this.state = 'disconnected';
      return;
    }
    this._closing = true;
    try {
      this.ws.close(1000, 'bye');
    } catch {
      /* ignore */
    }
  }
}
