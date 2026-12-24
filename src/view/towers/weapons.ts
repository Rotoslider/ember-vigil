/**
 * The tower end of every attack: muzzle flashes, tracers, beams, cones, fields, lightning and their sound.
 * One-shots come from sim events; everything continuous (cone, beam, fields, charge) is derived from TowerState each frame,
 * so it survives resync() and dropped events.
 */
import * as THREE from 'three';
import type { BeamHandle, FxHandle, SfxCueHandle, SfxLoopHandle } from '../../core/engine';
import type { Vec3 } from '../../core/types';
import { clamp01, damp } from '../../core/util';
import { TOWERS } from '../../data';
import type { SimEventOf, TowerState } from '../../sim';
import type { FrameInfo, ViewContext } from '../types';
import type { Casings } from './casings';
import type { Orbs } from './holo';
import type { TowerView } from './view';

/** vfx loops can also be re-aimed and re-scaled (VfxLoopHandle); the core contract only promises FxHandle. */
interface LoopHandle extends FxHandle { setDirection?(d: Vec3): void; setScale?(s: number): void }

/** Per-tower weapon state (handles of whatever is currently playing). */
export interface WeaponRuntime {
  fx: LoopHandle | null;
  fx2: LoopHandle | null;
  fxScale: number;
  beam: BeamHandle | null;
  /** Lance: wide outer beam that swells with the ramp. */
  beam2: BeamHandle | null;
  sfx: SfxLoopHandle | null;
  /** Rail: the whine that leads up to the shot. */
  cue: SfxCueHandle | null;
  /** Grace time before a continuous effect is cut (bridges one-tick target switches). */
  hold: number;
  timer: number;
  aux: number;
  lastFx: number;
  lastSfx: number;
  /** Beacon: marker beams. */
  marks: { beam: BeamHandle; id: number }[] | null;
}

const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), D = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const opt: { dir?: Vec3; scale?: number; color?: string } = {};
const topt = { color: '', speed: 150, width: 0.09 };
const lopt = { color: '', width: 0.16, branches: 3, duration: 0.3 };
const sopt: { pos?: Vec3; gain?: number; pitch?: number } = {};

const MARKS_PER_BEACON = 3;
const MARKS_TOTAL = 15;
const QUEUE = 48;

export class Weapons {
  private queue = Array.from({ length: QUEUE }, () => ({ at: -1, view: null as TowerView | null, muzzle: 0 }));
  private marks = 0;
  /** Real-time clock for rate limits. */
  private now = 0;

  constructor(private ctx: ViewContext, private casings: Casings, private orbs: Orbs) {}

  private burst(id: string, p: Vec3, scale = 1, dir?: Vec3, color?: string): void {
    opt.dir = dir; opt.scale = scale; opt.color = color;
    this.ctx.vfx.burst(id, p, opt);
  }
  private sfx(id: string, p: Vec3, gain = 1, pitch = 1): void {
    sopt.pos = p; sopt.gain = gain; sopt.pitch = pitch;
    this.ctx.audio.sfx(id, sopt);
  }
  private target(id: number, x: number, y: number, z: number, out: THREE.Vector3): void {
    if (!id || !this.ctx.query.enemies.anchor(id, 'hit_center', out)) out.set(x, y, z);
  }

  /** Hit point of a live unit; falls back to the sim position when the enemy view has no model for it. */
  private locate(id: number, out: THREE.Vector3): boolean {
    if (!id) return false;
    if (this.ctx.query.enemies.anchor(id, 'hit_center', out)) return true;
    const es = this.ctx.sim.state.enemies;
    for (let i = 0; i < es.length; i++) if (es[i].id === id) { out.set(es[i].x, es[i].y + es[i].radius, es[i].z); return true; }
    return false;
  }

