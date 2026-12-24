/** Timed area effects (sim.state.zones): EMP storm, spore fog, overclock, orbital lance, burrow strike, tower hex. */
import * as THREE from 'three';
import type { BeamHandle, FxHandle, SfxCueHandle, SfxLoopHandle } from '../../core/engine';
import { CELL, cellAt } from '../../core/types';
import { clamp01, damp, smoothstep } from '../../core/util';
import type { SimEvent, ZoneState } from '../../sim';
import { bakeVertexMasks } from '../../materials';
import type { FrameInfo } from '../types';
import { COL, type ActorShared } from './common';
import { GLOW, MARK } from './fxGlow';
import { Pillar, Shell, type ShellKind } from './fxShells';
import { CloudVolume } from './fxVolume';

/** vfx orbital_lance: lock-on seconds, sweep seconds, strip length at scale 1. */
const LOCK = 0.38, SWEEP = 1.0, NOMINAL_LEN = 26;
/** The effect starts this long before the sim's damage tick, so the pillar lands with it. */
const LEAD = 0.6;
const TRENCH_TIME = 16;

interface ZoneView {
  id: number;
  z: ZoneState;
  seen: number;
  /** Full telegraph length, seconds in effect, seconds since the sim dropped the zone (−1 = alive). */
  warnTotal: number;
  t: number;
  gone: number;
  started: boolean;
  seed: number;
  cloud: CloudVolume | null;
  shell: Shell | null;
  pillar: Pillar | null;
  loop: FxHandle | null;
  beams: BeamHandle[];
  sfx: SfxLoopHandle | null;
  /** Orbital Lance: the lock-on, over when the strike lands. */
  charge: SfxCueHandle | null;
  tick: number;
  scorched: number;
  pos: THREE.Vector3;
  /** Vertical reach of strip marks: short on the deck so they do not repeat on the ground underneath. */
  reach: number;
}

export class ZoneActors {
  private views: ZoneView[] = [];
  private clouds: CloudVolume[] = [];
  private shells: Record<ShellKind, Shell[]> = { dome: [], cage: [], wall: [] };
  private pillars: Pillar[] = [];
  private frameNo = 0;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private dir = { x: 1, y: 0, z: 0 };
  private col = new THREE.Color();
  private rubble: THREE.InstancedMesh;
  private rubbleN = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();

  constructor(private sh: ActorShared) {
    const { root, materials } = sh.ctx;
    const add = <T extends { mesh: THREE.Mesh }>(list: T[], n: number, make: () => T): void => { for (let i = 0; i < n; i++) { const o = make(); list.push(o); root.add(o.mesh); } };
    add(this.clouds, 5, () => new CloudVolume(sh.fx));
    add(this.shells.dome, 3, () => new Shell(sh.fx, 'dome'));
    add(this.shells.cage, 4, () => new Shell(sh.fx, 'cage'));
    add(this.shells.wall, 2, () => new Shell(sh.fx, 'wall'));
    add(this.pillars, 2, () => new Pillar(sh.fx, COL.lance));
    // broken deck plates and rock pushed up by a burrow strike
    const g = new THREE.DodecahedronGeometry(0.5, 0);
    g.scale(1.25, 0.5, 0.9);
    g.deleteAttribute('uv');
    bakeVertexMasks(g);
    this.rubble = new THREE.InstancedMesh(g, materials.get('rock_dark'), 128);
    this.rubble.castShadow = this.rubble.receiveShadow = true;
    this.rubble.frustumCulled = false;
    this.rubble.count = 0;
    root.add(this.rubble);
  }

  /** Everything that must be compiled before the first zone appears. */
  setPrewarm(on: boolean): void {
    for (const c of this.clouds) c.mesh.visible = on;
    for (const k of Object.keys(this.shells) as ShellKind[]) for (const s of this.shells[k]) s.mesh.visible = on;
    for (const p of this.pillars) p.mesh.visible = on;
  }

