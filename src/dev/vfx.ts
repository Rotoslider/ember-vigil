/**
 * VFX lab.
 *   /dev/vfx.html?fx=<id>            one effect on repeat (loops run continuously) with reference props
 *   /dev/vfx.html?all=1              grid of every effect
 *   /dev/vfx.html?weather=<kind>     rain | snow | ash | dust | embers | spores   (&wind=0.6&intensity=1)
 *   /dev/vfx.html?demo=beams|lightning|tracers|decals|text|stress|battle
 *   /dev/vfx.html?atlas=a|r|n        inspect the procedural sprite atlas (alpha / detail / normals)
 * Common: &dist=40&yaw=35&pitch=38&period=2.6&scale=1&color=%23ff00ff&night=1&tod=19&speed=1&move=1&y=1
 * Automation: window.__dev.vfx (VfxSystemApi), window.__dev.fire(id), .solo(id), .advance(sec) (steps time; page is paused afterwards)
 */
import * as THREE from 'three';
import { createHarness } from './harness';
import { createVfx, FX_IDS, FX_LOOP_IDS, FX_RADIUS, type VfxLoopHandle } from '../vfx';
import type { BeamHandle } from '../core/engine';
import type { WeatherKind } from '../core/types';

const h = await createHarness();
const { engine, params } = h;
const num = (k: string, d: number): number => (params.has(k) ? Number(params.get(k)) : d);
const night = params.get('night') === '1';
engine.setEnvironment({
  timeOfDay: num('tod', night ? 20.5 : 16.5),
  fogColor: night ? '#0a0d14' : '#7f8fa3',
  fogDensity: 0.0035,
  exposure: 1,
});
if (night) {
  engine.sun.intensity = 0.25;
  engine.scene.traverse((o) => { if ((o as THREE.HemisphereLight).isHemisphereLight) (o as THREE.HemisphereLight).intensity = 0.18; });
}
const ground = h.addGround(600, night ? 0x2a2d31 : 0x4a4d50);
(ground.material as THREE.MeshStandardMaterial).roughness = 0.85;
const grid = new THREE.GridHelper(600, 150, 0x000000, 0x000000);
(grid.material as THREE.Material).transparent = true;
(grid.material as THREE.Material).opacity = 0.16;
grid.position.y = 0.01;
engine.scene.add(grid);

const vfx = createVfx(engine);
const speed = num('speed', 1);
let held = false;
engine.onUpdate((dt) => { if (!held) vfx.update(dt * speed); });

// reference props: a tower-sized block, a crate, a pillar and a 1.8 m figure
function addProps(cx: number, cz: number): void {
  const mat = new THREE.MeshStandardMaterial({ color: 0x8a8d92, roughness: 0.6, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x33363b, roughness: 0.5, metalness: 0.6 });
  const mk = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): void => {
    const o = new THREE.Mesh(g, m);
    o.position.set(cx + x, y, cz + z);
    o.castShadow = true; o.receiveShadow = true;
    engine.scene.add(o);
  };
  mk(new THREE.BoxGeometry(2.6, 3.2, 2.6), dark, -7, 1.6, -3);
  mk(new THREE.CylinderGeometry(0.5, 0.7, 5, 20), mat, 7, 2.5, -4);
  mk(new THREE.BoxGeometry(1.2, 1.2, 1.2), mat, 5.5, 0.6, 3.5);
  mk(new THREE.CapsuleGeometry(0.28, 1.2, 6, 12), mat, -4.5, 0.9, 3.5);
  mk(new THREE.SphereGeometry(1.1, 32, 20), new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.25, metalness: 0.9 }), -8.5, 1.1, 3);
}

const V = (x: number, y: number, z: number): { x: number; y: number; z: number } => ({ x, y, z });
const color = params.get('color') ?? undefined;
const scale = num('scale', 1);
const loops = new Set<string>(FX_LOOP_IDS);
let elapsed = 0;

interface Slot { id: string; x: number; z: number; y: number; handle: VfxLoopHandle | null; next: number; period: number; dir?: { x: number; y: number; z: number } }
const slots: Slot[] = [];
const defaultY = (id: string): number => (/^(muzzle|impact|rail_impact|arc_|lance_impact|drone|shield|burn|core_(idle|grab|drop|trail)|missile_|mortar_trail|cloak|enemy_death|flame)/.test(id) ? 1.4 : 0);
const defaultDir = (id: string): { x: number; y: number; z: number } | undefined =>
  /^(muzzle|flame_scorch|missile_launch)/.test(id) ? V(1, 0.05, 0.25) : id === 'orbital_lance' ? V(1, 0, 0.2) : id === 'mortar_launch' ? V(0.4, 1, 0) : undefined;

