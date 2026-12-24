/**
 * Procedural fallback kit — perimeter & support pieces (edge skirts, corners, railing, pillar,
 * underside truss, light post). Side pieces are modelled for the +Z side of a cell; corner
 * pieces for the (+X,+Z) vertex. Deck top at y = 0.
 */
import { GeoBuilder } from './geo';

/** How far the edge trim overhangs the cell boundary. */
export const EDGE_OVERHANG = 0.5;
/** Height of the skirt below the deck top. */
export const SKIRT_H = 0.5;
/** Lamp head offset of the procedural light post (local space, model faces +Z). */
export const LIGHT_POST_LAMP: readonly [number, number, number] = [0, 4.42, 1.3];

/** Straight skirt/trim along the +Z side. */
export function edgeStraight(): GeoBuilder {
  const g = new GeoBuilder();
  // walkway lip flush with the deck
  g.plate('plate_trim', -2, 2.0, 2, 2.36, -0.004, 0.03);
  // structural fill under the lip
  g.box('metal_dark', 0, -0.27, 2.2, 4, 0.46, 0.4, 0, 0.5);
  // armoured skirt panels
  for (const sx of [-1, 1]) g.box('hull_secondary', sx * 1.0, -0.26, 2.43, 1.94, 0.44, 0.14, 0.035, 0.7);
  // kerb cap
  g.box('plate_trim', 0, 0.02, 2.42, 4, 0.14, 0.18, 0.035);
  // light strip in a recessed channel
  g.box('metal_dark', 0, -0.2, 2.495, 3.5, 0.1, 0.03, 0.008);
  g.box('@strip', 0, -0.2, 2.508, 3.3, 0.05, 0.02, 0.006);
  // lower flange + brackets
  g.box('plate_trim', 0, -0.5, 2.36, 4, 0.08, 0.34, 0.02, 0.5);
  for (const x of [-1.95, 0, 1.95]) g.box('metal_dark', x, -0.25, 2.47, 0.12, 0.5, 0.1, 0.02);
  return g;
}

function cornerBlock(g: GeoBuilder, proud: number): void {
  const c = 2.25;
  const s = 0.5 + proud * 2;
  g.box('metal_dark', c, -0.26, c, s, 0.56, s, 0.04, 0.5);
  g.box('hull_primary', c, 0.045, c, s + 0.04, 0.17, s + 0.04, 0.04);
  g.box('plate_trim', c, -0.5, c, s + 0.02, 0.09, s + 0.02, 0.02, 0.5);
  g.lathe('@strip', c, 0.13, c, [[0.1, 0], [0.1, 0.016], [0, 0.022]], 8);
}

/** Convex corner at the (+X,+Z) vertex of the cell. */
export function edgeCornerOut(): GeoBuilder {
  const g = new GeoBuilder();
  cornerBlock(g, 0.02);
  return g;
}

/** Concave corner: covers the junction of two straights at the (+X,+Z) vertex. */
export function edgeCornerIn(): GeoBuilder {
  const g = new GeoBuilder();
  cornerBlock(g, 0.03);
  return g;
}

/** Safety railing standing on the edge lip of the +Z side. */
export function railing(): GeoBuilder {
  const g = new GeoBuilder();
  const z = 2.22;
  for (const x of [-1.9, 0, 1.9]) {
    g.box('metal_dark', x, 0.54, z, 0.07, 1.06, 0.07, 0.012, 0.6);
    g.box('metal_dark', x, 0.02, z, 0.2, 0.04, 0.2, 0.01);
  }
  g.beam('metal_bare', [-2, 1.08, z], [2, 1.08, z], 0.09, 0.06, 0.02);
  g.beam('metal_dark', [-1.9, 0.72, z], [1.9, 0.72, z], 0.04, 0.04, 0.01);
  g.beam('metal_dark', [-1.9, 0.38, z], [1.9, 0.38, z], 0.04, 0.04, 0.01);
  // toe board
  g.box('metal_dark', 0, 0.1, z, 3.8, 0.14, 0.03, 0.008);
  return g;
}

/** Support leg segment: occupies y ∈ [−1, 0], stackable downwards. */
export function pillar(): GeoBuilder {
  const g = new GeoBuilder();
  g.ao = 0.8;
  g.lathe('metal_dark', 0, -1, 0, [[0.3, 0], [0.3, 0.84]], 8, Math.PI / 8);
  g.lathe('plate_trim', 0, -1, 0, [[0.3, 0.84], [0.4, 0.86], [0.4, 0.98], [0.3, 1.0]], 8, Math.PI / 8);
  for (let i = 0; i < 4; i++) {
    g.push(0, 0, 0, (i * Math.PI) / 2);
    g.box('plate_trim', 0.31, -0.55, 0, 0.05, 0.84, 0.12, 0.012);
    g.pop();
  }
  g.ao = 1;
  return g;
}

