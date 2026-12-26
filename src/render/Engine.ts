/**
 * EMBER VIGIL render engine — implements EngineApi (src/core/engine.ts).
 *
 * WebGL2 forward renderer with an HDR post chain (see PostPipeline.ts), cascaded PCSS shadows
 * (Csm.ts), a procedural sky with image-based lighting (Sky.ts / atmosphere.ts), analytic
 * height fog + volumetric light shafts, and an RTS camera rig (CameraRig.ts).
 * Materials need no engine-specific setup: see globals.ts for how shadows/fog reach them.
 */
import * as THREE from 'three';
import { LAYERS, type CameraRigApi, type EngineApi, type PostFxApi, type QualityLevel } from '../core/engine';
import type { EnvSettings, GraphicsDevice } from '../core/types';
import { clamp, clamp01, lerp } from '../core/util';
import {
  SKY_LOOKS, cloneLook, lerpLook, makeAtmoFrame, resolveAtmosphere,
  type AtmoFrame, type RGB, type SkyLook,
} from './atmosphere';
import { RtsCameraRig } from './CameraRig';
import { CascadedShadows } from './Csm';
import { describeDevice, deviceText } from './device';
import { opaqueOrder } from './drawOrder';
import { binPointLights, G, installShaderGlobals, MAX_POINT_LIGHTS, PointLightBuffer, pointLightData, setG, setGW } from './globals';
import { FrameGovernor, publishRenderScale } from './governor';
import { lodView } from './lod';
import { PostPipeline, type DebugView, type TonemapMode } from './PostPipeline';
import { FINE_LINES, finePixels, QUALITY_TIERS, type QualityTier } from './quality';
import { Sky } from './Sky';
import { StatsOverlay, type FrameStats } from './Stats';

export const DEFAULT_ENV: EnvSettings = {
  sky: 'clear',
  timeOfDay: 15,
  sunAzimuthDeg: 135,
  fogDensity: 0.004,
  fogColor: '#8fa3b8',
  exposure: 1,
  weather: 'none',
  weatherIntensity: 0,
  windDir: { x: 1, z: 0 },
  windStrength: 0.3,
};

/** The distance fog starts at this fraction of the camera's focus distance. */
const FOG_CLEAR = 0.92;
/** Creatures are drawn with the detail of a picture this high at most (see lod/index.ts). */
const MOVING_LOD_LINES = 1440;

export interface EngineOptions {
  /** The tier to start on, or a function that chooses it once the graphics device is known. */
  quality?: QualityLevel | ((device: GraphicsDevice) => QualityLevel);
  resolutionScale?: number;
  /** Show the stats overlay (also enabled by `?stats=1`). */
  stats?: boolean;
}

/** EngineApi plus the renderer's own extras (not part of the core contract). */
export interface RenderEngine extends EngineApi {
  /** The concrete rig (edge pan, shake scale, terrain follow, state). */
  readonly rig: RtsCameraRig;
  readonly stats: FrameStats;
  readonly quality: QualityLevel;
  /** The chip the browser draws with, named (device.ts). */
  readonly device: GraphicsDevice;
  /**
   * Called for every frame of the engine's own loop with the time since the frame before, in milliseconds, as the browser gives it.
   * Frames stepped by hand (`renderFrame`) are not reported. Returns an unsubscribe function.
   */
  onFrameTime(fn: (intervalMs: number) => void): () => void;
  /**
   * "Hold frame rate" as it stands: switched on, the factor in use, whether it has nothing more to give, and whether it is still at
   * work (`spent` and `busy` in governor.ts). The same object at every call, brought up to date by the call: it can be asked every
   * frame, and is to be read, not kept.
   */
  readonly frameRateHold: { on: boolean; scale: number; spent: boolean; busy: boolean };
  /** Resolved lighting/sky state of the current frame (key light direction/colour, fog colours…). */
  readonly atmosphere: Readonly<AtmoFrame>;
  /** 0–1 progress of the running environment transition (1 = settled). */
  readonly envTransition: number;
  setTonemap(mode: TonemapMode): void;
  setDebugView(view: DebugView): void;
  showStats(on: boolean): void;
  /** Sheet-lightning flash in the clouds + a brief cool light on the world. */
  lightning(strength?: number): void;
  /** World-height slab that holds shadow receivers (tightens the cascades). */
  setShadowBounds(minY: number, maxY: number): void;
  /**
   * "Hold frame rate" (governor.ts): while on, the internal resolution gives way in small steps when the graphics card cannot
   * keep up, down to 0.7 of the chosen one, and comes back. Off until the app turns it on; frames stepped by hand never
   * change it. `renderScaleNow()` tells the current factor.
   */
  setFrameRateHold(on: boolean): void;
  /** Keep the current resolution whatever happens (the game is paused). */
  freezeFrameRateHold(frozen: boolean): void;
  /** Time every render pass on the GPU (dev; replaces the whole-frame timer while on). */
  profileGpu(on: boolean): void;
  /** Smoothed GPU ms per pass while profiling. */
  readonly gpuPasses: Readonly<Record<string, number>>;
  /** Art-direction constants of the post chain (dev tuning). */
  readonly tune: PostPipeline['tune'];
}

