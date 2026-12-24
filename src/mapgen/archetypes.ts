/**
 * Route archetypes. Each builder draws a MacroLayout on an nu × nv lattice in a canonical
 * orientation (procedural.ts mirrors / transposes the result), aiming for `targetNodes` lattice
 * nodes on the main entrance → Hearth run. Builders return null when the lattice is too cramped for
 * the request; the caller retries with the next sub-seed.
 */
import { clamp, type Rng } from '../core/util';
import {
  FIELD, FREE, KEEP, MacroLayout, ROUTE, bfsPath, growArm, growBranch, straight, stretchPath, type Side,
} from './lattice';

export const ARCHETYPES = [
  'serpentine', 'spiral', 'crossroads', 'twin_lanes', 'open_field', 'islands', 'gauntlet_loop', 'ring',
] as const;
export type Archetype = (typeof ARCHETYPES)[number];

export const ARCHETYPE_INFO: Record<Archetype, { label: string; blurb: string }> = {
  serpentine: { label: 'Serpentine', blurb: 'one long road folding back on itself in switchbacks; side doors for extra entrances' },
  spiral: { label: 'Spiral', blurb: 'the road winds inward to a Hearth at the centre; the way out is a counter-spiral, a spur or the same gate' },
  crossroads: { label: 'Crossroads', blurb: 'roads from different sides meet at a junction beside the Hearth' },
  twin_lanes: { label: 'Twin Lanes', blurb: 'two parallel lanes merge into one trunk that runs to the Hearth' },
  open_field: { label: 'Open Field', blurb: 'a wide open floor the Warden may maze freely, with short gauntlets either side' },
  islands: { label: 'Islands & Bridges', blurb: 'fortified islands joined by long bare bridges with nowhere to build' },
  gauntlet_loop: { label: 'Gauntlet Loop', blurb: 'a gauntlet that splits around a kill island and rejoins; valves let the Warden close one side' },
  ring: { label: 'Ring', blurb: 'a ring road circles the Hearth; every road feeds the ring and a single spoke leads in' },
};

export type ExitMode = 'through' | 'return' | 'gate' | 'auto';

export interface BuildCtx {
  nx: number;
  nz: number;
  rng: Rng;
  entrances: 1 | 2 | 3;
  exits: 1 | 2;
  /** Lattice nodes wanted on the main entrance → Hearth run. */
  targetNodes: number;
  /** 0–1 amount of open floor. */
  openField: number;
  exitMode: ExitMode;
}

type Builder = (c: BuildCtx) => MacroLayout | null;

const countEntrances = (L: MacroLayout): number => L.portals.filter((p) => p.kind !== 'exit').length;
const countExits = (L: MacroLayout): number => L.portals.filter((p) => p.kind !== 'entrance').length;

/** Side door: a new entrance arm joining the route far enough from the Hearth to be a real run. */
function addEntrance(L: MacroLayout, c: BuildCtx, allowed?: (n: number) => boolean): boolean {
  const d = L.hearthDist();
  let far = 0;
  for (let n = 0; n < L.n; n++) far = Math.max(far, d[n]);
  const exitOnly = exitOnlyNodes(L, d);
  for (const lo of [Math.max(3, Math.round(far * 0.4)), 3, 2]) {
    const want = Math.max(2, Math.round(c.targetNodes * 0.45));
    const arm = growBranch(L, c.rng, {
      kind: 'entrance',
      targetOk: (n) => d[n] >= lo && d[n] <= Math.max(lo, Math.round(far * 0.9)) && !exitOnly[n],
      allowed,
      stretchTo: want,
    });
    if (arm) return true;
  }
  return false;
}

/** Nodes that only lead to an exit (an entrance joining there would be a dead-end start). */
function exitOnlyNodes(L: MacroLayout, d: Int32Array): Uint8Array {
  const out = new Uint8Array(L.n);
  for (const p of L.portals) {
    if (p.kind !== 'exit') continue;
    // walk from the exit portal towards the Hearth until the first junction
    let n = p.node;
    let prev = -1;
    for (let guard = 0; guard < L.n; guard++) {
      if (n === L.hearth || L.degree(n) > 2) break;
      out[n] = 1;
      const next = L.neighbours(n).find((m, k) => m >= 0 && m !== prev && (L.links[n] & (1 << k)) !== 0 && d[m] < d[n]);
      if (next === undefined) break;
      prev = n;
      n = next;
    }
  }
  return out;
}

/** A spur to a new exit portal: carriers back-track part of the route, then peel off. */
function addExit(L: MacroLayout, c: BuildCtx, minBack = 2, allowed?: (n: number) => boolean): boolean {
  const d = L.hearthDist();
  let far = 0;
  for (let n = 0; n < L.n; n++) far = Math.max(far, d[n]);
  for (const [lo, hi] of [[Math.max(minBack, Math.round(far * 0.3)), Math.round(far * 0.8)], [minBack, far], [1, far]]) {
    const arm = growBranch(L, c.rng, {
      kind: 'exit',
      targetOk: (n) => d[n] >= lo && d[n] <= hi,
      allowed,
      stretchTo: Math.max(3, Math.round(c.targetNodes * 0.2)),
    });
    if (arm) return true;
  }
  return false;
}

