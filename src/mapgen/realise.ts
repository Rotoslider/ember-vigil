/**
 * Realise a MacroLayout on the real grid: place the lattice lines with irregular spacing, rasterise
 * links into one-cell-wide path, cut portal stubs out to the rim, pour open fields (with '=' aprons
 * at every mouth, trimmed corners and pillars), fit valves and stamp the 2×2 Hearth.
 */
import type { MapPortal, Vec2 } from '../core/types';
import type { Rng } from '../core/util';
import { CH, makeGrid, type Grid } from './grid';
import { LE, LS, MacroLayout, SIDE_VEC, type Side } from './lattice';

export interface Lattice {
  nx: number;
  nz: number;
  /** Grid column of every lattice column / grid row of every lattice row. */
  xs: number[];
  zs: number[];
}

export interface FieldRect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface Realised {
  g: Grid;
  lattice: Lattice;
  entrances: MapPortal[];
  exits: MapPortal[];
  /** Top-left cell of the Hearth block. */
  hearth: Vec2;
  fields: FieldRect[];
  /** 1 on walkable cells of bare bridges (no pads alongside). */
  bare: Uint8Array;
}

/** First usable grid line: 0 is the outside margin, 1 the portal ring. */
const LO = 2;

function axis(
  n: number, span: number, hearthAt: number, wide: Uint8Array, maxGap: number, rng: Rng,
): number[] | null {
  // the Hearth block is two cells wide: the line after it must be three away, and it must not
  // sit on the last usable line
  const hi = hearthAt === n - 1 ? span - 1 : span;
  const gaps = new Array<number>(Math.max(0, n - 1)).fill(2);
  if (hearthAt >= 0 && hearthAt < n - 1) gaps[hearthAt] = 3;
  let slack = hi - LO - gaps.reduce((a, b) => a + b, 0);
  if (slack < 0) return null;
  while (slack > 0) {
    let total = 0;
    const wts = gaps.map((gap, k) => {
      const cap = wide[k] ? maxGap + 1 : maxGap;
      if (gap >= cap) return 0;
      const wgt = (gap < 3 ? 8 : gap === 3 ? 3 : 1) * (wide[k] ? 3 : 1);
      total += wgt;
      return wgt;
    });
    if (total <= 0) break;
    let r = rng.next() * total;
    let k = 0;
    for (; k < wts.length - 1; k++) { r -= wts[k]; if (r < 0) break; }
    while (wts[k] === 0) k = (k + 1) % wts.length;
    gaps[k]++;
    slack--;
  }
  const out = [LO + (slack > 0 ? rng.int(Math.floor(slack / 3), Math.ceil((2 * slack) / 3)) : 0)];
  for (const gap of gaps) out.push(out[out.length - 1] + gap);
  return out;
}

/** Spread the lattice over a w × h grid. Null when the lattice has too many lines for the map. */
export function buildLattice(L: MacroLayout, w: number, h: number, rng: Rng, maxGap: number): Lattice | null {
  const hi = L.hearth >= 0 ? L.I(L.hearth) : -1;
  const hj = L.hearth >= 0 ? L.J(L.hearth) : -1;
  const xs = axis(L.nx, w - 3, hi, L.wideX, maxGap, rng);
  const zs = axis(L.nz, h - 3, hj, L.wideZ, maxGap, rng);
  return xs && zs ? { nx: L.nx, nz: L.nz, xs, zs } : null;
}

function portalCode(kind: 'entrance' | 'exit' | 'gate'): number {
  return kind === 'entrance' ? CH.ENT : kind === 'exit' ? CH.EXIT : CH.GATE;
}