  // ───────────────────────────────────────────────────────── events
  fire(v: TowerView, e: SimEventOf<'towerFire'>): void {
    const w = v.weapon, color = TOWERS[e.kind].color;
    v.onShot(e.muzzle);
    switch (e.kind) {
      case 'sentry': {
        v.muzzle(e.muzzle, A); v.muzzleDir(e.muzzle, C);
        this.target(e.targetId, e.tx, e.ty, e.tz, B);
        B.x += (Math.random() - 0.5) * 0.5; B.y += (Math.random() - 0.5) * 0.5; B.z += (Math.random() - 0.5) * 0.5;
        topt.color = e.level === 2 ? '#9fefff' : '#ffd08a'; topt.width = 0.08 + e.level * 0.02;
        topt.speed = TOWERS.sentry.levels[e.level].params?.projectileSpeed ?? 150;
        this.ctx.vfx.tracer(A, B, topt);
        if (this.now - w.lastFx > 0.04) { w.lastFx = this.now; this.burst('muzzle_sentry', A, 0.72 + e.level * 0.1, C); }
        if (this.now - w.lastSfx > 0.06) { w.lastSfx = this.now; this.sfx('sentry_fire', A, 0.9, 1.06 - e.level * 0.07); }
        this.eject(v, e.muzzle);
        break;
      }
      case 'rail': {
        v.muzzle(0, A); v.muzzleDir(0, C);
        // straight through the locked target to the end of the range
        this.target(e.targetId, e.tx, e.ty, e.tz, B);
        D.copy(B).sub(A).normalize();
        const len = Math.hypot(e.tx - v.x, e.tz - v.z);
        B.copy(A).addScaledVector(D, len);
        topt.color = color; topt.speed = 900; topt.width = 0.17 + e.level * 0.05;
        this.ctx.vfx.tracer(A, B, topt);
        topt.color = '#e8f4ff'; topt.width = 0.06;
        this.ctx.vfx.tracer(A, B, topt);
        this.burst('muzzle_rail', A, 1 + e.level * 0.15, C, color);
        this.pierce(v, D, len, e.hits, color);
        for (let i = 0; i < v.model.vents.length && i < 2; i++) { C.setFromMatrixPosition(v.boneWorld(v.model.vents[i])); this.burst('ember_spark', C, 1.2, UP); }
        this.sfx('rail_fire', A, 1, 1.05 - e.level * 0.06);
        this.ctx.engine.cameraRig.shake(0.05 + e.level * 0.02);
        w.aux = 0;
        break;
      }
      case 'mortar':
        v.muzzle(e.muzzle, A); v.muzzleDir(e.muzzle, C);
        this.burst('mortar_launch', A, 0.95 + e.level * 0.15, C, color);
        this.sfx('mortar_fire', A, 1, 1.05 - e.level * 0.07);
        break;
      case 'javelin': this.enqueue(v, e.muzzle); break;
      default: break;
    }
  }

  /** Javelin volleys leave cell by cell although the sim launches them in one tick. */
  private enqueue(v: TowerView, muzzle: number): void {
    let same = 0, free = -1;
    for (let i = 0; i < QUEUE; i++) { const q = this.queue[i]; if (q.at < 0) { if (free < 0) free = i; } else if (q.view === v) same++; }
    if (free < 0) return;
    const q = this.queue[free];
    q.at = this.now + same * 0.055; q.view = v; q.muzzle = muzzle;
  }

  private launchCell(v: TowerView, muzzle: number): void {
    v.muzzle(muzzle, A); v.muzzleDir(muzzle, C);
    this.burst('missile_launch', A, 0.85, C, TOWERS.javelin.color);
    // backblast out of the rear of the pod
    D.copy(C).negate(); B.copy(A).addScaledVector(C, -1.7);
    this.burst('impact_thermal', B, 1.3, D);
    this.sfx('javelin_launch', A, 0.9, 0.96 + (muzzle % 4) * 0.03);
    v.fired = 1;
  }

