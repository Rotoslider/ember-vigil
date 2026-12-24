/** Index-buffer simplification (runs in the LOD worker; falls back to the main thread). */
import { KEEP_GROUP } from './keep';
import { MeshoptSimplifier } from './meshopt_simplifier.js';

export interface SimplifyJob {
  /** xyz triplets. */
  position: Float32Array;
  /** xyz triplets, or null when shading does not matter (shadow casters). */
  normal: Float32Array | null;
  /** Further shaded attributes (vertex colours…), `detailSize` floats per vertex, and their weight. */
  detail: Float32Array | null;
  detailSize: number;
  detailWeight: number;
  /** Vertex groups that move independently (rig bones): simplified one by one so parts never fuse (see keep.ts). */
  group: Float32Array | null;
  index: Uint32Array;
  /** Largest allowed deviation of the surface per level, metres, ascending. */
  errors: number[];
}

/** Weight of a full normal flip relative to the position error, metres. */
const NORMAL_WEIGHT = 0.05;

function reduce(job: SimplifyJob, attributes: Float32Array | null, weights: number[], index: Uint32Array, error: number): Uint32Array {
  if (index.length < 36) return index;
  return attributes
    ? MeshoptSimplifier.simplifyWithAttributes(index, job.position, 3, attributes, weights.length, weights, null, 0, error, ['ErrorAbsolute', 'Permissive', 'Prune', 'Sparse'])[0]
    : MeshoptSimplifier.simplify(index, job.position, 3, 0, error, ['ErrorAbsolute', 'Permissive', 'Prune', 'Sparse'])[0];
}

/** One index list per error; every list references the original vertices. */
export async function simplify(job: SimplifyJob): Promise<Uint32Array[]> {
  await MeshoptSimplifier.ready;
  const groups: Uint32Array[] = [], keep: boolean[] = [];
  if (job.group) {
    const byGroup = new Map<number, number[]>();
    for (let i = 0; i < job.index.length; i += 3) {
      const g = job.group[job.index[i]];
      let list = byGroup.get(g);
      if (!list) byGroup.set(g, list = []);
      list.push(job.index[i], job.index[i + 1], job.index[i + 2]);
    }
    for (const [g, l] of byGroup) { groups.push(Uint32Array.from(l)); keep.push(g >= KEEP_GROUP); }
  } else groups.push(job.index);
  // normals and details interleaved, as the simplifier wants them
  const weights: number[] = [];
  let attributes: Float32Array | null = null;
  if (job.normal) {
    const count = job.position.length / 3, ds = job.detail ? job.detailSize : 0, size = 3 + ds;
    weights.push(NORMAL_WEIGHT, NORMAL_WEIGHT, NORMAL_WEIGHT);
    for (let c = 0; c < ds; c++) weights.push(job.detailWeight);
    attributes = new Float32Array(count * size);
    for (let i = 0; i < count; i++) {
      attributes.set(job.normal.subarray(i * 3, i * 3 + 3), i * size);
      if (job.detail) attributes.set(job.detail.subarray(i * ds, i * ds + ds), i * size + 3);
    }
  }
  const last = [...groups];
  return job.errors.map((error) => {
    const parts = groups.map((g, i) => {
      const r = reduce(job, attributes, weights, g, error);
      return last[i] = r.length === 0 && keep[i] ? last[i] : r;
    });
    const out = new Uint32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  });
}
