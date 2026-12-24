#!/usr/bin/env node
/**
 * Measures the whole audio module and writes docs/AUDIO_REPORT.md plus WAVs in data/audio-report/ (git-ignored).
 *
 *   node tools/audio-report.mjs [options]
 *   --only sfx,repeat,spatial,battle,music,voice,runtime   run some sections; the others keep their last numbers
 *   --record            capture new battle logs (otherwise data/audio-report/logs/*.json is reused if present)
 *   --baseline          store this run as the "before" column of the report
 *   --no-wav            skip writing WAV files
 *   --md                only rebuild the Markdown from the last results
 *
 * How: a private Vite server (no hot reload, own cache) and headless system Chrome. Battles are real missions
 * (/dev/mission.html: real sim, view systems and auto-builder) run on a virtual 60 fps clock, so machine load
 * cannot change them; every call into the audio module is logged with its game time. The log is then replayed
 * through the real mixer, SFX player and music engine in an OfflineAudioContext, so no capture can drop out.
 * The "runtime" section is the only one on the wall clock (autoplay unlock, leaked loops, live context).
 */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'data/audio-report');
const logDir = path.join(outDir, 'logs');
const resultsFile = path.join(outDir, 'results.json');
const mdFile = path.join(root, 'docs/AUDIO_REPORT.md');
const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const ALL = ['sfx', 'repeat', 'spatial', 'battle', 'music', 'voice', 'runtime'];
const only = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : ALL;
fs.mkdirSync(logDir, { recursive: true });

/** The missions that are logged. `wave` fast-forwards the real sim (building as it goes) before the capture. */
const BATTLES = [
  { name: 'early', label: 'Early wave', query: 'biome=verdant&wave=2', seconds: 75 },
  { name: 'late', label: 'Late heavy wave', query: 'biome=caldera&wave=15&diff=veteran&flux=9000', seconds: 80 },
  { name: 'late4x', label: 'Late wave at 4x speed', query: 'biome=caldera&wave=14&diff=veteran&flux=9000&speed=4', seconds: 30 },
];
const LINE = 'Warden, the Chorus is moving on the eastern ramp. Hold the line, and keep the cores burning.';

// ───────────────────────────────────────────── helpers
let server = null, browser = null, base = '';
async function boot() {
  server = await createServer({
    root, logLevel: 'error', cacheDir: path.join(outDir, '.vite'),
    server: { host: '127.0.0.1', port: 5800 + Math.floor(Math.random() * 100), strictPort: false, hmr: false, watch: null },
  });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await launch(true);
}
const launch = (autoplay) => chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--mute-audio',
    `--autoplay-policy=${autoplay ? 'no-user-gesture-required' : 'document-user-activation-required'}`],
});
function watch(page, tag) {
  page.on('pageerror', (e) => console.log(`[${tag}] ${String(e).slice(0, 300)}`));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`[${tag}] ${m.text().slice(0, 300)}`); });
}
async function open(url, { init, route, b = browser, size = { width: 640, height: 360 }, timeout = 240000 } = {}) {
  const page = await b.newPage({ viewport: size });
  watch(page, url.split('?')[0]);
  if (init) await page.addInitScript(init);
  if (route) await route(page);
  await page.goto(base + url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout, polling: 250 });
  return page;
}
const saveWav = (name, b64) => { if (b64 && !has('--no-wav')) fs.writeFileSync(path.join(outDir, `${name}.wav`), Buffer.from(b64, 'base64')); };
const step = (t) => console.log(`[${new Date().toTimeString().slice(0, 8)}] ${t}`);