  private eject(v: TowerView, muzzle: number): void {
    const M = v.model;
    if (!M.ejects.length) return;
    const nb = Math.max(1, M.barrels.length);
    const bone = M.barrels.length ? M.barrels[muzzle % nb] : -1;
    // the port on the same side as the barrel that fired
    let port = M.ejects[0];
    if (bone >= 0) for (const p of M.ejects) if (Math.sign(M.bones[p].pos.x) === Math.sign(M.bones[bone].pos.x)) { port = p; break; }
    const m = v.boneWorld(port);
    A.setFromMatrixPosition(m); C.setFromMatrixColumn(m, 0);
    const side = (M.bones[port].pos.x < 0 ? -1 : 1) * (2 + Math.random() * 1.2);
    this.casings.eject(A.x, A.y, A.z, C.x * side, 2.2 + Math.random() * 1.4, C.z * side, v.y + 0.06);
    if ((muzzle & 1) === 0 && this.now - v.weapon.timer > 0.15) { v.weapon.timer = this.now; this.burst('ember_spark', A, 0.35, C); }
  }

  private pierce(v: TowerView, dir: THREE.Vector3, len: number, hits: number, color: string): void {
    const es = this.ctx.sim.state.enemies;
    const hl = Math.hypot(dir.x, dir.z) || 1, ux = dir.x / hl, uz = dir.z / hl;
    let n = 0;
    for (let i = 0; i < es.length && n < hits; i++) {
      const e = es[i];
      if (e.dead) continue;
      const ox = e.x - v.x, oz = e.z - v.z, along = ox * ux + oz * uz;
      if (along < 0 || along > len || Math.abs(ox * uz - oz * ux) > 0.9 + e.radius) continue;
      this.target(e.id, e.x, e.y + e.radius, e.z, D);
      C.set(-ux, 0.35, -uz);
      this.burst('rail_impact', D, 0.8, C, color);
      n++;
    }
  }

  /** A unit killed by a Rail is already gone from the state when the shot event arrives. */
  railKill(e: SimEventOf<'enemyDeath'>): void {
    D.set(e.x, e.y + 0.8, e.z);
    this.burst('rail_impact', D, 0.9, undefined, TOWERS.rail.color);
  }

  chain(v: TowerView, e: SimEventOf<'chainLightning'>): void {
    v.fired = 1; v.sinceAct = 0;
    v.anchor('fx_main', A);
    this.burst('impact_electric', A, 1.1, undefined, TOWERS.arc.color);
    this.sfx('arc_zap', A, 1, 1.04 - e.level * 0.05);
    lopt.color = '#a9e4ff';
    for (let i = 1; i < e.points.length; i++) {
      const p = e.points[i];
      this.target(e.targetIds[i - 1] ?? 0, p.x, p.y, p.z, B);
      lopt.width = Math.max(0.06, (0.17 + e.level * 0.03) * Math.pow(0.82, i - 1));
      lopt.branches = i === 1 ? 4 : 2;
      lopt.duration = 0.3 - Math.min(0.12, i * 0.02);
      this.ctx.vfx.lightning(A, B, lopt);
      A.copy(B);
    }
  }

  pulse(v: TowerView, e: SimEventOf<'pulse'>): void {
    v.fired = 1; v.sinceAct = 0;
    A.set(v.x, v.y + 0.1, v.z);
    this.burst('quake_pulse', A, e.radius / 8, undefined, TOWERS.quake.color);
    this.sfx('quake_slam', A, 1, 1.04 - e.level * 0.06);
    this.ctx.world.impulse(A, e.radius, 0.7 + e.level * 0.15);
    v.anchor('fx_main', B);
    if (B.y < v.y + 1.6) this.burst('impact_kinetic', B, 2.2, UP);
  }

  droneLaunch(v: TowerView, e: SimEventOf<'droneLaunch'>): void {
    v.fired = 1; v.sinceAct = 0;
    A.set(e.x, Math.max(e.y, v.y + 1), e.z);
    this.burst('impact_energy', A, 1.3, UP, TOWERS.dronebay.color);
    this.ctx.vfx.shockwave(A, 1.8, { color: TOWERS.dronebay.color, duration: 0.35, distortion: 0.4 });
    // the launch sound belongs to the drone itself (view/actors)
  }

