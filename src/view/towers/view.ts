/**
 * One tower on the map: a bone skeleton driven every frame from its TowerState (aim, recoil, spins, anims, glow, life
 * cycle). Geometry is drawn by the ModelBatch the tower currently belongs to.
 */
import * as THREE from 'three';
import { clamp, clamp01, damp, hashString, smoothstep } from '../../core/util';
import { TOWERS } from '../../data';
import { packTint } from '../../materials';
import type { TowerState } from '../../sim';
import type { EnemyQuery } from '../types';
import type { BatchMember, ModelBatch } from './batch';
import { makeSkeleton, type RigModel } from './rig';
import type { WeaponRuntime } from './weapons';

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _t = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);

/** Recoil travel (m), body kick (rad) and recovery rate (1/s) per kind. */
const RECOIL: Partial<Record<TowerState['kind'], [number, number, number]>> = {
  sentry: [0.2, 0.012, 16], rail: [0.55, 0.075, 2.6], mortar: [0.5, 0.09, 3.2], javelin: [0.05, 0.02, 7], scorch: [0.03, 0, 10],
};
const TAU = Math.PI * 2;
const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
/** Cheap deterministic flicker in 0..1. */
export const flicker = (t: number, seed: number): number => {
  const s = Math.sin(t * 31 + seed) * Math.sin(t * 47.3 + seed * 2.1) * Math.sin(t * 13.7 + seed * 0.7);
  return s > 0.05 ? 1 : s > -0.12 ? 0.45 : 0.06;
};

export interface AnimEnv { dt: number; time: number; power: number; enemies: EnemyQuery }

export class TowerView implements BatchMember {
  slot = -1;
  bones: THREE.Object3D[] = [];
  model!: RigModel;
  batch!: ModelBatch;
  readonly root = new THREE.Matrix4();
  readonly color: THREE.Color;
  readonly seed: number;

  // aim
  yaw = 0; pitch = 0;
  private scanW = 0; private scanT = 0; private idle = 0; private droop = 0;
  // motion
  private recoil = new Float32Array(16);
  private kick = 0;
  private spin = new Float32Array(0);
  private spinRate = 1;
  private animV = 0;
  private bobT = 0;
  // light
  /** Set to 1 on each shot; decays quickly. */
  fired = 0;
  heat = 0;
  flash = 0;
  private energy = 0;
  /** Seconds since the last quake pulse / mortar shot / drone launch. */
  sinceAct = 99;
  private punch = 0;
  // life cycle
  dissolve = 0;
  /** 0..1: how far the hologram of a site stands complete because the battle is paused and construction cannot advance. */
  plan = 0;
  /** ≥ 0 while collapsing after a sale. */
  dying = -1;
  jamKick = 0;
  stamp = 0;
  readonly weapon: WeaponRuntime = { fx: null, fx2: null, fxScale: 0, beam: null, beam2: null, sfx: null, cue: null, hold: 0, timer: 0, aux: 0, lastFx: -9, lastSfx: -9, marks: null };
  x: number; y: number; z: number;

  constructor(readonly state: { id: number }, t: TowerState, y: number, model: RigModel, batch: ModelBatch) {
    this.x = t.x; this.z = t.z; this.y = y;
    this.color = new THREE.Color(TOWERS[t.kind].color);
    this.seed = (hashString(`${t.id}:${t.cx}:${t.cz}`) % 1000) / 100;
    this.yaw = t.yaw;
    this.idle = 3; this.scanT = this.seed * 3;
    this.setModel(model, batch);
  }

  get id(): number { return this.state.id; }

  setModel(model: RigModel, batch: ModelBatch): void {
    if (this.slot >= 0) this.batch.remove(this);
    this.model = model;
    this.batch = batch;
    this.bones = makeSkeleton(model);
    this.spin = new Float32Array(model.spins.length);
    this.recoil.fill(0);
    batch.add(this);
    this.place(1, 1);
  }

  /** Upgrade finished / construction finished. */
  celebrate(): void { this.flash = 1; this.punch = 1; }

  onShot(muzzle: number): void {
    const n = this.model.barrels.length;
    if (n > 0) this.recoil[(muzzle % n) & 15] = 1;
    this.kick = 1; this.fired = 1; this.sinceAct = 0;
    this.idle = 0;
  }

