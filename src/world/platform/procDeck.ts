/**
 * Procedural fallback kit — deck pieces (floors, build pad, path kerb, ramp, retaining wall).
 * Conventions match docs/ASSET_SPEC.md "Platform kit": origin at the cell centre, deck top at
 * y = 0, cell spans ±2 m. Side pieces are modelled for the +Z side; the ramp rises toward −Z.
 * Slots are palette material names; `@strip` / `@lamp` are the platform's power-driven emissives.
 */
import { LEVEL_H } from '../../core/types';
import { GeoBuilder, type P2 } from './geo';
import { PAD_HEIGHT } from './grid';

const H = 2; // half cell

function ngon(r: number, sides: number, phase = 0): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < sides; i++) {
    const a = phase + (i / sides) * Math.PI * 2;
    out.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return out;
}
/** Square of half-size `h` with its corners cut by `c`. */
function cutSquare(h: number, c: number): P2[] {
  return [[h - c, -h], [h, -h + c], [h, h - c], [h - c, h], [-h + c, h], [-h, h - c], [-h, -h + c], [-h + c, -h]];
}
function bolt(g: GeoBuilder, x: number, y: number, z: number, r = 0.055): void {
  g.lathe('plate_trim', x, y, z, [[r, 0], [r, 0.018], [r * 0.6, 0.03], [0, 0.03]], 6);
}

/** Walk-only deck: dark tread plating, woven anti-slip bars (omnidirectional — kerbs and guide lights give direction). */
export function floorPath(): GeoBuilder {
  const g = new GeoBuilder();
  for (let ix = 0; ix < 2; ix++) for (let iz = 0; iz < 2; iz++) {
    const x0 = -H + ix * 2, z0 = -H + iz * 2;
    g.plate('grating', x0, z0, x0 + 2, z0 + 2, 0, 0.035);
    const alongX = (ix + iz) % 2 === 0;
    for (const k of [-0.56, -0.28, 0, 0.28, 0.56]) {
      if (alongX) g.box('plate_trim', x0 + 1, 0.006, z0 + 1 + k, 1.56, 0.024, 0.12, 0.01);
      else g.box('plate_trim', x0 + 1 + k, 0.006, z0 + 1, 0.12, 0.024, 1.56, 0.01);
    }
  }
  return g;
}

/** Walk + build deck: light plating with a hex socket inlay and small emissive nodes. */
export function floorOpen(): GeoBuilder {
  const g = new GeoBuilder();
  for (let ix = 0; ix < 2; ix++) for (let iz = 0; iz < 2; iz++) {
    const x0 = -H + ix * 2, z0 = -H + iz * 2;
    g.plate('plate_floor', x0, z0, x0 + 2, z0 + 2, 0, 0.03);
  }
  const ph = Math.PI / 6;
  g.prism('hull_secondary', ngon(1.52, 6, ph), -0.01, 0.016, 0.016);
  // socket kerb + recessed hub
  g.lathe('plate_trim', 0, 0.016, 0, [[1.08, 0], [1.08, 0.02], [1.04, 0.03], [0.96, 0.03], [0.92, 0.02], [0.92, 0]], 6, ph);
  g.lathe('plate_trim', 0, 0.016, 0, [[0.42, 0], [0.42, 0.014], [0.36, 0.022], [0, 0.022]], 6, ph);
  for (let i = 0; i < 6; i++) {
    const a = ph + (i / 6) * Math.PI * 2;
    // spokes + emissive nodes at the hex vertices
    g.push(0, 0, 0, -a);
    g.box('plate_trim', 0.68, 0.02, 0, 0.44, 0.012, 0.07, 0.004);
    g.pop();
    g.lathe('@strip', Math.cos(a) * 1.3, 0.016, Math.sin(a) * 1.3, [[0.075, 0], [0.075, 0.012], [0, 0.016]], 6);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bolt(g, sx * 1.72, 0, sz * 1.72);
  return g;
}

/** Filler deck A: four plain bolted plates. */
export function floorPlainA(): GeoBuilder {
  const g = new GeoBuilder();
  for (let ix = 0; ix < 2; ix++) for (let iz = 0; iz < 2; iz++) {
    const x0 = -H + ix * 2, z0 = -H + iz * 2;
    g.plate('plate_floor', x0, z0, x0 + 2, z0 + 2, 0, 0.035);
    for (const sx of [0.22, 1.78]) for (const sz of [0.22, 1.78]) bolt(g, x0 + sx, 0, z0 + sz);
  }
  return g;
}

/** Filler deck B: one long plate, a service hatch and a drain grate. */
export function floorPlainB(): GeoBuilder {
  const g = new GeoBuilder();
  g.plate('plate_floor', -H, -H, H, 0, 0, 0.035);
  g.plate('plate_floor', -H, 0, 0, H, 0, 0.035);
  g.plate('plate_trim', 0, 0, H, H, -0.004, 0.035);
  // hatch
  g.plate('hull_secondary', 0.3, 0.3, 1.7, 1.7, 0.012, 0.03, 0.016);
  g.box('plate_trim', 1.0, 0.022, 0.55, 0.5, 0.03, 0.06, 0.012);
  for (const sx of [0.42, 1.58]) for (const sz of [0.42, 1.58]) bolt(g, sx, 0.012, sz, 0.045);
  // drain grate
  g.plate('grating', -1.6, 0.55, -0.4, 1.45, 0.004, 0.02);
  for (let i = 0; i < 5; i++) g.box('plate_trim', -1.0, 0.008, 0.68 + i * 0.16, 1.1, 0.02, 0.05, 0.008);
  for (const sx of [-1.75, -0.25]) for (const sz of [-1.75, -0.25]) bolt(g, sx, 0, sz);
  for (const sx of [0.25, 1.75]) bolt(g, sx, 0, -1.75);
  return g;
}

/** Hearth court tile: dark trim plate with a painted inlay (lies under the Hearth). */
export function floorCourt(): GeoBuilder {
  const g = new GeoBuilder();
  g.plate('plate_trim', -H, -H, H, H, 0, 0.035);
  g.plate('hull_secondary', -1.62, -1.62, 1.62, 1.62, 0.012, 0.03, 0.014);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) bolt(g, sx * 1.8, 0, sz * 1.8);
  return g;
}