  onEvents(events: readonly SimEvent[]): void {
    const { audio, vfx } = this.sh.ctx;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'abilityUsed') {
        if (ev.kind === 'overclock') audio.sfx('overclock', { pos: ev });
        else if (ev.kind === 'recall_pulse') {
          audio.sfx('recall');
          vfx.burst('recall_pulse', this.a.set(ev.x, ev.y + 0.1, ev.z));
        }
      } else if (ev.type === 'orbitalStrike') {
        audio.sfx('orbital_strike');
        this.sh.ctx.engine.postfx.flash('#d8f0ff', 0.22, 0.35);
        this.sh.ctx.engine.postfx.pulse(0.8);
        this.sh.ctx.engine.cameraRig.shake(0.6);
      }
    }
  }

  private take<T extends { mesh: THREE.Mesh }>(list: T[]): T | null {
    for (let i = 0; i < list.length; i++) if (!list[i].mesh.visible) { list[i].mesh.visible = true; return list[i]; }
    return null;
  }

  private open(z: ZoneState): ZoneView {
    const v: ZoneView = {
      id: z.id, z, seen: 0, warnTotal: Math.max(z.warning, 0.001), t: Math.max(0, z.warning > 0 ? 0 : z.duration - z.timeLeft), gone: -1, started: false,
      seed: (z.id * 0.7548) % 1, cloud: null, shell: null, pillar: null, loop: null, beams: [], sfx: null, charge: null, tick: 0, scorched: 0,
      pos: new THREE.Vector3(z.x, this.sh.ctx.world.heightAt(z.x, z.z), z.z),
      reach: cellAt(this.sh.ctx.world.map, Math.floor(z.x / CELL), Math.floor(z.z / CELL)) === '.' ? 10 : 3.2,
    };
    const { audio } = this.sh.ctx;
    const p = v.pos;
    switch (z.kind) {
      case 'fog':
        v.cloud = this.take(this.clouds);
        v.loop = this.sh.ctx.vfx.loop('spore_fog', p, { scale: z.radius / 8.5 });
        break;
      case 'emp':
        v.cloud = this.take(this.clouds);
        audio.sfx('jam_pulse', { pos: p, gain: 0.6, pitch: 0.55 });
        break;
      case 'overclock':
        v.shell = this.take(this.shells.wall);
        v.loop = this.sh.ctx.vfx.loop('overclock_field', p, { scale: z.radius / 9, color: '#ffa53a' });
        break;
      case 'orbital': {
        v.pillar = this.take(this.pillars);
        const o = { color: '#8fdcff', width: 0.12 };
        v.beams.push(this.sh.ctx.vfx.beam('lance', p, p, o), this.sh.ctx.vfx.beam('lance', p, p, o));
        if (z.warning > 0) v.charge = audio.cue('orbital_charge', { until: z.warning });
        break;
      }
      case 'burrow':
        v.loop = this.sh.ctx.vfx.loop('burrow_dust', p, { scale: 1.6 });
        v.sfx = audio.loop('burrow_loop', { pos: p, gain: 1 });
        break;
      case 'hex':
        v.shell = this.take(this.shells.cage);
        audio.sfx('jam_pulse', { pos: p, gain: 0.5, pitch: 1.4 });
        break;
    }
    this.views.push(v);
    return v;
  }

  private close(v: ZoneView): void {
    if (v.cloud) v.cloud.mesh.visible = false;
    if (v.shell) v.shell.mesh.visible = false;
    if (v.pillar) v.pillar.mesh.visible = false;
    v.loop?.stop();
    v.sfx?.stop(0.3);
    v.charge?.stop();
    for (const b of v.beams) b.stop();
    v.beams.length = 0;
    v.cloud = null; v.shell = null; v.pillar = null; v.loop = null; v.sfx = null; v.charge = null;
  }

  update(f: FrameInfo): void {
    const zones = this.sh.ctx.sim.state.zones;
    this.frameNo++;
    this.rubbleN = 0;
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i];
      let v: ZoneView | undefined;
      for (let k = 0; k < this.views.length; k++) if (this.views[k].id === z.id) { v = this.views[k]; break; }
      v ??= this.open(z);
      v.z = z;
      v.seen = this.frameNo;
    }
    let w = 0;
    for (let i = 0; i < this.views.length; i++) {
      const v = this.views[i];
      if (v.seen !== this.frameNo) v.gone = v.gone < 0 ? 0 : v.gone + f.gameDt;
      if (v.z.warning <= 0) v.t += f.gameDt;
      if (this.draw(v, f)) this.views[w++] = v;
      else this.close(v);
    }
    this.views.length = w;
    this.rubble.count = this.rubbleN;
    if (this.rubbleN) this.rubble.instanceMatrix.needsUpdate = true;
  }

  /** Returns false once the view has nothing left to show. */
  private draw(v: ZoneView, f: FrameInfo): boolean {
    switch (v.z.kind) {
      case 'fog': return this.drawFog(v, f);
      case 'emp': return this.drawEmp(v, f);
      case 'overclock': return this.drawOverclock(v);
      case 'orbital': return this.drawOrbital(v, f);
      case 'burrow': return this.drawBurrow(v, f);
      case 'hex': return this.drawHex(v, f);
    }
  }

  private light(c: CloudVolume): void {
    const sun = this.sh.ctx.engine.sun;
    c.u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    c.u.uSunCol.value.copy(sun.color).multiplyScalar(Math.min(1.5, sun.intensity * 0.32));
  }

  private drawFog(v: ZoneView, f: FrameInfo): boolean {
    const z = v.z, R = z.radius;
    if (v.gone > 2.5) return false;
    const inK = z.warning > 0 ? 0.25 * (1 - z.warning / v.warnTotal) : smoothstep(0, 2.2, v.t);
    const k = inK * (v.gone >= 0 ? 1 - v.gone / 2.5 : 1);
    if (v.gone >= 0) { v.loop?.stop(); v.loop = null; }
    if (v.cloud) {
      const u = v.cloud.u;
      this.light(v.cloud);
      u.uCenter.value.set(v.pos.x, v.pos.y + 1.2, v.pos.z);
      u.uRadii.value.set(R * (0.75 + 0.28 * k), 6.2, R * (0.75 + 0.28 * k));
      u.uColA.value.setRGB(0.035, 0.06, 0.04);
      u.uColB.value.setRGB(0.2, 0.27, 0.14);
      u.uGlow.value.setRGB(0.02, 0.05, 0.012);
      u.uAmb.value.setRGB(0.24, 0.3, 0.28);
      u.uDensity.value = 0.62 * k;
      u.uGround.value = 1;
      u.uSwirl.value = 1;
      // slow bioluminescent blinks deep inside
      const b = Math.max(0, Math.sin(f.time * 1.9 + v.seed * 6)) ** 6;
      const a = Math.floor(f.time * 0.302 + v.seed) * 2.4;
      u.uFlash.value.set(v.pos.x + Math.cos(a) * R * 0.5, v.pos.y + 1.5, v.pos.z + Math.sin(a) * R * 0.5, b * 0.35 * k);
    }
    this.sh.marks.disc(MARK.ring, v.pos.x, v.pos.y, v.pos.z, R * 1.08, COL.spore, 0.5 * k + (z.warning > 0 ? 0.5 : 0), 0.012, 0, 0, 3);
    return true;
  }

  private drawEmp(v: ZoneView, f: FrameInfo): boolean {
    const { ctx, marks } = this.sh;
    const z = v.z, R = z.radius;
    const warn = z.warning > 0, p = warn ? 1 - z.warning / v.warnTotal : 1;
    if (v.gone > 0.9) return false;
    const out = v.gone >= 0 ? 1 - v.gone / 0.9 : 1;
    if (v.cloud) {
      // the storm cell gathers overhead, then hangs there while the field is up
      const u = v.cloud.u;
      this.light(v.cloud);
      u.uCenter.value.set(v.pos.x, v.pos.y + 14, v.pos.z);
      u.uRadii.value.set(R * (0.5 + 0.55 * p), 3.6, R * (0.5 + 0.55 * p));
      u.uColA.value.setRGB(0.012, 0.009, 0.025);
      u.uColB.value.setRGB(0.075, 0.05, 0.13);
      u.uGlow.value.setRGB(0.05, 0.018, 0.15);
      u.uAmb.value.setRGB(0.2, 0.18, 0.3);
      u.uDensity.value = 0.34 * smoothstep(0, 0.5, p) * out;
      u.uGround.value = 0;
      u.uSwirl.value = 3;
      const h = Math.sin(Math.floor(f.time * 11) * 78.23 + v.seed * 40) * 0.5 + 0.5;
      const a = Math.floor(f.time * 11) * 2.4;
      u.uFlash.value.set(v.pos.x + Math.cos(a) * R * 0.5, v.pos.y + 13, v.pos.z + Math.sin(a) * R * 0.5, h > (warn ? 0.72 - 0.4 * p : 0.4) ? h * out : 0);
    }
    if (warn) {
      this.col.copy(COL.violet).lerp(COL.magenta, 0.35 + 0.4 * p);
      marks.disc(MARK.emp, v.pos.x, v.pos.y, v.pos.z, R, this.col, 1.7, p, 0, v.seed, 5);
      v.tick -= f.gameDt;
      if (v.tick <= 0) {
        // feelers from the cloud find the ground, faster as the strike nears
        v.tick = 0.55 - 0.4 * p;
        const a = f.time * 37.1, r = R * Math.sqrt(Math.abs(Math.sin(a * 1.31)));
        this.a.set(v.pos.x + Math.cos(a) * r * 0.6, v.pos.y + 13, v.pos.z + Math.sin(a) * r * 0.6);
        this.b.set(v.pos.x + Math.cos(a) * r, 0, v.pos.z + Math.sin(a) * r);
        this.b.y = ctx.world.heightAt(this.b.x, this.b.z);
        ctx.vfx.lightning(this.a, this.b, { color: '#b070ff', width: 0.07, branches: 2, duration: 0.22 });
        ctx.audio.sfx('arc_zap', { pos: this.b, gain: 0.3, pitch: 0.7 });
      }
      return true;
    }
    if (!v.started) {
      v.started = true;
      v.tick = 0;
      v.shell = this.take(this.shells.dome);
      ctx.vfx.burst('emp_storm', v.pos, { scale: R / 10 });
      ctx.audio.sfx('storm_thunder', { pos: v.pos });
      ctx.audio.sfx('jam_pulse', { pos: v.pos, pitch: 0.8 });
      ctx.engine.postfx.pulse(0.3);
      ctx.world.impulse(v.pos, R * 1.5, 0.8);
      v.scorched = 0;
    }
    if (v.shell) {
      v.shell.mesh.position.copy(v.pos);
      v.shell.mesh.scale.set(R, R * 0.62, R);
      v.shell.u.uCol.value.copy(COL.violet);
      v.shell.u.uRadius.value = R;
      v.shell.u.uAppear.value = clamp01(v.t / 0.35);
      v.shell.u.uK.value = (0.8 + 1.6 * Math.exp(-v.t * 4)) * out;
    }
    this.col.copy(COL.violet).lerp(COL.magenta, 0.2);
    marks.disc(MARK.emp, v.pos.x, v.pos.y, v.pos.z, R, this.col, 0.8 * out, 0.02, 0, v.seed, 5);
    v.tick -= f.gameDt;
    if (v.tick <= 0 && v.gone < 0) {
      v.tick = 0.09;
      // jam sparks: a bolt crawls over one of the caught towers
      const towers = ctx.sim.state.towers;
      const n = towers.length, start = Math.floor(f.time * 997) % Math.max(1, n);
      for (let i = 0; i < n; i++) {
        const t = towers[(start + i) % n];
        if ((t.x - z.x) ** 2 + (t.z - z.z) ** 2 > R * R) continue;
        const a = f.time * 53;
        if (!ctx.query.towers.anchor(t.id, 'fx_main', this.a)) break;
        this.b.set(t.x + Math.cos(a) * 1.5, t.y + 0.4, t.z + Math.sin(a) * 1.5);
        ctx.vfx.lightning(this.a, this.b, { color: '#c08aff', width: 0.05, branches: 1, duration: 0.16 });
        if (++v.scorched % 4 === 0) ctx.audio.sfx('arc_zap', { pos: this.a, gain: 0.25, pitch: 0.8 });
        break;
      }
    }
    return true;
  }

  private drawOverclock(v: ZoneView): boolean {
    const z = v.z, R = z.radius;
    if (v.gone > 0.5) return false;
    const grow = clamp01(v.t / 0.45), ease = 1 - (1 - grow) ** 3;
    // blink during the last 1.5 s so the player sees it running out
    const ending = z.timeLeft < 1.5 && v.gone < 0 ? 0.65 + 0.35 * Math.sin(v.t * 16) : 1;
    const k = (v.gone >= 0 ? 1 - v.gone / 0.5 : 1) * ending;
    if (v.gone >= 0) { v.loop?.stop(); v.loop = null; }
    if (v.shell) {
      v.shell.mesh.position.copy(v.pos);
      const r = R * 0.965 * ease;
      v.shell.mesh.scale.set(r, 3.4, r);
      v.shell.u.uHeight.value = 3.4;
      v.shell.u.uRadius.value = R;
      v.shell.u.uCol.value.copy(COL.ember);
      v.shell.u.uAppear.value = ease;
      v.shell.u.uK.value = 1.5 * k;
    }
    this.sh.marks.disc(MARK.overclock, v.pos.x, v.pos.y, v.pos.z, R, COL.ember, 1.35 * k, ease, 0, v.seed, 5);
    if (grow < 1) this.sh.marks.disc(MARK.glow, v.pos.x, v.pos.y, v.pos.z, R * 1.2, COL.emberHot, 4 * (1 - grow), 0, 0, 0, 3.2);
    return true;
  }

  private drawOrbital(v: ZoneView, f: FrameInfo): boolean {
    const { ctx, marks, glow } = this.sh;
    const z = v.z, hl = z.length * 0.5, hw = z.width * 0.5;
    const p = 1 - z.warning / v.warnTotal;
    /** Seconds since the vfx effect started (sim warning runs out at LEAD). */
    const lead = Math.min(LEAD, v.warnTotal);
    const s = z.warning > 0 ? lead - z.warning : lead + v.t;
    const px = (u: number): number => z.x + z.dirX * hl * (u * 2 - 1);
    const pz = (u: number): number => z.z + z.dirZ * hl * (u * 2 - 1);

    if (z.warning > 0) {
      const paint = clamp01(p / 0.55);
      marks.strip(MARK.strip, z.x, v.pos.y, z.z, z.dirX, z.dirZ, hl, hw, COL.cyan, 2.6, paint, smoothstep(0.55, 1, p), v.seed, v.reach);
      // two sighting lasers from orbit draw the strip's edges
      const u = paint, sway = 1 - 0.75 * smoothstep(0.55, 1, p);
      for (let i = 0; i < v.beams.length; i++) {
        const side = (i ? 1 : -1) * hw * sway;
        this.b.set(px(u) - z.dirZ * side, 0, pz(u) + z.dirX * side);
        this.b.y = ctx.world.heightAt(this.b.x, this.b.z);
        this.a.set(this.b.x + z.dirX * 14, this.b.y + 130, this.b.z + z.dirZ * 14);
        v.beams[i].set(this.a, this.b, 0.8);
        glow.add(GLOW.star, this.b, 2.2, COL.lance, 1.6, 10);
      }
    } else if (v.beams.length) {
      for (const b of v.beams) b.stop();
      v.beams.length = 0;
    }

    if (!v.started && s >= 0) {
      v.started = true;
      if (s < LOCK + 0.2) {
        this.dir.x = z.dirX; this.dir.z = z.dirZ;
        ctx.vfx.burst('orbital_lance', this.a.set(z.x, v.pos.y, z.z), { dir: this.dir, scale: z.length / NOMINAL_LEN });
      } else v.scorched = 1;
    }
    // same easing as the vfx script, so pillar, trench and particles move as one
    let k = clamp01((s - LOCK) / SWEEP);
    k = k * k * (3 - 2 * k);
    const beam = s >= LOCK ? clamp01((s - LOCK) / 0.08) * (1 - smoothstep(LOCK + SWEEP, LOCK + SWEEP + 0.45, s)) : 0;
    if (v.pillar) {
      v.pillar.mesh.visible = true;
      const x = px(k), zz = pz(k), y = ctx.world.heightAt(x, zz);
      v.pillar.uBase.value.set(x, y - 0.3, zz);
      const throb = 0.92 + 0.08 * Math.sin(f.time * 61);
      v.pillar.uPar.value.set(z.width * 0.24 * (0.35 + 0.65 * beam) * throb, beam, 175, 0);
      if (beam > 0) {
        this.a.set(x, y + 1.6, zz);
        glow.add(GLOW.halo, this.a, 22 * throb, COL.lance, 0.6 * beam, 60, 0.35, 0.3);
        glow.add(GLOW.star, this.a, 24, COL.lance, 0.7 * beam * throb, 60, 0.3);
        marks.disc(MARK.glow, x, y, zz, 22, COL.lance, 1.7 * beam, 0, 0, 0, 12);
        marks.disc(MARK.glow, x, y, zz, 8, COL.emberHot, 2.5 * beam, 0, 0, 0, 8);
      }
      if (s > LOCK + SWEEP + 0.5) { v.pillar.mesh.visible = false; v.pillar = null; }
    }
    // burn the world in steps as the beam passes, with a chain of ground shocks
    const steps = Math.max(3, Math.round(z.length / 4));
    while (s >= LOCK && v.scorched < 1 && k * steps >= v.scorched * steps) {
      const u = v.scorched + 0.5 / steps;
      this.a.set(px(u), 0, pz(u));
      this.a.y = ctx.world.heightAt(this.a.x, this.a.z) + 0.06;
      ctx.world.scorch(this.a, hw * 0.95, 1);
      ctx.world.impulse(this.a, 16, 1.4);
      ctx.vfx.shockwave(this.a, 10, { color: '#bfe9ff', duration: 0.5, distortion: 1.6 });
      ctx.engine.cameraRig.shake(0.1);
      v.scorched += 1 / steps;
    }
    if (s >= LOCK) {
      const age = s - LOCK;
      const heat = 1 - smoothstep(1.5, TRENCH_TIME * 0.8, age), fade = 1 - smoothstep(TRENCH_TIME * 0.75, TRENCH_TIME, age);
      marks.strip(MARK.trench, z.x, v.pos.y, z.z, z.dirX, z.dirZ, hl + 0.6, hw, COL.ember, fade, Math.max(heat, 0.26 * fade), k, v.seed, v.reach);
    }
    return v.gone < 0 || s < LOCK + TRENCH_TIME;
  }

  private drawBurrow(v: ZoneView, f: FrameInfo): boolean {
    const { ctx, marks } = this.sh;
    const z = v.z;
    const warn = z.warning > 0, p = warn ? 1 - z.warning / v.warnTotal : 1;
    const since = v.t;
    if (!warn && since > 7) return false;
    if (warn) {
      // the mound tunnels in from the nearest portal side, then swells under the breach point
      const dx = z.x - ctx.sim.state.hearth.x, dz = z.z - ctx.sim.state.hearth.z, l = Math.hypot(dx, dz) || 1;
      const d = 11 * (1 - smoothstep(0, 0.72, p)), wig = Math.sin(p * 11 + v.seed * 6) * 1.1 * Math.min(1, d / 4);
      const x = z.x + (dx / l) * d - (dz / l) * wig, zz = z.z + (dz / l) * d + (dx / l) * wig;
      const y = ctx.world.heightAt(x, zz);
      const swell = smoothstep(0.62, 1, p);
      const shake = (0.03 + 0.1 * swell) * (f.gameDt > 0 ? 1 : 0);
      this.mound(x, y, zz, 0.85 + 0.9 * swell, 0.7 + 0.7 * swell, v.seed, f.time, shake);
      v.loop?.setPosition?.(this.a.set(x, y + 0.2, zz));
      v.loop?.setIntensity?.(1 + 1.6 * swell);
      v.sfx?.setPosition(this.a);
      v.sfx?.setPitch(0.9 + 0.5 * p);
      v.tick -= f.gameDt;
      if (v.tick <= 0) { v.tick = 0.22; ctx.world.trail(this.a, 1.4); if (swell > 0) ctx.engine.cameraRig.shake(0.05 * swell); }
      // breach marker at the real target the whole time
      const blink = 0.7 + 0.3 * Math.sin(f.time * (8 + 12 * p));
      marks.disc(MARK.sigil, z.x, v.pos.y, z.z, 3.6, COL.magenta, 1.3 * blink, 0.4 + 0.6 * p, 0, v.seed);
      marks.disc(MARK.ring, z.x, v.pos.y, z.z, 1 + 5 * (1 - p), COL.magenta, 1.3 * blink, 0.03);
      if (swell > 0) marks.disc(MARK.cracks, z.x, v.pos.y, z.z, 4.2, COL.magenta, 1.6 * swell, swell * 0.7, 0, v.seed);
      return true;
    }
    if (!v.started) {
      v.started = true;
      v.loop?.stop(); v.loop = null;
      v.sfx?.stop(0.2); v.sfx = null;
      ctx.vfx.burst('burrow_emerge', this.a.set(z.x, v.pos.y + 0.05, z.z), { scale: 1.5 });
      ctx.vfx.shockwave(this.a, 9, { color: '#d8b890', duration: 0.6, distortion: 1.2 });
      ctx.world.scorch(this.a, 2.4, 0.7);
      ctx.world.impulse(this.a, 14, 1);
      ctx.audio.sfx('burrow_emerge', { pos: this.a });
      ctx.engine.cameraRig.shake(0.35);
    }
    const fade = 1 - smoothstep(4.5, 7, since);
    marks.disc(MARK.cracks, z.x, v.pos.y, z.z, 4.6, COL.magenta, (0.35 + 1.6 * Math.exp(-since * 0.9)) * fade, Math.min(1, 0.7 + since * 3) * Math.min(1, fade * 2), 0, v.seed);
    this.mound(z.x, v.pos.y, z.z, 1.75 + 0.5 * Math.min(1, since * 6), 1.1 * fade, v.seed, 0, 0, 1);
    return true;
  }

  /** Ring of broken slabs; `open` pushes them outward around a crater. */
  private mound(x: number, y: number, z: number, r: number, h: number, seed: number, time: number, shake: number, open = 0): void {
    for (let i = 0; i < 30 && this.rubbleN < 128; i++) {
      const n1 = Math.abs(Math.sin((i + 1) * 12.9898 + seed * 78.2) * 43758.5) % 1, n2 = Math.abs(Math.sin((i + 1) * 39.346 + seed * 11.1) * 24634.6) % 1;
      const a = i * 2.39996 + seed * 6, d = (open ? 0.75 + 0.45 * n1 : Math.sqrt((i + 0.5) / 30)) * r;
      const lift = (open ? 0.16 + 0.2 * n2 : (1 - (d / r) ** 2) * h * 0.85 + 0.05) - (open ? (1 - Math.min(1, h)) * 0.6 : 0);
      const j = shake ? Math.sin(time * 41 + i * 5.1) * shake : 0;
      this.e.set(Math.sin(a) * 0.7 + n1 + j, a + j, -Math.cos(a) * 0.7 + n2);
      this.q.setFromEuler(this.e);
      const s = (0.34 + 0.5 * n2) * (open ? 1 : 0.6 + 0.4 * h);
      this.m.compose(this.s.set(x + Math.cos(a) * d + j, y + lift + Math.abs(j) * 1.5, z + Math.sin(a) * d), this.q, this.b.setScalar(s));
      this.rubble.setMatrixAt(this.rubbleN++, this.m);
    }
  }

  private drawHex(v: ZoneView, f: FrameInfo): boolean {
    const { ctx, marks, glow } = this.sh;
    const z = v.z;
    if (v.gone > 0.45) return false;
    const warn = z.warning > 0, p = warn ? 1 - z.warning / v.warnTotal : 1;
    const out = v.gone >= 0 ? 1 - v.gone / 0.45 : 1;
    let top = 4.6;
    let tower = false;
    const list = ctx.sim.state.towers;
    for (let i = 0; i < list.length; i++) if (list[i].id === z.towerId) {
      v.pos.set(list[i].x, list[i].y, list[i].z);
      tower = true;
      if (ctx.query.towers.anchor(z.towerId, 'fx_main', this.a)) top = Math.max(3.8, Math.min(8, this.a.y - list[i].y + 1.8));
      break;
    }
    if (!tower && v.gone < 0) v.gone = 0;
    if (!warn && !v.started) {
      v.started = true;
      ctx.vfx.burst('jam_pulse', this.a.set(v.pos.x, v.pos.y + 1.2, v.pos.z), { scale: 0.55, color: '#ff2f9a' });
      ctx.audio.sfx('jam_pulse', { pos: v.pos });
    }
    if (v.shell) {
      v.shell.mesh.position.set(v.pos.x, v.pos.y + 0.02, v.pos.z);
      const r = 2.15 * (warn ? 1.6 - 0.6 * smoothstep(0, 1, p) : 1 + 0.35 * (1 - out));
      v.shell.mesh.scale.set(r, top, r);
      v.shell.mesh.rotation.y = -f.time * (warn ? 2.4 : 0.5);
      v.shell.u.uHeight.value = top;
      v.shell.u.uRadius.value = r;
      v.shell.u.uCol.value.copy(COL.magenta);
      v.shell.u.uAppear.value = warn ? 0.04 + 0.9 * p : damp(v.shell.u.uAppear.value, 1, 10, f.gameDt);
      v.shell.u.uK.value = (warn ? 0.7 + 0.5 * p : 1.15 + 2 * Math.exp(-v.t * 5)) * out * (0.9 + 0.1 * Math.sin(f.time * 23));
    }
    marks.disc(MARK.sigil, v.pos.x, v.pos.y, v.pos.z, warn ? 4.6 - 1.4 * p : 3.2, COL.magenta, 1.7 * out, p, 0, v.seed);
    this.a.set(v.pos.x, v.pos.y + top + 0.25 + 0.1 * Math.sin(f.time * 3), v.pos.z);
    glow.add(GLOW.star, this.a, 1.7, COL.magenta, 1.3 * out * p, 12, 0.4);
    v.tick -= f.gameDt;
    if (!warn && v.tick <= 0 && v.gone < 0) {
      v.tick = 0.3;
      const a = f.time * 71;
      this.b.set(v.pos.x + Math.cos(a) * 1.9, v.pos.y + 0.3 + (top - 1) * Math.abs(Math.sin(a * 0.37)), v.pos.z + Math.sin(a) * 1.9);
      ctx.vfx.lightning(this.a, this.b, { color: '#ff4fb4', width: 0.045, branches: 1, duration: 0.2 });
    }
    return true;
  }

  resync(): void {
    for (const v of this.views) this.close(v);
    this.views.length = 0;
  }

  dispose(): void {
    this.resync();
    for (const c of this.clouds) c.dispose();
    for (const k of Object.keys(this.shells) as ShellKind[]) for (const s of this.shells[k]) s.dispose();
    for (const p of this.pillars) p.dispose();
    this.rubble.geometry.dispose();
    this.rubble.removeFromParent();
    this.rubble.dispose();
  }
}
