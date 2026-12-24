/**
 * VfxSystem — implements VfxApi. Owns the particle meshes, beams, lightning, tracers, ribbons,
 * shockwaves, decals, floating text, weather and the flash-light pool, and runs effect instances
 * (timelines, rate emitters, sub-emitter carriers, scripts). The per-frame update is allocation-free.
 */
import * as THREE from 'three';
import type { BeamHandle, EngineApi, FxHandle, VfxApi } from '../core/engine';
import type { Vec3, WeatherKind } from '../core/types';
import { Rng } from '../core/util';
import { createVfxTextures, type VfxTextures } from './atlas';
import { ParticleMesh, ParticleTypes, type ParticleShared } from './particles';
import { Lightning, Ribbons, Tracers, type LineShared } from './lines';
import { Beams, BEAM_STYLES, type BeamStyle } from './beams';
import { Decals, DECAL_KINDS, Shockwaves } from './ground';
import { FloatingText } from './text';
import { LightPool } from './lights';
import { Weather } from './weather';
import { hi, lo, type BoltDef, type CarrierDef, type EffectDef, type EmitterDef, type FxInstanceView, type FxRuntime, type LightDef, type Tint } from './defs';
import { BEAM_DEFS, DECAL_DEFAULTS, EFFECTS } from './library';

export interface VfxOptions {
  /** Particles per layer (back / front). Default 65536 each. */
  particleCapacity?: number;
  /** Real point lights kept in the scene. Default 8. */
  lightBudget?: number;
  atlasSize?: number;
  /** Let big effects add camera shake / post pulses themselves. Default true. */
  cameraFeedback?: boolean;
  seed?: number;
}

export interface VfxLoopHandle extends FxHandle {
  setPosition(p: Vec3): void;
  setIntensity(v: number): void;
  setDirection(d: Vec3): void;
  setScale(s: number): void;
}

export interface VfxStats { particlesEmitted: number; instances: number; carriers: number; types: number }

/** VfxApi plus module-local extensions (see README: contract requests). */
export interface VfxSystemApi extends VfxApi {
  loop(id: string, pos: Vec3, opts?: { dir?: Vec3; scale?: number; color?: string }): VfxLoopHandle;
  /** Height of the walkable surface, used for bounce / ground fades / decals of airborne effects. */
  setGroundSampler(fn: ((x: number, z: number) => number) | null): void;
  /** Skip weather fade-in (screenshots). */
  snapWeather(): void;
  stats(): VfxStats;
  readonly textures: VfxTextures;
}

const TWO_PI = Math.PI * 2;
const MAX_INST = 512;
const MAX_CARRIERS = 384;
const MAX_RATE = 20;
/** Sprites that are one large sheet of light (a flash, a ring) rather than many small particles. */
const GLARE_SPRITES = new Set(['glow', 'star', 'ring', 'shock', 'hex', 'flare']);
/** Recent sheets of light remembered for `VfxSystem.crowd`, and how strongly each one dims the next. */
const GLARE_N = 96, GLARE_K = 1.5;
const SHAPE = { point: 0, sphere: 1, disc: 2, line: 3 } as const;

interface CEmitter {
  def: EmitterDef; type: number; mesh: ParticleMesh; shape: number; tint: boolean; onGround: boolean;
  n0: number; n1: number; rate: number; delay: number; dur: number;
  r0: number; r1: number; f0: number; f1: number; y0: number; y1: number; cosA: number; cosB: number;
  s0: number; s1: number; o0: number; o1: number; u0: number; u1: number; l0: number; l1: number; z0: number; z1: number;
  /** Radius (m) of a big additive sprite that whites out when many land on one spot; 0 = never does. */
  glare: number; glareLife: number;
  rot: number; spin: number; a0: number; a1: number; b0: number; b1: number;
}
interface CCarrier { def: CarrierDef; trail: CEmitter[]; death: CEffect | null | undefined }
interface CAction { t: number; kind: number; i: number }
interface CEffect {
  id: string; def: EffectDef; emitters: CEmitter[]; rate: number[]; actions: CAction[]; carriers: CCarrier[];
  periodic: BoltDef[]; duration: number; immediate: boolean; r: number; g: number; b: number;
}
const A_BURST = 0, A_LIGHT = 1, A_RING = 2, A_DECAL = 3, A_CARRIER = 4, A_BOLT = 5;

class FxInst implements FxInstanceView {
  active = false; gen = 0; serial = 0; fx: CEffect | null = null; looping = false; stopped = false;
  x = 0; y = 0; z = 0; px = 0; py = 0; pz = 0;
  dx = 0; dy = 1; dz = 0; ux = 1; uy = 0; uz = 0; wx = 0; wy = 0; wz = 1;
  scale = 1; lifeScale = 1; age = 0; groundY = 0; intensity = 1; hasDir = false;
  r = 1; g = 1; b = 1;
  next = 0;
  readonly acc = new Float32Array(MAX_RATE);
  readonly boltAcc = new Float32Array(4);
  readonly lightIds = new Int32Array(4);
  ribbon = -1;
  readonly state = new Float32Array(8);
}

const DEAD: VfxLoopHandle = { stop() {}, setPosition() {}, setIntensity() {}, setDirection() {}, setScale() {}, alive: false };
const DEAD_BEAM: BeamHandle = { stop() {}, set() {}, setPosition() {}, setIntensity() {}, alive: false };

function setBasis(I: FxInst, dx: number, dy: number, dz: number): void {
  const l = Math.hypot(dx, dy, dz);
  if (l < 1e-6) { dx = 0; dy = 1; dz = 0; } else { dx /= l; dy /= l; dz /= l; }
  I.dx = dx; I.dy = dy; I.dz = dz;
  // u = d × ref, w = d × u
  let ux: number, uy: number, uz: number;
  if (Math.abs(dy) > 0.99) { ux = 1; uy = 0; uz = 0; }
  else { ux = -dz; uy = 0; uz = dx; const ul = Math.hypot(ux, uz); ux /= ul; uz /= ul; }
  I.ux = ux; I.uy = uy; I.uz = uz;
  I.wx = dy * uz - dz * uy; I.wy = dz * ux - dx * uz; I.wz = dx * uy - dy * ux;
}

