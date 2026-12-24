/**
 * Model zoo: every enemy and tower rig alive in the real view systems, on a flat test range driven by the real sim.
 *   ?enemy=<kind>            a file of that kind walking past the camera
 *        &carry=1 elite=1 shielded=1 hurt=1 cloak=1 (keep Shades cloaked) n=<count> slow=0..0.7
 *   ?tower=<kind>&mk=1..3    that tower built, aiming and firing at pacing targets; look('rail3') swaps it   &target=<enemy kind> jam=1
 *   ?all=enemies             line-up of all 15 kinds pacing up and down (carry/elite/shielded apply)
 *   ?all=towers              11 kinds x 3 marks, traffic running between the rows
 *   &view=side|34|front|rear|top|wide|free  &dist=<m>  &speed=<x>  &biome=...  &systems=...
 *   &look=<enemy kind>|<tower kind><mk>   which exhibit the camera follows in a line-up
 *   &solo=1                  only the followed exhibit of an enemy line-up is on the range
 *   &manual=1                no render loop: the page only advances through __dev.step(seconds)
 * window.__dev adds { sim, view, look(name, view?, dist?), step(seconds), kill(kind?), shock(seconds), set(param, value), exhibits() }.
 */
import * as THREE from 'three';
import { createHarness } from './harness';
import { buildWorld } from '../world';
import { createSim, type EnemyState, type TowerState } from '../sim';
import { createMissionView, VIEW_SYSTEMS, type FrameInfo, type ViewSystemName } from '../view';
import { createVfx } from '../vfx';
import { createAudio } from '../audio';
import { ENEMIES } from '../data';
import { CELL, DEFAULT_SETTINGS, ENEMY_KINDS, SIM_DT, TOWER_KINDS } from '../core/types';
import type { BiomeId, EnemyKind, MapDef, SpawnGroup, TowerKind } from '../core/types';
import type { AudioApi } from '../core/engine';

const params = new URLSearchParams(location.search);
const manual = params.get('manual') === '1';
const h = await createHarness({ start: !manual });
const flag = (k: string): boolean => params.get(k) === '1';
const asEnemy = (s: string | null): EnemyKind | null => ((ENEMY_KINDS as readonly string[]).includes(s ?? '') ? (s as EnemyKind) : null);
const asTower = (s: string | null): TowerKind | null => ((TOWER_KINDS as readonly string[]).includes(s ?? '') ? (s as TowerKind) : null);

type Mode = 'enemy' | 'tower' | 'enemies' | 'towers';
const oneEnemy = asEnemy(params.get('enemy'));
const oneTower = asTower(params.get('tower'));
const mode: Mode = params.get('all') === 'towers' ? 'towers' : params.get('all') === 'enemies' ? 'enemies' : oneTower ? 'tower' : 'enemy';
const speed = Number(params.get('speed') ?? 1);

// ── the range: a flat strip, portal on the left, Hearth and exit on the right
const W = 36;
const row = (c: string, left = '.', right = '.'): string => left + c.repeat(W - 2) + right;
const path = `E${'='.repeat(W - 6)}HH==X`.slice(0, W);
const cells = mode === 'enemies' ? [row('.'), ...Array.from({ length: 5 }, () => row('o')), path, row('.')]
  : mode === 'towers' ? [row('.'), row('='), row('B'), row('='), row('B'), row('='), row('B'), path, row('.')]
    : [row('.'), row('B'), path, row('B'), row('.')];
const pathZ = cells.indexOf(path);
const midX = (W * CELL) / 2;
const laneZ = (pathZ + 0.5) * CELL;
const map: MapDef = {
  id: 'zoo', name: 'Zoo', biome: (params.get('biome') ?? 'verdant') as BiomeId, width: W, height: cells.length, cells,
  entrances: [{ id: 'A', x: 0, z: pathZ, dir: { x: -1, z: 0 } }],
  exits: [{ id: 'X', x: W - 1, z: pathZ, dir: { x: 1, z: 0 } }],
  hearth: { x: W - 5, z: pathZ }, coreCount: 12,
  airLanes: [{ id: 'air', points: [{ x: 0, z: pathZ }, { x: W / 2, z: pathZ }, { x: W - 5, z: pathZ }, { x: W - 1, z: pathZ }] }],
  env: { sky: 'clear', timeOfDay: 14, sunAzimuthDeg: 200, fogDensity: 0.001, weather: 'none', weatherIntensity: 0 },
  seed: 7, meta: { author: 'campaign', description: 'Model review range.' },
};