export function realise(L: MacroLayout, w: number, h: number, rng: Rng, maxGap = 5): Realised | null {
  if (L.hearth < 0) return null;
  const lat = buildLattice(L, w, h, rng, maxGap);
  if (!lat) return null;
  const { xs, zs } = lat;
  const g = makeGrid(w, h);
  const bare = new Uint8Array(w * h);
  const set = (x: number, z: number, c: number): void => { g.cells[z * w + x] = c; };

  // ── links
  for (let n = 0; n < L.n; n++) {
    const i = L.I(n);
    const j = L.J(n);
    if (L.occ[n] !== 0 && L.links[n] !== 0) set(xs[i], zs[j], CH.PATH);
    if (L.links[n] & LE) {
      const isBare = L.bare[n] || L.bare[n + 1];
      for (let x = xs[i]; x <= xs[i + 1]; x++) {
        set(x, zs[j], CH.PATH);
        if (isBare && x > xs[i] && x < xs[i + 1]) bare[zs[j] * w + x] = 1;
      }
    }
    if (L.links[n] & LS) {
      const isBare = L.bare[n] || L.bare[n + L.nx];
      for (let z = zs[j]; z <= zs[j + 1]; z++) {
        set(xs[i], z, CH.PATH);
        if (isBare && z > zs[j] && z < zs[j + 1]) bare[z * w + xs[i]] = 1;
      }
    }
    if (L.bare[n]) bare[zs[j] * w + xs[i]] = 1;
  }

  // ── open fields
  const fields: FieldRect[] = [];
  const apron = new Uint8Array(w * h);
  const pillarish = new Uint8Array(w * h);
  for (const f of L.fields) {
    const rect: FieldRect = { x0: xs[f.i0], z0: zs[f.j0], x1: xs[f.i1], z1: zs[f.j1] };
    fields.push(rect);
    for (let z = rect.z0; z <= rect.z1; z++) for (let x = rect.x0; x <= rect.x1; x++) set(x, z, CH.OPEN);
  }
  const inField = (i: number, j: number): boolean => L.fields.some((f) => i >= f.i0 && i <= f.i1 && j >= f.j0 && j <= f.j1);
  // aprons: wherever a lane (or a portal stub) meets a field, the field cell at the mouth is path
  for (let n = 0; n < L.n; n++) {
    const i = L.I(n);
    const j = L.J(n);
    if (!inField(i, j)) continue;
    const nb = L.neighbours(n);
    for (let k = 0; k < 4; k++) {
      if (nb[k] >= 0 && (L.links[n] & (1 << k)) && !inField(L.I(nb[k]), L.J(nb[k]))) apron[zs[j] * w + xs[i]] = 1;
    }
  }
  for (const p of L.portals) if (inField(L.I(p.node), L.J(p.node))) apron[zs[L.J(p.node)] * w + xs[L.I(p.node)]] = 1;

  // ── portal stubs
  const entrances: MapPortal[] = [];
  const exits: MapPortal[] = [];
  const rimOf = (side: Side): number => (side === 'W' || side === 'N' ? 1 : side === 'E' ? w - 2 : h - 2);
  for (const p of L.portals) {
    const v = SIDE_VEC[p.side];
    let x = xs[L.I(p.node)];
    let z = zs[L.J(p.node)];
    const rim = rimOf(p.side);
    while ((v.x !== 0 ? x : z) !== rim) {
      x += v.x;
      z += v.z;
      if (x < 1 || z < 1 || x > w - 2 || z > h - 2) return null;
      set(x, z, CH.PATH);
    }
    set(x, z, portalCode(p.kind));
    const portal = { x, z, dir: { x: v.x, z: v.z } };
    if (p.kind !== 'exit') entrances.push({ id: String.fromCharCode(65 + entrances.length), ...portal });
    if (p.kind !== 'entrance') exits.push({ id: String.fromCharCode(88 + exits.length), ...portal });
  }
  for (let i = 0; i < apron.length; i++) if (apron[i] && g.cells[i] === CH.OPEN) g.cells[i] = CH.PATH;

  // ── field shaping: trimmed corners and pillars (every passage stays at least two cells wide)
  for (const r of fields) {
    const fw = r.x1 - r.x0 + 1;
    const fh = r.z1 - r.z0 + 1;
    const nearApron = (x: number, z: number, d: number): boolean => {
      for (let dz = -d; dz <= d; dz++) {
        for (let dx = -d; dx <= d; dx++) {
          const cx = x + dx;
          const cz = z + dz;
          if (cx >= 0 && cz >= 0 && cx < w && cz < h && apron[cz * w + cx]) return true;
        }
      }
      return false;
    };
    if (fw >= 5 && fh >= 5) {
      for (const [cx, cz] of [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]] as const) {
        if (rng.chance(0.45) && !nearApron(cx, cz, 2)) set(cx, cz, rng.chance(0.5) ? CH.PAD : CH.BLOCK);
      }
    }
    const wanted = Math.round(((fw * fh) / 22) * rng.range(0.6, 1.3));
    for (let tries = 0, placed = 0; tries < wanted * 12 && placed < wanted; tries++) {
      const pw = rng.chance(0.35) ? 2 : 1;
      const ph = rng.chance(0.35) ? 2 : 1;
      if (fw - 4 < pw || fh - 4 < ph) break;
      const px = rng.int(r.x0 + 2, r.x1 - 1 - pw);
      const pz = rng.int(r.z0 + 2, r.z1 - 1 - ph);
      let ok = true;
      for (let z = pz - 2; z <= pz + ph + 1 && ok; z++) {
        for (let x = px - 2; x <= px + pw + 1; x++) {
          if (x < 0 || z < 0 || x >= w || z >= h) continue;
          if (pillarish[z * w + x] || apron[z * w + x]) { ok = false; break; }
        }
      }
      if (!ok) continue;
      const code = rng.chance(0.4) ? CH.PAD : CH.BLOCK;
      for (let z = pz; z < pz + ph; z++) for (let x = px; x < px + pw; x++) { set(x, z, code); pillarish[z * w + x] = 1; }
      placed++;
    }
  }

  // ── valves: a short run of open floor in the middle of a link
  for (const [a, b] of L.valves) {
    if (inField(L.I(a), L.J(a)) || inField(L.I(b), L.J(b))) continue;
    const ax = xs[L.I(a)];
    const az = zs[L.J(a)];
    const bx = xs[L.I(b)];
    const bz = zs[L.J(b)];
    const len = Math.abs(bx - ax) + Math.abs(bz - az);
    const sx = Math.sign(bx - ax);
    const sz = Math.sign(bz - az);
    const from = Math.max(1, Math.floor(len / 2));
    const count = len >= 5 ? 2 : 1;
    for (let t = from; t < from + count && t < len; t++) {
      const cell = (az + sz * t) * w + ax + sx * t;
      if (g.cells[cell] === CH.PATH) g.cells[cell] = CH.OPEN;
    }
  }

  // ── hearth block
  const hx = xs[L.I(L.hearth)];
  const hz = zs[L.J(L.hearth)];
  if (hx + 1 > w - 2 || hz + 1 > h - 2) return null;
  for (let dz = 0; dz < 2; dz++) for (let dx = 0; dx < 2; dx++) set(hx + dx, hz + dz, CH.HEARTH);

  return { g, lattice: lat, entrances, exits, hearth: { x: hx, z: hz }, fields, bare };
}