/** Make sure the layout has the requested number of entrances and exits. */
export function finishPortals(L: MacroLayout, c: BuildCtx): boolean {
  for (let guard = 0; countEntrances(L) < c.entrances && guard < 4; guard++) if (!addEntrance(L, c)) return false;
  for (let guard = 0; countExits(L) < c.exits && guard < 4; guard++) if (!addExit(L, c)) return false;
  return countEntrances(L) >= c.entrances && countExits(L) >= c.exits && L.hearth >= 0;
}

/** Give `node` a portal; when it is not on the lattice boundary, run a short arm out to it first. */
function extendToRim(L: MacroLayout, node: number, kind: 'entrance' | 'exit' | 'gate', rng: Rng, prefer?: Side): boolean {
  if (L.freeRimSides(node).length) return L.addPortal(node, kind, prefer);
  const nb = L.neighbours(node).filter((n) => n >= 0 && L.occ[n] === FREE);
  rng.shuffle(nb);
  let best: number[] | null = null;
  for (const first of nb) {
    const path = bfsPath(L, first, (n) => L.occ[n] === FREE && L.freeRimSides(n).length > 0, (n) => L.occ[n] === FREE, rng);
    if (path && (!best || path.length < best.length)) best = path;
  }
  if (!best) return false;
  L.addWalk([node, ...best]);
  return L.addPortal(best[best.length - 1], kind, prefer);
}

function chooseRows(nv: number, count: number, rng: Rng): number[] {
  const rows = Array.from({ length: nv }, (_, k) => k);
  while (rows.length > count) rows.splice(rng.int(0, rows.length - 1), 1);
  return rows;
}

// ───────────────────────────────────────────────────────────── serpentine
const serpentine: Builder = (c) => {
  const { nx: nu, nz: nv, rng } = c;
  const L = new MacroLayout(nu, nv);
  const through = c.exitMode === 'auto' ? rng.chance(0.6) : c.exitMode === 'through';
  const hearthFrac = through ? rng.range(0.66, 0.8) : 1;
  const total = Math.round(c.targetNodes / hearthFrac);
  let lanes = clamp(Math.round(total / nu), 2, nv);
  if (lanes < nv && rng.chance(0.5)) lanes++;
  const span = clamp(Math.round(total / lanes), Math.min(4, nu), nu);
  const rows = chooseRows(nv, lanes, rng);
  const u0 = rng.int(0, nu - span);
  const u1 = u0 + span - 1;
  const stagger = span >= 5 ? rng.range(0, 0.55) : 0;
  const fromNorth = rows[0] === 0 && u0 > 0;
  const path: number[] = [];
  let u = fromNorth ? u0 : 0;
  let dir = 1;
  path.push(L.idx(u, rows[0]));
  for (let k = 0; k < lanes; k++) {
    const row = rows[k];
    let end: number;
    if (k === lanes - 1) end = through ? (dir > 0 ? nu - 1 : 0) : dir > 0 ? u1 : u0;
    else end = dir > 0 ? u1 - (rng.chance(stagger) ? 1 : 0) : u0 + (rng.chance(stagger) ? 1 : 0);
    if (end === u) end = dir > 0 ? Math.min(nu - 1, u + 1) : Math.max(0, u - 1);
    while (u !== end) { u += Math.sign(end - u); path.push(L.idx(u, row)); }
    if (k < lanes - 1) for (let j = row + 1; j <= rows[k + 1]; j++) path.push(L.idx(u, j));
    dir = -dir;
  }
  L.addWalk(path);
  if (!L.addPortal(path[0], 'entrance', fromNorth ? 'N' : 'W')) return null;
  if (through) {
    const h = clamp(Math.round(hearthFrac * (path.length - 1)), 2, path.length - 3);
    L.hearth = path[h];
    if (!extendToRim(L, path[path.length - 1], 'exit', rng)) return null;
  } else {
    L.hearth = path[path.length - 1];
  }
  L.tags.push(through ? 'through' : 'return');
  return finishPortals(L, c) ? L : null;
};

// ───────────────────────────────────────────────────────────── spiral
/** Clockwise inward turtles on a su × sv rectangle; each stops when boxed in. */
function turtleSpiral(su: number, sv: number, starts: Array<{ i: number; j: number; dir: number }>): number[][] {
  const DI = [1, 0, -1, 0];
  const DJ = [0, 1, 0, -1];
  const seen = new Uint8Array(su * sv);
  const paths = starts.map((s) => { seen[s.j * su + s.i] = 1; return [s.j * su + s.i]; });
  const state = starts.map((s) => ({ ...s, alive: true }));
  for (let guard = 0; guard < su * sv + 4 && state.some((s) => s.alive); guard++) {
    state.forEach((s, t) => {
      if (!s.alive) return;
      for (let turn = 0; turn < 2; turn++) {
        const d = (s.dir + turn) % 4;
        const ni = s.i + DI[d];
        const nj = s.j + DJ[d];
        if (ni < 0 || nj < 0 || ni >= su || nj >= sv || seen[nj * su + ni]) continue;
        s.i = ni; s.j = nj; s.dir = d;
        seen[nj * su + ni] = 1;
        paths[t].push(nj * su + ni);
        return;
      }
      s.alive = false;
    });
  }
  return paths;
}