const vfx = createVfx(h.engine);
let audio: AudioApi;
try { audio = createAudio(); } catch { audio = new Proxy({}, { get: () => new Proxy(() => undefined, { get: () => () => undefined }) }) as AudioApi; }
const world = await buildWorld(map, { engine: h.engine, assets: h.assets, materials: h.materials, vfx, quality: 'ultra' });
const sim = createSim({
  map, difficulty: 'warden', seed: 5, startFlux: 1e6, waveCount: 0, interWaveTime: 1,
  allowedTowers: [...TOWER_KINDS], allowedAbilities: [], mutators: [], tech: [], missionId: 'zoo',
});
const wanted = params.get('systems')?.split(',').filter((s): s is ViewSystemName => (VIEW_SYSTEMS as readonly string[]).includes(s));
const view = await createMissionView({ engine: h.engine, world, assets: h.assets, materials: h.materials, vfx, audio, sim, settings: { ...DEFAULT_SETTINGS, cameraShake: 0 } }, { systems: wanted });
await view.init();

// ── traffic
const group = (kind: EnemyKind, count: number, delay = 0): SpawnGroup => ({
  kind, count, delay, entrance: ENEMIES[kind].flying ? 'air' : 'A', elite: flag('elite'),
  interval: Math.max(0.5, (ENEMIES[kind].radius * 4.2 + 1.5) / ENEMIES[kind].speed),
});
const targetKind = asEnemy(params.get('target')) ?? 'thrall';
function plan(): SpawnGroup[] {
  if (mode === 'enemy') return [group(oneEnemy ?? 'thrall', Number(params.get('n') ?? 5))];
  if (mode === 'enemies') return ENEMY_KINDS.map((k, i) => group(k, 1, i * 0.05));
  if (mode === 'tower') return [group(targetKind, 4), group('wisp', 3)];
  return [group('thrall', 14), group('husk', 4, 0.5), group('wisp', 8, 0.2)];
}
let armed = -1;
/** Plan the coming wave before the countdown can start one of the sim's own. */
function arm(): void {
  const index = sim.state.wave.index + 1;
  if (index === armed) return;
  armed = index;
  sim.setWavePlan({ index, groups: plan(), stratagems: [], source: 'script' });
}

const doomed = new Set<number>();
interface Pace { x: number; z: number; dir: number; yaw: number }
const paces = new Map<number, Pace>();
let slotX = 4;
/** Give a line-up unit its own lane, spaced by body size. */
function pace(e: EnemyState): Pace {
  let p = paces.get(e.id);
  if (!p) {
    const w = Math.max(2.6, ENEMIES[e.kind].radius * 2.9 + (ENEMIES[e.kind].flying ? 1.5 : 0));
    p = { x: slotX + w / 2, z: CELL * 1.5, dir: 1, yaw: 0 };
    slotX += w;
    paces.set(e.id, p);
  }
  return p;
}
let focus = params.get('look') ?? (mode === 'enemies' ? 'thrall' : mode === 'towers' ? 'sentry1' : '');
const spanZ = [CELL * 1.6, CELL * 5.4];