export class VfxSystem implements VfxSystemApi, FxRuntime {
  time = 0;
  readonly rng: Rng;
  readonly textures: VfxTextures;
  private engine: EngineApi;
  private root = new THREE.Group();
  private types = new ParticleTypes();
  private shared: ParticleShared;
  private line: LineShared;
  private back: ParticleMesh;
  private front: ParticleMesh;
  private distort: ParticleMesh;
  private boltSys: Lightning;
  private ribbons: Ribbons;
  private tracers: Tracers;
  private beams: Beams;
  private shock: Shockwaves;
  private decals: Decals;
  private texts: FloatingText;
  private lights: LightPool;
  private weather: Weather;
  private fx = new Map<string, CEffect>();
  private inst: FxInst[] = [];
  private scratch = [new FxInst(), new FxInst(), new FxInst(), new FxInst(), new FxInst(), new FxInst()];
  private depth = 0;
  /** Ring buffer of recent sheets of light: x, y, z, radius, end time, brightness, serial. */
  private glare = new Float32Array(GLARE_N * 7).fill(-1e9);
  private glareAt = 0;
  private serial = 0;
  private tmp2 = new FxInst();
  private instCount = 0;
  // carriers (SoA)
  private cActive = new Uint8Array(MAX_CARRIERS);
  private cPos = new Float32Array(MAX_CARRIERS * 3);
  private cVel = new Float32Array(MAX_CARRIERS * 3);
  private cPar = new Float32Array(MAX_CARRIERS * 8); // age, life, scale, groundY, r, g, b, bounces
  private cAcc = new Float32Array(MAX_CARRIERS * 4);
  private cRibbon = new Int32Array(MAX_CARRIERS);
  private cDef: (CCarrier | null)[] = new Array<CCarrier | null>(MAX_CARRIERS).fill(null);
  private carrierCount = 0;
  private beamLight = new Int32Array(64).fill(-1);
  private colors = new Map<string, Float32Array>();
  private c = new THREE.Color();
  private v2 = new THREE.Vector2();
  private v3 = new THREE.Vector3();
  private ambient = new THREE.Color(0.5, 0.5, 0.5);
  private frame = 0;
  /** engine.elapsed at the last update. */
  private realAt = 0;
  private ground: ((x: number, z: number) => number) | null = null;
  private feedback: boolean;
  private disposed = false;

