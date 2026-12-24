/**
 * Macro layout: the route of a map drawn on a coarse, non-uniform lattice.
 *
 * Every archetype (and every ATLAS sketch) first becomes a MacroLayout — lattice nodes joined by
 * axis-aligned links, a Hearth node, portals on the lattice boundary, optional open fields and
 * valves. `realise.ts` then stretches the lattice over the real grid with irregular line spacing
 * (2–6 cells), so two lanes on neighbouring lattice lines always have at least one cell between them
 * and any set of links rasterises into a legal, non-touching route.
 */
import type { Rng } from '../core/util';

export const LN = 1; // −z
export const LE = 2; // +x
export const LS = 4; // +z
export const LW = 8; // −x
export type Side = 'N' | 'E' | 'S' | 'W';
const SIDE_BIT: Record<Side, number> = { N: LN, E: LE, S: LS, W: LW };
export const SIDE_VEC: Record<Side, { x: number; z: number }> = { N: { x: 0, z: -1 }, E: { x: 1, z: 0 }, S: { x: 0, z: 1 }, W: { x: -1, z: 0 } };

/** Node occupancy. */
export const FREE = 0;
export const ROUTE = 1;
/** Inside an open field. */
export const FIELD = 2;
/** Kept clear on purpose (ring interiors): never routed through, free for pads. */
export const KEEP = 3;

export interface MacroPortal {
  node: number;
  side: Side;
  kind: 'entrance' | 'exit' | 'gate';
}

export interface MacroField {
  i0: number;
  j0: number;
  i1: number;
  j1: number;
}

export interface LayoutTransform {
  transpose: boolean;
  flipX: boolean;
  flipZ: boolean;
}

export class MacroLayout {
  readonly n: number;
  links: Uint8Array;
  occ: Uint8Array;
  /** Nodes on bare bridges: no pads are placed along links between two bare nodes. */
  bare: Uint8Array;
  hearth = -1;
  portals: MacroPortal[] = [];
  fields: MacroField[] = [];
  /** Links that carry a short open-floor "valve" the player may plug to redirect a loop. */
  valves: Array<[number, number]> = [];
  /** Gap hints: lattice gaps (after column i / row j) that should be wide. */
  wideX: Uint8Array;
  wideZ: Uint8Array;
  tags: string[] = [];

  constructor(readonly nx: number, readonly nz: number) {
    this.n = nx * nz;
    this.links = new Uint8Array(this.n);
    this.occ = new Uint8Array(this.n);
    this.bare = new Uint8Array(this.n);
    this.wideX = new Uint8Array(Math.max(1, nx - 1));
    this.wideZ = new Uint8Array(Math.max(1, nz - 1));
  }

  idx(i: number, j: number): number { return j * this.nx + i; }
  I(n: number): number { return n % this.nx; }
  J(n: number): number { return (n / this.nx) | 0; }
  inb(i: number, j: number): boolean { return i >= 0 && j >= 0 && i < this.nx && j < this.nz; }
  /** Node at (i+di, j+dj) or −1. */
  shift(n: number, di: number, dj: number): number {
    const i = this.I(n) + di;
    const j = this.J(n) + dj;
    return this.inb(i, j) ? this.idx(i, j) : -1;
  }
  free(n: number): boolean { return n >= 0 && this.occ[n] === FREE; }
  /** The four lattice neighbours (N, E, S, W), −1 where outside. */
  neighbours(n: number): [number, number, number, number] {
    return [this.shift(n, 0, -1), this.shift(n, 1, 0), this.shift(n, 0, 1), this.shift(n, -1, 0)];
  }
  adjacent(a: number, b: number): boolean {
    return Math.abs(this.I(a) - this.I(b)) + Math.abs(this.J(a) - this.J(b)) === 1;
  }

