/**
 * Terrain look-dev page.
 *   /dev/terrain.html?biome=verdant|glacier|dunes|caldera|orbital&seed=1337
 *     &cam=gameplay|hero|top|wide   (&yaw=&pitch=&dist=&tx=&ty=&tz= override)
 *     &env=preset|map   (default preset: BIOME_PRESETS[biome].env)   &time=17.5   &quality=ultra
 *     &box=0 (hide the grey platform stand-in)   &sky=0 (no dev sky dome)   &ui=0   &demo=1 (stamp everything)
 * Hooks for tools/shot.mjs --eval:  __dev.terrain (TerrainHandle), __dev.demo(), __dev.scorch(x,z,r),
 *   __dev.trailLine(x0,z0,x1,z1), __dev.impulse(x,z,r,s), __dev.creep(amount), __dev.power(level), __dev.cam(name)
 * Mouse: click = scorch · shift+click = impulse · alt+drag = trail.
 */
import * as THREE from 'three';
import { CELL, LEVEL_H, levelAt, type BiomeId, BIOMES } from '../core/types';
import { BIOME_PRESETS, buildTerrain } from '../world/terrain';
import { createHarness } from './harness';
import { sampleMapForBiome } from './sampleMaps';

const h = await createHarness();
const P = h.params;
const biome = (BIOMES as readonly string[]).includes(P.get('biome') ?? '') ? (P.get('biome') as BiomeId) : 'verdant';
const preset = BIOME_PRESETS[biome];
const base = sampleMapForBiome(biome);
const map = { ...base, seed: P.has('seed') ? Number(P.get('seed')) : base.seed };
const env = P.get('env') === 'map' ? { ...preset.env, ...map.env } : { ...preset.env };
if (P.has('skyp')) env.sky = P.get('skyp') as typeof env.sky;
if (P.has('exp')) env.exposure = Number(P.get('exp'));
if (P.has('time')) env.timeOfDay = Number(P.get('time'));
if (P.has('az')) env.sunAzimuthDeg = Number(P.get('az'));
h.engine.setEnvironment(env);
const scene = h.engine.scene;

// dev-only sky dome when the engine has no sky yet (baseline engine = flat colour background)
if (P.get('sky') !== '0' && scene.background instanceof THREE.Color) {
  const zenith: Record<BiomeId, string> = { verdant: '#3d6f8f', glacier: '#27405f', dunes: '#6f6a86', caldera: '#1c1114', orbital: '#010206' };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1900, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uH: { value: new THREE.Color(env.fogColor) }, uZ: { value: new THREE.Color(zenith[biome]) } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying vec3 vD; uniform vec3 uH; uniform vec3 uZ; void main(){ float t = pow(clamp(vD.y, 0.0, 1.0), 0.55); gl_FragColor = vec4(mix(uH, uZ, t), 1.0); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }',
    }),
  );
  sky.renderOrder = -1000;
  sky.frustumCulled = false;
  h.engine.onUpdate(() => sky.position.copy(h.engine.camera.position));
  scene.add(sky);
}

const t0 = performance.now();
const terrain = await buildTerrain(map, { engine: h.engine, assets: h.assets, materials: h.materials, quality: (P.get('quality') as never) ?? 'ultra' });
scene.add(terrain.root);
const buildMs = Math.round(performance.now() - t0);

// grey box stand-in for the platform (deck slabs + a pillar every third cell)
if (P.get('box') !== '0') {
  const cells: { x: number; z: number; y: number }[] = [];
  for (let z = 0; z < map.height; z++) for (let x = 0; x < map.width; x++) {
    if (map.cells[z][x] !== '.') cells.push({ x: (x + 0.5) * CELL, z: (z + 0.5) * CELL, y: levelAt(map, x, z) * LEVEL_H });
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0x6d7278, roughness: 0.7, metalness: 0.3 });
  const deck = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, 0.7, CELL), mat, cells.length);
  const m4 = new THREE.Matrix4();
  cells.forEach((c, i) => deck.setMatrixAt(i, m4.makeTranslation(c.x, c.y - 0.35, c.z)));
  deck.castShadow = deck.receiveShadow = true;
  const pil = cells.filter((c) => Math.round(c.x / CELL) % 3 === 0 && Math.round(c.z / CELL) % 3 === 0);
  const pillars = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.6, 1, 10), mat, pil.length);
  const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  pil.forEach((c, i) => {
    const g = terrain.heightAt(c.x, c.z) - 0.6;
    const len = c.y - 0.7 - g;
    pillars.setMatrixAt(i, m4.compose(p.set(c.x, g + len / 2, c.z), q, s.set(1, len, 1)));
  });
  pillars.castShadow = pillars.receiveShadow = true;
  scene.add(deck, pillars);
}