/** Raised armoured build pad: dark plinth, socket ring, white edge bars, hazard corners, side light bars. */
export function padBuild(): GeoBuilder {
  const g = new GeoBuilder();
  const top = PAD_HEIGHT;
  g.plate('plate_trim', -H, -H, H, H, 0, 0.03);
  g.ao = 0.85;
  g.prism('metal_dark', cutSquare(1.82, 0.34), 0, top - 0.07, 0.02);
  g.ao = 1;
  g.prism('hull_secondary', cutSquare(1.76, 0.34), top - 0.07, top, 0.03);
  // socket: kerb ring, recessed disc, hub
  g.lathe('plate_trim', 0, top, 0, [[1.42, 0], [1.42, 0.016], [1.38, 0.026], [1.3, 0.026], [1.26, 0.016], [1.26, 0]], 40);
  g.lathe('metal_dark', 0, top, 0, [[1.26, 0.005], [0.62, 0.005], [0.62, 0.022], [0.56, 0.03], [0.2, 0.03], [0.2, 0.012], [0, 0.012]], 40);
  for (let i = 0; i < 4; i++) {
    g.push(0, 0, 0, (i * Math.PI) / 2);
    // radial latch slots on the disc
    g.box('plate_trim', 0, top + 0.012, 0.94, 0.16, 0.016, 0.5, 0.006);
    // side light bar in a recessed frame
    g.box('plate_trim', 0, 0.09, 1.815, 1.86, 0.11, 0.03, 0.01);
    g.box('@strip', 0, 0.09, 1.83, 1.6, 0.045, 0.02, 0.006);
    // painted edge bar on the armour plate
    g.box('hull_primary', 0, top + 0.004, 1.6, 1.5, 0.012, 0.13, 0.004);
    g.pop();
    // corners: hazard bar, bollard socket
    g.push(0, 0, 0, (i * Math.PI) / 2 + Math.PI / 4);
    g.box('hazard', 0, top + 0.004, 2.02, 0.62, 0.012, 0.15, 0.004);
    g.cyl('metal_dark', 0, top, 1.76, 0.15, 0.012, 10, 0.004);
    g.pop();
  }
  return g;
}

/** Locking bollard that rises from a pad corner when a tower is seated (origin = its top when flush). */
export function padBollard(): GeoBuilder {
  const g = new GeoBuilder();
  g.lathe('metal_bare', 0, -0.34, 0, [[0.105, 0], [0.105, 0.3], [0.09, 0.325], [0.09, 0.34], [0, 0.34]], 10);
  g.lathe('@strip', 0, 0, 0, [[0.07, 0], [0.07, 0.01], [0, 0.014]], 10);
  return g;
}

