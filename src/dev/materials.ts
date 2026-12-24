/**
 * Material library showcase.
 *   /dev/materials.html                      grid of shader balls, every palette material
 *   ?only=hull_primary,chitin_dark           just these (bigger, closer)
 *   ?group=tech|chorus|env                   one family
 *   ?view=tex[&only=deck,rock]               raw generated texture sets (albedo | normal/rough/cavity), tiled 2×2
 *   ?view=floor                              20×20 repeated deck tiles: the anti-tiling test
 *   ?view=fx                                 per-instance / per-object FX demo (flash, dissolve, tint, cloak, glow)
 *   ?power=0.3  ?sig=%23ff5522  ?wind=0.8  ?t=12.5 (freeze time)  ?masks=0 (no synthetic vertex colours)
 *   ?dist= ?zoom= ?yaw= ?pitch= ?spin=1 ?labels=0
 */
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createHarness } from './harness';
import {
  bakeVertexMasks, buildFxDemo, createStudioEnvironment, MaterialLibrary, PALETTE, PALETTE_NAMES, TEXTURE_SET_IDS,
  type TextureSetId,
} from '../materials';

const h = await createHarness();
const lib = h.materials as MaterialLibrary;
const { engine, params } = h;
const scene = engine.scene;
const view = params.get('view') ?? 'grid';

if (!scene.environment) {
  scene.environment = createStudioEnvironment(engine.renderer);
  scene.environmentIntensity = Number(params.get('envi') ?? 0.75);
}
engine.setEnvironment({ fogDensity: 0.0012, timeOfDay: Number(params.get('tod') ?? 15.5), sunAzimuthDeg: Number(params.get('az') ?? 60) });
try {
  // tighter shadow frustum for close-up inspection (baseline engine only has one big ortho shadow)
  const cam = engine.sun.shadow.camera as THREE.OrthographicCamera;
  if (cam.isOrthographicCamera && cam.right > 40) {
    cam.left = -22; cam.right = 22; cam.top = 22; cam.bottom = -22;
    cam.updateProjectionMatrix();
    engine.sun.shadow.bias = -0.0002;
    engine.sun.shadow.normalBias = 0.02;
  }
} catch { /* engine owns its shadows */ }

if (params.has('power')) lib.uniforms.powerLevel.value = Number(params.get('power'));
if (params.has('wind')) lib.setWind(1, 0.4, Number(params.get('wind')), 0.5);
const frozen = params.has('t') ? Number(params.get('t')) : null;
if (frozen !== null) engine.onUpdate(() => { lib.uniforms.time.value = frozen; });