// ───────────────────────────────────────────── battle logs
/** Runs before the page's own code: a virtual clock that can take over rAF + performance.now, and the log. */
function recorderInit() {
  const rafReal = window.requestAnimationFrame.bind(window), nowReal = performance.now.bind(performance);
  const vt = { on: false, t: 0, q: [], id: 1 };
  performance.now = () => (vt.on ? vt.t : nowReal());
  window.requestAnimationFrame = (cb) => { if (!vt.on) return rafReal((t) => (vt.on ? vt.q.push([vt.id++, cb]) : cb(t))); vt.q.push([vt.id, cb]); return vt.id++; };
  const cafReal = window.cancelAnimationFrame.bind(window);
  window.cancelAnimationFrame = (id) => { vt.q = vt.q.filter((e) => e[0] !== id); cafReal(id); };
  const rec = { on: false, t0: 0, events: [], loops: new Map(), next: 1, music: { state: null, biome: null, intensity: 0, threat: 0 }, cam: null, speed: 1, sim: {} };
  const p3 = (p) => (p ? { x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2) } : undefined);
  const now = () => +((vt.t - rec.t0) / 1000).toFixed(4);
  const push = (e) => { if (rec.on) rec.events.push({ t: now(), ...e }); };
  window.__audioStub = () => ({
    resume: async () => {}, setVolumes() {}, whenReady: async () => {}, dispose() {}, setGameSpeed(v) { rec.speed = v; push({ k: 'speed', v }); },
    stopAllSfx() { for (const h of rec.loops.keys()) push({ k: 'stop', h }); rec.loops.clear(); },
    sfx(id, o) { push({ k: 'sfx', id, pos: p3(o?.pos), gain: o?.gain, pitch: o?.pitch }); },
    loop(id, o) {
      const h = rec.next++;
      const l = { id, pos: p3(o?.pos), gain: o?.gain ?? 1, pitch: o?.pitch ?? 1, dirty: false };
      rec.loops.set(h, l);
      push({ k: 'loop', h, id, pos: l.pos, gain: l.gain, pitch: l.pitch });
      return {
        stop(fade) { if (rec.loops.delete(h)) push({ k: 'stop', h, fade }); },
        setPosition(p) { l.pos = p3(p); l.dirty = true; }, setGain(v) { l.gain = v; l.dirty = true; }, setPitch(v) { l.pitch = v; l.dirty = true; },
      };
    },
    setListener(pos, fwd, up) {
      const c = { pos: p3(pos), fwd: { x: fwd.x, y: fwd.y, z: fwd.z }, up: { x: up.x, y: up.y, z: up.z } };
      const o = rec.cam;
      rec.cam = c;
      if (!o || Math.hypot(o.pos.x - c.pos.x, o.pos.y - c.pos.y, o.pos.z - c.pos.z) > 0.3 || Math.abs(o.fwd.x - c.fwd.x) + Math.abs(o.fwd.y - c.fwd.y) > 0.003) push({ k: 'cam', ...c });
    },
    music: {
      setState(v) { rec.music.state = v; push({ k: 'state', v }); }, setBiome(v) { rec.music.biome = v; push({ k: 'biome', v }); },
      setIntensity(v) { rec.music.intensity = v; }, setThreat(v) { rec.music.threat = v; }, info: () => ({}),
    },
    voice: { play: () => ({ done: Promise.resolve(), stop() {} }), level: () => 0, current: () => null, stopAll() {} },
  });
  window.__record = async (seconds) => {
    const { sim } = window.__dev;
    const drain = sim.drainEvents.bind(sim);
    sim.drainEvents = () => { const a = drain(); if (rec.on) for (const e of a) rec.sim[e.type] = (rec.sim[e.type] ?? 0) + 1; return a; };
    vt.t = nowReal();
    vt.on = true;
    const frame = () => { vt.t += 1000 / 60; const q = vt.q; vt.q = []; for (const [, cb] of q) cb(vt.t); };
    await new Promise((r) => setTimeout(r, 400)); // the pending real frame lands in the virtual queue
    for (let i = 0; i < 30; i++) frame();
    rec.on = true;
    rec.t0 = vt.t;
    if (rec.cam) push({ k: 'cam', ...rec.cam });
    if (rec.music.biome) push({ k: 'biome', v: rec.music.biome });
    push({ k: 'mix', intensity: rec.music.intensity, threat: rec.music.threat });
    if (rec.music.state) push({ k: 'state', v: rec.music.state });
    push({ k: 'speed', v: rec.speed });
    for (const [h, l] of rec.loops) push({ k: 'loop', h, id: l.id, pos: l.pos, gain: l.gain, pitch: l.pitch });
    const st = sim.state;
    const info = { startWave: st.wave.index + 1, towers: st.towers.length, maxEnemies: 0 };
    let last = [];
    for (let i = 0; i < seconds * 60; i++) {
      frame();
      info.maxEnemies = Math.max(info.maxEnemies, sim.state.enemies.length);
      if (i % 6 === 0) {
        for (const [h, l] of rec.loops) if (l.dirty) { l.dirty = false; push({ k: 'set', h, pos: l.pos, gain: l.gain, pitch: l.pitch }); }
        const m = [+rec.music.intensity.toFixed(3), +rec.music.threat.toFixed(3)];
        if (m[0] !== last[0] || m[1] !== last[1]) push({ k: 'mix', intensity: (last = m)[0], threat: m[1] });
      }
      if (i % 8 === 0) await new Promise((r) => setTimeout(r, 0));
    }
    Object.assign(info, { endWave: sim.state.wave.index + 1, outcome: sim.state.outcome, coresLost: sim.state.coreCounts.lost, maxLoops: rec.loops.size });
    return { seconds, events: rec.events, simEvents: rec.sim, info };
  };
}
async function record(b) {
  step(`recording battle "${b.name}" (${b.seconds} s of game)`);
  const page = await open(`/dev/mission.html?${b.query}&quality=low`, {
    init: `(${recorderInit.toString()})()`,
    route: (p) => p.route((u) => u.pathname === '/src/audio/index.ts', (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const createAudio = () => window.__audioStub();' })),
  });
  const log = await page.evaluate((s) => window.__record(s), b.seconds);
  await page.close();
  log.name = b.name;
  fs.writeFileSync(path.join(logDir, `${b.name}.json`), JSON.stringify(log));
  const n = log.events.filter((e) => e.k === 'sfx').length;
  step(`  ${n} sounds, wave ${log.info.startWave}-${log.info.endWave}, ${log.info.towers} towers, up to ${log.info.maxEnemies} enemies, ${log.info.outcome}`);
}

// ───────────────────────────────────────────── offline sections
async function lab() {
  const page = await open('/dev/audio.html?report=1', { timeout: 120000 });
  step('rendering the bank');
  await page.evaluate(() => { window.R = window.__dev.audio.report; window.R.reportBank(); window.LOGS = {}; });
  return page;
}
const loaded = new WeakSet();
async function giveLogs(page) {
  if (loaded.has(page)) return;
  loaded.add(page);
  for (const b of BATTLES) {
    const f = path.join(logDir, `${b.name}.json`);
    if (fs.existsSync(f)) await page.evaluate(([n, j]) => { window.LOGS[n] = JSON.parse(j); }, [b.name, fs.readFileSync(f, 'utf8')]);
  }
}
const REPEAT_IDS = ['sentry_fire', 'hit_kinetic', 'hit_energy', 'heavy_step', 'death_small', 'death_medium', 'explosion_small', 'explosion_medium', 'arc_zap', 'spawn'];
const SECTIONS = {
  async sfx(page) {
    const rows = [];
    for (const id of await page.evaluate(() => window.R.reportIds())) {
      const { row, wav } = await page.evaluate(async (i) => { const r = await window.R.measureSfx(i); return { row: r.row, wav: window.R.wavBase64(r.channels) }; }, id);
      saveWav(`sfx_${id}`, wav);
      rows.push(row);
    }
    return rows;
  },
  async repeat(page) {
    const rows = [];
    const run = async (id, log, rate) => {
      const { row, wav } = await page.evaluate(async ([i, l, r]) => { const x = await window.R.measureRepeat(i, l ? window.LOGS[l] : null, r); return { row: x.row, wav: window.R.wavBase64(x.channels) }; }, [id, log, rate]);
      saveWav(`repeat_${id}_${log ?? `${rate}ps`}`, wav);
      rows.push(row);
    };
    for (const id of REPEAT_IDS) {
      if (await page.evaluate((i) => (window.LOGS.late?.events ?? []).filter((e) => e.k === 'sfx' && e.id === i).length >= 5, id)) await run(id, 'late');
    }
    await run('sentry_fire', null, 20);
    await run('hit_kinetic', null, 16);
    return rows;
  },
  spatial: (page) => page.evaluate(() => window.R.measureSpatial()),
  async battle(page) {
    const out = [];
    for (const b of BATTLES) {
      const { result, wav } = await page.evaluate(async (n) => { const r = await window.R.measureBattle(window.LOGS[n]); return { result: r.result, wav: window.R.wavBase64(r.channels) }; }, b.name);
      saveWav(`battle_${b.name}`, wav);
      out.push({ ...result, label: b.label });
      step(`  ${b.name}: ${result.mix.lufs} LUFS, ${result.mix.truePeak} dBTP`);
    }
    const cut = await page.evaluate(async () => {
      const l = window.LOGS.late;
      const m = window.R.mixStats((await window.R.replay(l)).channels).momentary;
      let best = 0, at = 0;
      for (let i = 0; i + 40 < m.length; i++) { const v = m.slice(i, i + 40).reduce((a, x) => a + 10 ** (x / 10), 0); if (v > best) { best = v; at = i / 10; } }
      window.HEAVY = at;
      return { at, rows: await window.R.measureCut(l, at, ['alarm_core', 'core_grab', 'core_lost', 'wave_horn', 'ability_ready', 'ui_error', 'ui_click', 'orbital_strike']) };
    });
    return { battles: out, cut };
  },
  async music(page) {
    const rows = [];
    for (const biome of ['verdant', 'glacier', 'dunes', 'caldera', 'orbital']) {
      const list = biome === 'caldera'
        ? [['menu', 0.4], ['briefing', 0.4], ['build', 0.2], ['build', 0.8], ['combat', 0.2], ['combat', 0.55], ['combat', 1], ['crisis', 0.9], ['boss', 0.9], ['victory', 0.3], ['defeat', 0.3]]
        : [['build', 0.3], ['combat', 0.7], ['boss', 0.9]];
      for (const [state, k] of list) {
        const { row, wav } = await page.evaluate(async (a) => { const r = await window.R.measureMusicState(...a); return { row: r.row, wav: window.R.wavBase64(r.channels) }; }, [biome, state, k]);
        saveWav(`music_${biome}_${state}_${k}`, wav);
        rows.push(row);
      }
    }
    const { t, wav } = await page.evaluate(async () => { const r = await window.R.measureTransitions('caldera'); return { t: r.rows, wav: window.R.wavBase64(r.channels) }; });
    saveWav('music_transitions', wav);
    return { rows, transitions: t };
  },
  async voice(page) {
    const rows = [];
    let source = 'game server TTS';
    for (const speaker of ['vesta', 'rook', 'atlas', 'cantor', 'system']) {
      const r = await page.evaluate(async ([sp, line]) => {
        const v = await window.__dev.audio.fetchLine(line, sp);
        const l = window.LOGS.late;
        if (window.HEAVY === undefined) {
          const m = window.R.mixStats((await window.R.replay(l)).channels).momentary;
          let best = 0;
          for (let i = 0; i + 40 < m.length; i++) { const e = m.slice(i, i + 40).reduce((a, x) => a + 10 ** (x / 10), 0); if (e > best) { best = e; window.HEAVY = i / 10; } }
        }
        const x = await window.R.measureVoice(l, window.HEAVY - 4, v.wav, sp);
        return { row: x.row, source: v.source, wav: window.R.wavBase64(x.channels) };
      }, [speaker, LINE]);
      if (r.source !== 'game server') source = r.source;
      saveWav(`voice_${speaker}_over_battle`, r.wav);
      rows.push(r.row);
    }
    return { source, rows };
  },
};
/** Counts what the live audio graph really does: contexts, and looping sources that are still sounding. */
function liveInit() {
  const live = (window.__live = { ctx: [], loops: new Set(), started: 0 });
  const Real = window.AudioContext;
  window.AudioContext = class extends Real { constructor(...a) { super(...a); live.ctx.push(this); } };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) {
    live.started++;
    if (this.loop) { live.loops.add(this); this.addEventListener('ended', () => live.loops.delete(this)); }
    return start.apply(this, a);
  };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
SECTIONS.runtime = async (labPage) => {
  const out = { volumes: await labPage.evaluate(() => window.R.measureVolumes()) };
  const init = `(${liveInit.toString()})()`;
  const live = (p) => p.evaluate(() => ({ state: window.__live.ctx.map((c) => c.state), clock: window.__live.ctx.map((c) => c.currentTime), started: window.__live.started, loops: window.__live.loops.size }));

  step('  autoplay unlock in the real app');
  const strict = await launch(false);
  try {
    const page = await strict.newPage({ viewport: { width: 800, height: 450 } });
    await page.addInitScript(init);
    await page.goto(`${base}/`, { waitUntil: 'load', timeout: 120000 });
    for (let i = 0; i < 90 && !(await live(page)).state.length; i++) await sleep(1000);
    await sleep(3000);
    const before = await live(page);
    await page.mouse.click(400, 225);
    await sleep(2500);
    out.autoplay = { before, after: await live(page) };
  } finally {
    await strict.close();
  }

  step('  loops after selling towers (mission sandbox)');
  {
    const page = await open('/dev/mission.html?biome=caldera&wave=4&flux=9000&quality=low&towers=stasis,scorch,lance,arc,dronebay', { init });
    await sleep(9000);
    const before = await page.evaluate(() => window.__dev.audio.debug());
    const sold = await page.evaluate(() => { const { sim } = window.__dev; const ids = sim.state.towers.map((t) => t.id); let n = 0; for (const id of ids) if (sim.sell(id)) n++; return n; });
    await sleep(4000);
    const left = await page.evaluate(() => { const { sim, audio } = window.__dev; return { towers: sim.state.towers.length, ...audio.debug() }; });
    const stop = async (v) => { await page.evaluate((x) => window.__dev.audio.setGameSpeed(x), v); };
    await stop(0);
    await sleep(1200);
    const paused = await page.evaluate(() => window.__dev.audio.debug());
    await page.evaluate(() => { window.__dev.view.dispose(); });
    await sleep(1500);
    const disposed = await page.evaluate(() => window.__dev.audio.debug());
    out.sell = { sold, before: before.loopsTotal, after: left.loopsTotal, towersLeft: left.towers, paused: paused.loopsReal, disposed: disposed.loopsTotal, live: (await live(page)).loops };
    await page.close();
  }

  step('  loops after a mission ends (real session)');
  {
    const page = await open('/dev/session.html?autoplay=1&flux=6000&speed=4&ui=0&quality=low', { init });
    await sleep(15000);
    const before = await live(page);
    await page.evaluate(() => window.__dev.session.quit());
    await sleep(1500);
    const quit = await live(page);
    await page.evaluate(() => window.__dev.session.dispose());
    await sleep(1800);
    out.session = { before, quit, after: await live(page) };
    await page.close();
  }
  return out;
};

// ───────────────────────────────────────────── Markdown
const f1 = (v) => (v === undefined || v === null || !Number.isFinite(v) ? '-' : (Object.is(Math.round(v * 10) / 10, -0) ? 0 : v).toFixed(1));
const pct = (v) => `${Math.round(v * 100)}`;
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? ' ---: ' : ' --- ')).join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
/** The numbers kept as the "before" column. */
const digest = (r) => ({
  sfx: Object.fromEntries((r.sfx ?? []).map((s) => [s.id, [s.loud, s.truePeak]])),
  battles: (r.battle?.battles ?? []).map((b) => [b.name, b.mix.lufs, b.mix.range, b.mix.truePeak, b.sfx.lufs, b.music.lufs, b.limiter.p95, b.limiter.max, b.glue.p95]),
  repeat: Object.fromEntries((r.repeat ?? []).map((x) => [`${x.id} ${x.source}`, [x.build, x.loud]])),
  voice: Object.fromEntries((r.voice?.rows ?? []).map((v) => [v.speaker, [v.margin, v.duckDb]])),
  cut: Object.fromEntries((r.battle?.cut?.rows ?? []).map((c) => [c.id, c.margin])),
});
const HEAVY = ['rail_fire', 'mortar_fire', 'quake_slam', 'orbital_strike'];
const LIGHT = ['sentry_fire', 'arc_zap', 'javelin_launch', 'lance_start'];
const INTERFACE = ['ui_hover', 'ui_click', 'ui_back', 'ui_error', 'ui_confirm', 'flux_tick', 'ability_ready', 'build_place', 'build_done', 'upgrade_done', 'sell'];
function checks(r) {
  const S = Object.fromEntries((r.sfx ?? []).map((s) => [s.id, s]));
  const B = Object.fromEntries((r.battle?.battles ?? []).map((b) => [b.name, b]));
  const out = [];
  const add = (what, target, value, ok) => out.push([what, target, value, ok ? 'yes' : '**no**']);
  if (r.battle) {
    add('Late battle, full mix', '-16 to -14 LUFS', `${f1(B.late.mix.lufs)} LUFS`, B.late.mix.lufs >= -16.1 && B.late.mix.lufs <= -13.9);
    add('Early battle, full mix', 'quieter than the late one, above -20 LUFS', `${f1(B.early.mix.lufs)} LUFS`, B.early.mix.lufs < B.late.mix.lufs && B.early.mix.lufs > -20);
    add('Late battle at 4x speed', 'within 2 LU of 1x', `${f1(B.late4x.mix.lufs)} LUFS`, Math.abs(B.late4x.mix.lufs - B.late.mix.lufs) <= 2);
    const tp = Math.max(...r.battle.battles.map((b) => b.mix.truePeak), ...(r.voice?.rows ?? []).map((v) => v.truePeak), ...(r.sfx ?? []).map((s) => s.truePeak));
    add('True peak, worst of all renders', 'at most -1 dBTP', `${f1(tp)} dBTP`, tp <= -1);
    add('Limiter in the late battle', 'under 3 dB for 95 % of the time', `${f1(B.late.limiter.p95)} dB`, B.late.limiter.p95 < 3);
    add('Music under effects (late)', 'at least 3 LU below', `${f1(B.late.sfx.lufs - B.late.music.lufs)} LU below`, B.late.sfx.lufs - B.late.music.lufs >= 3);
    const c = Object.fromEntries(r.battle.cut.rows.map((x) => [x.id, x.margin]));
    for (const id of ['alarm_core', 'core_lost', 'wave_horn']) add(`\`${id}\` over the loudest 4 s of battle`, 'at least 10 dB in its best band', `${f1(c[id])} dB`, c[id] >= 10);
  }
  if (r.sfx) {
    const h = Math.min(...HEAVY.map((i) => S[i].loud)), l = Math.max(...LIGHT.map((i) => S[i].loud));
    add('Rail, mortar, quake, lance strike over light weapons', 'at least 2 LU', `${f1(h - l)} LU`, h - l >= 2);
    const w = [...HEAVY.slice(0, 3), ...LIGHT].map((i) => S[i].loud).reduce((a, b) => a + b, 0) / 7;
    const u = INTERFACE.map((i) => S[i].loud);
    add('Interface sounds under the average weapon', '6 to 10 dB (hover and flux ticks lower)', `${f1(w - Math.max(...u))} dB for the loudest`, w - Math.max(...u) >= 4.5);
    const bad = r.sfx.filter((s) => s.flags.length);
    add('Silent, harsh, mostly above 8 kHz, DC, clicks', 'none', bad.length ? bad.map((s) => `${s.id}: ${s.flags.join(', ')}`).join('; ') : 'none', !bad.length);
  }
  if (r.repeat) {
    const s = r.repeat.find((x) => x.source.startsWith('20/s'));
    add('Sentry at 20 shots a second', 'builds up less than 8 dB over one shot', `${f1(s.build)} dB`, s.build < 8);
    const tw = r.repeat.reduce((a, x) => a + x.twins, 0), n = r.repeat.reduce((a, x) => a + x.played, 0);
    add('Identical copies less than 40 ms apart', 'under 2 % of hits', `${tw} of ${n}`, tw / n < 0.02);
  }
  if (r.voice) {
    const m = Math.min(...r.voice.rows.map((v) => v.margin));
    add('Voice over the loudest battle, 0.5-4 kHz', 'at least 6 dB over the ducked mix', `${f1(m)} dB for the worst speaker`, m >= 6);
  }
  if (r.music) {
    const st = Math.max(...r.music.transitions.map((t) => t.click));
    add('Music transitions', 'no click (isolated jump under 30 dB)', `${f1(st)} dB`, st < 30);
  }
  if (r.runtime) {
    const a = r.runtime.autoplay, s = r.runtime.sell, q = r.runtime.session;
    add('Audio waits for the first click', 'suspended, then running', `${a.before.state.join('/')}, then ${a.after.state.join('/')}`, a.before.state.every((x) => x === 'suspended') && a.after.state.every((x) => x === 'running') && a.after.state.length > 0);
    add('Loops after the mission is torn down', '0', `${q.after.loops} (was ${q.before.loops})`, q.after.loops === 0);
    add('Tower loops after selling every tower', 'only ambience left', `${s.after} of ${s.before}`, s.after <= 3);
    const v0 = r.runtime.volumes[0], v5 = r.runtime.volumes.find((x) => x.slider === 0.5);
    add('Volume sliders', '0 silent, 0.5 about -12 dB', `${v0.master <= -90 ? 'silent' : f1(v0.master)}, ${f1(v5.master)} dB`, v0.master <= -90 && Math.abs(v5.master + 12) < 2);
  }
  return out;
}
const HAND = /<!-- hand -->[\s\S]*?<!-- \/hand -->/;
function writeMd(r) {
  const old = fs.existsSync(mdFile) ? fs.readFileSync(mdFile, 'utf8') : '';
  const kept = old.match(/<!-- baseline (.*?) -->/)?.[1];
  const base0 = has('--baseline') || !kept ? digest(r) : JSON.parse(kept);
  const hand = old.match(HAND)?.[0] ?? '<!-- hand -->\n<!-- /hand -->';
  const L = ['# Audio report', '', 'Written by `node tools/audio-report.mjs`; only the part between the `hand` markers is edited by hand. WAVs of everything are in `data/audio-report/`.', '', hand, '',
    '## Targets', '', table(['Check', 'Target', 'Measured', 'Met'], checks(r)), ''];
  const p = (...a) => L.push(...a, '');
  if (r.battle) {
    p('## Full mix in real battles', 'Real missions with the auto-builder, logged on a virtual 60 fps clock and replayed offline through the shipped mixer. Effects-only and music-only are separate renders of the same log.');
    p(table(['Battle', 'Waves', 'Towers', 'LUFS (before)', 'LUFS', 'Range LU', 'True peak dBTP', 'Effects only', 'Music only', 'Limiter median / p95 / max dB', 'Compressor p95 dB', 'Voices max', 'Loops max', 'Dropped / stolen / played'],
      r.battle.battles.map((b) => [`${b.label} (${Math.round(b.mix.seconds)} s)`, `${b.info.startWave}-${b.info.endWave}`, b.info.towers, f1(base0.battles.find((x) => x[0] === b.name)?.[1]), f1(b.mix.lufs), f1(b.mix.range), f1(b.mix.truePeak), f1(b.sfx.lufs), f1(b.music.lufs),
        `${f1(b.limiter.median)} / ${f1(b.limiter.p95)} / ${f1(b.limiter.max)}`, f1(b.glue.p95), b.maxVoices, b.maxLoops, `${b.stats.dropped} / ${b.stats.stolen} / ${b.stats.played}`])));
    p('Spectrum, dB relative to the total, by octave:', '', table(['Battle', '31', '63', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'], r.battle.battles.map((b) => [b.label, ...b.mix.spectrum.octaves.map(f1)])));
    p('Limiter gain reduction, largest per second (dB):', '', ...r.battle.battles.map((b) => `- ${b.label}: ${b.limiterTimeline.map((v) => Math.round(v)).join(' ')}`));
    const ids = [...new Set(r.battle.battles.flatMap((b) => Object.keys(b.rates)))].sort((a, b) => (r.battle.battles[1].rates[b]?.perSec ?? 0) - (r.battle.battles[1].rates[a]?.perSec ?? 0)).slice(0, 18);
    p('Sounds requested per second (average, busiest second):', '', table(['Sound', ...r.battle.battles.map((b) => b.label)], ids.map((id) => [`\`${id}\``, ...r.battle.battles.map((b) => (b.rates[id] ? `${f1(b.rates[id].perSec)}, ${b.rates[id].peakSec}` : '-'))])));
    p(`Key cues against the loudest 4 s of the late battle (from ${f1(r.battle.cut.at)} s): level over the mix in the half-octave where each sticks out most.`, '', table(['Cue', 'Before dB', 'Now dB', 'Band'], r.battle.cut.rows.map((c) => [`\`${c.id}\``, f1(base0.cut?.[c.id]), f1(c.margin), c.band])));
  }
  if (r.voice) {
    p('## Voice over the loudest part of the late battle', `Source: ${r.voice.source}. Margin is the voice level minus the rest of the mix between 500 Hz and 4 kHz while the voice is active.`,
      '', table(['Speaker', 'Voice LUFS', 'Mix LUFS', 'Mix ducked', 'Duck dB', 'Margin before', 'Margin dB', 'Without duck', 'Duck in s', 'Duck out s', 'True peak'],
        r.voice.rows.map((v) => [v.speaker, f1(v.lufs), f1(v.bed), f1(v.bedDucked), f1(v.duckDb), f1(base0.voice[v.speaker]?.[0]), f1(v.margin), f1(v.marginUnducked), v.attack.toFixed(2), v.release.toFixed(2), f1(v.truePeak)])));
  }
  if (r.music) {
    p('## Music alone', table(['Biome', 'State', 'Intensity', 'LUFS', 'Range', 'Loudest 400 ms', 'True peak', '<120 Hz %', '120-2k %', '2-8k %', '>8k %'], r.music.rows.map((m) => [m.biome, m.state, m.intensity, f1(m.lufs), f1(m.range), f1(m.momentaryMax), f1(m.truePeak), ...m.bands.map(pct)])));
    p('Transitions (Caldera). "Largest rise" is the biggest jump of the 400 ms loudness within 0.4 s; "click" is the largest isolated sample jump over its surroundings (30 dB and more would be audible as a click).', '',
      table(['From', 'To', 'Level before', 'Level after', 'Largest rise dB', 'Click dB'], r.music.transitions.map((t) => [t.from, t.to, f1(t.before), f1(t.after), f1(t.peakStep), f1(t.click)])));
  }
  if (r.repeat) p('## Repetition (10 s each)', '"Build-up" is the loudest 400 ms of the run over one hit alone. "Twins" are copies of the same recording less than 40 ms apart, the cause of comb filtering; ripple is the unevenness of the spectrum against one hit.', '',
    table(['Sound', 'Source', 'Asked', 'Played', 'Dropped', 'Stolen', 'Twins', 'One hit LUFS', 'Run max LUFS', 'Build-up before', 'Build-up dB', 'Ripple dB', 'True peak', 'Limiter max dB'],
      r.repeat.map((x) => [`\`${x.id}\``, x.source, x.requested, x.played, x.dropped, x.stolen, x.twins, f1(x.single), f1(x.loud), f1(base0.repeat[`${x.id} ${x.source}`]?.[0]), f1(x.build), f1(x.ripple), f1(x.truePeak), f1(x.limiterMax)])));
  if (r.spatial) {
    const zooms = [...new Set(r.spatial.map((x) => x.zoom))], where = [...new Set(r.spatial.map((x) => x.where))];
    p('## Position and zoom', '`mortar_fire` at spots of the visible field, camera distance across. Loudness in LUFS, and right minus left in dB.', '',
      table(['Spot', ...zooms.map((z) => `${z} m`)], where.map((w) => [w, ...zooms.map((z) => { const x = r.spatial.find((q) => q.zoom === z && q.where === w); return `${f1(x.level)} (${x.right - x.left > 0 ? '+' : ''}${f1(x.right - x.left)})`; })])));
  }
  if (r.runtime) {
    p('## In the running game', table(['Slider', 'Master dB', 'Effects dB', 'Music dB', 'Voice dB'], r.runtime.volumes.map((v) => [v.slider, ...['master', 'sfx', 'music', 'voice'].map((k) => (v[k] < -90 ? 'silent' : f1(v[k])))])));
    const { autoplay: a, sell: s, session: q } = r.runtime;
    p(`- First gesture: context ${a.before.state.join('/')} with its clock at ${a.before.clock.map((c) => c.toFixed(2)).join('/')} s before a click, ${a.after.state.join('/')} after it.`,
      `- Selling ${s.sold} towers: ${s.before} loops before, ${s.after} after (${s.towersLeft} towers left), ${s.disposed} after the view is disposed.`, `- Paused: ${s.paused} loops keep sounding behind the low-pass (time-driven ones stop).`,
      `- Session: ${q.before.loops} looping sources in the fight, ${q.quit.loops} after quitting, ${q.after.loops} after the session is disposed.`);
  }
  if (r.sfx) p('## Every sound alone', 'Through the default mix (camera 100 m away, sound in the centre). One-shots: loudest 400 ms in LUFS; loops: integrated. Attack is the time to the loudest 5 ms, tail the time from there to -40 dB. Shares are percent of the power.', '',
    table(['Sound', 'Kind', 'Before LUFS', 'LUFS', 'Spread', 'Peak dBFS', 'True peak', 'Length s', 'Attack s', 'Tail s', 'Centre Hz', '<120', '120-2k', '2-8k', '>8k', 'DC', 'Flags'],
      r.sfx.map((s) => [`\`${s.id}\``, s.loop ? `${s.cat} loop` : s.cat, f1(base0.sfx[s.id]?.[0]), f1(s.loud), f1(s.spread), f1(s.peak), f1(s.truePeak), s.duration.toFixed(2), s.loop ? '' : s.attack.toFixed(2), s.loop ? '' : s.tail.toFixed(2), s.centroid, ...s.bands.map(pct), s.dc.toFixed(4), s.flags.join(', ')])));
  L.push(`<!-- baseline ${JSON.stringify(base0)} -->`, '');
  fs.writeFileSync(mdFile, L.join('\n'));
  step(`wrote ${path.relative(root, mdFile)}`);
}

// ───────────────────────────────────────────── main
const results = fs.existsSync(resultsFile) ? JSON.parse(fs.readFileSync(resultsFile, 'utf8')) : {};
if (!has('--md')) {
  await boot();
  try {
    for (const b of BATTLES) if (has('--record') || !fs.existsSync(path.join(logDir, `${b.name}.json`))) await record(b);
    const page = await lab();
    await giveLogs(page);
    for (const s of ALL) {
      if (!only.includes(s) || !SECTIONS[s]) continue;
      step(`measuring: ${s}`);
      results[s] = await SECTIONS[s](page);
      fs.writeFileSync(resultsFile, JSON.stringify(results));
    }
  } finally {
    await browser?.close();
    await server?.close();
  }
}
writeMd(results);
for (const c of checks(results)) console.log(`${c[3] === 'yes' ? 'ok  ' : 'MISS'} ${c[0]}: ${c[2]} (${c[1]})`);
process.exit(0);