  muzzle(index: number, out: THREE.Vector3): void {
    const m = this.model.muzzles;
    if (m.length) out.setFromMatrixPosition(this.bones[m[((index % m.length) + m.length) % m.length]].matrixWorld);
    else this.anchor('fx_main', out);
  }
  /** Unit fire direction of a muzzle. */
  muzzleDir(index: number, out: THREE.Vector3): void {
    const m = this.model.muzzles;
    const b = m.length ? m[index % m.length] : Math.max(0, this.model.pitch);
    out.setFromMatrixColumn(this.bones[b].matrixWorld, 2).normalize();
  }
  anchor(name: string, out: THREE.Vector3): void {
    const M = this.model;
    let b = M.byName.get(name);
    if (b === undefined) {
      b = resolveAlias(M, name);
      M.byName.set(name, b);
    }
    if (b < 0) b = M.fxMain;
    if (b >= 0) out.setFromMatrixPosition(this.bones[b].matrixWorld);
    else out.set(this.x, this.y + M.height, this.z);
  }
  boneWorld(bone: number): THREE.Matrix4 { return this.bones[bone].matrixWorld; }

  private place(sxz: number, sy: number): void {
    const r = this.bones[0];
    r.position.set(this.x, this.y, this.z);
    r.scale.set(sxz, sy, sxz);
    r.updateMatrixWorld(true);
    this.root.copy(r.matrixWorld);
    this.batch.touch();
  }

  update(t: TowerState, env: AnimEnv): void {
    const M = this.model, dt = env.dt, def = TOWERS[t.kind], B = this.bones;
    const active = t.state === 'active', jammed = t.state === 'jammed';
    const engaged = active && (t.firing || t.targetId !== 0);
    this.sinceAct += dt;

    // ── aim
    if (def.turnRate > 0) {
      this.idle = engaged ? 0 : this.idle + dt;
      const scan = active && this.idle > 1.8 ? 1 : 0;
      this.scanW = damp(this.scanW, scan, scan ? 0.8 : 9, dt);
      this.scanT += dt * this.scanW;
      this.yaw = wrap(this.yaw + wrap(t.yaw - this.yaw) * (1 - Math.exp(-22 * dt)));
      const drift = this.scanW * (Math.sin(this.scanT * 0.42 + this.seed) * 0.62 + Math.sin(this.scanT * 0.19) * 0.35);
      let want = 0;
      if (t.kind === 'mortar') want = engaged ? t.pitch : Math.max(0.62, t.pitch * 0.9);
      else if (t.kind === 'javelin') want = engaged ? Math.max(0.55, t.pitch) : 0.32;
      else if (engaged) {
        want = t.pitch;
        if (M.pitch >= 0 && env.enemies.anchor(t.targetId, 'hit_center', _t)) {
          _v.setFromMatrixPosition(B[M.pitch].matrixWorld);
          want = clamp(Math.atan2(_t.y - _v.y, Math.hypot(_t.x - _v.x, _t.z - _v.z)), -0.6, 1.2);
        }
      } else want = 0.06 + 0.05 * Math.sin(this.scanT * 0.6 + this.seed) * this.scanW;
      this.droop = damp(this.droop, jammed ? 1 : 0, jammed ? 5 : 3, dt);
      this.pitch = damp(this.pitch, want, 15, dt);
      const sag = this.droop * (t.kind === 'mortar' || t.kind === 'javelin' ? this.pitch * 0.8 : 0.4 + this.pitch);
      if (M.yaw >= 0) B[M.yaw].quaternion.copy(M.bones[M.yaw].quat).multiply(_q.setFromAxisAngle(Y, this.yaw + drift));
      if (M.pitch >= 0) B[M.pitch].quaternion.copy(M.bones[M.pitch].quat).multiply(_q.setFromAxisAngle(X, -(this.pitch - sag) - this.kick * (RECOIL[t.kind]?.[1] ?? 0)));
    } else if (M.yaw >= 0) B[M.yaw].quaternion.copy(M.bones[M.yaw].quat);

    // ── recoil
    const rc = RECOIL[t.kind];
    if (rc) {
      const k = Math.exp(-rc[2] * dt);
      this.kick *= k;
      if (this.kick < 0.002) this.kick = 0;
      for (let i = 0; i < M.barrels.length && i < 16; i++) {
        this.recoil[i] = this.recoil[i] < 0.002 ? 0 : this.recoil[i] * k;
        let r = this.recoil[i];
        if (t.kind === 'scorch' && t.firing) r = 0.5 + 0.5 * Math.sin(env.time * 60 + i * 2);
        const b = M.barrels[i];
        B[b].position.z = M.bones[b].pos.z - r * rc[0];
      }
    }

    // ── spins and code-driven parts
    const busy = t.firing || this.fired > 0.05 || (t.kind === 'arc' && t.charge > 0.5);
    this.spinRate = damp(this.spinRate, !active ? 0 : (busy ? 2.6 : engaged ? 1.5 : 1) * (t.overclocked ? 2 : 1), active ? 2.5 : 1.6, dt);
    for (let i = 0; i < M.spins.length; i++) {
      const s = M.spins[i];
      this.spin[i] = (this.spin[i] + s.speed * this.spinRate * dt) % TAU;
      B[s.bone].quaternion.copy(M.bones[s.bone].quat).multiply(_q.setFromAxisAngle(s.axis, this.spin[i]));
    }
    if (M.anims.length) this.drive(t, dt, engaged);

    // ── glow
    this.fired *= Math.exp(-11 * dt);
    this.flash = Math.max(0, this.flash - dt * 2.4);
    this.heat = damp(this.heat, t.firing || this.fired > 0.2 ? 1 : 0, t.firing || this.fired > 0.2 ? 1.6 : 0.45, dt);
    let e = this.energyOf(t, engaged, env.time) * (0.45 + 0.55 * env.power);
    if (t.overclocked) e *= 1.55 + 0.25 * Math.sin(env.time * 14 + this.seed);
    if (t.fogged) e *= 0.55;
    this.energy = damp(this.energy, e, 14, dt);
    this.light(t, env.time, jammed);

    // ── life cycle: solid geometry condenses inside the hologram, then a small pop when finished
    if (t.state === 'building') this.dissolve = 1 - smoothstep(0.38, 0.985, t.progress);
    else this.dissolve = Math.max(0, this.dissolve - dt * 4);
    if (this.punch > 0) {
      this.punch = Math.max(0, this.punch - dt * 2.8);
      const p = this.punch * this.punch * Math.sin((1 - this.punch) * 9 + 0.6);
      this.place(1 + p * 0.05, 1 + p * 0.1);
    } else B[0].updateMatrixWorld(true);
  }