  jammed(v: TowerView): void {
    v.jamKick = 1;
    v.anchor('fx_main', A);
    this.burst('impact_electric', A, 1.5, undefined, '#ff5aa0');
    this.sfx('arc_zap', A, 0.5, 0.62);
  }

  // ───────────────────────────────────────────────────────── continuous
  begin(f: FrameInfo): void {
    this.now += f.dt;
    for (let i = 0; i < QUEUE; i++) {
      const q = this.queue[i];
      if (q.at >= 0 && this.now >= q.at) { if (q.view && q.view.dying < 0) this.launchCell(q.view, q.muzzle); q.at = -1; q.view = null; }
    }
  }

  update(v: TowerView, t: TowerState, f: FrameInfo): void {
    const w = v.weapon, dt = f.gameDt;
    const active = t.state === 'active';
    v.jamKick = Math.max(0, v.jamKick - f.dt * 3);
    if (t.state === 'jammed') {
      w.aux -= dt;
      if (w.aux <= 0) {
        w.aux = 0.12 + Math.random() * 0.4;
        A.set(v.x + (Math.random() - 0.5) * 1.6, v.y + (0.35 + Math.random() * 0.65) * v.model.height, v.z + (Math.random() - 0.5) * 1.6);
        this.burst('impact_electric', A, 0.5 + Math.random() * 0.35, undefined, '#ff7ab8');
        v.jamKick = Math.max(v.jamKick, 0.35);
      }
    }
    switch (t.kind) {
      case 'scorch': this.cone(v, t, active && t.firing, dt); break;
      case 'lance': this.beam(v, t, active && t.firing, dt); break;
      case 'stasis': this.field(v, t, active); break;
      case 'arc': this.charges(v, t, active, f.time); break;
      case 'beacon': this.beacon(v, t, active, dt); break;
      case 'rail': this.railCharge(v, t, active); break;
      case 'dronebay':
        if (active && v.sinceAct > 0.15 && v.sinceAct < 0.15 + dt) this.sfx('build_place', A.set(v.x, v.y, v.z), 0.25, 1.4);
        break;
      default: break;
    }
  }

  private cone(v: TowerView, t: TowerState, on: boolean, dt: number): void {
    const w = v.weapon;
    w.hold = on ? 0.12 : w.hold - dt;
    if (w.hold <= 0) { if (w.fx) this.stop(v, 0.3); return; }
    v.anchor('fx_main', A);
    v.muzzleDir(0, C);
    const scale = Math.max(0.6, t.range / 10.5);
    if (!w.fx) {
      opt.dir = C; opt.scale = scale; opt.color = undefined;
      w.fx = this.ctx.vfx.loop('flame_scorch', A, opt); w.fxScale = scale;
      sopt.pos = A; sopt.gain = 0.9; sopt.pitch = 1.05 - t.level * 0.06;
      w.sfx = this.ctx.audio.loop('scorch_loop', sopt);
      this.burst('impact_thermal', A, 1.4, C);
    }
    w.fx.setPosition?.(A);
    w.fx.setDirection?.(C);
    if (Math.abs(scale - w.fxScale) > 0.03) { w.fxScale = scale; w.fx.setScale?.(scale); }
    w.sfx?.setPosition(A);
  }