const spiral: Builder = (c) => {
  const { nx: nu, nz: nv, rng } = c;
  const L = new MacroLayout(nu, nv);
  const roll = rng.next();
  const variant = c.exitMode === 'gate' ? 'gate' : c.exitMode === 'through' ? 'double' : c.exitMode === 'return' ? 'spur'
    : roll < 0.45 ? 'double' : roll < 0.8 ? 'spur' : 'gate';
  if (variant === 'double') {
    // two interleaved arms: in from one corner, out to the opposite one
    const scale = Math.sqrt((2 * c.targetNodes) / (nu * nv));
    const su = scale >= 0.9 ? nu : clamp(Math.round(nu * scale), 4, nu);
    const sv = scale >= 0.9 ? nv : clamp(Math.round(nv * scale), 3, nv);
    const [a, b] = turtleSpiral(su, sv, [{ i: 0, j: 0, dir: 0 }, { i: su - 1, j: sv - 1, dir: 2 }]);
    const toL = (n: number): number => L.idx(n % su, (n / su) | 0);
    const A = a.map(toL);
    const B = b.map(toL);
    let best: [number, number] | null = null;
    for (let ia = A.length - 1; ia >= 2; ia--) {
      for (let ib = B.length - 1; ib >= 1; ib--) {
        if (L.adjacent(A[ia], B[ib]) && (!best || ia + ib > best[0] + best[1])) best = [ia, ib];
      }
    }
    if (!best) return null;
    const inArm = A.slice(0, best[0] + 1);
    const outArm = B.slice(0, best[1] + 1);
    L.addWalk(inArm);
    L.addWalk(outArm);
    L.link(inArm[inArm.length - 1], outArm[outArm.length - 1]);
    L.hearth = inArm[inArm.length - 1];
    if (!L.addPortal(inArm[0], 'entrance', rng.chance(0.5) ? 'W' : 'N')) return null;
    if (!extendToRim(L, outArm[0], 'exit', rng, rng.chance(0.5) ? 'E' : 'S')) return null;
  } else {
    // single arm with a free lattice line between turns: wide bands for batteries and perches
    const scale = Math.sqrt((2 * c.targetNodes) / (nu * nv));
    const su = scale >= 0.92 ? nu : clamp(Math.round(nu * scale), 5, nu);
    const sv = scale >= 0.92 ? nv : clamp(Math.round(nv * scale), 3, nv);
    const cu = Math.ceil(su / 2);
    const cv = Math.ceil(sv / 2);
    if (cu < 2 || cv < 2) return null;
    const [coarse] = turtleSpiral(cu, cv, [{ i: 0, j: 0, dir: 0 }]);
    const path: number[] = [];
    for (let k = 0; k < coarse.length; k++) {
      const node = L.idx((coarse[k] % cu) * 2, ((coarse[k] / cu) | 0) * 2);
      if (k > 0) path.push(...straight(L, path[path.length - 1], node).slice(1));
      else path.push(node);
    }
    L.addWalk(path);
    L.hearth = path[path.length - 1];
    if (!L.addPortal(path[0], variant === 'gate' ? 'gate' : 'entrance', rng.chance(0.5) ? 'W' : 'N')) return null;
    if (variant === 'spur') {
      // peel off somewhere on the outer turn: carriers run most of the spiral back out
      const d = L.hearthDist();
      const far = d[path[0]];
      const arm = growBranch(L, rng, { kind: 'exit', targetOk: (n) => d[n] >= far * 0.5 && d[n] <= far * 0.9, stretchTo: 3 });
      if (!arm) return null;
    }
  }
  L.tags.push(variant);
  return finishPortals(L, c) ? L : null;
};

