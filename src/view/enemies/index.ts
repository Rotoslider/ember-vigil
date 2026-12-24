/**
 * Enemy view system: the Chorus on screen. Owns rigs, instanced batches, per-unit animation, corpses and overlays,
 * and answers position / anchor / pick queries for the other systems. See README.md.
 */
import * as THREE from 'three';
import { ENEMY_KINDS, type EnemyKind } from '../../core/types';
import { clamp, damp } from '../../core/util';
import { ENEMIES, STRATAGEMS } from '../../data';
import type { EnemyState, SimEvent } from '../../sim';
import type { EnemyQuery, FrameInfo, ViewContext, ViewSystem } from '../types';
import { EnemyBatch } from './batch';
import { beginDeath, beginExit, hitUnit, updateCorpse, updateExit, updateStatus } from './life';
import { Overlays } from './overlays';
import { animate, wrapPi, type PoseEnv } from './pose';
import { buildProxy } from './proxy';
import { parseRig, type Rig } from './rig';
import { compileForScene } from '../../render';
import { RigTexture } from './rigTexture';
import { CARRY_SCALE } from './tuning';
import { LIFE, Unit } from './unit';

/** A heavy foot hit the ground. `strength` 0–1 (1 = the Cantor). */
export interface Footfall {
  id: number;
  kind: EnemyKind;
  x: number; y: number; z: number;
  strength: number;
}
export type FootfallListener = (e: Readonly<Footfall>) => void;

export interface EnemyViewQuery extends EnemyQuery {
  /** Subscribe to the steps of large, huge and boss walkers. The event object is reused: copy what you keep. */
  onFootfall(cb: FootfallListener): () => void;
  /** Scale a core should be drawn at while this unit carries it (small carriers have small cradles); 1 for unknown ids. */
  carryScale(id: number): number;
  /** The unit under the pointer (0 = none): its bar always shows, damaged or not. */
  setFocus(id: number): void;
}
export interface EnemySystem extends ViewSystem {
  readonly query: EnemyViewQuery;
  onFootfall(cb: FootfallListener): () => void;
}

/** Initial instance slots per kind by body size (doubles on demand). */
const CAPACITY: Record<string, number> = { small: 64, medium: 32, large: 16, huge: 6, boss: 2 };
const MAX_CORPSES = 90;

interface TemplateStore { template(name: string): Promise<THREE.Object3D> }

class EnemyViewSystem implements EnemySystem {
  private rigs = new Map<EnemyKind, Rig>();
  private batches = new Map<EnemyKind, EnemyBatch>();
  private batchList: EnemyBatch[] = [];
  private units = new Map<number, Unit>();
  private list: Unit[] = [];
  private corpses = 0;
  private overlays: Overlays;
  private tex = new RigTexture(1);
  private root = new THREE.Group();
  private listeners: FootfallListener[] = [];
  private stamp = 0;
  private ready = false;
  private env: PoseEnv;
  private step: Footfall = { id: 0, kind: 'cantor', x: 0, y: 0, z: 0, strength: 0 };
  private ripples = new Map<number, Float32Array>();
  private domeR = new Map<number, number>();
  private focus = 0;
  readonly query: EnemyViewQuery;

  constructor(private ctx: ViewContext) {
    this.root.name = 'enemies';
    ctx.root.add(this.root);
    this.overlays = new Overlays(ctx.engine, ctx.materials, this.root);
    const h = ctx.sim.state.hearth;
    this.env = {
      heightAt: (x, z) => ctx.world.heightAt(x, z),
      hearthX: h.x, hearthZ: h.z,
      footfall: (u, x, y, z, strength) => {
        if (!this.listeners.length || u.hidden || u.spawnT < u.spawnDur * 0.5) return;
        const s = this.step;
        s.id = u.id; s.kind = u.kind; s.x = x; s.y = y; s.z = z; s.strength = strength;
        for (let i = 0; i < this.listeners.length; i++) this.listeners[i](s);
      },
    };
    this.query = {
      position: (id, out) => this.position(id, out),
      anchor: (id, name, out, index) => this.anchor(id, name, out, index ?? 0),
      pick: (ray) => this.pick(ray),
      onFootfall: (cb) => this.onFootfall(cb),
      carryScale: (id) => { const u = this.units.get(id); return u ? (CARRY_SCALE[u.kind] ?? 1) * Math.sqrt(u.baseScale) : 1; },
      setFocus: (id) => { this.focus = id; },
    };
  }

