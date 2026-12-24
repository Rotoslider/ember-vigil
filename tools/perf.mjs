#!/usr/bin/env node
/**
 * Repeatable performance benchmark of the mission sandbox (/dev/mission.html) on the real GPU.
 *
 *   node tools/perf.mjs [options]
 *
 *   --biomes verdant,glacier,…   default: all five
 *   --quality ultra|high|medium|low   default ultra (engine AND world tier)
 *   --size 2560x1440      viewport
 *   --cam gameplay|hero|top|hearth   --t 90 (seconds fast-forwarded)
 *   --enemies 150         top the battle up to this many live enemies (0 = leave the waves alone)
 *   --towers 30           top the base up to this many towers
 *   --frames 90           measured frames
 *   --draws 15            also list the N most expensive draws (by triangles)
 *   --cpu                 CPU profile: JS self time per source directory
 *   --passes              GPU time per render pass; GPU ms is then their sum
 *   --shot dir            save a screenshot per biome: the last measured frame, held still. Chance is seeded and the clocks start at
 *                         fixed values, so two source trees draw the same frame (only particles born while loading differ)
 *   --soak 600            instead: run this many game seconds at 4x and report growth of heap / geometries / textures
 *   --leaks               instead: build and dispose the world + mission view four times, reporting what stays behind
 *   --url "a=b&c=d"       extra query parameters for the page
 *   --root dir            serve another copy of the source tree (before/after comparisons)
 *   --json file           write the raw numbers
 *
 * The page is served by a private Vite instance without file watching, so parallel edits cannot reload it.
 * The render loop is stopped and frames are stepped by hand at 1/60 s: the same options draw the same battle.
 * Triangles, calls and memory are exact; GPU ms come from EXT_disjoint_timer_query; JS ms and fps depend on machine load.
 * The clock of the graphics card is printed next to the GPU time when nvidia-smi is there: it moves by a third with heat and
 * power, and the milliseconds with it. Compare two trees in turns (A B B A), not one after the other.
 */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const opt = { biomes: 'verdant,glacier,dunes,caldera,orbital', quality: 'ultra', size: '2560x1440', cam: 'gameplay', t: 90, enemies: 150, towers: 30, frames: 90, draws: 0, soak: 0, url: '', shot: '', json: '', root: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') };
const flags = { cpu: false, passes: false, leaks: false };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const k = argv[i].replace(/^--/, '');
  if (k in flags) flags[k] = true;
  else if (k in opt) opt[k] = typeof opt[k] === 'number' ? Number(argv[++i]) : argv[++i];
  else { console.error(`unknown option ${argv[i]}`); process.exit(2); }
}
const [w, h] = opt.size.split('x').map(Number);