// ───────────────────────────────────────────────────────────── crossroads
const crossroads: Builder = (c) => {
  const { nx: nu, nz: nv, rng } = c;
  if (nu < 6 || nv < 3) return null;
  const L = new MacroLayout(nu, nv);
  const t = nu >= 8 ? rng.int(1, 2) : 1;
  const ci = clamp(Math.floor((nu - 1) / 2) - (c.entrances === 3 ? 1 : rng.int(0, 1)), 2, nu - 2 - t);
  const cj = clamp(Math.floor((nv - 1) / 2) + (nv % 2 === 0 ? rng.int(0, 1) : 0), 1, nv - 2);
  const J = L.idx(ci, cj);
  const H = L.idx(ci + t, cj);
  L.addWalk(straight(L, J, H));
  L.hearth = H;
  const east = L.idx(nu - 1, cj);
  const slots: Array<{ side: Side; region: (n: number) => boolean; starts: number[] }> = [
    { side: 'W', region: (n) => L.I(n) < ci, starts: Array.from({ length: nv }, (_, j) => L.idx(0, j)) },
    { side: 'N', region: (n) => L.J(n) < cj && L.I(n) >= ci, starts: Array.from({ length: nu - ci }, (_, k) => L.idx(ci + k, 0)) },
    { side: 'S', region: (n) => L.J(n) > cj && L.I(n) >= ci, starts: Array.from({ length: nu - ci }, (_, k) => L.idx(ci + k, nv - 1)) },
  ];
  // the west slot has the most room: always use it first, then shuffle north/south
  const order = [slots[0], ...rng.shuffle([slots[1], slots[2]])];
  const exitThrough = c.entrances === 3 || c.exitMode === 'through' || (c.exitMode === 'auto' && rng.chance(0.7));
  const armTarget = Math.max(3, c.targetNodes - t - 1);
  const grow = (slot: (typeof slots)[number], kind: 'entrance' | 'exit', target: number): boolean => {
    const starts = slot.starts.filter((n) => L.occ[n] === FREE);
    rng.shuffle(starts);
    // start away from the junction line so the arm has to wind
    starts.sort((a, b) => (Math.abs(L.J(b) - cj) + Math.abs(L.I(b) - ci)) - (Math.abs(L.J(a) - cj) + Math.abs(L.I(a) - ci)));
    for (const s of starts.slice(0, 3)) {
      const arm = growArm(L, rng, s, J, target, slot.region);
      if (arm) return L.addPortal(s, kind, slot.side);
    }
    return false;
  };
  let used = 0;
  // three roads leave no room for a way out afterwards: then it is laid first
  const exitFirst = exitThrough && c.entrances === 3;
  const roads = (): boolean => { for (; used < c.entrances; used++) if (!grow(order[used], 'entrance', armTarget)) return false; return true; };
  if (!exitFirst && !roads()) return null;
  if (exitThrough) {
    // out past the Hearth, winding where the roads have left room: a straight spur would be too short to win anything back on
    const wound = growBranch(L, rng, {
      kind: 'exit', targetOk: (n) => n === H, allowed: (n) => L.I(n) > ci + t || (L.I(n) === ci + t && L.J(n) !== cj),
      startOk: (n) => L.I(n) > ci + t, stretchTo: Math.max(4, Math.round(c.targetNodes * 0.35)), minPortalGap: 1, direct: false,
    });
    // boxed in by the roads: carriers turn back along one of them and peel off
    if (!wound && (exitFirst || !addExit(L, c, 3))) {
      if (straight(L, H, east).slice(1).some((n) => L.occ[n] !== FREE)) return null;
      L.addWalk(straight(L, H, east));
      if (!L.addPortal(east, 'exit', 'E')) return null;
    }
  }
  if (exitFirst && !roads()) return null;
  for (; used < 3 && countExits(L) < c.exits; used++) {
    if (!grow(order[used], 'exit', Math.max(3, Math.round(c.targetNodes * 0.45)))) return null;
  }
  L.tags.push(exitThrough ? 'through' : 'return');
  return finishPortals(L, c) ? L : null;
};

// ───────────────────────────────────────────────────────────── twin lanes
const twinLanes: Builder = (c) => {
  const { nx: nu, nz: nv, rng } = c;
  if (nu < 6 || nv < 3) return null;
  const L = new MacroLayout(nu, nv);
  const mid = Math.floor((nv - 1) / 2);
  const mi = clamp(Math.round((nu - 1) * rng.range(0.42, 0.58)), 2, nu - 3);
  const M = L.idx(mi, mid);
  L.occ[M] = ROUTE;
  const laneTarget = Math.max(3, Math.round(c.targetNodes * 0.58));
  const trunkTarget = Math.max(3, c.targetNodes - laneTarget);
  // trunk first: M → Hearth, east of the merge
  const hi = rng.int(Math.min(nu - 2, mi + 2), nu - 2);
  const hj = rng.int(0, nv - 1);
  const H = L.idx(hi, hj);
  const trunk = growArm(L, rng, M, H, trunkTarget, (n) => L.I(n) > mi);
  if (!trunk) return null;
  L.hearth = H;
  const upper = (n: number): boolean => L.J(n) < mid && L.I(n) <= mi;
  const lower = (n: number): boolean => L.J(n) > mid && L.I(n) <= mi;
  const lane = (region: (n: number) => boolean, rows: number[], kind: 'entrance' | 'exit'): boolean => {
    rng.shuffle(rows);
    for (const j of rows) {
      const s = L.idx(0, j);
      if (L.occ[s] !== FREE) continue;
      const arm = growArm(L, rng, s, M, laneTarget, region);
      if (arm) return L.addPortal(s, kind, 'W');
    }
    return false;
  };
  const upperRows = Array.from({ length: mid }, (_, j) => j);
  const lowerRows = Array.from({ length: nv - 1 - mid }, (_, j) => mid + 1 + j);
  if (!upperRows.length || !lowerRows.length) return null;
  const firstUpper = rng.chance(0.5);
  if (!lane(firstUpper ? upper : lower, firstUpper ? upperRows : lowerRows, 'entrance')) return null;
  // the twin: a second entrance, or (single-entrance maps) the lane the carriers leave by
  const twinIsExit = c.entrances === 1;
  if (!lane(firstUpper ? lower : upper, firstUpper ? lowerRows : upperRows, twinIsExit ? 'exit' : 'entrance')) return null;
  if (c.entrances === 3) {
    // a third lane straight down the spine between the twins
    const s = L.idx(0, mid);
    const arm = growArm(L, rng, s, M, 2, (n) => L.J(n) === mid && L.I(n) < mi);
    if (!arm || !L.addPortal(s, 'entrance', 'W')) return null;
  }
  if (!twinIsExit || c.exits === 2) {
    // out past the Hearth
    const arm = growBranch(L, rng, {
      kind: 'exit',
      targetOk: (n) => n === H,
      allowed: (n) => L.I(n) > mi,
      startOk: (n) => L.I(n) > mi,
      stretchTo: Math.max(3, Math.round(c.targetNodes * 0.3)),
      minPortalGap: 1,
    });
    if (!arm && !addExit(L, c)) return null;
  }
  L.tags.push(twinIsExit ? 'in-and-out' : 'merge');
  return finishPortals(L, c) ? L : null;
};

