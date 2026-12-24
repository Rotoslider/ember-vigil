/**
 * The platform kit: every piece as a list of {geometry, material} parts ready for instancing.
 * For each piece the GLB (docs/ASSET_SPEC.md "Platform kit") is used when it exists; otherwise
 * the procedural fallback is selected automatically. A few pieces are always procedural
 * because the art kit has no equivalent (retaining wall, path kerb, pad bollard, court tile, low dressing).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AssetStoreApi } from '../../core/engine';
import type { PartSpin } from '../../materials';
import { spinOf } from '../staticMeshes';
import type { GeoBuilder } from './geo';
import { PAD_HEIGHT } from './grid';
import type { PlatformMaterials } from './materials';
import * as deck from './procDeck';
import * as edge from './procEdge';
import * as blocks from './procBlocks';
import * as low from './procLow';

export const BLOCK_PIECES = ['block_a', 'block_b', 'block_c', 'block_d', 'block_e', 'block_f'] as const;
/** Dressing for structure cells beside a path: nothing taller than LOW_MAX (procLow.ts). */
export const LOW_PIECES = ['low_a', 'low_b', 'low_c', 'low_d', 'low_e', 'low_f'] as const;
const DRESSING = new Set<string>([...BLOCK_PIECES, ...LOW_PIECES]);

/** piece → GLB file name (without .glb), or null for always-procedural pieces. */
const GLB_NAME: Record<string, string | null> = {
  floor_path: 'kit_floor_path',
  floor_open: 'kit_floor_open',
  floor_plain_a: 'kit_floor_plain_a',
  floor_plain_b: 'kit_floor_plain_b',
  pad_build: 'kit_pad_build',
  edge_straight: 'kit_edge_straight',
  edge_corner_out: 'kit_edge_corner_out',
  edge_corner_in: 'kit_edge_corner_in',
  railing: 'kit_railing',
  ramp: 'kit_ramp',
  pillar: 'kit_pillar',
  underside: 'kit_underside',
  block_a: 'kit_block_a',
  block_b: 'kit_block_b',
  block_c: 'kit_block_c',
  block_d: 'kit_block_d',
  block_e: 'kit_block_e',
  block_f: 'kit_block_f',
  light_post: 'kit_light_post',
  low_a: null, low_b: null, low_c: null, low_d: null, low_e: null, low_f: null,
  path_light: null,
  floor_court: null,
  pad_bollard: null,
  path_kerb: null,
  path_threshold: null,
  wall: null,
};

const PROCEDURAL: Record<string, () => GeoBuilder> = {
  floor_path: deck.floorPath,
  floor_open: deck.floorOpen,
  floor_plain_a: deck.floorPlainA,
  floor_plain_b: deck.floorPlainB,
  floor_court: deck.floorCourt,
  pad_build: deck.padBuild,
  pad_bollard: deck.padBollard,
  path_kerb: deck.pathKerb,
  path_threshold: deck.pathThreshold,
  ramp: deck.ramp,
  wall: deck.wallPanel,
  edge_straight: edge.edgeStraight,
  edge_corner_out: edge.edgeCornerOut,
  edge_corner_in: edge.edgeCornerIn,
  railing: edge.railing,
  pillar: edge.pillar,
  underside: edge.underside,
  light_post: edge.lightPost,
  path_light: edge.pathLight,
  low_a: low.lowCargo,
  low_b: low.lowBattery,
  low_c: low.lowManifold,
  low_d: low.lowDrums,
  low_e: low.lowTurbine,
  low_f: low.lowCables,
  block_a: blocks.blockGenerator,
  block_b: blocks.blockTanks,
  block_c: blocks.blockContainers,
  block_d: blocks.blockPump,
  block_e: blocks.blockAntenna,
  block_f: blocks.blockVents,
};

export const KIT_PIECE_NAMES = Object.keys(PROCEDURAL);
export const KIT_GLB_NAMES = Object.values(GLB_NAME).filter((n): n is string => n !== null);

const LOW_PROP_NAMES = [...new Set(Object.values(low.LOW_PROPS).flat().map((p) => p.glb))];

