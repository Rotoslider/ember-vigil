/**
 * Orbital biome: no ground. The platform rides a station keel (lattice cells under every deck cell, two
 * long truss spines, hull modules, antenna booms, docking clamps, solar wings) inside a drifting,
 * tumbling asteroid field. The planet, sun and stars come from the engine's 'space' sky.
 */
import * as THREE from 'three';
import type { WorldBuildContext } from '../../core/engine';
import { materialTwin, mergeComposites, type EvMaterialInfo, type MaterialLibrary } from '../../materials';
import { ShadowBake, StaticLods } from '../staticMeshes';
import { CELL, LEVEL_H, levelAt, type MapDef } from '../../core/types';
import { hashString, Rng } from '../../core/util';
import type { TerrainPart } from './buildTerrain';
import type { FootprintField } from './footprint';
import type { HeightField } from './heightfield';
import { buildLife } from './life';
import { generateProp, type PropPalette } from './proceduralProps';
import { createPropMaterial } from './propMaterial';
import { resolveVariants, type PropVariant } from './props';
import type { ReactiveFieldInternal } from './reactiveField';
import type { SharedUniforms } from './shared';
import type { BiomePreset } from './types';

export interface OrbitalPart extends TerrainPart {
  heightAt(x: number, z: number): number;
  size: number;
}

/** Deck slab thickness the keel hangs from, and keel cell depth. */
const SLAB = 0.9;
const KEEL = 5;
const QUALITY_SCALE = { low: 0.4, medium: 0.65, high: 0.85, ultra: 1 } as const;

interface Tumbler { mesh: THREE.InstancedMesh; i: number; pos: THREE.Vector3; scale: THREE.Vector3; axis: THREE.Vector3; speed: number; phase: number; orbit: number }

