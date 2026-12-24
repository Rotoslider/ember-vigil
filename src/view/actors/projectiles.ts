/** Mortar shells and Javelin missiles (Sentry bullets are drawn as tracers by the tower system). */
import * as THREE from 'three';
import type { FxHandle, SfxCueHandle } from '../../core/engine';
import { clamp01 } from '../../core/util';
import { FX_RADIUS } from '../../vfx';
import type { ProjectileState, SimEvent } from '../../sim';
import type { FrameInfo } from '../types';
import { COL, lerpPos, type ActorShared } from './common';
import { GLOW, MARK } from './fxGlow';
import type { RigBatch } from './rig';

interface ProjView {
  id: number;
  kind: 'shell' | 'missile';
  seen: number;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  /** Muzzle position minus sim launch position; blends out during the first moments of flight. */
  off: THREE.Vector3;
  trail: FxHandle | null;
  roll: number;
  whistled: boolean;
  whistle: SfxCueHandle | null;
}

const FWD = new THREE.Vector3(0, 0, 1);
const MUZZLE_BLEND = 0.28;

export class ProjectileActors {
  private views = new Map<number, ProjView>();
  private free: ProjView[] = [];
  /** projectileSpawn is followed by its towerFire: pair them to learn which muzzle each round left. */
  private lastSpawn = new Map<number, number>();
  private muzzleOf = new Map<number, number>();
  private frameNo = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private sfxBudget = 0;

  constructor(private sh: ActorShared, private shells: RigBatch, private missiles: RigBatch) {}

