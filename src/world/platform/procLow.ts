/**
 * Low-profile dressing for structure cells that touch a walkable cell: nothing here is taller than LOW_MAX, so units on
 * the path stay visible from every camera heading. Same vocabulary as the tall blocks (plinth, hazard edge, light strip,
 * muted hull paint, status lamps). Origin at the cell centre on the deck; every piece stays inside ±1.9 m.
 * a cargo tray, b battery bank, c pipe manifold, d coolant drums, e floor turbine, f cable stores.
 */
import { GeoBuilder } from './geo';

/** Height limit of anything next to a path, metres above the deck. */
export const LOW_MAX = 1.2;

/** Shared crates standing on a low piece (GLB, scaled so that they stay under LOW_MAX). */
export interface PropSpot { glb: string; x: number; y: number; z: number; rot: number; scale: number }
export const LOW_PROPS: Record<string, readonly PropSpot[]> = {
  low_a: [
    { glb: 'prop_shared_crate_a', x: -0.62, y: 0.1, z: -0.78, rot: 0.04, scale: 0.96 },
    { glb: 'prop_shared_crate_a', x: 1.02, y: 0.1, z: 0.42, rot: Math.PI / 2 + 0.05, scale: 0.92 },
    { glb: 'prop_shared_crate_b', x: -0.86, y: 0.1, z: 0.84, rot: 0.3, scale: 0.72 },
  ],
  low_f: [{ glb: 'prop_shared_crate_a', x: 0.62, y: 0.1, z: 1.0, rot: 0.02, scale: 0.9 }],
};

/** Plinth with a recessed light line on two sides and hazard corners. */
function tray(g: GeoBuilder, sx: number, sz: number, h = 0.1): void {
  g.box('metal_dark', 0, h / 2, 0, sx, h, sz, 0.03, 0.5);
  g.box('plate_trim', 0, h + 0.005, 0, sx - 0.24, 0.03, sz - 0.24, 0.012);
  for (const s of [-1, 1]) g.box('@strip', 0, h * 0.55, s * (sz / 2 + 0.004), sx * 0.5, 0.035, 0.012, 0.004);
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.box('hazard', x * (sx / 2 - 0.2), h + 0.012, z * (sz / 2 - 0.1), 0.34, 0.03, 0.12, 0.006);
}
function lamps(g: GeoBuilder, x: number, y: number, z: number, n: number, dx: number): void {
  for (let i = 0; i < n; i++) g.box(i === 0 ? 'emissive_secondary' : 'emissive_primary', x + i * dx, y, z, 0.06, 0.05, 0.02, 0.006);
}
function wheel(g: GeoBuilder, x: number, y: number, z: number, r: number): void {
  g.lathe('hull_accent', x, y, z, [[r - 0.03, -0.02], [r, 0], [r - 0.03, 0.02], [r - 0.06, 0], [r - 0.03, -0.02]], 14);
  for (const a of [0, Math.PI / 3, (2 * Math.PI) / 3]) g.beam('hull_accent', [x + Math.cos(a) * r * 0.85, y, z + Math.sin(a) * r * 0.85], [x - Math.cos(a) * r * 0.85, y, z - Math.sin(a) * r * 0.85], 0.03, 0.025, 0.005);
  g.tube('metal_bare', [x, y - 0.24, z], [x, y, z], 0.022, 6);
}

/** Cargo tray: lashed crates (see LOW_PROPS), rails and a loading ramp lip. */
export function lowCargo(): GeoBuilder {
  const g = new GeoBuilder();
  tray(g, 3.6, 3.5);
  for (const z of [-1.62, 1.62]) {
    g.beam('metal_bare', [-1.7, 0.34, z], [1.7, 0.34, z], 0.05, 0.05, 0.01);
    for (const x of [-1.7, -0.6, 0.6, 1.7]) g.beam('metal_dark', [x, 0.08, z], [x, 0.36, z], 0.06, 0.06, 0.01);
  }
  // rolled tarpaulin and a short stack of deck plates
  g.tube('rubber', [0.0, 0.25, -1.36], [1.6, 0.25, -1.36], 0.13, 10, true);
  for (const x of [0.3, 1.3]) g.tube('hazard', [x, 0.25, -1.36], [x + 0.07, 0.25, -1.36], 0.138, 10);
  for (let i = 0; i < 4; i++) g.box(i % 2 ? 'plate_trim' : 'grating', 0.12 + i * 0.015, 0.15 + i * 0.055, 0.62 - i * 0.02, 0.7, 0.045, 1.1, 0.01);
  return g;
}

