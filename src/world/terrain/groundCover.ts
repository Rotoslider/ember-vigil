/**
 * Procedural ground cover as instanced geometry with wind sway: grass/fern blades, glowing sprouts,
 * dry tufts, pebbles, snow drifts, ice/obsidian shards. Tens of thousands of instances scattered by
 * density noise, slope and shoreline rules; flattened and blackened by the ReactiveField.
 */
import * as THREE from 'three';
import type { QualityLevel, WorldBuildContext } from '../../core/engine';
import type { MapDef } from '../../core/types';
import { Rng } from '../../core/util';
import type { TerrainPart } from './buildTerrain';
import type { FootprintField } from './footprint';
import type { HeightField } from './heightfield';
import { sstep } from './noise';
import { generateCover } from './proceduralProps';
import { createPropMaterial } from './propMaterial';
import { CoverField, type CoverFalloff } from './scatter';
import type { SharedUniforms } from './shared';
import type { BiomePreset, CoverRule } from './types';

const QUALITY_SCALE = { low: 0.25, medium: 0.5, high: 0.8, ultra: 1 } as const;

/** Full density up to `full` metres from the camera, then thinning to `min` (see scatter.ts). */
const FALLOFF: Record<QualityLevel, CoverFalloff> = {
  low: { full: 45, min: 0.12 }, medium: { full: 45, min: 0.14 }, high: { full: 55, min: 0.18 }, ultra: { full: 92, min: 0.25 },
};

const KIND: Record<CoverRule['kind'], { sway: number; impulse: number; flatten: number; rough: number; align: number; width: [number, number] }> = {
  blade: { sway: 0.55, impulse: 0.9, flatten: 0.85, rough: 0.62, align: 0.3, width: [0.9, 1.5] },
  fern: { sway: 0.4, impulse: 0.8, flatten: 0.8, rough: 0.6, align: 0.4, width: [0.8, 1.4] },
  tuft: { sway: 0.5, impulse: 0.9, flatten: 0.85, rough: 0.8, align: 0.3, width: [0.8, 1.4] },
  sprout: { sway: 0.35, impulse: 0.7, flatten: 0.8, rough: 0.5, align: 0.2, width: [0.9, 1.3] },
  pebble: { sway: 0, impulse: 0, flatten: 0, rough: 0.9, align: 1, width: [0.7, 1.6] },
  drift: { sway: 0, impulse: 0, flatten: 0.45, rough: 0.78, align: 1, width: [0.8, 1.6] },
  shard: { sway: 0, impulse: 0, flatten: 0, rough: 0.2, align: 0.5, width: [0.8, 1.3] },
};

export function buildGroundCover(
  map: MapDef, ctx: WorldBuildContext, preset: BiomePreset, hf: HeightField, fp: FootprintField,
  shared: SharedUniforms, trail: THREE.Vector4, root: THREE.Group,
): TerrainPart {
  const group = new THREE.Group();
  group.name = 'terrain_cover';
  root.add(group);
  const disposables: { dispose(): void }[] = [];
  const fields: CoverField[] = [];
  const rng = new Rng(hf.seed ^ 0x51c0ffee);
  const N = hf.noise;
  const L = hf.liquidLevel ?? -1e6;
  const qs = QUALITY_SCALE[ctx.quality];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), nv = new THREE.Vector3();
  const nrm = { x: 0, y: 1, z: 0 };
  const windYaw = Math.atan2(preset.env.windDir.z, preset.env.windDir.x);

  preset.cover.forEach((rule, ri) => {
    const k = KIND[rule.kind];
    const target = Math.round(rule.count * qs);
    const falloff = FALLOFF[ctx.quality];
    const mat = createPropMaterial(shared, map.biome, trail, {
      key: `cover_${rule.kind}`,
      cover: { color: rule.color, colorTip: rule.colorTip, radius: rule.radius, cx: fp.cx, cz: fp.cz, flatten: k.flatten, rough: k.rough, falloff },
      swayAmp: k.sway, impulseAmp: k.impulse, glowGain: rule.glow ?? 0,
    });
    const matrices = new Float32Array(target * 16);
    const colors = new Float32Array(target * 3);
    const th = 0.52 - rule.cluster * 0.3;
    const f1 = 1 / (16 + (1 - rule.cluster) * 30), f2 = f1 * 4.3;
    const ox = ri * 53.1 + 7, oz = ri * 19.7;
    let made = 0;
    for (let attempt = 0; attempt < target * 14 && made < target; attempt++) {
      const ang = rng.range(0, Math.PI * 2), rad = rule.radius * Math.pow(rng.next(), 0.72);
      const x = fp.cx + Math.cos(ang) * rad, z = fp.cz + Math.sin(ang) * rad;
      const dens = (N.n(x * f1 + ox, z * f1 + oz) * 0.65 + N.n(x * f2 - oz, z * f2 + ox) * 0.35) * 0.5 + 0.5;
      let prob = sstep(th, th + 0.16, dens);
      if (prob <= 0 || rng.next() > prob) continue;
      const y = hf.heightAt(x, z);
      if (y < L + (rule.kind === 'pebble' ? -0.5 : 0.12)) continue;
      const slope = hf.slopeAt(x, z);
      if (slope > rule.maxSlope) continue;
      // sparse in the deep shade under the deck, a little clearing right at the pillars' feet
      const occl = fp.occl(x, z);
      prob = 1 - occl * (k.sway > 0 ? 0.75 : 0.35);
      if (rng.next() > prob) continue;
      let hgt = rule.height[0] + (rule.height[1] - rule.height[0]) * rng.next() * (0.55 + 0.45 * dens);
      if (occl > 0.3) hgt = Math.min(hgt, (fp.deck(x, z) - 0.9 - y) * 0.5);
      if (hgt < 0.05) continue;
      const w = hgt * rng.range(k.width[0], k.width[1]);
      hf.normalAt(x, z, nrm);
      nv.set(nrm.x, nrm.y, nrm.z).lerp(up, 1 - k.align).normalize();
      q.setFromUnitVectors(up, nv);
      qy.setFromAxisAngle(up, rule.kind === 'drift' ? -windYaw + rng.range(-0.35, 0.35) : rng.range(0, Math.PI * 2));
      q.multiply(qy);
      m4.compose(p.set(x, y - (rule.kind === 'pebble' ? hgt * 0.25 : 0.03), z), q, s.set(w, hgt, w));
      m4.toArray(matrices, made * 16);
      const b = rng.range(0.72, 1.18), hue = N.n(x * 0.045 + 3, z * 0.045 - 8) * 0.22;
      colors[made * 3] = b * (1 + hue); colors[made * 3 + 1] = b; colors[made * 3 + 2] = b * (1 - hue);
      made++;
    }
    disposables.push(mat);
    if (!made) return;
    const geos = [0, 1, 2].map((lod) => generateCover(rule.kind, hf.seed + ri, lod));
    fields.push(new CoverField(group, `cover_${rule.kind}`, geos, mat, matrices, colors, made, falloff, rule.height[1] * k.width[1] * 2.2 + 1));
  });

  return {
    update() { for (const f of fields) f.update(); },
    dispose() {
      group.removeFromParent();
      for (const f of fields) f.dispose();
      for (const d of disposables) d.dispose();
    },
  };
}