function trigger(s: Slot): void {
  const pos = V(s.x, s.y, s.z);
  if (loops.has(s.id)) {
    s.handle?.stop();
    s.handle = vfx.loop(s.id, pos, { scale, color, dir: s.dir });
  } else vfx.burst(s.id, pos, { scale, color, dir: s.dir });
}

const fxId = params.get('fx');
const demo = params.get('demo');
const weather = params.get('weather') as WeatherKind | null;
const atlas = params.get('atlas');
let dist = 34, yaw = 35, pitch = 32, focusY = 2;
let tick: ((dt: number, t: number) => void) | null = null;

if (atlas) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: vfx.textures.atlas }, mode: { value: atlas === 'r' ? 1 : atlas === 'n' ? 2 : atlas === 'c' ? 3 : 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `uniform sampler2D map; uniform int mode; varying vec2 vUv;
      void main(){ vec2 uv = vec2((vUv.x - 0.5)*${(16 / 9).toFixed(4)} + 0.5, vUv.y); if (uv.x < 0.0 || uv.x > 1.0) { gl_FragColor = vec4(0.02,0.02,0.02,1.0); return; }
        vec4 t = texture2D(map, uv); vec3 c = mode == 0 ? vec3(t.a) : mode == 1 ? vec3(t.r)*t.a : mode == 2 ? vec3(t.gb, 1.0)*t.a : mix(vec3(0.15,0.2,0.3), vec3(t.r), t.a);
        gl_FragColor = vec4(pow(c, vec3(1.0/2.2)), 1.0); }`,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false; quad.renderOrder = 999;
  engine.scene.add(quad);
} else if (params.get('all') === '1') {
  const cols = 10, sp = 26;
  FX_IDS.forEach((id, i) => {
    const x = ((i % cols) - (cols - 1) / 2) * sp, z = (Math.floor(i / cols) - 2.5) * sp;
    slots.push({ id, x, z, y: defaultY(id), handle: null, next: 0.2 + (i % 7) * 0.12, period: num('period', 3.2), dir: defaultDir(id) });
  });
  dist = 250; pitch = 52; yaw = 0; focusY = 0;
  let labelT = 0;
  tick = (dt) => {
    labelT -= dt;
    if (labelT <= 0) { labelT = 1.2; for (const s of slots) vfx.text(s.id, V(s.x, 0.2, s.z + 9), { size: 1.5, color: '#cfe8ff' }); }
  };
} else if (demo === 'beams') {
  addProps(0, 0);
  const defs: [string, number][] = [['lance', -6], ['tow', -2], ['heal', 2], ['shield_link', 6]];
  const hs: { b: BeamHandle; z: number; imp: VfxLoopHandle | null }[] = defs.map(([id, z]) => ({ b: vfx.beam(id, V(-9, 3, z), V(9, 1.2, z)), z, imp: id === 'lance' ? vfx.loop('lance_impact', V(9, 1.2, z)) : null }));
  tick = (_dt, t) => {
    for (const o of hs) {
      const to = V(9 + Math.sin(t * 0.8 + o.z) * 2, 1.2 + Math.sin(t * 1.3 + o.z) * 0.5, o.z + Math.cos(t * 0.6 + o.z) * 1.5);
      o.b.set(V(-9, 3, o.z), to);
      o.imp?.setPosition(to);
    }
  };
  dist = 30; pitch = 30; yaw = 15;
} else if (demo === 'lightning') {
  addProps(0, 0);
  let acc = 0;
  tick = (dt, t) => {
    acc -= dt;
    if (acc <= 0) {
      acc = num('period', 0.55);
      const a = t * 1.7;
      vfx.lightning(V(-6, 5.5, 0), V(Math.cos(a) * 7 + 2, 1.2, Math.sin(a) * 6), { branches: 4 });
      vfx.burst('arc_hit', V(Math.cos(a) * 7 + 2, 1.2, Math.sin(a) * 6));
    }
  };
  slots.push({ id: 'arc_charge', x: -6, z: 0, y: 5.5, handle: null, next: 0, period: 1e9 });
  dist = 30; pitch = 28;
} else if (demo === 'tracers') {
  addProps(0, 0);
  let acc = 0, rail = 0;
  tick = (dt, t) => {
    acc -= dt; rail -= dt;
    while (acc <= 0) {
      acc += 0.07;
      const to = V(10 + Math.sin(t * 2) * 2, 0.8 + Math.random() * 0.6, Math.cos(t * 1.3) * 5 + (Math.random() - 0.5));
      vfx.burst('muzzle_sentry', V(-7, 2.6, -3), { dir: V(to.x + 7, to.y - 2.6, to.z + 3) });
      vfx.tracer(V(-7, 2.6, -3), to);
      vfx.burst('impact_kinetic', to);
    }
    if (rail <= 0) {
      rail = 1.3;
      vfx.burst('muzzle_rail', V(-7, 3.4, 3), { dir: V(1, -0.12, -0.1) });
      vfx.tracer(V(-7, 3.4, 3), V(16, 0.6, 0.7), { color: '#4a9bff', speed: 900, width: 0.16 });
      vfx.burst('rail_impact', V(16, 0.6, 0.7), { dir: V(-1, 0.4, 0) });
    }
  };
  dist = 34; pitch = 30; yaw = 20;
} else if (demo === 'decals') {
  const ids = ['scorch', 'crater', 'creep', 'glow_ring'];
  ids.forEach((id, i) => { for (let k = 0; k < 3; k++) vfx.decal(id, V((i - 1.5) * 9, 0, (k - 1) * 9), 2.5 + k, { life: 0 }); });
  let acc = 0;
  tick = (dt) => { acc -= dt; if (acc <= 0) { acc = 1.5; vfx.shockwave(V(0, 0, 0), 14); vfx.shockwave(V(-12, 0, 8), 6, { color: '#38e0ff' }); } };
  dist = 44; pitch = 55; yaw = 0; focusY = 0;
} else if (demo === 'text') {
  addProps(0, 0);
  let acc = 0;
  const cols = ['#ffffff', '#ffd060', '#ff5050', '#38e0ff', '#ff2fd0'];
  tick = (dt) => {
    acc -= dt;
    if (acc <= 0) {
      acc = 0.12;
      const k = Math.floor(Math.random() * 5);
      vfx.text(k === 1 ? `+${10 + Math.floor(Math.random() * 90)} flux` : k === 4 ? 'JAMMED' : String(Math.floor(Math.random() * 900)), V((Math.random() - 0.5) * 18, 1 + Math.random() * 2, (Math.random() - 0.5) * 10), { color: cols[k], size: 0.8 + Math.random() * 0.8 });
    }
  };
  dist = 30;
} else if (demo === 'stress') {
  let acc = 0;
  tick = (dt) => {
    acc -= dt;
    while (acc <= 0) {
      acc += 0.03;
      const x = (Math.random() - 0.5) * 120, z = (Math.random() - 0.5) * 80;
      vfx.burst(Math.random() < 0.3 ? 'explosion_medium' : Math.random() < 0.5 ? 'explosion_small' : 'enemy_death_medium', V(x, 0, z));
    }
  };
  dist = 120; pitch = 50; focusY = 0;
} else if (demo === 'battle') {
  addProps(0, 0);
  const fl = vfx.loop('flame_scorch', V(-7, 2.4, -3), { dir: V(1, -0.1, 0.5) });
  const lb = vfx.beam('lance', V(7, 5, -4), V(0, 1, 6));
  const li = vfx.loop('lance_impact', V(0, 1, 6));
  vfx.loop('core_idle', V(-12, 1.6, 8));
  vfx.loop('portal_idle', V(16, 0, -10));
  let acc = 0, n = 0;
  tick = (dt, t) => {
    const to = V(Math.sin(t) * 4, 1, 6 + Math.cos(t * 0.7) * 2);
    lb.set(V(7, 5, -4), to); li.setPosition(to);
    fl.setDirection(V(1, -0.1, 0.5 + Math.sin(t * 0.8) * 0.4));
    acc -= dt;
    if (acc <= 0) {
      acc = 0.5; n++;
      const p = V((Math.random() - 0.5) * 30, 0, (Math.random() - 0.5) * 22);
      vfx.burst(['explosion_medium', 'enemy_death_medium', 'explosion_small', 'enemy_death_large', 'arc_hit', 'quake_pulse'][n % 6], p);
      if (n % 3 === 0) vfx.lightning(V(7, 5, 4), V(p.x, 1, p.z));
      vfx.text(String(20 + Math.floor(Math.random() * 200)), V(p.x, 2, p.z), { color: '#ffd060' });
    }
  };
  dist = 46; pitch = 36; yaw = 25;
} else if (fxId) {
  addProps(0, 0);
  const R = (FX_RADIUS[fxId] ?? 1) * scale;
  const isLoop = loops.has(fxId);
  const big = fxId === 'orbital_lance' || fxId === 'lightning_strike' || fxId === 'emp_storm' || fxId === 'recall_pulse' || fxId === 'enemy_death_boss';
  slots.push({
    id: fxId, x: num('x', fxId === 'flame_scorch' ? -5 : 0), z: 0, y: num('y', defaultY(fxId)), handle: null, next: num('delay', 0.05),
    period: num('period', isLoop ? 1e9 : big ? 4.5 : 2.6), dir: params.has('dx') ? V(num('dx', 0), num('dy', 0), num('dz', 0)) : defaultDir(fxId),
  });
  dist = Math.max(14, Math.min(120, R * (big ? 3.4 : 6) + 10));
  if (big) { dist = Math.max(dist, 60); pitch = 30; focusY = 6; }
  if (params.get('move') === '1') {
    const s = slots[0];
    tick = (_dt, t) => {
      const p = V(Math.cos(t * 1.6) * 8, s.y + 2.5 + Math.sin(t * 2.3) * 1.2, Math.sin(t * 1.6) * 6);
      s.handle?.setPosition(p);
    };
  }
} else if (!weather) {
  addProps(0, 0);
  slots.push({ id: 'explosion_medium', x: 0, z: 0, y: 0, handle: null, next: 0.05, period: 2.8 });
}
if (weather) {
  if (!fxId && !demo) addProps(0, 0);
  const w = num('wind', 0.5);
  vfx.setWeather(weather, num('intensity', 1), { x: w, z: w * 0.35 });
  vfx.snapWeather();
  if (!fxId && !demo) { dist = 46; pitch = 26; }
}