/** Battery bank: two rows of capacitor housings with copper bus bars. */
export function lowBattery(): GeoBuilder {
  const g = new GeoBuilder();
  tray(g, 3.6, 3.4);
  for (const z of [-0.86, 0.86]) {
    for (let i = 0; i < 3; i++) {
      const x = -1.12 + i * 1.12, s = z < 0 ? -1 : 1;
      g.box(i === 1 ? 'hull_primary' : 'hull_secondary', x, 0.5, z, 1.0, 0.76, 1.1, 0.06, 0.55);
      // cooling fins on top, terminal posts, a lit gauge on the outer face
      for (let k = 0; k < 6; k++) g.box('metal_dark', x - 0.36 + k * 0.145, 0.92, z + s * 0.12, 0.05, 0.1, 0.72, 0.012);
      g.cyl('copper', x, 0.86, z - s * 0.4, 0.07, 0.14, 10, 0.015);
      g.box('metal_dark', x, 0.52, z + s * 0.555, 0.62, 0.42, 0.02, 0.008);
      lamps(g, x - 0.2, 0.62, z + s * 0.572, 4, 0.13);
      g.box('@strip', x, 0.42, z + s * 0.57, 0.5, 0.03, 0.012, 0.004);
    }
    const zb = z - Math.sign(z) * 0.4;
    g.beam('copper', [-1.4, 1.01, zb], [1.4, 1.01, zb], 0.12, 0.035, 0.008);
  }
  // cable trench between the rows
  g.box('grating', 0, 0.13, 0, 3.2, 0.05, 0.5, 0.01);
  g.pipe('rubber', [[-1.4, 1.0, -0.46], [-1.62, 0.86, -0.3], [-1.62, 0.2, -0.1], [-1.5, 0.2, 0]], 0.045, 6);
  g.pipe('rubber', [[-1.4, 1.0, 0.46], [-1.66, 0.86, 0.3], [-1.66, 0.2, 0.12], [-1.5, 0.2, 0.06]], 0.045, 6);
  return g;
}

/** Pipe manifold: three runs at knee height on saddles, flanges, valve wheels, one elbow into the deck. */
export function lowManifold(): GeoBuilder {
  const g = new GeoBuilder();
  tray(g, 3.6, 3.4, 0.08);
  const run = (z: number, r: number, slot: string, y: number): void => {
    g.tube(slot, [-1.72, y, z], [1.72, y, z], r, 16, true);
    for (const x of [-1.72, -0.62, 0.62, 1.64]) g.tube('plate_trim', [x, y, z], [x + 0.08, y, z], r + 0.06, 16, true);
    for (const x of [-1.2, 1.15]) g.box('metal_dark', x, y / 2, z, 0.2, y, r * 1.7, 0.03);
  };
  run(-1.05, 0.34, 'hull_primary', 0.52);
  run(-0.2, 0.22, 'pipe', 0.42);
  run(0.42, 0.22, 'pipe', 0.42);
  // cross-overs and valves
  for (const x of [-0.25, 0.25]) g.tube('pipe', [x, 0.42, -0.95], [x, 0.42, 0.42], 0.1, 10);
  g.box('hull_secondary', 0, 0.5, -0.2, 0.42, 0.42, 0.42, 0.05);
  wheel(g, 0, 0.98, -0.2, 0.24);
  g.box('hull_secondary', 1.0, 0.5, 0.42, 0.34, 0.36, 0.36, 0.05);
  wheel(g, 1.0, 0.92, 0.42, 0.18);
  g.tube('hazard', [-0.45, 0.52, -1.05], [-0.2, 0.52, -1.05], 0.346, 16);
  // instrument box with a screen, copper sense lines
  g.box('hull_primary', -0.95, 0.5, 1.2, 1.1, 0.72, 0.5, 0.04, 0.55);
  g.box('metal_dark', -0.95, 0.88, 1.2, 1.16, 0.05, 0.56, 0.015);
  g.box('screen', -1.12, 0.58, 1.456, 0.5, 0.26, 0.012, 0.004);
  lamps(g, -0.72, 0.6, 1.456, 3, 0.12);
  g.pipe('copper', [[-0.5, 0.36, 1.2], [0.1, 0.24, 1.2], [0.4, 0.24, 0.9], [0.4, 0.36, 0.62]], 0.035, 6);
  g.pipe('copper', [[-0.5, 0.46, 1.1], [0.0, 0.3, 1.1], [0.28, 0.3, 0.86], [0.28, 0.4, 0.62]], 0.035, 6);
  g.pipe('pipe', [[1.3, 0.5, 1.3], [0.7, 0.5, 1.3], [0.7, 0.08, 1.3]], 0.13, 10);
  g.tube('plate_trim', [1.3, 0.5, 1.3], [1.38, 0.5, 1.3], 0.19, 12, true);
  return g;
}