/** Everything the sim would not do on its own: keep the exhibits alive, loaded and on their marks. */
function direct(): void {
  const es = sim.state.enemies;
  arm();
  if (!es.length && !sim.state.wave.inProgress) sim.callNextWave();
  const slow = Number(params.get('slow') ?? 0);
  for (const e of es) {
    if (e.dead || doomed.has(e.id)) continue;
    if (mode === 'tower' || mode === 'towers') e.maxHp = e.hp = 1e7;
    if (slow) e.slow = slow;
    if (flag('shielded') && e.maxShield <= 0) { e.maxShield = e.shield = e.maxHp * 0.5; e.nativeShield = e.maxShield; }
    if (flag('shielded')) e.shield = e.maxShield * 0.7;
    if (!flag('cloak') && ENEMIES[e.kind].abilities.some((a) => a.type === 'cloak')) { e.revealT = 99; e.cloaked = e.revealed = false; }
    if (flag('hurt')) e.hp = e.maxHp * 0.6;
    if (flag('carry')) load(e);
    if (mode === 'tower') {
      // pace up and down in front of the tower, never leaving its range
      const c = CELL * 14.5;
      const p = paces.get(e.id) ?? { x: c - 9 + ((e.id * 5.3) % 18), z: laneZ + (e.id % 3 - 1) * 0.9, dir: e.id % 2 ? 1 : -1, yaw: 0 };
      paces.set(e.id, p);
      e.px = p.x; e.pz = p.z;
      p.x += p.dir * ENEMIES[e.kind].speed * (1 - e.slow) * SIM_DT;
      const span = sim.state.towers[0]?.kind === 'mortar' ? 20 : 9; // the mortar has a dead zone
      if (p.x > c + span) p.dir = -1; else if (p.x < c - span) p.dir = 1;
      p.yaw += ((p.dir * Math.PI) / 2 - p.yaw) * Math.min(1, 6 * SIM_DT);
      e.x = p.x; e.z = p.z; e.heading = p.yaw; e.mode = 'advance'; e.laneS = 0; e.stuckT = 0;
    } else if (mode === 'towers') {
      // run a loop between the rows instead of leaving
      const p = paces.get(e.id) ?? { x: CELL * 2 + ((e.id * 7.31) % (CELL * (W - 5))), z: CELL * (1.5 + 2 * (e.id % 3)), dir: e.id % 2 ? 1 : -1, yaw: 0 };
      paces.set(e.id, p);
      e.px = p.x; e.pz = p.z;
      p.x += p.dir * ENEMIES[e.kind].speed * SIM_DT;
      if (p.x > CELL * (W - 3) || p.x < CELL * 1.5) p.dir = -p.dir;
      e.x = p.x; e.z = p.z; e.heading = (p.dir * Math.PI) / 2; e.mode = 'advance'; e.laneS = 0; e.stuckT = 0;
    } else if (mode === 'enemies') {
      const p = pace(e);
      e.px = p.x; e.pz = p.z;
      const v = ENEMIES[e.kind].speed * (e.shock > 0 ? 0 : 1 - e.slow);
      p.z += p.dir * v * SIM_DT;
      if (p.z > spanZ[1]) p.dir = -1; else if (p.z < spanZ[0]) p.dir = 1;
      const want = p.dir > 0 ? 0 : Math.PI;
      p.yaw += (want - p.yaw) * Math.min(1, 6 * SIM_DT);
      e.heading = p.yaw;
      if (!e.flying) { e.y = e.py = sim.heightAt(p.x, p.z); }
      e.x = p.x; e.z = p.z; e.laneS = 0; e.stuckT = 0; e.mode = 'advance';
      if (ENEMIES[e.kind].locomotion === 'burrow') e.burrowed = sim.state.time % 12 > 7;
      if (flag('solo') && e.kind !== focus) e.y = e.py = -60;
    }
  }
}
/** Hand the unit as many cores as it can hold and send it for the exit. */
function load(e: EnemyState): void {
  const cap = ENEMIES[e.kind].carry;
  for (const c of sim.state.cores) {
    if (e.carrying >= cap) break;
    if (c.state !== 'home') continue;
    c.state = 'carried'; c.carrierId = e.id; c.carryIdx = e.carrying++;
  }
  if (e.carrying > 0) e.mode = 'flee';
}

// ── towers
arm();
const spots = new Map<string, TowerState>();
function build(kind: TowerKind, mk: number, cx: number, cz: number): void {
  const id = sim.build(kind, cx, cz);
  if (id === null) { console.warn(`zoo: cannot build ${kind} at ${cx},${cz}`, sim.canBuild(kind, cx, cz).reason); return; }
  const get = (): TowerState => sim.state.towers.find((t) => t.id === id)!;
  for (let l = 1; l < mk; l++) {
    for (let guard = 0; get().state !== 'active' && guard < 2000; guard++) { sim.step(); direct(); }
    sim.upgrade(id);
  }
  spots.set(`${kind}${mk}`, get());
}
if (mode === 'tower' && oneTower) build(oneTower, Number(params.get('mk') ?? 1), 14, pathZ - 1);
if (mode === 'towers') TOWER_KINDS.forEach((k, i) => { for (let m = 1; m <= 3; m++) build(k, m, 2 + i * 3, m * 2); });
if (!flag('raw')) for (const t of sim.state.towers) { let guard = 0; while (t.state !== 'active' && guard++ < 2000) { sim.step(); direct(); } }

const pre = Number(params.get('t') ?? (mode === 'enemy' ? 30 / ENEMIES[oneEnemy ?? 'thrall'].speed + 1 : mode === 'enemies' ? 2 : 6));
for (let i = 0; i < pre / SIM_DT; i++) { sim.step(); direct(); }
sim.drainEvents();
for (const t of sim.state.towers) world.setCellOccupied(t.cx, t.cz, true);
view.resync();

