/**
 * Dressing: instanced props scattered by biome rules (density noise, slope limits, shoreline rules,
 * clearings and height caps near the platform). GLBs from docs/ASSET_SPEC.md "Biome props" are used
 * when present; otherwise the procedural stand-ins. Also: creep crystals around entrances (they grow
 * with the creep channel) and powered survey beacons around the deck.
 */
import * as THREE from 'three';
import type { WorldBuildContext } from '../../core/engine';
import { CELL, type MapDef } from '../../core/types';
import { Rng } from '../../core/util';
import type { PartSpin } from '../../materials';
import { spinOf } from '../staticMeshes';
import type { TerrainPart } from './buildTerrain';
import type { FootprintField } from './footprint';
import type { HeightField } from './heightfield';
import { sstep } from './noise';
import { generateProp, hasGenerator, type PropPalette } from './proceduralProps';
import { createPropMaterial, TOP_COVER } from './propMaterial';
import { PropCuller, PropField } from './scatter';
import type { SharedUniforms } from './shared';
import type { BiomePreset, PropRule } from './types';

const SUFFIXES = ['', '_a', '_b', '_c', '_1', '_2', '_3', '_01', '_02', '_03'];

/** Set by vite.config.ts in a build. */
declare const __MODELS__: readonly string[] | undefined;
const MODELS = typeof __MODELS__ === 'undefined' ? null : new Set(__MODELS__);

/** Is there a `/models/<name>.glb`? Without the list, ask (the dev server answers unknown paths with HTML). */
async function glbExists(name: string): Promise<boolean> {
  if (MODELS) return MODELS.has(name);
  try {
    const r = await fetch(`/models/${name}.glb`, { method: 'HEAD' });
    return r.ok && !(r.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}

export interface PropVariant {
  /** Sub-meshes sharing one instance transform. */
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material; own: boolean; spin?: PartSpin }[];
  height: number;
  radius: number;
  fromGlb: boolean;
}

/** Flatten a loaded GLB into instancable (geometry, material) parts with node transforms baked in. */
export function variantFromObject(obj: THREE.Object3D): PropVariant {
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  const parts: PropVariant['parts'] = [];
  const box = new THREE.Box3();
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry.clone();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
    g.computeBoundingBox();
    if (g.boundingBox) box.union(g.boundingBox);
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    parts.push({ geometry: g, material: mats[0], own: true, spin: spinOf(m, inv) });
  });
  const size = box.getSize(new THREE.Vector3());
  return { parts, height: Math.max(0.5, box.max.y), radius: Math.max(0.5, Math.max(size.x, size.z) / 2), fromGlb: true };
}

export async function resolveVariants(
  rule: PropRule, ctx: WorldBuildContext, pal: PropPalette, seed: number, mat: THREE.Material, matFoliage: THREE.Material,
): Promise<PropVariant[]> {
  const names = rule.glb.flatMap((base) => SUFFIXES.map((s) => base + s));
  const there = await Promise.all(names.map(glbExists));
  const found = names.filter((_, i) => there[i]).slice(0, Math.max(3, rule.variants));
  if (found.length) {
    const objs = await Promise.all(found.map((n) => ctx.assets.load(n)));
    const vs = objs.filter((o) => !o.userData.placeholder).map(variantFromObject).filter((v) => v.parts.length > 0);
    if (vs.length) return vs;
  }
  if (!hasGenerator(rule.fallback)) return [];
  const out: PropVariant[] = [];
  for (let v = 0; v < rule.variants; v++) {
    const g = generateProp(rule.fallback, seed + v * 17, pal, v);
    const bb = g.boundingBox ?? new THREE.Box3();
    out.push({
      parts: [{ geometry: g, material: rule.sway ? matFoliage : mat, own: true }],
      height: Math.max(0.3, bb.max.y), radius: Math.max(0.3, Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2), fromGlb: false,
    });
  }
  return out;
}

/** Props farther than this cast no shadow, metres. */
const SHADOW_DISTANCE = { low: 120, medium: 170, high: 240, ultra: 330 } as const;
/** Low plants and the far canopy cast no shadow: it would vanish in the undergrowth. */
const NO_SHADOW = new Set(['canopy', 'fern', 'pod']);
const QUALITY_SCALE = { low: 0.35, medium: 0.6, high: 0.85, ultra: 1 } as const;