  onFootfall(cb: FootfallListener): () => void {
    this.listeners.push(cb);
    return () => {
      const i = this.listeners.indexOf(cb);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  // ─────────────────────────────────────────── loading
  async init(): Promise<void> {
    const { assets, materials, engine } = this.ctx;
    const store = assets as typeof assets & Partial<TemplateStore>;
    await Promise.all(ENEMY_KINDS.map(async (kind) => {
      const name = ENEMIES[kind].model;
      let model = store.template ? await store.template(name) : await assets.load(name);
      let rig: Rig | null = null;
      const placeholder = model.userData.placeholder === true;
      if (!placeholder) {
        try { rig = parseRig(kind, model, false); } catch (e) { console.warn(`[view/enemies] ${name}: unusable rig, using the stand-in`, e); }
      }
      if (!rig || !rig.nodes.length) {
        model = buildProxy(kind);
        materials.apply(model);
        rig = parseRig(kind, model, true);
      }
      this.rigs.set(kind, rig);
    }));
    for (const kind of ENEMY_KINDS) {
      const batch = new EnemyBatch(this.rigs.get(kind)!, CAPACITY[ENEMIES[kind].size] ?? 16, this.tex);
      this.batches.set(kind, batch);
      this.batchList.push(batch);
      this.root.add(batch.group);
    }
    this.layout();
    // compile every material variant now instead of on the first spawn
    for (const b of this.batchList) b.warm(true);
    await compileForScene(engine, this.root);
    for (const b of this.batchList) b.warm(false);
    this.ready = true;
    this.resync();
  }

  // ─────────────────────────────────────────── units
  private add(e: EnemyState, spawning: boolean): Unit | null {
    const rig = this.rigs.get(e.kind);
    const batch = this.batches.get(e.kind);
    if (!rig || !batch) return null;
    const u = new Unit(e, rig, spawning);
    const { slot, grown } = batch.alloc();
    u.slot = slot;
    if (grown) this.layout();
    this.units.set(e.id, u);
    this.list.push(u);
    return u;
  }

  /** Give every batch its range in the rig texture (all live units rewrite their matrices in the same frame). */
  private layout(): void {
    let n = 0;
    for (const b of this.batchList) n += b.matrices;
    this.tex.ensure(n);
    n = 0;
    for (const b of this.batchList) { b.layout(n); n += b.matrices; }
  }

  private removeAt(i: number): void {
    const u = this.list[i];
    this.batches.get(u.kind)?.free(u.slot);
    if (u.life !== LIFE.ALIVE) this.corpses--;
    this.units.delete(u.id);
    this.ripples.delete(u.id);
    this.domeR.delete(u.id);
    const last = this.list.pop()!;
    if (i < this.list.length) this.list[i] = last;
  }

  resync(): void {
    if (!this.ready) return;
    while (this.list.length) this.removeAt(this.list.length - 1);
    for (const e of this.ctx.sim.state.enemies) if (!e.dead) this.add(e, false);
  }

  onEvents(events: readonly SimEvent[], _frame: FrameInfo): void {
    if (!this.ready) return;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'enemyHit':
          for (let k = 0; k < ev.hits.length; k++) {
            const h = ev.hits[k];
            const u = this.units.get(h.id);
            if (!u || u.life !== LIFE.ALIVE) continue;
            hitUnit(u, h.amount, h.shield);
            if (h.shield > 0) this.rippleAt(u, h.x, h.y, h.z);
          }
          break;
        case 'enemyDeath': {
          const u = this.units.get(ev.id);
          if (!u || u.life !== LIFE.ALIVE) break;
          if (u.hidden || (u.sim && !u.sim.visible) || this.corpses >= MAX_CORPSES) { this.drop(u); break; }
          beginDeath(u, ev.damageType, this.ctx.world.heightAt(u.x, u.z));
          this.corpses++;
          break;
        }
        case 'enemyExit': {
          const u = this.units.get(ev.id);
          if (!u || u.life !== LIFE.ALIVE) break;
          if (u.hidden) { this.drop(u); break; }
          beginExit(u);
          this.corpses++;
          break;
        }
        case 'shieldBreak': {
          const u = this.units.get(ev.id);
          if (u) { u.shieldHit = 1.6; this.rippleAt(u, ev.x, ev.y + 2, ev.z); }
          break;
        }
        case 'bossPhase': {
          const u = this.units.get(ev.id);
          if (u) { u.flash = 1; u.leanVX -= 3.5; u.shieldHit = 1.6; } // rears up as the choir swells
          break;
        }
        case 'jamPulse': {
          const u = this.units.get(ev.id);
          if (u) { u.flash = Math.max(u.flash, 0.45); u.bobV += 2.5; }
          break;
        }
        case 'burrowEmerge': {
          const u = this.units.get(ev.id);
          if (u) u.bobV += 5;
          break;
        }
        default:
          break;
      }
    }
  }