// ── camera: glued to one exhibit
let angle = params.get('view') ?? '34';
let zoom = Number(params.get('dist') ?? 0);
let followId = 0;
/** Mission time until which the camera stays where a unit was killed. */
let hold = 0;
const aim = new THREE.Vector3();
const off = new THREE.Vector3();
const lastAim = new THREE.Vector3(midX, 1, laneZ);
const cam = h.engine.camera;
const ANGLES: Record<string, [number, number]> = { side: [90, 8], 34: [40, 22], front: [0, 8], rear: [180, 25], top: [60, 70], game: [35, 52] };
const free = angle === 'free';
if (!free) {
  h.engine.cameraRig.setEnabled(false);
  h.engine.cameraRig.update = () => {
    if (angle === 'wide') { // the whole line-up in one frame
      const len = mode === 'enemies' ? slotX : W * CELL;
      aim.set(len / 2, 0, map.height * CELL * 0.45);
      cam.position.set(aim.x, len * (zoom || 0.36), aim.z + len * 0.62);
      cam.lookAt(aim);
      return;
    }
    let dist = zoom, yaw = 0;
    if (mode === 'enemy' || mode === 'enemies') {
      const kind = mode === 'enemy' ? oneEnemy ?? 'thrall' : asEnemy(focus) ?? 'thrall';
      const alive = sim.state.time < hold ? [] : sim.state.enemies.filter((e) => e.kind === kind);
      const e = alive.find((q) => q.id === followId) ?? alive[Math.floor(alive.length / 2)];
      if (e) {
        followId = e.id;
        if (!view.ctx.query.enemies.position(e.id, aim)) aim.set(e.x, e.y, e.z);
        yaw = mode === 'enemy' ? Math.PI / 2 : paces.get(e.id)?.dir === -1 ? Math.PI : 0;
        aim.y += ENEMIES[kind].radius * 0.75;
        lastAim.copy(aim);
      } else aim.copy(lastAim);
      dist ||= 3 + ENEMIES[kind].radius * 3.4;
    } else {
      const t = mode === 'tower' ? sim.state.towers[0] : spots.get(focus) ?? sim.state.towers[0];
      aim.set(t.x, t.y + 2.2, t.z);
      dist ||= 11;
    }
    const [a, p] = ANGLES[angle] ?? ANGLES['34'];
    const ya = yaw + (a * Math.PI) / 180, pi = (p * Math.PI) / 180;
    off.set(Math.sin(ya) * Math.cos(pi), Math.sin(pi), Math.cos(ya) * Math.cos(pi)).multiplyScalar(dist);
    cam.position.copy(aim).add(off);
    cam.lookAt(aim);
  };
}

/** Single-tower page: replace the exhibit ('rail3') without reloading. */
function swap(name: string): void {
  const m = /^([a-z]+)([123])$/.exec(name);
  const kind = asTower(m?.[1] ?? null);
  if (!m || !kind || spots.has(name)) return;
  for (const t of [...sim.state.towers]) sim.sell(t.id);
  spots.clear();
  build(kind, Number(m[2]), 14, pathZ - 1);
  let guard = 0;
  while (sim.state.towers[0]?.state !== 'active' && guard++ < 2000) { sim.step(); direct(); }
  sim.drainEvents();
  view.resync();
}

// ── loop
let acc = 0;
const frame: FrameInfo = { dt: 0, gameDt: 0, alpha: 0, time: 0, speed, paused: false };
h.engine.onUpdate((dt, elapsed) => {
  acc += dt * speed;
  let steps = 0;
  while (acc >= SIM_DT && steps++ < 12) { acc -= SIM_DT; sim.step(); direct(); }
  if (acc > SIM_DT) acc = 0;
  frame.dt = dt; frame.gameDt = dt * speed; frame.alpha = acc / SIM_DT; frame.time = sim.state.time + acc - SIM_DT;
  view.frame(sim.drainEvents(), frame);
  world.update(dt, elapsed);
  vfx.update(dt);
});

const renderFrame = (h.engine as unknown as { renderFrame(dt: number): void }).renderFrame.bind(h.engine);
const step = (seconds: number, fps = 60): void => { for (let i = Math.max(1, Math.round(seconds * fps)); i > 0; i--) renderFrame(1 / fps); };
Object.assign(window.__dev as Record<string, unknown>, {
  sim, world, view, vfx, audio, map, step,
  look: (name: string, v?: string, d?: number) => {
    if (name !== focus) hold = 0;
    if (mode === 'tower' && name) swap(name);
    focus = name; followId = 0; if (v) angle = v; zoom = d ?? 0;
  },
  kill: (kind?: EnemyKind) => {
    hold = sim.state.time + 7;
    for (const e of sim.state.enemies) if (!kind || e.kind === kind) { doomed.add(e.id); e.shield = 0; e.maxHp = 100; e.hp = 0.1; e.burn = 1; e.burnDps = 1e4; }
  },
  shock: (s: number) => { for (const e of sim.state.enemies) e.shock = s; },
  set: (k: string, v: string) => params.set(k, v),
  exhibits: () => [...spots.keys()],
});
if (manual) step(1);
h.ready();