interface EnvScalars {
  time: number;
  az: number;
  fogDensity: number;
  fogColor: RGB;
  exposure: number;
  windX: number;
  windZ: number;
}

const _col = new THREE.Color();
const _v = new THREE.Vector3();
function scalarsOf(env: EnvSettings): EnvScalars {
  _col.set(env.fogColor);
  const len = Math.hypot(env.windDir.x, env.windDir.z) || 1;
  return {
    time: ((env.timeOfDay % 24) + 24) % 24,
    az: env.sunAzimuthDeg,
    fogDensity: env.fogDensity,
    fogColor: [_col.r, _col.g, _col.b],
    exposure: env.exposure,
    windX: (env.windDir.x / len) * env.windStrength,
    windZ: (env.windDir.z / len) * env.windStrength,
  };
}
const wrapDelta = (from: number, to: number, period: number): number => ((((to - from) % period) + period * 1.5) % period) - period / 2;

class Engine implements RenderEngine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly rig: RtsCameraRig;
  readonly depthParams = { value: new THREE.Vector4(0.5, 2000, 1, 1) };
  elapsed = 0;
  quality: QualityLevel;
  readonly device: GraphicsDevice;

  private post: PostPipeline;
  private csm: CascadedShadows;
  private sky: Sky;
  private statsOverlay: StatsOverlay;
  private tier: QualityTier;
  private resolutionScale = 1;
  /** Lines of the picture at the chosen resolution. Detail follows this and not the governor: it must not flicker. */
  private lines = 1080;
  private fine = false;
  private readonly governor = new FrameGovernor();
  private holdRate = false;
  private holdFrozen = false;
  private readonly holdNow = { on: false, scale: 1, spent: false, busy: false };
  private cssW = 1;
  private cssH = 1;

  // environment blending
  private env: EnvSettings = { ...DEFAULT_ENV, windDir: { ...DEFAULT_ENV.windDir } };
  private fromLook: SkyLook = cloneLook(SKY_LOOKS.clear);
  private curLook: SkyLook = cloneLook(SKY_LOOKS.clear);
  private fromS: EnvScalars = scalarsOf(DEFAULT_ENV);
  private toS: EnvScalars = scalarsOf(DEFAULT_ENV);
  private curS: EnvScalars = scalarsOf(DEFAULT_ENV);
  private blendT = 1;
  private blendDur = 0;
  private atmo: AtmoFrame = makeAtmoFrame();
  private envTimer = 1e9;
  private envForce = true;
  private fog = new THREE.FogExp2(0x8fa3b8, 0.004);

  // lightning
  private flash = 0;
  private flashQueue = 0;
  private nextStrike = 4;

  private updaters = new Set<(dt: number, elapsed: number) => void>();
  private frameTimers = new Set<(intervalMs: number) => void>();
  private raf = 0;
  private last = 0;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private keyDir = new THREE.Vector3(0.4, 0.8, 0.4);
  private onResize: () => void;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, opts: EngineOptions = {}) {
    installShaderGlobals();
    this.canvas = canvas;
    this.resolutionScale = opts.resolutionScale ?? 1;

    const r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer = r;
    this.device = describeDevice(deviceText(r.getContext()));
    const wanted = typeof opts.quality === 'function' ? opts.quality(this.device) : opts.quality;
    this.quality = wanted && QUALITY_TIERS[wanted] ? wanted : 'ultra';
    this.tier = QUALITY_TIERS[this.quality];
    r.setPixelRatio(this.wantedPixelRatio());
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping; // tone mapping happens in the composite pass
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.BasicShadowMap; // raw depth: the engine's own PCSS filter samples it
    r.info.autoReset = false;
    this.lightBuffer = new PointLightBuffer(r.getContext() as WebGL2RenderingContext);
    r.setOpaqueSort(opaqueOrder as unknown as Parameters<typeof r.setOpaqueSort>[0]);

    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 2400);
    this.rig = new RtsCameraRig(this.camera, canvas);

    this.csm = new CascadedShadows(this.scene);
    this.sky = new Sky(r, this.tier.envSize);
    this.scene.add(this.sky.mesh);
    this.scene.fog = this.fog;
    this.post = new PostPipeline(r, this.tier);
    this.statsOverlay = new StatsOverlay(r);
    this.post.mark = (pass) => this.statsOverlay.mark(pass);
    const shadows = r.shadowMap;
    const renderShadows = shadows.render;
    shadows.render = (lights, scene, camera) => {
      if (!shadows.autoUpdate) return;
      this.statsOverlay.mark('shadow');
      renderShadows.call(shadows, lights, scene, camera);
      this.statsOverlay.mark('scene');
    };
    this.applyTier();

    let wantStats = opts.stats === true;
    try {
      wantStats ||= new URLSearchParams(window.location.search).get('stats') === '1';
    } catch {
      /* no location */
    }
    if (wantStats) this.statsOverlay.setVisible(true);

    this.setEnvironment({});
    this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    this.onResize = () => {
      // Browser zoom and another monitor change the ratio too.
      const ratio = this.wantedPixelRatio();
      if (ratio !== r.getPixelRatio()) r.setPixelRatio(ratio);
      this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    };
    window.addEventListener('resize', this.onResize);
  }

  // ─────────────────────────────────────────────── contract surface
  get cameraRig(): CameraRigApi {
    return this.rig;
  }
  get postfx(): PostFxApi {
    return this.post;
  }
  get sun(): THREE.DirectionalLight {
    return this.csm.lights[0];
  }
  get stats(): FrameStats {
    return this.statsOverlay.stats;
  }
  get atmosphere(): Readonly<AtmoFrame> {
    return this.atmo;
  }
  get envTransition(): number {
    return this.blendT;
  }
  get tune(): PostPipeline['tune'] {
    return this.post.tune;
  }

  setEnvironment(env: Partial<EnvSettings>, transitionSec = 0): void {
    const next: EnvSettings = { ...this.env, ...env, windDir: { ...(env.windDir ?? this.env.windDir) } };
    if (!SKY_LOOKS[next.sky]) next.sky = this.env.sky;
    this.env = next;
    // restart the blend from whatever is on screen right now
    this.fromLook = cloneLook(this.curLook);
    this.fromS = { ...this.curS, fogColor: [...this.curS.fogColor] as RGB };
    this.toS = scalarsOf(next);
    this.blendDur = Math.max(0, transitionSec);
    this.blendT = this.blendDur > 0 ? 0 : 1;
    if (this.blendT >= 1) {
      // resolve the light/fog state now (callers read engine.sun right away); the IBL capture waits for the next frame
      this.envForce = true;
      this.updateEnvironment(0, false);
    }
  }
  getEnvironment(): EnvSettings {
    return { ...this.env, windDir: { ...this.env.windDir } };
  }

  setQuality(q: QualityLevel, resolutionScale = 1): void {
    if (!QUALITY_TIERS[q]) return;
    this.quality = q;
    this.tier = QUALITY_TIERS[q];
    this.fine = false;
    this.resolutionScale = clamp(resolutionScale, 0.25, 2);
    this.governor.reset();
    this.renderer.setPixelRatio(this.wantedPixelRatio());
    this.post.setTier(this.tier);
    this.applyTier();
    this.resize(this.cssW, this.cssH);
    this.envForce = true;
  }

  getDepthTexture(): THREE.Texture | null {
    return this.post.depthTexture;
  }

  onUpdate(fn: (dt: number, elapsed: number) => void): () => void {
    this.updaters.add(fn);
    return () => this.updaters.delete(fn);
  }

  onFrameTime(fn: (intervalMs: number) => void): () => void {
    this.frameTimers.add(fn);
    return () => this.frameTimers.delete(fn);
  }

  start(): void {
    if (this.raf || this.disposed) return;
    this.last = performance.now();
    this.governor.settle();
    const tick = (now: number): void => {
      this.raf = requestAnimationFrame(tick);
      const interval = now - this.last;
      if (this.holdRate) {
        this.governor.frame(interval, this.statsOverlay.stats.gpuMs, this.holdFrozen);
        this.applyScale();
      }
      for (const fn of this.frameTimers) fn(interval);
      const dt = Math.min(0.1, interval / 1000);
      this.last = now;
      this.renderFrame(dt);
    };
    this.raf = requestAnimationFrame(tick);
  }
  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  renderFrame(dt: number): void {
    if (this.disposed) return;
    const r = this.renderer;
    this.statsOverlay.begin();
    r.info.reset();
    this.elapsed += dt;
    for (const fn of this.updaters) fn(dt, this.elapsed);
    this.rig.update(dt);
    const cam = this.camera;
    cam.updateMatrixWorld();

    this.updateEnvironment(dt);
    this.csm.update(cam, this.keyDir);
    this.writeCameraGlobals();
    lodView.x = cam.position.x;
    lodView.y = cam.position.y;
    lodView.z = cam.position.z;
    const slope = 2 * Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5)) * this.tier.lodPixels;
    lodView.metresPerPixel = slope / this.lines;
    lodView.metresPerPixelMoving = slope / Math.min(this.lines, MOVING_LOD_LINES);
    lodView.shadowMapSize = this.tier.shadowMapSize;
    const hasDistortion = this.scanScene();
    this.packLights();

    const prevAutoClear = r.autoClear;
    r.autoClear = false;
    this.post.render({
      scene: this.scene,
      camera: cam,
      dt,
      time: this.elapsed,
      atmo: this.atmo,
      look: this.curLook,
      csm: this.csm,
      focusDist: this.rig.distance,
      hasDistortion,
    });
    r.autoClear = prevAutoClear;
    this.statsOverlay.end(this.post.sceneCalls, this.post.width, this.post.height, this.quality);
  }

  rayFromNdc(x: number, y: number): THREE.Ray {
    this.raycaster.setFromCamera(this.ndc.set(x, y), this.camera);
    return this.raycaster.ray.clone();
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    this.cssW = w;
    this.cssH = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fitTargets();
  }

  /** What the governor leaves of the scene's resolution. */
  private applyScale(): void {
    const now = this.governor.scale;
    this.post.sceneScale = now;
    this.statsOverlay.scale = now;
    publishRenderScale(now);
  }

  /** Size the render targets: window × pixel ratio × tier × the player's setting. */
  private fitTargets(): void {
    const full = this.renderer.getPixelRatio() * this.tier.renderScale * this.resolutionScale;
    this.lines = this.cssH * full;
    const fine = this.lines > FINE_LINES;
    if (fine !== this.fine) {
      this.fine = fine;
      this.tier = fine ? finePixels(QUALITY_TIERS[this.quality]) : QUALITY_TIERS[this.quality];
      this.post.setTier(this.tier);
      this.applyTier();
    }
    this.post.setSize(this.cssW * full, this.cssH * full);
    this.applyScale();
    this.depthParams.value.set(this.camera.near, this.camera.far, 1 / this.post.width, 1 / this.post.height);
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.rig.dispose();
    this.statsOverlay.dispose();
    this.post.dispose();
    this.sky.dispose();
    this.csm.dispose();
    this.lightBuffer.dispose();
    this.scene.environment = null;
    this.renderer.dispose();
  }

  // ─────────────────────────────────────────────── extras
  setTonemap(mode: TonemapMode): void {
    this.post.tonemap = mode;
  }
  setDebugView(view: DebugView): void {
    this.post.debug = view;
  }
  showStats(on: boolean): void {
    this.statsOverlay.setVisible(on);
  }
  lightning(strength = 1): void {
    this.flash = Math.max(this.flash, clamp01(strength));
    this.flashQueue = Math.random() < 0.6 ? 0.08 + Math.random() * 0.1 : 0;
    this.sky.uniforms.uLightningPos.value.set((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5);
  }
  setFrameRateHold(on: boolean): void {
    if (on === this.holdRate) return;
    this.holdRate = on;
    this.governor.reset();
    this.applyScale();
  }
  freezeFrameRateHold(frozen: boolean): void {
    this.holdFrozen = frozen;
  }
  get frameRateHold(): { on: boolean; scale: number; spent: boolean; busy: boolean } {
    const g = this.governor, h = this.holdNow;
    h.on = this.holdRate;
    h.scale = g.scale;
    h.spent = this.holdRate && g.spent;
    h.busy = this.holdRate && g.busy;
    return h;
  }
  profileGpu(on: boolean): void {
    this.statsOverlay.setProfiling(on);
  }
  get gpuPasses(): Readonly<Record<string, number>> {
    return this.statsOverlay.passes;
  }
  setShadowBounds(minY: number, maxY: number): void {
    this.csm.minY = minY;
    this.csm.maxY = maxY;
  }

  // ─────────────────────────────────────────────── internals
  private wantedPixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, this.tier.maxPixelRatio);
  }

  private applyTier(): void {
    const t = this.tier;
    this.csm.configure(t.cascades, t.shadowMapSize, t.shadowBlockerTaps, t.shadowPcfTaps, t.cascadeRatio);
    this.sky.setQuality(t.skyOctaves, t.auroraSteps, t.envSize);
  }

  private updateEnvironment(dt: number, capture = true): void {
    // blend
    const blending = this.blendT < 1;
    if (blending) this.blendT = Math.min(1, this.blendT + dt / Math.max(this.blendDur, 1e-3));
    const e = this.blendT * this.blendT * (3 - 2 * this.blendT);
    const a = this.fromS, b = this.toS, c = this.curS;
    lerpLook(this.curLook, this.fromLook, SKY_LOOKS[this.env.sky], e);
    c.time = (((a.time + wrapDelta(a.time, b.time, 24) * e) % 24) + 24) % 24;
    c.az = a.az + wrapDelta(a.az, b.az, 360) * e;
    c.fogDensity = lerp(a.fogDensity, b.fogDensity, e);
    c.exposure = lerp(a.exposure, b.exposure, e);
    c.windX = lerp(a.windX, b.windX, e);
    c.windZ = lerp(a.windZ, b.windZ, e);
    for (let i = 0; i < 3; i++) c.fogColor[i] = lerp(a.fogColor[i], b.fogColor[i], e);

    const look = this.curLook;
    const f = resolveAtmosphere({ look, timeOfDay: c.time, sunAzimuthDeg: c.az, fogDensity: c.fogDensity, fogColor: c.fogColor, exposure: c.exposure }, this.atmo);

    // lightning (storms strike on their own; anyone may call lightning())
    if (look.n.lightning > 0.05) {
      this.nextStrike -= dt * look.n.lightning;
      if (this.nextStrike <= 0) {
        this.lightning(0.55 + Math.random() * 0.45);
        this.nextStrike = 2.5 + Math.random() * 7;
      }
    }
    if (this.flashQueue > 0) {
      this.flashQueue -= dt;
      if (this.flashQueue <= 0) this.flash = Math.max(this.flash, 0.5 + Math.random() * 0.5);
    }
    this.flash *= Math.exp(-dt * 8.5);
    if (this.flash < 0.003) this.flash = 0;
    const fl = this.flash;

    // key light
    this.keyDir.set(f.keyDir[0], f.keyDir[1], f.keyDir[2]).normalize();
    const sun = this.csm.lights[0];
    sun.color.setRGB(lerp(f.keyColor[0], 0.75, fl * 0.5), lerp(f.keyColor[1], 0.85, fl * 0.5), lerp(f.keyColor[2], 1, fl * 0.5));
    sun.intensity = f.keyIntensity + fl * 2.8; // lightning is a hard light with shadows; as ambient light it reads as milk
    this.csm.lightSize = look.n.shadowSoft;
    this.csm.maxPenumbra = clamp(look.n.shadowSoft * 55, 0.6, 5);

    // fog + shared globals
    const dens = f.fogDensity;
    setG(G.FOG_COLOR, f.fogColor[0], f.fogColor[1], f.fogColor[2], dens);
    setG(G.FOG_SUN, f.fogSun[0], f.fogSun[1], f.fogSun[2], look.n.fogFalloff);
    setG(G.SUN_DIR, this.keyDir.x, this.keyDir.y, this.keyDir.z, 0);
    setG(G.FOG_ZENITH, f.fogZenith[0], f.fogZenith[1], f.fogZenith[2], 1);
    const cs = look.n.cloudShadow * (f.keyIsMoon ? 0.6 : 1);
    setG(G.CLOUD, 0.012, look.n.cloudShadowCover, 0.14, cs);
    setG(G.CLOUD2, this.sky.cloudOffset.x * 3.0, this.sky.cloudOffset.y * 3.0, 140, 7);
    setG(G.MISC, fl, this.rig.distance * FOG_CLEAR, 0, 0);
    this.fog.color.setRGB(f.fogColor[0], f.fogColor[1], f.fogColor[2]);
    this.fog.density = dens;
    if (this.scene.fog !== this.fog && this.scene.fog === null) this.scene.fog = this.fog;
    this.renderer.toneMappingExposure = f.exposure;

    // sky + image-based lighting
    this.sky.update(f, look, dt, this.elapsed, c.windX, c.windZ, fl);
    this.envTimer += dt;
    const interval = blending ? 0.1 : look.n.aurora > 0.1 || look.n.cloudCover > 0.05 ? 2.0 : 6.0;
    if (capture && (this.envForce || this.envTimer >= interval)) {
      this.envForce = false;
      this.envTimer = 0;
      this.scene.environment = this.sky.updateEnvironment();
    }
    this.scene.environmentIntensity = look.n.ambient * (1 + fl * 0.3);
  }

  private writeCameraGlobals(): void {
    const cam = this.camera;
    const e = cam.matrixWorld.elements;
    const ty = Math.tan(THREE.MathUtils.degToRad(cam.fov * 0.5));
    const tx = ty * cam.aspect;
    setG(G.CAM_POS, e[12], e[13], e[14], 1);
    setG(G.RAY_X, e[0] * tx, e[1] * tx, e[2] * tx, 1 / this.post.width);
    setG(G.RAY_Y, e[4] * ty, e[5] * ty, e[6] * ty, 1 / this.post.height);
    setG(G.RAY_Z, -e[8], -e[9], -e[10], this.elapsed);
  }

  private pointLights: THREE.PointLight[] = [];
  private readonly lightBuffer: PointLightBuffer;
  /** Upload the lights that are on; every lit shader loops over exactly those. */
  private packLights(): void {
    const view = this.camera.matrixWorldInverse, d = pointLightData, list = this.pointLights;
    let n = 0;
    for (let i = 0; i < list.length && n < MAX_POINT_LIGHTS; i++) {
      const l = list[i];
      if (l.intensity <= 0) continue;
      const o = n++ * 8;
      _v.setFromMatrixPosition(l.matrixWorld).applyMatrix4(view);
      d[o] = _v.x; d[o + 1] = _v.y; d[o + 2] = _v.z; d[o + 3] = l.distance;
      d[o + 4] = l.color.r * l.intensity; d[o + 5] = l.color.g * l.intensity; d[o + 6] = l.color.b * l.intensity; d[o + 7] = l.decay;
    }
    setGW(G.MISC, n);
    const p = this.camera.projectionMatrix.elements;
    binPointLights(n, p[0], p[5], this.camera.near);
    this.lightBuffer.upload(n);
  }

  /** Make every light reach the FX stage, collect the point lights, report whether anything wants the distortion pass. */
  private scanScene(): boolean {
    // every stage must see the same lights: three re-resolves all lit programs whenever the light setup changes
    const fxBits = (1 << LAYERS.FX) | (1 << LAYERS.DEBUG) | (1 << LAYERS.DISTORTION);
    const distBit = 1 << LAYERS.DISTORTION;
    let distortion = false;
    this.pointLights.length = 0;
    this.scene.traverseVisible((o) => {
      if ((o as THREE.Light).isLight) {
        o.layers.mask |= fxBits;
        if ((o as THREE.PointLight).isPointLight) {
          o.updateWorldMatrix(true, false);
          this.pointLights.push(o as THREE.PointLight);
        }
      }
      else if (!distortion && (o.layers.mask & distBit) !== 0 && ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite || (o as THREE.Line).isLine)) distortion = true;
    });
    return distortion;
  }
}

/** Create the engine on a canvas. */
export function createEngine(canvas: HTMLCanvasElement, opts?: EngineOptions): RenderEngine {
  return new Engine(canvas, opts);
}