export async function buildProps(
  map: MapDef, ctx: WorldBuildContext, preset: BiomePreset, hf: HeightField, fp: FootprintField,
  shared: SharedUniforms, trail: THREE.Vector4, root: THREE.Group,
): Promise<TerrainPart> {
  const group = new THREE.Group();
  group.name = 'terrain_props';
  root.add(group);
  const top = TOP_COVER[map.biome];
  const pal: PropPalette = preset.palette;
  const mat = createPropMaterial(shared, map.biome, trail, { key: 'prop', topCover: top.amount, topRough: top.rough, glowGain: map.biome === 'caldera' ? 5 : 3.2 });
  const matFoliage = createPropMaterial(shared, map.biome, trail, { key: 'foliage', doubleSide: true, swayAmp: 1.1, impulseAmp: 1.3, glowGain: 3.2 });
  const disposables: { dispose(): void }[] = [mat, matFoliage];
  const culler = new PropCuller(ctx.engine.camera, SHADOW_DISTANCE[ctx.quality]);
  const rng = new Rng(hf.seed ^ 0x9a3c11);
  const N = hf.noise;
  const L = hf.liquidLevel ?? -1e6;
  const qs = QUALITY_SCALE[ctx.quality];
  const nrm = { x: 0, y: 1, z: 0 };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), nv = new THREE.Vector3();
  const variantSets = await Promise.all(preset.props.map((r, i) => resolveVariants(r, ctx, pal, hf.seed + i * 101, mat, matFoliage)));
  /** Occupancy for big props so trees/landmarks don't interpenetrate. */
  const placed: { x: number; z: number; r: number }[] = [];

  preset.props.forEach((rule, ri) => {
    const variants = variantSets[ri];
    if (!variants.length) return;
    const target = Math.max(1, Math.round(rule.count * (rule.count > 12 ? qs : 1)));
    const lists: THREE.Matrix4[][] = variants.map(() => []);
    const tints: number[][] = variants.map(() => []);
    const maxR = fp.radius + rule.range[1];
    const th = 0.5 - rule.cluster * 0.42;
    const freq = 1 / (38 + (1 - rule.cluster) * 60);
    const ox = ri * 37.7, oz = ri * 11.3;
    let made = 0;
    for (let attempt = 0; attempt < target * 40 && made < target; attempt++) {
      const ang = rng.range(0, Math.PI * 2), rad = maxR * Math.pow(rng.next(), 0.62);
      const x = fp.cx + Math.cos(ang) * rad, z = fp.cz + Math.sin(ang) * rad;
      const dRaw = fp.dist(x, z);
      const d = dRaw < 1e5 ? dRaw : rad - fp.radius;
      if (d < rule.range[0] || d > rule.range[1]) continue;
      const vi = rng.int(0, variants.length - 1), v = variants[vi];
      let sc = rule.scale[0] + (rule.scale[1] - rule.scale[0]) * Math.pow(rng.next(), 1.7);
      if (rule.cluster > 0) {
        const dens = N.fbm(x * freq + ox, z * freq + oz, 3) * 0.5 + 0.5 + (N.n(x * 0.13 + oz, z * 0.13) * 0.12);
        if (rng.next() > sstep(th, th + 0.2, dens)) continue;
      }
      const y = hf.heightAt(x, z);
      const slope = hf.slopeAt(x, z);
      if (slope > rule.maxSlope) continue;
      if (rule.shore === 'avoid' && y < L + 0.35) continue;
      if (rule.shore === 'near' && (y < L - 0.4 || y > L + 1.6)) continue;
      if (rule.shore === undefined && y < L - 0.6) continue;
      // stay under the deck plane near the platform so nothing pokes through or blocks the play field
      if (d < 26) {
        const room = fp.deck(x, z) - (d < 3 ? 0.9 : 0.3) - y + Math.max(0, d - 10) * 0.9;
        const maxSc = room / (v.height * (1 - (rule.sink ?? 0)));
        if (maxSc < rule.scale[0] * 0.8) continue;
        sc = Math.min(sc, maxSc);
        if (d < v.radius * sc * 0.6 + 1 && v.height * sc > room) continue;
      }
      const r = v.radius * sc;
      if (r > 1.6) {
        let clash = false;
        for (const o of placed) { if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + r) ** 2 * 0.5) { clash = true; break; } }
        if (clash) continue;
        placed.push({ x, z, r });
      }
      hf.normalAt(x, z, nrm);
      nv.set(nrm.x, nrm.y, nrm.z).lerp(up, 1 - (rule.align ?? 0)).normalize();
      q.setFromUnitVectors(up, nv);
      qy.setFromAxisAngle(up, rng.range(0, Math.PI * 2));
      q.multiply(qy);
      const sy = sc * rng.range(0.85, 1.18);
      m4.compose(p.set(x, y - (rule.sink ?? 0) * sc * v.height * 0.5 - slope * r * 0.5, z), q, s.set(sc, sy, sc));
      lists[vi].push(m4.clone());
      tints[vi].push(rng.range(0.78, 1.12), rng.range(0.9, 1.08));
      made++;
    }
    variants.forEach((v, vi) => {
      const list = lists[vi];
      if (!list.length) { for (const part of v.parts) part.geometry.dispose(); return; }
      const colors = new Float32Array(list.length * 3);
      const bounds = new THREE.Sphere();
      for (let i = 0; i < list.length; i++) {
        const b = tints[vi][i * 2], w = tints[vi][i * 2 + 1];
        colors.set([b * w, b, b * (2 - w)], i * 3);
      }
      v.parts.forEach((part, pi) => {
        if (!part.geometry.boundingSphere) part.geometry.computeBoundingSphere();
        const s0 = part.geometry.boundingSphere!;
        if (pi === 0) bounds.copy(s0); else bounds.union(s0);
        disposables.push(part.geometry);
      });
      culler.fields.push(new PropField(group, `prop_${rule.id}_${vi}`, v.parts, list, colors, bounds.radius, bounds.center, !NO_SHADOW.has(rule.id)));
    });
  });

  // ── creep crystals: dormant (scale 0, not even drawn) until the creep channel reaches them
  const crystals = new THREE.Group();
  crystals.name = 'creep_crystals';
  crystals.visible = false;
  group.add(crystals);
  if (map.entrances.length) {
    const matCr = createPropMaterial(shared, map.biome, trail, { key: 'crystal', grow: true, glowGain: 4.5 });
    disposables.push(matCr);
    for (let v = 0; v < 3; v++) {
      const g = generateProp('crystal', hf.seed + 900 + v, pal, v);
      const list: THREE.Matrix4[] = [];
      for (const e of map.entrances.slice(0, 8)) {
        const ex = (e.x + 0.5) * CELL, ez = (e.z + 0.5) * CELL;
        for (let i = 0; i < Math.round(150 * qs); i++) {
          const ang = rng.range(0, Math.PI * 2), rad = 30 * Math.pow(rng.next(), 0.7);
          const x = ex + Math.cos(ang) * rad, z = ez + Math.sin(ang) * rad;
          const y = hf.heightAt(x, z);
          if (y < L - 0.3 || hf.slopeAt(x, z) > 0.6) continue;
          if (N.fbm(x * 0.11 + 5, z * 0.11, 2) < -0.1) continue;
          let sc = rng.range(0.5, 1.9) * (1 - rad / 45);
          if (fp.dist(x, z) < 2) sc = Math.min(sc, (fp.deck(x, z) - 0.9 - y) / 1.6);
          if (sc < 0.3) continue;
          hf.normalAt(x, z, nrm);
          q.setFromUnitVectors(up, nv.set(nrm.x, nrm.y, nrm.z).lerp(up, 0.5).normalize());
          q.multiply(qy.setFromAxisAngle(up, rng.range(0, 6.28)));
          list.push(new THREE.Matrix4().compose(p.set(x, y - 0.05, z), q, s.set(sc, sc * rng.range(0.9, 1.4), sc)));
        }
      }
      if (!list.length) { g.dispose(); continue; }
      const im = new THREE.InstancedMesh(g, matCr, list.length);
      im.name = `creep_crystals_${v}`;
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.frustumCulled = false;
      im.castShadow = false;
      im.receiveShadow = true;
      crystals.add(im);
      disposables.push(g);
    }
  }

  // ── survey beacons: world-side base lights around the deck, dimmed/flickering with Hearth power
  const beaconLights: THREE.PointLight[] = [];
  {
    const matB = createPropMaterial(shared, map.biome, trail, { key: 'beacon', powered: true, glowGain: 6, topCover: top.amount * 0.4, topRough: top.rough });
    const g = generateProp('beacon', 1, pal, 0);
    const list: THREE.Matrix4[] = [];
    const count = 14;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + rng.range(-0.12, 0.12);
      let found = false, x = 0, z = 0, y = 0;
      for (let rad = 6; rad < fp.radius + 40; rad += 1.5) {
        x = fp.cx + Math.cos(ang) * rad; z = fp.cz + Math.sin(ang) * rad;
        const d = fp.dist(x, z);
        if (d < 7 || d > 16) continue;
        y = hf.heightAt(x, z);
        if (y < L + 0.3 || hf.slopeAt(x, z) > 0.3) continue;
        found = true;
        break;
      }
      if (!found) continue;
      list.push(new THREE.Matrix4().compose(p.set(x, y - 0.05, z), q.setFromAxisAngle(up, rng.range(0, 6.28)), s.set(1.25, 1.25, 1.25)));
      if (beaconLights.length < 5 && i % 3 === 0) {
        const light = new THREE.PointLight(0x7fe9ff, 60, 26, 2);
        light.position.set(x, y + 3.9, z);
        light.userData.base = 60;
        beaconLights.push(light);
        group.add(light);
      }
    }
    if (list.length) {
      const im = new THREE.InstancedMesh(g, matB, list.length);
      im.name = 'survey_beacons';
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = true;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      group.add(im);
    }
    disposables.push(g, matB);
  }

  let power = 1;
  return {
    setPower(level) { power = level; },
    setCreep(amount) { if (amount > 0) crystals.visible = true; },
    update(dt, elapsed) {
      culler.update(dt);
      for (let i = 0; i < beaconLights.length; i++) {
        const l = beaconLights[i];
        const flick = power < 0.55 ? (Math.sin(Math.floor(elapsed * 9) * 12.9898 + i * 7) * 43758.5 % 1 > -0.4 ? 1 : 0.15) : 1;
        l.intensity = (l.userData.base as number) * (0.04 + 0.96 * power) * flick;
      }
    },
    dispose() {
      group.removeFromParent();
      culler.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