function drum(g: GeoBuilder, slot: string, x: number, z: number, h: number, y = 0.1): void {
  const r = 0.3;
  g.lathe(slot, x, y, z, [[r - 0.02, 0], [r, 0.03], [r, h * 0.32], [r + 0.018, h * 0.34], [r, h * 0.37], [r, h * 0.63], [r + 0.018, h * 0.66], [r, h * 0.69], [r, h - 0.03], [r - 0.02, h], [r - 0.05, h], [r - 0.06, h - 0.03], [0, h - 0.03]], 18);
  g.lathe('hazard', x, y + h * 0.42, z, [[r + 0.004, 0], [r + 0.004, h * 0.16]], 18);
  g.cyl('metal_bare', x + 0.14, y + h - 0.03, z, 0.04, 0.05, 8, 0.01);
}
/** Coolant drums: a strapped group standing up, three lying in a cradle. */
export function lowDrums(): GeoBuilder {
  const g = new GeoBuilder();
  tray(g, 3.6, 3.5);
  drum(g, 'hull_accent', -1.25, -1.15, 0.94);
  drum(g, 'hull_accent', -0.58, -1.2, 0.94);
  drum(g, 'hull_secondary', -1.22, -0.48, 0.94);
  drum(g, 'hull_accent', -0.55, -0.54, 0.94);
  drum(g, 'hull_secondary', 0.12, -1.0, 0.94);
  g.beam('rubber', [-1.56, 0.62, -0.84], [-0.24, 0.62, -0.3], 0.02, 0.06, 0.004);
  // cradle
  for (const x of [-0.9, 0.55]) {
    g.box('metal_dark', x, 0.17, 0.95, 0.14, 0.16, 1.5, 0.02);
    for (const z of [0.22, 0.72, 1.18, 1.68]) g.beam('metal_dark', [x, 0.2, z], [x, 0.44, z], 0.1, 0.07, 0.012);
  }
  [0.47, 0.95, 1.43].forEach((z, i) => {
    g.tube(i === 1 ? 'hull_primary' : 'hull_accent', [-1.3, 0.5, z], [0.95, 0.5, z], 0.23, 16, true);
    for (const x of [-0.6, 0.18]) g.tube('plate_trim', [x, 0.5, z], [x + 0.06, 0.5, z], 0.245, 16);
    g.tube('metal_bare', [0.95, 0.5, z], [1.05, 0.5, z], 0.06, 8, true);
  });
  // transfer pump
  g.box('hull_secondary', 1.28, 0.42, -0.55, 0.62, 0.62, 1.0, 0.05, 0.55);
  g.box('screen', 1.28, 0.735, -0.4, 0.36, 0.012, 0.3, 0.004);
  lamps(g, 1.12, 0.74, -0.78, 3, 0.13);
  g.pipe('rubber', [[1.05, 0.5, 0.95], [1.4, 0.5, 0.95], [1.4, 0.4, 0.3], [1.36, 0.4, -0.06]], 0.06, 7);
  g.pipe('copper', [[1.0, 0.3, -0.8], [0.6, 0.2, -0.8], [0.44, 0.2, -0.9]], 0.04, 6);
  return g;
}