export interface KitPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  /** Turns about an axis of the piece (generator fan). */
  spin?: PartSpin;
}
export interface KitPiece {
  name: string;
  parts: KitPart[];
  fromGlb: boolean;
  bounds: THREE.Box3;
  triangles: number;
}
export interface Kit {
  pieces: Map<string, KitPiece>;
  /** Height of the build pad's seating surface above the deck. */
  padTop: number;
  /** Lamp head position of the light post in its local space. */
  lampOffset: THREE.Vector3;
  /** Names of pieces that came from GLBs (for the dev HUD / report). */
  glbPieces: string[];
  dispose(): void;
}

function toFloat(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, sizeOut: number, fill: number): THREE.Float32BufferAttribute {
  const n = attr.count;
  const out = new Float32Array(n * sizeOut);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < sizeOut; k++) out[i * sizeOut + k] = k < attr.itemSize ? attr.getComponent(i, k) : fill;
  }
  return new THREE.Float32BufferAttribute(out, sizeOut);
}

/** Flatten a loaded GLB into merged, origin-space geometries grouped by material. */
function partsFromObject(obj: THREE.Object3D, mats: PlatformMaterials): KitPart[] {
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(obj.matrixWorld).invert();
  const groups = new Map<string, { material: THREE.Material; spin?: PartSpin; list: THREE.BufferGeometry[] }>();
  obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    const src = mesh.geometry;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', toFloat(src.attributes.position as THREE.BufferAttribute, 3, 0));
    if (src.attributes.normal) g.setAttribute('normal', toFloat(src.attributes.normal as THREE.BufferAttribute, 3, 0));
    g.setAttribute('color', src.attributes.color ? toFloat(src.attributes.color as THREE.BufferAttribute, 4, 1) : new THREE.Float32BufferAttribute(new Float32Array(src.attributes.position.count * 4).fill(1), 4));
    if (src.index) g.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array), 1));
    else g.setIndex([...Array(src.attributes.position.count).keys()]);
    if (!src.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
    const spin = spinOf(mesh, inv), key = `${material.uuid}${spin ? spin.pivot.toArray().join() : ''}`;
    const group = groups.get(key);
    if (group) group.list.push(g); else groups.set(key, { material, spin, list: [g] });
  });
  const parts: KitPart[] = [];
  for (const { material, spin, list } of groups.values()) {
    const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
    const geos = merged ? [merged] : list;
    if (merged && list.length > 1) for (const g of list) g.dispose();
    const slot = material.name.replace(/\.\d+$/, ''), glow = slot === 'light_strip' ? mats.strip : slot === 'lamp_warm' ? mats.lamp : null;
    for (const geometry of geos) {
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      parts.push({ geometry, material: glow ?? material, castShadow: !glow, spin: glow ? undefined : spin });
    }
  }
  return parts;
}

function partsFromBuilder(g: GeoBuilder, mats: PlatformMaterials, muted: boolean): KitPart[] {
  const parts: KitPart[] = [];
  for (const [slot, geometry] of g.build()) {
    parts.push({ geometry, material: muted ? mats.resolveMuted(slot) : mats.resolve(slot), castShadow: !slot.startsWith('@') });
  }
  return parts;
}

/** Shared scenery models standing on a low piece, in the muted paint of the structure blocks. */
async function propParts(assets: AssetStoreApi, mats: PlatformMaterials, spots: readonly low.PropSpot[]): Promise<KitPart[]> {
  const out: KitPart[] = [];
  const m = new THREE.Matrix4();
  for (const s of spots) {
    if (!assets.has(s.glb)) continue;
    try {
      const parts = partsFromObject(await assets.load(s.glb), mats);
      m.compose(new THREE.Vector3(s.x, s.y, s.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot), new THREE.Vector3(s.scale, s.scale, s.scale));
      for (const p of parts) {
        p.geometry.applyMatrix4(m);
        p.geometry.computeBoundingBox();
        p.geometry.computeBoundingSphere();
        out.push({ ...p, material: mats.mute(p.material) });
      }
    } catch { /* the tray looks finished without it */ }
  }
  return out;
}