  private drop(u: Unit): void {
    const i = this.list.indexOf(u);
    if (i >= 0) this.removeAt(i);
  }

  /** Start a ripple on the unit's own bubble and on every dome that covers the point. */
  private rippleAt(u: Unit, x: number, y: number, z: number): void {
    this.pushRipple(u, x, y, z);
    for (const [id, r] of this.domeR) {
      const d = this.units.get(id);
      if (!d || d === u) continue;
      const dx = x - d.x, dz = z - d.z;
      if (dx * dx + dz * dz <= r * r) this.pushRipple(d, x, y + r * 0.5, z);
    }
  }
  private pushRipple(u: Unit, x: number, y: number, z: number): void {
    let a = this.ripples.get(u.id);
    if (!a) { a = new Float32Array(8); a[3] = a[7] = 9; this.ripples.set(u.id, a); }
    const o = a[3] > a[7] ? 0 : 4;
    if (Math.min(a[3], a[7]) < 0.12) return;
    let dx = x - u.x + Math.sin(u.clock * 91) * 0.4, dy = Math.max(0.3, y - u.y), dz = z - u.z + Math.cos(u.clock * 77) * 0.4;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l; dy /= l; dz /= l;
    a[o] = dx; a[o + 1] = dy; a[o + 2] = dz; a[o + 3] = 0;
  }