/** Kerb with a light strip along the +Z side of a path cell. */
export function pathKerb(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('plate_trim', 0, 0.018, 1.9, 4, 0.076, 0.16, 0.022);
  g.box('@strip', 0, 0.058, 1.9, 3.7, 0.014, 0.06, 0.004);
  return g;
}

/** Threshold strip where a path meets open (mazing) floor, +Z side. */
export function pathThreshold(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('plate_trim', 0, 0.006, 1.9, 4, 0.03, 0.2, 0.01);
  for (const x of [-1.5, -0.5, 0.5, 1.5]) g.box('hazard', x, 0.016, 1.9, 0.5, 0.016, 0.12, 0.004);
  return g;
}

/** 4 m run, 1.5 m rise, rising toward −Z. Low edge (z = +2) at y = 0. */
export function ramp(): GeoBuilder {
  const g = new GeoBuilder();
  const rise = LEVEL_H;
  const slope = Math.atan2(rise, 4);
  const len = Math.hypot(4, rise);
  // tread surface, built in the slope's frame (local +Z runs downhill)
  g.pushE(0, rise / 2, 0, slope, 0, 0);
  g.box('grating', 0, -0.06, 0, 3.4, 0.12, len, 0.02);
  const bars = 9;
  for (let i = 0; i < bars; i++) {
    const z = -len / 2 + ((i + 0.5) / bars) * len;
    g.box('plate_trim', 0, 0.008, z, 3.1, 0.03, 0.13, 0.012);
  }
  for (const sx of [-1, 1]) {
    // stringers with light strips
    g.box('plate_trim', sx * 1.85, 0.0, 0, 0.3, 0.2, len, 0.03);
    g.box('@strip', sx * 1.85, 0.104, 0, 0.07, 0.014, len - 0.3, 0.004);
  }
  g.pop();
  // side cheeks + underside fill so the wedge reads solid
  for (const sx of [-1, 1]) {
    const x = sx * 1.98;
    g.poly('hull_secondary', [[x, -0.02, 2], [x, rise - 0.1, -2], [x, -0.02, -2]], [sx, 0, 0], undefined, [[0.7, 0, 0.3], [1, 0, 0], [0.5, 0, 0.6]]);
    g.beam('metal_dark', [sx * 1.9, 0.02, 0.6], [sx * 1.9, rise * 0.62, -1.9], 0.1, 0.1, 0.01);
    g.beam('metal_dark', [sx * 1.9, 0.02, -0.7], [sx * 1.9, rise * 0.62, -1.9], 0.1, 0.1, 0.01);
  }
  // foot plate at the low edge, hazard lip at the top
  g.box('plate_trim', 0, 0.0, 1.9, 3.9, 0.05, 0.2, 0.015);
  g.box('hazard', 0, rise + 0.004, -1.93, 3.4, 0.02, 0.12, 0.006);
  return g;
}

/**
 * Retaining wall panel for the +Z side of a raised cell. Origin at the cell centre on the UPPER
 * deck; the panel hangs from y = 0 down to −LEVEL_H just outside the cell boundary.
 */
export function wallPanel(): GeoBuilder {
  const g = new GeoBuilder();
  const hgt = LEVEL_H;
  g.box('metal_dark', 0, -hgt / 2, 2.03, 4, hgt, 0.06, 0);
  for (const sx of [-1, 1]) {
    g.box('hull_secondary', sx * 1.0, -0.7, 2.085, 1.8, 1.04, 0.09, 0.035, 0.7);
    g.box('plate_trim', sx * 1.0, -0.3, 2.13, 1.36, 0.09, 0.03, 0.008);
    g.box('@strip', sx * 1.0, -0.3, 2.142, 1.2, 0.04, 0.02, 0.005);
  }
  // vent on the left panel, access plate on the right
  g.box('metal_dark', -1.0, -0.86, 2.135, 0.9, 0.36, 0.02, 0.006);
  for (let i = 0; i < 4; i++) g.box('plate_trim', -1.0, -1.0 + i * 0.09, 2.15, 0.84, 0.03, 0.03, 0.006);
  g.box('plate_trim', 1.0, -0.86, 2.135, 0.7, 0.3, 0.02, 0.008);
  // ribs, plinth, cap kerb
  for (const x of [-1.93, 0, 1.93]) g.box('metal_dark', x, -0.72, 2.11, 0.14, 1.2, 0.16, 0.03, 0.6);
  g.box('plate_trim', 0, -hgt + 0.11, 2.12, 4, 0.22, 0.24, 0.035, 0.55);
  g.box('plate_trim', 0, 0.0, 2.03, 4, 0.12, 0.22, 0.03);
  return g;
}