  constructor(engine: EngineApi, opts: VfxOptions = {}) {
    this.engine = engine;
    this.rng = new Rng(opts.seed ?? 0xe3be5);
    this.feedback = opts.cameraFeedback !== false;
    this.textures = createVfxTextures(engine.renderer, opts.atlasSize ?? 4096);
    const uTime = { value: 0 }, uViewH = { value: 1080 };
    const flashPos = [0, 1, 2, 3].map(() => new THREE.Vector4(0, -1e4, 0, 1));
    const flashCol = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.shared = {
      uTime, uRealTime: { value: 0 }, uViewH, uClearTime: { value: -1e9 }, uTypeTex: { value: this.types.texture }, uCurl: { value: this.textures.curl },
      uAtlas: { value: this.textures.atlas }, uWind: { value: new THREE.Vector3() },
      uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.4).normalize() }, uSunCol: { value: new THREE.Color(1, 1, 1) },
      uAmbSky: { value: new THREE.Color(0.3, 0.35, 0.45) }, uAmbGnd: { value: new THREE.Color(0.12, 0.1, 0.08) },
      uFlashPos: { value: flashPos }, uFlashCol: { value: flashCol },
      uFogColor: { value: new THREE.Color(0.5, 0.55, 0.6) }, uFogDensity: { value: 0 },
      uDepthTex: { value: null }, uDepthParams: engine.depthParams,
    };
    this.line = { uTime, uViewH, uNoise: { value: this.textures.noise } };
    const cap = opts.particleCapacity ?? 65536;
    this.back = new ParticleMesh(cap, this.shared, 'back', 10);
    this.front = new ParticleMesh(cap, this.shared, 'front', 12);
    this.distort = new ParticleMesh(4096, this.shared, 'distort', 0);
    this.boltSys = new Lightning(this.line, this.rng);
    this.ribbons = new Ribbons(this.line, this.rng);
    this.tracers = new Tracers(this.line);
    this.beams = new Beams(this.line);
    this.shock = new Shockwaves(this.line);
    this.decals = new Decals(this.line, this.shared);
    this.texts = new FloatingText(uTime);
    this.lights = new LightPool(engine.scene, opts.lightBudget ?? 8, flashPos, flashCol);
    this.root.name = 'vfx';
    this.root.add(this.decals.mesh, this.shock.mesh, this.shock.distortMesh, this.back.mesh, this.ribbons.segs.mesh, this.front.mesh, this.distort.mesh,
      this.beams.mesh, this.tracers.mesh, this.boltSys.segs.mesh, this.texts.mesh);
    engine.scene.add(this.root);
    this.weather = new Weather(engine.scene, this.textures.atlas, { uTime, uViewH });
    for (let i = 0; i < MAX_INST; i++) this.inst.push(new FxInst());
    for (const id of Object.keys(EFFECTS)) this.fx.set(id, this.compile(id, EFFECTS[id]));
    this.syncEnvironment(true);
  }

  // ───────────────────────────────────────────── compile
  private cEmitter(e: EmitterDef): CEmitter {
    const type = this.types.register(e.p);
    const layer = this.types.layerOf[type];
    const cone = e.cone ?? [0, 180];
    const additive = e.p.add === undefined ? layer === 1 : e.p.add === 1;
    const glare = additive && GLARE_SPRITES.has(e.p.sprite) && !e.rate && hi(e.n ?? 0) <= 2 && hi(e.size) >= 1 ? hi(e.size) / 2 : 0;
    return {
      glare, glareLife: hi(e.life), def: e, type, mesh: layer === 0 ? this.back : layer === 1 ? this.front : this.distort,
      shape: SHAPE[e.shape ?? 'point'], tint: e.tint === true, onGround: e.onGround === true,
      n0: lo(e.n ?? 0), n1: hi(e.n ?? 0), rate: e.rate ?? 0, delay: e.delay ?? 0, dur: e.dur ?? Infinity,
      r0: lo(e.rad ?? 0), r1: hi(e.rad ?? 0), f0: lo(e.fwd ?? 0), f1: hi(e.fwd ?? 0), y0: lo(e.y ?? 0), y1: hi(e.y ?? 0),
      cosA: Math.cos(cone[0] * Math.PI / 180), cosB: Math.cos(cone[1] * Math.PI / 180),
      s0: lo(e.speed ?? 0), s1: hi(e.speed ?? 0), o0: lo(e.out ?? 0), o1: hi(e.out ?? 0), u0: lo(e.up ?? 0), u1: hi(e.up ?? 0),
      l0: lo(e.life), l1: hi(e.life), z0: lo(e.size), z1: hi(e.size),
      rot: e.rot === undefined || e.rot === 'rand' ? -1 : e.rot, spin: e.spin ?? 0,
      a0: lo(e.alpha ?? 1), a1: hi(e.alpha ?? 1), b0: lo(e.bright ?? 1), b1: hi(e.bright ?? 1),
    };
  }

  private compile(id: string, def: EffectDef): CEffect {
    const emitters = (def.emitters ?? []).map((e) => this.cEmitter(e));
    const actions: CAction[] = [];
    const rate: number[] = [];
    let duration = def.duration ?? 0;
    emitters.forEach((e, i) => {
      if (e.rate > 0) { rate.push(i); if (e.dur !== Infinity) duration = Math.max(duration, e.delay + e.dur); }
      else { actions.push({ t: e.delay, kind: A_BURST, i }); duration = Math.max(duration, e.delay); }
    });
    if (rate.length > MAX_RATE) throw new Error(`vfx: effect ${id} has too many rate emitters`);
    (def.lights ?? []).forEach((l, i) => { actions.push({ t: l.delay ?? 0, kind: A_LIGHT, i }); duration = Math.max(duration, l.delay ?? 0); });
    (def.rings ?? []).forEach((l, i) => { actions.push({ t: l.delay ?? 0, kind: A_RING, i }); duration = Math.max(duration, l.delay ?? 0); });
    (def.decals ?? []).forEach((l, i) => { actions.push({ t: l.delay ?? 0, kind: A_DECAL, i }); duration = Math.max(duration, l.delay ?? 0); });
    const carriers: CCarrier[] = (def.carriers ?? []).map((c) => ({ def: c, trail: c.trail.map((e) => this.cEmitter(e)), death: undefined }));
    carriers.forEach((c, i) => { actions.push({ t: c.def.delay ?? 0, kind: A_CARRIER, i }); duration = Math.max(duration, c.def.delay ?? 0); });
    const periodic: BoltDef[] = [];
    (def.bolts ?? []).forEach((b, i) => {
      if (b.every) { periodic.push(b); if (b.dur) duration = Math.max(duration, (b.delay ?? 0) + b.dur); }
      else { actions.push({ t: b.delay ?? 0, kind: A_BOLT, i }); duration = Math.max(duration, b.delay ?? 0); }
    });
    actions.sort((a, b) => a.t - b.t);
    this.c.setHex(def.color ?? 0xffffff);
    const immediate = duration <= 0 && rate.length === 0 && periodic.length === 0 && !def.script;
    return { id, def, emitters, rate, actions, carriers, periodic, duration, immediate, r: this.c.r, g: this.c.g, b: this.c.b };
  }

  // ───────────────────────────────────────────── helpers
  private rgb(color: string): Float32Array {
    let c = this.colors.get(color);
    if (!c) {
      this.c.set(color);
      c = new Float32Array([this.c.r, this.c.g, this.c.b]);
      this.colors.set(color, c);
    }
    return c;
  }
  private tintOf(t: Tint | undefined, I: FxInst): THREE.Color {
    if (t === undefined || t === 'tint') return this.c.setRGB(I.r, I.g, I.b);
    return this.c.setHex(t);
  }
  private groundAt(x: number, y: number, z: number): number {
    return this.ground ? this.ground(x, z) : Math.min(y, 0);
  }
  private range(a: number, b: number): number { return a + (b - a) * this.rng.next(); }

  private setup(I: FxInst, fx: CEffect, x: number, y: number, z: number, dir: Vec3 | undefined, scale: number, color: string | undefined): void {
    I.fx = fx;
    I.serial = this.serial = (this.serial + 1) % 1e6;
    I.x = I.px = x; I.y = I.py = y; I.z = I.pz = z;
    const dd = fx.def.dir;
    I.hasDir = !!dir;
    if (dir) setBasis(I, dir.x, dir.y, dir.z); else if (dd) setBasis(I, dd[0], dd[1], dd[2]); else setBasis(I, 0, 1, 0);
    I.scale = scale; I.lifeScale = Math.pow(scale, 0.25);
    I.age = 0; I.next = 0; I.intensity = 1; I.stopped = false; I.ribbon = -1;
    I.groundY = this.groundAt(x, y, z);
    if (color) { const c = this.rgb(color); I.r = c[0]; I.g = c[1]; I.b = c[2]; } else { I.r = fx.r; I.g = fx.g; I.b = fx.b; }
    I.acc.fill(0); I.boltAcc.fill(0); I.lightIds.fill(-1); I.state.fill(0);
  }

  /** Spawn `count` particles of one emitter. `interp` spreads them along the instance's motion this frame. */
  private emit(ce: CEmitter, count: number, I: FxInst, dt: number, interp: boolean, alphaMul: number): void {
    const rng = this.rng, s = I.scale, mesh = ce.mesh, t0 = this.time;
    const tr = ce.tint ? I.r : 1, tg = ce.tint ? I.g : 1, tb = ce.tint ? I.b : 1;
    for (let k = 0; k < count; k++) {
      let bx = I.x, by = I.y, bz = I.z, born = t0;
      if (interp) {
        const f = (k + rng.next()) / count;
        bx = I.px + (I.x - I.px) * f; by = I.py + (I.y - I.py) * f; bz = I.pz + (I.z - I.pz) * f;
        born = t0 - (1 - f) * dt;
      }
      let nx = 0, ny = 0, nz = 0, ox = 0, oy = 0, oz = 0, hasN = false;
      if (ce.shape === 1) {
        const zz = rng.next() * 2 - 1, a = rng.next() * TWO_PI, rr = Math.sqrt(1 - zz * zz);
        nx = rr * Math.cos(a); ny = zz; nz = rr * Math.sin(a);
        const rad = (ce.r0 + (ce.r1 - ce.r0) * Math.cbrt(rng.next())) * s;
        ox = nx * rad; oy = ny * rad; oz = nz * rad; hasN = true;
      } else if (ce.shape === 2) {
        const a = rng.next() * TWO_PI, ca = Math.cos(a), sa = Math.sin(a);
        if (ce.onGround) { nx = ca; ny = 0; nz = sa; }
        else { nx = I.ux * ca + I.wx * sa; ny = I.uy * ca + I.wy * sa; nz = I.uz * ca + I.wz * sa; }
        const rad = Math.sqrt(ce.r0 * ce.r0 + (ce.r1 * ce.r1 - ce.r0 * ce.r0) * rng.next()) * s;
        ox = nx * rad; oy = ny * rad; oz = nz * rad; hasN = true;
      } else if (ce.shape === 3) {
        const l = (ce.r0 + (ce.r1 - ce.r0) * rng.next()) * s;
        ox = I.dx * l; oy = I.dy * l; oz = I.dz * l;
      }
      if (ce.f0 !== 0 || ce.f1 !== 0) {
        const f = (ce.f0 + (ce.f1 - ce.f0) * rng.next()) * s;
        ox += I.dx * f; oy += I.dy * f; oz += I.dz * f;
      }
      const yo = (ce.y0 + (ce.y1 - ce.y0) * rng.next()) * s;
      const ct = ce.cosA + (ce.cosB - ce.cosA) * rng.next(), st = Math.sqrt(Math.max(0, 1 - ct * ct));
      const ph = rng.next() * TWO_PI, cp = Math.cos(ph) * st, sp = Math.sin(ph) * st;
      const cx = I.dx * ct + I.ux * cp + I.wx * sp, cy = I.dy * ct + I.uy * cp + I.wy * sp, cz = I.dz * ct + I.uz * cp + I.wz * sp;
      if (!hasN) { nx = cx; ny = cy; nz = cz; }
      const spd = (ce.s0 + (ce.s1 - ce.s0) * rng.next()) * s, out = (ce.o0 + (ce.o1 - ce.o0) * rng.next()) * s;
      const up = (ce.u0 + (ce.u1 - ce.u0) * rng.next()) * s;
      const br = ce.b0 + (ce.b1 - ce.b0) * rng.next();
      mesh.emit(
        ce.type, bx + ox, ce.onGround ? I.groundY + 0.07 + yo : by + oy + yo, bz + oz,
        cx * spd + nx * out, cy * spd + ny * out + up, cz * spd + nz * out,
        born, (ce.l0 + (ce.l1 - ce.l0) * rng.next()) * I.lifeScale, (ce.z0 + (ce.z1 - ce.z0) * rng.next()) * s,
        ce.rot < 0 ? rng.next() * TWO_PI : ce.rot, ce.spin * (rng.next() * 2 - 1),
        tr * br, tg * br, tb * br, (ce.a0 + (ce.a1 - ce.a0) * rng.next()) * alphaMul, I.groundY, rng.next(), I.serial,
      );
    }
  }

  /**
   * How bright a new sheet of light may be: each one still burning around the same spot dims it, so twelve pulses or
   * muzzle flashes on top of each other look like a strong one, not like a white hole. Also remembers the new one.
   * The sheets of one burst (same serial) are authored together and never dim each other.
   */
  private crowd(serial: number, x: number, y: number, z: number, r: number, life: number): number {
    const G = this.glare, now = this.time;
    let load = 0;
    for (let i = 0; i < GLARE_N; i++) {
      const o = i * 7, left = G[o + 4] - now;
      if (left <= 0 || G[o + 6] === serial) continue;
      const R = Math.max(r, G[o + 3]);
      const d = Math.hypot(G[o] - x, G[o + 1] - y, G[o + 2] - z) / R;
      // a sheet much smaller than this one covers little of it
      if (d < 1) load += (1 - d) * Math.min(1, (G[o + 3] / r) ** 2) * G[o + 5];
    }
    const k = 1 / (1 + GLARE_K * load), o = this.glareAt * 7;
    G[o] = x; G[o + 1] = y; G[o + 2] = z; G[o + 3] = r; G[o + 4] = now + life; G[o + 5] = k; G[o + 6] = serial;
    this.glareAt = (this.glareAt + 1) % GLARE_N;
    return k;
  }

  private action(fx: CEffect, a: CAction, I: FxInst): void {
    const def = fx.def, s = I.scale;
    switch (a.kind) {
      case A_BURST: {
        const ce = fx.emitters[a.i];
        this.emit(ce, Math.round(this.range(ce.n0, ce.n1)), I, 0, false, ce.glare > 0 ? this.crowd(I.serial, I.x, I.y, I.z, ce.glare * s, ce.glareLife * I.lifeScale) : 1);
        break;
      }
      case A_LIGHT: {
        const l = def.lights![a.i];
        const c = this.tintOf(l.color, I);
        const f = (l.fwd ?? 0) * s;
        const lx = I.x + I.dx * f, ly = I.y + I.dy * f + (l.y ?? 0) * s, lz = I.z + I.dz * f;
        if (I.looping) { if (a.i < 4) I.lightIds[a.i] = this.lights.attach(lx, ly, lz, c.r, c.g, c.b, l.intensity * s * s, l.radius * s, l.flicker ?? 0.3); }
        else this.lights.flash(lx, ly, lz, c.r, c.g, c.b, l.intensity * s * s, l.radius * Math.max(1, s), l.life);
        break;
      }
      case A_RING: {
        const r = def.rings![a.i];
        const c = this.tintOf(r.color, I);
        const cr = c.r, cg = c.g, cb = c.b, dim = this.crowd(I.serial, I.x, I.groundY, I.z, r.radius * s, r.life * I.lifeScale);
        this.shock.add(this.time, I.x, I.groundY, I.z, r.radius * s, r.life * I.lifeScale, cr, cg, cb, (r.alpha ?? 1) * dim, r.distortion ?? 0, this.rng.next());
        break;
      }
      case A_DECAL: {
        const d = def.decals![a.i];
        const c = this.tintOf(d.color ?? DECAL_DEFAULTS[d.id].color, I);
        this.decals.add(this.time, DECAL_KINDS[d.id], I.x, I.groundY, I.z, d.size * s, this.rng.next() * TWO_PI, d.life, c.r, c.g, c.b, d.alpha ?? 1);
        break;
      }
      case A_CARRIER: this.spawnCarriers(fx.carriers[a.i], I); break;
      case A_BOLT: this.fireBolt(def.bolts![a.i], I); break;
    }
  }

  private fireBolt(b: BoltDef, I: FxInst): void {
    const rng = this.rng, s = I.scale;
    const n = Math.round(this.range(lo(b.n ?? 1), hi(b.n ?? 1)));
    const c = this.tintOf(b.color, I);
    const cr = c.r, cg = c.g, cb = c.b;
    const cone = b.cone ?? [0, 180];
    const cosA = Math.cos(cone[0] * Math.PI / 180), cosB = Math.cos(cone[1] * Math.PI / 180);
    for (let k = 0; k < n; k++) {
      let x0: number, y0: number, z0: number, x1: number, y1: number, z1: number;
      const yo = this.range(lo(b.y ?? 0), hi(b.y ?? 0)) * s;
      if (b.mode === 'sky') {
        const a = rng.next() * TWO_PI, rr = Math.sqrt(rng.next()) * this.range(lo(b.rad ?? 0), hi(b.rad ?? 0)) * s;
        x1 = I.x + Math.cos(a) * rr; z1 = I.z + Math.sin(a) * rr; y1 = this.groundAt(x1, I.y, z1);
        const h = this.range(lo(b.len ?? 90), hi(b.len ?? 90));
        x0 = x1 + (rng.next() - 0.5) * h * 0.3; y0 = y1 + h; z0 = z1 + (rng.next() - 0.5) * h * 0.3;
      } else if (b.mode === 'orbit') {
        const rad = this.range(lo(b.rad ?? 1), hi(b.rad ?? 1)) * s;
        const z = rng.next() * 2 - 1, a = rng.next() * TWO_PI, rr = Math.sqrt(1 - z * z);
        const len = this.range(lo(b.len ?? 1), hi(b.len ?? 1)) * s;
        x0 = I.x + rr * Math.cos(a) * rad; y0 = I.y + yo + z * rad; z0 = I.z + rr * Math.sin(a) * rad;
        x1 = x0 + (rng.next() * 2 - 1) * len; y1 = y0 + (rng.next() * 2 - 1) * len; z1 = z0 + (rng.next() * 2 - 1) * len;
      } else {
        const ct = cosA + (cosB - cosA) * rng.next(), st = Math.sqrt(Math.max(0, 1 - ct * ct));
        const ph = rng.next() * TWO_PI, cp = Math.cos(ph) * st, sp = Math.sin(ph) * st;
        const len = this.range(lo(b.len ?? 1), hi(b.len ?? 1)) * s, r0 = this.range(lo(b.rad ?? 0), hi(b.rad ?? 0)) * s;
        const dx = I.dx * ct + I.ux * cp + I.wx * sp, dy = I.dy * ct + I.uy * cp + I.wy * sp, dz = I.dz * ct + I.uz * cp + I.wz * sp;
        x0 = I.x + dx * r0; y0 = I.y + yo + dy * r0; z0 = I.z + dz * r0;
        x1 = x0 + dx * len; y1 = Math.max(I.groundY + 0.05, y0 + dy * len); z1 = z0 + dz * len;
      }
      this.boltSys.owner = I.serial;
      this.boltSys.strike(this.time, x0, y0, z0, x1, y1, z1, cr, cg, cb, b.width * Math.sqrt(s), b.branches ?? 0, b.life);
      this.boltSys.owner = 0;
      if (b.hit) {
        this.lights.flash(x1, y1 + 1, z1, cr, cg, cb, 900, 26, b.life * 1.6);
        const hitFx = this.fx.get('_bolt_hit');
        if (hitFx) this.fire(hitFx, x1, y1, z1, undefined, 1, undefined, cr, cg, cb);
      }
    }
  }

  private spawnCarriers(cc: CCarrier, I: FxInst): void {
    const d = cc.def, rng = this.rng, s = I.scale;
    const n = Math.round(this.range(lo(d.n), hi(d.n)));
    const cosA = Math.cos(d.cone[0] * Math.PI / 180), cosB = Math.cos(d.cone[1] * Math.PI / 180);
    let slot = 0;
    for (let k = 0; k < n; k++) {
      while (slot < MAX_CARRIERS && this.cActive[slot]) slot++;
      if (slot >= MAX_CARRIERS) return;
      const ct = cosA + (cosB - cosA) * rng.next(), st = Math.sqrt(Math.max(0, 1 - ct * ct));
      const ph = rng.next() * TWO_PI, cp = Math.cos(ph) * st, sp = Math.sin(ph) * st;
      const spd = this.range(lo(d.speed), hi(d.speed)) * s, up = this.range(lo(d.up ?? 0), hi(d.up ?? 0)) * s;
      const o = slot * 3, q = slot * 8;
      this.cPos[o] = I.x; this.cPos[o + 1] = I.y + this.range(lo(d.y ?? 0), hi(d.y ?? 0)) * s; this.cPos[o + 2] = I.z;
      this.cVel[o] = (I.dx * ct + I.ux * cp + I.wx * sp) * spd;
      this.cVel[o + 1] = (I.dy * ct + I.uy * cp + I.wy * sp) * spd + up;
      this.cVel[o + 2] = (I.dz * ct + I.uz * cp + I.wz * sp) * spd;
      this.cPar[q] = 0; this.cPar[q + 1] = this.range(lo(d.life), hi(d.life)); this.cPar[q + 2] = s; this.cPar[q + 3] = I.groundY;
      this.cPar[q + 4] = I.r; this.cPar[q + 5] = I.g; this.cPar[q + 6] = I.b; this.cPar[q + 7] = 0;
      this.cAcc.fill(0, slot * 4, slot * 4 + 4);
      this.cRibbon[slot] = d.ribbon ? this.ribbons.acquire(d.ribbon, this.cPos[o], this.cPos[o + 1], this.cPos[o + 2], I.r, I.g, I.b, s, this.time) : -1;
      this.cDef[slot] = cc;
      this.cActive[slot] = 1;
      this.carrierCount = Math.max(this.carrierCount, slot + 1);
    }
  }

  private updateCarriers(dt: number): void {
    const T = this.tmp2;
    let top = 0;
    for (let i = 0; i < this.carrierCount; i++) {
      if (!this.cActive[i]) continue;
      const cc = this.cDef[i]!, d = cc.def, o = i * 3, q = i * 8;
      const px = this.cPos[o], py = this.cPos[o + 1], pz = this.cPos[o + 2];
      this.cVel[o + 1] -= d.gravity * dt;
      if (d.drag) { const k = Math.exp(-d.drag * dt); this.cVel[o] *= k; this.cVel[o + 1] *= k; this.cVel[o + 2] *= k; }
      let x = px + this.cVel[o] * dt, y = py + this.cVel[o + 1] * dt, z = pz + this.cVel[o + 2] * dt;
      const age = (this.cPar[q] += dt);
      const gy = this.cPar[q + 3];
      let dead = age >= this.cPar[q + 1];
      if (y <= gy && this.cVel[o + 1] < 0) {
        y = gy + 0.02;
        if ((d.bounce ?? 0) > 0 && this.cPar[q + 7] < 2 && this.cVel[o + 1] < -2.5) {
          this.cVel[o + 1] *= -(d.bounce ?? 0); this.cVel[o] *= 0.65; this.cVel[o + 2] *= 0.65; this.cPar[q + 7]++;
        } else dead = true;
      }
      this.cPos[o] = x; this.cPos[o + 1] = y; this.cPos[o + 2] = z;
      T.x = x; T.y = y; T.z = z; T.px = px; T.py = py; T.pz = pz;
      T.scale = this.cPar[q + 2]; T.lifeScale = 1; T.groundY = gy; T.r = this.cPar[q + 4]; T.g = this.cPar[q + 5]; T.b = this.cPar[q + 6];
      const fade = Math.min(1, (this.cPar[q + 1] - age) * 4 + 0.15);
      for (let k = 0; k < cc.trail.length && k < 4; k++) {
        const ce = cc.trail[k];
        const want = this.cAcc[i * 4 + k] + ce.rate * dt;
        const n = Math.floor(want);
        this.cAcc[i * 4 + k] = want - n;
        if (n > 0) this.emit(ce, n, T, dt, true, fade);
      }
      if (this.cRibbon[i] >= 0) this.ribbons.move(this.cRibbon[i], x, y, z, this.time);
      if (dead) {
        this.cActive[i] = 0;
        this.ribbons.release(this.cRibbon[i]);
        if (d.death) {
          if (cc.death === undefined) cc.death = this.fx.get(d.death) ?? null;
          if (cc.death) this.fire(cc.death, x, y, z, undefined, T.scale * (d.deathScale ?? 1), undefined, T.r, T.g, T.b);
        }
      } else top = i + 1;
    }
    this.carrierCount = top;
  }

  /** Start an effect: immediate bursts run inline on a scratch instance, everything else takes a pooled instance. */
  private fire(fx: CEffect, x: number, y: number, z: number, dir: Vec3 | undefined, scale: number, color: string | undefined, r = -1, g = 0, b = 0, looping = false): FxInst | null {
    let I: FxInst;
    const inline = fx.immediate && !looping;
    if (inline) {
      if (this.depth >= this.scratch.length) return null;
      I = this.scratch[this.depth++];
    } else {
      let slot = -1;
      for (let i = 0; i < MAX_INST; i++) if (!this.inst[i].active) { slot = i; break; }
      if (slot < 0) return null;
      I = this.inst[slot];
      I.active = true; I.gen++;
      this.instCount = Math.max(this.instCount, slot + 1);
    }
    I.looping = looping;
    this.setup(I, fx, x, y, z, dir, scale, color);
    if (r >= 0) { I.r = r; I.g = g; I.b = b; }
    const def = fx.def;
    if (this.feedback) {
      if (def.shake) this.engine.cameraRig.shake(def.shake * Math.min(1.5, scale));
      if (def.pulse) this.engine.postfx.pulse(def.pulse);
      if (def.flash) this.engine.postfx.flash(def.flash[0], def.flash[1], def.flash[2]);
    }
    if (def.script) def.script(this, I, 0, 0);
    if (def.ribbon && looping) I.ribbon = this.ribbons.acquire(def.ribbon, x, y, z, I.r, I.g, I.b, scale, this.time);
    while (I.next < fx.actions.length && fx.actions[I.next].t <= 0) this.action(fx, fx.actions[I.next++], I);
    if (inline) { this.depth--; return null; }
    return I;
  }

  private endInstance(I: FxInst): void {
    const fx = I.fx!;
    if (fx.def.script) fx.def.script(this, I, 2, 0);
    for (let k = 0; k < 4; k++) if (I.lightIds[k] >= 0) { this.lights.release(I.lightIds[k]); I.lightIds[k] = -1; }
    this.ribbons.release(I.ribbon);
    I.ribbon = -1;
    I.active = false;
    I.fx = null;
  }

  /**
   * The game is paused, so nothing of a loop that was stopped (its tower was sold) would ever fade: take it off the
   * battlefield in real time. Loops that go on and one-shots stay frozen like the battle around them.
   */
  private releaseStopped(): void {
    for (let i = 0; i < this.instCount; i++) {
      const I = this.inst[i];
      if (!I.active || !I.looping || !I.stopped) continue;
      for (const m of [this.back, this.front, this.distort]) m.release(I.serial, this.time, this.shared.uRealTime.value);
      this.boltSys.release(I.serial);
      this.endInstance(I);
    }
  }

  private updateInstances(dt: number): void {
    let top = 0;
    for (let i = 0; i < this.instCount; i++) {
      const I = this.inst[i];
      if (!I.active) continue;
      const fx = I.fx!, def = fx.def;
      const prevAge = I.age;
      I.age += dt;
      if (def.script) def.script(this, I, 1, dt);
      while (I.next < fx.actions.length && fx.actions[I.next].t <= I.age) this.action(fx, fx.actions[I.next++], I);
      if (!I.stopped) {
        for (let k = 0; k < fx.rate.length; k++) {
          const ce = fx.emitters[fx.rate[k]];
          const a = Math.max(prevAge, ce.delay), b = Math.min(I.age, ce.delay + ce.dur);
          if (b <= a) continue;
          const want = I.acc[k] + ce.rate * I.intensity * (b - a);
          const n = Math.floor(want);
          I.acc[k] = want - n;
          if (n > 0) this.emit(ce, n, I, dt, true, 1);
        }
        for (let k = 0; k < fx.periodic.length && k < 4; k++) {
          const bd = fx.periodic[k];
          const t0 = bd.delay ?? 0;
          if (I.age < t0 || (bd.dur !== undefined && I.age > t0 + bd.dur)) continue;
          I.boltAcc[k] += dt * I.intensity;
          let guard = 0;
          while (I.boltAcc[k] >= bd.every! && guard++ < 4) { I.boltAcc[k] -= bd.every! * (0.6 + 0.8 * this.rng.next()); this.fireBolt(bd, I); }
        }
      }
      if (I.looping) {
        const lights = def.lights;
        if (lights) for (let k = 0; k < lights.length && k < 4; k++) {
          const id = I.lightIds[k];
          if (id < 0) continue;
          const l = lights[k], f = (l.fwd ?? 0) * I.scale;
          this.lights.move(id, I.x + I.dx * f, I.y + I.dy * f + (l.y ?? 0) * I.scale, I.z + I.dz * f);
          this.lights.setIntensity(id, l.intensity * I.scale * I.scale * I.intensity);
        }
        if (I.ribbon >= 0) this.ribbons.move(I.ribbon, I.x, I.y, I.z, this.time);
      }
      I.px = I.x; I.py = I.y; I.pz = I.z;
      if (I.looping ? I.stopped : I.age >= fx.duration) this.endInstance(I);
      else top = i + 1;
    }
    this.instCount = top;
  }

  // ───────────────────────────────────────────── FxRuntime (scripts)
  burstXYZ(id: string, x: number, y: number, z: number, dx: number, dy: number, dz: number, scale: number): void {
    const fx = this.fx.get(id);
    if (!fx) return;
    this.v3.set(dx, dy, dz);
    this.fire(fx, x, y, z, this.v3, scale, undefined);
  }
  beamAcquire(style: BeamStyle, hex: number, width: number, flare: number): number {
    this.c.setHex(hex);
    return this.beams.acquire(BEAM_STYLES[style], this.c.r, this.c.g, this.c.b, width, 0, flare, this.rng.next());
  }
  beamSet(i: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, intensity: number, width: number): void {
    if (i < 0) return;
    this.beams.set(i, x0, y0, z0, x1, y1, z1, intensity);
    this.beams.setWidth(i, width);
  }
  beamRelease(i: number): void { if (i >= 0) this.beams.release(i); }
  ring(x: number, y: number, z: number, radius: number, life: number, hex: number, alpha: number, distortion: number): void {
    this.c.setHex(hex);
    this.shock.add(this.time, x, y, z, radius, life, this.c.r, this.c.g, this.c.b, alpha, distortion, this.rng.next());
  }
  flashLight(x: number, y: number, z: number, hex: number, intensity: number, radius: number, life: number): void {
    this.c.setHex(hex);
    this.lights.flash(x, y, z, this.c.r, this.c.g, this.c.b, intensity, radius, life);
  }
  aim(inst: FxInstanceView, dx: number, dy: number, dz: number): void { setBasis(inst as FxInst, dx, dy, dz); }
  shake(amount: number): void { if (this.feedback) this.engine.cameraRig.shake(amount); }
  screenFlash(color: string, intensity: number, duration: number): void { if (this.feedback) this.engine.postfx.flash(color, intensity, duration); }
  screenPulse(strength: number): void { if (this.feedback) this.engine.postfx.pulse(strength); }

  // ───────────────────────────────────────────── VfxApi
  burst(id: string, pos: Vec3, opts?: { dir?: Vec3; scale?: number; color?: string }): void {
    const fx = this.fx.get(id);
    if (!fx) { this.warnUnknown(id); return; }
    this.fire(fx, pos.x, pos.y, pos.z, opts?.dir, opts?.scale ?? 1, opts?.color);
  }

  loop(id: string, pos: Vec3, opts?: { dir?: Vec3; scale?: number; color?: string }): VfxLoopHandle {
    const fx = this.fx.get(id);
    if (!fx) { this.warnUnknown(id); return DEAD; }
    const I = this.fire(fx, pos.x, pos.y, pos.z, opts?.dir, opts?.scale ?? 1, opts?.color, -1, 0, 0, true);
    if (!I) return DEAD;
    const gen = I.gen;
    const sys = this;
    const ok = (): boolean => I.active && I.gen === gen;
    return {
      stop() { if (ok()) I.stopped = true; },
      setPosition(p: Vec3) { if (ok()) { I.x = p.x; I.y = p.y; I.z = p.z; I.groundY = sys.groundAt(p.x, p.y, p.z); } },
      setIntensity(v: number) { if (ok()) I.intensity = Math.max(0, v); },
      setDirection(d: Vec3) { if (ok()) { setBasis(I, d.x, d.y, d.z); I.hasDir = true; } },
      setScale(s: number) { if (ok()) { I.scale = s; I.lifeScale = Math.pow(s, 0.25); } },
      get alive() { return ok() && !I.stopped; },
    };
  }

  beam(id: string, from: Vec3, to: Vec3, opts?: { color?: string; width?: number }): BeamHandle {
    const def = BEAM_DEFS[id] ?? BEAM_DEFS.lance;
    let r: number, g: number, b: number;
    if (opts?.color) { const c = this.rgb(opts.color); r = c[0]; g = c[1]; b = c[2]; } else { this.c.setHex(def.color); r = this.c.r; g = this.c.g; b = this.c.b; }
    const slot = this.beams.acquire(BEAM_STYLES[def.style], r, g, b, opts?.width ?? def.width, def.wobble, def.flare, this.rng.next());
    if (slot < 0) return DEAD_BEAM;
    this.beams.set(slot, from.x, from.y, from.z, to.x, to.y, to.z, 1);
    const gen = this.beams.gen[slot];
    const beams = this.beams, lights = this.lights;
    const light = def.light > 0 ? lights.attach(to.x, to.y, to.z, r, g, b, def.light, 10, 0.35) : -1;
    this.beamLight[slot] = light;
    let stopped = false;
    let fx = from.x, fy = from.y, fz = from.z, I0 = 1;
    const ok = (): boolean => !stopped && beams.gen[slot] === gen && beams.state[slot] === 1;
    return {
      set(f: Vec3, t: Vec3, intensity?: number) {
        if (!ok()) return;
        if (intensity !== undefined) I0 = intensity;
        fx = f.x; fy = f.y; fz = f.z;
        beams.set(slot, f.x, f.y, f.z, t.x, t.y, t.z, I0);
        lights.move(light, t.x, t.y, t.z);
        lights.setIntensity(light, def.light * I0);
      },
      setPosition(p: Vec3) { if (ok()) { beams.set(slot, fx, fy, fz, p.x, p.y, p.z, I0); lights.move(light, p.x, p.y, p.z); } },
      setIntensity(v: number) { if (ok()) { I0 = v; beams.set(slot, fx, fy, fz, beams.endX(slot), beams.endY(slot), beams.endZ(slot), v); lights.setIntensity(light, def.light * v); } },
      stop() { if (!ok()) return; stopped = true; beams.release(slot); lights.release(light); },
      get alive() { return ok(); },
    };
  }

  lightning(from: Vec3, to: Vec3, opts?: { color?: string; width?: number; branches?: number; duration?: number }): void {
    const c = this.rgb(opts?.color ?? '#9fdcff');
    const dur = opts?.duration ?? 0.32;
    this.boltSys.strike(this.time, from.x, from.y, from.z, to.x, to.y, to.z, c[0], c[1], c[2], opts?.width ?? 0.16, opts?.branches ?? 3, dur);
    const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    this.lights.flash(to.x, to.y + 0.5, to.z, c[0], c[1], c[2], 260 + len * 14, 10 + len * 0.5, dur * 1.5);
    const hit = this.fx.get('_bolt_hit'), src = this.fx.get('_bolt_src');
    const s = Math.min(2.5, 0.7 + len * 0.03) * ((opts?.width ?? 0.16) / 0.16);
    if (hit) this.fire(hit, to.x, to.y, to.z, undefined, s, undefined, c[0], c[1], c[2]);
    if (src) this.fire(src, from.x, from.y, from.z, undefined, s, undefined, c[0], c[1], c[2]);
  }

  tracer(from: Vec3, to: Vec3, opts?: { color?: string; speed?: number; width?: number }): void {
    const c = this.rgb(opts?.color ?? '#ffd9a0');
    const speed = opts?.speed ?? 190;
    const width = opts?.width ?? 0.09;
    const fast = speed >= 500;
    this.tracers.fire(this.time, from.x, from.y, from.z, to.x, to.y, to.z, c[0], c[1], c[2], speed, width * 5, fast ? 9 : 2.4, fast ? 1 : 0, this.rng.next());
  }

  shockwave(pos: Vec3, radius: number, opts?: { color?: string; duration?: number; distortion?: number }): void {
    const c = this.rgb(opts?.color ?? '#ffd6a8');
    const life = opts?.duration ?? 0.3 + radius * 0.035;
    this.serial = (this.serial + 1) % 1e6;
    this.shock.add(this.time, pos.x, pos.y, pos.z, radius, life, c[0], c[1], c[2], this.crowd(this.serial, pos.x, pos.y, pos.z, radius, life), opts?.distortion ?? 1, this.rng.next());
  }

  decal(id: string, pos: Vec3, size: number, opts?: { rotation?: number; life?: number; color?: string }): void {
    const key = (id in DECAL_KINDS ? id : 'scorch') as keyof typeof DECAL_KINDS;
    const d = DECAL_DEFAULTS[key];
    let r: number, g: number, b: number;
    if (opts?.color) { const c = this.rgb(opts.color); r = c[0]; g = c[1]; b = c[2]; } else { this.c.setHex(d.color); r = this.c.r; g = this.c.g; b = this.c.b; }
    this.decals.add(this.time, DECAL_KINDS[key], pos.x, pos.y, pos.z, size, opts?.rotation ?? this.rng.next() * TWO_PI, opts?.life ?? d.life, r, g, b, 1);
  }

  text(text: string, pos: Vec3, opts?: { color?: string; size?: number }): void {
    const c = this.rgb(opts?.color ?? '#ffffff');
    this.texts.spawn(this.time, text, pos.x, pos.y, pos.z, c[0], c[1], c[2], opts?.size ?? 1);
  }

  setWeather(kind: WeatherKind, intensity: number, wind?: { x: number; z: number }): void {
    this.weather.set(kind, intensity, wind);
  }
  snapWeather(): void { this.weather.snap(); }
  setGroundSampler(fn: ((x: number, z: number) => number) | null): void { this.ground = fn; }
  stats(): VfxStats {
    let inst = 0, car = 0;
    for (let i = 0; i < this.instCount; i++) if (this.inst[i].active) inst++;
    for (let i = 0; i < this.carrierCount; i++) if (this.cActive[i]) car++;
    return { particlesEmitted: this.back.total + this.front.total + this.distort.total, instances: inst, carriers: car, types: this.fx.size };
  }

  private warned = new Set<string>();
  private warnUnknown(id: string): void {
    if (this.warned.has(id)) return;
    this.warned.add(id);
    console.warn(`[vfx] unknown effect id "${id}"`);
  }

  private syncEnvironment(force: boolean): void {
    const e = this.engine, sh = this.shared;
    const sun = e.sun;
    sh.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    sh.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI);
    e.renderer.getDrawingBufferSize(this.v2);
    sh.uViewH.value = this.v2.y;
    const fog = e.scene.fog;
    if (fog && (fog as THREE.FogExp2).isFogExp2) {
      sh.uFogColor.value.copy(fog.color);
      // the engine integrates height fog (falloff ≈ 0.02/m): thin it by the camera height so distant smoke matches the scene
      const t = Math.max(0, e.camera.position.y) * 0.02;
      sh.uFogDensity.value = (fog as THREE.FogExp2).density * 0.4 * (t > 1e-3 ? (1 - Math.exp(-t)) / t : 1); // ×0.4: the scene's fog starts behind the playfield
    }
    else sh.uFogDensity.value = 0;
    const depth = e.getDepthTexture();
    if (sh.uDepthTex.value !== depth) {
      sh.uDepthTex.value = depth;
      this.back.setSoftDepth(!!depth); this.front.setSoftDepth(!!depth); this.distort.setSoftDepth(!!depth);
    }
    if (force || this.frame % 30 === 0) {
      let found = false;
      const ch = e.scene.children;
      for (let i = 0; i < ch.length; i++) {
        const o = ch[i] as THREE.HemisphereLight;
        if (o.isHemisphereLight) {
          sh.uAmbSky.value.copy(o.color).multiplyScalar(o.intensity / Math.PI);
          sh.uAmbGnd.value.copy(o.groundColor).multiplyScalar(o.intensity / Math.PI);
          found = true;
          break;
        }
      }
      if (!found) {
        sh.uAmbSky.value.copy(sh.uFogColor.value).multiplyScalar(0.3);
        sh.uAmbGnd.value.copy(sh.uFogColor.value).multiplyScalar(0.1);
      }
      this.ambient.copy(sh.uAmbSky.value).add(sh.uSunCol.value);
      if (!this.weather.hasWind) {
        const env = e.getEnvironment();
        this.weather.windX = env.windDir.x * env.windStrength;
        this.weather.windZ = env.windDir.z * env.windStrength;
      }
      if (force) sh.uWind.value.set(this.weather.windX * 4, 0, this.weather.windZ * 4);
    }
  }

  update(dt: number): void {
    if (this.disposed) return;
    dt = Math.max(0, Math.min(dt, 0.25));
    this.time += dt;
    this.frame++;
    this.shared.uTime.value = this.time;
    const real = Math.max(0, Math.min(this.engine.elapsed - this.realAt, 0.1));
    this.realAt = this.engine.elapsed;
    this.shared.uRealTime.value += real;
    this.syncEnvironment(false);
    // a particle's drift is worked out from birth with the wind of now: a sudden change would make all smoke jump
    const wind = this.shared.uWind.value, ease = 1 - Math.exp(-dt);
    wind.x += (this.weather.windX * 4 - wind.x) * ease;
    wind.z += (this.weather.windZ * 4 - wind.z) * ease;
    if (dt > 0) {
      this.updateInstances(dt);
      this.updateCarriers(dt);
    } else this.releaseStopped();
    this.ribbons.update(this.time);
    this.beams.update(dt, real);
    this.lights.update(dt, this.time, real);
    const e = this.engine;
    const tgt = e.cameraRig.target;
    this.weather.update(dt, this.time, tgt, this.groundAt(tgt.x, tgt.y, tgt.z), e.camera.position.distanceTo(tgt), this.ambient);
    this.back.flush(); this.front.flush(); this.distort.flush();
    this.tracers.flush(); this.boltSys.flush(); this.shock.flush(); this.decals.flush(); this.texts.flush();
  }

  clear(): void {
    for (let i = 0; i < this.instCount; i++) if (this.inst[i].active) this.endInstance(this.inst[i]);
    this.instCount = 0;
    this.cActive.fill(0);
    this.carrierCount = 0;
    this.time += 0.01;
    this.shared.uClearTime.value = this.time - 0.005;
    this.ribbons.clear(); this.beams.clear(); this.tracers.clear(); this.boltSys.clear();
    this.shock.clear(); this.decals.clear(); this.texts.clear(); this.lights.clear(); this.weather.clear();
    this.beamLight.fill(-1);
    this.glare.fill(-1e9);
  }

  dispose(): void {
    if (this.disposed) return;
    this.clear();
    this.disposed = true;
    this.engine.scene.remove(this.root);
    this.back.dispose(); this.front.dispose(); this.distort.dispose();
    this.boltSys.segs.dispose(); this.ribbons.segs.dispose(); this.tracers.dispose(); this.beams.dispose();
    this.shock.dispose(); this.decals.dispose(); this.texts.dispose(); this.lights.dispose(); this.weather.dispose();
    this.types.texture.dispose();
    this.textures.dispose();
  }
}

export function createVfx(engine: EngineApi, opts?: VfxOptions): VfxSystemApi {
  return new VfxSystem(engine, opts);
}