function finish(name: string, parts: KitPart[], fromGlb: boolean): KitPiece {
  const bounds = new THREE.Box3();
  let triangles = 0;
  for (const p of parts) {
    if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
    bounds.union(p.geometry.boundingBox as THREE.Box3);
    triangles += (p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count) / 3;
  }
  return { name, parts, fromGlb, bounds, triangles };
}

/** Height (above the deck) carrying the most upward-facing area near the pad centre. */
function measurePadTop(piece: KitPiece): number {
  const buckets = new Map<number, number>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const part of piece.parts) {
    const pos = part.geometry.attributes.position;
    const idx = part.geometry.index;
    if (!idx) continue;
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(pos, idx.getX(i));
      b.fromBufferAttribute(pos, idx.getX(i + 1));
      c.fromBufferAttribute(pos, idx.getX(i + 2));
      n.subVectors(b, a).cross(c.clone().sub(a));
      const area = n.length() * 0.5;
      if (area < 1e-8 || n.y / (area * 2) < 0.95) continue;
      const mx = (a.x + b.x + c.x) / 3, mz = (a.z + b.z + c.z) / 3, my = (a.y + b.y + c.y) / 3;
      if (Math.hypot(mx, mz) > 1.4 || my < 0.05 || my > 0.6) continue;
      const key = Math.round(my * 100);
      buckets.set(key, (buckets.get(key) ?? 0) + area);
    }
  }
  let best = -1, bestArea = 0;
  for (const [k, area] of buckets) if (area > bestArea) { bestArea = area; best = k; }
  return best > 0 ? best / 100 : PAD_HEIGHT;
}

/** Find the emissive lamp of a GLB light post (centroid of its light_strip / emissive parts). */
function measureLamp(piece: KitPiece): THREE.Vector3 | null {
  const box = new THREE.Box3();
  for (const part of piece.parts) {
    const n = part.material.name.replace(/\.\d+$/, '');
    if (n === 'platform_strip' || n === 'platform_lamp' || n.startsWith('emissive') || n === 'light_strip') {
      box.union(part.geometry.boundingBox as THREE.Box3);
    }
  }
  if (box.isEmpty()) return null;
  // the lamp is the highest emissive cluster: take the top of the emissive bounds
  const c = box.getCenter(new THREE.Vector3());
  c.y = box.max.y - Math.min(0.2, (box.max.y - box.min.y) * 0.5);
  return c;
}

export async function loadKit(assets: AssetStoreApi, mats: PlatformMaterials, opts?: { forceProcedural?: boolean }): Promise<Kit> {
  const pieces = new Map<string, KitPiece>();
  const glbPieces: string[] = [];
  if (!opts?.forceProcedural) await assets.preload([...KIT_GLB_NAMES, ...LOW_PROP_NAMES]);
  for (const name of KIT_PIECE_NAMES) {
    const glb = GLB_NAME[name];
    const muted = DRESSING.has(name);
    let piece: KitPiece | null = null;
    if (glb && !opts?.forceProcedural && assets.has(glb)) {
      try {
        const obj = await assets.load(glb);
        const parts = partsFromObject(obj, mats);
        if (muted) for (const p of parts) p.material = mats.mute(p.material);
        if (parts.length) {
          piece = finish(name, parts, true);
          glbPieces.push(name);
        }
      } catch {
        piece = null;
      }
    }
    if (!piece) {
      const parts = partsFromBuilder(PROCEDURAL[name](), mats, muted);
      if (!opts?.forceProcedural) parts.push(...await propParts(assets, mats, low.LOW_PROPS[name] ?? []));
      piece = finish(name, parts, false);
    }
    pieces.set(name, piece);
  }
  const pad = pieces.get('pad_build') as KitPiece;
  const post = pieces.get('light_post') as KitPiece;
  const lamp = post.fromGlb ? measureLamp(post) : null;
  return {
    pieces,
    padTop: pad.fromGlb ? measurePadTop(pad) : PAD_HEIGHT,
    lampOffset: lamp ?? new THREE.Vector3(...edge.LIGHT_POST_LAMP),
    glbPieces,
    dispose(): void {
      for (const p of pieces.values()) for (const part of p.parts) part.geometry.dispose();
    },
  };
}