  link(a: number, b: number): void {
    const di = this.I(b) - this.I(a);
    const dj = this.J(b) - this.J(a);
    if (Math.abs(di) + Math.abs(dj) !== 1) throw new Error(`lattice link ${a}-${b} is not between neighbours`);
    if (di === 1) { this.links[a] |= LE; this.links[b] |= LW; }
    else if (di === -1) { this.links[a] |= LW; this.links[b] |= LE; }
    else if (dj === 1) { this.links[a] |= LS; this.links[b] |= LN; }
    else { this.links[a] |= LN; this.links[b] |= LS; }
    if (this.occ[a] === FREE || this.occ[a] === KEEP) this.occ[a] = ROUTE;
    if (this.occ[b] === FREE || this.occ[b] === KEEP) this.occ[b] = ROUTE;
  }
  linked(a: number, b: number): boolean {
    if (a < 0 || b < 0 || !this.adjacent(a, b)) return false;
    const di = this.I(b) - this.I(a);
    const dj = this.J(b) - this.J(a);
    const bit = di === 1 ? LE : di === -1 ? LW : dj === 1 ? LS : LN;
    return (this.links[a] & bit) !== 0;
  }
  /** Link consecutive nodes of a walk. */
  addWalk(nodes: readonly number[]): void {
    if (nodes.length === 1 && this.occ[nodes[0]] === FREE) this.occ[nodes[0]] = ROUTE;
    for (let k = 0; k + 1 < nodes.length; k++) this.link(nodes[k], nodes[k + 1]);
  }
  degree(n: number): number {
    const l = this.links[n];
    return (l & 1) + ((l >> 1) & 1) + ((l >> 2) & 1) + ((l >> 3) & 1);
  }

  /** Lattice boundary sides this node sits on. */
  rimSides(n: number): Side[] {
    const out: Side[] = [];
    const i = this.I(n);
    const j = this.J(n);
    if (j === 0) out.push('N');
    if (i === this.nx - 1) out.push('E');
    if (j === this.nz - 1) out.push('S');
    if (i === 0) out.push('W');
    return out;
  }
  /** Rim sides of `n` not yet taken by a portal and not already carrying a link outward (never: rim). */
  freeRimSides(n: number): Side[] {
    return this.rimSides(n).filter((s) => !this.portals.some((p) => p.node === n && p.side === s));
  }
  addPortal(node: number, kind: MacroPortal['kind'], prefer?: Side): boolean {
    const sides = this.freeRimSides(node);
    if (!sides.length) return false;
    const side = prefer && sides.includes(prefer) ? prefer : sides[0];
    this.portals.push({ node, side, kind });
    if (this.occ[node] === FREE) this.occ[node] = ROUTE;
    return true;
  }

  /** Link-steps from the Hearth over the route graph (−1 = not on the route). */
  hearthDist(): Int32Array {
    const d = new Int32Array(this.n).fill(-1);
    if (this.hearth < 0) return d;
    const q = [this.hearth];
    d[this.hearth] = 0;
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      const nb = this.neighbours(a);
      for (let k = 0; k < 4; k++) {
        const b = nb[k];
        if (b >= 0 && d[b] < 0 && (this.links[a] & (1 << k))) { d[b] = d[a] + 1; q.push(b); }
      }
    }
    return d;
  }

  /** Lattice distance (Manhattan) from a node to the nearest existing portal node. */
  portalDistance(n: number): number {
    let best = 99;
    for (const p of this.portals) best = Math.min(best, Math.abs(this.I(p.node) - this.I(n)) + Math.abs(this.J(p.node) - this.J(n)));
    return best;
  }

  /** A copy mirrored / transposed onto another orientation. */
  transformed(t: LayoutTransform): MacroLayout {
    const nx = t.transpose ? this.nz : this.nx;
    const nz = t.transpose ? this.nx : this.nz;
    const out = new MacroLayout(nx, nz);
    const mapIJ = (i: number, j: number): [number, number] => {
      let a = t.transpose ? j : i;
      let b = t.transpose ? i : j;
      if (t.flipX) a = nx - 1 - a;
      if (t.flipZ) b = nz - 1 - b;
      return [a, b];
    };
    const mapNode = (n: number): number => {
      const [a, b] = mapIJ(this.I(n), this.J(n));
      return b * nx + a;
    };
    const mapSide = (s: Side): Side => {
      let r = s;
      if (t.transpose) r = ({ N: 'W', W: 'N', E: 'S', S: 'E' } as const)[r];
      if (t.flipX && (r === 'E' || r === 'W')) r = r === 'E' ? 'W' : 'E';
      if (t.flipZ && (r === 'N' || r === 'S')) r = r === 'N' ? 'S' : 'N';
      return r;
    };
    for (let n = 0; n < this.n; n++) {
      const m = mapNode(n);
      out.occ[m] = this.occ[n];
      out.bare[m] = this.bare[n];
      let bits = 0;
      for (const s of ['N', 'E', 'S', 'W'] as const) if (this.links[n] & SIDE_BIT[s]) bits |= SIDE_BIT[mapSide(s)];
      out.links[m] = bits;
    }
    out.hearth = this.hearth >= 0 ? mapNode(this.hearth) : -1;
    out.portals = this.portals.map((p) => ({ node: mapNode(p.node), side: mapSide(p.side), kind: p.kind }));
    out.fields = this.fields.map((f) => {
      const [a0, b0] = mapIJ(f.i0, f.j0);
      const [a1, b1] = mapIJ(f.i1, f.j1);
      return { i0: Math.min(a0, a1), j0: Math.min(b0, b1), i1: Math.max(a0, a1), j1: Math.max(b0, b1) };
    });
    out.valves = this.valves.map(([a, b]) => [mapNode(a), mapNode(b)]);
    const srcX = t.transpose ? this.wideZ : this.wideX;
    const srcZ = t.transpose ? this.wideX : this.wideZ;
    for (let k = 0; k < nx - 1; k++) out.wideX[k] = srcX[t.flipX ? nx - 2 - k : k] ?? 0;
    for (let k = 0; k < nz - 1; k++) out.wideZ[k] = srcZ[t.flipZ ? nz - 2 - k : k] ?? 0;
    out.tags = this.tags.slice();
    return out;
  }
}

