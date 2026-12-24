/**
 * Level of detail for models, driven by what a pixel covers.
 *
 * `requestLods(geometry, errors)` simplifies in a worker and returns a LodSet that starts with the full mesh only and
 * fills in when the worker is done (nothing waits for it). Levels are index buffers over the original vertices:
 * `set.pick(distance)` gives the coarsest one whose surface deviates by less than about a pixel at that distance.
 * `lodView` holds the camera and tier; the engine writes it every frame.
 */
import * as THREE from 'three';
import { simplify, type SimplifyJob } from './simplify';
export { KEEP_GROUP } from './keep';

export const lodView = {
  x: 0, y: 0, z: 0,
  /** Metres covered by one pixel per metre of distance, times the tier's bias. */
  metresPerPixel: 0.0006,
  /** The same for creatures and other rigs that move about: never finer than a 1440-line picture asks for. Their triangles are
   *  the smallest on the screen (less than a pixel each at 4K), and nobody can count them on something that walks. */
  metresPerPixelMoving: 0.0006,
  /** Texels along one side of a shadow cascade: casters need no more detail than one of them. */
  shadowMapSize: 2048,
};

/** Distance from the camera to a point. */
export function viewDistance(x: number, y: number, z: number): number {
  return Math.hypot(x - lodView.x, y - lodView.y, z - lodView.z);
}

export class LodSet {
  /** Ascending error; entry 0 is the original index. */
  readonly levels: { error: number; index: THREE.BufferAttribute }[] = [];
  readonly ready: Promise<void>;
  private last = 0;

  constructor(base: THREE.BufferAttribute, work: Promise<Uint32Array[]>, errors: readonly number[], vertices: number, vanish: boolean, private readonly moving = false) {
    this.levels.push({ error: 0, index: base });
    this.ready = work.then((lists) => {
      let prev = base.count;
      lists.forEach((l, i) => {
        // a level that saves less than a fifth is not worth a buffer
        // (nothing left at all: only parts that may vanish get an empty level)
        if (prev === 0 || l.length > prev * 0.8 || (l.length === 0 && !vanish)) return;
        prev = l.length;
        this.levels.push({ error: errors[i], index: new THREE.BufferAttribute(vertices > 65535 ? l : Uint16Array.from(l), 1) });
      });
    }, (e: unknown) => { console.warn('[lod] simplification failed, drawing full detail', e); });
  }

  /** Coarsest level whose error stays below `metres`. */
  forError(metres: number): THREE.BufferAttribute {
    let i = this.levels.length - 1;
    while (i > 0 && this.levels[i].error > metres) i--;
    return this.levels[i].index;
  }

  /** Level for an object this far away, with some hysteresis so a drifting camera does not flicker between two. */
  pick(distance: number): THREE.BufferAttribute {
    const m = distance * (this.moving ? lodView.metresPerPixelMoving : lodView.metresPerPixel);
    let i = Math.min(this.last, this.levels.length - 1);
    while (i > 0 && this.levels[i].error > m * 1.08) i--;
    while (i < this.levels.length - 1 && this.levels[i + 1].error <= m) i++;
    this.last = i;
    return this.levels[i].index;
  }

  /** Level for casting into a cascade: no finer than its map can hold or the camera can tell. */
  forShadow(distance: number, cascade: THREE.Camera, least = 0): THREE.BufferAttribute {
    const c = cascade as THREE.OrthographicCamera;
    const texel = c.isOrthographicCamera ? (c.right - c.left) / lodView.shadowMapSize : 0;
    return this.forError(Math.max(distance * lodView.metresPerPixel * 1.5, texel * 1.25, least));
  }
}

/** Let a shadow caster choose its level for every cascade it is drawn into. `distance` = nearest copy to the camera,
 *  `least` = deviation that is always fine, metres. */
export function castWithLod(mesh: THREE.Mesh, lods: LodSet, distance: () => number, least = 0): void {
  mesh.onBeforeShadow = (_renderer, _object, _camera, shadowCamera) => { mesh.geometry.index = lods.forShadow(distance(), shadowCamera, least); };
}

// ───────────────────────────────────────────────────────────── worker pool

const WORKERS = 2;
const pool: Worker[] = [];
const waiting = new Map<number, { resolve(l: Uint32Array[]): void; reject(e: unknown): void }>();
let nextId = 0;
let broken = typeof Worker === 'undefined';

