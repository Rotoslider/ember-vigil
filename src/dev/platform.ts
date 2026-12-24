/**
 * Platform dev page.
 *   /dev/platform.html?map=sample&biome=verdant
 * Params:
 *   map=sample|big         SAMPLE_MAP_A, or a generated 40×30 stress map
 *   biome=verdant|…        env preset from sampleMapForBiome
 *   power=0..1             base power level (default 1)
 *   grid=1                 show the build grid;  hover=cx,cz[,0|1]  highlight a cell (ok flag)
 *   towers=N               seat N stand-in towers on seeded buildable cells
 *   view=game|top|low|hearth|gate|field   camera preset;  yaw= pitch= dist= tx= tz= override
 *   night=1                dev-only dark lighting to judge the lamps
 *   proc=1                 ignore GLBs, procedural kit only
 *   hud=1                  stats overlay
 * Keys: G grid · [ ] power · click = seat/remove tower · H hud
 * Automation: window.__dev.platform (PlatformHandle), window.__dev.view(name)
 */
import * as THREE from 'three';
import { CELL, type BiomeId, type MapDef } from '../core/types';
import { Rng } from '../core/util';
import { buildPlatform, type PlatformHandle } from '../world/platform';
import { createHarness } from './harness';
import { SAMPLE_MAP_A, sampleMapForBiome } from './sampleMaps';

/** 40×30 stress map: serpentine path, two open fields, lots of pads and structures. */
function bigMap(): MapDef {
  const w = 40, h = 30;
  const rows: string[][] = Array.from({ length: h }, () => Array<string>(w).fill('.'));
  const lv: string[][] = Array.from({ length: h }, () => Array<string>(w).fill('0'));
  const set = (x: number, z: number, c: string): void => { if (x >= 0 && z >= 0 && x < w && z < h) rows[z][x] = c; };
  const rng = new Rng(4242);
  for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) set(x, z, rng.chance(0.16) ? '#' : 'B');
  // serpentine path
  let z = 3;
  let dir = 1;
  const path: [number, number][] = [];
  for (let lane = 0; lane < 5; lane++) {
    const x0 = dir > 0 ? 2 : w - 3, x1 = dir > 0 ? w - 3 : 2;
    for (let x = x0; x !== x1 + dir; x += dir) path.push([x, z]);
    if (lane < 4) for (let k = 1; k <= 5; k++) path.push([x1, z + k]);
    z += 6;
    dir = -dir;
  }
  for (const [x, zz] of path) set(x, zz, '=');
  // open fields
  for (let zz = 10; zz <= 13; zz++) for (let x = 12; x <= 20; x++) set(x, zz, 'o');
  for (let zz = 22; zz <= 25; zz++) for (let x = 22; x <= 30; x++) set(x, zz, 'o');
  // raised terrace on the right third, with ramps where the path crosses its border
  for (let zz = 0; zz < h; zz++) for (let x = 28; x < w; x++) lv[zz][x] = '1';
  set(1, 3, 'E');
  const last = path[path.length - 1];
  set(last[0], last[1], 'H');
  set(last[0] + 1, last[1], 'H');
  set(1, 15, 'X');
  for (let x = 2; x < 3; x++) set(x, 15, '=');
  return {
    id: 'dev_big', name: 'Stress Deck', biome: 'verdant', width: w, height: h,
    cells: rows.map((r) => r.join('')), levels: lv.map((r) => r.join('')),
    entrances: [{ id: 'A', x: 1, z: 3, dir: { x: -1, z: 0 } }],
    exits: [{ id: 'X', x: 1, z: 15, dir: { x: -1, z: 0 } }],
    hearth: { x: last[0], z: last[1] }, coreCount: 8, seed: 99,
    env: { sky: 'clear', timeOfDay: 16.5, sunAzimuthDeg: 120, fogDensity: 0.003 },
  };
}