  private beam(v: TowerView, t: TowerState, on: boolean, dt: number): void {
    const w = v.weapon, vfx = this.ctx.vfx, color = TOWERS.lance.color;
    const seen = on && this.locate(t.targetId, B);
    w.hold = seen ? 0.1 : w.hold - dt;
    if (w.hold <= 0) { if (w.beam) this.stop(v, 0.12); return; }
    if (!seen) return; // keep the last frame's beam through a one-tick target switch
    v.muzzle(0, A);
    if (!w.beam) {
      w.beam = vfx.beam('lance', A, B, { color, width: 0.2 + t.level * 0.05 });
      w.beam2 = vfx.beam('lance', A, B, { color, width: 0.34 + t.level * 0.08 });
      opt.dir = undefined; opt.scale = 0.7; opt.color = color;
      w.fx = vfx.loop('lance_impact', B, opt);
      sopt.pos = A; sopt.gain = 0.6; sopt.pitch = 0.9;
      w.sfx = this.ctx.audio.loop('lance_loop', sopt);
      if (this.now - w.lastSfx > 0.35) { w.lastSfx = this.now; this.sfx('lance_start', A, 0.8); }
      w.aux = 0;
    }
    w.aux = damp(w.aux, t.charge, 10, dt);
    const k = w.aux, shimmer = 0.94 + 0.06 * Math.sin(this.now * 50 + v.seed);
    w.beam.set(A, B, (0.65 + k * 0.75) * shimmer);
    w.beam2?.set(A, B, (0.05 + k * k * 0.5) * shimmer);
    C.copy(A).sub(B).normalize();
    w.fx?.setPosition?.(B);
    w.fx?.setDirection?.(C);
    w.fx?.setScale?.(0.6 + k * 0.7 + t.level * 0.1);
    w.sfx?.setPosition(A);
    w.sfx?.setGain(0.55 + k * 0.45);
    w.sfx?.setPitch(0.88 + k * 0.38);
  }

  private field(v: TowerView, t: TowerState, on: boolean): void {
    const w = v.weapon;
    if (!on) { if (w.fx) this.stop(v, 0.5); return; }
    const scale = t.range / 8;
    if (!w.fx) {
      A.set(v.x, v.y + 0.12, v.z);
      opt.dir = undefined; opt.scale = scale; opt.color = TOWERS.stasis.color;
      w.fx = this.ctx.vfx.loop('stasis_field', A, opt); w.fxScale = scale;
      sopt.pos = A; sopt.gain = 0.7; sopt.pitch = 1.05 - t.level * 0.08;
      w.sfx = this.ctx.audio.loop('stasis_loop', sopt);
    } else if (Math.abs(scale - w.fxScale) > 0.02) { w.fxScale = scale; w.fx.setScale?.(scale); }
  }

  private charges(v: TowerView, t: TowerState, on: boolean, time: number): void {
    const w = v.weapon;
    if (!on) { if (w.fx) this.stop(v, 0.3); return; }
    v.anchor('fx_main', A);
    const max = TOWERS.arc.levels[t.level].params?.maxCharges ?? 4;
    const k = clamp01(t.charge / max);
    if (!w.fx) {
      opt.dir = undefined; opt.scale = 0.9 + t.level * 0.12; opt.color = TOWERS.arc.color;
      w.fx = this.ctx.vfx.loop('arc_charge', A, opt);
      sopt.pos = A; sopt.gain = 0.2; sopt.pitch = 0.8;
      w.sfx = this.ctx.audio.loop('arc_charge_loop', sopt);
    }
    w.fx.setIntensity?.(0.12 + k * 0.88);
    w.sfx?.setGain(0.15 + k * 0.5);
    w.sfx?.setPitch(0.8 + k * 0.5);
    // one bead per banked charge circles the coil; the next one grows in place
    const R = 1.15 + t.level * 0.12, n = Math.min(max, Math.ceil(t.charge));
    for (let i = 0; i < n; i++) {
      const full = i < Math.floor(t.charge + 1e-4), g = full ? 1 : t.charge - i;
      const a = time * 1.7 + (i / max) * Math.PI * 2 + v.seed;
      const y = A.y - 0.35 + Math.sin(time * 2.3 + i * 1.9) * 0.28;
      this.orbs.push(A.x + Math.sin(a) * R, y, A.z + Math.cos(a) * R, (full ? 0.55 : 0.38) * g, v.color, full ? 2.6 : 1.2, i * 0.13);
    }
  }