// ───────────────────────────────────────────────────────────── open field
const openField: Builder = (c) => {
  const { nx: nu, nz: nv, rng } = c;
  if (nu < 6 || nv < 3) return null;
  const L = new MacroLayout(nu, nv);
  const amount = clamp(c.openField, 0.3, 1);
  const fw = clamp(Math.round(nu * (0.3 + 0.25 * amount)), 2, nu - 3);
  const fh = clamp(Math.round(nv * (0.55 + 0.45 * amount)), 2, nv);
  const west = rng.int(1, nu - fw - 2);
  const f = { i0: west, j0: rng.int(0, nv - fh), i1: west + fw - 1, j1: 0 };
  f.j1 = f.j0 + fh - 1;
  L.fields.push(f);
  for (let j = f.j0; j <= f.j1; j++) for (let i = f.i0; i <= f.i1; i++) L.occ[L.idx(i, j)] = FIELD;
  // enter near one corner, leave by the opposite one: the longest crossing
  const top = rng.chance(0.5);
  const ja = top ? f.j0 + rng.int(0, Math.min(1, fh - 1)) : f.j1 - rng.int(0, Math.min(1, fh - 1));
  const jb = top ? f.j1 - rng.int(0, Math.min(1, fh - 1)) : f.j0 + rng.int(0, Math.min(1, fh - 1));
  const fin = L.idx(f.i0, ja);
  const fout = L.idx(f.i1, jb);
  // keep the lattice route connected through the field (the realiser paints it all open floor)
  const inner = [...straight(L, fin, L.idx(f.i1, ja)), ...straight(L, L.idx(f.i1, ja), fout).slice(1)];
  for (let k = 0; k + 1 < inner.length; k++) L.link(inner[k], inner[k + 1]);
  for (const n of inner) L.occ[n] = FIELD;
  const share = clamp(1 - 0.12 * fw, 0.35, 0.8);
  const westRoom = west * nv;
  const eastRoom = (nu - 1 - f.i1) * nv;
  const total = Math.max(4, Math.round(c.targetNodes * share));
  const westTarget = clamp(Math.round((total * westRoom) / (westRoom + eastRoom)), 2, westRoom);
  const eastTarget = Math.max(3, total - westTarget);
  // Hearth east of the field
  const hi = rng.int(Math.min(nu - 2, f.i1 + 2), nu - 2);
  const H = L.idx(hi, rng.int(0, nv - 1));
  const post = growArm(L, rng, fout, H, eastTarget, (n) => L.I(n) > f.i1);
  if (!post) return null;
  L.occ[fout] = FIELD;
  L.hearth = H;
  // approach from the west rim
  const starts = Array.from({ length: nv }, (_, j) => L.idx(0, j));
  rng.shuffle(starts);
  let ok = false;
  for (const s of starts) {
    if (L.occ[s] !== FREE) continue;
    const arm = growArm(L, rng, s, fin, westTarget, (n) => L.I(n) < f.i0);
    if (arm) { ok = L.addPortal(s, 'entrance', 'W'); break; }
  }
  L.occ[fin] = FIELD;
  if (!ok) return null;
  // second entrance drops straight into the field from the rim it touches
  if (c.entrances >= 2) {
    const rim: Array<[number, Side]> = [];
    for (let i = f.i0 + 1; i <= f.i1; i++) {
      if (f.j0 === 0 && !top) rim.push([L.idx(i, 0), 'N']);
      if (f.j1 === nv - 1 && top) rim.push([L.idx(i, nv - 1), 'S']);
      if (f.j0 === 0 && top && i >= f.i0 + 2) rim.push([L.idx(i, 0), 'N']);
      if (f.j1 === nv - 1 && !top && i >= f.i0 + 2) rim.push([L.idx(i, nv - 1), 'S']);
    }
    if (rim.length && rng.chance(0.75)) {
      const [n, side] = rng.pick(rim);
      L.portals.push({ node: n, side, kind: 'entrance' });
    }
  }
  const through = c.exitMode === 'auto' ? rng.chance(0.75) : c.exitMode !== 'return';
  if (through) {
    const arm = growBranch(L, rng, {
      kind: 'exit', targetOk: (n) => n === H, allowed: (n) => L.I(n) > f.i1, startOk: (n) => L.I(n) > f.i1,
      stretchTo: Math.max(3, Math.round(c.targetNodes * 0.25)), minPortalGap: 1,
    });
    if (!arm && !addExit(L, c, 1, (n) => L.I(n) > f.i1)) return null;
  }
  L.tags.push('field');
  const outside = (n: number): boolean => L.occ[n] !== FIELD;
  for (let guard = 0; countEntrances(L) < c.entrances && guard < 3; guard++) if (!addEntrance(L, c, outside)) return null;
  for (let guard = 0; countExits(L) < c.exits && guard < 3; guard++) if (!addExit(L, c, 1, outside)) return null;
  return L;
};