  onEvents(events: readonly SimEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'projectileSpawn') this.lastSpawn.set(ev.towerId, ev.id);
      else if (ev.type === 'towerFire') {
        const pid = ev.kind === 'mortar' || ev.kind === 'javelin' ? this.lastSpawn.get(ev.id) : undefined;
        if (pid !== undefined) { if (this.muzzleOf.size > 512) this.muzzleOf.clear(); this.muzzleOf.set(pid, ev.muzzle); }
      }
      else if (ev.type === 'projectileHit') this.impact(ev.kind === 'shell', ev.x, ev.y, ev.z, ev.radius);
    }
  }

  private impact(shell: boolean, x: number, y: number, z: number, radius: number): void {
    const { vfx, audio, world } = this.sh.ctx;
    const p = this.a.set(x, y, z);
    if (radius <= 0) { vfx.burst('explosion_small', p, { scale: 0.4 }); return; }
    const id = radius < 2.7 ? 'explosion_small' : radius < 5.2 ? 'explosion_medium' : 'explosion_large';
    const k = radius < 2.7 ? 0.9 : 0.8; // fireballs a touch inside the damage radius keep the board readable
    vfx.burst(id, p, { scale: (radius * k) / (FX_RADIUS[id] || 1) });
    if (this.sfxBudget > 0) { this.sfxBudget--; audio.sfx(id, { pos: p, gain: shell ? 1 : 0.7 }); }
    const ground = world.heightAt(x, z);
    if (shell) {
      // the plasma payload: teal flash and ring over the ordinary fireball
      vfx.burst('impact_energy', p, { scale: radius * 0.25, color: '#3dffc0' });
      this.b.set(x, ground + 0.06, z);
      vfx.shockwave(this.b, radius * 1.15, { color: '#7dffd8', duration: 0.5, distortion: 1 });
      world.scorch(this.b, radius * 0.55, 0.9);
      world.impulse(this.b, radius * 2, 1);
    } else {
      vfx.shockwave(p, radius * 0.9, { color: '#ffd070', duration: 0.32, distortion: 0.7 });
      if (y - ground < 2) { this.b.set(x, ground + 0.06, z); world.scorch(this.b, radius * 0.4, 0.6); }
      world.impulse(p, radius * 1.6, 0.5);
    }
  }

  private acquire(p: ProjectileState): ProjView {
    const v = this.free.pop() ?? { id: 0, kind: 'shell' as const, seen: 0, pos: new THREE.Vector3(), dir: new THREE.Vector3(), off: new THREE.Vector3(), trail: null, roll: 0, whistled: false, whistle: null };
    v.id = p.id;
    v.kind = p.kind === 'shell' ? 'shell' : 'missile';
    v.dir.set(p.vx, p.vy, p.vz);
    if (v.dir.lengthSq() < 1e-6) v.dir.set(0, 1, 0);
    v.dir.normalize();
    v.off.set(0, 0, 0);
    if (p.age < 0.2 && this.sh.ctx.query.towers.muzzle(p.towerId, this.muzzleOf.get(p.id) ?? 0, this.b)) {
      v.off.set(this.b.x - p.sx, this.b.y - p.sy, this.b.z - p.sz);
      if (v.off.lengthSq() > 36) v.off.set(0, 0, 0);
    }
    this.muzzleOf.delete(p.id);
    v.roll = p.id;
    v.whistled = false;
    v.trail = null;
    this.views.set(p.id, v);
    return v;
  }

  update(f: FrameInfo): void {
    const { ctx, glow, marks } = this.sh;
    const list = ctx.sim.state.projectiles;
    this.frameNo++;
    this.sfxBudget = 4;
    this.shells.begin();
    this.missiles.begin();
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (p.kind === 'bullet') continue;
      const v = this.views.get(p.id) ?? this.acquire(p);
      v.seen = this.frameNo;
      const age = Math.max(0, p.age - (1 - f.alpha) / 30);
      lerpPos(p, f.alpha, v.pos);
      const k = clamp01(1 - age / MUZZLE_BLEND);
      if (k > 0) v.pos.addScaledVector(v.off, k * k * (3 - 2 * k));
      this.b.set(p.vx, p.vy, p.vz);
      if (this.b.lengthSq() > 1e-4) v.dir.lerp(this.b.normalize(), 1 - Math.exp(-14 * f.gameDt)).normalize();
      this.q.setFromUnitVectors(FWD, v.dir);

      if (v.kind === 'shell') {
        v.roll += f.gameDt * 9;
        this.q.multiply(this.q2.setFromAxisAngle(FWD, v.roll));
        const size = 1.25 + p.level * 0.25;
        this.m.compose(v.pos, this.q, this.s.setScalar(size));
        this.shells.push(this.m, v.roll, 1.4);
        glow.add(GLOW.halo, v.pos, 2.2 * size * 0.8, COL.teal, 1.5, 11, 0.15, p.id * 0.37);
        glow.add(GLOW.star, v.pos, 1.5 * size, COL.teal, 0.6, 8);
        const u = p.flight > 0 ? clamp01(age / p.flight) : 1;
        marks.disc(MARK.reticle, p.tx, p.ty, p.tz, Math.max(1.4, p.splash * 0.75), COL.teal, 0.25 + 0.75 * u, u);
        const left = p.flight - age;
        if (!v.whistled && left < 0.9 && p.flight > 1) { v.whistled = true; v.whistle = ctx.audio.cue('mortar_whistle', { until: left, pos: this.b.set(p.tx, p.ty, p.tz), gain: 0.5 }); }
      } else {
        v.roll += f.gameDt * 3.5;
        this.q.multiply(this.q2.setFromAxisAngle(FWD, v.roll));
        const size = 1.15 + p.level * 0.12;
        this.m.compose(v.pos, this.q, this.s.setScalar(size));
        this.missiles.push(this.m, v.roll, 1.5);
        // booster: brightest while accelerating off the rail
        const tail = this.b.copy(v.pos).addScaledVector(v.dir, -0.62 * size);
        const boost = 1 + 1.4 * Math.exp(-age * 5);
        const flick = 0.85 + 0.15 * Math.sin(f.time * 90 + p.id * 2.1);
        glow.add(GLOW.star, tail, 1.0 * boost, COL.yellow, 1.5 * boost * flick, 7);
        glow.add(GLOW.halo, tail, 1.5 * boost, COL.yellow, 0.8 * flick, 8, 0.1, p.id * 0.61);
      }
      const back = this.b.copy(v.pos).addScaledVector(v.dir, v.kind === 'shell' ? -0.3 : -0.7);
      if (!v.trail) v.trail = ctx.vfx.loop(v.kind === 'shell' ? 'mortar_trail' : 'missile_trail', back, v.kind === 'shell' ? { scale: 0.75 + p.level * 0.12 } : { scale: 0.9 });
      v.trail.setPosition?.(back);
    }
    for (const v of this.views.values()) if (v.seen !== this.frameNo) this.release(v);
    this.shells.end();
    this.missiles.end();
  }

  private release(v: ProjView): void {
    v.trail?.stop();
    v.trail = null;
    v.whistle?.stop(0.04);
    v.whistle = null;
    this.views.delete(v.id);
    this.free.push(v);
  }

  resync(): void {
    for (const v of this.views.values()) this.release(v);
    this.lastSpawn.clear();
    this.muzzleOf.clear();
  }

  dispose(): void { this.resync(); this.shells.dispose(); this.missiles.dispose(); }
}
