/** Heightfield → tiles with distance-based resolution (position, normal, aMask), and liquid sheets. */
import * as THREE from 'three';
import { LAYERS, type QualityLevel } from '../../core/engine';
import { lodView } from '../../render';
import type { TerrainPart } from './buildTerrain';
import type { HeightField } from './heightfield';

/** Grid cells per tile side. */
const TILE = 64;
const STRIDES = [1, 2, 4, 8];
/** A coarser cell may cover this many (tier-scaled) pixels at most: shading normals live on the vertices. */
const CELL_PIXELS: Record<QualityLevel, number> = { ultra: 30, high: 45, medium: 45, low: 45 };
/** …and the surface may move by this many. */
const ERROR_PIXELS: Record<QualityLevel, number> = { ultra: 1.3, high: 4, medium: 7, low: 9 };

interface Tile { mesh: THREE.Mesh; box: THREE.Box3; cell: number; levels: THREE.BufferAttribute[]; errors: number[] }

/**
 * One vertex buffer for the whole field, one index buffer per tile and stride. Tiles carry a skirt (their border
 * repeated a little lower) that closes the hairline cracks between neighbours of different resolution.
 */
export function buildTerrainTiles(hf: HeightField, material: THREE.Material, quality: QualityLevel): TerrainPart & { group: THREE.Group } {
  const { n, xs, zs, h } = hf;
  const cells = n - 1, count = Math.ceil(cells / TILE);
  const perTile = 4 * (TILE + 1);
  const total = n * n + count * count * perTile;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), mask = new Float32Array(total * 4);
  nor.set(hf.normals);
  mask.set(hf.mask);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = (j * n + i) * 3;
    pos[k] = xs[i]; pos[k + 1] = h[j * n + i]; pos[k + 2] = zs[j];
  }
  let next = n * n;
  const position = new THREE.BufferAttribute(pos, 3), normal = new THREE.BufferAttribute(nor, 3), aMask = new THREE.BufferAttribute(mask, 4);
  const group = new THREE.Group();
  group.name = 'terrain_surface';
  const tiles: Tile[] = [];

  for (let tj = 0; tj < count; tj++) for (let ti = 0; ti < count; ti++) {
    const i0 = ti * TILE, j0 = tj * TILE, i1 = Math.min(cells, i0 + TILE), j1 = Math.min(cells, j0 + TILE);
    const cell = Math.max((xs[i1] - xs[i0]) / (i1 - i0), (zs[j1] - zs[j0]) / (j1 - j0));
    // skirt vertices, one row per side
    const drop = cell * 1.5 + 0.3;
    const skirt = (len: number, at: (k: number) => number): number => {
      const start = next;
      for (let k = 0; k <= len; k++) {
        const src = at(k), d = next++;
        pos[d * 3] = pos[src * 3]; pos[d * 3 + 1] = pos[src * 3 + 1] - drop; pos[d * 3 + 2] = pos[src * 3 + 2];
        nor.copyWithin(d * 3, src * 3, src * 3 + 3);
        mask.copyWithin(d * 4, src * 4, src * 4 + 4);
      }
      return start;
    };
    const w = i1 - i0, d = j1 - j0;
    const sides: { len: number; at: (k: number) => number; start: number; flip: boolean }[] = [
      { len: w, at: (k) => j0 * n + i0 + k, start: 0, flip: false },
      { len: w, at: (k) => j1 * n + i0 + k, start: 0, flip: true },
      { len: d, at: (k) => (j0 + k) * n + i0, start: 0, flip: true },
      { len: d, at: (k) => (j0 + k) * n + i1, start: 0, flip: false },
    ];
    for (const s of sides) s.start = skirt(s.len, s.at);

    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) box.expandByPoint(v.set(xs[i], h[j * n + i], zs[j]));
    const levels = STRIDES.map((st) => {
      const idx: number[] = [];
      for (let j = j0; j < j1; j += st) for (let i = i0; i < i1; i += st) {
        const ie = Math.min(i1, i + st), je = Math.min(j1, j + st);
        const a = j * n + i, b = j * n + ie, c = je * n + i, e = je * n + ie;
        // alternate the diagonal so the warped grid has no directional grain
        if (((i + j) / st) & 1) idx.push(a, c, b, b, c, e); else idx.push(a, c, e, a, e, b);
      }
      for (const s of sides) for (let k = 0; k < s.len; k += st) {
        const ke = Math.min(s.len, k + st), a = s.at(k), b = s.at(ke), c = s.start + k, e = s.start + ke;
        if (s.flip) idx.push(a, c, b, b, c, e); else idx.push(a, b, c, b, e, c);
      }
      return new THREE.BufferAttribute(Uint32Array.from(idx), 1);
    });
    // typical height error of each stride: mean + 2 sigma over the vertices it drops
    const errors = STRIDES.map((st) => {
      if (st === 1) return 0;
      let sum = 0, sq = 0, m = 0;
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const ia = i - ((i - i0) % st), ja = j - ((j - j0) % st), ib = Math.min(i1, ia + st), jb = Math.min(j1, ja + st);
        const fx = (i - ia) / (ib - ia), fz = (j - ja) / (jb - ja);
        const top = h[ja * n + ia] * (1 - fx) + h[ja * n + ib] * fx, bot = h[jb * n + ia] * (1 - fx) + h[jb * n + ib] * fx;
        const e = Math.abs(h[j * n + i] - (top * (1 - fz) + bot * fz));
        sum += e; sq += e * e; m++;
      }
      const mean = sum / m;
      return mean + 2 * Math.sqrt(Math.max(0, sq / m - mean * mean));
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', position);
    geo.setAttribute('normal', normal);
    geo.setAttribute('aMask', aMask);
    geo.setIndex(levels[0]);
    geo.boundingBox = box;
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = 'terrain_tile';
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    tiles.push({ mesh, box, cell, levels, errors });
  }

  // Shadow casters: bigger tiles at half resolution. Only slopes that face away from the sun cast (three renders back
  // faces into shadow maps), so the coarser surface cannot shade the ground it stands on.
  const casterMaterial = new THREE.MeshBasicMaterial();
  const casters: THREE.Mesh[] = [];
  const CT = TILE * 4;
  for (let j0 = 0; j0 < cells; j0 += CT) for (let i0 = 0; i0 < cells; i0 += CT) {
    const i1 = Math.min(cells, i0 + CT), j1 = Math.min(cells, j0 + CT);
    const idx: number[] = [];
    const box = new THREE.Box3(), v = new THREE.Vector3();
    const cell = Math.min((xs[i1] - xs[i0]) / (i1 - i0), (zs[j1] - zs[j0]) / (j1 - j0));
    const CS = cell < 0.75 && quality === 'ultra' ? 2 : 4;
    for (let j = j0; j < j1; j += CS) for (let i = i0; i < i1; i += CS) {
      const ie = Math.min(i1, i + CS), je = Math.min(j1, j + CS);
      const a = j * n + i, b = j * n + ie, c = je * n + i, e = je * n + ie;
      box.expandByPoint(v.fromBufferAttribute(position, a)).expandByPoint(v.fromBufferAttribute(position, e));
      if (((i + j) / CS) & 1) idx.push(a, c, b, b, c, e); else idx.push(a, c, e, a, e, b);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', position);
    geo.setIndex(new THREE.BufferAttribute(Uint32Array.from(idx), 1));
    geo.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(geo, casterMaterial);
    mesh.name = 'terrain_caster';
    mesh.layers.set(LAYERS.SHADOW_ONLY);
    mesh.castShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    casters.push(mesh);
  }

  const eye = new THREE.Vector3();
  return {
    group,
    update() {
      eye.set(lodView.x, lodView.y, lodView.z);
      for (let i = 0; i < tiles.length; i++) {
        const t = tiles[i];
        const pixel = t.box.distanceToPoint(eye) * lodView.metresPerPixel;
        let l = 0;
        while (l < STRIDES.length - 1 && t.cell * STRIDES[l + 1] <= pixel * CELL_PIXELS[quality] && t.errors[l + 1] <= pixel * ERROR_PIXELS[quality]) l++;
        t.mesh.geometry.index = t.levels[l];
      }
    },
    dispose() {
      group.removeFromParent();
      for (const t of tiles) t.mesh.geometry.dispose();
      for (const c of casters) c.geometry.dispose();
      casterMaterial.dispose();
    },
  };
}

/** Split an indexed sheet into square tiles that share its vertices, so three can cull them. */
export function tileSheet(geo: THREE.BufferGeometry, size = 90): THREE.BufferGeometry[] {
  const P = geo.getAttribute('position'), index = geo.index!;
  const buckets = new Map<string, { idx: number[]; box: THREE.Box3 }>();
  const v = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const key = `${Math.floor(P.getX(a) / size)},${Math.floor(P.getZ(a) / size)}`;
    let b = buckets.get(key);
    if (!b) buckets.set(key, b = { idx: [], box: new THREE.Box3() });
    for (let k = 0; k < 3; k++) { const q = index.getX(i + k); b.idx.push(q); b.box.expandByPoint(v.fromBufferAttribute(P, q)); }
  }
  return [...buckets.values()].map(({ idx, box }) => {
    const g = new THREE.BufferGeometry();
    for (const name of Object.keys(geo.attributes)) g.setAttribute(name, geo.attributes[name]);
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(idx), 1));
    g.boundingSphere = box.expandByScalar(1.5).getBoundingSphere(new THREE.Sphere());
    return g;
  });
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
