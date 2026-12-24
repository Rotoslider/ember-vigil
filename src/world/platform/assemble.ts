/**
 * Layout: walks the grid and emits kit instances (floors, ramps, walls, kerbs, perimeter
 * trims/corners, railings, trusses, pillars, structure blocks, light posts), then bakes them
 * into one InstancedMesh per kit piece & material.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, LEVEL_H } from '../../core/types';
import { Rng } from '../../core/util';
import { materialTwin, mergeComposites } from '../../materials';
import { BLOCK_PIECES, LOW_PIECES, type Kit } from './kit';
import { PlatformGrid, SIDE_DX, SIDE_DZ, sideAngle } from './grid';
import { PATH_LIGHT_LAMP, SKIRT_H } from './procEdge';
import { VENT_STACK_TOPS } from './procBlocks';

export interface LampAnchor {
  /** Lamp head (light source) in world space. */
  pos: THREE.Vector3;
  /** Point on the deck below the lamp. */
  ground: THREE.Vector3;
  /** Where its real light goes: just under a post's head, well above the head of a path light (or it would burn the deck). */
  light: THREE.Vector3;
  /** Size of the halo, 1 = light post. */
  halo: number;
}
export interface PadSite {
  /** Grid cell index (cz * width + cx). */
  cell: number;
  cx: number;
  cz: number;
  x: number;
  y: number; // seating surface
  z: number;
  isPad: boolean;
}
export interface LayoutOptions {
  seed: number;
  /** Depth of the support pillars below the lowest deck when no ground sampler is given. */
  pillarDepth: number;
  /** Optional terrain sampler so pillars end at the ground. */
  groundHeightAt?: (x: number, z: number) => number;
  /** World positions of portals (light posts / railings keep clear). */
  portalCells: Set<number>;
}
export interface Layout {
  group: THREE.Group;
  lamps: LampAnchor[];
  /** Buildable cells (pads and open floor) in grid order. */
  sites: PadSite[];
  vents: THREE.Vector3[];
  pillarTops: THREE.Vector3[];
  stats: { drawCalls: number; instances: number; triangles: number };
  dispose(): void;
}

/** Pieces with at most this many instances are merged into per-material static meshes. */
const STATIC_MAX = 40;
/** Flat deck pieces never cast shadows (the deck slab does it for them in one draw). */
const NO_SHADOW = new Set(['floor_path', 'floor_open', 'floor_plain_a', 'floor_plain_b', 'floor_court', 'path_kerb', 'path_threshold']);

/** Corner k of a cell: 0 (+X,+Z), 1 (+X,−Z), 2 (−X,−Z), 3 (−X,+Z) → the two sides meeting there. */
const CORNER_SIDES: readonly (readonly [number, number])[] = [[1, 0], [1, 2], [3, 2], [3, 0]];

function hash2(x: number, z: number, seed: number): number {
  let h = (Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1) ^ seed) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

class Batcher {
  readonly lists = new Map<string, { m: number[]; tint: number[] }>();
  private mat = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private pos = new THREE.Vector3();
  private scl = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  add(piece: string, x: number, y: number, z: number, rot = 0, tint = 1): void {
    let l = this.lists.get(piece);
    if (!l) {
      l = { m: [], tint: [] };
      this.lists.set(piece, l);
    }
    this.quat.setFromAxisAngle(this.up, rot);
    this.mat.compose(this.pos.set(x, y, z), this.quat, this.scl);
    for (let i = 0; i < 16; i++) l.m.push(this.mat.elements[i]);
    l.tint.push(tint);
  }
}