// ───────────────────────────────────────────────────────────── shader ball
function lathe(points: [number, number][], seg = 48): THREE.BufferGeometry {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), seg);
}
function buildShaderBall(withMasks: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const plinth = new RoundedBoxGeometry(1.9, 0.34, 1.9, 4, 0.05);
  plinth.translate(0, 0.17, 0);
  parts.push(plinth);
  // stepped collar with a recessed groove (cavity) and a bevelled lip (edges)
  parts.push(lathe([[0.0, 0.34], [0.78, 0.34], [0.8, 0.36], [0.8, 0.44], [0.78, 0.46], [0.66, 0.46], [0.64, 0.44], [0.64, 0.40], [0.56, 0.40], [0.56, 0.52], [0.58, 0.54], [0.6, 0.6], [0.58, 0.62], [0.3, 0.62], [0.0, 0.62]]));
  const ball = new THREE.SphereGeometry(0.62, 64, 40);
  ball.translate(0, 1.16, 0);
  parts.push(ball);
  // armour slab with chamfers leaning against the ball
  const slab = new RoundedBoxGeometry(0.5, 0.9, 0.16, 3, 0.025);
  slab.rotateX(-0.22);
  slab.translate(0.55, 0.8, 0.78);
  parts.push(slab);
  const barrel = lathe([[0.0, 0], [0.13, 0], [0.15, 0.02], [0.15, 0.5], [0.13, 0.52], [0.13, 0.6], [0.16, 0.62], [0.16, 0.7], [0.14, 0.72], [0.1, 0.72], [0.1, 0.5], [0.0, 0.5]], 28);
  barrel.rotateX(Math.PI / 2);
  barrel.translate(-0.6, 0.55, 0.55);
  parts.push(barrel);
  for (const [x, z] of [[-0.78, -0.78], [0.78, -0.78], [-0.78, 0.78], [0.78, 0.78]]) {
    const bolt = new THREE.CylinderGeometry(0.06, 0.06, 0.06, 6);
    bolt.translate(x, 0.36, z);
    parts.push(bolt);
  }
  const clean = parts.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.deleteAttribute('uv');
    return mergeVertices(ng, 1e-4);
  });
  const geo = mergeGeometries(clean, false)!;
  geo.computeVertexNormals();
  if (withMasks) bakeVertexMasks(geo, { edgeGain: 6, cavityGain: 6, smooth: 1 });
  return geo;
}
/** A leafy sprig for foliage/bark/membrane so wind and translucency read. */
function buildFrond(withMasks: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const leaf = new THREE.PlaneGeometry(0.5, 1.2, 4, 10);
    const p = leaf.getAttribute('position');
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k) + 0.6, x = p.getX(k);
      const w = Math.sin(Math.min(1, y / 1.2) * Math.PI) * 0.9 + 0.1;
      p.setXYZ(k, x * w, y, Math.pow(y / 1.2, 2) * 0.45 - Math.abs(x) * 0.25);
    }
    leaf.rotateX(-0.5 - (i % 3) * 0.25);
    leaf.rotateY((i / 9) * Math.PI * 2);
    leaf.translate(0, 0.5 + (i % 3) * 0.3, 0);
    leaf.deleteAttribute('uv');
    parts.push(leaf.toNonIndexed());
  }
  const stem = new THREE.CylinderGeometry(0.05, 0.09, 1.3, 10, 6);
  stem.translate(0, 0.65, 0);
  stem.deleteAttribute('uv');
  parts.push(stem.toNonIndexed());
  const geo = mergeVertices(mergeGeometries(parts, false)!, 1e-4);
  geo.computeVertexNormals();
  if (withMasks) bakeVertexMasks(geo, { edgeGain: 2, cavityGain: 3, smooth: 2, groundAO: 0.5 });
  return geo;
}

/** Faceted crystal cluster (flat shaded) — crystals only read with real facets. */
function buildCrystal(withMasks: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const shard = (r: number, hgt: number, x: number, z: number, tiltX: number, tiltZ: number): void => {
    const g = lathe([[0, 0], [r * 0.75, 0], [r, hgt * 0.12], [r * 0.92, hgt * 0.72], [0, hgt]], 6);
    g.rotateY(Math.random() * 3);
    g.rotateX(tiltX);
    g.rotateZ(tiltZ);
    g.translate(x, 0, z);
    g.deleteAttribute('uv');
    parts.push(g.toNonIndexed());
  };
  shard(0.42, 2.0, 0, 0, 0.05, -0.04);
  shard(0.3, 1.45, 0.5, 0.25, 0.3, -0.45);
  shard(0.26, 1.2, -0.5, 0.2, 0.25, 0.5);
  shard(0.22, 1.0, 0.1, -0.5, -0.55, 0.1);
  shard(0.2, 0.8, -0.25, 0.55, 0.6, 0.2);
  shard(0.16, 0.6, 0.6, -0.4, -0.5, -0.6);
  const geo = mergeGeometries(parts, false)!;
  geo.computeVertexNormals();
  if (withMasks) bakeVertexMasks(geo, { edgeGain: 3, cavityGain: 4, smooth: 0, groundAO: 0.6 });
  return geo;
}

const withMasks = params.get('masks') !== '0';
const crystalGeo = buildCrystal(withMasks);
const CRYSTAL = new Set(['crystal', 'crystal_core']);
const ballGeo = buildShaderBall(withMasks);
const frondGeo = buildFrond(withMasks);
const FROND = new Set(['foliage_a', 'foliage_b', 'membrane']);
const TECH = PALETTE_NAMES.slice(0, PALETTE_NAMES.indexOf('chitin_dark'));
const CHORUS = PALETTE_NAMES.slice(PALETTE_NAMES.indexOf('chitin_dark'), PALETTE_NAMES.indexOf('concrete'));
const ENV = PALETTE_NAMES.slice(PALETTE_NAMES.indexOf('concrete'));

