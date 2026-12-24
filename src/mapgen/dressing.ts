/**
 * Dress the platform around a finished route: build pads placed by coverage value, structure cells
 * for mass, everything else left to the terrain.
 *
 * Pads come in four kinds so that where to build is a real decision:
 *  - strongpoints: small clusters on the best ground (inside U-turns, at merges, between two lanes)
 *  - trackside pads in a rhythm of built-up and sparse stretches (some good, some plainly poor)
 *  - perches: set back from the road, often on higher ground, weak up close but seeing a lot of
 *    route at long range (rail / mortar / javelin country)
 *  - pillars inside open fields (placed by the realiser)
 */
import type { MapPortal } from '../core/types';
import { lerp, type Rng } from '../core/util';
import { COVERAGE_RANGE, COVERAGE_RANGE_LONG, REAL_COVERAGE, coverageField, coverageWeights } from './analysis';
import { CH, DX4, DZ4, DX8, DZ8, chebyshevField, isWalkCode, type Grid } from './grid';

export interface DressOptions {
  /** 0–1: how built-up the roadside is. */
  padDensity: number;
  /** 0–1: how much structure mass. */
  structure: number;
  minPads: number;
  maxPads: number;
  strongpoints: number;
  perches: number;
  /** Pads that must really cover the route (validator floor, with headroom). */
  minCovered: number;
}

export interface DressContext {
  bare: Uint8Array;
  entrances: readonly MapPortal[];
  exits: readonly MapPortal[];
  /** Legs per cell (routeUsageGrid). */
  usage: Float32Array;
}

export interface DressStats {
  pads: number;
  strongpointCells: number;
  perchCells: number;
  structure: number;
}

/** Smooth value noise in [0,1] on a coarse lattice. */
function makeNoise(w: number, h: number, cell: number, rng: Rng): (x: number, z: number) => number {
  const gw = Math.ceil(w / cell) + 2;
  const gh = Math.ceil(h / cell) + 2;
  const v = new Float32Array(gw * gh);
  for (let i = 0; i < v.length; i++) v[i] = rng.next();
  return (x, z) => {
    const fx = x / cell;
    const fz = z / cell;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const sx = tx * tx * (3 - 2 * tx);
    const sz = tz * tz * (3 - 2 * tz);
    const a = v[iz * gw + ix];
    const b = v[iz * gw + ix + 1];
    const c = v[(iz + 1) * gw + ix];
    const d = v[(iz + 1) * gw + ix + 1];
    return lerp(lerp(a, b, sx), lerp(c, d, sx), sz);
  };
}

