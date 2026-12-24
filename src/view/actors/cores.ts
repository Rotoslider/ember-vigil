/** Ember cores: pose per CoreState, halo + ground glow, looping FX, tow / carry tethers, loss animation. */
import * as THREE from 'three';
import type { FxHandle, SfxLoopHandle } from '../../core/engine';
import { clamp01, damp, smoothstep } from '../../core/util';
import type { CoreState, SimEvent } from '../../sim';
import { SAFE_COLORS } from '../shared/palette';
import type { FrameInfo } from '../types';
import { COL, type ActorShared } from './common';
import { GLOW, MARK } from './fxGlow';
import type { RigBatch } from './rig';

type LoopMode = 'none' | 'home' | 'loose' | 'trail' | 'rush';
const LOST_TIME = 1.15;
/** Colour-blind mode: the light around a core says its state by itself (orange = taken, white = loose, blue = lost). */
const SAFE = { carried: new THREE.Color(SAFE_COLORS.core.carried), adrift: new THREE.Color(SAFE_COLORS.core.adrift).multiplyScalar(0.42), lost: new THREE.Color(SAFE_COLORS.hull.shield) };
/** Seconds between alarm heartbeats of a dropped core. */
const BEAT = 0.72;

interface CoreView {
  id: number;
  pos: THREE.Vector3;
  /** Smoothly decaying difference between where the core was drawn and where its state puts it. */
  off: THREE.Vector3;
  mode: LoopMode;
  key: string;
  idle: FxHandle | null;
  trail: FxHandle | null;
  hum: SfxLoopHandle | null;
  scale: number;
  spin: number;
  seed: number;
  /** Seconds in the current state (game time). */
  t: number;
  sparkT: number;
  drawn: boolean;
  lostT: number;
  exit: THREE.Vector3;
  /** Sim tick last sampled, position then, and position one tick earlier. */
  tick: number;
  cur: THREE.Vector3;
  prev: THREE.Vector3;
}

export class CoreActors {
  private views = new Map<number, CoreView>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private s = new THREE.Vector3();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private col = new THREE.Color();
  private hearthHum: SfxLoopHandle | null = null;

  constructor(private sh: ActorShared, private rig: RigBatch) {}

  position(id: number, out: THREE.Vector3): boolean {
    const v = this.views.get(id);
    if (!v || !v.drawn) return false;
    out.copy(v.pos);
    return true;
  }

  private slot(c: CoreState, out: THREE.Vector3): THREE.Vector3 {
    const slots = this.sh.ctx.world.anchors.coreSlots;
    return slots.length ? out.copy(slots[c.slot % slots.length]) : out.set(c.homeX, c.homeY, c.homeZ);
  }

  private view(c: CoreState): CoreView {
    let v = this.views.get(c.id);
    if (!v) {
      v = {
        id: c.id, pos: new THREE.Vector3(), off: new THREE.Vector3(), mode: 'none', key: '', idle: null, trail: null, hum: null,
        scale: 1, spin: c.id * 3.7, seed: (c.id * 0.618) % 1, t: 0, sparkT: 0, drawn: false, lostT: -1, exit: new THREE.Vector3(),
        tick: -1, cur: new THREE.Vector3(), prev: new THREE.Vector3(),
      };
      this.views.set(c.id, v);
    }
    return v;
  }