// ───────────────────────────────────────────────────────────── path tools
/**
 * Shortest lattice path from `from` to the first node accepted by `isTarget`, stepping only through
 * nodes accepted by `canUse` (targets themselves may be occupied). Neighbour order is shuffled so
 * equal-length routes vary with the seed. Returns null when unreachable.
 */
export function bfsPath(
  L: MacroLayout, from: number, isTarget: (n: number) => boolean, canUse: (n: number) => boolean, rng: Rng,
): number[] | null {
  if (isTarget(from)) return [from];
  const prev = new Int32Array(L.n).fill(-2);
  prev[from] = -1;
  const q = [from];
  const order = [0, 1, 2, 3];
  for (let h = 0; h < q.length; h++) {
    const a = q[h];
    const nb = L.neighbours(a);
    rng.shuffle(order);
    for (const k of order) {
      const b = nb[k];
      if (b < 0 || prev[b] !== -2) continue;
      if (isTarget(b)) {
        const path = [b];
        for (let c = a; c >= 0; c = prev[c]) path.push(c);
        return path.reverse();
      }
      if (!canUse(b)) continue;
      prev[b] = a;
      q.push(b);
    }
  }
  return null;
}

/**
 * Lengthen a simple path in place by pushing links sideways into free nodes (each push adds two
 * nodes). The endpoints never move. Stops at `targetNodes` or when nothing can be pushed.
 * @param allowed region the detours may use (occupied nodes are never used)
 * @param deepBias 0–1: chance to deepen an existing bump (long fingers) rather than start a new one
 */
export function stretchPath(
  L: MacroLayout, path: number[], targetNodes: number, rng: Rng,
  allowed: (n: number) => boolean = () => true, deepBias = 0.45,
): number[] {
  const own = new Uint8Array(L.n);
  for (const p of path) own[p] = 1;
  const ok = (n: number): boolean => n >= 0 && L.occ[n] === FREE && !own[n] && allowed(n);
  for (let guard = 0; guard < 500 && path.length + 2 <= targetNodes; guard++) {
    const cands: Array<[number, number, number]> = [];
    const deep: Array<[number, number, number]> = [];
    for (let k = 0; k + 1 < path.length; k++) {
      const p = path[k];
      const q = path[k + 1];
      const horizontal = L.J(p) === L.J(q);
      for (const s of [-1, 1]) {
        const a = horizontal ? L.shift(p, 0, s) : L.shift(p, s, 0);
        const b = horizontal ? L.shift(q, 0, s) : L.shift(q, s, 0);
        if (!ok(a) || !ok(b)) continue;
        cands.push([k, a, b]);
        // the link is the top of a bump when both its neighbours leave on the far side
        const back = (n: number): number => (horizontal ? L.shift(n, 0, -s) : L.shift(n, -s, 0));
        if (k > 0 && k + 2 < path.length && path[k - 1] === back(p) && path[k + 2] === back(q)) deep.push([k, a, b]);
      }
    }
    if (!cands.length) break;
    const [k, a, b] = deep.length && rng.chance(deepBias) ? rng.pick(deep) : rng.pick(cands);
    path.splice(k + 1, 0, a, b);
    own[a] = 1;
    own[b] = 1;
  }
  return path;
}

