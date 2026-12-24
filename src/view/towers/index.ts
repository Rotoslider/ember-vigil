/** Tower view system: instanced towers, life cycle, aiming, weapons and the TowerQuery. See README.md. */
import * as THREE from 'three';
import { CELL, TOWER_KINDS, type TowerKind } from '../../core/types';
import { clamp01, smoothstep } from '../../core/util';
import { TOWERS } from '../../data';
import type { SimEvent, TowerState } from '../../sim';
import type { FrameInfo, TowerQuery, ViewContext, ViewSystem } from '../types';
import { compileForScene } from '../../render';
import { RigTexture } from '../shared/rigTexture';
import { ModelBatch, warmupGroup } from './batch';
import { Casings } from './casings';
import { Holograms, Orbs, Rings } from './holo';
import { parseRig, type RigModel } from './rig';
import { createStandin } from './standin';
import { TowerView, type AnimEnv } from './view';
import { Weapons } from './weapons';

const PICK_RADIUS = 1.65;

export function createTowerSystem(ctx: ViewContext): ViewSystem & { query: TowerQuery } {
  const group = new THREE.Group();
  group.name = 'towers';
  ctx.root.add(group);

  const models = new Map<string, RigModel>();
  const batches = new Map<RigModel, ModelBatch>();
  const tex = new RigTexture(256, true);
  const views = new Map<number, TowerView>();
  const dying: TowerView[] = [];
  const holos = new Holograms(group);
  const rings = new Rings(group);
  const orbs = new Orbs(group);
  const casings = new Casings(group, ctx.materials);
  const weapons = new Weapons(ctx, casings, orbs);
  const occupied = new Set<number>();
  const env: AnimEnv = { dt: 0, time: 0, power: 1, enemies: ctx.query.enemies };
  const tmp = new THREE.Vector3();
  const cellKey = (cx: number, cz: number): number => cz * 1024 + cx;
  let ready = false;
  let stamp = 0;

  const key = (kind: TowerKind, mark: number): string => `${kind}${mark}`;

  async function loadModel(kind: TowerKind, mark: number): Promise<void> {
    const name = `${TOWERS[kind].model}_mk${mark + 1}`;
    let root = await ctx.assets.load(name);
    const missing = !ctx.assets.has(name);
    if (missing) root = createStandin(kind, mark, name);
    ctx.materials.apply(root, { signatureColor: TOWERS[kind].color });
    models.set(key(kind, mark), parseRig(root, kind, mark, missing));
  }

  function batchOf(model: RigModel): ModelBatch {
    let b = batches.get(model);
    if (!b) { b = new ModelBatch(model, group, tex, layout); batches.set(model, b); }
    return b;
  }

  /** Give every batch its range of the rig texture (after one of them grew). */
  function layout(): void {
    let n = 0;
    for (const b of batches.values()) n += b.matrices;
    tex.ensure(n);
    n = 0;
    for (const b of batches.values()) { b.layout(n); n += b.matrices; }
  }

  function setOccupied(cx: number, cz: number, on: boolean): void {
    const k = cellKey(cx, cz);
    if (occupied.has(k) === on) return;
    if (on) occupied.add(k); else occupied.delete(k);
    ctx.world.setCellOccupied(cx, cz, on);
  }

  function create(t: TowerState): TowerView {
    const model = models.get(key(t.kind, t.level))!;
    const y = ctx.world.cellToWorld(t.cx, t.cz).y;
    const v = new TowerView({ id: t.id }, t, y, model, batchOf(model));
    if (t.state === 'building') v.dissolve = 1;
    views.set(t.id, v);
    cells.set(t.id, cellKey(t.cx, t.cz));
    setOccupied(t.cx, t.cz, true);
    return v;
  }
  const cells = new Map<number, number>();

  /** Make the views match sim.state.towers (new, upgraded, gone). */
  function reconcile(): void {
    if (!ready) return;
    stamp++;
    const ts = ctx.sim.state.towers;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      const v = views.get(t.id) ?? create(t);
      v.stamp = stamp;
      if (v.model.mark !== t.level) {
        weapons.stop(v);
        const m = models.get(key(t.kind, t.level))!;
        v.setModel(m, batchOf(m));
      }
    }
    if (views.size === ts.length) return;
    for (const [id, v] of views) {
      if (v.stamp === stamp) continue;
      weapons.stop(v);
      views.delete(id);
      const c = cells.get(id) ?? 0;
      cells.delete(id);
      let reused = false;
      for (let i = 0; i < ts.length; i++) if (cellKey(ts[i].cx, ts[i].cz) === c) reused = true;
      if (!reused) setOccupied(c % 1024, Math.floor(c / 1024), false);
      v.dying = 0;
      dying.push(v);
    }
  }

  const query: TowerQuery = {
    muzzle(id, index, out) { const v = views.get(id); if (!v) return false; v.muzzle(index, out); return true; },
    anchor(id, name, out) { const v = views.get(id); if (!v) return false; v.anchor(name, out); return true; },
    pick(ray) {
      let best = 0, bestT = Infinity;
      for (const v of views.values()) {
        const t = rayCylinder(ray, v.x, v.y, v.z, PICK_RADIUS, Math.max(2, v.model.height));
        if (t < bestT) { bestT = t; best = v.id; }
      }
      return best;
    },
  };

  function clearAll(): void {
    for (const v of views.values()) weapons.stop(v, 0.05);
    for (const b of batches.values()) for (const m of b.members.slice()) b.remove(m);
    views.clear(); cells.clear(); dying.length = 0;
    weapons.reset(); casings.clear();
  }

  return {
    query,
    async init() {
      const jobs: Promise<void>[] = [];
      for (const kind of TOWER_KINDS) for (let m = 0; m < 3; m++) jobs.push(loadModel(kind, m));
      await Promise.all(jobs);
      const warm = warmupGroup(models.values(), tex);
      group.add(warm);
      await compileForScene(ctx.engine, group);
      group.remove(warm);
      for (const m of warm.children) (m as THREE.InstancedMesh).geometry.dispose();
      ready = true;
      reconcile();
    },

    onEvents(events: readonly SimEvent[], frame: FrameInfo) {
      if (!ready) return;
      reconcile();
      env.enemies = ctx.query.enemies;
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        switch (e.type) {
          case 'towerBuilt': {
            const v = views.get(e.id);
            if (!v) break;
            tmp.set(v.x, v.y + 0.05, v.z);
            // particles stand still during a pause: the flash on the pad would outshine the hologram until it ends
            if (!frame.paused) ctx.vfx.burst('build_start', tmp, { color: TOWERS[e.kind].color });
            ctx.audio.sfx('build_place', { pos: tmp });
            break;
          }
          case 'towerUpgraded': {
            const v = views.get(e.id);
            if (!v) break;
            weapons.stop(v, 0.3);
            tmp.set(v.x, v.y + 0.05, v.z);
            ctx.vfx.burst('build_start', tmp, { color: TOWERS[e.kind].color });
            ctx.audio.sfx('build_place', { pos: tmp, pitch: 1.15 });
            break;
          }
          case 'towerReady': {
            const v = views.get(e.id);
            if (!v) break;
            v.celebrate();
            tmp.set(v.x, v.y + 0.05, v.z);
            ctx.vfx.burst(e.level > 0 ? 'upgrade_complete' : 'build_complete', tmp, { color: TOWERS[e.kind].color });
            ctx.audio.sfx(e.level > 0 ? 'upgrade_done' : 'build_done', { pos: tmp });
            break;
          }
          case 'towerSold':
            tmp.set(e.x, ctx.world.cellToWorld(e.cx, e.cz).y + 0.05, e.z);
            // likewise, sparks would hang over the empty pad
            if (!frame.paused) ctx.vfx.burst('sell_poof', tmp, { color: TOWERS[e.kind].color });
            ctx.audio.sfx('sell', { pos: tmp });
            break;
          case 'towerJammed': { const v = views.get(e.id); if (v) weapons.jammed(v); break; }
          case 'towerFire': { const v = views.get(e.id); if (v) weapons.fire(v, e); break; }
          case 'chainLightning': { const v = views.get(e.id); if (v) weapons.chain(v, e); break; }
          case 'pulse': { const v = views.get(e.id); if (v) weapons.pulse(v, e); break; }
          case 'droneLaunch': { const v = views.get(e.towerId); if (v) weapons.droneLaunch(v, e); break; }
          case 'enemyDeath': if (e.towerKind === 'rail') weapons.railKill(e); break;
          default: break;
        }
      }
    },

    update(frame: FrameInfo) {
      if (!ready) return;
      reconcile();
      env.dt = Math.min(frame.gameDt, 0.25);
      env.time = frame.time;
      env.power = ctx.materials.uniforms.powerLevel.value;
      env.enemies = ctx.query.enemies;
      holos.begin(ctx.engine.elapsed); rings.begin(); orbs.begin();
      weapons.begin(frame);

      const ts = ctx.sim.state.towers;
      for (let i = 0; i < ts.length; i++) {
        const t = ts[i], v = views.get(t.id);
        if (!v) continue;
        v.update(t, env);
        weapons.update(v, t, frame);
        v.plan = clamp01(v.plan + (frame.paused ? 4 : -4) * frame.dt);
        if (t.state === 'building' || t.state === 'upgrading') scaffold(v, t);
      }
      for (let i = dying.length - 1; i >= 0; i--) {
        const v = dying[i];
        if (!v.updateDying(frame.dt, frame.time)) { v.batch.remove(v); dying.splice(i, 1); }
      }
      let any = false;
      for (const b of batches.values()) if (b.commit()) any = true;
      if (any) tex.upload();
      holos.end(); rings.end(); orbs.end();
      casings.update(env.dt);
    },

    resync() {
      if (!ready) return;
      clearAll();
      const ts = ctx.sim.state.towers;
      for (const k of [...occupied]) {
        let still = false;
        for (let i = 0; i < ts.length; i++) if (cellKey(ts[i].cx, ts[i].cz) === k) { still = true; break; }
        if (!still) setOccupied(k % 1024, Math.floor(k / 1024), false);
      }
      reconcile();
    },

    dispose() {
      clearAll();
      for (const b of batches.values()) b.dispose();
      batches.clear();
      tex.dispose();
      holos.dispose(); rings.dispose(); orbs.dispose(); casings.dispose();
      ctx.root.remove(group);
      ready = false;
    },
  };

  /**
   * Construction hologram: scan plane rises, the shell condenses, pad ring shows progress. While the battle is paused the
   * scan runs to the top in real time, so that a site placed during the pause shows what will stand there.
   */
  function scaffold(v: TowerView, t: TowerState): void {
    const up = t.state === 'upgrading';
    const model = up ? models.get(key(t.kind, Math.min(2, t.level + 1)))! : v.model;
    const p = t.progress, H = model.height + 0.2;
    const rise = Math.max(smoothstep(0, up ? 0.8 : 0.55, p), smoothstep(0, 1, v.plan));
    const alpha = up ? 0.55 + 0.35 * p : 0.95 * (1 - smoothstep(0.72, 1, p)) + 0.05 + 1.5 * v.plan;
    holos.push(model, TOWERS[t.kind].color, v.root, rise * H + 0.05, alpha, model.yaw >= 0 && TOWERS[t.kind].turnRate > 0 ? v.yaw : 0, v.seed);
    rings.push(0, v.x, v.y + 0.09, v.z, CELL * 0.52, p, 1.1, v.color, v.seed);
    const sweep = rise < 1 || v.plan > 0 ? rise : 0.5 + 0.5 * Math.cos((p - 0.55) * 22);
    rings.push(1, v.x, v.y + sweep * H + 0.05, v.z, 1.9, p, rise < 1 ? 1 : 0.55, v.color, v.seed);
  }
}

/** Distance along the ray to a capped vertical cylinder, or Infinity. */
function rayCylinder(ray: THREE.Ray, x: number, y: number, z: number, r: number, h: number): number {
  const ox = ray.origin.x - x, oz = ray.origin.z - z, dx = ray.direction.x, dz = ray.direction.z, dy = ray.direction.y;
  const a = dx * dx + dz * dz, b = ox * dx + oz * dz, c = ox * ox + oz * oz - r * r;
  let t0 = -Infinity, t1 = Infinity;
  if (a > 1e-9) {
    const q = b * b - a * c;
    if (q < 0) return Infinity;
    const s = Math.sqrt(q);
    t0 = (-b - s) / a; t1 = (-b + s) / a;
  } else if (c > 0) return Infinity;
  if (Math.abs(dy) > 1e-9) {
    const ya = (y - ray.origin.y) / dy, yb = (y + h - ray.origin.y) / dy;
    t0 = Math.max(t0, Math.min(ya, yb)); t1 = Math.min(t1, Math.max(ya, yb));
  } else if (ray.origin.y < y || ray.origin.y > y + h) return Infinity;
  if (t1 < t0 || t1 < 0) return Infinity;
  return Math.max(t0, 0);
}