/** Dev-only stand-in sky + IBL when the engine has not provided an environment yet. */
function devEnvironment(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sunDir: THREE.Vector3, night: boolean): void {
  const skyScene = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { uSun: { value: sunDir.clone().normalize() }, uNight: { value: night ? 1 : 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vDir; uniform vec3 uSun; uniform float uNight;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 zen = mix(vec3(0.16,0.34,0.72), vec3(0.008,0.014,0.04), uNight);
        vec3 hor = mix(vec3(0.72,0.78,0.80), vec3(0.03,0.05,0.09), uNight);
        vec3 gnd = mix(vec3(0.10,0.13,0.10), vec3(0.006,0.008,0.01), uNight);
        vec3 c = h > 0.0 ? mix(hor, zen, pow(h, 0.55)) : mix(hor * 0.6, gnd, pow(-h, 0.35));
        float s = max(dot(d, uSun), 0.0);
        c += mix(vec3(1.0,0.82,0.6) * (pow(s, 600.0) * 30.0 + pow(s, 24.0) * 0.6), vec3(0.3,0.4,0.6) * pow(s, 300.0) * 2.0, uNight);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  skyScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), mat));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(skyScene, 0.02).texture;
  scene.environmentIntensity = night ? 0.7 : 0.85;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), mat.clone());
  (dome.material as THREE.ShaderMaterial).fog = false;
  dome.name = 'dev_sky';
  dome.frustumCulled = false;
  scene.add(dome);
  pmrem.dispose();
}

const h = await createHarness();
const P = h.params;
const biome = (P.get('biome') ?? 'verdant') as BiomeId;
const map = P.get('map') === 'big' ? bigMap() : P.get('map') && P.get('map') !== 'sample' ? SAMPLE_MAP_A : sampleMapForBiome(biome);
const night = P.get('night') === '1';

h.engine.setEnvironment({ ...map.env });
if (night) {
  // dev-only: knock the daylight down so lamp pools and emissives can be judged
  h.engine.sun.intensity = 0.12;
  h.engine.sun.color.set(0x8fa8ff);
  h.engine.scene.traverse((o) => { if ((o as THREE.HemisphereLight).isHemisphereLight) (o as THREE.HemisphereLight).intensity = 0.1; });
  h.engine.scene.fog = new THREE.FogExp2(0x05070c, 0.004);
  h.engine.scene.background = new THREE.Color(0x05070c);
}
if (!h.engine.scene.environment) devEnvironment(h.engine.renderer, h.engine.scene, h.engine.sun.position, night);

// stand-in terrain far below the deck (the terrain module replaces this)
const ground = h.addGround(1200, night ? 0x0c1210 : 0x2c3a2e);
ground.position.y = -9.5;

const platform: PlatformHandle = await buildPlatform(map, { engine: h.engine, assets: h.assets, materials: h.materials, quality: 'ultra' }, {
  forceProcedural: P.get('proc') === '1',
  groundHeightAt: () => -9.5,
});
h.engine.scene.add(platform.root);
h.engine.onUpdate((dt, elapsed) => platform.update(dt, elapsed));

const f = platform.footprint;
const cx = (f.minX + f.maxX) / 2, cz = (f.minZ + f.maxZ) / 2;
const span = Math.max(f.maxX - f.minX, (f.maxZ - f.minZ) * 1.5);
h.engine.cameraRig.setBounds(f.minX - 20, f.minZ - 20, f.maxX + 20, f.maxZ + 20);

const num = (k: string, d: number): number => (P.get(k) !== null ? Number(P.get(k)) : d);
function view(name: string): void {
  const hp = platform.anchors.hearth;
  const presets: Record<string, { x: number; y: number; z: number; d: number; yaw: number; pitch: number }> = {
    game: { x: cx - 2, y: 0, z: cz - 3, d: span * 1.18, yaw: 24, pitch: 54 },
    top: { x: cx, y: 0, z: cz, d: span * 1.12, yaw: 0, pitch: 86 },
    low: { x: cx, y: 0, z: cz, d: span * 0.85, yaw: 38, pitch: 24 },
    hearth: { x: hp.x, y: hp.y + 1, z: hp.z, d: 34, yaw: 30, pitch: 36 },
    gate: { x: 10, y: 1, z: 14, d: 30, yaw: -58, pitch: 30 },
    field: { x: 66, y: 1.5, z: 30, d: 44, yaw: 20, pitch: 44 },
    ramp: { x: 54, y: 1, z: 30, d: 22, yaw: -30, pitch: 34 },
    pad: { x: 34, y: 0.5, z: 50, d: 18, yaw: 28, pitch: 40 },
  };
  const p = presets[name] ?? presets.game;
  h.engine.cameraRig.focus({ x: num('tx', p.x), y: p.y, z: num('tz', p.z) }, { distance: num('dist', p.d), yawDeg: num('yaw', p.yaw), pitchDeg: num('pitch', p.pitch), immediate: true });
}
view(P.get('view') ?? 'game');

// ── state from params
platform.setPower(num('power', 1));
platform.settle();