function workerFor(id: number): Worker | null {
  if (broken) return null;
  try {
    while (pool.length < WORKERS) {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'ev-lod' });
      w.onmessage = (e: MessageEvent<{ id: number; levels?: Uint32Array[]; error?: string }>) => {
        const p = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if (e.data.levels) p?.resolve(e.data.levels); else p?.reject(e.data.error);
      };
      w.onerror = (e) => { broken = true; for (const p of waiting.values()) p.reject(e.message); waiting.clear(); };
      pool.push(w);
    }
    return pool[id % WORKERS];
  } catch {
    broken = true;
    return null;
  }
}

function run(job: SimplifyJob): Promise<Uint32Array[]> {
  const id = nextId++;
  const w = workerFor(id);
  if (!w) return typeof document === 'undefined' ? Promise.resolve([]) : simplify(job);
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    w.postMessage({ id, job });
  });
}

function floats(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, size: number): Float32Array {
  const out = new Float32Array(a.count * size);
  for (let i = 0; i < a.count; i++) for (let c = 0; c < size; c++) out[i * size + c] = a.getComponent(i, c);
  return out;
}

type Attr = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
/** Extra attributes hold masks that shaders threshold: a small step in them shows, so they count tenfold. */
const EXTRA_GAIN = 10;
/** The first three components of one or two attributes, per vertex. */
function interleave(a: Attr, b: Attr | null): Float32Array {
  const A = floats(a, 3);
  if (!b) return A;
  const B = floats(b, 3).map((v) => v * EXTRA_GAIN), out = new Float32Array(A.length * 2);
  for (let i = 0; i < a.count; i++) { out.set(A.subarray(i * 3, i * 3 + 3), i * 6); out.set(B.subarray(i * 3, i * 3 + 3), i * 6 + 3); }
  return out;
}

export interface LodOptions {
  /** Attribute naming the rig bone of each vertex. `aBone` marks a rig that moves about (see `metresPerPixelMoving`). */
  groupAttribute?: string;
  /** Ignore normals (shadow casters). */
  shadow?: boolean;
  /** A second vec3 attribute to preserve along with the vertex colour. */
  extraAttribute?: string;
  /** The mesh may disappear once all of it is smaller than the allowed error (never for lights and eyes). */
  vanish?: boolean;
  /** Weight of vertex colour changes, metres per full step (default 0.05; raise it where colours carry the look). */
  colorWeight?: number;
}

const cache = new WeakMap<THREE.BufferGeometry, Map<string, LodSet>>();
const named = new Map<string, LodSet>();

/**
 * LOD index buffers for a geometry. Cached per geometry, and under `key` across rebuilds of identical geometry
 * (a mission's merged enemy meshes): the cached indices then apply to the new vertices too.
 */
export function requestLods(geo: THREE.BufferGeometry, errors: readonly number[], opts: LodOptions = {}, key?: string): LodSet {
  const pos = geo.getAttribute('position');
  const base = geo.index ?? new THREE.BufferAttribute(Uint32Array.from({ length: pos.count }, (_, i) => i), 1);
  const tag = `${errors.join()}|${opts.shadow ? 's' : ''}`;
  const full = key ? `${key}|${pos.count}|${base.count}|${tag}` : '';
  const hit = full ? named.get(full) : cache.get(geo)?.get(tag);
  if (hit) return hit;
  const nor = opts.shadow ? null : geo.getAttribute('normal');
  const col = opts.shadow ? null : geo.getAttribute('color') ?? null;
  const extra = opts.shadow || !opts.extraAttribute ? null : geo.getAttribute(opts.extraAttribute) ?? null;
  const grp = opts.groupAttribute ? geo.getAttribute(opts.groupAttribute) : null;
  const set = new LodSet(base, run({
    position: floats(pos, 3), normal: nor ? floats(nor, 3) : null,
    detail: col ? interleave(col, extra) : null, detailSize: extra ? 6 : 3, detailWeight: opts.colorWeight ?? 0.05, group: grp ? floats(grp, 1) : null,
    index: Uint32Array.from(base.array), errors: [...errors],
  }), errors, pos.count, opts.vanish === true, opts.groupAttribute === 'aBone' && !opts.shadow);
  if (full) named.set(full, set);
  else {
    let m = cache.get(geo);
    if (!m) cache.set(geo, m = new Map());
    m.set(tag, set);
  }
  return set;
}
