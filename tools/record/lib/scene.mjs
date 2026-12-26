/**
 * What a scene script can say. Every verb takes time on the clock of the recording, picture by picture; `spawn` and `all` let
 * several go on at once. See README.md for the list.
 */
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { FPS, HERE, ensure, shown, writeJson } from './util.mjs';

const CAMERA = readFileSync(path.join(HERE, 'page/camera.js'), 'utf8');

/** Runs in the game's page: where things are on the screen. */
const WHERE = `window.__where = (o) => {
  const eng = window.__app.services.engine, g = window.__game, cam = eng.camera;
  const project = (x, y, z) => { const v = cam.position.clone().set(x, y, z).project(cam); return v.z < 1 ? { x: (v.x + 1) / 2 * innerWidth, y: (1 - v.y) / 2 * innerHeight } : null; };
  const cell = (cx, cz, up = 0) => { const x = (cx + 0.5) * 4, z = (cz + 0.5) * 4; return project(x, g.world.heightAt(x, z) + up, z); };
  if (o.cell) return cell(o.cell[0], o.cell[1], o.up ?? 0);
  if (o.tower !== undefined) { const t = o.tower === 'last' ? g.sim.state.towers.at(-1) : g.sim.state.towers.find((k) => k.id === o.tower || k.kind === o.tower); return t ? cell(t.cx, t.cz, o.up ?? 1.2) : null; }
  if (o.enemy !== undefined) { const e = g.sim.state.enemies.find((k) => o.enemy === 'any' || k.id === o.enemy || k.kind === o.enemy); return e ? project(e.x, e.y + 0.9, e.z) : null; }
  if (o.world) return project(...o.world);
  return null;
};`;