// ───────────────────────────────────────────────────────────── islands & bridges
function splitBlocks(n: number, k: number): Array<[number, number]> {
  const total = n - (k - 1);
  const base = Math.floor(total / k);
  let extra = total - base * k;
  const out: Array<[number, number]> = [];
  let at = 0;
  for (let b = 0; b < k; b++) {
    const size = base + (extra-- > 0 ? 1 : 0);
    out.push([at, at + size - 1]);
    at += size + 1;
  }
  return out;
}

const islands: Builder = (c) => {
  const { nx: nu, nz: nv, rng } = c;
  if (nu < 5 || nv < 3) return null;
  const L = new MacroLayout(nu, nv);
  const ku = nu >= 10 ? 3 : 2;
  const kv = 2;
  const cols = splitBlocks(nu, ku);
  const rows = splitBlocks(nv, kv);
  if (cols.some(([a, b]) => b < a) || rows.some(([a, b]) => b < a)) return null;
  for (let k = 0; k + 1 < ku; k++) { L.wideX[cols[k][1]] = 1; L.wideX[cols[k][1] + 1] = 1; }
  for (let k = 0; k + 1 < kv; k++) { L.wideZ[rows[k][1]] = 1; L.wideZ[rows[k][1] + 1] = 1; }
  // snake through the blocks: top row left → right, bottom row right → left
  const order: Array<[number, number]> = [];
  for (let b = 0; b < kv; b++) for (let a = 0; a < ku; a++) order.push([b % 2 === 0 ? a : ku - 1 - a, b]);
  const blockOf = (bi: number, bj: number): { i0: number; i1: number; j0: number; j1: number } =>
    ({ i0: cols[bi][0], i1: cols[bi][1], j0: rows[bj][0], j1: rows[bj][1] });
  const inBlock = (blk: { i0: number; i1: number; j0: number; j1: number }) => (n: number): boolean =>
    L.I(n) >= blk.i0 && L.I(n) <= blk.i1 && L.J(n) >= blk.j0 && L.J(n) <= blk.j1;
  const perBlock = Math.max(2, Math.round((c.targetNodes * 1.15) / order.length));
  // entry of the first block: on the west rim
  const first = blockOf(order[0][0], order[0][1]);
  let entry = L.idx(0, rng.int(first.j0, first.j1));
  const startNode = entry;
  for (let k = 0; k < order.length; k++) {
    const blk = blockOf(order[k][0], order[k][1]);
    const last = k === order.length - 1;
    let exitNode: number;
    let nextEntry = -1;
    let bridge: number[] = [];
    if (!last) {
      const nb = blockOf(order[k + 1][0], order[k + 1][1]);
      if (order[k + 1][1] === order[k][1]) {
        // horizontal neighbour: bridge along a shared row
        const r = rng.int(blk.j0, blk.j1);
        const dirU = order[k + 1][0] > order[k][0] ? 1 : -1;
        exitNode = L.idx(dirU > 0 ? blk.i1 : blk.i0, r);
        nextEntry = L.idx(dirU > 0 ? nb.i0 : nb.i1, r);
      } else {
        const col = rng.int(blk.i0, blk.i1);
        exitNode = L.idx(col, blk.j1);
        nextEntry = L.idx(col, nb.j0);
      }
      bridge = straight(L, exitNode, nextEntry);
    } else {
      // last block: run on to the rim; the Hearth sits part-way
      const rim: number[] = [];
      for (let n = 0; n < L.n; n++) if (inBlock(blk)(n) && L.rimSides(n).length && n !== entry) rim.push(n);
      if (!rim.length) return null;
      rim.sort((a, b) => (Math.abs(L.I(b) - L.I(entry)) + Math.abs(L.J(b) - L.J(entry))) - (Math.abs(L.I(a) - L.I(entry)) + Math.abs(L.J(a) - L.J(entry))));
      exitNode = rim[rng.int(0, Math.min(2, rim.length - 1))];
    }
    let path: number[] | null;
    if (entry === exitNode) path = [entry];
    else path = bfsPath(L, entry, (n) => n === exitNode, (n) => L.occ[n] === FREE && inBlock(blk)(n), rng);
    if (!path) return null;
    // lattice nodes the carriers' run out needs so that a stolen Ember can still be won back
    const outNodes = nu >= 9 ? 6 : 5;
    stretchPath(L, path, last ? perBlock + outNodes : perBlock, rng, inBlock(blk), 0.3);
    L.addWalk(path);
    if (last) {
      if (path.length >= 3) {
        L.hearth = path[clamp(Math.min(Math.round((path.length - 1) * 0.55), path.length - 1 - outNodes), 1, path.length - 2)];
        if (!extendToRim(L, exitNode, 'exit', rng)) return null;
      } else {
        L.hearth = path[path.length - 1];
      }
    } else {
      L.addWalk(bridge);
      for (const n of bridge.slice(1, -1)) L.bare[n] = 1;
      entry = nextEntry;
    }
  }
  if (!L.addPortal(startNode, 'entrance', 'W')) return null;
  L.tags.push(`${order.length} islands`);
  return finishPortals(L, c) ? L : null;
};

