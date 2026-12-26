/**
 * The page around the game: the game fills an iframe, the drawn pointer and the captions lie on top, and a strip below the
 * picture carries the number of the frame as a bar code. The picture comes from the tab capture stream of the browser; the
 * bar code says which frame of the page each picture shows, so nothing has to be guessed from timing.
 */
(() => {
  const clock = window.__clock ?? null;
  const real = clock?.real ?? { now: performance.now.bind(performance), setTimeout: setTimeout.bind(window), clearTimeout: clearTimeout.bind(window), raf: requestAnimationFrame.bind(window), fetch: fetch.bind(window) };
  const STRIP = 16, CELL = 24, BITS = 17, SLOTS = 12;
  let W = 0, H = 0, sink = '';
  let game, code, pen, track;
  let child = null, childBase = 0;
  const problems = [];

  const mark = (n, nudge = 0) => {
    for (let i = 0; i < BITS; i++) { pen.fillStyle = (n >> i) & 1 ? '#fff' : '#000'; pen.fillRect(i * CELL, 0, CELL, STRIP); }
    pen.fillStyle = nudge & 1 ? '#fff' : '#000';
    pen.fillRect(BITS * CELL, 0, CELL, STRIP);
  };
  const settle = async () => { for (let i = 0; i < 6; i++) await null; };
  const childClock = () => { try { return game.contentWindow?.__clock ?? null; } catch { return null; } };

  async function openCapture() {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 60, max: 60 }, width: W, height: H + STRIP, cursor: 'never' }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include',
    });
    track = stream.getVideoTracks()[0];
    const s = track.getSettings();
    if (s.displaySurface !== 'browser') throw new Error(`the browser offered ${s.displaySurface} instead of this page`);
    if (s.width !== W || s.height !== H + STRIP) throw new Error(`the browser captures ${s.width}x${s.height} instead of ${W}x${H + STRIP}`);
  }
  const post = async (path, body) => {
    let r = null;
    for (let left = 6; !r; left--) r = await real.fetch(sink + path, { method: 'POST', body: new Blob([body]) }).catch(async (e) => { if (!left) throw e; await new Promise((k) => real.setTimeout(k, 120)); return null; });
    if (!r.ok) throw new Error(`the recorder refused ${path}: ${r.status}`);
  };

  // ───────────────────────────────────────────── the courier
  /**
   * A worker reads the capture stream (all the time: the browser shrinks the picture when its buffers are not given back at once),
   * finds the number in the strip, and writes the pixels into a ring of slots in a file that the recorder reads
   * from the other side. Sending them over the network costs ten times as much.
   */
  const COURIER = `const CELL=${CELL}, BITS=${BITS}, STRIP=${STRIP};
  let W, H, sink, handle, slots, bytes, live, reader = null, stop = false, small = 0, count = 0, lastN = 0, want = null, times = new Map();
  const free = [], queue = [], strip = new Uint8Array(CELL * (BITS + 1) * STRIP * 2), busy = new Set();
  let buf = null;
  const slot = () => free.length ? Promise.resolve(free.pop()) : new Promise((r) => queue.push(r));
  const give = (k) => { const q = queue.shift(); if (q) q(k); else free.push(k); };
  // When the network of the computer changes (a new lease is enough) Chrome drops every request, to this computer too: ask again.
  const ask = (url, left = 6) => fetch(url, { method: 'POST' }).catch((e) => { if (!left) throw e; return new Promise((r) => setTimeout(r, 120)).then(() => ask(url, left - 1)); });
  const send = (k, query) => { const p = ask(sink + '/frame?slot=' + k + '&' + query).then((r) => { if (!r.ok) throw new Error('the recorder refused a frame'); }).catch((e) => postMessage({ problem: String(e) })).finally(() => { busy.delete(p); give(k); }); busy.add(p); };
  const number = async (v) => {
    const [y] = await v.copyTo(strip, { rect: { x: 0, y: H, width: CELL * (BITS + 1), height: STRIP } });
    let n = 0;
    for (let i = 0; i < BITS; i++) if (strip[y.offset + y.stride * (STRIP >> 1) + i * CELL + (CELL >> 1)] > 128) n |= 1 << i;
    return n;
  };
  const keep = async (v, query) => { await v.copyTo(buf, { rect: { x: 0, y: 0, width: W, height: H } }); v.close(); const k = await slot(); handle.write(buf, { at: k * bytes }); send(k, query); };
  async function read() {
    const mine = reader;
    for (;;) {
      const { value: v, done } = await mine.read();
      if (done || stop) { v?.close(); break; }
      if (v.codedWidth !== W || v.codedHeight !== H + STRIP) { small++; v.close(); continue; }
      const n = await number(v);
      if (live) {
        const t = times.get(n);
        if (t === undefined || n === lastN) { v.close(); continue; }
        lastN = n;
        await keep(v, 'live=1&c=' + count++ + '&t=' + t);
      } else if (want && want.n === n) { const w = want; want = null; await keep(v, 'i=' + w.file); postMessage({ got: n }); } else v.close();
    }
    await Promise.all(busy);
    postMessage({ ended: { count, small } });
  }
  onmessage = async ({ data: m }) => {
    if (m.init) {
      ({ W, H, sink, slots, bytes } = m.init);
      const f = await (await navigator.storage.getDirectory()).getFileHandle('ring', { create: true });
      handle = await f.createSyncAccessHandle();
      handle.truncate(slots * bytes);
      buf = new Uint8Array(W * H * 3 / 2);
      for (let k = 0; k < slots; k++) free.push(k);
      postMessage({ ready: true });
    } else if (m.readable) { live = m.live; stop = false; small = count = lastN = 0; times.clear(); reader = m.readable.getReader(); void read().catch((e) => postMessage({ problem: 'capture: ' + e })); }
    else if (m.want) want = m.want;
    else if (m.time) { times.set(m.time[0], m.time[1]); times.delete(m.time[0] - 900); }
    else if (m.raw) { const k = await slot(); handle.write(m.raw, { at: k * bytes }); send(k, 'i=' + m.file); postMessage({ back: m.raw }, [m.raw.buffer]); }
    else if (m.stop) { stop = true; if (!reader) { await Promise.all(busy); postMessage({ ended: { count, small } }); } reader = null; }
  };`;
  let courier = null, onGot = null, onEnded = null, onReady = null;
  const buffers = [];
  function hire() {
    courier = new Worker(URL.createObjectURL(new Blob([COURIER], { type: 'text/javascript' })));
    courier.onmessage = ({ data: m }) => {
      if (m.got !== undefined) onGot?.(m.got);
      else if (m.back) buffers.push(m.back);
      else if (m.ended) onEnded?.(m.ended);
      else if (m.ready) onReady?.();
      else if (m.problem) problems.push(m.problem);
    };
    courier.onerror = (e) => problems.push(`courier: ${e.message}`);
    return new Promise((r) => { onReady = r; courier.postMessage({ init: { W, H, sink, slots: SLOTS, bytes: W * H * 4 } }); });
  }
  const readable = () => new MediaStreamTrackProcessor({ track, maxBufferSize: 6 }).readable;

  // ───────────────────────────────────────────── frame-exact
  let nudges = 0;
  async function frameWith(n) {
    const t0 = real.now();
    let flip = 0, id = 0;
    try {
      await new Promise((ok, no) => {
        onGot = (k) => { if (k === n) ok(); };
        // A picture that never comes (the browser skips one now and then): change the strip and it comes again.
        const nudge = () => {
          if (problems.length) { no(new Error(problems.splice(0).join('; '))); return; }
          if (real.now() - t0 > 60_000) { no(new Error(`frame ${n} never arrived in full size`)); return; }
          nudges++; mark(n, ++flip); id = real.setTimeout(nudge, 400);
        };
        id = real.setTimeout(nudge, 400);
      });
    } finally { real.clearTimeout(id); onGot = null; }
  }

  /** Sound that has been rendered since the last time, in samples of the whole recording. */
  function takeAudio() {
    const c = child;
    if (!c?.audio.blocks.length) return null;
    const base = Math.round(((childBase + c.audio.from) / 1000) * c.audio.rate);
    return c.audio.blocks.splice(0).map(([at, l, r]) => [base + at, l, r]);
  }
  async function sendAudio() {
    const list = takeAudio();
    if (!list) return;
    for (let i = 0; i < list.length;) {
      let j = i + 1;
      while (j < list.length && list[j][0] === list[j - 1][0] + 4096) j++;
      const out = new Float32Array((j - i) * 8192);
      for (let k = i; k < j; k++) for (let s = 0, o = (k - i) * 8192; s < 4096; s++) { out[o++] = list[k][1][s]; out[o++] = list[k][2][s]; }
      await post(`/audio?at=${list[i][0]}`, out);
      i = j;
    }
  }

  async function endCapture() {
    const done = new Promise((r) => { onEnded = r; });
    courier.postMessage({ stop: true });
    // the courier notices when the next picture comes
    const again = track && setIntervalReal(() => mark(0, (flips = 1 - flips)), 100);
    const r = await done;
    if (again) again();
    track?.stop();
    track = null;
    return r;
  }
  /** A take in which animations ran by themselves is broken even if it looks right at a glance: say so. */
  function watchClock() {
    const ms = Math.max(Math.abs(clock.leaked()), Math.abs(child?.leaked() ?? 0));
    if (ms > 0.5) problems.push(`the browser's own clock moved the page's animations by ${ms.toFixed(0)} ms`);
  }
  let flips = 0;
  const setIntervalReal = (fn, ms) => { let on = true; const go = () => { if (!on) return; fn(); real.setTimeout(go, ms); }; real.setTimeout(go, ms); return () => { on = false; }; };

  window.__rec = {
    async init(o) {
      ({ W, H, sink } = o);
      document.documentElement.innerHTML = `<head><title>EMBER VIGIL</title><style>html,body{margin:0;background:#030509;overflow:hidden}
        #rec-game{position:fixed;left:0;top:0;border:0;display:block;width:${W}px;height:${H}px;background:#030509}
        #rec-over{position:fixed;left:0;top:0;width:${W}px;height:${H}px;overflow:hidden;pointer-events:none;z-index:10}
        #rec-code{position:fixed;left:0;top:${H}px;width:${W}px;height:${STRIP}px;z-index:20}</style></head>
        <body><iframe id="rec-game" allow="microphone; autoplay; fullscreen"></iframe><div id="rec-over"></div><canvas id="rec-code" width="${W}" height="${STRIP}"></canvas></body>`;
      game = document.getElementById('rec-game');
      code = document.getElementById('rec-code');
      pen = code.getContext('2d');
      mark(0);
      await window.__overlay.mount(document.getElementById('rec-over'), W, H);
      await hire();
    },
    /** The capture stream lives as long as one clip. */
    async startExact() {
      nudges = 0;
      await openCapture();
      const r = readable();
      courier.postMessage({ readable: r, live: false }, [r]);
    },
    /** The page that leaves must be gone before the clock turns again: its sound never answers any more, and the step would wait for ever. */
    async open(url) {
      child = null;
      const old = childClock();
      game.src = url;
      for (let i = 0; old && childClock() === old && i < 1200; i++) await new Promise((r) => real.setTimeout(r, 25));
    },
    /** Frame-exact: move everything on by `dt` ms, draw, and if `file` is a number, keep the picture as frame `file`. */
    async step(n, dt, file, pointer) {
      const c = childClock();
      if (c !== child) { child = c; childBase = clock.now; }
      const at = clock.now + dt;
      await clock.advance(dt);
      if (child) await child.advance(dt);
      // From here to the bar code nothing may give the browser a chance to show the page.
      if (pointer) window.__overlay.pointer(pointer, game);
      window.__overlay.frame(at);
      clock.draw(dt);
      child?.draw(dt);
      await settle();
      clock.adoptAnimations();
      child?.adoptAnimations();
      watchClock();
      if (file !== null) courier.postMessage({ want: { n, file } });
      mark(n);
      if (file === null) { await new Promise((r) => real.raf(r)); if (child) child.audio.blocks.length > 200 && child.audio.blocks.splice(0, child.audio.blocks.length - 40); return { t: at, problems: problems.splice(0) }; }
      await frameWith(n);
      if (file % 30 === 29) await sendAudio();
      return { t: at, problems: problems.splice(0) };
    },
    /** Frame-exact, canvas only: the pixels of the 3D picture itself, before any colour conversion. */
    async grabCanvas(file) {
      const cv = game.contentWindow.document.getElementById('game');
      if (cv.width !== W || cv.height !== H) throw new Error(`the 3D picture is ${cv.width}x${cv.height}`);
      const gl = cv.getContext('webgl2');
      const raw = buffers.pop() ?? new Uint8Array(W * H * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      courier.postMessage({ raw, file }, [raw.buffer]);
    },
    async stepCanvas(n, dt, file) {
      const c = childClock();
      if (c !== child) { child = c; childBase = clock.now; }
      const at = clock.now + dt;
      await clock.advance(dt);
      if (child) await child.advance(dt);
      clock.draw(dt);
      child?.draw(dt);
      await this.grabCanvas(file); // before the browser takes the picture away
      await settle();
      clock.adoptAnimations();
      child?.adoptAnimations();
      watchClock();
      if (file % 30 === 29) await sendAudio();
      return { t: at, problems: problems.splice(0) };
    },
    async flush() {
      const { small } = await endCapture();
      await new Promise((r) => real.setTimeout(r, 50));
      await sendAudio();
      return { nudges, small, problems: problems.splice(0) };
    },

    // ─────────────────────────────────────────── live
    live: null,
    async startLive() {
      await openCapture();
      const r = readable();
      courier.postMessage({ readable: r, live: true }, [r]);
      const live = this.live = { stamps: [], on: true, n: 0 };
      const tick = (t) => {
        if (!live.on) return;
        real.raf(tick);
        live.n++;
        live.stamps.push([live.n, t]);
        courier.postMessage({ time: [live.n, t] });
        mark(live.n);
      };
      real.raf(tick);
    },
    /** Live: wait for the next frame of the browser and put the pointer where the script wants it. */
    liveTick(pointer) {
      return new Promise((r) => real.raf((t) => {
        if (pointer) window.__overlay.pointer(pointer, game);
        window.__overlay.frame(t);
        r({ t, problems: problems.splice(0) });
      }));
    },
    async stopLive() {
      const { live } = this;
      live.on = false;
      const { count, small } = await endCapture();
      const tap = game.contentWindow.__tap;
      const blocks = tap?.blocks.splice(0) ?? [];
      for (let i = 0; i < blocks.length; i += 64) {
        const part = blocks.slice(i, i + 64);
        const out = new Float32Array(part.length * 8192);
        part.forEach(([, l, r], k) => { for (let s = 0, o = k * 8192; s < 4096; s++) { out[o++] = l[s]; out[o++] = r[s]; } });
        await post(`/audio?at=${part[0][0]}`, out);
      }
      // times of the game's document → times of this one
      const shift = game.contentWindow.performance.timeOrigin - performance.timeOrigin;
      return { frames: count, small, stamps: live.stamps, pairs: (tap?.pairs ?? []).map(([t, c]) => [t + shift, c]), rate: tap?.rate ?? 48000 };
    },
  };
})();