engine.cameraRig.focus(V(num('fx_x', 0), num('fy', focusY), 0), { distance: num('dist', dist), yawDeg: num('yaw', yaw), pitchDeg: num('pitch', pitch), immediate: true });

const drive = (dt: number): void => {
  const d = dt * speed;
  elapsed += d;
  for (const s of slots) {
    if (elapsed >= s.next) { trigger(s); s.next = elapsed + s.period; }
  }
  tick?.(d, elapsed);
};
engine.onUpdate((dt) => { if (!held) drive(dt); });

/** Stop real time and step the effects deterministically (used for contact sheets). */
function advance(sec: number): void {
  held = true;
  for (let t = sec; t > 1e-6; t -= 1 / 60) { const dt = Math.min(t, 1 / 60); drive(dt); vfx.update(dt); }
}
/** Clear everything and show a single effect at the origin with the page's default framing. */
function solo(id: string): void {
  held = true;
  vfx.clear();
  slots.length = 0; tick = null; elapsed = 0;
  slots.push({ id, x: id === 'flame_scorch' ? -5 : 0, z: 0, y: defaultY(id), handle: null, next: 0, period: 1e9, dir: defaultDir(id) });
  const R = FX_RADIUS[id] ?? 1;
  engine.cameraRig.focus(V(0, R > 6 ? 4 : 1.2, 0), { distance: num('dist', Math.max(9, Math.min(95, R * 5 + 6))), yawDeg: num('yaw', 35), pitchDeg: num('pitch', 28), immediate: true });
}

window.__dev = {
  ...(window.__dev ?? {}), vfx, FX_IDS,
  fire: (id: string, x = 0, y = 0, z = 0, sc = 1) => vfx.burst(id, V(x, y, z), { scale: sc }),
  loop: (id: string, x = 0, y = 0, z = 0) => vfx.loop(id, V(x, y, z)),
  stats: () => vfx.stats(),
  advance, solo,
};
h.ready();