// ───────────────────────────────────────────────────────────── gauntlet with a loop
const gauntletLoop: Builder = (c) => {
  const { nx: nu, nz: nv, rng } = c;
  if (nu < 6 || nv < 3) return null;
  const L = new MacroLayout(nu, nv);
  const rw = nu >= 9 && rng.chance(0.5) ? 4 : 3;
  const rh = nv >= 5 ? 3 : 2;
  const i0 = rng.int(1, nu - rw - 2);
  const j0 = rng.int(0, nv - rh);
  const i1 = i0 + rw - 1;
  const j1 = j0 + rh - 1;
  const S = L.idx(i0, j0);
  const T = L.idx(i1, j1);
  const top = [...straight(L, S, L.idx(i1, j0)), ...straight(L, L.idx(i1, j0), T).slice(1)];
  const bottom = [...straight(L, S, L.idx(i0, j1)), ...straight(L, L.idx(i0, j1), T).slice(1)];
  L.addWalk(top);
  L.addWalk(bottom);
  for (let j = j0 + 1; j < j1; j++) for (let i = i0 + 1; i < i1; i++) L.occ[L.idx(i, j)] = KEEP;
  L.valves.push([top[(top.length >> 1) - 1], top[top.length >> 1]]);
  L.valves.push([bottom[(bottom.length >> 1) - 1], bottom[bottom.length >> 1]]);
  const ringLen = top.length - 1;
  const rest = Math.max(4, c.targetNodes - ringLen);
  const westRoom = i0 * nv;
  const eastRoom = (nu - 1 - i1) * nv;
  const inTarget = clamp(Math.round((rest * westRoom) / (westRoom + eastRoom)), 2, westRoom + 1);
  const outTarget = Math.max(3, rest - inTarget);
  // Hearth east of the loop
  const H = L.idx(rng.int(Math.min(nu - 2, i1 + 1), nu - 2), rng.int(0, nv - 1));
  if (!growArm(L, rng, T, H, outTarget, (n) => L.I(n) > i1)) return null;
  L.hearth = H;
  const starts = Array.from({ length: nv }, (_, j) => L.idx(0, j));
  rng.shuffle(starts);
  let ok = false;
  for (const s of starts) {
    const arm = growArm(L, rng, s, S, inTarget, (n) => L.I(n) < i0);
    if (arm) { ok = L.addPortal(s, 'entrance', 'W'); break; }
  }
  if (!ok) return null;
  const through = c.exitMode === 'auto' ? rng.chance(0.7) : c.exitMode !== 'return';
  if (through) {
    const arm = growBranch(L, rng, {
      kind: 'exit', targetOk: (n) => n === H, allowed: (n) => L.I(n) > i1, startOk: (n) => L.I(n) > i1,
      stretchTo: Math.max(3, Math.round(c.targetNodes * 0.25)), minPortalGap: 1,
    });
    if (!arm && !addExit(L, c)) return null;
  }
  L.tags.push('loop');
  return finishPortals(L, c) ? L : null;
};

// ───────────────────────────────────────────────────────────── ring around the hearth
const ring: Builder = (c) => {
  const { nx: nu, nz: nv, rng } = c;
  if (nu < 6 || nv < 3) return null;
  const L = new MacroLayout(nu, nv);
  const ri = nu >= 9 && rng.chance(0.6) ? 2 : 1;
  const rj = nv >= 7 && rng.chance(0.5) ? 2 : 1;
  const ci = clamp(Math.floor((nu - 1) / 2) + rng.int(-1, 1), ri + 1, nu - 2 - ri);
  const cj = clamp(Math.floor((nv - 1) / 2) + (nv % 2 === 0 ? rng.int(0, 1) : 0), rj, nv - 1 - rj);
  const C = L.idx(ci, cj);
  const corners = [L.idx(ci - ri, cj - rj), L.idx(ci + ri, cj - rj), L.idx(ci + ri, cj + rj), L.idx(ci - ri, cj + rj)];
  const loop: number[] = [];
  for (let k = 0; k < 4; k++) loop.push(...straight(L, corners[k], corners[(k + 1) % 4]).slice(0, -1));
  L.addWalk([...loop, loop[0]]);
  for (let j = cj - rj + 1; j < cj + rj; j++) for (let i = ci - ri + 1; i < ci + ri; i++) L.occ[L.idx(i, j)] = KEEP;
  // the single spoke: from the middle of one long side in to the Hearth
  const south = rng.chance(0.5);
  const spokeFrom = L.idx(ci, south ? cj + rj : cj - rj);
  L.addWalk(straight(L, spokeFrom, C));
  L.hearth = C;
  // attachment points: farthest from the spoke first
  const at = loop.indexOf(spokeFrom);
  const ringDist = (n: number): number => {
    const k = loop.indexOf(n);
    const d = Math.abs(k - at);
    return Math.min(d, loop.length - d);
  };
  const half = loop.length >> 1;
  const opposite = loop[(at + half) % loop.length];
  L.valves.push([loop[(at + (half >> 1)) % loop.length], loop[(at + (half >> 1) + 1) % loop.length]]);
  L.valves.push([loop[(at + loop.length - (half >> 1)) % loop.length], loop[(at + loop.length - (half >> 1) - 1) % loop.length]]);
  const outside = (n: number): boolean => L.I(n) < ci - ri || L.I(n) > ci + ri || L.J(n) < cj - rj || L.J(n) > cj + rj;
  const armTarget = Math.max(3, c.targetNodes - half - rj);
  const attach = (target: (n: number) => boolean, kind: 'entrance' | 'exit', want: number): boolean =>
    growBranch(L, rng, { kind, targetOk: target, allowed: outside, stretchTo: want, minPortalGap: 2, direct: false }) !== null;
  if (!attach((n) => n === opposite, 'entrance', armTarget) && !attach((n) => loop.includes(n) && ringDist(n) >= half - 1, 'entrance', armTarget)) return null;
  for (let e = 1; e < c.entrances; e++) {
    if (!attach((n) => loop.includes(n) && ringDist(n) >= Math.max(2, half - 2) && L.degree(n) === 2, 'entrance', armTarget)) return null;
  }
  for (let x = 0; x < c.exits; x++) {
    const want = Math.max(3, Math.round(c.targetNodes * 0.3));
    if (!attach((n) => loop.includes(n) && ringDist(n) >= 1 && ringDist(n) <= Math.max(1, half - 2) && L.degree(n) === 2, 'exit', want)
      && !attach((n) => loop.includes(n) && n !== spokeFrom && L.degree(n) === 2, 'exit', want)) return null;
  }
  L.tags.push('ring');
  return finishPortals(L, c) ? L : null;
};

