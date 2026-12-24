/** Warden drones: smoothed banking flight, rotors, searchlights, gunfire and the tow tether. */
import * as THREE from 'three';
import { LAYERS, type BeamHandle, type FxHandle, type SfxLoopHandle } from '../../core/engine';
import { clamp, damp, smoothstep } from '../../core/util';
import type { DroneState, SimEvent } from '../../sim';
import type { FrameInfo } from '../types';
import { COL, lerpPos, type ActorShared } from './common';
import { DEPTH_GLSL, FX_BLEND, GLOW, MARK } from './fxGlow';
import type { RigBatch } from './rig';

const MAX_DRONES = 96;
const CONE_LEN = 9;
/** A towing drone rides this much above the sim's altitude so the tether reads. */
const TOW_LIFT = 1.1;

interface DroneView {
  id: number;
  seen: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number; pitch: number; roll: number;
  spin: number; power: number;
  aim: THREE.Vector3;
  lamp: number;
  fireT: number; gun: number; sfxT: number;
  lift: number;
  thruster: FxHandle | null;
  beam: BeamHandle | null;
  loop: SfxLoopHandle | null;
}

export class DroneActors {
  private views = new Map<number, DroneView>();
  private frameNo = 0;
  private cones: THREE.InstancedMesh;
  private coneCount = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private one = new THREE.Vector3(1, 1, 1);
  private s = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private c = new THREE.Vector3();
  private down = new THREE.Vector3(0, -1, 0);
  private muzzles: THREE.Vector3[];
  private hook: THREE.Vector3;
  private nose: THREE.Vector3;

  constructor(private sh: ActorShared, private rig: RigBatch) {
    this.muzzles = [rig.anchor('muzzle1') ?? new THREE.Vector3(0.13, -0.14, 0.5), rig.anchor('muzzle2') ?? new THREE.Vector3(-0.13, -0.14, 0.5)];
    this.hook = rig.anchor('tow_anchor') ?? new THREE.Vector3(0, -0.34, 0);
    this.nose = new THREE.Vector3(0, -0.06, 0.4);
    // unit cone: apex at the origin, opening along −Y, length 1
    const geo = new THREE.CylinderGeometry(0.02, 0.3, 1, 28, 1, true);
    geo.translate(0, -0.5, 0);
    const mat = new THREE.ShaderMaterial({
      ...FX_BLEND, side: THREE.DoubleSide, uniforms: { ...(sh.fx as unknown as Record<string, THREE.IUniform>), uCol: { value: new THREE.Color(0.5, 1.0, 0.65) } },
      vertexShader: /* glsl */ `
varying float vK; varying vec3 vN; varying vec3 vV; varying float vZ; varying float vI;
void main(){
  vec4 wp = instanceMatrix*vec4(position, 1.0);
  vK = -position.y; vN = normalize(mat3(instanceMatrix)*normal); vV = cameraPosition - wp.xyz;
  vI = length(instanceMatrix[0].xyz);
  vec4 mv = viewMatrix*wp; vZ = -mv.z; gl_Position = projectionMatrix*mv;
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uCol; ${DEPTH_GLSL}
varying float vK; varying vec3 vN; varying vec3 vV; varying float vZ; varying float vI;
void main(){
  float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
  float g = f*pow(1.0 - vK, 1.6)*smoothstep(0.0, 0.04, vK)*clamp((sceneDepth() - vZ)*1.2, 0.0, 1.0);
  gl_FragColor = vec4(uCol*g*0.2, 0.0);
}`,
    });
    this.cones = new THREE.InstancedMesh(geo, mat, MAX_DRONES);
    this.cones.frustumCulled = false;
    this.cones.count = 0;
    this.cones.renderOrder = 12;
    this.cones.layers.set(LAYERS.FX);
    sh.ctx.root.add(this.cones);
  }

  position(id: number, out: THREE.Vector3): boolean {
    const v = this.views.get(id);
    if (!v) return false;
    out.copy(v.pos);
    return true;
  }

