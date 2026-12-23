/**
 * BASELINE engine — a minimal but working EngineApi so every dev page runs from day one.
 * The render module owner replaces the internals (HDR post chain, CSM shadows, sky, volumetrics,
 * proper camera rig) while keeping `createEngine()` and the EngineApi contract intact.
 */
import * as THREE from 'three';
import type { CameraRigApi, EngineApi, PostFxApi, QualityLevel } from '../core/engine';
import type { EnvSettings, Vec3 } from '../core/types';
import { clamp, damp } from '../core/util';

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

class BasicCameraRig implements CameraRigApi {
  readonly target = new THREE.Vector3();
  private goal = new THREE.Vector3();
  private yaw = Math.PI * 0.25;
  private pitch = THREE.MathUtils.degToRad(55);
  private dist = 70;
  private goalDist = 70;
  private bounds = { minX: -1e4, minZ: -1e4, maxX: 1e4, maxZ: 1e4 };
  private enabled = true;
  private trauma = 0;
  private keys = new Set<string>();
  private drag: { button: number; x: number; y: number } | null = null;
  private orbiting: { center: THREE.Vector3; speed: number } | null = null;

  constructor(private camera: THREE.PerspectiveCamera, private dom: HTMLElement) {
    dom.addEventListener('wheel', (e) => {
      if (!this.enabled) return;
      e.preventDefault();
      this.goalDist = clamp(this.goalDist * (1 + Math.sign(e.deltaY) * 0.12), 12, 260);
    }, { passive: false });
    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled || (e.button !== 1 && e.button !== 2)) return;
      this.drag = { button: e.button, x: e.clientX, y: e.clientY };
    });
    window.addEventListener('pointerup', () => (this.drag = null));
    window.addEventListener('pointermove', (e) => {
      if (!this.drag || !this.enabled) return;
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      if (this.drag.button === 2) {
        this.yaw -= dx * 0.005;
        this.pitch = clamp(this.pitch + dy * 0.004, THREE.MathUtils.degToRad(18), THREE.MathUtils.degToRad(86));
      } else {
        const s = this.dist * 0.0016;
        const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
        this.goal.x -= (dx * fz + dy * fx) * s;
        this.goal.z -= (-dx * fx + dy * fz) * s;
      }
    });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
  }

  setBounds(minX: number, minZ: number, maxX: number, maxZ: number): void {
    this.bounds = { minX, minZ, maxX, maxZ };
  }
  focus(pos: Vec3, opts?: { distance?: number; yawDeg?: number; pitchDeg?: number; immediate?: boolean }): void {
    this.goal.set(pos.x, pos.y, pos.z);
    if (opts?.distance) this.goalDist = opts.distance;
    if (opts?.yawDeg !== undefined) this.yaw = THREE.MathUtils.degToRad(opts.yawDeg);
    if (opts?.pitchDeg !== undefined) this.pitch = THREE.MathUtils.degToRad(opts.pitchDeg);
    if (opts?.immediate) {
      this.target.copy(this.goal);
      this.dist = this.goalDist;
    }
  }
  shake(amount: number): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }
  setEnabled(on: boolean): void {
    this.enabled = on;
  }
  orbit(center: Vec3, opts?: { distance?: number; pitchDeg?: number; speedDegPerSec?: number }): () => void {
    this.goal.set(center.x, center.y, center.z);
    if (opts?.distance) this.goalDist = opts.distance;
    if (opts?.pitchDeg !== undefined) this.pitch = THREE.MathUtils.degToRad(opts.pitchDeg);
    this.orbiting = { center: new THREE.Vector3(center.x, center.y, center.z), speed: THREE.MathUtils.degToRad(opts?.speedDegPerSec ?? 6) };
    return () => (this.orbiting = null);
  }
  update(dt: number): void {
    if (this.orbiting) this.yaw += this.orbiting.speed * dt;
    if (this.enabled && !this.orbiting) {
      const sp = this.dist * 0.9 * dt;
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      let mx = 0, mz = 0;
      if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) mz -= 1;
      if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) mz += 1;
      if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
      if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;
      this.goal.x += (mx * fz + mz * fx) * sp;
      this.goal.z += (-mx * fx + mz * fz) * sp;
      if (this.keys.has('KeyQ')) this.yaw += dt * 1.4;
      if (this.keys.has('KeyE')) this.yaw -= dt * 1.4;
    }
    this.goal.x = clamp(this.goal.x, this.bounds.minX, this.bounds.maxX);
    this.goal.z = clamp(this.goal.z, this.bounds.minZ, this.bounds.maxZ);
    this.target.x = damp(this.target.x, this.goal.x, 10, dt);
    this.target.y = damp(this.target.y, this.goal.y, 10, dt);
    this.target.z = damp(this.target.z, this.goal.z, 10, dt);
    this.dist = damp(this.dist, this.goalDist, 8, dt);
    const cp = Math.cos(this.pitch), sp2 = Math.sin(this.pitch);
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.dist,
      this.target.y + sp2 * this.dist,
      this.target.z + Math.cos(this.yaw) * cp * this.dist,
    );
    this.camera.lookAt(this.target);
    if (this.trauma > 0) {
      const t = this.trauma * this.trauma;
      this.camera.position.x += (Math.random() - 0.5) * t * 1.2;
      this.camera.position.y += (Math.random() - 0.5) * t * 1.2;
      this.trauma = Math.max(0, this.trauma - dt * 1.6);
    }
  }
}