export const BUILDERS: Record<Archetype, Builder> = {
  serpentine,
  spiral,
  crossroads,
  twin_lanes: twinLanes,
  open_field: openField,
  islands,
  gauntlet_loop: gauntletLoop,
  ring,
};

// ───────────────────────────────────────────────────────────── plazas
/**
 * Turn a stretch of lanes into an open plaza: a lattice rectangle whose route nodes form one
 * connected piece (so the plaza never short-cuts between unrelated parts of the route). Returns
 * true when a plaza was added.
 */
export function addPlaza(L: MacroLayout, rng: Rng, maxW: number, maxH: number): boolean {
  const d = L.hearthDist();
  const cands: Array<{ i0: number; j0: number; i1: number; j1: number; score: number }> = [];
  for (let hgt = 2; hgt <= maxH; hgt++) {
    for (let wid = 2; wid <= maxW; wid++) {
      for (let j0 = 0; j0 + hgt <= L.nz; j0++) {
        for (let i0 = 0; i0 + wid <= L.nx; i0++) {
          const i1 = i0 + wid - 1;
          const j1 = j0 + hgt - 1;
          const inside = (n: number): boolean => L.I(n) >= i0 && L.I(n) <= i1 && L.J(n) >= j0 && L.J(n) <= j1;
          let routeNodes = 0;
          let bad = false;
          let seed = -1;
          let nearHearth = 99;
          for (let j = j0; j <= j1 && !bad; j++) {
            for (let i = i0; i <= i1; i++) {
              const n = L.idx(i, j);
              if (n === L.hearth || L.occ[n] === FIELD || L.occ[n] === KEEP || L.bare[n]) { bad = true; break; }
              if (L.portals.some((p) => p.node === n)) { bad = true; break; }
              if (L.valves.some(([a, b]) => a === n || b === n)) { bad = true; break; }
              if (L.occ[n] === ROUTE) { routeNodes++; seed = n; nearHearth = Math.min(nearHearth, d[n]); }
            }
          }
          if (bad || routeNodes < 3 || nearHearth < 2) continue;
          // connected inside?
          const seen = new Set<number>([seed]);
          const stack = [seed];
          let crossings = 0;
          while (stack.length) {
            const a = stack.pop() as number;
            const nb = L.neighbours(a);
            for (let k = 0; k < 4; k++) {
              const b = nb[k];
              if (b < 0 || !(L.links[a] & (1 << k))) continue;
              if (!inside(b)) { crossings++; continue; }
              if (!seen.has(b)) { seen.add(b); stack.push(b); }
            }
          }
          if (seen.size !== routeNodes || crossings < 2 || crossings > 3) continue;
          cands.push({ i0, j0, i1, j1, score: routeNodes + wid * hgt * 0.5 + rng.next() * 3 });
        }
      }
    }
  }
  if (!cands.length) return false;
  cands.sort((a, b) => b.score - a.score);
  const pick = cands[rng.int(0, Math.min(3, cands.length - 1))];
  L.fields.push({ i0: pick.i0, j0: pick.j0, i1: pick.i1, j1: pick.j1 });
  for (let j = pick.j0; j <= pick.j1; j++) {
    for (let i = pick.i0; i <= pick.i1; i++) {
      const n = L.idx(i, j);
      if (L.occ[n] === FREE) L.occ[n] = FIELD;
    }
  }
  return true;
}