export function createScene(stage, { name, out, dir, keep, log = console.log }) {
  const { page, frame, W, H } = stage;
  // ─────────────────────────────────────────────── time
  // The clock moves when every running part of the script waits for the next picture.
  let running = 1, waiting = [], pumping = false, failed = null;
  const clips = [];
  let clip = null, cardId = 0, seed = 7;
  const dice = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

  async function pump() {
    if (pumping) return;
    pumping = true;
    try {
      while (waiting.length > 0 && waiting.length >= running && !failed) {
        const go = waiting;
        const t = await stage.tick();
        waiting = waiting.filter((w) => !go.includes(w));
        for (const w of go) w.ok(t);
        for (let i = 0; i < 20; i++) await null; // let every part run up to its next wait
      }
    } catch (e) { failed = e; for (const w of waiting.splice(0)) w.no(e); } finally { pumping = false; }
  }
  const tick = () => new Promise((ok, no) => { if (failed) { no(failed); return; } waiting.push({ ok, no }); void pump(); });
  const now = () => stage.now / 1000;

  const s = {
    stage, page, frame, W, H, name, out,
    get exact() { return stage.exact; },
    get time() { return now(); },
    tick,
    log,
    /** Wait `sec` seconds of the video. */
    async wait(sec) { const end = now() + sec - 0.25 / FPS; do await tick(); while (now() < end); },
    /** Wait `sec` seconds of the battle: shorter at a higher game speed, for ever while paused. */
    async waitGame(sec) { const t0 = await s.sim((g) => g.state.time); await s.until((t) => window.__game.sim.state.time >= t, { arg: t0 + sec, timeout: 1e4, every: 1 }); },
    /** Wait until `fn` (runs in the game's page) gives something truthy; returns it. */
    async until(fn, { arg, timeout = 180, every = 4, what = 'a condition' } = {}) {
      const end = now() + timeout, wall = Date.now() + Math.max(240, timeout * 20) * 1000;
      for (;;) {
        const v = await frame.evaluate(fn, arg).catch((e) => { if (/context was destroyed|navigat|undefined|null/i.test(String(e))) return null; throw e; });
        if (v) return v;
        if (now() > end || Date.now() > wall) throw new Error(`waited ${timeout} s for ${what}: ${String(fn).slice(0, 120)}`);
        for (let i = 0; i < every; i++) await tick();
      }
    },
    /** Off camera: three pictures' worth of time per step while `fn` runs, a coarse picture, and the battle at 8x. Back to normal after. */
    async fast(fn, { speed = 8 } = {}) {
      if (clip) throw new Error('fast() is for the time between clips');
      const before = await frame.evaluate(() => window.__app.state.hud.peek().speed || 1);
      const coarse = (on) => frame.evaluate((k) => { const e = window.__app.services.engine, o = window.__app.state.settings.peek(); e.setQuality(o.quality, k ? 0.25 : o.resolutionScale); }, on);
      if (stage.exact) { stage.stride = 3; await coarse(true); }
      await s.speed(speed);
      try { return await fn(); } finally { stage.stride = 1; await s.speed(before); if (stage.exact) { await coarse(false); await s.wait(0.5); } }
    },
    /** Tween: calls `fn(0…1)` once per picture. */
    async over(sec, fn) { const t0 = now(); for (;;) { const k = sec > 0 ? Math.min(1, (now() - t0) / sec) : 1; await fn(k); if (k >= 1) return; await tick(); } },
    /** Start something beside the script. Never `await` its result directly; use `join`. */
    spawn(fn) {
      running++;
      const h = { done: false, error: null };
      h.promise = (async () => { try { h.value = await fn(); } catch (e) { h.error = e; } finally { h.done = true; running--; void pump(); } })();
      return h;
    },
    async join(...handles) { for (const h of handles) { while (!h.done) await tick(); if (h.error) throw h.error; } },
    async all(...fns) { const hs = fns.map((f) => s.spawn(f)); await s.join(...hs); return hs.map((h) => h.value); },

    // ───────────────────────────────────────────── clips
    /** Start a clip. `grab: 'canvas'` takes the pixels of the 3D picture directly (no HUD, pointer or captions). */
    async record(clipName = name, { grab, quality = keep } = {}) {
      const file = path.join(ensure(dir), `${clipName}.mkv`);
      clip = { name: clipName, file, marks: [], take: await stage.begin(file, { keep: quality, canvas: grab === 'canvas' }) };
      log(`  ● ${clipName}`);
    },
    async cut() {
      if (!clip) return null;
      const c = clip;
      clip = null;
      const info = await stage.end();
      const marks = Object.fromEntries(c.marks.map(([k, t]) => [k, Math.max(0, Math.round((t - (stage.exact ? c.take.t0 : info.t0)) * 10) / 10000)]));
      const side = { clip: c.name, scene: name, width: W, height: H, fps: FPS, video: path.basename(c.file), audio: `${c.name}.wav`, marks, ...info };
      writeJson(c.file.replace(/\.mkv$/, '.json'), side);
      clips.push(side);
      log(`  ■ ${c.name}: ${info.seconds.toFixed(2)} s, ${info.frames} frames in ${info.wallSeconds.toFixed(0)} s${info.repeated ? `, ${info.repeated} ${stage.exact ? 'in which nothing moved' : 'repeated'}` : ''} → ${shown(c.file)}`);
      // In exact mode a picture like the one before means that the page stood still, never that one was missed.
      if (!stage.exact && (info.repeated > info.frames * 0.01 || Math.abs(info.sound.driftMs ?? 0) > 20)) log(`    not good enough to publish: ${((100 * info.repeated) / info.frames).toFixed(0)}% repeated pictures, the sound drifts by ${Math.round(info.sound.driftMs)} ms. The computer is busy; use --mode exact`);
      return side;
    },
    /** Remember this moment of the clip under a name. `in` and `out` are what the edit uses when it is told nothing else. */
    mark(label) { if (clip) clip.marks.push([label, stage.now]); },
    clips,

    // ───────────────────────────────────────────── the game
    /** Open an address of the game, e.g. '/?save=0&mission=c1m1&seed=11'. */
    async open(url) { await stage.open(url); await tick(); },
    /** Until the first screen stands. Off camera this takes as long as the loading; on camera it is part of the picture. */
    async ready(timeout = 600) {
      await s.until(() => window.__app !== undefined && window.__ready === true, { timeout, what: 'the game to be ready' });
      await s.prepare();
    },
    async prepare() {
      await frame.evaluate(`if (!window.__where) { ${WHERE}\n${CAMERA} }`);
      // The resolution must not give way because the recorder is slow.
      if (stage.exact) await frame.evaluate(() => { const e = window.__app.services.engine; e.setFrameRateHold(false); e.setFrameRateHold = () => undefined; });
    },
    /** Until a screen of the menus (or 'mission') is open. */
    async screen(id, timeout = 300) {
      await s.until((k) => window.__app?.state.screen.peek() === k && document.querySelector(`.ev-screen[data-screen="${k}"]:not([data-phase="leave"])`) !== null, { arg: id, timeout, what: `the screen ${id}` });
      await s.prepare();
    },
    eval: (fn, arg) => frame.evaluate(fn, arg),
    /** `fn(sim)` in the page. Reading only, please. */
    sim: (fn, arg) => frame.evaluate(`(${fn})(window.__game.sim, ${JSON.stringify(arg ?? null)})`),
    settings: (patch) => frame.evaluate((p) => window.__app.commands.updateSettings(p), patch),
    speed: (v) => frame.evaluate((k) => window.__app.commands.setSpeed(k), v),
    pause: (on = true) => frame.evaluate((k) => { if (window.__app.state.hud.peek().paused !== k) window.__app.commands.togglePause(); }, on),
    /**
     * Pretend that the graphics card is slower than it is, with "Hold frame rate" at work (exact mode; say so on the picture). `full`: milliseconds a picture
     * takes at the chosen resolution; `helps`: a smaller picture is quicker, in proportion to its pixels (else the processor is the slow part).
     */
    slowCard: ({ full = 30, helps = true } = {}) => frame.evaluate(([full, helps]) => {
      const e = window.__app.services.engine, took = () => (helps ? Math.max(1000 / 60, full * e.governor.scale ** 2) : full);
      window.__clock.frameTime = took;
      Object.defineProperty(e.statsOverlay.stats, 'gpuMs', { configurable: true, get: () => (helps ? full * e.governor.scale ** 2 : -1), set: () => undefined });
      delete e.setFrameRateHold; // see prepare()
      e.setFrameRateHold(true);
    }, [full, helps]),
    /** Let the built-in bot play: 'novice', 'competent', 'expert', or false. */
    bot: (level) => frame.evaluate((v) => window.__game.autoplay(v), level),
    /** Everything of the interface, on or off, with a fade. */
    async hud(on, fade = 0.35) {
      const from = await frame.evaluate(() => Number(document.getElementById('ui').style.opacity || 1));
      await s.over(fade, (k) => frame.evaluate((v) => { document.getElementById('ui').style.opacity = v >= 1 ? '' : String(v); }, from + ((on ? 1 : 0) - from) * k));
    },
    /** Pads where `kind` can be built and the pointer can reach, nearest to the middle of the screen first. */
    pads: (kind) => frame.evaluate((k) => {
      const { sim } = window.__game, { map } = sim.options, out = [];
      for (let cz = 0; cz < map.height; cz++) for (let cx = 0; cx < map.width; cx++) {
        if (!sim.canBuild(k, cx, cz).ok) continue;
        const p = window.__where({ cell: [cx, cz] });
        if (p && document.elementFromPoint(p.x, p.y) === document.getElementById('game')) out.push({ cell: [cx, cz], d: Math.hypot(p.x - innerWidth / 2, p.y - innerHeight / 2) });
      }
      return out.sort((a, b) => a.d - b.d).map((o) => ({ cell: o.cell }));
    }, kind),

    // ───────────────────────────────────────────── the hand
    /** Where something is on the screen: [x, y], 'css selector', { button: /text/ }, { text }, { cell }, { tower }, { enemy }, { world }. */
    async find(at) {
      if (Array.isArray(at)) return { x: at[0] <= 1 ? at[0] * W : at[0], y: at[1] <= 1 ? at[1] * H : at[1] };
      if (typeof at === 'string' || at.sel || at.button || at.text || at.role) {
        const view = frame.locator('.ev-root');
        let l = typeof at === 'string' || at.sel ? frame.locator(at.sel ?? at) : at.button ? view.getByRole('button', { name: at.button }) : at.role ? view.getByRole(at.role, { name: at.name }) : view.getByText(at.text);
        l = l.filter({ visible: true });
        l = at.last ? l.last() : l.nth(at.nth ?? 0);
        const b = await l.boundingBox({ timeout: 15_000 });
        if (!b) throw new Error(`not on the screen: ${JSON.stringify(at)}`);
        return { x: b.x + b.width * (at.fx ?? 0.5), y: b.y + b.height * (at.fy ?? 0.5) };
      }
      const p = await frame.evaluate((o) => window.__where(o), at);
      if (!p) throw new Error(`not on the screen: ${JSON.stringify(at)}`);
      return p;
    },
    /** Move the pointer there as a hand does: quick off, slow to arrive, on a slight arc. */
    async move(at, { dur, arc } = {}) {
      const { pointer } = stage;
      const from = { x: pointer.x, y: pointer.y };
      const moving = !Array.isArray(at) && typeof at === 'object' && (at.enemy !== undefined || at.tower !== undefined || at.cell !== undefined);
      let to = await s.find(at);
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      pointer.visible = true;
      if (dist < 1) return;
      const sec = dur ?? Math.min(1.25, 0.2 + 0.13 * Math.log2(1 + dist / (H * 0.02)));
      const bend = (arc ?? (dice() < 0.5 ? -1 : 1) * (0.04 + 0.05 * dice())) * dist;
      const nx = -(to.y - from.y) / dist, ny = (to.x - from.x) / dist;
      await s.over(sec, async (k) => {
        if (moving) to = await s.find(at).catch(() => to);
        // most of the way early, then homing in
        const t = 1 - (1 - k) ** 2.1, e = t * t * (3 - 2 * t);
        const b = Math.sin(Math.PI * e) * bend;
        pointer.x = from.x + (to.x - from.x) * e + nx * b;
        pointer.y = from.y + (to.y - from.y) * e + ny * b;
        await page.mouse.move(pointer.x, pointer.y);
      });
    },
    async down(button = 'left') { await page.mouse.down({ button }); stage.pointer.down = true; stage.pointer.clicks.push({ x: stage.pointer.x, y: stage.pointer.y }); },
    async up(button = 'left') { await page.mouse.up({ button }); stage.pointer.down = false; },
    async click(at, { button = 'left', settle = 0.14, hold = 0.09, ...how } = {}) {
      if (at !== undefined) await s.move(at, how);
      if (settle) await s.wait(settle);
      await s.down(button);
      await s.wait(hold);
      await s.up(button);
      await tick();
    },
    async drag(from, to, { button = 'left', dur = 0.9 } = {}) {
      await s.move(from);
      await s.wait(0.1);
      await s.down(button);
      await s.wait(0.08);
      await s.move(to, { dur, arc: 0.02 });
      await s.wait(0.08);
      await s.up(button);
      await tick();
    },
    async wheel(notches, { sec = 0.5 } = {}) { const n = Math.abs(notches); for (let i = 0; i < n; i++) { await page.mouse.wheel(0, Math.sign(notches) * 100); await s.wait(sec / n); } },
    /** Show or hide the drawn pointer; `scale` makes it bigger (short videos). */
    showPointer(on, scale) { stage.pointer.visible = on; if (scale) stage.pointer.scale = scale; },
    /** Put the pointer somewhere without showing the way. */
    async placePointer(at) { const p = await s.find(at); Object.assign(stage.pointer, p); await page.mouse.move(p.x, p.y); },
    /** Press a key ('1', 'Space', 'u', 'Escape'), or hold it for `hold` seconds. */
    async key(k, { hold = 0.07 } = {}) {
      await page.evaluate(() => { const g = document.getElementById('rec-game'); if (document.activeElement !== g) g.focus(); });
      await page.keyboard.down(k);
      await s.wait(hold);
      await page.keyboard.up(k);
      await tick();
    },
    async type(text, { perSecond = 14 } = {}) { for (const c of text) { await page.keyboard.type(c); await s.wait((0.6 + 0.8 * dice()) / perSecond); } },

    // ───────────────────────────────────────────── the camera
    camera: {
      /** One glide: { at, distance, yaw, pitch, fov }. */
      to: (key, sec = 3, o = {}) => s.camera.path([{ t: sec, ...key }], { ease: 'smooth', ...o }),
      /** Through several keys: [{ t, at, distance, yaw, pitch, fov }, …]. Resolves when the last is reached. */
      async path(keys, o) { await frame.evaluate(([k, p]) => window.__cam.path(k, p), [keys, o ?? {}]); do await tick(); while (await frame.evaluate(() => window.__cam.busy)); },
      /** Put it there at once. */
      set: (key) => frame.evaluate((k) => window.__cam.path([{ t: 0, ...k }], {}), key),
      /** Keeps going until another move or release(). `at` may be something that moves: { enemy: 'any' }, { core: 0 }. */
      orbit: (o) => frame.evaluate((k) => window.__cam.orbit(k), o ?? {}),
      follow: (at, o = {}) => frame.evaluate((k) => window.__cam.orbit(k), { at, speed: 0, ...o }),
      release: () => frame.evaluate(() => window.__cam.release()),
      state: () => frame.evaluate(() => window.__cam.current()),
    },

    // ───────────────────────────────────────────── words on the picture (page/overlay.js)
    async card(kind, o, sec) {
      const id = `card${cardId++}`;
      await page.evaluate(([id, kind, o, sec]) => window.__overlay.add(id, kind, o, sec), [id, kind, o, sec ?? null]);
      return { drop: () => page.evaluate((i) => window.__overlay.drop(i), id) };
    },
    title: (o, sec = 4) => s.card('title', o, sec),
    lower: (o, sec = 5) => s.card('lower', o, sec),
    caption: (text, sec = 4, o = {}) => s.card('caption', { text, ...o }, sec),
    punch: (text, sec = 2.5, o = {}) => s.card('punch', { text, ...o }, sec),
    keyHint: (keys, label, sec = 3, o = {}) => s.card('key', { keys, label, ...o }, sec),
  };
  s.finish = async () => { if (clip) await s.cut(); };
  return s;
}
