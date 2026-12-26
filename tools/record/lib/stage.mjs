/**
 * The stage: a game server of its own, headless Chrome, the page around the game (page/host.js), and the clock. `mode`:
 *   exact   time moves 1/60 s per picture, however long a picture takes (page/clock.js)
 *   live    the game runs in real time and is filmed as it goes
 */
import { chromium } from 'playwright';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { register } from 'tsx/esm/api';
import { createReceiver } from './receiver.mjs';
import { FPS, HERE, ROOT, WORK, ensure, sleep } from './util.mjs';

const pageScript = (name) => readFileSync(path.join(HERE, 'page', name), 'utf8');
const FONTS = [['chakra-petch', 'Chakra Petch', [500, 600, 700]], ['barlow', 'Barlow', [400, 500, 600]], ['barlow', 'Barlow', [400], 'italic'], ['barlow-semi-condensed', 'Barlow Semi Condensed', [500, 600]], ['jetbrains-mono', 'JetBrains Mono', [500, 700]]];
/** The game's own typefaces as a style sheet that needs no server. */
export const fontCss = () => FONTS.flatMap(([dir, name, weights, style = 'normal']) => weights.map((w) => {
  const data = readFileSync(path.join(ROOT, 'node_modules/@fontsource', dir, 'files', `${dir}-latin-${w}-${style}.woff2`)).toString('base64');
  return `@font-face{font-family:'${name}';font-weight:${w};font-style:${style};src:url(data:font/woff2;base64,${data}) format('woff2')}`;
})).join('\n');

/**
 * The game, built from the sources as they are now, and a server for it that shares nothing with the owner's.
 *   ai: 'none'    as in a fresh copy: no service, no address of this computer anywhere (use this to film the settings)
 *       'voices'  the voice service of this computer, no language model
 *       'full'    everything this computer has
 */
export async function startGame({ ai = 'voices', build = true, port = Number(process.env.EV_PORT ?? 8811), dataDir = process.env.EV_DATA_DIR, fresh = true } = {}) {
  register(); // the game server is TypeScript
  const { buildGame, startServer } = await import('../../e2e/harness.mjs');
  const dist = path.resolve(process.env.EV_DIST ?? path.join(WORK, 'dist')); // a private build, when several productions run
  if (build || !existsSync(path.join(dist, 'index.html'))) await buildGame(dist);
  const data = path.resolve(dataDir ?? path.join(WORK, `server-${ai}`));
  if (path.resolve(ROOT, 'data') === data) throw new Error('EV_DATA_DIR must not be the project\'s own data folder');
  if (fresh) { rmSync(path.join(data, 'store'), { recursive: true, force: true }); rmSync(path.join(data, 'services.json'), { force: true }); }
  ensure(data);
  // Spoken lines are a cache. Copied, not linked: a new line must not end up in the owner's folder.
  const cache = path.join(ROOT, 'data/cache');
  if (ai !== 'none' && existsSync(cache)) cpSync(cache, path.join(data, 'cache'), { recursive: true, force: false, errorOnExist: false });
  else ensure(path.join(data, 'cache'));
  return startServer({ dist, dataDir: data, port, clone: ai === 'none', llm: ai === 'full', stt: ai === 'full', tts: ai !== 'none' })
    .catch((e) => { throw e.code === 'EADDRINUSE' ? new Error(`port ${port} is in use: another recording runs, or choose one with --port`) : e; });
}

