// 纯 WebAudio 合成音效与氛围音乐：没有任何音频素材文件、没有任何新依赖。
// 浏览器要求首次用户手势后才能出声，所以 AudioEngine.unlock() 由第一次点击/按键触发。
// 本文件对应 docs/音频打磨规格-v1.md 的 A-01…A-10；只做音频，不改玩法判定。

const STORAGE_KEY = 'emberfrost3d.muted';

// ---- A-01 总线 ----
const MASTER_GAIN = 1.0;
const SFX_BUS_GAIN = 3.0;
const MUSIC_BUS_GAIN = 0.62;
const LIMITER = { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.15 };

// ---- A-02 声像 ----
const FIRE_PAN = -0.15;
const ICE_PAN = 0.15;

// ---- A-05 并发治理 ----
const VOICES = {
  jump: 2, land: 2, step: 2, gem: 2, death: 2, respawn: 1,
  padOn: 2, padOff: 2, platformStop: 1, unlock: 2, win: 1,
  ui: 2, uiOpen: 1, uiDeny: 1, join: 1, leave: 1, peerGone: 1, levelStart: 1,
};
const MAX_VOICES = 24;
const SAME_FRAME = {
  step: 'skip', ui: 'skip', uiOpen: 'skip', uiDeny: 'skip', levelStart: 'skip', win: 'skip', platformStop: 'skip',
  jump: 'delay', land: 'delay', gem: 'delay', death: 'delay', padOn: 'delay', padOff: 'delay',
  unlock: 'serial', respawn: 'skip', join: 'skip', leave: 'skip', peerGone: 'skip',
};
// 每个音效的标称寿命（含 delay / 尾音），用于 _active 占用判定。
const NOMINAL = {
  ui: 0.10, uiOpen: 0.36, uiDeny: 0.20, jump: 0.34, land: 0.26, step: 0.08, gem: 0.52, death: 0.92,
  respawn: 0.52, padOn: 1.0, padOff: 0.18, platformStop: 0.36, unlock: 0.95, win: 2.0,
  join: 0.5, leave: 0.45, peerGone: 0.75, levelStart: 0.62,
};

// ---- A-07 音乐 ----
const PHRASE = 1.35;
const LOOKAHEAD = 0.6;
const SCALE = [293.66, 349.23, 392.0, 440.0, 523.25, 587.33, 698.46, 783.99];
const PATTERNS = [
  [0, 2], [1, 3], [2, 4], [3, 5], [4, 3], [5, 2], [0, 3, 4], [2, 1], [4, 6], [3, 2], [2, 4, 6], [5, 4],
];