/** Floor turbine: a wide intake ring at shin height with fixed blades, a service hatch and a sensor box. */
export function lowTurbine(): GeoBuilder {
  const g = new GeoBuilder();
  tray(g, 3.6, 3.6, 0.08);
  const y = 0.08;
  g.lathe('hull_secondary', 0, y, 0, [[1.62, 0], [1.6, 0.26], [1.5, 0.42], [1.36, 0.46], [1.24, 0.42], [1.2, 0.3], [1.2, 0]], 36);
  g.lathe('plate_trim', 0, y, 0, [[1.52, 0.4], [1.46, 0.47], [1.38, 0.47], [1.36, 0.45]], 36);
  g.lathe('@strip', 0, y + 0.31, 0, [[1.206, 0.05], [1.206, 0]], 36);
  g.lathe('metal_dark', 0, y, 0, [[1.2, 0.03], [0, 0.03]], 24);
  g.lathe('metal_dark', 0, y, 0, [[0.34, 0], [0.34, 0.3], [0.26, 0.4], [0.1, 0.45], [0, 0.45]], 18);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2;
    g.pushE(0, y + 0.2, 0, 0, a, 0);
    g.pushE(0.76, 0, 0, 0.62, 0, 0);
    g.box('metal_dark', 0, 0, 0, 0.92, 0.025, 0.3, 0.008);
    g.pop();
    g.pop();
  }
  // guard spokes and lifting eyes
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    g.beam('hull_primary', [c * 0.2, y + 0.46, s * 0.2], [c * 1.42, y + 0.47, s * 1.42], 0.1, 0.05, 0.012);
    g.box('hazard', c * 1.95 * 0.9, 0.12, s * 1.95 * 0.9, 0.3, 0.05, 0.3, 0.01);
    g.cyl('metal_bare', c * 1.755, 0.12, s * 1.755, 0.09, 0.16, 10, 0.02);
  }
  g.box('hull_primary', 1.42, 0.42, 1.42, 0.5, 0.62, 0.5, 0.04, 0.55);
  g.box('screen', 1.42, 0.735, 1.42, 0.3, 0.012, 0.3, 0.004);
  return g;
}

/** Cable stores: two reels lying flat, a tool chest and folded solar panels. */
export function lowCables(): GeoBuilder {
  const g = new GeoBuilder();
  tray(g, 3.6, 3.5);
  const reel = (x: number, z: number, r: number, h: number, slot: string): void => {
    g.cyl('plate_trim', x, 0.1, z, r, 0.07, 26, 0.02);
    g.lathe(slot, x, 0.17, z, [[r * 0.86, 0], [r * 0.9, h * 0.14], [r * 0.86, h * 0.28], [r * 0.9, h * 0.42], [r * 0.86, h * 0.57], [r * 0.9, h * 0.71], [r * 0.86, h * 0.86], [r * 0.84, h]], 26);
    g.cyl('plate_trim', x, 0.17 + h, z, r, 0.07, 26, 0.02);
    g.lathe('metal_dark', x, 0.24 + h, z, [[r * 0.36, 0], [r * 0.36, 0.05], [r * 0.24, 0.05], [r * 0.24, -0.02], [0, -0.02]], 18);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      g.cyl('metal_bare', x + Math.cos(a) * r * 0.68, 0.24 + h, z + Math.sin(a) * r * 0.68, 0.04, 0.03, 8, 0.008);
    }
  };
  reel(-0.86, -0.82, 0.82, 0.52, 'rubber');
  reel(0.86, -0.9, 0.7, 0.36, 'copper');
  g.pipe('rubber', [[0.86, 0.32, -0.28], [0.5, 0.2, 0.0], [0.0, 0.16, 0.1], [-0.4, 0.16, 0.16]], 0.05, 6);
  // folded panels on a frame
  for (let i = 0; i < 4; i++) {
    g.box('plate_trim', -0.95, 0.2 + i * 0.1, 0.95, 1.36, 0.05, 1.06, 0.012);
    if (i === 3) g.box('solar_cell', -0.95, 0.532, 0.95, 1.24, 0.014, 0.94, 0.004);
  }
  for (const x of [-1.6, -0.3]) for (const z of [0.46, 1.44]) g.box('metal_dark', x, 0.32, z, 0.08, 0.46, 0.08, 0.012);
  return g;
}