export async function openStage({ base, size: [W, H], mode = 'exact', seed = 1, maxMinutes = 30, realLatency = true, initScripts = [], verbose = false }) {
  const exact = mode === 'exact';
  // The browser's profile, and in it the ring of pictures, live in memory where the system offers that.
  const profile = mkdtempSync(path.join(existsSync('/dev/shm') ? '/dev/shm' : os.tmpdir(), 'ev-record-'));
  const sweep = () => rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.once('exit', sweep);
  const receiver = await createReceiver({ profile, W, H });
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: true, viewport: { width: W, height: H + 16 }, deviceScaleFactor: 1, permissions: ['microphone'],
    args: ['--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--auto-accept-this-tab-capture', '--hide-scrollbars'],
  });
  await context.addInitScript(`window.__recConfig = ${JSON.stringify({ seed, maxMinutes, realLatency })};`);
  await context.addInitScript(exact ? pageScript('clock.js') : pageScript('tap.js'));
  // The game may only be left when the script says so.
  await context.addInitScript("window.addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true);");
  for (const s of initScripts) await context.addInitScript(s);
  const page = context.pages()[0] ?? await context.newPage();
  const problems = [];
  const note = (text) => { if (/ERR_NETWORK_CHANGED|status of (404|50\d)/.test(text)) return; problems.push(text.slice(0, 400)); console.error(`[page] ${text.slice(0, 400)}`); };
  page.on('console', (m) => { if (m.type() === 'error') note(m.text()); else if (verbose) console.log(`[page] ${m.text()}`); });
  page.on('pageerror', (e) => note(String(e.stack ?? e)));
  page.on('dialog', (d) => void d.accept().catch(() => undefined));
  if (exact) {
    // Stops the browser's own clock of CSS animations and transitions, here and in every page opened later; page/clock.js moves them.
    const devtools = await context.newCDPSession(page);
    await devtools.send('Animation.enable');
    await devtools.send('Animation.setPlaybackRate', { playbackRate: 0 });
  }
  // Any page of the server will do: everything on it is replaced.
  await page.goto(new URL('/api/status', base).href);
  await page.evaluate(`window.__recFonts = ${JSON.stringify(fontCss())};`);
  await page.evaluate(pageScript('overlay.js'));
  await page.evaluate(pageScript('host.js'));
  await page.evaluate((o) => window.__rec.init(o), { W, H, sink: receiver.url });
  const frame = await (await page.$('#rec-game')).contentFrame();

  const stage = {
    page, frame, W, H, exact, base, problems, receiver,
    /** Milliseconds on the clock of the recording. */
    now: 0,
    n: 0,
    take: null,
    /** Bigger steps off camera, see scene.fast(). */
    stride: 1,
    pointer: { x: W / 2, y: H / 2, down: false, visible: false, scale: 1, clicks: [] },

    async open(url) { await page.evaluate((u) => window.__rec.open(u), new URL(url, base).href); },

    /** One picture. */
    async tick() {
      const p = { ...this.pointer };
      this.pointer.clicks = [];
      let r;
      if (exact) {
        const n = (this.n = (this.n % 131070) + 1);
        const file = this.take ? this.take.frames : null;
        const canvas = this.take?.canvas;
        r = await page.evaluate(([n, dt, file, p, canvas]) => (canvas ? window.__rec.stepCanvas(n, dt, file) : window.__rec.step(n, dt, file, p)), [n, (1000 / FPS) * (this.take ? 1 : this.stride), file, p, canvas]);
        if (this.take) { if (file === 0) this.take.t0 = r.t; this.take.frames++; }
      } else r = await page.evaluate((p) => window.__rec.liveTick(p), p);
      this.now = r.t;
      if (r.problems.length) throw new Error(r.problems.join('; '));
      return r.t;
    },

    async begin(file, { keep = 'high', canvas = false } = {}) {
      if (this.take) throw new Error('already recording');
      if (canvas && !exact) throw new Error('grab: "canvas" needs the exact mode');
      const t = receiver.begin(file, { W, H, keep, rgba: canvas });
      this.take = { file, frames: 0, t0: this.now, began: Date.now(), canvas, r: t };
      if (!exact) await page.evaluate(() => window.__rec.startLive());
      else if (!canvas) await page.evaluate(() => window.__rec.startExact());
      return this.take;
    },

    /** Ends the clip; resolves with what is known about it. */
    async end() {
      const { take } = this;
      this.take = null;
      const wall = (Date.now() - take.began) / 1000;
      const wav = take.file.replace(/\.\w+$/, '.wav');
      if (exact) {
        for (let i = 0; i < 12; i++) await this.tick(); // the last sounds are still being gathered
        const end = await page.evaluate(() => window.__rec.flush());
        if (end.problems.length) throw new Error(end.problems.join('; '));
        const r = receiver.end();
        await r.close();
        const from = Math.round((take.t0 / 1000) * 48000);
        const sound = r.wav(wav, from, Math.round((take.frames / FPS) * 48000));
        return { mode, frames: take.frames, seconds: take.frames / FPS, t0: take.t0, wallSeconds: wall, framesPerWallSecond: take.frames / wall, repeated: r.same.length, repeatedAt: r.same.slice(0, 200), nudges: end.nudges, undersized: end.small, sound };
      }
      const live = await page.evaluate(() => window.__rec.stopLive());
      await sleep(100);
      const r = receiver.end();
      await r.close();
      const frames = r.slot + 1;
      // Sample c of the sound belongs to the picture whose time is t: the median over all frames, and the drift across the clip.
      const pairs = live.pairs.filter(([t]) => t >= r.t0 - 500 && t <= r.times.at(-1) + 500).map(([t, c]) => c - t / 1000);
      const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
      const k = mid(pairs), third = Math.max(1, Math.floor(pairs.length / 3));
      const sound = r.wav(wav, Math.round((r.t0 / 1000 + k) * live.rate) , Math.round((frames / FPS) * live.rate), live.rate);
      const gaps = r.times.slice(1).map((t, i) => t - r.times[i]);
      const at = (q) => [...gaps].sort((a, b) => a - b)[Math.floor(q * (gaps.length - 1))];
      const painted = live.stamps.filter(([, t]) => t >= r.t0 && t <= r.times.at(-1)).length;
      return {
        mode, frames, seconds: frames / FPS, t0: r.t0, wallSeconds: wall, undersized: live.small, captured: r.times.length, painted, repeated: r.repeats.length, repeatedAt: r.repeats.slice(0, 200),
        capturedPerSecond: (r.times.length - 1) / ((r.times.at(-1) - r.t0) / 1000), frameMs: { p5: at(0.05), median: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) },
        sound: { ...sound, driftMs: (mid(pairs.slice(-third)) - mid(pairs.slice(0, third))) * 1000 },
      };
    },

    async close() {
      await context.close().catch(() => undefined);
      await receiver.close();
      process.off('exit', sweep);
      sweep();
    },
  };
  return stage;
}
