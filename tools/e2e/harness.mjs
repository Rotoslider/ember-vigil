/**
 * What the end-to-end journeys stand on: a private build and game server, Chrome on the real GPU, and a `Journey`
 * object that runs named steps, takes a screenshot after each, and collects everything the browser complains about.
 */
import { copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, unlinkSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from '../browser.mjs';
import { FAKE_KEY, startProviders } from './providers.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
/** A DHCP renewal on the host aborts every in-flight request, even to localhost: not the game's fault (see shot.mjs). */
const isNetworkChange = (text) => text.includes('ERR_NETWORK_CHANGED') || text.includes('ERR_NETWORK_IO_SUSPENDED');

/**
 * Puts what is in `pub` into the build without copying it: the models are 130 MB and do not change. Elsewhere than on Windows each entry is a
 * symbolic link. On Windows that needs administrator rights or Developer Mode, so there the folders are made anew and every file is a
 * hard link, which needs no rights; a file that cannot be linked (another drive, a drive without links) is copied. The build then holds
 * nothing that points at a folder of the project, so whatever empties it, in whatever way, cannot reach the originals.
 * `platform` and `link` are for the tests.
 */
export function placePublic(pub, outDir, platform = process.platform, link = linkSync) {
  const mirror = (from, to) => {
    if (statSync(from).isDirectory()) {
      mkdirSync(to, { recursive: true });
      for (const name of readdirSync(from)) mirror(path.join(from, name), path.join(to, name));
    } else if (!existsSync(to)) {
      try { link(from, to); } catch { copyFileSync(from, to); }
    }
  };
  for (const name of readdirSync(pub)) {
    const to = path.join(outDir, name);
    if (platform === 'win32') mirror(path.join(pub, name), to);
    else if (!existsSync(to)) symlinkSync(path.join(pub, name), to);
  }
}

/** The production build, somewhere private, so that edits made during a run cannot change the game under test. */
export async function buildGame(outDir) {
  const { build } = await import('vite');
  // Links of an earlier run go first, as links: the build empties the folder, and must not be led through one of them.
  if (existsSync(outDir)) for (const name of readdirSync(outDir)) if (lstatSync(path.join(outDir, name)).isSymbolicLink()) unlinkSync(path.join(outDir, name));
  await build({ root: ROOT, logLevel: 'error', build: { outDir, emptyOutDir: true, copyPublicDir: false, reportCompressedSize: false } });
  placePublic(path.join(ROOT, 'public'), outDir);
}

/**
 * A game server of our own on a free port with an empty store. `ai: false` = language model, speech and hearing off.
 * `clone: true` = as in a fresh clone: nothing of this computer's config/ai.local.json, environment or voice cache.
 * `standIn` = address of a stand-in (providers.mjs) that speaks and hears, whatever this computer has.
 * `crew` = a crew file (docs/CREW.md). Without it the cast plays, whatever crew this computer has: the journeys look for the cast.
 * The server's `llm` says whether it has a language model.
 */
export async function startServer({ dist, dataDir, ai = false, port = 0, llm = ai, tts = ai, stt = ai, clone = false, standIn = null, crew = null }) {
  const { createGameServer, loadConfig } = await import('../../server/index.ts');
  const neutral = path.join(dataDir, 'config');
  if (clone) {
    mkdirSync(neutral, { recursive: true });
    for (const f of ['ai.config.json', 'voice-takes.json']) copyFileSync(path.join(ROOT, 'config', f), path.join(neutral, f)); // what git has
  }
  const cfg = clone ? loadConfig({ EV_DATA_DIR: dataDir }, neutral) : loadConfig({ ...process.env, EV_DATA_DIR: dataDir });
  cfg.server = { host: '127.0.0.1', port };
  cfg.distDir = dist;
  cfg.crew = crew ? (await import('../../server/config.ts')).loadCrew(crew) : undefined;
  if (!llm) cfg.llm.baseUrl = '';
  if (!tts) cfg.tts.baseUrl = '';
  if (!stt) cfg.stt.url = '';
  if (standIn) {
    const { DEFAULT_CONFIG } = await import('../../server/config.ts');
    const cast = Object.fromEntries(Object.entries({ vesta: 'amber', rook: 'birch', atlas: 'cedar', cantor: 'dune', system: 'elm' }).map(([who, voice]) => [who, { voice, engine: 'plain' }]));
    cfg.tts = { ...DEFAULT_CONFIG.tts, provider: 'custom', baseUrl: `${standIn}/v1`, model: 'stand-in-tts', apiKey: FAKE_KEY, voices: cast };
    cfg.stt = { ...DEFAULT_CONFIG.stt, provider: 'custom', url: `${standIn}/v1`, model: 'whisper-stand-in', apiKey: FAKE_KEY };
    cfg.locked = cfg.locked.filter((l) => l.field.startsWith('llm.'));
  }
  mkdirSync(dataDir, { recursive: true });
  return Object.assign(await createGameServer(cfg), { llm: cfg.llm.baseUrl !== '' && cfg.llm.provider !== 'off' });
}

/**
 * A language model that somebody meant to configure and that comes to nothing: what is wrong, or null. Without this a typing error in the
 * file would look like a computer without a model, and the steps that need one would be skipped instead of failing.
 */
export async function modelFault({ env = process.env, configDir = path.join(ROOT, 'config') } = {}) {
  const { DEFAULT_CONFIG, loadConfig } = await import('../../server/config.ts');
  if (loadConfig(env, configDir).llm.baseUrl || env.EV_LLM_URL !== undefined) return null; // there is one, or it is switched off by name
  const unused = ['EV_LLM_KEY', 'EV_LLM_MODEL'].find((name) => env[name]?.trim());
  if (unused) return `${unused} is set, but no address: set EV_LLM_URL too, or name a provider in config/ai.local.json`;
  const file = 'config/ai.local.json';
  let text;
  try { text = readFileSync(path.join(configDir, 'ai.local.json'), 'utf8'); } catch (e) { return e.code === 'ENOENT' ? null : `${file} cannot be read (${e.code})`; }
  let own;
  try { own = JSON.parse(text); } catch { return `${file} is not valid JSON`; } // the parser would quote the text, which may hold a key
  const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!isObject(own)) return `${file} does not hold a JSON object`;
  const strange = Object.keys(own).find((k) => !k.startsWith('_') && !(k in DEFAULT_CONFIG));
  if (strange) return `${file} has a section "${strange}", which the game does not know`;
  if (own.llm === undefined) return null;
  if (!isObject(own.llm)) return `"llm" in ${file} is not a JSON object`;
  if (own.llm.provider === 'off') return null;
  const said = Object.keys(own.llm).filter((k) => !k.startsWith('_') && own.llm[k] !== DEFAULT_CONFIG.llm[k]);
  return said.length ? `"llm" in ${file} (${said.join(', ')}) gives no address: check the spelling of "provider" and "baseUrl", or say "provider": "off"` : null;
}