  onEvents(events: readonly SimEvent[]): void {
    const { vfx, audio } = this.sh.ctx;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type !== 'droneLaunch') continue;
      const v = this.views.get(ev.id);
      const p = v ? v.pos : this.a.set(ev.x, ev.y, ev.z);
      if (v) { v.vel.y = 7; v.power = 1; }
      vfx.burst('sell_poof', p, { scale: 0.45, color: '#5dff8a' });
      audio.sfx('drone_launch', { pos: p, gain: 0.8, pitch: ev.task === 'tow' ? 1.15 : 1 });
    }
  }

  /** Dock pose: the bay's pad anchor when the model has one, else the sim's dock position. */
  private dock(d: DroneState, alpha: number, out: THREE.Vector3): void {
    const q = this.sh.ctx.query.towers;
    lerpPos(d, alpha, out);
    out.y -= 0.45;
    if (q.anchor(d.towerId, `fx_pad${d.slot}`, this.b) && q.anchor(d.towerId, 'fx_main', this.c) && this.b.distanceToSquared(this.c) > 1e-4) {
      out.copy(this.b);
      out.y += 0.3;
    }
  }

  update(f: FrameInfo): void {
    const { ctx, glow, marks } = this.sh;
    const drones = ctx.sim.state.drones;
    const gdt = f.gameDt;
    this.frameNo++;
    this.rig.begin();
    this.coneCount = 0;
    for (let i = 0; i < drones.length; i++) {
      const d = drones[i];
      const target = this.a;
      const docked = d.state === 'docked';
      const towing = d.state === 'towing';
      let v = this.views.get(d.id);
      if (docked) this.dock(d, f.alpha, target);
      else lerpPos(d, f.alpha, target);
      if (!v) {
        v = {
          id: d.id, seen: 0, pos: target.clone(), vel: new THREE.Vector3(), yaw: d.heading, pitch: 0, roll: 0, spin: d.id, power: 0,
          aim: new THREE.Vector3(0, -1, 0.4), lamp: 0, fireT: 0, gun: 0, sfxT: 0, lift: 0, thruster: null, beam: null, loop: null,
        };
        this.views.set(d.id, v);
      }
      v.seen = this.frameNo;
      v.lift = damp(v.lift, towing ? TOW_LIFT : 0, 3, gdt);
      target.y += v.lift;
      if (!docked) target.y += Math.sin(f.time * 2.6 + d.id * 1.9) * 0.12;

      if (gdt > 0) {
        // critically damped spring: smooth take-offs, overshoot-free stops
        const w = docked ? 5 : towing ? 22 : 11; // a towing drone must stay over its core
        const dt = Math.min(gdt, 0.1), ex = Math.exp(-w * dt);
        for (let k = 0; k < 3; k++) {
          const x0 = v.pos.getComponent(k) - target.getComponent(k), v0 = v.vel.getComponent(k);
          const j = (v0 + w * x0) * dt;
          v.vel.setComponent(k, (v0 - w * j) * ex);
          v.pos.setComponent(k, target.getComponent(k) + (x0 + j) * ex);
        }
        const wantYaw = d.heading;
        let dy = (wantYaw - v.yaw) % (Math.PI * 2);
        if (dy > Math.PI) dy -= Math.PI * 2; else if (dy < -Math.PI) dy += Math.PI * 2;
        v.yaw += dy * (1 - Math.exp(-7 * dt));
        const sn = Math.sin(v.yaw), cs = Math.cos(v.yaw);
        const fwd = v.vel.x * sn + v.vel.z * cs, side = v.vel.x * cs - v.vel.z * sn;
        v.pitch = damp(v.pitch, docked ? 0 : clamp(fwd * 0.03, -0.45, 0.5) + (d.firing ? 0.12 : 0), 6, dt);
        v.roll = damp(v.roll, docked ? 0 : clamp(-side * 0.045 - dy * 0.55, -0.7, 0.7), 6, dt);
        v.power = damp(v.power, docked ? 0.12 : 1, docked ? 1.2 : 6, dt);
        v.spin += gdt * v.power;
      }

      this.e.set(v.pitch, v.yaw, v.roll);
      this.q.setFromEuler(this.e);
      this.m.compose(v.pos, this.q, this.one);
      this.rig.push(this.m, v.spin, docked ? 0.5 : d.firing ? 1.6 : 1);

      this.sync(v, d);
      v.thruster?.setPosition?.(this.b.set(v.pos.x, v.pos.y - 0.2, v.pos.z));
      v.loop?.setPosition(v.pos);

      // navigation light: green flying, slow blink docked
      const blink = docked ? 0.25 + 0.5 * smoothstep(0.85, 1, Math.sin(f.time * 2.2 + d.slot)) : 0.75;
      glow.add(GLOW.halo, this.b.copy(this.nose).applyMatrix4(this.m), 0.8, COL.green, blink, docked ? 3 : 6, 0, v.id * 0.31);

      // searchlight tracks the target, otherwise sweeps the deck ahead
      v.lamp = damp(v.lamp, docked ? 0 : 1, 4, f.dt);
      if (v.lamp > 0.02) this.searchlight(d, v, f);
      if (d.firing && gdt > 0) this.fire(d, v, gdt);
      if (towing && v.beam) {
        this.b.copy(this.hook).applyMatrix4(this.m);
        if (ctx.query.actors.corePosition(d.coreId, this.c)) {
          this.c.y += 0.45;
          v.beam.set(this.b, this.c, 1);
          glow.add(GLOW.halo, this.b, 0.7, COL.green, 0.9, 5);
          marks.disc(MARK.ring, this.c.x, ctx.world.heightAt(this.c.x, this.c.z), this.c.z, 1.9, COL.green, 0.7, 0.035);
        }
      }
    }
    for (const v of this.views.values()) if (v.seen !== this.frameNo) { this.release(v); this.views.delete(v.id); }
    this.rig.end();
    this.cones.count = this.coneCount;
    if (this.coneCount) this.cones.instanceMatrix.needsUpdate = true;
  }

  private searchlight(d: DroneState, v: DroneView, f: FrameInfo): void {
    const { ctx, marks } = this.sh;
    const from = this.b.copy(this.nose).applyMatrix4(this.m);
    const at = this.c;
    const tracked = d.targetId ? ctx.query.enemies.position(d.targetId, at) : d.coreId ? ctx.query.actors.corePosition(d.coreId, at) : false;
    if (!tracked) {
      const sweep = v.yaw + Math.sin(f.time * 1.3 + d.id) * 0.5;
      at.set(from.x + Math.sin(sweep) * 4, from.y - 6, from.z + Math.cos(sweep) * 4);
    }
    at.sub(from).normalize();
    v.aim.lerp(at, 1 - Math.exp(-8 * f.dt)).normalize();
    this.q.setFromUnitVectors(this.down, v.aim);
    const len = CONE_LEN * v.lamp;
    this.m.compose(from, this.q, this.s.set(len, len, len));
    if (this.coneCount < MAX_DRONES) this.cones.setMatrixAt(this.coneCount++, this.m);
    if (v.aim.y < -0.25) {
      // ground spot where the axis meets the deck
      let t = 5;
      for (let i = 0; i < 2; i++) t = (from.y - ctx.world.heightAt(from.x + v.aim.x * t, from.z + v.aim.z * t)) / -v.aim.y;
      if (t > 0 && t < CONE_LEN * 1.4) marks.disc(MARK.glow, from.x + v.aim.x * t, from.y + v.aim.y * t, from.z + v.aim.z * t, 0.6 + t * 0.34, COL.green, 0.8 * v.lamp * (1 - t / 14));
    }
    // m was reused for the cone: restore the body matrix for muzzles and the tow hook
    this.q.setFromEuler(this.e);
    this.m.compose(v.pos, this.q, this.one);
  }

  private fire(d: DroneState, v: DroneView, gdt: number): void {
    const { ctx } = this.sh;
    v.fireT -= gdt;
    v.sfxT -= gdt;
    if (v.fireT > 0) return;
    v.fireT = Math.max(v.fireT + 0.085, 0);
    if (!ctx.query.enemies.anchor(d.targetId, 'hit_center', this.c)) return;
    v.gun ^= 1;
    this.b.copy(this.muzzles[v.gun]).applyMatrix4(this.m);
    const j = v.spin * 91.7;
    this.c.x += Math.sin(j) * 0.18; this.c.y += Math.sin(j * 1.7) * 0.18; this.c.z += Math.cos(j * 1.3) * 0.18;
    ctx.vfx.tracer(this.b, this.c, { color: '#7dffa0', speed: 120, width: 0.075 });
    this.sh.glow.add(GLOW.star, this.b, 0.75, COL.green, 1.6, 6);
    if (v.sfxT <= 0) {
      v.sfxT = 0.24;
      ctx.vfx.burst('impact_energy', this.c, { scale: 0.55, color: '#7dffa0' });
      ctx.audio.sfx('hit_energy', { pos: this.b, gain: 0.35, pitch: 1.5 });
    }
  }

  private sync(v: DroneView, d: DroneState): void {
    const { vfx, audio } = this.sh.ctx;
    const flying = d.state !== 'docked';
    if (flying && !v.thruster) v.thruster = vfx.loop('drone_thruster', v.pos, { scale: 0.9 });
    if (!flying && v.thruster) { v.thruster.stop(); v.thruster = null; }
    if (flying && !v.loop) v.loop = audio.loop('drone_loop', { pos: v.pos, gain: 0.5, pitch: 0.95 + (d.id % 5) * 0.03 });
    if (!flying && v.loop) { v.loop.stop(0.5); v.loop = null; }
    if (d.state === 'towing') { if (!v.beam) v.beam = vfx.beam('tow', v.pos, v.pos, { width: 0.26 }); }
    else if (v.beam) { v.beam.stop(); v.beam = null; }
  }

  private release(v: DroneView): void {
    v.thruster?.stop(); v.beam?.stop(); v.loop?.stop(0.2);
    v.thruster = v.beam = v.loop = null;
  }

  resync(): void {
    for (const v of this.views.values()) this.release(v);
    this.views.clear();
  }

  dispose(): void {
    this.resync();
    this.rig.dispose();
    this.cones.geometry.dispose();
    (this.cones.material as THREE.Material).dispose();
    this.cones.removeFromParent();
    this.cones.dispose();
  }
}