const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-perf-'));
const server = await createServer({ root: path.resolve(opt.root), logLevel: 'error', cacheDir, server: { port: 5600 + Math.floor(Math.random() * 300), strictPort: false, host: '127.0.0.1', hmr: false, watch: null, fs: { strict: false } } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--enable-precise-memory-info', '--js-flags=--expose-gc'],
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { fs.rmSync(cacheDir, { recursive: true, force: true }); void browser.close().finally(() => process.exit(1)); });

/** Clock of the graphics card right now, MHz; null without nvidia-smi. */
const gpuClock = () => new Promise((done) => execFile('nvidia-smi', ['--query-gpu=clocks.gr', '--format=csv,noheader,nounits', '-i', '0'], (e, out) => done(e ? null : Number.parseInt(out, 10) || null)));

/** Runs before the page's own code: the same chance on every load, and a stop with the clocks at fixed values once the page is ready. */
function repeatable() {
  let s = 123456789, ready = false;
  Math.random = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Object.defineProperty(window, '__ready', {
    get: () => ready,
    set: (v) => {
      ready = v;
      const { engine, materials } = window.__dev ?? {};
      if (!v || !engine) return;
      engine.stop();
      engine.elapsed = 100;
      if (materials) materials.uniforms.time.value = 50;
      engine.sky?.cloudOffset.set(0.3, 0.2);
      s = 42;
    },
  });
}

/** Runs in the page: top up the battle, stop the loop. */
async function setup({ enemies, towers }) {
  const { sim, map, engine, view, world } = window.__dev;
  engine.stop();
  const kinds = ['sentry', 'arc', 'mortar', 'lance', 'stasis', 'scorch', 'rail', 'quake', 'javelin', 'beacon', 'dronebay'];
  sim.state.flux = 1e6;
  for (let cz = 0, k = 0; cz < map.height && sim.state.towers.length < towers; cz++) {
    for (let cx = 0; cx < map.width && sim.state.towers.length < towers; cx++) if (sim.build(kinds[k % kinds.length], cx, cz)) { world.setCellOccupied(cx, cz, true); k++; }
  }
  if (enemies > sim.state.enemies.length) {
    const kit = await import('/src/sim/testkit.ts');
    const mix = ['thrall', 'skitter', 'husk', 'dart', 'wisp', 'crusher', 'mender', 'warder', 'shade', 'burrower', 'hexer', 'brood', 'manta'];
    let i = 0;
    const ent = map.entrances.map((e) => e.id);
    while (sim.state.enemies.length < enemies && i < 600) {
      try { kit.spawn(sim, mix[i % mix.length], ent[i % ent.length]); } catch { /* kind cannot use this entrance */ }
      if (++i % 13 === 0) for (let s = 0; s < 12; s++) sim.step();
    }
    sim.drainEvents();
    view.resync();
  }
}

/** Runs in the page: step frames by hand and collect everything. */
async function measure({ frames, draws, passes }) {
  const D = window.__dev;
  const { engine, sim, view, world, vfx } = D;
  const r = engine.renderer, gl = r.getContext();
  const sleep = (ms) => new Promise((f) => setTimeout(f, ms));
  const js = {};
  const wrap = (o, k, name) => { const f = o[k].bind(o); o[k] = (...a) => { const t = performance.now(); try { return f(...a); } finally { js[name] = (js[name] ?? 0) + performance.now() - t; } }; };
  // settle: finish loads and LOD jobs, compile everything in view
  for (let i = 0; i < 40; i++) { if (i === 12) await sleep(2500); engine.renderFrame(1 / 60); await sleep(i < 10 ? 60 : 5); }
  if (!D.__wrapped) { D.__wrapped = js; wrap(sim, 'step', 'sim'); wrap(view, 'frame', 'view'); wrap(world, 'update', 'world'); wrap(vfx, 'update', 'vfx'); wrap(engine, 'renderFrame', 'total'); }
  const acc = D.__wrapped;
  for (const k of Object.keys(acc)) acc[k] = 0;
  if (passes) engine.profileGpu?.(true);
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let tris = 0, calls = 0, maxTris = 0;
  const gpu = [];
  engine.stats.gpuMs = -1;
  for (let i = 0; i < frames; i++) {
    engine.renderFrame(1 / 60);
    tris += r.info.render.triangles; calls += r.info.render.calls; maxTris = Math.max(maxTris, r.info.render.triangles);
    gl.finish();
    await sleep(0);
    if (i > frames / 3 && engine.stats.gpuMs > 0) gpu.push(engine.stats.gpuMs);
  }
  const out = {
    enemies: sim.state.enemies.length, towers: sim.state.towers.length,
    tris: tris / frames, maxTris, calls: calls / frames, gpuMs: gpu.length ? gpu.sort((a, b) => a - b)[gpu.length >> 1] : null, timer: !!ext,
    js: Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, v / frames])),
    programs: r.info.programs.length, geometries: r.info.memory.geometries, textures: r.info.memory.textures,
    cascades: engine.csm ? `${engine.csm.active} splits ${engine.csm.splits.map((v) => v.toFixed(0)).join('/')} texel ${engine.csm.texelWorld.map((v) => v.toFixed(3)).join('/')}` : '',
    size: `${engine.stats.width}x${engine.stats.height}`,
  };
  // while the passes are timed there is no whole-frame query: what `gpu` caught are left-overs from before
  if (passes && engine.gpuPasses) { out.passes = { ...engine.gpuPasses }; out.gpuMs = Object.values(out.passes).reduce((a, b) => a + b, 0); }
  engine.profileGpu?.(false);
  if (draws) {
    const table = new Map(), owners = new Map();
    /** Which module drew it: the first named groups below the scene, two levels deep. */
    const ownerOf = (o) => { const c = []; for (let p = o; p && p !== engine.scene; p = p.parent) if (p.name) c.unshift(p.name); return (c.slice(0, 2).join('/') || o.type).replace(/\d+/g, '#').replace(/^(world|missionView)[^/]*\//, ''); };
    const orig = r.renderBufferDirect;
    const shadowCams = new Map();
    engine.scene.traverse((o) => { if (o.isDirectionalLight) shadowCams.set(o.shadow.camera, `shadow${shadowCams.size}`); });
    r.renderBufferDirect = function (cam, scene, geo, mat, obj, group) {
      const n0 = r.info.render.triangles;
      orig.call(this, cam, scene, geo, mat, obj, group);
      const pass = shadowCams.get(cam) ?? (cam === engine.camera ? 'main' : 'post');
      let name = obj.name; for (let p = obj.parent; !name && p; p = p.parent) name = p.name + '/';
      const key = `${pass}|${(name || obj.type).replace(/\d+/g, '#')}`;
      const e = table.get(key) ?? { calls: 0, tris: 0 };
      e.calls++; e.tris += r.info.render.triangles - n0; table.set(key, e);
      const ok = `${pass.replace(/\d/, '')}|${pass === 'post' ? 'post' : ownerOf(obj)}`, w = owners.get(ok) ?? { calls: 0, tris: 0 };
      w.calls++; w.tris += r.info.render.triangles - n0; owners.set(ok, w);
    };
    // materials whose program is looked up again every frame (three compares a dozen states; see setProgram)
    const relinks = {}, mats = new Set();
    engine.scene.traverse((o) => { for (const m of [o.material, o.customDepthMaterial].flat()) if (m) mats.add(m); });
    for (const m of mats) { const f = m.customProgramCacheKey; m.__key = Object.hasOwn(m, 'customProgramCacheKey') ? f : null; m.customProgramCacheKey = function () { const k = `${m.type}:${m.name || m.userData.key || ''}`; relinks[k] = (relinks[k] ?? 0) + 1; return f.call(m); }; }
    engine.renderFrame(1 / 60);
    for (const m of mats) { if (m.__key) m.customProgramCacheKey = m.__key; else delete m.customProgramCacheKey; delete m.__key; }
    r.renderBufferDirect = orig;
    out.relinks = relinks;
    const own = {};
    out.objects = 0; engine.scene.traverse((o) => { out.objects++; own[ownerOf(o)] = (own[ownerOf(o)] ?? 0) + 1; });
    out.auto = own;
    const all = [...table].map(([key, e]) => ({ key, ...e }));
    const byPass = {};
    for (const e of all) { const p = byPass[e.key.split('|')[0]] ??= { calls: 0, tris: 0 }; p.calls += e.calls; p.tris += e.tris; }
    out.byPass = byPass;
    out.owners = [...owners].map(([key, e]) => ({ key, ...e })).sort((a, b) => b.calls - a.calls);
    out.draws = all.sort((a, b) => b.tris - a.tris).slice(0, draws);
    out.drawsByCalls = all.sort((a, b) => b.calls - a.calls).slice(0, draws);
  }
  return out;
}

async function rafFps() {
  const { engine } = window.__dev;
  engine.start();
  await new Promise((f) => setTimeout(f, 700));
  let n = 0; const t0 = performance.now(); let worst = 0, last = t0;
  await new Promise((done) => { const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 > 2500) done(); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
  const fps = n / ((performance.now() - t0) / 1000);
  engine.stop();
  return { fps, worst };
}

/** Runs in the page: `seconds` of game time at 4x, sampling memory. */
async function soak({ seconds }) {
  const { engine, sim, vfx } = window.__dev;
  const r = engine.renderer;
  const rows = [];
  const mem = () => { globalThis.gc?.(); return performance.memory.usedJSHeapSize / 1e6; };
  const objects = () => { let n = 0; engine.scene.traverse(() => n++); return n; };
  engine.stop();
  const t0 = sim.state.time;
  const frames = Math.ceil(seconds / (4 / 30));
  for (let i = 0; i <= frames; i++) {
    // recycle the battle forever: a finished sim would stop producing load
    if (i % Math.ceil(frames / 8) === 0) rows.push({ game: Math.round(sim.state.time - t0), wave: sim.state.wave.index, outcome: sim.state.outcome, enemies: sim.state.enemies.length, towers: sim.state.towers.length, heapMB: +mem().toFixed(1), geometries: r.info.memory.geometries, textures: r.info.memory.textures, programs: r.info.programs.length, objects: objects() });
    engine.renderFrame(1 / 30);
    if (i % 4 === 0) await new Promise((f) => setTimeout(f, 0));
  }
  void vfx;
  return rows;
}

/** Runs in the page: build, draw and dispose the world and the mission view repeatedly. */
async function leaks() {
  const D = window.__dev, { engine, assets, materials, vfx, audio, sim, map } = D;
  const { buildWorld } = await import('/src/world/index.ts');
  const { createMissionView } = await import('/src/view/index.ts');
  const { DEFAULT_SETTINGS } = await import('/src/core/types.ts');
  engine.stop();
  const m = engine.renderer.info, rows = [];
  const snap = (what) => { globalThis.gc?.(); let n = 0; engine.scene.traverse(() => n++); rows.push({ what, geometries: m.memory.geometries, textures: m.memory.textures, programs: m.programs.length, objects: n, heapMB: +(performance.memory.usedJSHeapSize / 1e6).toFixed(0) }); };
  const draw = async (n) => { for (let i = 0; i < n; i++) { engine.renderFrame(1 / 60); await new Promise((f) => setTimeout(f, 0)); } };
  snap('page as loaded');
  D.view.dispose(); await draw(3); snap('view disposed');
  D.world.dispose(); vfx.clear(); await draw(3); snap('world disposed');
  for (let k = 0; k < 4; k++) {
    const world = await buildWorld(map, { engine, assets, materials, vfx, quality: engine.quality });
    const view = await createMissionView({ engine, world, assets, materials, vfx, audio, sim, settings: { ...DEFAULT_SETTINGS } });
    await view.init(); view.resync();
    const frame = { dt: 1 / 60, gameDt: 1 / 60, alpha: 0, time: sim.state.time, speed: 1, paused: false };
    for (let i = 0; i < 40; i++) { sim.step(); view.frame(sim.drainEvents(), frame); world.update(1 / 60, i / 60); vfx.update(1 / 60); await draw(1); }
    snap(`mission ${k + 1} running`);
    view.dispose(); await draw(2); snap(`mission ${k + 1} view disposed`);
    world.dispose(); vfx.clear(); await draw(2); snap(`mission ${k + 1} world disposed`);
  }
  return rows;
}

function summarizeProfile(profile) {
  const self = new Map();
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const dts = profile.timeDeltas;
  let total = 0;
  profile.samples.forEach((id, i) => {
    const n = nodes.get(id), dt = dts[i] / 1000;
    const fn = n.callFrame.functionName;
    if (fn === '(idle)' || fn === '(program)' || fn === '(root)') return;
    total += dt;
    let u = n.callFrame.url.replace(/\?.*/, '').replace(/^https?:\/\/[^/]+\//, '');
    u = fn === '(garbage collector)' ? '(gc)' : u.includes('three') ? 'three' : u.startsWith('src/') ? u : u ? 'other' : '(native)';
    const m = self.get(u) ?? { ms: 0, fns: new Map() };
    m.ms += dt; m.fns.set(fn || '(anon)', (m.fns.get(fn || '(anon)') ?? 0) + dt); self.set(u, m);
  });
  return { total, files: [...self].sort((a, b) => b[1].ms - a[1].ms).slice(0, 22).map(([file, m]) => ({ file, ms: m.ms, top: [...m.fns].sort((a, b) => b[1] - a[1]).slice(0, file === 'three' || file === '(native)' ? 14 : 4).map(([f, v]) => `${f} ${v.toFixed(1)}`) })) };
}

const results = {};
const f1 = (v) => (v === null || v === undefined ? 'n/a' : v.toFixed(2));
try {
  for (const biome of opt.biomes.split(',')) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => console.log(`[pageerror] ${String(e.stack || e).slice(0, 600)}`));
    page.on('console', (m) => { if (m.type() === 'error' || /^\[(?!vite)/.test(m.text())) console.log(`[console.error] ${m.text().slice(0, 300)}`); });
    if (opt.shot) await page.addInitScript(repeatable);
    const t0 = Date.now();
    await page.goto(`${base}/dev/mission.html?biome=${biome}&t=${opt.soak ? 0 : opt.t}&speed=${opt.soak ? 4 : 1}&cam=${opt.cam}&quality=${opt.quality}&wquality=${opt.quality}${opt.url ? `&${opt.url}` : ''}`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 180000 });
    const loadMs = Date.now() - t0;
    if (flags.leaks) {
      const rows = await page.evaluate(leaks);
      console.log(`\n== leaks ${biome} ${opt.quality}`); console.table(rows);
      results[biome] = rows;
      await page.close();
      continue;
    }
    if (opt.soak) {
      const rows = await page.evaluate(soak, { seconds: opt.soak });
      console.log(`\n== soak ${biome} ${opt.quality}`); console.table(rows);
      results[biome] = rows;
      await page.close();
      continue;
    }
    await page.evaluate(setup, { enemies: opt.enemies, towers: opt.towers });
    const res = await page.evaluate(measure, { frames: opt.frames, draws: opt.draws, passes: flags.passes });
    res.clock = await gpuClock();
    if (opt.shot) {
      fs.mkdirSync(opt.shot, { recursive: true });
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => { window.__dev.engine.renderFrame(0); done(); })));
      await page.screenshot({ path: path.join(opt.shot, `${biome}-${opt.quality}-${opt.cam}.png`) });
    }
    if (flags.cpu) {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start');
      await page.evaluate(async () => { for (let i = 0; i < 100; i++) { window.__dev.engine.renderFrame(1 / 60); if (i % 5 === 0) await new Promise((f) => setTimeout(f, 0)); } });
      const { profile } = await cdp.send('Profiler.stop');
      res.cpu = summarizeProfile(profile);
    }
    Object.assign(res, await page.evaluate(rafFps), { loadMs });
    results[biome] = res;
    if (opt.json) fs.writeFileSync(opt.json, JSON.stringify(results, null, 1));
    console.log(`\n== ${biome}  ${opt.quality}  ${res.size}  cam=${opt.cam}  enemies ${res.enemies}  towers ${res.towers}  (load ${(loadMs / 1000).toFixed(1)} s)`);
    console.log(`  triangles ${(res.tris / 1e6).toFixed(2)} M (max ${(res.maxTris / 1e6).toFixed(2)})   calls ${Math.round(res.calls)}   GPU ${f1(res.gpuMs)} ms${res.clock ? ` at ${res.clock} MHz` : ''}   fps ${res.fps.toFixed(0)} (worst frame ${res.worst.toFixed(0)} ms)`);
    console.log(`  JS/frame ${Object.entries(res.js).map(([k, v]) => `${k} ${f1(v)}`).join('  ')}`);
    console.log(`  programs ${res.programs}  geometries ${res.geometries}  textures ${res.textures}  cascades ${res.cascades}`);
    if (res.passes) console.log(`  GPU passes ${Object.entries(res.passes).map(([k, v]) => `${k} ${f1(v)}`).join('  ')}`);
    if (res.byPass) {
      console.log(`  by pass: ${Object.entries(res.byPass).map(([k, v]) => `${k} ${(v.tris / 1e6).toFixed(2)}M/${v.calls}`).join('  ')}`);
      console.log(`  owners (calls/k tris): ${res.owners.map((d) => `${d.key} ${d.calls}/${Math.round(d.tris / 1e3)}k`).join(', ')}`);
      console.log(`  scene objects ${res.objects} (${Object.entries(res.auto).sort((a, b) => b[1] - a[1]).slice(0, 9).map((e) => e.join(' ')).join(', ')})   program lookups/frame ${Object.values(res.relinks).reduce((a, b) => a + b, 0)}: ${Object.entries(res.relinks).sort((a, b) => b[1] - a[1]).slice(0, 14).map((e) => e.join(' ')).join(', ')}`);
      for (const d of res.draws) console.log(`    ${(d.tris / 1e3).toFixed(0).padStart(7)}k  ${String(d.calls).padStart(4)}  ${d.key}`);
      console.log(`    by calls: ${res.drawsByCalls.map((d) => `${d.key} ${d.calls}`).join(', ')}`);
    }
    if (res.cpu) for (const c of res.cpu.files) console.log(`    ${(c.ms / 100).toFixed(3)} ms/f  ${c.file}  [${c.top.join(', ')}]`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
  fs.rmSync(cacheDir, { recursive: true, force: true });
}
if (opt.json) fs.writeFileSync(opt.json, JSON.stringify(results, null, 1));