class NullPostFx implements PostFxApi {
  flash(): void {}
  setDanger(): void {}
  setPowerLoss(): void {}
  pulse(): void {}
  setBloom(): void {}
  setDof(): void {}
}

class BasicEngine implements EngineApi {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly cameraRig: CameraRigApi;
  readonly postfx: PostFxApi = new NullPostFx();
  readonly sun: THREE.DirectionalLight;
  readonly depthParams = { value: new THREE.Vector4(0.5, 2000, 1, 1) };
  elapsed = 0;
  private env: EnvSettings = { ...DEFAULT_ENV };
  private updaters = new Set<(dt: number, elapsed: number) => void>();
  private raf = 0;
  private last = 0;
  private raycaster = new THREE.Raycaster();
  private hemi: THREE.HemisphereLight;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.5, 2000);
    this.cameraRig = new BasicCameraRig(this.camera, canvas);
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x30281e, 0.9);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const c = this.sun.shadow.camera;
    c.left = -120; c.right = 120; c.top = 120; c.bottom = -120; c.near = 1; c.far = 600;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.scene.add(this.sun, this.sun.target);
    this.setEnvironment({});
    this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight);
    window.addEventListener('resize', () => this.resize(canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight));
  }

  setEnvironment(env: Partial<EnvSettings>): void {
    this.env = { ...this.env, ...env };
    const e = this.env;
    const col = new THREE.Color(e.fogColor);
    this.scene.background = col;
    this.scene.fog = new THREE.FogExp2(col, e.fogDensity);
    this.renderer.toneMappingExposure = e.exposure;
    const elev = THREE.MathUtils.degToRad(clamp(Math.sin(((e.timeOfDay - 6) / 12) * Math.PI) * 70, 8, 80));
    const az = THREE.MathUtils.degToRad(e.sunAzimuthDeg);
    this.sun.position.set(Math.cos(az) * Math.cos(elev) * 200, Math.sin(elev) * 200, Math.sin(az) * Math.cos(elev) * 200);
  }
  getEnvironment(): EnvSettings {
    return { ...this.env };
  }
  setQuality(_q: QualityLevel, resolutionScale = 1): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2) * resolutionScale);
  }
  getDepthTexture(): THREE.Texture | null {
    return null;
  }
  onUpdate(fn: (dt: number, elapsed: number) => void): () => void {
    this.updaters.add(fn);
    return () => this.updaters.delete(fn);
  }
  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const tick = (now: number): void => {
      this.raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - this.last) / 1000);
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
    this.elapsed += dt;
    for (const fn of this.updaters) fn(dt, this.elapsed);
    this.cameraRig.update(dt);
    this.sun.target.position.copy(this.cameraRig.target);
    this.renderer.render(this.scene, this.camera);
  }
  rayFromNdc(x: number, y: number): THREE.Ray {
    this.raycaster.setFromCamera(new THREE.Vector2(x, y), this.camera);
    return this.raycaster.ray.clone();
  }
  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.depthParams.value.set(this.camera.near, this.camera.far, 1 / width, 1 / height);
  }
  dispose(): void {
    this.stop();
    this.renderer.dispose();
  }
}

/** Create the engine on a canvas. Keep this signature. */
export function createEngine(canvas: HTMLCanvasElement, _opts?: { quality?: QualityLevel }): EngineApi {
  return new BasicEngine(canvas);
}