export function assemblePlatform(grid: PlatformGrid, kit: Kit, slabMaterial: THREE.Material, opts: LayoutOptions): Layout {
  const b = new Batcher();
  const w = grid.width, h = grid.height;
  const seed = opts.seed >>> 0;
  const yBase = grid.minLevel * LEVEL_H;
  const pathFromGlb = kit.pieces.get('floor_path')?.fromGlb ?? false;
  const sites: PadSite[] = [];
  const vents: THREE.Vector3[] = [];
  const lamps: LampAnchor[] = [];
  const pillarTops: THREE.Vector3[] = [];
  const v = new THREE.Vector3();

  const nearPortal = (cx: number, cz: number): boolean => {
    for (let s = 0; s < 4; s++) {
      const nx = cx + SIDE_DX[s], nz = cz + SIDE_DZ[s];
      if (grid.inside(nx, nz) && opts.portalCells.has(grid.index(nx, nz))) return true;
    }
    return opts.portalCells.has(grid.index(cx, cz));
  };

  /** A walkable cell within `reach` steps, diagonals included: whatever stands here can cover the units on it. */
  const besidePath = (cx: number, cz: number, reach: number): boolean => {
    for (let dz = -reach; dz <= reach; dz++) for (let dx = -reach; dx <= reach; dx++) if (grid.isWalkable(cx + dx, cz + dz)) return true;
    return false;
  };
  /** Kinds a cell may carry: low pieces beside a path, blocks under 4 m in the second row, tanks, masts and stacks behind. */
  const LOW = [6, 7, 8, 9, 10, 11], SECOND_ROW = [0, 2, 3], ALL_TALL = [0, 1, 2, 3, 4, 5];

  // ── structure blocks: seeded, never the same block next to itself. Beside a path only the low pieces (kinds 6–11)
  const rng = new Rng(seed ^ 0x51ab10c5);
  const blockOf = new Int8Array(grid.count).fill(-1);
  let lastBlock = -1;

  for (let cz = 0; cz < h; cz++) {
    for (let cx = 0; cx < w; cx++) {
      const i = cz * w + cx;
      if (!grid.solid[i]) continue;
      const c = grid.chars[i];
      const L = grid.level[i];
      const y = L * LEVEL_H;
      const x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL;
      const r1 = hash2(cx, cz, seed), r2 = hash2(cx + 91, cz - 37, seed);
      const quarter = Math.floor(r1 * 4) * (Math.PI / 2);
      const tint = 0.72 + 0.1 * r2;
      const ramp = grid.rampSide[i];
      const isPath = grid.isPath(cx, cz);

      // ── floor
      if (ramp >= 0) {
        b.add('ramp', x, y, z, Math.atan2(-SIDE_DX[ramp], -SIDE_DZ[ramp]), tint);
      } else if (isPath) {
        let rot = Math.floor(r1 * 2) * (Math.PI / 2);
        if (pathFromGlb) {
          // art tile has a lane: align it with the travel axis
          const ew = grid.isPath(cx - 1, cz) || grid.isPath(cx + 1, cz);
          const ns = grid.isPath(cx, cz - 1) || grid.isPath(cx, cz + 1);
          rot = ew && !ns ? Math.PI / 2 : 0;
        }
        b.add('floor_path', x, y, z, rot, 1.12 + 0.1 * r2);
      } else if (c === 'o') {
        b.add('floor_open', x, y, z, Math.floor(r1 * 2) * Math.PI, tint);
      } else if (c === 'B') {
        b.add('pad_build', x, y, z, quarter, 0.94 + 0.06 * r2);
      } else if (c === 'H') {
        b.add('floor_court', x, y, z, 0, 1);
      } else {
        b.add(r1 < 0.5 ? 'floor_plain_a' : 'floor_plain_b', x, y, z, quarter, tint);
      }
      if (grid.buildable[i]) sites.push({ cell: i, cx, cz, x, y: grid.surfaceY(cx, cz, x, z), z, isPad: c === 'B' });

      // ── structure block
      if (c === '#') {
        const banned = new Set<number>([lastBlock]);
        if (cx > 0) banned.add(blockOf[i - 1]);
        if (cz > 0) banned.add(blockOf[i - w]);
        // prefer whichever kinds are rarest nearby, so clusters never look copy-pasted
        const near = new Array<number>(BLOCK_PIECES.length + LOW_PIECES.length).fill(0);
        for (let dz = -5; dz <= 0; dz++) for (let dx = -5; dx <= 5; dx++) {
          if (!grid.inside(cx + dx, cz + dz)) continue;
          const k = blockOf[(cz + dz) * w + cx + dx];
          if (k >= 0) near[k]++;
        }
        const kinds = besidePath(cx, cz, 1) ? LOW : besidePath(cx, cz, 2) ? SECOND_ROW : ALL_TALL;
        const free = kinds.filter((k) => !banned.has(k)), allowed = free.length ? free : kinds;
        const fewest = Math.min(...allowed.map((k) => near[k]));
        const pick = rng.pick(allowed.filter((k) => near[k] === fewest));
        blockOf[i] = pick;
        lastBlock = pick;
        const rot = rng.int(0, 3) * (Math.PI / 2);
        b.add(pick < 6 ? BLOCK_PIECES[pick] : LOW_PIECES[pick - 6], x, y, z, rot, 0.86 + 0.14 * r2);
        if (pick === 5) { // the modelled vent stack has its mouths where VENT_STACK_TOPS says, like the stand-in
          for (const t of VENT_STACK_TOPS) vents.push(v.set(t[0], t[1], t[2]).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot).add(new THREE.Vector3(x, y, z)).clone());
        }
      }

      // ── per-side pieces
      for (let s = 0; s < 4; s++) {
        const nx = cx + SIDE_DX[s], nz = cz + SIDE_DZ[s];
        const nSolid = grid.isSolid(nx, nz);
        const j = nSolid ? nz * w + nx : -1;
        const rot = sideAngle(s);

        // path kerbs / thresholds (ramps carry their own stringers)
        if (isPath && ramp < 0) {
          const nPath = nSolid && grid.isPath(nx, nz) && grid.connected(i, j);
          const portalSide = opts.portalCells.has(i) && !nSolid;
          if (!nPath && !portalSide) {
            const nChar = nSolid ? grid.chars[j] : '.';
            if (nSolid && nChar === 'o' && grid.connected(i, j)) b.add('path_threshold', x, y, z, rot);
            else if (!(nSolid && nChar === 'H' && grid.connected(i, j))) b.add('path_kerb', x, y, z, rot);
          }
        }

        // retaining walls where this cell stands above its neighbour (or above the base belt)
        const nLevel = nSolid ? grid.level[j] : grid.minLevel;
        if (nLevel < L) {
          const rampIntoUs = nSolid && grid.rampSide[j] === (s + 2) % 4;
          // a ramp climbing into this cell still needs the wall below its own foot? no: the wedge is solid.
          if (!rampIntoUs) for (let k = 0; k < L - nLevel; k++) b.add('wall', x, y - k * LEVEL_H, z, rot);
        }
        // the open flank of a ramp (neighbour lower or outside) is closed by the ramp's own cheeks

        if (!nSolid) {
          // perimeter: base belt everywhere, a second trim on raised decks, truss underneath
          b.add('edge_straight', x, yBase, z, rot);
          if (L > grid.minLevel && ramp < 0) b.add('edge_straight', x, y, z, rot);
          b.add('underside', x, yBase, z, rot);
          if (!grid.walkable[i] && !nearPortal(cx, cz)) b.add('railing', x, y, z, rot);
        }
      }

      // ── corners
      for (let k = 0; k < 4; k++) {
        const [sa, sb] = CORNER_SIDES[k];
        const ax = cx + SIDE_DX[sa], az = cz + SIDE_DZ[sa];
        const bx = cx + SIDE_DX[sb], bz = cz + SIDE_DZ[sb];
        const dx = cx + SIDE_DX[sa] + SIDE_DX[sb], dz = cz + SIDE_DZ[sa] + SIDE_DZ[sb];
        const outA = !grid.isSolid(ax, az), outB = !grid.isSolid(bx, bz), outD = !grid.isSolid(dx, dz);
        const rot = (k * Math.PI) / 2;
        if (outA && outB) {
          b.add('edge_corner_out', x, yBase, z, rot);
          if (L > grid.minLevel && ramp < 0) b.add('edge_corner_out', x, y, z, rot);
        } else if (!outA && !outB && outD) {
          b.add('edge_corner_in', x, yBase, z, rot);
          if (L > grid.minLevel && grid.levelAt(ax, az) === L && grid.levelAt(bx, bz) === L) b.add('edge_corner_in', x, y, z, rot);
        }
      }
    }
  }

  // ── perimeter vertices: pillars and light posts
  const postSpots: { x: number; z: number; y: number; rot: number; low: boolean }[] = [];
  for (let vz = 0; vz <= h; vz++) {
    for (let vx = 0; vx <= w; vx++) {
      const cells: (readonly [number, number])[] = [[vx - 1, vz - 1], [vx, vz - 1], [vx - 1, vz], [vx, vz]];
      let n = 0, mx = 0, mz = 0, lvl = -1, sameLevel = true, portal = false, path = false, top = 0;
      for (const [cx, cz] of cells) {
        if (!grid.isSolid(cx, cz)) continue;
        n++;
        mx += (cx + 0.5) * CELL;
        mz += (cz + 0.5) * CELL;
        const l = grid.levelAt(cx, cz);
        if (lvl >= 0 && l !== lvl) sameLevel = false;
        lvl = l;
        top = Math.max(top, l);
        if (nearPortal(cx, cz)) portal = true;
        if (grid.isWalkable(cx, cz)) path = true;
      }
      if (n === 0 || n === 4) continue;
      const px = vx * CELL, pz = vz * CELL;
      let ix = mx / n - px, iz = mz / n - pz; // inward
      const il = Math.hypot(ix, iz);
      if (il < 1e-6) continue; // two cells touching diagonally
      ix /= il; iz /= il;
      const isCorner = n === 1 || n === 3;
      if (isCorner || (vx + vz) % 2 === 0) {
        const tx = px + ix * 0.5, tz = pz + iz * 0.5;
        const topY = yBase - SKIRT_H;
        const ground = opts.groundHeightAt ? opts.groundHeightAt(tx, tz) : topY - opts.pillarDepth;
        const segs = Math.max(1, Math.min(48, Math.ceil(topY - ground)));
        for (let k = 0; k < segs; k++) b.add('pillar', tx, topY - k, tz, 0);
        pillarTops.push(new THREE.Vector3(tx, topY, tz));
      }
      if (n === 2 && sameLevel && !portal && Math.abs(ix * iz) < 1e-6) {
        postSpots.push({ x: px - ix * 0.26, z: pz - iz * 0.26, y: lvl * LEVEL_H, rot: Math.atan2(ix, iz), low: path });
      }
    }
  }
  // greedy spacing so lights land every ~12 m around the rim; tall posts first, knee-high lights where the rim is a path
  const accepted: typeof postSpots = [];
  for (const low of [false, true]) for (const p of postSpots) {
    if (p.low === low && accepted.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= 11.5)) accepted.push(p);
  }
  const yAxis = new THREE.Vector3(0, 1, 0);
  const lowLamp = new THREE.Vector3(...PATH_LIGHT_LAMP);
  for (const p of accepted) {
    b.add(p.low ? 'path_light' : 'light_post', p.x, p.y, p.z, p.rot);
    const lamp = (p.low ? lowLamp : kit.lampOffset).clone().applyAxisAngle(yAxis, p.rot).add(v.set(p.x, p.y, p.z));
    const reach = p.low ? 1.3 : 0; // the light of a path light falls on the lane in front of it
    const gx = lamp.x + Math.sin(p.rot) * reach, gz = lamp.z + Math.cos(p.rot) * reach;
    lamps.push({
      pos: lamp, ground: new THREE.Vector3(gx, grid.heightAt(gx, gz), gz),
      light: new THREE.Vector3(gx, p.low ? p.y + 3.4 : lamp.y - 0.35, gz), halo: p.low ? 0.42 : 1,
    });
  }

  // ── bake: instanced meshes for repeated pieces, one merged mesh per material for rare ones
  const group = new THREE.Group();
  group.name = 'platform_kit';
  const color = new THREE.Color();
  const mat4 = new THREE.Matrix4();
  const owned: THREE.BufferGeometry[] = [];
  let drawCalls = 0, instances = 0, triangles = 0;
  const statics = new Map<string, { material: THREE.Material; cast: boolean; geos: THREE.BufferGeometry[] }>();
  for (const [name, list] of b.lists) {
    const piece = kit.pieces.get(name);
    if (!piece) continue;
    const count = list.tint.length;
    const cast = !NO_SHADOW.has(name);
    instances += count;
    triangles += piece.triangles * count;
    // all plain paint and metal of a piece in one draw (materials/composite.ts)
    const { parts } = mergeComposites(piece.parts);
    for (const p of parts) if ('composite' in p) owned.push(p.geometry);
    // turning parts pivot about a point of the piece, which only an instance transform keeps
    if (count <= STATIC_MAX && !parts.some((p) => p.spin)) {
      for (let i = 0; i < count; i++) {
        mat4.fromArray(list.m, i * 16);
        for (const part of parts) {
          const key = `${part.material.uuid}:${cast && part.castShadow ? 1 : 0}`;
          let st = statics.get(key);
          if (!st) {
            st = { material: part.material, cast: cast && part.castShadow, geos: [] };
            statics.set(key, st);
          }
          st.geos.push(part.geometry.clone().applyMatrix4(mat4));
        }
      }
      continue;
    }
    const tinted = list.tint.some((t) => t !== 1);
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geometry, materialTwin(part.material, tinted ? 'tinted' : 'instanced'), count);
      im.name = `kit:${name}:${part.material.name}`;
      (im.instanceMatrix.array as Float32Array).set(list.m);
      im.instanceMatrix.needsUpdate = true;
      if (tinted) {
        for (let i = 0; i < count; i++) im.setColorAt(i, color.setScalar(list.tint[i]));
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
      im.castShadow = cast && part.castShadow;
      im.receiveShadow = true;
      im.computeBoundingBox();
      im.computeBoundingSphere();
      group.add(im);
      drawCalls++;
    }
  }
  for (const st of statics.values()) {
    const merged = st.geos.length === 1 ? st.geos[0] : mergeGeometries(st.geos, false);
    const geos = merged ? [merged] : st.geos;
    if (merged && st.geos.length > 1) for (const g of st.geos) g.dispose();
    for (const geo of geos) {
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, st.material);
      mesh.name = `kit:static:${st.material.name}`;
      mesh.castShadow = st.cast;
      mesh.receiveShadow = true;
      group.add(mesh);
      owned.push(geo);
      drawCalls++;
    }
  }

  // ── deck slab: closes the deck from below and is the floor's shadow caster (floor tiles do not cast)
  {
    const pos: number[] = [], nrm: number[] = [], col: number[] = [], idx: number[] = [];
    for (let cz = 0; cz < h; cz++) for (let cx = 0; cx < w; cx++) {
      const i = cz * w + cx;
      if (!grid.solid[i]) continue;
      const y = grid.level[i] * LEVEL_H - SKIRT_H + 0.02;
      const x0 = cx * CELL, z0 = cz * CELL;
      const base = pos.length / 3;
      pos.push(x0, y, z0, x0 + CELL, y, z0, x0 + CELL, y, z0 + CELL, x0, y, z0 + CELL);
      for (let k = 0; k < 4; k++) { nrm.push(0, -1, 0); col.push(0.55, 0, 0.6, 1); }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    if (idx.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
      geo.setIndex(idx);
      geo.computeBoundingSphere();
      const slab = new THREE.Mesh(geo, slabMaterial);
      slab.name = 'deck_slab';
      slab.castShadow = true;
      slab.receiveShadow = false;
      group.add(slab);
      owned.push(geo);
      drawCalls++;
    }
  }

  return {
    group, lamps, sites, vents, pillarTops,
    stats: { drawCalls, instances, triangles: Math.round(triangles) },
    dispose(): void {
      for (const o of group.children) if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      for (const g of owned) g.dispose();
      group.removeFromParent();
    },
  };
}