const labels: { el: HTMLDivElement; pos: THREE.Vector3 }[] = [];
const overlay = document.createElement('div');
overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;font:600 13px/1.2 ui-monospace,Menlo,monospace;color:#e8eef5;text-shadow:0 1px 3px #000,0 0 8px #000';
document.body.appendChild(overlay);
function addLabel(text: string, pos: THREE.Vector3): void {
  if (params.get('labels') === '0') return;
  const el = document.createElement('div');
  el.textContent = text;
  el.style.cssText = 'position:absolute;transform:translate(-50%,0);white-space:nowrap';
  overlay.appendChild(el);
  labels.push({ el, pos });
}
const tmp = new THREE.Vector3();
engine.onUpdate(() => {
  const w = window.innerWidth, hh = window.innerHeight;
  for (const l of labels) {
    tmp.copy(l.pos).project(engine.camera);
    const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
    l.el.style.display = vis ? 'block' : 'none';
    if (vis) { l.el.style.left = `${(tmp.x * 0.5 + 0.5) * w}px`; l.el.style.top = `${(-tmp.y * 0.5 + 0.5) * hh}px`; }
  }
});

function ground(name: string, size = 120): THREE.Mesh {
  const g = new THREE.PlaneGeometry(size, size, 1, 1);
  g.rotateX(-Math.PI / 2);
  g.deleteAttribute('uv');
  const m = new THREE.Mesh(g, lib.get(name));
  m.receiveShadow = true;
  scene.add(m);
  return m;
}
const focus = (c: THREE.Vector3, dist: number, yaw = 30, pitch = 38): void => engine.cameraRig.focus({ x: c.x, y: c.y, z: c.z }, {
  distance: Number(params.get('dist') ?? dist), yawDeg: Number(params.get('yaw') ?? yaw), pitchDeg: Number(params.get('pitch') ?? pitch), immediate: true,
});

