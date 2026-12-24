/**
 * Model viewer (turntable) for GLBs in public/models.
 *   /dev/viewer.html?model=tower_sentry_mk1,tower_sentry_mk2   side by side
 *   ?all=towers|enemies|hearth|kit|props   every existing model of a family     (no model → on-screen index)
 *   &dist= &zoom=2 (lens zoom for close-ups; the game camera has a minimum distance) &yaw=35 &pitch=40 &spin=1 &spacing= &sig=%23ff7a30 (signature colour) &power=0..1 &glow=0..3
 *   &ground=plate_floor (palette name | none) &rig=1 (pivot axes, empties) &tint=elite &dissolve= &cloak=
 *   &labels=0 &base=/models/ (load from elsewhere) &tod=15.5 (time of day)
 * Animated nodes with a `speed` extra (spin*) turn, so pivots are easy to check.
 */
import * as THREE from 'three';
import { AssetStore } from '../assets/AssetStore';
import { EXPECTED_MODELS, scanModels, type ModelGroup } from '../assets/manifest';
import { attachObjectFx, packTint, TINT, type MaterialLibrary, type TintName } from '../materials';
import { createHarness } from './harness';

const h = await createHarness();
const { params, engine } = h;
const lib = h.materials as MaterialLibrary;
const store = new AssetStore(lib, params.get('base') ?? undefined);
const num = (k: string, d: number): number => (params.has(k) ? Number(params.get(k)) : d);

engine.setEnvironment({ fogDensity: 0.001, timeOfDay: num('tod', 15.5), sunAzimuthDeg: num('az', 60) });
if (params.has('power')) lib.uniforms.powerLevel.value = num('power', 1);

const groundName = params.get('ground') ?? 'concrete';
if (groundName !== 'none') {
  const geo = new THREE.PlaneGeometry(300, 300);
  geo.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(geo, lib.get(groundName));
  ground.position.y = -0.005;
  ground.receiveShadow = true;
  engine.scene.add(ground);
}

const overlay = document.createElement('div');
overlay.style.cssText = 'position:fixed;left:14px;top:12px;font:13px/1.55 ui-monospace,Menlo,monospace;color:#e8eef5;text-shadow:0 1px 3px #000;max-height:96vh;overflow:auto';
document.body.appendChild(overlay);
const showLabels = params.get('labels') !== '0';

let names = (params.get('model') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const family = params.get('all') as ModelGroup | null;
if (family && EXPECTED_MODELS[family]) names = (await scanModels(EXPECTED_MODELS[family], store.baseUrl)).present;
if (!names.length) {
  const m = await scanModels(undefined, store.baseUrl);
  const link = (n: string): string => `<a style="color:#8fe0ff" href="?model=${n}&spin=1">${n}</a>`;
  overlay.innerHTML = `<b>${m.present.length} models present, ${m.missing.length} missing</b><br>${m.present.map(link).join('<br>')}`
    + `<br><span style="opacity:.55">missing: ${m.missing.join(', ')}</span>`;
  overlay.style.maxWidth = '60vw';
}

const group = new THREE.Group();
engine.scene.add(group);
const objs = await Promise.all(names.map((n) => store.load(n)));
const sizes = objs.map((o) => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()));
const spacing = num('spacing', Math.max(3, ...sizes.map((s) => Math.max(s.x, s.z) * 1.25)));
const cols = Math.ceil(names.length <= 4 ? names.length : Math.sqrt(names.length * 1.8));
const rows = Math.ceil(names.length / Math.max(cols, 1));
const spinners: { o: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number }[] = [];
const tint = params.get('tint') as TintName | null;
const wantsFx = !!tint || ['glow', 'dissolve', 'cloak', 'flash'].some((k) => params.has(k));

objs.forEach((obj, i) => {
  obj.position.set(((i % cols) - (cols - 1) / 2) * spacing, 0, (Math.floor(i / cols) - (rows - 1) / 2) * spacing);
  group.add(obj);
  if (params.has('sig')) lib.apply(obj, { signatureColor: params.get('sig') ?? undefined });
  if (wantsFx) {
    attachObjectFx(obj).set({
      glow: num('glow', 1), dissolve: num('dissolve', 0), cloak: num('cloak', 0), flash: num('flash', 0),
      tint: tint && tint in TINT ? packTint(tint, 0.8) : 0,
    });
  }
  let tris = 0;
  let meshes = 0;
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      meshes++;
      tris += (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) / 3;
      if (!obj.userData.placeholder && !mesh.geometry.getAttribute('color')) console.warn(`[viewer] ${names[i]}/${o.name}: no COLOR_0 vertex masks`);
    }
    if (/^spin/.test(o.name)) {
      // extras name the Blender axis; the exporter maps Blender Z → three Y, Blender Y → three −Z
      const a = String(o.userData.axis ?? 'Z').toUpperCase();
      const speed = Number(o.userData.speed ?? 1);
      spinners.push({ o, axis: a === 'X' ? 'x' : a === 'Y' ? 'z' : 'y', speed: a === 'Y' ? -speed : speed });
    }
  });
  if (params.get('rig') === '1') {
    const pivots: THREE.Object3D[] = [];
    obj.traverse((o) => { if (o !== obj && o.name && !(o as THREE.Mesh).isMesh) pivots.push(o); });
    for (const p of pivots) p.add(new THREE.AxesHelper(/^(fx_|muzzle|hit_|core_)/.test(p.name) ? 0.35 : 0.8));
    console.info(`[viewer] ${names[i]} nodes: ${pivots.map((p) => p.name).join(' ')}`);
  }
  if (showLabels) {
    const s = sizes[i];
    const line = document.createElement('div');
    line.textContent = `${names[i]}${obj.userData.placeholder ? '  (MISSING: placeholder)' : `  ${Math.round(tris).toLocaleString('en')} tris, ${meshes} meshes, ${s.x.toFixed(2)} x ${s.y.toFixed(2)} x ${s.z.toFixed(2)} m`}`;
    overlay.appendChild(line);
  }
});

if (objs.length) {
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  engine.cameraRig.focus({ x: c.x, y: c.y, z: c.z }, {
    distance: num('dist', Math.max(3, Math.max(size.x * 0.95, size.length() * 1.15))),
    yawDeg: num('yaw', objs.length > 1 ? 12 : 35), pitchDeg: num('pitch', objs.length > 4 ? 48 : 28), immediate: true,
  });
}
engine.camera.zoom = num('zoom', 1);
engine.camera.updateProjectionMatrix();
engine.onUpdate((dt) => {
  if (params.get('spin') === '1') for (const o of objs) o.rotation.y += dt * 0.5;
  for (const s of spinners) s.o.rotation[s.axis] += s.speed * dt;
});
window.__dev = { ...(window.__dev ?? {}), store, objs };
h.ready();