const towerGroup = new THREE.Group();
h.engine.scene.add(towerGroup);
const towers = new Map<number, THREE.Object3D>();
async function toggleTower(tx: number, tz: number): Promise<void> {
  const key = tz * map.width + tx;
  const existing = towers.get(key);
  if (existing) {
    towerGroup.remove(existing);
    towers.delete(key);
    platform.setCellOccupied(tx, tz, false);
    return;
  }
  if (!platform.grid.buildable[key]) return;
  const obj = await h.assets.load('tower_sentry_mk1');
  obj.position.copy(platform.cellToWorld(tx, tz));
  towerGroup.add(obj);
  towers.set(key, obj);
  platform.setCellOccupied(tx, tz, true);
}
const nTowers = num('towers', 0);
if (nTowers > 0) {
  const rng = new Rng(7);
  const cells: number[] = [];
  platform.grid.buildable.forEach((b, i) => { if (b) cells.push(i); });
  rng.shuffle(cells);
  for (const c of cells.slice(0, nTowers)) await toggleTower(c % map.width, Math.floor(c / map.width));
}

let gridOn = P.get('grid') === '1';
let hover: { cx: number; cz: number; ok: boolean } | null = null;
const hoverParam = P.get('hover');
if (hoverParam) {
  const [hx, hz, ok] = hoverParam.split(',').map(Number);
  hover = { cx: hx, cz: hz, ok: ok === undefined ? platform.grid.buildable[hz * map.width + hx] === 1 && !towers.has(hz * map.width + hx) : ok === 1 };
}
const refreshGrid = (): void => platform.showBuildGrid(gridOn, { hover });
refreshGrid();
platform.settle();

// ── interaction
h.engine.canvas.addEventListener('pointermove', (e) => {
  const r = h.engine.canvas.getBoundingClientRect();
  const ray = h.engine.rayFromNdc(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
  const hit = platform.pickCell(ray);
  hover = hit ? { cx: hit.cx, cz: hit.cz, ok: platform.grid.buildable[hit.cz * map.width + hit.cx] === 1 && !towers.has(hit.cz * map.width + hit.cx) } : null;
  if (gridOn) refreshGrid();
});
h.engine.canvas.addEventListener('click', () => {
  if (hover) void toggleTower(hover.cx, hover.cz).then(refreshGrid);
});
let power = num('power', 1);
const hud = document.createElement('pre');
hud.style.cssText = 'position:fixed;left:10px;top:8px;margin:0;color:#9fe8ff;font:12px/1.35 monospace;text-shadow:0 1px 2px #000;pointer-events:none;white-space:pre';
hud.style.display = P.get('hud') === '1' ? 'block' : 'none';
document.body.appendChild(hud);
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyG') { gridOn = !gridOn; refreshGrid(); }
  if (e.code === 'BracketLeft') { power = Math.max(0, power - 0.125); platform.setPower(power); }
  if (e.code === 'BracketRight') { power = Math.min(1, power + 0.125); platform.setPower(power); }
  if (e.code === 'KeyH') hud.style.display = hud.style.display === 'none' ? 'block' : 'none';
});
let acc = 0;
h.engine.onUpdate((dt) => {
  acc += dt;
  if (acc < 0.25 || hud.style.display === 'none') return;
  acc = 0;
  const s = platform.stats;
  const info = h.engine.renderer.info.render;
  hud.textContent = [
    `${map.name} ${map.width}×${map.height}  biome ${map.biome}`,
    `kit draw calls ${s.drawCalls}  instances ${s.instances}  kit tris ${(s.triangles / 1e6).toFixed(2)}M`,
    `frame calls ${info.calls}  frame tris ${(info.triangles / 1e6).toFixed(2)}M`,
    `lamp posts ${s.lampPosts}  real lights ${s.realLights}`,
    `GLB pieces: ${s.glbPieces.length ? s.glbPieces.join(', ') : 'none (procedural kit)'}  hearth ${s.hearthFromGlb ? 'glb' : 'proc'}  portals ${s.portalsFromGlb ? 'glb' : 'proc'}`,
    `power ${platform.power.toFixed(2)}   [G] grid  [ ] power  click seat tower`,
    hover ? `hover ${hover.cx},${hover.cz} ${hover.ok ? 'ok' : 'blocked'}  y=${platform.cellToWorld(hover.cx, hover.cz).y.toFixed(2)}` : '',
  ].join('\n');
});

Object.assign(window.__dev as Record<string, unknown>, {
  platform, map, view, toggleTower,
  setGrid(on: boolean, hv?: { cx: number; cz: number; ok: boolean } | null) { gridOn = on; hover = hv ?? null; refreshGrid(); },
  cellCentre: (x: number, z: number) => ({ x: (x + 0.5) * CELL, z: (z + 0.5) * CELL }),
});
h.ready();