/** Straight run of nodes from a to b (same row or column), inclusive. */
export function straight(L: MacroLayout, a: number, b: number): number[] {
  const out = [a];
  let i = L.I(a);
  let j = L.J(a);
  const ti = L.I(b);
  const tj = L.J(b);
  if (i !== ti && j !== tj) throw new Error('straight(): nodes are not aligned');
  while (i !== ti || j !== tj) {
    i += Math.sign(ti - i);
    j += Math.sign(tj - j);
    out.push(L.idx(i, j));
  }
  return out;
}

/** Erase loops from a walk so every node appears once (keeps the first visit, drops the detour). */
export function loopErase(walk: readonly number[]): number[] {
  const out: number[] = [];
  const at = new Map<number, number>();
  for (const n of walk) {
    const seen = at.get(n);
    if (seen !== undefined) {
      while (out.length > seen + 1) at.delete(out.pop() as number);
    } else {
      at.set(n, out.length);
      out.push(n);
    }
  }
  return out;
}

export interface BranchOptions {
  kind: 'entrance' | 'exit';
  /** Route nodes the branch may join. */
  targetOk: (n: number) => boolean;
  /** Free nodes the branch may run through. */
  allowed?: (n: number) => boolean;
  /** Desired branch length in nodes (stretched when shorter). */
  stretchTo?: number;
  /** Boundary nodes the branch may start from. */
  startOk?: (n: number) => boolean;
  /** Minimum lattice distance from existing portals (default 2). */
  minPortalGap?: number;
  /** Allow putting the portal straight onto a boundary route node (default true; never on the Hearth). */
  direct?: boolean;
}

/**
 * Add a portal with its own arm: start at a boundary node, run through free nodes to the route.
 * A boundary node that already is an acceptable route node gets the portal directly.
 * Returns the arm (boundary → join node) or null when no arm fits.
 */
export function growBranch(L: MacroLayout, rng: Rng, o: BranchOptions): number[] | null {
  const allowed = o.allowed ?? (() => true);
  const gap = o.minPortalGap ?? 2;
  const starts: number[] = [];
  for (let n = 0; n < L.n; n++) {
    if (!L.freeRimSides(n).length || L.portalDistance(n) < gap) continue;
    if (o.startOk && !o.startOk(n)) continue;
    if (L.occ[n] === FREE ? allowed(n) : L.occ[n] === ROUTE && o.direct !== false && n !== L.hearth && o.targetOk(n)) starts.push(n);
  }
  rng.shuffle(starts);
  // prefer starts far from the portals already placed: entrances from different quarters
  starts.sort((a, b) => Math.min(L.portalDistance(b), 6) - Math.min(L.portalDistance(a), 6));
  for (const s of starts.slice(0, 10)) {
    let path: number[] | null;
    if (L.occ[s] === ROUTE) path = [s];
    else path = bfsPath(L, s, (n) => L.occ[n] === ROUTE && o.targetOk(n), (n) => L.occ[n] === FREE && allowed(n), rng);
    if (!path) continue;
    if (o.stretchTo && path.length > 1) stretchPath(L, path, o.stretchTo, rng, allowed);
    L.addWalk(path);
    L.addPortal(s, o.kind);
    return path;
  }
  return null;
}

/** Route `from` → `to` through free nodes, stretch towards `targetNodes`, commit. Null if blocked. */
export function growArm(
  L: MacroLayout, rng: Rng, from: number, to: number, targetNodes: number, allowed: (n: number) => boolean = () => true,
): number[] | null {
  const usable = (n: number): boolean => L.occ[n] === FREE && allowed(n);
  let path: number[] | null;
  if (L.occ[from] === FREE) path = bfsPath(L, from, (n) => n === to, usable, rng);
  else {
    // start is on the route already: leave it through any free neighbour
    path = null;
    const nb = L.neighbours(from).filter((n) => n >= 0 && (n === to || usable(n)));
    rng.shuffle(nb);
    for (const first of nb) {
      const rest = first === to ? [to] : bfsPath(L, first, (n) => n === to, (n) => usable(n) && n !== from, rng);
      if (rest) { path = [from, ...rest]; break; }
    }
  }
  if (!path) return null;
  stretchPath(L, path, targetNodes, rng, allowed);
  L.addWalk(path);
  return path;
}