// ───────────────────────────────────────────────────────────── views
if (view === 'tex') {
  const only = params.get('only')?.split(',') as TextureSetId[] | undefined;
  const ids = only ?? TEXTURE_SET_IDS;
  const cols = Math.ceil(Math.sqrt(ids.length * 2) / 2) * 2;
  scene.background = new THREE.Color(0x101216);
  ids.forEach((id, i) => {
    const set = lib.forge.get(id);
    const mk = (tex: THREE.Texture, k: number): void => {
      const t = tex.clone();
      t.repeat.set(2, 2);
      t.needsUpdate = true;
      const g = new THREE.PlaneGeometry(2, 2);
      g.rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: t, fog: false, toneMapped: false }));
      const idx = i * 2 + k;
      m.position.set((idx % cols) * 2.15, 0.01, Math.floor(idx / cols) * 2.4);
      scene.add(m);
      if (k === 0) addLabel(id, m.position.clone().add(new THREE.Vector3(1.05, 0, 1.1)));
    };
    mk(set.a, 0);
    mk(set.b, 1);
  });
  const rows = Math.ceil((ids.length * 2) / cols);
  focus(new THREE.Vector3(((cols - 1) * 2.15) / 2, 0, ((rows - 1) * 2.4) / 2), Math.max(cols * 2.15, rows * 2.4 * 1.9) * 0.95, 0, 89);
} else if (view === 'floor') {
  // 20×20 identical 4 m tiles: world-space projection + macro/cell variation must hide the repetition
  const tile = new RoundedBoxGeometry(3.96, 0.2, 3.96, 2, 0.03);
  tile.translate(0, -0.1, 0);
  tile.deleteAttribute('uv');
  const tg = mergeVertices(tile.toNonIndexed(), 1e-4);
  tg.computeVertexNormals();
  bakeVertexMasks(tg, { edgeGain: 5, cavityGain: 4, smooth: 1, groundAO: 0 });
  const N = 20;
  const names = (params.get('only') ?? 'plate_floor').split(',');
  const inst = new THREE.InstancedMesh(tg, lib.get(names[0]), N * N);
  const m4 = new THREE.Matrix4();
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) inst.setMatrixAt(z * N + x, m4.makeTranslation((x + 0.5) * 4, 0, (z + 0.5) * 4));
  inst.receiveShadow = true;
  scene.add(inst);
  ground('rubber', 400).position.set(0, -0.2, 0); // dark void under the 4 cm tile gaps
  const strip = new THREE.BoxGeometry(0.12, 0.03, 3.4);
  strip.deleteAttribute('uv');
  const strips = new THREE.InstancedMesh(strip, lib.get('light_strip'), N * N);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) strips.setMatrixAt(z * N + x, m4.makeTranslation((x + 0.5) * 4 + 1.6, 0.012, (z + 0.5) * 4));
  scene.add(strips);
  const ball = new THREE.Mesh(ballGeo, lib.get('hull_primary'));
  ball.position.set(N * 2, 0, N * 2);
  ball.castShadow = true;
  scene.add(ball);
  focus(new THREE.Vector3(N * 2, 0, N * 2), 60, 35, 48);
} else if (view === 'fx') {
  ground('plate_floor');
  const upd = buildFxDemo(scene, ballGeo, { body: lib.get('chitin_dark'), glow: lib.get('emissive_primary') });
  const row2 = new THREE.Group();
  row2.position.z = -5.6;
  scene.add(row2);
  const upd2 = buildFxDemo(row2, ballGeo, { body: lib.get('hull_primary'), glow: lib.get('crystal') });
  engine.onUpdate((_dt, t) => { upd(frozen ?? t); upd2((frozen ?? t) + 0.6); });
  focus(new THREE.Vector3(0, 0.8, -1.4), 21, 0, 44);
} else {
  const onlyP = params.get('only');
  const group = params.get('group');
  const names = onlyP ? onlyP.split(',') : group === 'tech' ? TECH : group === 'chorus' ? CHORUS : group === 'env' ? ENV : [...PALETTE_NAMES];
  const sig = params.get('sig');
  const cols = Number(params.get('cols') ?? (names.length > 24 ? 8 : names.length > 12 ? 6 : Math.min(names.length, 4)));
  const spacing = 2.9;
  const rowSpacing = 3.9;
  ground(params.get('ground') ?? 'concrete');
  const root = new THREE.Group();
  scene.add(root);
  names.forEach((name, i) => {
    if (!PALETTE[name]) console.warn(`unknown material ${name}`);
    const geo = FROND.has(name) ? frondGeo : CRYSTAL.has(name) && params.get('ball') !== '1' ? crystalGeo : ballGeo;
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ name }));
    mesh.position.set(((i % cols) - (cols - 1) / 2) * spacing, 0, (Math.floor(i / cols) - (Math.ceil(names.length / cols) - 1) / 2) * rowSpacing);
    root.add(mesh);
    addLabel(name, mesh.position.clone().add(new THREE.Vector3(0, 0, 1.2)));
  });
  // world-space materials are for static scenery; on the turntable they must stick to the object
  lib.apply(root, { signatureColor: sig ?? undefined, space: params.get('spin') === '1' ? 'object' : (params.get('space') as 'object' | 'world' | null) ?? 'auto' });
  if (params.get('spin') === '1') engine.onUpdate((dt) => { for (const c of root.children) c.rotation.y += dt * 0.5; });
  const rows = Math.ceil(names.length / cols);
  focus(new THREE.Vector3(0, 0.75, 0), names.length <= 4 ? 3.4 + names.length * 1.25 : Math.max(cols * spacing * 0.92, rows * rowSpacing * 1.5), names.length <= 4 ? 18 : 0, names.length <= 4 ? 22 : 50);
}

engine.camera.zoom = Number(params.get('zoom') ?? 1);
engine.camera.updateProjectionMatrix();
window.__dev = { ...(window.__dev ?? {}), lib, forgeMs: () => lib.forge.genMs };
h.ready();