export async function buildOrbital(
  map: MapDef, ctx: WorldBuildContext, preset: BiomePreset, fp: FootprintField, shared: SharedUniforms,
  field: ReactiveFieldInternal, trail: THREE.Vector4, root: THREE.Group,
): Promise<OrbitalPart> {
  const group = new THREE.Group();
  group.name = 'terrain_station';
  root.add(group);
  const seed = (map.seed ?? hashString(map.id)) >>> 0;
  const rng = new Rng(seed ^ 0x0b17a1);
  const pal: PropPalette = preset.palette;
  const matStation = createPropMaterial(shared, 'orbital', trail, { key: 'station', powered: true, glowGain: 5 });
  const matRock = createPropMaterial(shared, 'orbital', trail, { key: 'asteroid', glowGain: 0 });
  const disposables: { dispose(): void }[] = [matStation, matRock];
  const groundY = fp.deckMin - SLAB - KEEL;

  const lods = new StaticLods();
  const bake = new ShadowBake(ctx.quality);
  const instanced = (v: PropVariant, list: THREE.Matrix4[], name: string, shadow = true): THREE.InstancedMesh[] => {
    const out: THREE.InstancedMesh[] = [];
    const moving = name === 'asteroids';
    for (const part of v.parts) disposables.push(part.geometry);
    if (!list.length) return out;
    for (const part of moving ? v.parts : mergeComposites(v.parts).parts) {
      disposables.push(part.geometry);
      const im = new THREE.InstancedMesh(part.geometry, materialTwin(part.material, moving ? 'moving' : 'tinted'), list.length);
      im.name = name;
      list.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, new THREE.Color().setScalar(rng.range(0.85, 1.1))); });
      im.castShadow = shadow;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      group.add(im);
      out.push(im);
      // the station never moves; asteroids tumble and only get levels of detail
      if (name !== 'asteroids') bake.add(im);
      lods.add(im);
    }
    return out;
  };
  const procedural = (id: string): PropVariant => ({
    parts: [{ geometry: generateProp(id, seed, pal, 0), material: matStation, own: true }], height: 1, radius: 1, fromGlb: false,
  });
  const M = (x: number, y: number, z: number, rx: number, ry: number, rz: number, s: number): THREE.Matrix4 =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));

  const sets = new Map<string, PropVariant[]>();
  await Promise.all(preset.props.map(async (r, i) => {
    sets.set(r.id, await resolveVariants(r, ctx, pal, seed + i * 101, r.id === 'asteroid' ? matRock : matStation, matStation));
  }));
  // tumbling rocks carry their pattern with them, at the same grain on a pebble and on a mountain
  for (const v of sets.get('asteroid') ?? []) for (const p of v.parts) {
    const ev = p.material.userData.ev as EvMaterialInfo | undefined;
    if (ev) p.material = (ctx.materials as MaterialLibrary).get(ev.name, { space: 'rigid' });
  }
  const setOf = (id: string): PropVariant[] => sets.get(id) ?? [];

  // ── keel: lattice under every deck cell
  const { minX, minZ, maxX, maxZ, cells } = fp.fp;
  const cols = Math.round((maxX - minX) / CELL), rows = Math.round((maxZ - minZ) / CELL);
  const keel: THREE.Matrix4[] = [];
  const edge: { x: number; z: number; y: number; nx: number; nz: number }[] = [];
  const at = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < cols && j < rows && cells[j * cols + i] !== 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    if (!at(i, j)) continue;
    const x = minX + (i + 0.5) * CELL, z = minZ + (j + 0.5) * CELL;
    const y = deckAt(map, x, z) - SLAB;
    keel.push(M(x, y, z, 0, rng.int(0, 3) * Math.PI / 2, 0, 1));
    for (const [nx, nz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!at(i + nx, j + nz)) edge.push({ x: x + nx * 2, z: z + nz * 2, y, nx, nz });
  }
  instanced(procedural('keel'), keel, 'station_keel');

  // ── spines: a long one down the map's long axis, a cross spine, both reaching well past the deck
  const longX = maxX - minX >= maxZ - minZ;
  const halfL = Math.max(maxX - minX, maxZ - minZ) / 2, halfS = Math.min(maxX - minX, maxZ - minZ) / 2;
  const spineY = groundY - 2.6;
  const S = 2, SEG = 8 * S;
  const reachL = halfL + 92, reachS = halfS + 58;
  // (along main axis, across) → world
  const W = (a: number, c: number): [number, number] => (longX ? [fp.cx + a, fp.cz + c] : [fp.cx + c, fp.cz + a]);
  const mainYaw = longX ? 0 : Math.PI / 2;
  const truss: THREE.Matrix4[] = [];
  for (let a = -reachL + SEG / 2; a < reachL; a += SEG) { const [x, z] = W(a, 0); truss.push(M(x, spineY, z, 0, mainYaw, 0, S)); }
  const crossAt = [-halfL * 0.45, halfL * 0.45];
  for (const ca of crossAt) for (let c = -reachS + SEG / 2; c < reachS; c += SEG) {
    const [x, z] = W(ca, c);
    truss.push(M(x, spineY - 4.6, z, 0, mainYaw + Math.PI / 2, 0, S));
  }
  instanced(procedural('truss'), truss, 'station_truss');

  // ── solar wings: at the spine ends, long axis across the spine, blades canted at the sun
  const solar = setOf('solar');
  if (solar.length) {
    const list: THREE.Matrix4[] = [];
    for (const sgn of [-1, 1]) for (let k = 0; k < 2; k++) {
      const [x, z] = W(sgn * (reachL - 10 - k * 34), 0);
      list.push(M(x, spineY + 3.2, z, 0, mainYaw, (k ? 0.42 : 0.5) * (longX ? 1 : -1), 1.35));
    }
    for (const ca of crossAt) for (const sgn of [-1, 1]) {
      const [x, z] = W(ca, sgn * (reachS - 6));
      list.push(M(x, spineY - 4, z, 0, mainYaw + Math.PI / 2, 0.38, 0.9));
    }
    instanced(solar[0], list, 'station_solar');
  }

  // ── hull modules strapped along the spines
  const hull = setOf('hull');
  if (hull.length) {
    const lists: THREE.Matrix4[][] = hull.map(() => []);
    let n = 0;
    for (const sgn of [-1, 1]) for (const [a, c] of [[halfL + 14, 7.5], [halfL + 14, -7.5], [halfL + 32, 7]] as const) {
      const [x, z] = W(sgn * a, c * sgn);
      lists[n++ % hull.length].push(M(x, spineY - 1.5, z, rng.range(-0.4, 0.4), mainYaw, 0, 1.1));
    }
    for (const ca of crossAt) for (const sgn of [-1, 1]) {
      const [x, z] = W(ca + 7, sgn * (halfS + 20));
      lists[n++ % hull.length].push(M(x, spineY - 5, z, 0, mainYaw + Math.PI / 2, 0, 1));
    }
    hull.forEach((v, i) => instanced(v, lists[i], 'station_hull'));
  }

  // ── antenna booms hanging into the void
  const boom = setOf('boom');
  if (boom.length) {
    const list: THREE.Matrix4[] = [];
    const flip = boom[0].fromGlb ? Math.PI : 0;
    for (const [a, c] of [[-halfL - 26, 0], [halfL + 26, 0], [crossAt[0], -halfS - 34], [crossAt[1], halfS + 34], [0, 0]]) {
      const [x, z] = W(a, c);
      list.push(M(x, spineY - 3, z, flip + rng.range(-0.12, 0.12), rng.range(0, 6.28), rng.range(-0.12, 0.12), 1));
    }
    instanced(boom[0], list, 'station_boom');
  }

  // ── docking clamps gripping the deck edge from below
  const clamp = setOf('clamp');
  if (clamp.length && edge.length) {
    const list: THREE.Matrix4[] = [];
    const step = Math.max(1, Math.floor(edge.length / 6));
    for (let i = Math.floor(step / 2); i < edge.length && list.length < 6; i += step) {
      const e = edge[i];
      list.push(M(e.x + e.nx * 1.2, e.y - 2.4, e.z + e.nz * 1.2, 0, Math.atan2(e.nx, e.nz), 0, 0.8));
    }
    instanced(clamp[0], list, 'station_clamp');
  }

  // ── asteroids: a tilted belt sweeping past below and beyond the deck, near ones tumble visibly
  const ast = setOf('asteroid');
  const tumblers: Tumbler[] = [];
  if (ast.length) {
    const count = Math.round((preset.props.find((r) => r.id === 'asteroid')?.count ?? 0) * QUALITY_SCALE[ctx.quality]);
    const lists: THREE.Matrix4[][] = ast.map(() => []);
    const metas: Omit<Tumbler, 'mesh' | 'i'>[][] = ast.map(() => []);
    const tilt = rng.range(-0.12, 0.12), inner = fp.radius + 75;
    for (let i = 0; i < count; i++) {
      const vi = i % ast.length;
      const ang = rng.range(0, Math.PI * 2);
      const r = inner + Math.pow(rng.next(), 1.6) * 620;
      const far = (r - inner) / 620;
      // clear of the play field and mostly below the horizon so the deck always reads against them
      const y = groundY - 14 + tilt * r * Math.cos(ang) + rng.range(-1, 0.55) * (16 + far * 150);
      const norm = ast[vi].fromGlb ? 1 / ast[vi].radius : 1;
      const s = (0.7 + Math.pow(rng.next(), 4) * (7 + far * 22)) * norm;
      const scale = new THREE.Vector3(s, s * rng.range(0.7, 1.1), s * rng.range(0.8, 1.2));
      const pos = new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r);
      metas[vi].push({
        pos, scale, axis: new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(),
        speed: rng.range(0.03, 0.22) / (1 + s * norm * 0.12), phase: rng.range(0, 6.28), orbit: 0.9 / r,
      });
      lists[vi].push(new THREE.Matrix4().compose(pos, new THREE.Quaternion(), scale));
    }
    ast.forEach((v, vi) => {
      for (const im of instanced(v, lists[vi], 'asteroids', false)) {
        im.frustumCulled = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        metas[vi].forEach((t, i) => tumblers.push({ ...t, mesh: im, i }));
      }
    });
  }

  // ── drifting dust: buildLife only needs these members when fog banks / devils are off
  const pseudo = { heightAt: () => groundY, liquidLevel: null, seed } as unknown as HeightField;
  const life = buildLife(map, ctx, preset, pseudo, fp, shared, field, root);

  // ── station work lights washing the underside
  const lights: THREE.PointLight[] = [];
  for (const [a, c] of [[-halfL * 0.5, 0], [halfL * 0.5, 0], [-halfL - 16, 0], [halfL + 16, 0]]) {
    const [x, z] = W(a, c);
    const l = new THREE.PointLight(0x9fdcff, 90, 40, 2);
    l.position.set(x, spineY - 5, z);
    group.add(l);
    lights.push(l);
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3();
  const meshes = new Set(tumblers.map((t) => t.mesh));
  void bake.finish(group);
  let power = 1;
  return {
    heightAt: () => groundY,
    size: 4000,
    setPower(level) { power = level; },
    update(dt, elapsed) {
      life.update?.(dt, elapsed);
      lods.update(dt);
      for (const t of tumblers) {
        const a = elapsed * t.orbit, ca = Math.cos(a), sa = Math.sin(a);
        p.set(fp.cx + t.pos.x * ca - t.pos.z * sa, t.pos.y, fp.cz + t.pos.x * sa + t.pos.z * ca);
        q.setFromAxisAngle(t.axis, t.phase + elapsed * t.speed);
        t.mesh.setMatrixAt(t.i, m4.compose(p, q, t.scale));
      }
      for (const m of meshes) m.instanceMatrix.needsUpdate = true;
      for (let i = 0; i < lights.length; i++) {
        const dip = power < 0.55 && Math.sin(Math.floor(elapsed * 9) * 12.9 + i * 7) > 0.6 ? 0.2 : 1;
        lights[i].intensity = 90 * (0.05 + 0.95 * power) * dip;
      }
    },
    dispose() {
      life.dispose();
      bake.dispose();
      lods.dispose();
      group.removeFromParent();
      group.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); });
      for (const d of disposables) d.dispose();
    },
  };
}

function deckAt(map: MapDef, x: number, z: number): number {
  return levelAt(map, Math.floor(x / CELL), Math.floor(z / CELL)) * LEVEL_H;
}