export function dress(g: Grid, ctx: DressContext, o: DressOptions, rng: Rng): DressStats {
  const { w, h } = g;
  const n = w * h;
  const walk = new Uint8Array(n);
  for (let i = 0; i < n; i++) walk[i] = isWalkCode(g.cells[i]) ? 1 : 0;
  const d8 = chebyshevField(w, h, walk);
  const weights = coverageWeights(g, ctx.usage, { traffic: true });
  const plain = coverageWeights(g, ctx.usage);
  const interior = (i: number): boolean => {
    const x = i % w;
    const z = (i / w) | 0;
    return x >= 1 && z >= 1 && x <= w - 2 && z <= h - 2;
  };
  const cand = (i: number): boolean => g.cells[i] === CH.OUT && interior(i) && d8[i] >= 1 && d8[i] <= 3;
  const cov = coverageField(g, weights, COVERAGE_RANGE, cand);
  const covLong = coverageField(g, weights, COVERAGE_RANGE_LONG, cand);
  let maxCov = 1;
  for (let i = 0; i < n; i++) maxCov = Math.max(maxCov, cov[i]);

  // ── no-build zones
  const noPad = new Uint8Array(n);
  const forceBlock = new Uint8Array(n);
  for (const p of [...ctx.entrances, ...ctx.exits]) {
    for (let k = 0; k < 8; k++) {
      const x = p.x + DX8[k];
      const z = p.z + DZ8[k];
      if (x >= 0 && z >= 0 && x < w && z < h) noPad[z * w + x] = 1;
    }
    // gatehouse: the two cells flanking the portal mouth
    for (const s of [-1, 1]) {
      const x = p.x + p.dir.z * s;
      const z = p.z + p.dir.x * s;
      if (x >= 1 && z >= 1 && x <= w - 2 && z <= h - 2 && g.cells[z * w + x] === CH.OUT) forceBlock[z * w + x] = 1;
    }
  }
  // roadside of a bare bridge: every walkable neighbour is a bare cell
  const bareSide = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!cand(i) || d8[i] !== 1) continue;
    const x = i % w;
    const z = (i / w) | 0;
    let any = false;
    let allBare = true;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX8[k];
      const nz = z + DZ8[k];
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const j = nz * w + nx;
      if (walk[j]) { any = true; if (!ctx.bare[j]) allBare = false; }
    }
    if (any && allBare) bareSide[i] = 1;
  }
  // around a bare bridge nothing is built at all, also not in the second row
  const bareNear = chebyshevField(w, h, ctx.bare);
  const nonBareWalk = new Uint8Array(n);
  for (let i = 0; i < n; i++) nonBareWalk[i] = walk[i] && !ctx.bare[i] ? 1 : 0;
  const dSolid = chebyshevField(w, h, nonBareWalk);
  const onBridge = (i: number): boolean => bareSide[i] === 1 || (bareNear[i] >= 0 && bareNear[i] <= 2 && (dSolid[i] < 0 || dSolid[i] > bareNear[i]));

  const PAD_STRONG = 1;
  const PAD_TRACK = 2;
  const PAD_PERCH = 3;
  const kind = new Uint8Array(n);
  const padOk = (i: number): boolean => cand(i) && !noPad[i] && !forceBlock[i] && !onBridge(i) && kind[i] === 0;

  // ── strongpoints
  const trackside: number[] = [];
  for (let i = 0; i < n; i++) if (cand(i) && d8[i] === 1) trackside.push(i);
  const ranked = trackside.filter(padOk).sort((a, b) => cov[b] - cov[a] || a - b);
  const strong: number[] = [];
  const cheb = (a: number, b: number): number => Math.max(Math.abs((a % w) - (b % w)), Math.abs(((a / w) | 0) - ((b / w) | 0)));
  for (const i of ranked) {
    if (strong.length >= o.strongpoints) break;
    if (strong.some((s) => cheb(s, i) < 6)) continue;
    strong.push(i);
  }
  let strongCells = 0;
  for (const seed of strong) {
    const size = rng.int(3, 5);
    const cluster = [seed];
    kind[seed] = PAD_STRONG;
    while (cluster.length < size) {
      let best = -1;
      let bestScore = -1;
      for (const c of cluster) {
        const x = c % w;
        const z = (c / w) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = x + DX4[k];
          const nz = z + DZ4[k];
          if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
          const j = nz * w + nx;
          if (!padOk(j) || d8[j] > 2) continue;
          const score = cov[j] + rng.next() * 1.5;
          if (score > bestScore) { bestScore = score; best = j; }
        }
      }
      if (best < 0) break;
      kind[best] = PAD_STRONG;
      cluster.push(best);
    }
    strongCells += cluster.length;
  }

  // ── trackside rhythm: built-up districts and sparse stretches
  const district = makeNoise(w, h, 5, rng);
  const base = lerp(0.22, 0.62, o.padDensity);
  for (const i of trackside) {
    if (!padOk(i)) continue;
    const x = i % w;
    const z = (i / w) | 0;
    const p = base * lerp(0.2, 1.5, district(x, z)) * lerp(0.75, 1.25, cov[i] / maxCov);
    if (rng.next() < p) kind[i] = PAD_TRACK;
  }

  // ── perches: set back, far-sighted, preferably up high
  const perchCands: number[] = [];
  for (let i = 0; i < n; i++) if (padOk(i) && d8[i] >= 2 && d8[i] <= 3 && covLong[i] >= 10) perchCands.push(i);
  const perchScore = (i: number): number => covLong[i] - 1.2 * cov[i] + 3 * g.levels[i];
  perchCands.sort((a, b) => perchScore(b) - perchScore(a) || a - b);
  const perches: number[] = [];
  let perchCells = 0;
  for (const i of perchCands) {
    if (perches.length >= o.perches) break;
    if (perches.some((p) => cheb(p, i) < 5) || strong.some((s) => cheb(s, i) < 3)) continue;
    perches.push(i);
    kind[i] = PAD_PERCH;
    perchCells++;
    const x = i % w;
    const z = (i / w) | 0;
    if (rng.chance(0.45)) {
      // a second pad beside it, also set back
      const opts: number[] = [];
      for (let k = 0; k < 4; k++) {
        const j = (z + DZ4[k]) * w + x + DX4[k];
        if (x + DX4[k] >= 0 && x + DX4[k] < w && z + DZ4[k] >= 0 && z + DZ4[k] < h && padOk(j) && d8[j] >= 2) opts.push(j);
      }
      if (opts.length) { kind[rng.pick(opts)] = PAD_PERCH; perchCells++; }
    }
  }

  // ── pad budget
  const padCells = (): number[] => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) if (kind[i]) out.push(i);
    return out;
  };
  let pads = padCells();
  let pillarPads = 0;
  for (let i = 0; i < n; i++) if (g.cells[i] === CH.PAD) pillarPads++;
  const have = (): number => pads.length + pillarPads;
  if (have() > o.maxPads) {
    // thin the roadside, poorest first with some luck so a few bad pads survive
    const luck = new Map<number, number>();
    for (const i of pads) luck.set(i, cov[i] + rng.next() * 4);
    const loose = pads.filter((i) => kind[i] === PAD_TRACK).sort((a, b) => (luck.get(a) as number) - (luck.get(b) as number) || a - b);
    while (have() > o.maxPads && loose.length) {
      const i = loose.shift() as number;
      kind[i] = 0;
      pads = padCells();
    }
  }
  const realCov = coverageField(g, plain, COVERAGE_RANGE, (i) => cand(i));
  const covered = (): number => pads.filter((i) => realCov[i] >= REAL_COVERAGE).length;
  if (have() < o.minPads || covered() < o.minCovered) {
    const spare = trackside.filter(padOk).sort((a, b) => cov[b] - cov[a] || a - b);
    // take every other good cell first so the additions do not form a wall
    const pick = [...spare.filter((_, k) => k % 2 === 0), ...spare.filter((_, k) => k % 2 === 1)];
    for (const i of pick) {
      if (have() >= o.minPads && covered() >= o.minCovered) break;
      if (kind[i]) continue;
      kind[i] = PAD_TRACK;
      pads.push(i);
    }
  }
  for (const i of pads) g.cells[i] = CH.PAD;

  // ── structure
  let structure = 0;
  const block = (i: number): void => { if (g.cells[i] === CH.OUT) { g.cells[i] = CH.BLOCK; structure++; } };
  for (let i = 0; i < n; i++) if (forceBlock[i]) block(i);
  // causeways: tie perches back to the platform
  for (const p of perches) {
    let x = p % w;
    let z = (p / w) | 0;
    for (let guard = 0; guard < 4 && d8[z * w + x] > 1; guard++) {
      let bx = x;
      let bz = z;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX8[k];
        const nz = z + DZ8[k];
        if (nx < 1 || nz < 1 || nx > w - 2 || nz > h - 2) continue;
        if (d8[nz * w + nx] < d8[bz * w + bx]) { bx = nx; bz = nz; }
      }
      if (bx === x && bz === z) break;
      x = bx;
      z = bz;
      if (!onBridge(z * w + x)) block(z * w + x);
    }
  }
  const mass = makeNoise(w, h, 4, rng);
  const sBase = lerp(0.2, 0.7, o.structure);
  for (const i of trackside) {
    if (g.cells[i] !== CH.OUT || onBridge(i)) continue;
    const x = i % w;
    const z = (i / w) | 0;
    // a cell squeezed between two lanes reads as a wall more than as terrain
    let squeezed = 0;
    for (let k = 0; k < 2; k++) {
      const a = walk[(z + DZ4[k]) * w + x + DX4[k]] || walk[Math.min(h - 1, Math.max(0, z + 2 * DZ4[k])) * w + Math.min(w - 1, Math.max(0, x + 2 * DX4[k]))];
      const b = walk[(z - DZ4[k]) * w + x - DX4[k]] || walk[Math.min(h - 1, Math.max(0, z - 2 * DZ4[k])) * w + Math.min(w - 1, Math.max(0, x - 2 * DX4[k]))];
      if (a && b) squeezed = 1;
    }
    const p = sBase * lerp(0.35, 1.5, mass(x, z)) + squeezed * 0.3;
    if (rng.next() < p) block(i);
  }
  const solid = (x: number, z: number): boolean => {
    if (x < 0 || z < 0 || x >= w || z >= h) return false;
    const c = g.cells[z * w + x];
    return c === CH.PAD || c === CH.BLOCK;
  };
  // close one-cell notches in the platform edge, then thicken a little behind the front row
  for (let pass = 0; pass < 2; pass++) {
    for (const i of trackside) {
      if (g.cells[i] !== CH.OUT || onBridge(i)) continue;
      const x = i % w;
      const z = (i / w) | 0;
      if ((solid(x - 1, z) && solid(x + 1, z)) || (solid(x, z - 1) && solid(x, z + 1))) block(i);
    }
  }
  for (let i = 0; i < n; i++) {
    if (g.cells[i] !== CH.OUT || !interior(i) || d8[i] !== 2 || onBridge(i)) continue;
    const x = i % w;
    const z = (i / w) | 0;
    let around = 0;
    for (let k = 0; k < 4; k++) if (solid(x + DX4[k], z + DZ4[k])) around++;
    if (around >= 2 && rng.chance(0.25 + 0.4 * o.structure)) block(i);
    else if (around >= 3) block(i);
  }
  // single-cell holes fully enclosed by the platform
  for (let i = 0; i < n; i++) {
    if (g.cells[i] !== CH.OUT || !interior(i)) continue;
    const x = i % w;
    const z = (i / w) | 0;
    let closed = 0;
    for (let k = 0; k < 4; k++) if (g.cells[(z + DZ4[k]) * w + x + DX4[k]] !== CH.OUT) closed++;
    if (closed === 4) block(i);
  }
  // A pad on stilts beyond a bare bridge belongs to nothing: drop whatever does not hang together with the road.
  const joined = new Uint8Array(n);
  const stack: number[] = [];
  for (let i = 0; i < n; i++) if (walk[i]) { joined[i] = 1; stack.push(i); }
  while (stack.length) {
    const i = stack.pop() as number;
    for (let k = 0; k < 8; k++) {
      const x = (i % w) + DX8[k];
      const z = ((i / w) | 0) + DZ8[k];
      if (x < 0 || z < 0 || x >= w || z >= h || joined[z * w + x] || g.cells[z * w + x] === CH.OUT) continue;
      joined[z * w + x] = 1;
      stack.push(z * w + x);
    }
  }
  for (let i = 0; i < n; i++) if (g.cells[i] !== CH.OUT && !joined[i]) g.cells[i] = CH.OUT;
  return { pads: have(), strongpointCells: strongCells, perchCells, structure };
}
