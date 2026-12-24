/**
 * /dev/render.html — render engine showcase.
 *
 * URL params (all optional):
 *   sky=clear|overcast|storm|aurora|ashfall|dusk|night|space   time=0..24   az=deg   fog=density   fogColor=hex   exposure=n
 *   quality=low|medium|high|ultra   scale=resolution scale   tonemap=agx|aces   debug=ao|shafts|bloom|distortion
 *   view=hero|wide|close|low|top|horizon|sky   dist= yaw= pitch= x= z=   (override the named view)
 *   dof= bloom= danger= power= (0..1)   fx=0 (no particles/distortion)   kit=0 (skip GLBs)   stats=1
 *   to=<sky> toTime=<h> dur=<sec>   start an environment transition after load
 * window.__dev = { engine, THREE, showcase, setSky(name, sec), bench(frames) }
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { QualityLevel } from '../core/engine';
import type { EnvSettings, SkyPreset } from '../core/types';
import { createEngine, type DebugView, type TonemapMode } from '../render';
import { buildShowcase } from '../render/dev/showcase';

const P = new URLSearchParams(location.search);
const num = (k: string, d: number): number => {
  const v = P.get(k);
  return v === null || v === '' || Number.isNaN(Number(v)) ? d : Number(v);
};

const ENV: Record<SkyPreset, Partial<EnvSettings>> = {
  clear: { timeOfDay: 15.5, sunAzimuthDeg: 125, fogDensity: 0.0022, fogColor: '#9db4cc' },
  overcast: { timeOfDay: 13, sunAzimuthDeg: 110, fogDensity: 0.0042, fogColor: '#9aa3ab' },
  storm: { timeOfDay: 16.5, sunAzimuthDeg: 240, fogDensity: 0.005, fogColor: '#56636f', windStrength: 0.9 },
  aurora: { timeOfDay: 23, sunAzimuthDeg: 60, fogDensity: 0.0024, fogColor: '#243a4a' },
  ashfall: { timeOfDay: 16.4, sunAzimuthDeg: 235, fogDensity: 0.0042, fogColor: '#7a4a34', windStrength: 0.5 },
  dusk: { timeOfDay: 18.6, sunAzimuthDeg: 215, fogDensity: 0.0028, fogColor: '#a08088' },
  night: { timeOfDay: 0.5, sunAzimuthDeg: 70, fogDensity: 0.003, fogColor: '#1c2a40' },
  space: { timeOfDay: 14, sunAzimuthDeg: 40, fogDensity: 0, fogColor: '#05060a' },
};
const VIEWS: Record<string, { distance: number; yawDeg: number; pitchDeg: number; x?: number; z?: number }> = {
  hero: { distance: 58, yawDeg: 28, pitchDeg: 38 },
  wide: { distance: 105, yawDeg: 20, pitchDeg: 44 },
  close: { distance: 19, yawDeg: 35, pitchDeg: 28 },
  low: { distance: 42, yawDeg: 10, pitchDeg: 14 },
  top: { distance: 85, yawDeg: 0, pitchDeg: 68 },
  horizon: { distance: 60, yawDeg: 25, pitchDeg: 7 },
};
const isSky = (s: string | null): s is SkyPreset => s !== null && s in ENV;

async function main(): Promise<void> {
  const canvas = document.createElement('canvas');
  document.body.prepend(canvas);
  const engine = createEngine(canvas, { quality: (P.get('quality') as QualityLevel | null) ?? 'ultra', resolutionScale: num('scale', 1) });

  const skyParam = P.get('sky');
  const sky: SkyPreset = isSky(skyParam) ? skyParam : 'clear';
  const base = ENV[sky];
  engine.setEnvironment({
    ...base,
    sky,
    timeOfDay: num('time', base.timeOfDay ?? 14),
    sunAzimuthDeg: num('az', base.sunAzimuthDeg ?? 120),
    fogDensity: num('fog', base.fogDensity ?? 0.003),
    fogColor: P.get('fogColor') ? `#${P.get('fogColor')}` : base.fogColor ?? '#8fa3b8',
    exposure: num('exposure', 1),
  });

  const showcase = buildShowcase(engine, { space: sky === 'space', fx: P.get('fx') !== '0' });
  engine.onUpdate((dt, t) => showcase.update(dt, t));

  const v = VIEWS[P.get('view') ?? 'hero'] ?? VIEWS.hero;
  engine.cameraRig.setBounds(-60, -60, 60, 60);
  engine.cameraRig.focus(
    { x: num('x', v.x ?? 0), y: 0, z: num('z', v.z ?? 0) },
    { distance: num('dist', v.distance), yawDeg: num('yaw', v.yawDeg), pitchDeg: num('pitch', v.pitchDeg), immediate: true },
  );

  if (P.get('view') === 'sky') {
    // locked look-up shot of the dome (the RTS rig never pitches this high)
    engine.rig.update = () => {
      const yaw = THREE.MathUtils.degToRad(num('yaw', 0)), el = THREE.MathUtils.degToRad(num('pitch', 24));
      engine.camera.position.set(0, 7, 22);
      engine.camera.fov = num('fov', 62);
      engine.camera.updateProjectionMatrix();
      engine.camera.lookAt(Math.sin(yaw) * Math.cos(el) * 100, 7 + Math.sin(el) * 100, 22 - Math.cos(yaw) * Math.cos(el) * 100);
    };
  }
  if (P.has('tonemap')) engine.setTonemap(P.get('tonemap') as TonemapMode);
  if (P.has('debug')) engine.setDebugView(P.get('debug') as DebugView);
  if (P.has('dof')) engine.postfx.setDof(num('dof', 0.2));
  if (P.has('bloom')) engine.postfx.setBloom(num('bloom', 1));
  if (P.has('danger')) engine.postfx.setDanger(num('danger', 0));
  if (P.has('power')) engine.postfx.setPowerLoss(num('power', 0));

  // real art, when it has been built
  if (P.get('kit') !== '0') {
    const loader = new GLTFLoader();
    let x = -9;
    for (const name of ['tower_sentry_mk3', 'tower_sentry_mk1', 'kit_wall_straight']) {
      const url = `/models/${name}.glb`;
      const res = await fetch(url, { method: 'HEAD' }).catch(() => null);
      if (!res?.ok || (res.headers.get('content-type') ?? '').includes('text/html')) continue;
      const g = await loader.loadAsync(url);
      g.scene.traverse((o) => { o.castShadow = o.receiveShadow = true; });
      g.scene.position.set(x, 0, 10);
      showcase.root.add(g.scene);
      x += 6;
    }
  }

  const setSky = (name: SkyPreset, sec = 0): void => engine.setEnvironment({ ...ENV[name], sky: name }, sec);
  /** GPU-complete average frame time (readPixels forces a sync). */
  const bench = (frames = 60): { ms: number; calls: number; w: number; h: number } => {
    engine.stop();
    const gl = engine.renderer.getContext();
    const px = new Uint8Array(4);
    const sync = (): void => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    for (let i = 0; i < 5; i++) engine.renderFrame(1 / 60);
    sync();
    const t0 = performance.now();
    for (let i = 0; i < frames; i++) {
      engine.renderFrame(1 / 60);
      sync();
    }
    const ms = (performance.now() - t0) / frames;
    engine.start();
    return { ms, calls: engine.renderer.info.render.calls, w: canvas.width, h: canvas.height };
  };
  window.__dev = { engine, THREE, showcase, setSky, bench };

  engine.start();
  const to = P.get('to');
  if (isSky(to)) engine.setEnvironment({ ...ENV[to], sky: to, timeOfDay: num('toTime', ENV[to].timeOfDay ?? 14) }, num('dur', 6));
  requestAnimationFrame(() => requestAnimationFrame(() => { window.__ready = true; }));
}

void main();