  onEvents(events: readonly SimEvent[]): void {
    const { vfx, audio, world } = this.sh.ctx;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'coreGrabbed': {
          const p = this.at(ev.coreId, ev);
          vfx.burst('core_grab', p);
          audio.sfx('core_grab', { pos: p });
          break;
        }
        case 'coreDropped': {
          const p = this.at(ev.coreId, ev);
          vfx.burst('core_drop', p);
          audio.sfx('core_drop', { pos: p });
          break;
        }
        case 'coreReturning': {
          const p = this.at(ev.coreId, ev);
          vfx.burst('ember_spark', p);
          this.a.set(p.x, world.heightAt(p.x, p.z) + 0.05, p.z);
          vfx.shockwave(this.a, 2.6, { color: '#ffb050', duration: 0.5, distortion: 0.25 });
          break;
        }
        case 'coreTowed': {
          const p = this.at(ev.coreId, ev);
          vfx.burst('ember_spark', p, { color: '#6dff8a' });
          audio.sfx('hit_energy', { pos: p, gain: 0.5, pitch: 0.6 });
          break;
        }
        case 'coreReturned': {
          const slots = world.anchors.coreSlots;
          const p = slots.length ? slots[ev.slot % slots.length] : world.anchors.hearth;
          vfx.burst('core_return', p);
          audio.sfx('core_return', { pos: p });
          break;
        }
        case 'coreLost': {
          const v = this.views.get(ev.coreId);
          if (!v) break;
          const exit = world.anchors.exits[ev.exitId];
          v.exit.copy(exit ?? this.a.set(ev.x, ev.y, ev.z));
          v.exit.y += 2.2;
          v.lostT = 0;
          audio.sfx('core_lost', { pos: v.exit });
          break;
        }
        default: break;
      }
    }
  }

  /** Where the core is drawn right now (falls back to the event position). */
  private at(id: number, ev: { x: number; y: number; z: number }): THREE.Vector3 {
    const v = this.views.get(id);
    return v?.drawn ? this.b.copy(v.pos) : this.b.set(ev.x, ev.y, ev.z);
  }

  update(f: FrameInfo): void {
    const cores = this.sh.ctx.sim.state.cores;
    this.rig.begin();
    let home = 0;
    for (let i = 0; i < cores.length; i++) {
      const c = cores[i];
      if (c.state === 'home') home++;
      if (c.state === 'lost') this.updateLost(this.view(c), f);
      else this.updateCore(c, this.view(c), f);
    }
    this.rig.end();
    const audio = this.sh.ctx.audio;
    if (home && !this.hearthHum) this.hearthHum = audio.loop('core_hum', { pos: this.sh.ctx.world.anchors.hearth, gain: 0.5 });
    if (!home && this.hearthHum) { this.hearthHum.stop(1.5); this.hearthHum = null; }
  }

  /**
   * The sim does not maintain CoreState.px/py/pz, so derive the previous tick's position here
   * (several ticks can pass between frames at high game speed).
   */
  private sample(c: CoreState, v: CoreView): void {
    const tick = this.sh.ctx.sim.state.tick, n = tick - v.tick;
    if (n === 0) return;
    this.s.set(c.x, c.y, c.z);
    if (v.tick < 0 || n < 0 || this.s.distanceToSquared(v.cur) > 64) v.prev.copy(this.s);
    else v.prev.copy(this.s).lerp(v.cur, 1 / n);
    v.cur.copy(this.s);
    v.tick = tick;
  }

  private updateCore(c: CoreState, v: CoreView, f: FrameInfo): void {
    this.sample(c, v);
    const { ctx, glow, marks } = this.sh;
    const gdt = f.gameDt;
    const target = this.a;
    const loose = c.state !== 'home';
    let decay = 5, glowGain = 1, spinRate = 1, wantScale = 1.3;
    let fit = 1; // how small the carrier is: the core and its light must not swallow it
    const bob = Math.sin(f.time * 1.7 + v.seed * 6.28) * 0.07;

    switch (c.state) {
      case 'home':
        this.slot(c, target);
        target.y += 0.12 + bob;
        decay = 3.2; wantScale = 0.92;
        break;
      case 'carried':
        if (!ctx.query.enemies.anchor(c.carrierId, 'core_anchor', target, c.carryIdx)) target.lerpVectors(v.prev, v.cur, f.alpha);
        fit = Math.min(1, ctx.query.enemies.carryScale?.(c.carrierId) ?? 1);
        decay = 8; wantScale = 1.05 * (ctx.query.enemies.carryScale?.(c.carrierId) ?? 1); spinRate = 2.2; glowGain = 1.15;
        break;
      case 'dropped':
        target.lerpVectors(v.prev, v.cur, f.alpha);
        target.y += bob * 1.6;
        break;
      case 'towed':
        target.lerpVectors(v.prev, v.cur, f.alpha);
        target.y += bob * 0.7;
        spinRate = 1.8;
        break;
      default:
        target.lerpVectors(v.prev, v.cur, f.alpha);
        target.y += bob * 1.4;
        spinRate = c.rushing ? 5 : 1.9;
    }

    // state change → keep drawing from where it was and ease into the new pose
    const key = c.state === 'carried' ? `c${c.carrierId}` : c.state;
    if (key !== v.key) {
      if (v.drawn) v.off.copy(v.pos).sub(target);
      if (v.off.lengthSq() > 400) v.off.set(0, 0, 0);
      v.key = key;
      v.t = 0;
      v.sparkT = 0.15;
    }
    v.t += gdt;
    v.off.multiplyScalar(Math.exp(-decay * gdt));
    v.pos.copy(target).add(v.off);
    v.drawn = true;
    v.lostT = -1;
    v.scale = damp(v.scale, wantScale, 5, gdt);
    v.spin += gdt * spinRate;

    const beat = (v.t / BEAT) % 1;
    const pulse = c.state === 'dropped' ? Math.exp(-beat * 4.5) : 0;
    if (c.state === 'dropped') glowGain = 0.75 + 1.7 * pulse;
    this.syncLoops(v, c.state === 'home' ? 'home' : c.rushing ? 'rush' : c.state === 'returning' || c.state === 'towed' ? 'trail' : 'loose');
    v.idle?.setPosition?.(v.pos);
    v.trail?.setPosition?.(v.pos);
    v.hum?.setPosition(v.pos);
    if (c.state === 'dropped') v.idle?.setIntensity?.(0.35 + 0.7 * pulse);
    else if (c.state === 'carried') v.idle?.setIntensity?.(0.3 * fit); // let the carrier stay readable

    // halo: visible from any zoom; loose cores keep a much larger minimum size and shine through cover
    const safe = ctx.settings.colorblind;
    this.col.copy(safe && loose ? (c.state === 'carried' ? SAFE.carried : SAFE.adrift) : COL.ember);
    const pool = safe ? this.col : COL.ember;
    if (!safe && c.state === 'dropped') this.col.lerp(COL.alarm, 0.55 + 0.4 * pulse);
    else if (!safe && c.state === 'carried') this.col.lerp(COL.magenta, 0.12 + 0.12 * Math.sin(f.time * 7));
    if (loose) {
      const urgent = c.state === 'dropped' ? 1 + pulse * 0.6 : 1;
      glow.add(GLOW.halo, v.pos, (c.state === 'carried' ? 1.2 + 1.4 * fit : 3.6) * urgent, this.col, (c.state === 'carried' ? 0.75 + 0.65 * fit : 1.4) * urgent, 30, 0.45, v.seed);
      glow.add(GLOW.star, v.pos, 2.3 * urgent * fit, COL.emberHot, c.rushing ? 1.5 : 0.7 * fit, 20, 0.2, v.seed);
      const gy = ctx.world.heightAt(v.pos.x, v.pos.z);
      const near = clamp01(1.4 - (v.pos.y - gy) / 6);
      if (c.state === 'dropped') {
        marks.disc(MARK.alarm, v.pos.x, gy, v.pos.z, 4.4, this.col, 1.7, beat);
        glow.add(GLOW.ring, v.pos, 0.9 + beat * 1.9, this.col, (1 - beat) * 0.9, 18 + beat * 26, 0.6);
      } else {
        marks.disc(MARK.glow, v.pos.x, gy, v.pos.z, c.rushing ? 6 : 4.6, pool, (c.state === 'carried' ? 0.7 : 1.2) * near);
        if (c.state !== 'carried') marks.disc(MARK.ring, v.pos.x, gy, v.pos.z, 1.25 + 0.12 * Math.sin(f.time * 4), pool, 1.1, 0.05);
      }
    } else {
      glow.add(GLOW.halo, v.pos, 1.7, COL.ember, 0.62 + 0.1 * Math.sin(f.time * 2.3 + v.seed * 9), 7, 0, v.seed);
    }

    if (c.state === 'carried' && gdt > 0) {
      v.sparkT -= gdt;
      if (v.sparkT <= 0 && ctx.query.enemies.anchor(c.carrierId, 'hit_center', this.b)) {
        v.sparkT = 0.22 + 0.3 * Math.abs(Math.sin(v.spin * 12.9));
        // the carrier's crystals lash at the core: a short bolt, no flash light
        ctx.vfx.lightning(this.b, v.pos, { color: '#ff4fc0', width: 0.035, branches: 1, duration: 0.2 });
      }
    }

    this.e.set(Math.sin(f.time * 0.9 + v.seed * 5) * 0.22, v.seed * 6.28, Math.cos(f.time * 0.7 + v.seed * 3) * 0.22);
    this.push(v.pos, v.scale, v.spin, glowGain);
  }

  private updateLost(v: CoreView, f: FrameInfo): void {
    if (v.mode !== 'none') this.syncLoops(v, 'none');
    v.key = 'lost';
    if (v.lostT < 0 || !v.drawn) { v.drawn = false; return; }
    const before = v.lostT;
    v.lostT += f.gameDt;
    const k = v.lostT / LOST_TIME;
    if (k >= 1) { v.drawn = false; v.lostT = -1; return; }
    // core_lost implodes for 0.4 s before its flash; line the flash up with the core reaching the centre
    if (before < LOST_TIME - 0.45 && v.lostT >= LOST_TIME - 0.45) this.sh.ctx.vfx.burst('core_lost', v.exit);
    // spiral down the throat of the portal
    const pull = k * k;
    v.off.copy(v.pos).lerp(v.exit, clamp01(f.gameDt * (1.5 + 14 * pull)));
    const ang = f.time * (6 + 16 * k), r = 0.9 * Math.sin(Math.PI * k) * f.gameDt * 9;
    v.pos.copy(v.off);
    v.pos.x += Math.cos(ang) * r;
    v.pos.y += Math.sin(ang * 0.8) * r * 0.6;
    v.pos.z += Math.sin(ang) * r;
    v.spin += f.gameDt * (3 + 16 * k);
    const end = this.sh.ctx.settings.colorblind ? SAFE.lost : COL.alarm;
    this.col.copy(COL.ember).lerp(end, k);
    const flicker = 0.7 + 0.3 * Math.sin(v.lostT * 70);
    this.sh.glow.add(GLOW.halo, v.pos, 3.4 + 3 * pull, this.col, (1.4 + 2.2 * pull) * flicker, 34, 0.7, v.seed);
    this.sh.glow.add(GLOW.star, v.pos, 2.5 + 5 * pull, COL.emberHot, (0.8 + 2 * pull) * flicker, 26, 0.5, v.seed);
    this.sh.glow.add(GLOW.ring, v.exit, 4.5 * (1 - k) + 0.3, end, 0.9 * smoothstep(0, 0.3, k), 10, 0.5);
    this.e.set(v.spin * 0.6, v.spin * 0.4, 0);
    this.push(v.pos, v.scale * (1 - smoothstep(0.7, 1, k) * 0.9), v.spin, (1.4 + 2 * k) * flicker);
  }

  private push(p: THREE.Vector3, scale: number, spin: number, gain: number): void {
    this.q.setFromEuler(this.e);
    this.m.compose(p, this.q, this.s.setScalar(scale));
    this.rig.push(this.m, spin, gain);
  }

  private syncLoops(v: CoreView, mode: LoopMode): void {
    if (v.mode === mode) return;
    const { vfx, audio } = this.sh.ctx;
    const wasLoose = v.mode !== 'none' && v.mode !== 'home', loose = mode !== 'none' && mode !== 'home';
    if (v.mode === 'home' || !loose || !wasLoose) {
      v.idle?.stop();
      v.idle = mode === 'none' ? null : vfx.loop('core_idle', v.pos, mode === 'home' ? { scale: 0.6 } : { scale: 1 });
      // twelve cores share the Hearth: keep each one's particles and light modest
      v.idle?.setIntensity?.(mode === 'home' ? 0.4 : 0.5);
    }
    v.trail?.stop();
    v.trail = mode === 'trail' ? vfx.loop('core_trail', v.pos, { scale: 1.15 })
      : mode === 'rush' ? vfx.loop('core_trail', v.pos, { scale: 2.1, color: '#ffd890' }) : null;
    if (loose && !v.hum) v.hum = audio.loop('core_hum', { pos: v.pos, gain: 0.8 });
    if (!loose && v.hum) { v.hum.stop(0.4); v.hum = null; }
    v.hum?.setPitch(mode === 'rush' ? 1.5 : mode === 'loose' ? 0.85 : 1.1);
    v.mode = mode;
  }

  /** Drop every transient; poses snap to the sim on the next update. */
  resync(): void {
    for (const v of this.views.values()) this.syncLoops(v, 'none');
    this.views.clear();
  }

  dispose(): void {
    this.resync();
    this.hearthHum?.stop(0.2);
    this.hearthHum = null;
    this.rig.dispose();
  }
}