  // ─────────────────────────────────────────── frame
  update(frame: FrameInfo): void {
    if (!this.ready) return;
    const dt = Math.min(frame.gameDt, 0.25);
    const stamp = ++this.stamp;
    const enemies = this.ctx.sim.state.enemies;
    this.overlays.setColorblind(this.ctx.settings.colorblind);
    this.overlays.begin(frame.paused ? 0 : frame.dt * Math.min(2, Math.max(1, frame.speed)), frame.dt);

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.dead) continue;
      let u = this.units.get(e.id) ?? null;
      if (!u) u = this.add(e, true);
      if (!u || u.life !== LIFE.ALIVE) continue;
      u.stamp = stamp;
      u.sim = e;
      this.follow(u, e, frame.alpha, dt);
    }

    for (let i = this.list.length - 1; i >= 0; i--) {
      const u = this.list[i];
      if (u.life === LIFE.ALIVE) {
        if (u.stamp !== stamp) { this.removeAt(i); continue; } // left the sim without an event
        updateStatus(u, dt, frame.dt);
        animate(u, dt, this.env); // hidden units too: their anchors must stay valid
        this.decorate(u, dt);
      } else if (u.life === LIFE.DYING) {
        if (updateCorpse(u, dt, frame.dt, this.ctx.world.heightAt(u.x, u.z))) { this.removeAt(i); continue; }
        animate(u, dt, this.env);
        this.collapseDome(u);
      } else {
        if (updateExit(u, dt)) { this.removeAt(i); continue; }
        animate(u, dt, this.env);
      }
      this.batches.get(u.kind)!.write(u);
    }
    let any = false;
    for (let i = 0; i < this.batchList.length; i++) any = this.batchList[i].commit() || any;
    if (any) this.tex.upload();
    this.overlays.end();
  }

  /** Interpolate the sim transform and derive smooth velocity, turn rate and climb. */
  private follow(u: Unit, e: EnemyState, alpha: number, dt: number): void {
    const x = e.px + (e.x - e.px) * alpha, y = e.py + (e.y - e.py) * alpha, z = e.pz + (e.z - e.pz) * alpha;
    if (dt <= 0) { u.x = x; u.y = y; u.z = z; return; }
    const rx = (x - u.x) / dt, ry = (y - u.y) / dt, rz = (z - u.z) / dt;
    if (rx * rx + rz * rz > 45 * 45) {
      u.x = x; u.y = y; u.z = z;
      u.vx = u.vy = u.vz = u.speed = 0;
      u.yaw = e.heading;
      u.settle();
      return;
    }
    u.x = x; u.y = y; u.z = z;
    u.vx = damp(u.vx, rx, 14, dt);
    u.vy = damp(u.vy, ry, 6, dt);
    u.vz = damp(u.vz, rz, 14, dt);
    u.speed = Math.sqrt(u.vx * u.vx + u.vz * u.vz);
    const turn = wrapPi(e.heading - u.yaw) * (1 - Math.exp(-u.tune.agility * dt));
    u.yaw = wrapPi(u.yaw + turn);
    u.yawRate = damp(u.yawRate, clamp(turn / dt, -4, 4), 5, dt);
  }

  /** Bars, domes, bubbles, sigils and mounds of a live unit. */
  private decorate(u: Unit, dt: number): void {
    const e = u.sim!;
    const O = this.overlays;
    const rip = this.ripples.get(u.id) ?? null;
    if (rip) { rip[3] += dt; rip[7] += dt; }

    // projected shields
    let r = 0;
    let kind: 0 | 1 = 0;
    const ab = ENEMIES[u.kind].abilities;
    for (let k = 0; k < ab.length; k++) { const a = ab[k]; if (a.type === 'shieldAura') r = a.radius; }
    if (e.escort > 0) { r = Math.max(r, STRATAGEMS.shield_escort.params.radius ?? 8); kind = 1; }
    if (r > 0 && !e.burrowed && !u.hidden) {
      const cur = damp(this.domeR.get(u.id) ?? 0.5, r, 3.5, dt);
      this.domeR.set(u.id, cur);
      const stutter = e.shock > 0 ? 0.35 + 0.65 * Math.abs(Math.sin(u.clock * 160 + u.spin * 40)) : 1;
      const ending = kind === 1 ? clamp(e.escort / 1.5, 0, 1) : 1;
      O.dome(u.x, u.y, u.z, cur, (1 - u.cloak) * stutter * ending * clamp(cur / r, 0, 1), kind, u.seed, rip);
    } else if (this.domeR.has(u.id)) this.domeR.delete(u.id);

    if (u.hidden) return;
    // a skin-tight bubble answers hits on any shield
    if (u.shieldHit > 0.03 && !e.burrowed) {
      const c = u.rig.bounds;
      const rad = 0.62 * Math.max(u.rig.length * 0.8, u.rig.height, u.rig.width * 0.8) * u.scale;
      O.dome(u.x, u.y + ((c.min.y + c.max.y) * 0.5 + u.tune.hover) * u.scale, u.z, rad, clamp(u.shieldHit, 0, 1), 2, u.seed, rip);
    }
    const top = (u.rig.bounds.max.y + u.tune.hover) * u.scale;
    const focused = u.id === this.focus && !e.burrowed;
    if (u.barAlpha > 0.02 || focused) {
      const def = ENEMIES[u.kind];
      let seg = 0;
      for (let k = 0; k < ab.length; k++) { const a = ab[k]; if (a.type === 'bossPhases') seg = a.phases + 1; }
      if (u.boss && seg === 0) seg = 1;
      const w = u.boss ? 6.5 : clamp(def.radius * 1.5, 1.05, 3.2) * (u.elite ? 1.15 : 1);
      O.bar(u, u.x, u.y + top + (u.boss ? 0.9 : 0.3), u.z, w, clamp(e.hp / (e.maxHp || 1), 0, 1), e.maxShield > 0 ? clamp(e.shield / e.maxShield, 0, 1) : 0,
        u.hpLag, (focused ? 1 : u.barAlpha) * (1 - u.cloak * 0.5), u.elite, seg, e.maxShield > 0, def.size === 'small' && !u.elite, u.elite || u.boss || focused,
        e.shock > 0 ? 2 : e.healRate > 0 && e.hp < e.maxHp ? 3 : e.slow > 0.02 ? 1 : 0);
    }
    if ((u.elite || u.boss) && u.burrowK < 0.5) {
      const alpha = (1 - u.cloak) * clamp(u.spawnT / u.spawnDur, 0, 1);
      O.sigil(u.x, u.fly ? u.y - 0.4 * u.radius : u.y + 0.06, u.z, u.radius * (u.boss ? 1.5 : 1.9), alpha * (u.boss ? 0.75 : 1), u.boss ? 1 : 0, u.seed);
    }
    if (u.burrowK > 0.03) {
      const heave = 0.85 + 0.15 * Math.sin(u.clock * 9 + u.seed * 20);
      O.mound(u.x, u.y - 0.05, u.z, u.yaw + Math.sin(u.dist * 1.7) * 0.12, u.radius * 0.95, u.burrowK * heave * 0.55);
    }
  }

  /** The projector died: its dome blows outward and fades. */
  private collapseDome(u: Unit): void {
    const r = this.domeR.get(u.id);
    if (!r) return;
    const k = u.lifeT / 0.45;
    if (k >= 1) { this.domeR.delete(u.id); return; }
    const rip = this.ripples.get(u.id) ?? null;
    this.overlays.dome(u.x, u.y, u.z, r * (1 + 0.12 * k), (1 - k) * (1 - k) * 1.8, 0, u.seed, rip);
  }

  // ─────────────────────────────────────────── queries
  private position(id: number, out: THREE.Vector3): boolean {
    const u = this.units.get(id);
    if (!u) return false;
    out.set(u.x, u.y, u.z);
    return true;
  }

  private anchor(id: number, name: 'hit_center' | 'core_anchor' | 'fx_main', out: THREE.Vector3, index: number): boolean {
    const u = this.units.get(id);
    if (!u) return false;
    const rig = u.rig;
    const cores = rig.coreAnchors;
    let node = name === 'hit_center' ? rig.hitCenter : name === 'fx_main' ? rig.fxMain : cores.length ? cores[index % cores.length] : -1;
    if (node < 0 && name === 'fx_main') node = rig.hitCenter;
    const o = node * 16;
    if (node < 0 || u.world[o + 15] === 0) { // no such empty, or not posed yet
      out.set(u.x, u.y + rig.height * u.scale * (name === 'core_anchor' ? 1.05 : 0.5) + u.tune.hover, u.z);
      return true;
    }
    out.set(u.world[o + 12], u.world[o + 13], u.world[o + 14]);
    if (name === 'core_anchor' && index >= cores.length) out.y += 0.8 * Math.floor(index / cores.length); // stack extras
    return true;
  }

  private tmp = new THREE.Vector3();
  private pick(ray: THREE.Ray): number {
    let best = 0, bestT = Infinity;
    for (let i = 0; i < this.list.length; i++) {
      const u = this.list[i];
      if (u.life !== LIFE.ALIVE || u.hidden || u.burrowK > 0.5) continue;
      this.anchor(u.id, 'hit_center', this.tmp, 0);
      const r = Math.max(0.8, u.radius * 1.15);
      if (ray.distanceSqToPoint(this.tmp) > r * r) continue;
      const t = this.tmp.sub(ray.origin).dot(ray.direction);
      if (t > 0 && t < bestT) { bestT = t; best = u.id; }
    }
    return best;
  }

  dispose(): void {
    for (const b of this.batchList) b.dispose();
    this.overlays.dispose();
    this.tex.dispose();
    this.units.clear();
    this.list.length = 0;
    this.listeners.length = 0;
    this.root.removeFromParent();
    this.ready = false;
  }
}

/** Create the enemy view system (see src/view/types.ts for the contract). */
export function createEnemySystem(ctx: ViewContext): EnemySystem {
  return new EnemyViewSystem(ctx);
}
