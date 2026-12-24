/**
 * Curvature-based vertex masks for geometry that did not come from Blender (procedural terrain
 * pieces, dev shader balls, placeholders). Writes the same COLOR_0 layout the asset pipeline
 * bakes: R = ambient occlusion (1 = open), G = edge wear / convexity, B = cavity dirt, A = 1.
 * It is a cheap approximation (no ray casting): convexity is measured against welded
 * neighbours, then diffused a little so wear does not sit on single vertices.
 */
import * as THREE from 'three';

export interface VertexMaskOptions {
  /** Convexity → edge gain (default 4). */
  edgeGain?: number;
  /** Concavity → cavity gain (default 4). */
  cavityGain?: number;
  /** Smoothing passes over the welded mesh (default 2). */
  smooth?: number;
  /** Extra darkening near the object's base, 0..1 (default 0.25). */
  groundAO?: number;
}

/** Adds/overwrites a vec4 `color` attribute with synthetic (AO, edge, cavity, 1). Returns the geometry. */
export function bakeVertexMasks(geometry: THREE.BufferGeometry, opts: VertexMaskOptions = {}): THREE.BufferGeometry {
  const pos = geometry.getAttribute('position');
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const nrm = geometry.getAttribute('normal');
  const n = pos.count;
  const edgeGain = opts.edgeGain ?? 4;
  const cavGain = opts.cavityGain ?? 4;
  const passes = opts.smooth ?? 2;

  // weld by quantised position
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox!;
  const size = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) || 1;
  const q = 1 / (size * 1e-4);
  const weld = new Int32Array(n);
  const map = new Map<string, number>();
  const wp: number[] = [];
  const wn: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = wp.length / 3;
      map.set(key, id);
      wp.push(x, y, z);
      wn.push(0, 0, 0);
    }
    weld[i] = id;
    wn[id * 3] += nrm.getX(i);
    wn[id * 3 + 1] += nrm.getY(i);
    wn[id * 3 + 2] += nrm.getZ(i);
  }
  const wc = wp.length / 3;
  const spread = new Float32Array(wc);
  const counts = new Float32Array(wc);
  for (let i = 0; i < n; i++) counts[weld[i]]++;
  for (let i = 0; i < wc; i++) {
    const l = Math.hypot(wn[i * 3], wn[i * 3 + 1], wn[i * 3 + 2]) || 1;
    spread[i] = 1 - l / Math.max(counts[i], 1); // > 0 where split normals meet (hard edge)
    wn[i * 3] /= l; wn[i * 3 + 1] /= l; wn[i * 3 + 2] /= l;
  }

  // adjacency
  const nbr: Set<number>[] = Array.from({ length: wc }, () => new Set<number>());
  const index = geometry.getIndex();
  const triCount = index ? index.count / 3 : n / 3;
  for (let t = 0; t < triCount; t++) {
    const a = weld[index ? index.getX(t * 3) : t * 3];
    const b = weld[index ? index.getX(t * 3 + 1) : t * 3 + 1];
    const c = weld[index ? index.getX(t * 3 + 2) : t * 3 + 2];
    if (a !== b) { nbr[a].add(b); nbr[b].add(a); }
    if (b !== c) { nbr[b].add(c); nbr[c].add(b); }
    if (a !== c) { nbr[a].add(c); nbr[c].add(a); }
  }

  // signed curvature: neighbours below the tangent plane → convex
  let curv = new Float32Array(wc);
  for (let i = 0; i < wc; i++) {
    let k = 0, m = 0;
    for (const j of nbr[i]) {
      const dx = wp[j * 3] - wp[i * 3], dy = wp[j * 3 + 1] - wp[i * 3 + 1], dz = wp[j * 3 + 2] - wp[i * 3 + 2];
      const l = Math.hypot(dx, dy, dz);
      if (l < 1e-9) continue;
      k += -(dx * wn[i * 3] + dy * wn[i * 3 + 1] + dz * wn[i * 3 + 2]) / l;
      m++;
    }
    const c = m ? k / m : 0;
    curv[i] = c + Math.sign(c || 1) * spread[i] * 0.5;
  }
  for (let p = 0; p < passes; p++) {
    const next = new Float32Array(wc);
    for (let i = 0; i < wc; i++) {
      let s = curv[i] * 2, m = 2;
      for (const j of nbr[i]) { s += curv[j]; m++; }
      next[i] = s / m;
    }
    curv = next;
  }

  const col = new Float32Array(n * 4);
  const h = Math.max(bb.max.y - bb.min.y, 1e-6);
  const groundAO = opts.groundAO ?? 0.25;
  for (let i = 0; i < n; i++) {
    const c = curv[weld[i]];
    const edge = Math.min(1, Math.max(0, c * edgeGain));
    const cav = Math.min(1, Math.max(0, -c * cavGain));
    const base = 1 - groundAO * Math.pow(1 - (pos.getY(i) - bb.min.y) / h, 4);
    col[i * 4] = Math.max(0.15, (1 - cav * 0.65) * base);
    col[i * 4 + 1] = edge;
    col[i * 4 + 2] = Math.min(1, cav + (1 - base) * 0.8);
    col[i * 4 + 3] = 1;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return geometry;
}
