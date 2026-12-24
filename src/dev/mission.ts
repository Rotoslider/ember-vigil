/**
 * Mission sandbox: a REAL mission (world + sim + whatever view systems exist) with an auto-builder.
 * Params: biome, speed, t (seconds to fast-forward first), auto=1|0, towers=a,b,c, cam=gameplay|hero|top|hearth,
 * systems=enemies,towers,actors,feedback, wave=<n> (fast-forward until that wave is running), diff, seed, flux.
 * window.__dev = { sim, world, view, engine, vfx, audio, build(kind,cx,cz), spawnAll() }
 */
import { createHarness } from './harness';
import { sampleMapForBiome } from './sampleMaps';
import { buildWorld } from '../world';
import { createSim } from '../sim';
import { createMissionView, VIEW_SYSTEMS, type ViewSystemName } from '../view';
import { createVfx } from '../vfx';
import { createAudio } from '../audio';
import { TOWERS } from '../data';
import { ABILITY_KINDS, CELL, DEFAULT_SETTINGS, SIM_DT, TOWER_KINDS, cellAt } from '../core/types';
import type { BiomeId, DifficultyId, TowerKind } from '../core/types';
import type { AudioApi } from '../core/engine';
import type { FrameInfo } from '../view';

const h = await createHarness();
const P = h.params;
const biome = (P.get('biome') ?? 'verdant') as BiomeId;
const map = sampleMapForBiome(biome);
const speed = Number(P.get('speed') ?? 1);
const auto = P.get('auto') !== '0';
const towerKinds = (P.get('towers')?.split(',').filter((k) => (TOWER_KINDS as readonly string[]).includes(k)) as TowerKind[] | undefined) ?? [...TOWER_KINDS];

const vfx = createVfx(h.engine);
let audio: AudioApi;
try {
  audio = createAudio();
  void audio.resume().catch(() => undefined);
} catch (e) {
  console.warn('audio unavailable', e);
  audio = new Proxy({}, { get: () => new Proxy(() => undefined, { get: () => () => undefined }) }) as AudioApi;
}
const world = await buildWorld(map, { engine: h.engine, assets: h.assets, materials: h.materials, vfx, quality: 'ultra' });
const sim = createSim({
  map, difficulty: (P.get('diff') ?? 'warden') as DifficultyId, seed: Number(P.get('seed') ?? 1337),
  startFlux: Number(P.get('flux') ?? 4000), waveCount: 20, interWaveTime: 6,
  allowedTowers: [...TOWER_KINDS], allowedAbilities: [...ABILITY_KINDS], mutators: [], tech: [], missionId: 'sandbox',
});
const wanted = P.get('systems')?.split(',').filter((s): s is ViewSystemName => (VIEW_SYSTEMS as readonly string[]).includes(s));
const view = await createMissionView({ engine: h.engine, world, assets: h.assets, materials: h.materials, vfx, audio, sim, settings: { ...DEFAULT_SETTINGS } }, { systems: wanted });
await view.init();

// ── auto-builder: best-covered pads first, cycling through the allowed towers, then upgrades
const pathPts: { x: number; z: number }[] = [];
for (const e of map.entrances) pathPts.push(...sim.pathPreview(e.id));
pathPts.push(...sim.exitPreview());
const pads: { cx: number; cz: number; score: number }[] = [];
for (let cz = 0; cz < map.height; cz++) for (let cx = 0; cx < map.width; cx++) {
  if (cellAt(map, cx, cz) !== 'B') continue;
  const x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL;
  let score = 0;
  for (const p of pathPts) if ((p.x - x) ** 2 + (p.z - z) ** 2 < 15 * 15) score++;
  pads.push({ cx, cz, score });
}
pads.sort((a, b) => b.score - a.score);
let padI = 0, kindI = 0, autoT = 0;
function autoBuild(): void {
  if (!auto) return;
  autoT += SIM_DT;
  if (autoT < 1.5) return;
  autoT = 0;
  const kind = towerKinds[kindI % towerKinds.length];
  if (padI < pads.length && padI < 26 && sim.state.flux >= TOWERS[kind].levels[0].cost) {
    const p = pads[padI++];
    if (sim.build(kind, p.cx, p.cz)) kindI++;
  } else {
    const t = sim.state.towers.find((tw) => tw.state === 'active' && tw.level < 2 && (sim.towerStats(tw.id)?.canUpgrade ?? false));
    if (t) sim.upgrade(t.id);
  }
  if (!sim.state.wave.inProgress && sim.state.wave.canCallEarly && sim.state.towers.length >= 4) sim.callNextWave();
}

// ── fast-forward (no rendering), then resync the view
const ffSeconds = Number(P.get('t') ?? 0);
const ffWave = P.get('wave') ? Number(P.get('wave')) : -1;
let guardTicks = 0;
while ((sim.state.time < ffSeconds || (ffWave >= 0 && sim.state.wave.index < ffWave)) && sim.state.outcome === 'playing' && guardTicks++ < 200000) {
  sim.step();
  autoBuild();
  sim.drainEvents();
}
for (const t of sim.state.towers) world.setCellOccupied(t.cx, t.cz, true);
view.resync();

// ── camera
const mx = (map.width * CELL) / 2, mz = (map.height * CELL) / 2;
h.engine.cameraRig.setBounds(0, 0, map.width * CELL, map.height * CELL);
const cam = P.get('cam') ?? 'gameplay';
const hearth = world.anchors.hearth;
if (cam === 'hero') h.engine.cameraRig.focus({ x: hearth.x + 10, y: 2, z: hearth.z - 14 }, { distance: 36, yawDeg: 35, pitchDeg: 24, immediate: true });
else if (cam === 'hearth') h.engine.cameraRig.focus({ x: hearth.x, y: 1, z: hearth.z }, { distance: 30, yawDeg: 20, pitchDeg: 40, immediate: true });
else if (cam === 'top') h.engine.cameraRig.focus({ x: mx, y: 0, z: mz }, { distance: 150, yawDeg: 0, pitchDeg: 85, immediate: true });
else h.engine.cameraRig.focus({ x: mx, y: 0, z: mz }, { distance: Number(P.get('dist') ?? 100), yawDeg: Number(P.get('yaw') ?? 30), pitchDeg: 52, immediate: true });

// ── live loop
let acc = 0;
const frame: FrameInfo = { dt: 0, gameDt: 0, alpha: 0, time: 0, speed, paused: false };
h.engine.onUpdate((dt, elapsed) => {
  acc += dt * speed;
  let steps = 0;
  while (acc >= SIM_DT && steps++ < 12) {
    acc -= SIM_DT;
    if (sim.state.outcome === 'playing') { sim.step(); autoBuild(); }
  }
  if (acc > SIM_DT) acc = 0;
  frame.dt = dt;
  frame.gameDt = dt * speed;
  frame.alpha = acc / SIM_DT;
  frame.time = sim.state.time + acc - SIM_DT;
  view.frame(sim.drainEvents(), frame);
  world.update(dt, elapsed);
  vfx.update(dt);
});

Object.assign(window.__dev as Record<string, unknown>, {
  sim, world, view, vfx, audio, map,
  build: (kind: TowerKind, cx: number, cz: number) => sim.build(kind, cx, cz),
});
h.ready();
