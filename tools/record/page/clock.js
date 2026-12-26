/**
 * The hand-cranked clock. Runs in every document of a frame-exact recording before any script of the page.
 *
 * Time stands still until `__clock.advance(ms)` is called. Then everything that moves on a web page moves by exactly that
 * much: timers, animation frames, `performance.now()`, `Date`, CSS animations and transitions, and Web Audio (the
 * page's AudioContext is replaced by an offline one that renders up to the new time and stops there). However
 * long a frame takes to draw, the page never notices.
 *
 * Not on the clock: network, workers, decoding, shader compilation. Those take as long as they take, and the picture
 * waits. Replies of the AI services are delayed until as much page time has passed as they really took, so that
 * a character does not seem to answer faster than it does.
 */
(() => {
  const cfg = window.__recConfig ?? {};
  const real = {
    now: performance.now.bind(performance), setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window),
    raf: window.requestAnimationFrame.bind(window), Date: window.Date, fetch: window.fetch?.bind(window),
  };
  const dateBase = real.Date.now();
  let now = 0;

  // ───────────────────────────────────────────── timers and frames
  let ids = 1;
  /** id → { at, every, fn, args, seq } */
  const timers = new Map();
  let frames = new Map();
  const addTimer = (fn, ms, args, every) => {
    const id = ids++;
    const wait = Math.max(every ? 1 : 0, Number(ms) || 0);
    timers.set(id, { at: now + wait, every: every ? wait : 0, fn: typeof fn === 'function' ? fn : new Function(String(fn)), args, seq: id });
    return id;
  };
  window.setTimeout = (fn, ms, ...args) => addTimer(fn, ms, args, false);
  window.setInterval = (fn, ms, ...args) => addTimer(fn, ms, args, true);
  window.clearTimeout = window.clearInterval = (id) => { timers.delete(id); };
  window.requestAnimationFrame = (fn) => { const id = ids++; frames.set(id, fn); return id; };
  window.cancelAnimationFrame = (id) => { frames.delete(id); };
  window.requestIdleCallback = (fn) => addTimer(() => fn({ didTimeout: false, timeRemaining: () => 8 }), 1, [], false);
  window.cancelIdleCallback = (id) => { timers.delete(id); };
  performance.now = () => now;
  const RealDate = real.Date;
  window.Date = class extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(dateBase + now); }
    static now() { return Math.floor(dateBase + now); }
  };

  const report = (e) => { real.setTimeout(() => { throw e; }, 0); };
  const call = (fn, args) => { try { fn(...args); } catch (e) { report(e); } };
  /** Let promises that are ready run on. */
  const settle = async () => { for (let i = 0; i < 4; i++) await null; };

  async function runTimers(until) {
    for (let guard = 0; guard < 20000; guard++) {
      let next = null, id = 0;
      for (const [k, t] of timers) if (t.at <= until && (!next || t.at < next.at || (t.at === next.at && t.seq < next.seq))) { next = t; id = k; }
      if (!next) return;
      now = Math.max(now, next.at);
      if (next.every) { next.at += next.every; next.seq = ids++; } else timers.delete(id);
      call(next.fn, next.args);
      await settle();
    }
  }

  // ───────────────────────────────────────────── CSS animations and transitions
  // The browser's own clock for them is stopped by the recorder (lib/stage.mjs) before a page's first line runs. An animation that
  // begins while something loads therefore waits at its first moment, however long that takes, until it is taken over here.
  /** Animation → its time on our clock. */
  const held = new Map();
  function adoptAnimations() {
    for (const a of document.getAnimations()) {
      if (held.has(a) || a.playState !== 'running') continue;
      const t = Number(a.currentTime ?? 0);
      a.pause();
      a.currentTime = t;
      held.set(a, t);
    }
  }
  /** How far the browser's own animation clock has run: must stay 0, or animations are lost without a word. */
  let timeline0 = null;
  function leaked() {
    const t = document.timeline.currentTime;
    if (t === null) return 0;
    timeline0 ??= t;
    return Number(t) - Number(timeline0);
  }
  // Smooth scrolling runs on the browser's clock as well: jump, look where everything went, and walk there by hand.
  const jump = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (o) {
    if (o?.behavior !== 'smooth') { jump.call(this, o); return; }
    const boxes = [];
    for (let e = this.parentElement; e; e = e.parentElement) boxes.push({ e, x: e.scrollLeft, y: e.scrollTop });
    jump.call(this, { ...o, behavior: 'instant' });
    const moved = boxes.map((b) => ({ ...b, x1: b.e.scrollLeft, y1: b.e.scrollTop })).filter((b) => b.x !== b.x1 || b.y !== b.y1);
    const put = (k) => { for (const b of moved) b.e.scrollTo({ left: b.x + (b.x1 - b.x) * k, top: b.y + (b.y1 - b.y) * k, behavior: 'instant' }); };
    const t0 = now;
    const go = () => { const t = Math.min(1, (now - t0) / 300); put(t * t * (3 - 2 * t)); if (t < 1) window.requestAnimationFrame(go); };
    if (moved.length) go();
  };
  function stepAnimations(dt) {
    for (const [a, t] of held) {
      if (a.playState !== 'paused') { held.delete(a); continue; } // finished, cancelled, or the page took it over
      const next = t + dt * (a.playbackRate || 1);
      const end = a.effect?.getComputedTiming().endTime ?? 0;
      if (next >= end) { held.delete(a); try { a.finish(); } catch { a.cancel(); } continue; }
      a.currentTime = next;
      held.set(a, next);
    }
  }

  // ───────────────────────────────────────────── sound
  const audio = { ctx: null, from: 0, done: 0, blocks: [], ready: null, started: false, rate: 48000, samples: 0 };
  const Offline = window.OfflineAudioContext;
  const TAP = `registerProcessor('rec-tap', class extends AudioWorkletProcessor {
    constructor() { super(); this.n = 0; this.b = [new Float32Array(4096), new Float32Array(4096)]; }
    process([i], [o]) {
      const l = i[0], r = i[1] ?? i[0];
      for (let c = 0; c < 2; c++) { const s = c ? r : l; if (s) this.b[c].set(s, this.n); else this.b[c].fill(0, this.n, this.n + 128); }
      this.n += 128;
      if (this.n === 4096) { const p = this.b; this.port.postMessage([currentFrame + 128 - 4096, p[0], p[1]], [p[0].buffer, p[1].buffer]); this.b = [new Float32Array(4096), new Float32Array(4096)]; this.n = 0; }
      return true;
    }
  });`;
  if (Offline && window.AudioContext) {
    const RealContext = window.AudioContext;
    window.AudioContext = window.webkitAudioContext = function AudioContext() {
      // Memory for the whole take is reserved up front (only touched as it is filled).
      const ctx = new Offline({ numberOfChannels: 2, length: audio.rate * 60 * (cfg.maxMinutes ?? 30), sampleRate: audio.rate });
      Object.defineProperty(ctx, 'state', { get: () => 'running' });
      Object.defineProperty(ctx, 'baseLatency', { value: 0 });
      Object.defineProperty(ctx, 'outputLatency', { value: 0 });
      ctx.resume = ctx.suspend = ctx.close = () => Promise.resolve();
      if (audio.ctx) return ctx; // a second context stays silent: it is never started
      audio.ctx = ctx;
      audio.from = now;
      const gather = ctx.createGain();
      const connect = AudioNode.prototype.connect;
      const target = ctx.destination;
      AudioNode.prototype.connect = function (to, ...rest) { return connect.call(this, to === target ? gather : to, ...rest) && to; };
      const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
      audio.ready = ctx.audioWorklet.addModule(url).then(() => {
        const tap = new AudioWorkletNode(ctx, 'rec-tap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' });
        tap.port.onmessage = (e) => { audio.blocks.push(e.data); audio.samples = e.data[0] + 4096; };
        connect.call(gather, tap);
        connect.call(tap, target);
      });
      return ctx;
    };
    window.AudioContext.prototype = RealContext.prototype;
    // the game tells the two kinds apart nowhere, but `instanceof AudioContext` should not throw
  }
  async function renderAudio(until) {
    const { ctx } = audio;
    if (!ctx) return;
    const t = (until - audio.from) / 1000;
    if (t <= audio.done) return;
    await audio.ready;
    const stop = Offline.prototype.suspend;
    if (!audio.started) {
      audio.started = true;
      const held0 = stop.call(ctx, 0);
      void ctx.startRendering();
      await held0;
    }
    if (t * audio.rate > ctx.length - 48000) throw new Error('the take is longer than maxMinutes');
    const there = stop.call(ctx, t);
    void Offline.prototype.resume.call(ctx);
    await there;
    audio.done = t;
  }

  // ───────────────────────────────────────────── network: the AI services take as long as they take
  if (real.fetch && cfg.realLatency !== false) {
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input?.url ?? String(input);
      if (!/\/api\/(chat|tts|stt)\b/.test(url)) return real.fetch(input, init);
      const r0 = real.now(), v0 = now;
      const res = await real.fetch(input, init);
      const body = await res.arrayBuffer();
      const left = (real.now() - r0) - (now - v0);
      if (left > 0) await new Promise((r) => window.setTimeout(r, left));
      if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      return new Response(res.status === 204 ? null : body, { status: res.status, statusText: res.statusText, headers: res.headers });
    };
  }

  // ───────────────────────────────────────────── the same dice on every take
  if (cfg.seed !== undefined) {
    let s = cfg.seed >>> 0;
    Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  let owed = 0;
  window.__clock = {
    real,
    get now() { return now; },
    audio,
    /** First half of a frame: timers and sound up to the new time. May take several tasks. */
    async advance(dt) {
      const to = now + dt;
      await runTimers(to);
      now = to;
      await renderAudio(to);
    },
    /**
     * How long the page may believe that one of its own pictures took, as a function that gives milliseconds: a slower graphics card, for showing
     * what the game does on one (scene.slowCard). Null: every picture of the video is a new picture of the page.
     */
    frameTime: null,
    /** Second half, in one task, so that the browser cannot show a half-finished frame. */
    draw(dt) {
      stepAnimations(dt);
      if (this.frameTime) {
        const need = this.frameTime();
        owed += dt;
        if (owed < need - 0.01) return;
        owed = Math.min(owed - need, need);
      }
      const due = frames;
      frames = new Map();
      for (const fn of due.values()) call(fn, [now]);
    },
    adoptAnimations,
    leaked,
    get animations() { return held.size; },
  };
})();