const UI_VARIANTS = [[640, 760], [660, 720], [680, 740]];
const UI_OPEN_VARIANTS = [587.33, 659.25];
const UI_DENY_VARIANTS = [160, 150, 170];
const JUMP_SWEEP = [0.94, 1.0, 1.06];
const GEM_SPACING = [0.055, 0.060, 0.066];
const STEP_DIST = 1.35;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.limiter = null;
    this.analyser = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.musicTone = null;
    this.noiseBuffer = null;
    this.delaySend = null;
    this.musicStarted = false;
    this.musicTimer = null;
    this.musicStartedAt = 0;
    this.phraseIndex = 0;
    this.nextPhrase = 0;
    this._density = 1;
    this._musicNodes = [];
    this.muted = false;
    this.failed = false;
    this.focus = true;
    this.paused = false;
    this._gains = { scene: 1, duck: 1, focus: 1, paused: 1 };
    this._duck = null;
    this._duckTimer = 0;
    this._v = null;
    this._burst = {};
    this._active = {};
    this._variantCursor = {};
    this._stat = { created: 0, released: 0, dropped: 0, stepCount: 0, posted: {} };
    this.hums = { fire: null, water: null };
    this._rumble = null;
    this._air = null;
    this._stepAcc = [0, 0];
    this._meterBuf = null;
    try {
      this.muted = localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  get supported() {
    return typeof window !== 'undefined' && !!(window.AudioContext || window.webkitAudioContext);
  }

  get available() {
    return this.supported && !this.failed;
  }

  ensure() {
    if (!this.supported) return null;
    if (this.failed) return null;
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        const ctx = new AC();
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = this.muted ? 0 : MASTER_GAIN;

        this.limiter = ctx.createDynamicsCompressor();
        this.limiter.threshold.value = LIMITER.threshold;
        this.limiter.knee.value = LIMITER.knee;
        this.limiter.ratio.value = LIMITER.ratio;
        this.limiter.attack.value = LIMITER.attack;
        this.limiter.release.value = LIMITER.release;

        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 2048;

        this.master.connect(this.limiter);
        this.limiter.connect(this.analyser);
        this.analyser.connect(ctx.destination);

        this.sfxBus = ctx.createGain();
        this.sfxBus.gain.value = SFX_BUS_GAIN;
        this.sfxBus.connect(this.master);

        // 音乐总线：musicBus → musicTone(lowpass，暂停时闷化) → master
        this.musicBus = ctx.createGain();
        this.musicBus.gain.value = 0;
        this.musicTone = ctx.createBiquadFilter();
        this.musicTone.type = 'lowpass';
        this.musicTone.frequency.value = 20000;
        this.musicTone.Q.value = 0.5;
        this.musicBus.connect(this.musicTone);
        this.musicTone.connect(this.master);

        // 延迟回声：delay 0.42 / 反馈经 lowpass 1400 / wet 0.22
        const delay = ctx.createDelay(0.9);
        delay.delayTime.value = 0.42;
        const fbLp = ctx.createBiquadFilter();
        fbLp.type = 'lowpass';
        fbLp.frequency.value = 1400;
        fbLp.Q.value = 0.5;
        const fb = ctx.createGain();
        fb.gain.value = 0.24;
        const wet = ctx.createGain();
        wet.gain.value = 0.22;
        this.delaySend = ctx.createGain();
        this.delaySend.gain.value = 1;
        this.delaySend.connect(delay);
        delay.connect(fbLp);
        fbLp.connect(fb);
        fb.connect(delay);
        delay.connect(wet);
        wet.connect(this.musicBus);

        const len = Math.floor(ctx.sampleRate * 4);
        this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = this.noiseBuffer.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      } catch (err) {
        console.warn('[audio] WebAudio init failed', err);
        this.failed = true;
        this.ctx = null;
        return null;
      }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = !!muted;
    try {
      localStorage.setItem(STORAGE_KEY, this.muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(this.muted ? 0 : MASTER_GAIN, now, 0.04);
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** 第一次用户手势时调用：启动 AudioContext 与氛围音乐（静音时不建音乐节点）。 */
  unlock() {
    const ctx = this.ensure();
    if (!ctx) {
      this.failed = true;
      return;
    }
    if (!this.muted) this._startMusic();
  }

  // ---------------------------------------------------------------------------
  // 基础发声单元（A-05：rate/trim/pan 微扰、随机读偏移、onended 回收）
  // ---------------------------------------------------------------------------
  _tone(opts) {
    const ctx = this.ctx;
    if (!ctx) return;
    const v = this._v;
    const {
      freq,
      endFreq = null,
      dur = 0.2,
      type = 'sine',
      gain = 0.06,
      delay = 0,
      attack = 0.006,
      filter = null,
      pan = 0,
      bus = this.sfxBus,
      send = false,
      decay = 0,
      detune = 0,
    } = opts;
    const rate = (opts.rate ?? 1) * (v ? v.rate : 1);
    const trim = (opts.trim ?? 1) * (v ? v.trim : 1);
    const panTotal = pan + (v ? v.panJ : 0);
    const d0 = v ? v.delay : 0;
    const t0 = ctx.currentTime + Math.max(0, delay + d0);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(1, freq * rate), t0);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq * rate), t0 + dur);
    if (detune) osc.detune.value = detune;

    const g = ctx.createGain();
    const peak = Math.max(0.0002, gain * trim);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(attack, dur * 0.4));
    if (decay > 0) {
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * decay), t0 + Math.min(dur * 0.35, 0.35));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    } else {
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    }

    let node = osc;
    let f = null;
    if (filter) {
      f = ctx.createBiquadFilter();
      f.type = filter.type || 'lowpass';
      f.frequency.setValueAtTime(Math.max(20, (filter.freq || 1000) * rate), t0);
      if (filter.endFreq) f.frequency.exponentialRampToValueAtTime(Math.max(20, filter.endFreq * rate), t0 + dur);
      f.Q.value = filter.q || 0.8;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    let panner = null;
    if (panTotal && ctx.createStereoPanner) {
      panner = ctx.createStereoPanner();
      panner.pan.value = clamp(panTotal, -1, 1);
      g.connect(panner);
      panner.connect(bus);
      if (send) panner.connect(this.delaySend);
    } else {
      g.connect(bus);
      if (send) g.connect(this.delaySend);
    }
    osc.onended = () => {
      try {
        osc.disconnect();
        if (f) f.disconnect();
        g.disconnect();
        if (panner) panner.disconnect();
      } catch {
        /* ignore */
      }
      this._stat.released++;
    };
    this._stat.created++;
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  _noise(opts) {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    const v = this._v;
    const {
      dur = 0.3,
      gain = 0.05,
      delay = 0,
      type = 'lowpass',
      freq = 800,
      endFreq = null,
      q = 0.7,
      attack = 0.005,
      bus = this.sfxBus,
      pan = 0,
    } = opts;
    const rate = (opts.rate ?? 1) * (v ? v.rate : 1);
    const trim = (opts.trim ?? 1) * (v ? v.trim : 1);
    const panTotal = pan + (v ? v.panJ : 0);
    const d0 = v ? v.delay : 0;
    const t0 = ctx.currentTime + Math.max(0, delay + d0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(Math.max(20, freq * rate), t0);
    if (endFreq) f.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq * rate), t0 + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    const peak = Math.max(0.0002, gain * trim);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + Math.min(attack, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    let panner = null;
    if (panTotal && ctx.createStereoPanner) {
      panner = ctx.createStereoPanner();
      panner.pan.value = clamp(panTotal, -1, 1);
      g.connect(panner);
      panner.connect(bus);
    } else {
      g.connect(bus);
    }
    src.onended = () => {
      try {
        src.disconnect();
        f.disconnect();
        g.disconnect();
        if (panner) panner.disconnect();
      } catch {
        /* ignore */
      }
      this._stat.released++;
    };
    this._stat.created++;
    src.start(t0, Math.random() * 1.6);
    src.stop(t0 + dur + 0.05);
  }

  _nextVar(key, n) {
    const c = this._variantCursor[key] || 0;
    this._variantCursor[key] = (c + 1) % n;
    return c;
  }

  // ---------------------------------------------------------------------------
  // 音效总入口（A-05 并发治理 + A-10 首击不丢音）
  // ---------------------------------------------------------------------------
  play(name, data = {}) {
    if (!this.ctx || this.muted || this.failed) return;
    const ctx = this.ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    if (!this.noiseBuffer) return;

    // 1) 同帧同名策略
    const frame = Math.floor(ctx.currentTime * 60);
    const b = this._burst[name] || (this._burst[name] = { frame: -1, n: 0 });
    if (b.frame !== frame) {
      b.frame = frame;
      b.n = 0;
    } else {
      b.n += 1;
    }
    let delay = 0;
    let trim = 1;
    const policy = SAME_FRAME[name] || 'delay';
    if (b.n > 0) {
      if (policy === 'skip') {
        this._stat.dropped++;
        return;
      }
      if (policy === 'delay') {
        if (b.n > 1) {
          this._stat.dropped++;
          return;
        }
        delay = 0.03 + 0.008 * b.n;
        trim = 0.6;
      } else if (policy === 'serial') {
        delay = 0.3 * b.n;
      }
    }

    // 2) 分类上限 + 全局上限
    const now = ctx.currentTime;
    const list = this._active[name] || (this._active[name] = []);
    for (let i = list.length - 1; i >= 0; i--) if (list[i] <= now) list.splice(i, 1);
    if (list.length >= (VOICES[name] ?? 2)) {
      this._stat.dropped++;
      return;
    }
    let total = 0;
    for (const k in this._active) total += this._active[k].length;
    if (total >= MAX_VOICES) {
      this._stat.dropped++;
      return;
    }
    list.push(now + (NOMINAL[name] || 0.3) + delay);
    this._stat.posted[name] = (this._stat.posted[name] || 0) + 1;

    // 3) 变体微扰
    this._v = {
      rate: 1 + (Math.random() - 0.5) * 0.10,
      trim: trim * Math.pow(10, (-1.5 + Math.random() * 3) / 20),
      panJ: (Math.random() - 0.5) * 0.10,
      delay,
    };
    try {
      this._dispatch(name, data);
    } finally {
      this._v = null;
    }
  }

  _dispatch(name, data) {
    const fire = data.slot === 'fire' || data.player === 0;
    const pan = fire ? FIRE_PAN : ICE_PAN;
    switch (name) {
      // ---------------- A-09 UI / 大厅 ----------------
      case 'ui': {
        const g = UI_VARIANTS[this._nextVar('ui', UI_VARIANTS.length)];
        this._tone({ freq: g[0], endFreq: g[1], dur: 0.055, type: 'triangle', gain: 0.045, attack: 0.004 });
        break;
      }
      case 'uiOpen': {
        const second = UI_OPEN_VARIANTS[this._nextVar('uiOpen', UI_OPEN_VARIANTS.length)];
        this._tone({ freq: 392, dur: 0.2, type: 'triangle', gain: 0.045, decay: 0.3 });
        this._tone({ freq: second, dur: 0.26, type: 'sine', gain: 0.040, delay: 0.07, decay: 0.3 });
        break;
      }
      case 'uiDeny': {
        const f = UI_DENY_VARIANTS[this._nextVar('uiDeny', UI_DENY_VARIANTS.length)];
        this._tone({ freq: f, dur: 0.1, type: 'square', gain: 0.040, filter: { type: 'lowpass', freq: 480, q: 0.7 } });
        this._tone({ freq: f * 0.94, dur: 0.1, type: 'square', gain: 0.040, delay: 0.075, filter: { type: 'lowpass', freq: 480, q: 0.7 } });
        this._noise({ dur: 0.05, gain: 0.030, type: 'bandpass', freq: 240, q: 0.9 });
        break;
      }
      case 'join': {
        const second = this._nextVar('join', 2) === 0 ? 880 : 987.77;
        this._tone({ freq: 587.33, dur: 0.22, type: 'sine', gain: 0.050, decay: 0.3 });
        this._tone({ freq: second, dur: 0.32, type: 'sine', gain: 0.048, delay: 0.1, decay: 0.3 });
        this._noise({ dur: 0.25, gain: 0.012, type: 'bandpass', freq: 1200, q: 0.8 });
        break;
      }
      case 'leave': {
        this._tone({ freq: 440, endFreq: 329.63, dur: 0.28, type: 'sine', gain: 0.050 });
        this._tone({ freq: 196, endFreq: 146.83, dur: 0.36, type: 'sine', gain: 0.050, delay: 0.02 });
        break;
      }
      case 'peerGone': {
        const k = this._nextVar('peerGone', 2) === 0 ? 1 : 1.06;
        this._tone({ freq: 392 * k, endFreq: 293.66 * k, dur: 0.32, type: 'sine', gain: 0.050 });
        this._tone({ freq: 196 * k, endFreq: 130.81 * k, dur: 0.55, type: 'triangle', gain: 0.060, delay: 0.06 });
        this._noise({ dur: 0.6, gain: 0.030, type: 'bandpass', freq: 520, endFreq: 180, q: 0.8 });
        break;
      }
      case 'levelStart': {
        const vi = this._nextVar('levelStart', 2);
        [392, 587.33, 783.99].forEach((f, i) => {
          this._tone({ freq: f, dur: 0.4, type: 'triangle', gain: 0.055 - i * 0.0065, delay: i * 0.07, decay: 0.3 });
        });
        if (vi === 1) this._tone({ freq: 1046.5, dur: 0.4, type: 'triangle', gain: 0.036, delay: 0.21, decay: 0.3 });
        this._tone({ freq: 98, dur: 0.3, type: 'sine', gain: 0.040 });
        this.duckMusic(0.75, 300, 600);
        break;
      }

      // ---------------- A-02 / A-06 火冰材质分化 ----------------
      case 'jump': {
        const vi = this._nextVar(`jump:${fire ? 'fire' : 'ice'}`, 3);
        const k = JUMP_SWEEP[vi];
        if (fire) {
          this._tone({ freq: 196, endFreq: 392 * k, dur: 0.16, type: 'triangle', gain: 0.060, pan });
          this._noise({ dur: 0.15, gain: 0.030, type: 'bandpass', freq: 450, endFreq: 1700, q: 1.1, attack: 0.02, pan });
        } else {
          this._tone({ freq: 587.33, endFreq: 880 * k, dur: 0.14, type: 'sine', gain: 0.048, pan });
          this._tone({ freq: 1621, endFreq: 2429 * k, dur: 0.10, type: 'sine', gain: 0.012, delay: 0.005, pan });
          this._noise({ dur: 0.055, gain: 0.020, type: 'highpass', freq: 5200, pan });
        }
        break;
      }
      case 'land': {
        const hard = !!data.hard;
        if (this._air) {
          const ai = fire ? 0 : 1;
          try {
            this._air[ai].g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
          } catch {
            /* ignore */
          }
        }
        if (fire) {
          this._tone({ freq: 130, endFreq: 68, dur: 0.11, type: 'triangle', gain: hard ? 0.090 : 0.050, pan });
          this._noise({ dur: 0.06, gain: hard ? 0.034 : 0.018, type: 'bandpass', freq: 520, q: 0.9, pan });
        } else {
          this._tone({ freq: 176, endFreq: 92, dur: 0.10, type: 'sine', gain: hard ? 0.085 : 0.048, pan });
          this._noise({ dur: 0.035, gain: hard ? 0.026 : 0.013, type: 'highpass', freq: 2600, pan });
          this._noise({ dur: 0.05, gain: hard ? 0.022 : 0.012, type: 'bandpass', freq: 780, q: 1.2, pan });
        }
        if (hard) {
          this._noise({ dur: 0.02, gain: 0.022, type: 'highpass', freq: 6000, pan });
          this._noise({ dur: 0.13, gain: 0.030, type: 'lowpass', freq: 380, delay: 0.01, pan });
        }
        break;
      }
      case 'step': {
        const k = Math.min(1, Math.max(0.5, (data.speed || 5.2) / 5.2));
        const c = 330 + (Math.random() - 0.5) * 160;
        this._noise({ dur: 0.045, gain: 0.022 * k, type: 'bandpass', freq: c, q: 1.5, pan });
        if (fire) this._tone({ freq: 150, endFreq: 110, dur: 0.03, type: 'triangle', gain: 0.010 * k, pan });
        else this._tone({ freq: 820, endFreq: 680, dur: 0.022, type: 'sine', gain: 0.008 * k, pan });
        this._stat.stepCount++;
        break;
      }
      case 'gem': {
        const vi = this._nextVar(`gem:${fire ? 'fire' : 'ice'}`, 3);
        const gap = GEM_SPACING[vi];
        if (fire) {
          [523.25, 783.99, 1046.5].forEach((f, i) => {
            this._tone({ freq: f, dur: 0.42, decay: 0.28, type: i === 0 ? 'triangle' : 'sine', gain: [0.068, 0.052, 0.038][i], delay: i * gap, pan });
          });
          this._tone({ freq: 261.63, dur: 0.2, type: 'sine', gain: 0.030, decay: 0.2, pan });
        } else {
          [1318.51, 1760, 2637.02].forEach((f, i) => {
            const g = [0.058, 0.048, 0.032][i];
            this._tone({ freq: f, dur: 0.34, decay: 0.18, type: 'sine', gain: g, delay: i * gap, pan });
            this._tone({ freq: f, dur: 0.34, decay: 0.18, type: 'sine', gain: g * 0.6, delay: i * gap, pan, detune: -7 });
          });
          this._noise({ dur: 0.14, gain: 0.018, type: 'highpass', freq: 6200, delay: 0.02, pan });
        }
        break;
      }
      case 'respawn': {
        this._nextVar(`respawn:${fire ? 'fire' : 'ice'}`, 2);
        if (fire) {
          this._tone({ freq: 392, dur: 0.18, type: 'triangle', gain: 0.045, pan });
          this._tone({ freq: 587.33, dur: 0.22, type: 'triangle', gain: 0.038, delay: 0.07, pan });
          this._noise({ dur: 0.3, gain: 0.018, type: 'bandpass', freq: 700, endFreq: 1800, pan });
        } else {
          this._tone({ freq: 523.25, dur: 0.18, type: 'sine', gain: 0.042, pan });
          this._tone({ freq: 783.99, dur: 0.24, type: 'sine', gain: 0.034, delay: 0.06, pan });
          this._tone({ freq: 1318.51, dur: 0.16, type: 'sine', gain: 0.020, delay: 0.12, pan });
          this._noise({ dur: 0.2, gain: 0.014, type: 'highpass', freq: 5000, pan });
        }
        break;
      }
      case 'unlock': {
        this._nextVar(`unlock:${fire ? 'fire' : 'ice'}`, 2);
        if (fire) {
          [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
            this._tone({ freq: f, dur: 0.5, decay: 0.3, type: 'triangle', gain: [0.058, 0.052, 0.046, 0.040][i], delay: i * 0.085, pan });
          });
          this._tone({ freq: 130.81, dur: 0.6, type: 'sine', gain: 0.035, attack: 0.08, pan });
          this._noise({ dur: 0.5, gain: 0.022, type: 'bandpass', freq: 600, endFreq: 1900, delay: 0.05, pan });
        } else {
          [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
            const g = [0.046, 0.041, 0.036, 0.031][i];
            this._tone({ freq: f, dur: 0.46, decay: 0.22, type: 'sine', gain: g / 2, delay: i * 0.07, pan, detune: 6 });
            this._tone({ freq: f, dur: 0.46, decay: 0.22, type: 'sine', gain: g / 2, delay: i * 0.07, pan, detune: -6 });
          });
          this._noise({ dur: 0.45, gain: 0.020, type: 'highpass', freq: 5600, delay: 0.06, pan });
          this._tone({ freq: 2349.3, dur: 0.3, type: 'sine', gain: 0.015, delay: 0.3, pan });
        }
        this._startPortalHum(data.slot);
        this.duckMusic(0.72, 400, 700);
        break;
      }

      // ---------------- A-03 失败层级 ----------------
      case 'death': {
        const cause = data.cause || 'acid';
        const dpan = data.slot === 'water' ? ICE_PAN : FIRE_PAN;
        // 冲击层（四因共通）
        this._tone({ freq: 150, endFreq: 58, dur: 0.24, type: 'sine', gain: 0.13, pan: dpan });
        this._noise({ dur: 0.1, gain: 0.05, type: 'lowpass', freq: 220, pan: dpan });
        if (cause === 'water') {
          this._noise({ dur: 0.5, gain: 0.110, type: 'highpass', freq: 2800, pan: dpan });
          this._noise({ dur: 0.45, gain: 0.060, type: 'bandpass', freq: 900, endFreq: 600, q: 0.9, delay: 0.02, pan: dpan });
          this._tone({ freq: 420, endFreq: 90, dur: 0.35, type: 'sine', gain: 0.05, pan: dpan });
        } else if (cause === 'lava') {
          this._noise({ dur: 0.5, gain: 0.100, type: 'bandpass', freq: 1400, q: 1.4, pan: dpan });
          this._tone({ freq: 300, endFreq: 70, dur: 0.45, type: 'sawtooth', gain: 0.04, pan: dpan, filter: { type: 'lowpass', freq: 700, q: 0.7 } });
          [0.06, 0.13, 0.21].forEach((d) => {
            this._noise({ dur: 0.02, gain: 0.030, type: 'bandpass', freq: 2400, q: 2, delay: d, pan: dpan });
          });
        } else if (cause === 'acid') {
          [0, 0.09, 0.18].forEach((d) => {
            this._noise({ dur: 0.08, gain: 0.095, type: 'bandpass', freq: 320, q: 3.0, delay: d, pan: dpan });
          });
          this._tone({ freq: 260, endFreq: 80, dur: 0.4, type: 'square', gain: 0.05, pan: dpan, filter: { type: 'lowpass', freq: 700, q: 0.7 } });
        } else {
          this._noise({ dur: 0.75, gain: 0.100, type: 'bandpass', freq: 900, endFreq: 180, q: 0.8, pan: dpan });
          this._tone({ freq: 520, endFreq: 70, dur: 0.55, type: 'sine', gain: 0.07, pan: dpan });
        }
        this.duckMusic(0.55, 350, 900);
        break;
      }

      // ---------------- A-04 机关三件套 ----------------
      case 'padOn': {
        if (data.latch) {
          [392, 493.88, 587.33].forEach((f, i) => {
            this._tone({ freq: f, dur: 0.3, type: 'triangle', gain: 0.048 - i * 0.005, delay: i * 0.045, decay: 0.3 });
          });
          this._tone({ freq: 110, endFreq: 70, dur: 0.12, type: 'sine', gain: 0.08 });
          this._startGateRumble(0.95);
        } else {
          [329.63, 440].forEach((f, i) => {
            this._tone({ freq: f, dur: 0.28, type: 'triangle', gain: 0.055 - i * 0.006, delay: i * 0.045, decay: 0.3 });
          });
          this._tone({ freq: 110, endFreq: 70, dur: 0.12, type: 'sine', gain: 0.08 });
        }
        break;
      }
      case 'padOff':
        this._tone({ freq: 220, endFreq: 160, dur: 0.12, type: 'sine', gain: 0.05 });
        this._noise({ dur: 0.05, gain: 0.02, type: 'bandpass', freq: 700, q: 1.4 });
        break;
      case 'platformStop': {
        const forward = data.t === 1;
        this._tone({ freq: forward ? 140 : 110, endFreq: forward ? 58 : 70, dur: forward ? 0.16 : 0.12, type: 'sine', gain: forward ? 0.10 : 0.07 });
        this._noise({ dur: 0.06, gain: forward ? 0.045 : 0.03, type: 'bandpass', freq: forward ? 900 : 620, q: forward ? 2.2 : 1.6 });
        if (forward) this._tone({ freq: 70, dur: 0.25, type: 'sine', gain: 0.05, decay: 0.25 });
        this._fadeGateRumble();
        break;
      }
      case 'win': {
        const final = !!data.final;
        const seq = [392, 523.25, 659.25, 783.99, 1046.5];
        seq.forEach((f, i) => {
          this._tone({ freq: f, dur: 0.5, decay: 0.35, type: i % 2 ? 'sine' : 'triangle', gain: 0.075, delay: i * 0.075 });
        });
        const chord = final ? [523.25, 659.25, 783.99, 1046.5, 1318.51] : [523.25, 659.25, 783.99, 1046.5];
        chord.forEach((f) => {
          this._tone({ freq: f, dur: final ? 1.6 : 1.15, type: 'sine', gain: 0.042, delay: 0.68, decay: 0.4 });
        });
        this._noise({ dur: final ? 1.3 : 0.9, gain: 0.025, type: 'highpass', freq: 4200, delay: 0.5 });
        this.duckMusic(0.5, 1300, 1400);
        break;
      }
      default:
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // A-04(c) 传送门持续低鸣
  // ---------------------------------------------------------------------------
  _startPortalHum(slot) {
    const ctx = this.ctx;
    if (!ctx || !slot || !this.hums || this.hums[slot] || this.muted) return;
    const fire = slot === 'fire';
    const base = fire ? 98 : 146.83;
    const now = ctx.currentTime;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    lp.Q.value = 0.5;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.018;
    const out = ctx.createGain();
    out.gain.value = 0.0001;
    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const oscs = [];
    const mk = (f, g, detune) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      if (detune) o.detune.value = detune;
      const og = ctx.createGain();
      og.gain.value = g;
      o.connect(og);
      og.connect(lp);
      o.start(now);
      oscs.push(o);
    };
    mk(base, 1.0, 0);
    mk(base * 1.5, 0.35, 4);
    mk(base * 2, 0.3, 0);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.55;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.006;
    lfo.connect(lfoGain);
    lfoGain.connect(humGain.gain);
    lfo.start(now);
    oscs.push(lfo);
    lp.connect(humGain);
    humGain.connect(out);
    if (panner) {
      panner.pan.value = fire ? FIRE_PAN : ICE_PAN;
      out.connect(panner);
      panner.connect(this.sfxBus);
    } else {
      out.connect(this.sfxBus);
    }
    // 延迟 0.25s 起音（让 unlock 琶音先立住），0.35s 淡入
    out.gain.setValueAtTime(0.0001, now + 0.25);
    out.gain.exponentialRampToValueAtTime(1, now + 0.6);
    this.hums[slot] = { oscs, out, humGain, lp, panner };
  }

  _stopPortalHum(slot, fade = 0.4) {
    const h = this.hums ? this.hums[slot] : null;
    if (!h || !this.ctx) return;
    this.hums[slot] = null;
    const now = this.ctx.currentTime;
    try {
      h.out.gain.cancelScheduledValues(now);
      h.out.gain.setTargetAtTime(0.0001, now, Math.max(0.008, fade / 3));
    } catch {
      /* ignore */
    }
    const stopAt = now + fade + 0.08;
    for (const o of h.oscs) {
      try {
        o.stop(stopAt);
      } catch {
        /* ignore */
      }
    }
  }

  stopHums(fade = 0.3) {
    this._stopPortalHum('fire', fade);
    this._stopPortalHum('water', fade);
  }

  // ---------------------------------------------------------------------------
  // A-04(b) 闸门隆隆
  // ---------------------------------------------------------------------------
  _startGateRumble(seconds = 0.95) {
    const ctx = this.ctx;
    if (!ctx || this.muted || this.failed) return;
    this._fadeGateRumble(0.02);
    const now = ctx.currentTime;
    const end = now + seconds;
    const hold = Math.max(now + 0.1, end - 0.15);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.085, now + 0.09);
    g.gain.setValueAtTime(0.085, hold);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 170;
    lp.Q.value = 0.7;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    osc.connect(lp);
    lp.connect(g);
    g.connect(this.sfxBus);
    osc.start(now);
    osc.stop(end + 0.05);

    const nsrc = ctx.createBufferSource();
    nsrc.buffer = this.noiseBuffer;
    nsrc.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'lowpass';
    nf.frequency.value = 240;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.exponentialRampToValueAtTime(0.060, now + 0.1);
    ng.gain.setValueAtTime(0.060, hold);
    ng.gain.exponentialRampToValueAtTime(0.0001, end);
    nsrc.connect(nf);
    nf.connect(ng);
    ng.connect(this.sfxBus);
    nsrc.start(now, Math.random() * 1.5);
    nsrc.stop(end + 0.05);

    this._rumble = { g, ng, osc, nsrc };
  }

  _fadeGateRumble(tc = 0.03) {
    const r = this._rumble;
    if (!r || !this.ctx) return;
    this._rumble = null;
    const now = this.ctx.currentTime;
    try {
      r.g.gain.cancelScheduledValues(now);
      r.g.gain.setTargetAtTime(0.0001, now, tc);
      r.ng.gain.cancelScheduledValues(now);
      r.ng.gain.setTargetAtTime(0.0001, now, tc);
      r.osc.stop(now + tc * 8);
      r.nsrc.stop(now + tc * 8);
    } catch {
      /* ignore */
    }
  }

  // ---------------------------------------------------------------------------
  // A-06 移动质感层：脚步 + 空中风
  // ---------------------------------------------------------------------------
  _ensureAir() {
    if (this._air) return this._air;
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return null;
    const arr = [];
    for (let i = 0; i < 2; i++) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 420 + (i === 1 ? 80 : 0);
      f.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.value = 0;
      const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      src.connect(f);
      f.connect(g);
      if (p) {
        p.pan.value = i === 0 ? FIRE_PAN : ICE_PAN;
        g.connect(p);
        p.connect(this.sfxBus);
      } else {
        g.connect(this.sfxBus);
      }
      src.start(ctx.currentTime, Math.random() * 2.5);
      arr.push({ src, f, g });
    }
    this._air = arr;
    return arr;
  }

  /** state 传 null 表示静默（回菜单/暂停/断线/过关）。 */
  updateMotion(state, dt) {
    if (!this.ctx || this.muted || this.failed) return;
    const air = this._ensureAir();
    if (!air) return;
    const t = this.ctx.currentTime;
    if (!state || !state.players) {
      for (const a of air) a.g.gain.setTargetAtTime(0, t, 0.04);
      this._stepAcc[0] = 0;
      this._stepAcc[1] = 0;
      return;
    }
    const d = Math.max(0, Math.min(dt || 0, 0.05));
    for (let i = 0; i < 2; i++) {
      const p = state.players[i];
      const a = air[i];
      if (!p || !p.alive) {
        a.g.gain.setTargetAtTime(0, t, 0.04);
        this._stepAcc[i] = 0;
        continue;
      }
      const sp = Math.hypot(p.vx || 0, p.vz || 0);
      const fall = Math.abs(p.vy || 0);
      if (p.grounded) {
        a.g.gain.setTargetAtTime(0, t, 0.05);
        if (sp > 1.0) {
          this._stepAcc[i] += sp * d;
          if (this._stepAcc[i] >= STEP_DIST) {
            this._stepAcc[i] -= STEP_DIST;
            this.play('step', { slot: p.slot, speed: sp });
          }
        } else {
          this._stepAcc[i] = Math.min(this._stepAcc[i], 0.6);
        }
      } else {
        this._stepAcc[i] = 0;
        a.g.gain.setTargetAtTime(Math.min(1, Math.max(0, (fall - 2.5) / 9)) * 0.022, t, 0.06);
        a.f.frequency.setTargetAtTime(420 + fall * 95 + (i === 1 ? 80 : 0), t, 0.08);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // A-08 状态让位
  // ---------------------------------------------------------------------------
  _applyMusicGain(now = this.ctx ? this.ctx.currentTime : 0, tc = 0.08) {
    if (!this.musicBus || !this.ctx) return;
    const g = this._gains;
    const target = MUSIC_BUS_GAIN * g.scene * g.duck * g.focus * g.paused;
    this.musicBus.gain.setTargetAtTime(Math.max(0.0001, target), now, tc);
  }

  duckMusic(factor, holdMs = 350, releaseMs = 900) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const until = now + holdMs / 1000;
    const prev = this._duck;
    const f = Math.min(prev ? prev.factor : 1, factor);
    const u = Math.max(prev ? prev.until : 0, until);
    this._duck = { factor: f, until: u, release: releaseMs / 1000 };
    this._gains.duck = f;
    this._applyMusicGain(now, 0.06);
    this._clearDuckTimer();
    this._duckTimer = window.setTimeout(() => {
      this._duckTimer = 0;
      this._duck = null;
      this._gains.duck = 1;
      if (this.ctx) this._applyMusicGain(this.ctx.currentTime, (releaseMs / 1000) / 3);
    }, Math.max(0, (u - now) * 1000));
  }

  _clearDuckTimer() {
    if (this._duckTimer) {
      window.clearTimeout(this._duckTimer);
      this._duckTimer = 0;
    }
  }

  setPaused(paused) {
    this.paused = !!paused;
    this._gains.paused = this.paused ? 0.42 : 1;
    if (this.musicTone && this.ctx) {
      this.musicTone.frequency.setTargetAtTime(this.paused ? 1400 : 20000, this.ctx.currentTime, 0.05);
    }
    this._applyMusicGain();
  }

  setFocus(focused) {
    this.focus = !!focused;
    this._gains.focus = this.focus ? 1 : 0.45;
    this._applyMusicGain();
  }

  setScene(name) {
    if (name === 'lobby') {
      this._gains.scene = 0.78;
      this._density = 0.5;
    } else if (name === 'play' || name === 'menu') {
      this._gains.scene = 1;
      this._density = 1;
    }
    this._applyMusicGain();
  }

  // ---------------------------------------------------------------------------
  // A-07 音乐调度器
  // ---------------------------------------------------------------------------
  _startMusic() {
    if (this.musicStarted || !this.ctx || this.muted || this.failed) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.musicStarted = true;
    this.musicStartedAt = now;
    this.phraseIndex = 0;
    this.nextPhrase = now + 0.45;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(0.0001, now);
    const nodes = [];

    // Drone：5 个分音 → lowpass 280 → droneGain .95
    const droneGain = ctx.createGain();
    droneGain.gain.value = 0.95;
    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 280;
    droneFilter.Q.value = 0.6;
    droneFilter.connect(droneGain);
    droneGain.connect(this.musicBus);
    const specs = [
      { f: 73.42, type: 'sine', g: 0.045 },
      { f: 110.0, type: 'triangle', g: 0.024 },
      { f: 146.83, type: 'sine', g: 0.024 },
      { f: 220.0, type: 'sine', g: 0.012 },
      { f: 293.66, type: 'sine', g: 0.008 },
    ];
    for (const s of specs) {
      const osc = ctx.createOscillator();
      osc.type = s.type;
      osc.frequency.value = s.f;
      const g = ctx.createGain();
      g.gain.value = s.g;
      osc.connect(g);
      g.connect(droneFilter);
      osc.start(now);
      nodes.push(osc);
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.045;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 90;
    lfo.connect(lfoGain);
    lfoGain.connect(droneFilter.frequency);
    lfo.start(now);
    nodes.push(lfo);

    // Wind：双源失谐 LFO
    const winds = [
      { freq: 460, q: 0.7, gain: 0.020, lfoHz: 0.08, lfoDepth: 0.008 },
      { freq: 820, q: 1.1, gain: 0.012, lfoHz: 0.061, lfoDepth: 0.005 },
    ];
    for (const w of winds) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = w.freq;
      f.Q.value = w.q;
      const g = ctx.createGain();
      g.gain.value = w.gain;
      src.connect(f);
      f.connect(g);
      g.connect(this.musicBus);
      src.start(now, Math.random() * 3);
      const wl = ctx.createOscillator();
      wl.frequency.value = w.lfoHz;
      const wlg = ctx.createGain();
      wlg.gain.value = w.lfoDepth;
      wl.connect(wlg);
      wlg.connect(g.gain);
      wl.start(now);
      nodes.push(src, wl);
    }
    this._musicNodes = nodes;

    this.musicTimer = window.setInterval(() => this._tickMusic(), 200);
    this._applyMusicGain(now, 0.4);
  }

  _tickMusic() {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.muted || !this.focus) return;
    const now = ctx.currentTime;
    let guard = 0;
    while (this.nextPhrase < now + LOOKAHEAD && guard++ < 8) {
      if (this.nextPhrase < now - 0.2) this.nextPhrase = now + 0.05;
      this._schedulePhrase(this.nextPhrase);
      this.nextPhrase += PHRASE;
      this.phraseIndex++;
    }
  }

  _schedulePhrase(t0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const base = Math.max(0, t0 - ctx.currentTime);
    const idx = this.phraseIndex;
    if (idx % 4 === 3) return; // 四句留一句白
    if (this._density < 1 && idx % 2 === 0) return; // 大厅再砍一半
    const pat = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
    for (let k = 0; k < pat.length; k++) {
      const f = SCALE[pat[k]];
      const rate = 0.85 + Math.random() * 0.15;
      const delay = base + k * 0.42 + Math.random() * 0.04;
      this._tone({
        freq: f * rate,
        dur: 2.2,
        type: 'triangle',
        gain: 0.050 - k * 0.006,
        delay,
        attack: 0.03,
        decay: 0.3,
        bus: this.musicBus,
        send: true,
        pan: (Math.random() - 0.5) * 0.6,
        filter: { type: 'lowpass', freq: 2200, q: 0.4 },
      });
      this._tone({
        freq: f * 2 * rate,
        dur: 1.4,
        type: 'sine',
        gain: 0.012,
        delay: delay + 0.02,
        attack: 0.02,
        decay: 0.2,
        bus: this.musicBus,
        send: true,
        pan: (Math.random() - 0.5) * 0.6,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // A-10 生命周期 / QA 读数
  // ---------------------------------------------------------------------------
  _stopAllLoops() {
    if (this._air && this.ctx) {
      for (const a of this._air) {
        try {
          a.src.stop();
        } catch {
          /* ignore */
        }
      }
    }
    this._air = null;
    for (const n of this._musicNodes) {
      try {
        n.stop();
      } catch {
        /* ignore */
      }
    }
    this._musicNodes = [];
  }

  dispose() {
    if (this.musicTimer) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    this._clearDuckTimer();
    try {
      this.stopHums(0);
      this._fadeGateRumble(0.005);
    } catch {
      /* ignore */
    }
    this._stopAllLoops();
    const ctx = this.ctx;
    this.ctx = null;
    this.musicStarted = false;
    this._gains = { scene: 1, duck: 1, focus: 1, paused: 1 };
    this._duck = null;
    this._active = {};
    this._burst = {};
    this.master = null;
    this.limiter = null;
    this.analyser = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.musicTone = null;
    this.noiseBuffer = null;
    this.delaySend = null;
    if (ctx) {
      try {
        ctx.close();
      } catch {
        /* ignore */
      }
    }
  }

  stats() {
    const ctx = this.ctx;
    const g = this._gains;
    const prod = (g.scene ?? 1) * (g.duck ?? 1) * (g.focus ?? 1) * (g.paused ?? 1);
    const musicGainDb = Math.round(20 * Math.log10(Math.max(1e-6, prod)) * 10) / 10;
    let voices = 0;
    for (const k in this._active) voices += this._active[k].length;
    const hums = [];
    if (this.hums.fire) hums.push('fire');
    if (this.hums.water) hums.push('water');
    return {
      ctxState: ctx ? ctx.state : 'none',
      sampleRate: ctx ? ctx.sampleRate : 0,
      muted: this.muted,
      failed: this.failed,
      musicStarted: this.musicStarted,
      phrases: this.phraseIndex,
      musicGainDb,
      limiterReductionDb: this.limiter ? Math.round((this.limiter.reduction || 0) * 10) / 10 : 0,
      voices,
      created: this._stat.created,
      released: this._stat.released,
      dropped: this._stat.dropped,
      hums,
      rumble: !!this._rumble,
      stepCount: this._stat.stepCount,
      airGain: this._air ? this._air.map((a) => Math.round(a.g.gain.value * 100000) / 100000) : [0, 0],
      posted: { ...this._stat.posted },
      musicTimerAlive: !!this.musicTimer,
      musicStartedAt: this.musicStartedAt,
    };
  }

  meter() {
    const an = this.analyser;
    if (!an) return { peakDb: -Infinity, rmsDb: -Infinity };
    if (!this._meterBuf || this._meterBuf.length !== an.fftSize) this._meterBuf = new Float32Array(an.fftSize);
    const buf = this._meterBuf;
    an.getFloatTimeDomainData(buf);
    let peak = 0;
    let sum = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i];
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / buf.length);
    const db = (x) => Math.round(20 * Math.log10(Math.max(x, 1e-8)) * 10) / 10;
    return { peakDb: db(peak), rmsDb: db(rms) };
  }
}