const cx = (map.width * CELL) / 2, cz = (map.height * CELL) / 2;
const CAMS: Record<string, { distance: number; yawDeg: number; pitchDeg: number; y: number }> = {
  gameplay: { distance: 100, yawDeg: 32, pitchDeg: 52, y: 0 },
  hero: { distance: 88, yawDeg: 205, pitchDeg: 7, y: 5 },
  top: { distance: 170, yawDeg: 0, pitchDeg: 88, y: 0 },
  wide: { distance: 260, yawDeg: 70, pitchDeg: 20, y: 0 },
};
if (biome === 'orbital') CAMS.hero = { distance: 105, yawDeg: 40, pitchDeg: 9, y: 4 };
function cam(name: string): void {
  const c = CAMS[name] ?? CAMS.gameplay;
  const num = (k: string, d: number): number => (P.has(k) ? Number(P.get(k)) : d);
  h.engine.cameraRig.focus(
    { x: num('tx', cx), y: num('ty', c.y), z: num('tz', cz) },
    { distance: num('dist', c.distance), yawDeg: num('yaw', c.yawDeg), pitchDeg: num('pitch', c.pitchDeg), immediate: true },
  );
}
h.engine.cameraRig.setBounds(-200, -200, map.width * CELL + 200, map.height * CELL + 200);
cam(P.get('cam') ?? 'gameplay');
h.engine.onUpdate((dt, elapsed) => terrain.update(dt, elapsed));

const dev = {
  terrain,
  buildMs,
  cam,
  scorch: (x: number, z: number, r = 5, s = 1) => terrain.scorch({ x, y: terrain.heightAt(x, z), z }, r, s),
  impulse: (x: number, z: number, r = 14, s = 1.5) => terrain.impulse({ x, y: terrain.heightAt(x, z), z }, r, s),
  trailLine(x0: number, z0: number, x1: number, z1: number, r = 0.9) {
    const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (r * 0.6));
    for (let i = 0; i <= n; i++) {
      const t = i / n, wob = Math.sin(t * 9) * 1.2;
      terrain.trail({ x: x0 + (x1 - x0) * t + wob, y: 0, z: z0 + (z1 - z0) * t - wob }, r * (0.8 + 0.4 * Math.sin(i * 1.7) ** 2));
    }
  },
  creep: (amount: number) => map.entrances.forEach((e) => terrain.setCreep(e.id, amount)),
  power: (level: number) => terrain.setPower(level),
  /** Stamp a bit of everything in the open pocket west of the field and south of the deck. */
  demo() {
    dev.scorch(13, 36, 6);
    dev.scorch(21, 43, 3.5, 0.8);
    dev.scorch(60, 84, 7);
    dev.trailLine(2, 22, 26, 46);
    dev.trailLine(30, 80, 76, 90, 1.2);
    dev.creep(0.85);
  },
};
Object.assign(window.__dev as object, dev);

// mouse stamping: march the pick ray against heightAt
const pick = (ev: MouseEvent): THREE.Vector3 | null => {
  const r = h.engine.rayFromNdc((ev.clientX / window.innerWidth) * 2 - 1, -(ev.clientY / window.innerHeight) * 2 + 1);
  const p = new THREE.Vector3();
  for (let t = 1; t < 900; t += 0.5) {
    r.at(t, p);
    if (p.y <= terrain.heightAt(p.x, p.z)) return p;
  }
  return null;
};
let dragging = false;
h.engine.canvas.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0) return;
  const p = pick(ev);
  if (!p) return;
  if (ev.altKey) { dragging = true; terrain.trail(p, 1); }
  else if (ev.shiftKey) terrain.impulse(p, 16, 1.6);
  else terrain.scorch(p, 4 + Math.random() * 4, 1);
});
window.addEventListener('pointerup', () => (dragging = false));
h.engine.canvas.addEventListener('pointermove', (ev) => {
  if (!dragging) return;
  const p = pick(ev);
  if (p) terrain.trail(p, 1);
});

if (P.get('ui') !== '0') {
  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;left:10px;top:10px;display:flex;gap:6px;flex-wrap:wrap;max-width:70vw;font:12px system-ui;z-index:5';
  const btn = (label: string, fn: () => void): void => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = 'background:#11161ccc;color:#cfe8f5;border:1px solid #3a4a58;border-radius:4px;padding:4px 8px;cursor:pointer';
    b.onclick = fn;
    bar.appendChild(b);
  };
  let creep = 0, power = 1;
  btn('demo stamps', () => dev.demo());
  btn('scorch', () => dev.scorch(cx - 38 + Math.random() * 20, cz - 6 + Math.random() * 16, 4 + Math.random() * 4));
  btn('impulse', () => dev.impulse(cx - 30, cz, 22, 2));
  btn('trail', () => dev.trailLine(2 + Math.random() * 8, 22, 26, 40 + Math.random() * 8));
  btn('creep +', () => dev.creep((creep = Math.min(1, creep + 0.25))));
  btn('creep 0', () => dev.creep((creep = 0)));
  btn('power −', () => dev.power((power = Math.max(0, power - 0.25))));
  btn('power 1', () => dev.power((power = 1)));
  for (const c of Object.keys(CAMS)) btn(`cam:${c}`, () => cam(c));
  for (const b of BIOMES) btn(b, () => { const u = new URL(location.href); u.searchParams.set('biome', b); location.href = u.toString(); });
  const info = document.createElement('span');
  info.style.cssText = 'color:#9fb4c8;align-self:center';
  info.textContent = `${preset.name} · seed ${map.seed} · built in ${buildMs} ms · click=scorch shift=impulse alt-drag=trail`;
  bar.appendChild(info);
  document.body.appendChild(bar);
}
if (P.get('demo') === '1') dev.demo();

// let a couple of frames render (shader compile) before signalling ready
let frames = 0;
const off = h.engine.onUpdate(() => {
  if (++frames >= 3) { off(); h.ready(); }
});