  private energyOf(t: TowerState, engaged: boolean, time: number): number {
    const lv = TOWERS[t.kind].levels[t.level];
    const ready = lv.fireInterval > 0 ? clamp01(1 - t.cooldown / lv.fireInterval) : 1;
    switch (t.kind) {
      case 'sentry': return 0.85 + (engaged ? 0.35 : 0) + this.fired * 1.2;
      case 'scorch': return t.firing ? 2 + 0.3 * Math.sin(time * 37 + this.seed) : 0.75 + this.heat * 0.6;
      case 'lance': return t.firing ? 1.2 + t.charge * 2.1 : 0.7;
      case 'stasis': return 1.15 + 0.35 * Math.sin(time * 1.9 + this.seed);
      case 'rail': return 0.3 + ready * ready * (engaged ? 2 : 1.1) + this.fired * 3;
      case 'quake': return 0.45 + ready * 0.9 + this.fired * 3;
      case 'mortar': return 0.5 + ready * 0.8 + this.fired * 2.6;
      case 'javelin': return 0.7 + t.charge * 1.4 + this.fired * 1.6;
      case 'arc': return 0.25 + 1.9 * clamp01(t.charge / (lv.params?.maxCharges ?? 4)) + this.fired * 2;
      case 'beacon': return 0.9 + this.fired * 2.4 + 0.2 * Math.sin(time * 2.3 + this.seed);
      case 'dronebay': return 0.85 + this.fired * 2 + 0.25 * Math.sin(time * 3 + this.seed);
    }
  }

  private light(t: TowerState, time: number, jammed: boolean): void {
    const M = this.model, b = this.batch, s = this.slot;
    const dark = t.state === 'building' ? smoothstep(0.8, 1, t.progress) : t.state === 'upgrading' ? 0.35 + 0.3 * Math.sin(time * 9 + this.seed) : 1;
    const jam = jammed ? flicker(time, this.seed) * 0.8 : 1;
    b.setBodyGlow(s, dark * jam);
    for (let i = 0; i < M.glows.length; i++) {
      let v = this.energy;
      const role = M.glows[i].role;
      if (role === 'heat') v = 0.12 + this.heat * 2.4;
      else if (role === 'warn') v = jammed ? (Math.sin(time * 16) > 0 ? 2.4 : 0) : t.state === 'upgrading' ? (Math.sin(time * 9) > 0 ? 1.8 : 0.1) : 0.35 + 0.9 * smoothstep(0.75, 1, Math.sin(time * 2.4 + this.seed)) + this.fired;
      b.setGlow(i, s, v * dark * (role === 'warn' ? 1 : jam));
    }
    b.setFx(s, this.flash * this.flash + this.jamKick * 0.4, this.dissolve, t.overclocked ? packTint('buffed', 0.35 + 0.15 * Math.sin(time * 8)) : 0, 0);
  }

