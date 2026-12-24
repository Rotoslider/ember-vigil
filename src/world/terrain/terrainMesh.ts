/** Heightfield → one indexed mesh (position, normal, aMask). */
import * as THREE from 'three';
import type { HeightField } from './heightfield';

export function buildTerrainGeometry(hf: HeightField): THREE.BufferGeometry {
  const { n, xs, zs, h } = hf;
  const pos = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 3;
      pos[k] = xs[i]; pos[k + 1] = h[j * n + i]; pos[k + 2] = zs[j];
    }
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let o = 0;
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      // alternate the diagonal so the warped grid has no directional grain
      if ((i + j) & 1) { idx[o++] = a; idx[o++] = c; idx[o++] = b; idx[o++] = b; idx[o++] = c; idx[o++] = d; }
      else { idx[o++] = a; idx[o++] = c; idx[o++] = d; idx[o++] = a; idx[o++] = d; idx[o++] = b; }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(hf.normals, 3));
  geo.setAttribute('aMask', new THREE.BufferAttribute(hf.mask, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const cx = (xs[0] + xs[n - 1]) / 2, cz = (zs[0] + zs[n - 1]) / 2;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, 0, cz), hf.size);
  geo.boundingBox = new THREE.Box3(new THREE.Vector3(xs[0], -200, zs[0]), new THREE.Vector3(xs[n - 1], 600, zs[n - 1]));
  return geo;
}

/**
 * A liquid/mist sheet cut from the terrain grid: keeps only quads whose ground dips below `level + margin`
 * and stores per-vertex depth (level − ground) so shaders get shoreline foam / soft intersection
 * without a depth texture. `step` subsamples the grid.
 */
export function buildSheetGeometry(hf: HeightField, level: number, margin: number, step: number, maxRadius: number): THREE.BufferGeometry {
  const { n, xs, zs, h } = hf;
  const m = Math.floor((n - 1) / step) + 1;
  const cx = (xs[0] + xs[n - 1]) / 2, cz = (zs[0] + zs[n - 1]) / 2;
  const remap = new Int32Array(m * m).fill(-1);
  const pos: number[] = [], depth: number[] = [], idx: number[] = [];
  const vert = (gi: number, gj: number): number => {
    const key = gj * m + gi;
    let v = remap[key];
    if (v < 0) {
      const i = Math.min(n - 1, gi * step), j = Math.min(n - 1, gj * step);
      v = pos.length / 3;
      pos.push(xs[i], level, zs[j]);
      depth.push(level - h[j * n + i]);
      remap[key] = v;
    }
    return v;
  };
  const gh = (gi: number, gj: number): number => h[Math.min(n - 1, gj * step) * n + Math.min(n - 1, gi * step)];
  for (let gj = 0; gj < m - 1; gj++) {
    for (let gi = 0; gi < m - 1; gi++) {
      const x = xs[Math.min(n - 1, gi * step)] - cx, z = zs[Math.min(n - 1, gj * step)] - cz;
      if (x * x + z * z > maxRadius * maxRadius) continue;
      const lo = Math.min(gh(gi, gj), gh(gi + 1, gj), gh(gi, gj + 1), gh(gi + 1, gj + 1));
      if (lo > level + margin) continue;
      const a = vert(gi, gj), b = vert(gi + 1, gj), c = vert(gi, gj + 1), d = vert(gi + 1, gj + 1);
      idx.push(a, c, d, a, d, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depth, 1));
  const nrm = new Float32Array(pos.length);
  for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}