  private railCharge(v: TowerView, t: TowerState, on: boolean): void {
    const w = v.weapon;
    if (!on || !t.targetId) { if (w.fx) this.stop(v, 0.1); return; }
    // the last 0.9 s before the shot: capacitors whine and the breech crackles
    if (t.cooldown > 0.9 || t.cooldown <= 0) { if (w.fx && t.cooldown > 0.9) this.stop(v, 0.1); return; }
    v.anchor(v.model.byName.has('fx_charge') ? 'fx_charge' : 'fx_main', A);
    if (!w.fx) {
      opt.dir = undefined; opt.scale = 0.55 + t.level * 0.08; opt.color = TOWERS.rail.color;
      w.fx = this.ctx.vfx.loop('arc_charge', A, opt);
      w.cue = this.ctx.audio.cue('rail_charge', { until: t.cooldown, pos: A, gain: 0.8, pitch: 1.04 - t.level * 0.05 });
    }
    w.fx.setPosition?.(A);
    w.fx.setIntensity?.(1 - t.cooldown / 0.9);
  }

  private beacon(v: TowerView, t: TowerState, on: boolean, dt: number): void {
    const w = v.weapon;
    if (!on) { if (w.marks?.length) this.dropMarks(v); return; }
    v.anchor('fx_main', A);
    w.timer -= dt;
    if (w.timer <= 0) {
      w.timer = 3.2;
      v.fired = 1;
      B.set(v.x, v.y + 0.1, v.z);
      this.burst('beacon_pulse', B, t.range / 8, undefined, TOWERS.beacon.color);
      this.burst('impact_energy', A, 1.2, UP, TOWERS.beacon.color);
      this.sfx('beacon_ping', A, 0.7);
    }
    // marker beams: painted units, nearest first; the set is refreshed a few times a second
    const marks = (w.marks ??= []);
    for (let i = marks.length - 1; i >= 0; i--) {
      const m = marks[i];
      if (this.locate(m.id, B) && Math.hypot(B.x - v.x, B.z - v.z) <= t.range + 1) m.beam.set(A, B, 0.34 + 0.1 * Math.sin(this.now * 7 + m.id));
      else { m.beam.stop(); marks.splice(i, 1); this.marks--; }
    }
    w.aux -= dt;
    if (w.aux > 0) return;
    w.aux = 0.3;
    while (marks.length < MARKS_PER_BEACON && this.marks < MARKS_TOTAL) {
      let best = 0, bd = t.range * t.range;
      for (const e of this.ctx.sim.state.enemies) {
        if (e.dead || e.burrowed) continue;
        const d = (e.x - v.x) ** 2 + (e.z - v.z) ** 2;
        if (d >= bd || marks.some((m) => m.id === e.id)) continue;
        bd = d; best = e.id;
      }
      if (!best || !this.locate(best, B)) break;
      marks.push({ id: best, beam: this.ctx.vfx.beam('shield_link', A, B, { color: TOWERS.beacon.color, width: 0.11 }) });
      this.marks++;
      this.burst('impact_energy', B, 0.6, UP, TOWERS.beacon.color);
    }
  }

  private dropMarks(v: TowerView): void {
    const m = v.weapon.marks;
    if (!m) return;
    for (const k of m) k.beam.stop();
    this.marks -= m.length;
    m.length = 0;
  }

  /** Cut everything continuous on this tower. */
  stop(v: TowerView, fade = 0.15): void {
    const w = v.weapon;
    w.fx?.stop(); w.fx2?.stop(); w.beam?.stop(); w.beam2?.stop(); w.sfx?.stop(fade); w.cue?.stop(fade);
    w.fx = w.fx2 = null; w.beam = w.beam2 = null; w.sfx = null; w.cue = null; w.hold = 0;
    this.dropMarks(v);
  }

  reset(): void { for (const q of this.queue) { q.at = -1; q.view = null; } }
}