  /** anim_* parts. Convention: value 0 = as modelled, 1 = fully displaced by dist / angle. */
  private drive(t: TowerState, dt: number, engaged: boolean): void {
    const M = this.model;
    const s = this.sinceAct;
    let v = 0;
    switch (t.kind) {
      case 'quake': { // u: 1 = hammer raised and cocked, 0 = on the anvil
        const cyc = TOWERS.quake.levels[t.level].fireInterval;
        const u = t.state !== 'active' ? this.animV * Math.exp(-3 * dt) : s < 0.06 ? 1 - (s / 0.06) ** 2 : s < 0.28 ? 0 : smoothstep(0.28, cyc * 0.8, s);
        this.animV = u;
        for (const a of M.anims) this.pose(a, a.slide && a.amount < 0 ? 1 - u : u);
        return;
      }
      case 'mortar': v = s < 0.35 ? 0 : s < 1.1 ? smoothstep(0.35, 1.1, s) : 1 - smoothstep(1.35, 2.1, s); this.animV = v; break;
      case 'dronebay': this.animV = damp(this.animV, t.state === 'active' && s < 2.6 ? 1 : 0, s < 2.6 ? 7 : 2.5, dt); break;
      case 'javelin': this.animV = damp(this.animV, engaged || s < 1.2 ? 1 : 0, 6, dt); break;
      case 'rail': this.animV = damp(this.animV, engaged ? 1 : 0, 4, dt); break;
      case 'lance': this.animV = damp(this.animV, t.firing ? 0.25 + 0.75 * t.charge : 0, 9, dt); break;
      case 'beacon': case 'arc': case 'stasis': this.animV = damp(this.animV, t.state === 'active' ? 1 : 0, 2, dt); break;
      default: this.animV = damp(this.animV, engaged ? 1 : 0, 5, dt);
    }
    if (t.kind === 'beacon') { // the holo rings ride up and down one after the other
      this.bobT += dt * 1.6;
      for (let i = 0; i < M.anims.length; i++) this.pose(M.anims[i], this.animV * (0.5 + 0.5 * Math.sin(this.bobT + i * 1.3)));
      return;
    }
    for (const a of M.anims) this.pose(a, this.animV);
  }

  private pose(a: RigModel['anims'][number], v: number): void {
    const o = this.bones[a.bone], r = this.model.bones[a.bone];
    if (a.slide) o.position.copy(_v.copy(a.axis).multiplyScalar(a.amount * v).applyQuaternion(r.quat)).add(r.pos);
    else o.quaternion.copy(r.quat).multiply(_q.setFromAxisAngle(a.axis, a.amount * v));
  }

  /** Sell animation. Returns false when finished. */
  updateDying(dt: number, time: number): boolean {
    this.dying += dt;
    const k = clamp01(this.dying / 0.75);
    this.place(1 - 0.12 * k * k, 1 - 0.72 * k * k);
    this.batch.setFx(this.slot, 0.35 * (1 - k), 0.15 + 0.85 * k, 0, 0);
    const g = (1 - k) * flicker(time, this.seed);
    this.batch.setBodyGlow(this.slot, g);
    for (let i = 0; i < this.model.glows.length; i++) this.batch.setGlow(i, this.slot, g);
    return k < 1;
  }
}

/** 'fx_pad2' on a model that names its pads fx_pad, fx_pad001… → the n-th bone sharing the prefix. */
function resolveAlias(M: RigModel, name: string): number {
  const stem = name.replace(/[._]?\d+$/, '');
  const n = Number(/(\d+)$/.exec(name)?.[1] ?? 0);
  const hits: number[] = [];
  for (let i = 0; i < M.bones.length; i++) if (M.bones[i].name.replace(/[._]?\d+$/, '') === stem) hits.push(i);
  return hits.length ? hits[n % hits.length] : -1;
}