/** Truss chunk hanging under the +Z edge of a cell: y ∈ [−1.7, −0.5]. */
export function underside(): GeoBuilder {
  const g = new GeoBuilder();
  g.ao = 0.7;
  const zc = 2.05, top = -0.58, bot = -1.6;
  g.beam('metal_dark', [-2, top, zc], [2, top, zc], 0.2, 0.16, 0.02);
  g.beam('metal_dark', [-2, bot, zc], [2, bot, zc], 0.18, 0.14, 0.02);
  const xs = [-2, -1, 0, 1, 2];
  for (let i = 0; i < 4; i++) {
    const a = i % 2 === 0 ? top : bot, b = i % 2 === 0 ? bot : top;
    g.beam('metal_dark', [xs[i], a, zc], [xs[i + 1], b, zc], 0.1, 0.1, 0.012, [0, 0, 1]);
  }
  for (const x of [-2, 0, 2]) g.beam('metal_dark', [x, top, zc], [x, bot, zc], 0.14, 0.14, 0.015, [0, 0, 1]);
  // knee braces back to the deck, service pipes
  for (const x of [-2, 2]) g.beam('metal_dark', [x, bot, zc], [x, top, zc - 1.3], 0.1, 0.1, 0.012);
  g.tube('pipe', [-2, -0.86, zc + 0.22], [2, -0.86, zc + 0.22], 0.09, 8);
  g.tube('pipe', [-2, -1.08, zc + 0.2], [2, -1.08, zc + 0.2], 0.045, 6);
  for (const x of [-1, 1]) g.box('metal_dark', x, -0.95, zc + 0.2, 0.08, 0.42, 0.3, 0.012);
  g.ao = 1;
  return g;
}

/** Flood-light post; stands at the origin, arm and lamp reach toward +Z. */
export function lightPost(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('plate_trim', 0, 0.04, 0, 0.44, 0.08, 0.44, 0.02, 0.6);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.lathe('metal_bare', sx * 0.16, 0.08, sz * 0.16, [[0.03, 0], [0.03, 0.03], [0, 0.03]], 6);
  g.lathe('metal_dark', 0, 0.08, 0, [[0.13, 0], [0.13, 0.5], [0.085, 0.62], [0.07, 4.2], [0.085, 4.22], [0.085, 4.36], [0, 4.38]], 10);
  g.lathe('hazard', 0, 0.3, 0, [[0.134, 0], [0.134, 0.16]], 10);
  // arm + stay
  g.beam('metal_dark', [0, 4.3, 0], [0, 4.56, 1.0], 0.09, 0.09, 0.015);
  g.beam('metal_dark', [0, 3.7, 0], [0, 4.44, 0.7], 0.045, 0.045, 0.01);
  // lamp head
  g.pushE(0, 4.56, 1.3, 0.22, 0, 0);
  g.box('hull_secondary', 0, 0, 0, 0.42, 0.13, 0.8, 0.035);
  g.box('plate_trim', 0, 0.07, -0.1, 0.3, 0.05, 0.4, 0.015);
  g.box('@lamp', 0, -0.07, 0.02, 0.32, 0.03, 0.62, 0.01);
  for (const x of [-0.14, -0.07, 0, 0.07, 0.14]) g.box('metal_dark', x, 0.1, -0.1, 0.02, 0.05, 0.36, 0.005);
  g.pop();
  // status beacon + junction box
  g.lathe('@strip', 0, 4.44, 0, [[0.05, 0], [0.05, 0.08], [0, 0.11]], 8);
  g.box('hull_primary', 0, 1.3, -0.12, 0.2, 0.3, 0.12, 0.02);
  return g;
}

/** Lamp head of the path light (local space, model faces +Z). */
export const PATH_LIGHT_LAMP: readonly [number, number, number] = [0, 0.86, 0.1];

/** Knee-high path light: stands where a tall post would cover the units on the path behind it. */
export function pathLight(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('metal_dark', 0, 0.05, 0, 0.36, 0.1, 0.3, 0.02);
  g.box('hull_secondary', 0, 0.42, -0.02, 0.16, 0.68, 0.14, 0.03);
  g.box('hazard', 0, 0.2, 0.052, 0.1, 0.14, 0.01, 0.003);
  g.box('hull_primary', 0, 0.86, 0.03, 0.44, 0.13, 0.26, 0.035);
  g.box('@lamp', 0, 0.8, 0.09, 0.34, 0.035, 0.12, 0.01);
  g.box('@lamp', 0, 0.855, 0.162, 0.32, 0.05, 0.012, 0.004);
  return g;
}