/** Chrome, or Edge where there is no Chrome (tools/browser.mjs). */
export function launchChrome(headed = false) {
  return launchBrowser({
    headless: !headed,
    args: [
      '--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
      '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', // a microphone that beeps
    ],
  });
}

/** Helpers that live in the page. They read; anything that acts goes through the real mouse and keyboard. */
function pageHelpers() {
  const eng = () => window.__app.services.engine;
  const project = (x, y, z) => {
    const cam = eng().camera;
    const v = cam.position.clone().set(x, y, z).project(cam);
    const r = eng().canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, front: v.z < 1 };
  };
  /** Can the pointer reach the battlefield there, or is a panel in the way? */
  const free = (p) => p.front && p.x > 4 && p.y > 4 && p.x < innerWidth - 4 && p.y < innerHeight - 4 && document.elementFromPoint(p.x, p.y) === eng().canvas;
  const cellPoint = (cx, cz) => {
    const x = (cx + 0.5) * 4, z = (cz + 0.5) * 4;
    return project(x, window.__game.world.heightAt(x, z), z);
  };
  window.__e2e = {
    project, free, cellPoint,
    /** Cells of the given legend characters the pointer can reach now, nearest to the centre first. */
    cells(chars, kind) {
      const { sim } = window.__game;
      const { map } = sim.options;
      const out = [];
      for (let cz = 0; cz < map.height; cz++) for (let cx = 0; cx < map.width; cx++) {
        if (!chars.includes(map.cells[cz][cx]) || (kind && !sim.canBuild(kind, cx, cz).ok)) continue;
        const p = cellPoint(cx, cz);
        if (free(p)) out.push({ cx, cz, ...p });
      }
      return out.sort((a, b) => Math.hypot(a.x - innerWidth / 2, a.y - innerHeight / 2) - Math.hypot(b.x - innerWidth / 2, b.y - innerHeight / 2));
    },
    hud: () => window.__app.state.hud.peek(),
    /** Every number the HUD shows that is not a number. */
    badText() {
      const text = document.querySelector('.ev-root')?.innerText ?? '';
      return (text.match(/.*(NaN|undefined|Infinity|\[object).*/g) ?? []).slice(0, 5);
    },
    frames: [],
  };
  addEventListener('click', (e) => { if (e.detail) window.__e2e.click = { x: e.clientX, y: e.clientY, t: performance.now() }; }, true);
  // Listen to whatever goes to the speakers.
  let ear = null;
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode && to.context instanceof AudioContext && !ear) {
      ear = to.context.createAnalyser();
      ear.fftSize = 32768;
      connect.call(ear, to);
    }
    return connect.call(this, ear && to === ear.context.destination ? ear : to, ...rest);
  };
  /** Loudness (RMS) and peak of the last 0.7 s. */
  window.__e2e.loudness = () => {
    if (!ear) return { rms: 0, peak: 0 };
    const b = new Float32Array(ear.fftSize);
    ear.getFloatTimeDomainData(b);
    let sum = 0, peak = 0;
    for (const v of b) { sum += v * v; peak = Math.max(peak, Math.abs(v)); }
    return { rms: Math.sqrt(sum / b.length), peak };
  };
  let last = 0;
  const tick = (t) => {
    if (last) { const f = window.__e2e.frames; f.push(t - last); if (f.length > 20000) f.splice(0, 10000); }
    last = t;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export class StepFailed extends Error {}

export class Journey {
  constructor(name, env) {
    this.name = name;
    this.env = env; // { browser, dist, out, verbose, clone, missions }
    this.dir = path.join(env.out, name);
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); // on Windows a scanner may hold a file of the last run for a moment
    mkdirSync(this.dir, { recursive: true });
    this.steps = [];
    this.problems = [];
    this.requests = [];
    /** Patterns of problems this journey provokes on purpose. */
    this.expected = [
      /404.*\/api\/store\//, // a new profile: nothing saved yet
      /50[234].*\/api\/(chat|tts|stt)/, // a mind that is slow or away: the game has an answer of its own
    ];
    this.servers = [];
    this.provider = null;
    this.contexts = [];
    this.notes = [];
    this.n = 0;
  }

  // ─────────────────────────────────────────────── set-up
  /**
   * A game server without AI services. `llm: true` adds the language model that this computer has configured, if any (see `llm` of the
   * result); `voices: true` adds speech and hearing by a stand-in on localhost, the same on every computer.
   */
  async server({ voices = false, ...opts } = {}) {
    const dataDir = opts.dataDir ?? await mkdtemp(path.join(this.dir, 'store-'));
    if (voices) this.provider ??= await startProviders({ pace: 15 });
    const s = await startServer({ dist: this.env.dist, dataDir, clone: this.env.clone, standIn: voices ? this.provider.address : null, ...opts });
    s.dataDir = dataDir;
    this.servers.push(s);
    return s;
  }

  /** A fresh browser profile. Open pages in it with `goto`. */
  async browser({ width = 1920, height = 1080, scripts = [] } = {}) {
    const context = await this.env.browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, permissions: ['microphone'] });
    this.contexts.push(context);
    await context.addInitScript(pageHelpers);
    for (const script of scripts) await context.addInitScript(script);
    const page = await context.newPage();
    this.netChanged = 0;
    const problem = (kind, text) => {
      if (isNetworkChange(text)) { this.netChanged++; return; }
      this.problems.push({ kind, text: text.slice(0, 900), step: this.current ?? 'start' });
      if (this.env.verbose) console.log(`      [${kind}] ${text.slice(0, 400)}`);
    };
    page.on('console', (m) => {
      if (m.type() === 'error') problem('console', `${m.text()} ${m.location().url ?? ''}`);
      else if (m.type() === 'warning' && this.env.verbose) console.log(`      [warning] ${m.text().slice(0, 300)}`);
    });
    page.on('pageerror', (e) => problem('page error', String(e.stack ?? e)));
    page.on('crash', () => problem('crash', 'the page crashed'));
    const sent = new WeakMap();
    page.on('request', (r) => {
      const entry = { url: r.url(), method: r.method(), t: Date.now(), body: r.url().includes('/api/') ? r.postData()?.slice(0, r.url().endsWith('/api/chat') ? undefined : 2000) : undefined };
      sent.set(r, entry);
      this.requests.push(entry);
    });
    page.on('response', (r) => {
      const entry = sent.get(r.request());
      if (!entry) return;
      entry.status = r.status();
      entry.took = Date.now() - entry.t;
      if (entry.url.endsWith('/api/chat')) entry.answer = r.json().catch(() => null);
    });
    page.on('requestfailed', (r) => {
      const why = r.failure()?.errorText ?? '';
      const entry = sent.get(r);
      if (entry) { entry.failed = why; entry.took = Date.now() - entry.t; }
      if (why.includes('ERR_ABORTED')) return; // the game cancels calls it no longer needs
      problem('request', `${r.method()} ${r.url()} ${why}`);
    });
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().includes('/api/')) problem('request', `${r.status()} ${r.url()}`); });
    page.setDefaultTimeout(45_000);
    this.page = page;
    return page;
  }

  /** Load a page of the game and wait for its first screen; loads again when the host's network changed meanwhile. */
  async goto(url, { ready = 180_000 } = {}) {
    for (let attempt = 0; ; attempt++) {
      this.netChanged = 0;
      await this.page.goto(url, { waitUntil: 'load', timeout: 60_000 }).catch((e) => { if (!isNetworkChange(String(e))) throw e; this.netChanged++; });
      const until = Date.now() + ready;
      while (Date.now() < until && !(this.netChanged && attempt < 3)) {
        if (await this.page.evaluate(() => window.__app !== undefined && window.__ready === true).catch(() => false)) return;
        await sleep(200);
      }
      if (!this.netChanged || attempt >= 3) throw new Error(`the game was not ready after ${ready / 1000} s`);
      await sleep(1500);
    }
  }

  // ─────────────────────────────────────────────── steps
  /**
   * Run one step. A failed step ends the journey when `must` is set (the rest would make no sense). `skip`: why it cannot be checked
   * here, if so; it is then listed as skipped, neither passed nor failed, and the journey goes on.
   */
  async step(name, fn, { must = false, shot = true, skip = null } = {}) {
    this.current = name;
    const n = String(++this.n).padStart(2, '0');
    if (skip) {
      this.steps.push({ n, name, ok: null, skipped: skip, error: null, detail: '', sec: 0 });
      console.log(` skip  ${n} ${name}  (${skip})`);
      return;
    }
    const t0 = Date.now();
    let error = null;
    let detail = '';
    try { detail = (await fn()) ?? ''; } catch (e) { error = String(e.message ?? e).split('\n').slice(0, 3).join(' ').slice(0, 500); }
    const file = path.join(this.dir, `${n}-${slug(name)}.jpg`);
    if (shot && this.page && !this.page.isClosed()) {
      await this.page.screenshot({ path: file, type: 'jpeg', quality: 82, timeout: 60_000 }).catch((e) => { error ??= `no screenshot: ${String(e.message).split('\n')[0]}`; });
    }
    const sec = (Date.now() - t0) / 1000;
    this.steps.push({ n, name, ok: !error, error, detail: String(detail), sec });
    console.log(`  ${error ? 'FAIL' : ' ok '} ${n} ${name}${detail ? `  (${detail})` : ''}  ${sec.toFixed(1)} s${error ? `\n       ${error}` : ''}`);
    if (error && must) throw new StepFailed(name);
  }

  note(text) { this.notes.push(text); console.log(`       note: ${text}`); }

  /** Poll until `fn` gives something truthy. */
  async until(what, fn, { timeout = 15_000, every = 150 } = {}) {
    const end = Date.now() + timeout;
    let last;
    for (;;) {
      try { last = await fn(); } catch (e) { last = String(e.message ?? e).split('\n')[0]; if (Date.now() > end) break; await sleep(every); continue; }
      if (last) return last;
      if (Date.now() > end) break;
      await sleep(every);
    }
    throw new Error(`waited ${timeout / 1000} s for: ${what}${last ? ` (${String(last).slice(0, 200)})` : ''}`);
  }

  check(cond, what) { if (!cond) throw new Error(what); }

  // ─────────────────────────────────────────────── what a player sees and does
  /** The visible screen (not the one fading out). */
  get view() { return this.page.locator('.ev-screen:not([data-phase="leave"])'); }
  button(name, root = this.view) { return root.getByRole('button', { name }).first(); }
  hud() { return this.page.evaluate(() => window.__e2e.hud()); }
  sim(fn, arg) { return this.page.evaluate(`(${fn})(window.__game.sim, ${JSON.stringify(arg ?? null)})`); }
  key(k) { return this.page.keyboard.press(k); }

  onScreen(name, timeout = 15_000) {
    return this.until(`screen "${name}"`, async () => (await this.view.first().getAttribute('data-screen')) === name && (await this.page.evaluate(() => window.__app.state.screen.peek())) === name, { timeout });
  }
  sees(text, { timeout = 10_000, root } = {}) {
    const where = root ?? this.page.locator('.ev-root');
    return where.getByText(text).filter({ visible: true }).first().waitFor({ state: 'visible', timeout }).catch(() => { throw new Error(`"${text}" is not on the screen`); });
  }
  /**
   * Click a button of the current screen by its label. The game drops the second half of a double click when the first half opened the
   * screen (isStrayPress in src/ui/lib/nav.ts: 500 ms, 24 px), and "Launch mission" sits where "Open briefing" was. On an idle computer
   * this script is that fast, so a second press on the same spot waits as long as a hand would.
   */
  async press(name, root) {
    const button = this.button(name, root);
    const last = await this.page.evaluate(() => { const c = window.__e2e?.click; return c ? { ...c, ago: performance.now() - c.t } : null; });
    if (last && last.ago < 600) {
      const b = await button.boundingBox();
      if (b && last.x > b.x - 30 && last.x < b.x + b.width + 30 && last.y > b.y - 30 && last.y < b.y + b.height + 30) await sleep(600 - last.ago);
    }
    await button.click();
  }
  /** Wait until the battle is on the screen (loading, compiling and the intro glide included). */
  async inMission(timeout = 200_000) {
    await this.onScreen('mission', timeout);
    await this.view.locator('.ev-h-build__panel').waitFor({ state: 'visible' });
  }
  /** Launch from the pause menu's point of view: leave the battle for the title. */
  async abandon() {
    await this.key('Escape');
    if (!(await this.page.evaluate(() => window.__app.state.pauseMenu.peek()))) await this.key('Escape'); // the first one closed something
    await this.page.getByRole('button', { name: /Abandon mission/ }).click();
    await this.page.getByRole('button', { name: /^Abandon$/ }).click();
    await this.onScreen('title');
  }
  /** Settled camera: two readings in a row that agree. */
  async cameraAtRest(timeout = 8000) {
    let last = '';
    await this.until('the camera to settle', async () => {
      const now = await this.page.evaluate(() => window.__app.services.engine.camera.position.toArray().map((v) => v.toFixed(1)).join());
      const same = now === last;
      last = now;
      return same;
    }, { timeout, every: 350 });
  }
  camera() {
    return this.page.evaluate(() => {
      const { camera, cameraRig } = window.__app.services.engine;
      const p = camera.position, t = cameraRig.target;
      return { tx: t.x, tz: t.z, yaw: Math.atan2(p.x - t.x, p.z - t.z), dist: Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z) };
    });
  }
  async cells(chars, kind) { return this.page.evaluate(([c, k]) => window.__e2e.cells(c, k), [chars, kind ?? null]); }
  /** Point at a cell the way a hand does: arrive, then a small move. */
  async pointAt(c) {
    await this.page.mouse.move(c.x - 6, c.y - 3);
    await this.page.mouse.move(c.x, c.y, { steps: 3 });
    await sleep(120);
  }
  bot(on = true) { return this.page.evaluate((v) => window.__game.autoplay(v), on); }

  /**
   * Watch a battle to its end. Fails when the game stops making progress: no change of wave, hostiles or
   * countdown for `stall` seconds.
   */
  async playOut({ timeout = 900_000, stall = 60_000, onTick } = {}) {
    const t0 = Date.now();
    let sign = '';
    let moved = Date.now();
    let seen = null;
    for (;;) {
      const s = await this.page.evaluate(() => {
        const g = window.__game?.sim.state;
        const w = window.__e2e.hud().wave;
        return { screen: window.__app.state.screen.peek(), outcome: g?.outcome, wave: w.index, total: w.total, left: w.enemiesRemaining, alive: w.enemiesAlive, countdown: Math.ceil(w.countdown), time: g?.time ?? 0, hp: Math.round(g?.enemies.reduce((n, e) => n + e.hp, 0) ?? 0), bad: window.__e2e.badText() };
      });
      if (s.bad.length) throw new Error(`the screen shows "${s.bad[0]}" in wave ${s.wave}`);
      if (s.screen === 'debrief') return seen;
      seen = s;
      if (onTick) await onTick(s);
      const now = `${s.wave}/${s.left}/${s.alive}/${s.countdown}/${s.hp}/${s.outcome}`;
      if (now !== sign) { sign = now; moved = Date.now(); }
      if (Date.now() - moved > stall) throw new Error(`stalled in wave ${s.wave} of ${s.total}: ${s.left} hostiles left (${s.alive} on the field), mission time ${s.time.toFixed(0)} s`);
      if (Date.now() - t0 > timeout) throw new Error(`not over after ${timeout / 1000} s: wave ${s.wave} of ${s.total}, ${s.left} hostiles left`);
      await sleep(500);
    }
  }

  /** Frame times since the last call, in ms. */
  async frameTimes() {
    const f = await this.page.evaluate(() => window.__e2e.frames.splice(0));
    f.sort((a, b) => a - b);
    const at = (q) => (f.length ? f[Math.min(f.length - 1, Math.floor(q * f.length))] : NaN);
    return { n: f.length, median: at(0.5), p95: at(0.95), max: at(1) };
  }

  /** Problems so far that nobody announced. */
  unexpected() { return this.problems.filter((p) => !this.expected.some((re) => re.test(p.text))); }

  async finish() {
    const bad = this.unexpected();
    if (bad.length) {
      const by = new Map();
      for (const p of bad) { const k = `${p.kind}: ${p.text.split('\n')[0].slice(0, 260)}`; by.set(k, { n: (by.get(k)?.n ?? 0) + 1, step: by.get(k)?.step ?? p.step }); }
      const list = [...by].map(([k, v]) => `${k}${v.n > 1 ? ` (×${v.n})` : ''} [during "${v.step}"]`);
      this.steps.push({ n: '--', name: 'nothing in the console', ok: false, error: list.join('\n       '), detail: '', sec: 0 });
      console.log(`  FAIL -- nothing in the console\n       ${list.join('\n       ')}`);
    } else {
      this.steps.push({ n: '--', name: 'nothing in the console', ok: true, error: null, detail: '', sec: 0 });
    }
    for (const c of this.contexts) await c.close().catch(() => undefined);
    for (const s of this.servers) await s.close().catch(() => undefined);
    await this.provider?.close();
  }
}
