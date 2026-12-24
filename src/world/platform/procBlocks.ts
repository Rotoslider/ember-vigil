/**
 * Procedural fallback kit — the six 4×4 m "structure" blocks that dress '#' cells:
 * a generator, b tank cluster, c container stack, d pump station, e antenna relay, f vent stack.
 * Origin at the cell centre on the deck (y = 0). Each stays inside ±1.9 m.
 */
import { GeoBuilder, type P2, type P3 } from './geo';

function flange(g: GeoBuilder, slot: string, x: number, y: number, z: number, r: number, t = 0.08): void {
  g.lathe(slot, x, y, z, [[r, 0], [r + 0.07, 0.01], [r + 0.07, t - 0.01], [r, t]], 12);
}
function statusLights(g: GeoBuilder, x: number, y: number, z: number, n: number, dx: number): void {
  for (let i = 0; i < n; i++) g.box(i === 0 ? 'emissive_secondary' : 'emissive_primary', x + i * dx, y, z, 0.07, 0.07, 0.03, 0.01);
}
/** Vertical pressure tank with domed ends, bands and a top valve. */
function tank(g: GeoBuilder, x: number, z: number, r: number, h: number, slot: string): void {
  const y0 = 0.3;
  const prof: P2[] = [[r * 0.55, y0], [r * 0.86, y0 + 0.1], [r, y0 + 0.32], [r, h - 0.42], [r * 0.9, h - 0.2], [r * 0.62, h - 0.06], [0.14, h]];
  g.lathe(slot, x, 0, z, prof, 22);
  for (const t of [0.3, 0.62]) {
    const y = y0 + (h - y0) * t;
    g.lathe('plate_trim', x, y, z, [[r, 0], [r + 0.035, 0.012], [r + 0.035, 0.1], [r, 0.112]], 22);
  }
  // skirt legs
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    g.beam('metal_dark', [x + Math.cos(a) * r * 0.86, 0.16, z + Math.sin(a) * r * 0.86], [x + Math.cos(a) * r * 0.8, y0 + 0.36, z + Math.sin(a) * r * 0.8], 0.12, 0.12, 0.02);
  }
  g.cyl('metal_bare', x, h - 0.02, z, 0.13, 0.2, 10, 0.02);
  g.lathe('emissive_secondary', x, h + 0.18, z, [[0.06, 0], [0.06, 0.05], [0, 0.07]], 8);
}

/** kit_block_a — generator. */
export function blockGenerator(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('metal_dark', 0, 0.1, 0, 3.6, 0.2, 3.1, 0.04, 0.5);
  g.box('hazard', 0, 0.2, 1.52, 3.3, 0.09, 0.05, 0.01);
  g.box('hazard', 0, 0.2, -1.52, 3.3, 0.09, 0.05, 0.01);
  // main housing + roof
  g.box('hull_secondary', -0.35, 1.2, 0, 2.6, 2.0, 2.5, 0.09, 0.55);
  g.box('hull_primary', -0.35, 2.26, 0, 2.72, 0.14, 2.62, 0.045);
  g.box('plate_trim', -0.35, 0.3, 0, 2.7, 0.2, 2.6, 0.03, 0.5);
  // louvres both long sides
  for (const sz of [-1, 1]) {
    g.box('metal_dark', -0.35, 1.2, sz * 1.252, 2.0, 1.3, 0.03, 0.01);
    for (let i = 0; i < 7; i++) g.box('grating', -0.35, 0.68 + i * 0.175, sz * 1.275, 1.9, 0.09, 0.06, 0.015);
    for (const x of [-1.42, 0.72]) g.box('plate_trim', x, 1.2, sz * 1.27, 0.09, 1.44, 0.05, 0.012);
  }
  // end doors with handles
  g.box('plate_trim', -1.655, 1.15, 0, 0.03, 1.6, 1.9, 0.01);
  g.box('hull_secondary', -1.675, 1.15, -0.48, 0.03, 1.5, 0.86, 0.02);
  g.box('hull_secondary', -1.675, 1.15, 0.48, 0.03, 1.5, 0.86, 0.02);
  g.box('metal_bare', -1.7, 1.1, -0.08, 0.03, 0.3, 0.04, 0.01);
  g.box('metal_bare', -1.7, 1.1, 0.08, 0.03, 0.3, 0.04, 0.01);
  // roof: fan housing, exhaust stacks
  g.lathe('metal_dark', 0.15, 2.33, 0.35, [[0.78, 0], [0.78, 0.2], [0.7, 0.28], [0.62, 0.28], [0.62, 0.2]], 20);
  g.lathe('grating', 0.15, 2.33, 0.35, [[0.62, 0.2], [0.1, 0.24], [0, 0.24]], 20);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.beam('metal_bare', [0.15, 2.585, 0.35], [0.15 + Math.cos(a) * 0.66, 2.575, 0.35 + Math.sin(a) * 0.66], 0.04, 0.03, 0.006);
  }
  for (const [x, z, h, r] of [[-1.1, -0.7, 1.5, 0.2], [-1.1, -0.15, 1.15, 0.15]] as const) {
    g.lathe('metal_heat', x, 2.33, z, [[r + 0.06, 0], [r + 0.06, 0.1], [r, 0.14], [r, h - 0.22], [r + 0.05, h - 0.2], [r + 0.05, h], [r - 0.03, h], [r - 0.03, h - 0.25]], 14);
    g.beam('metal_dark', [x, 2.33 + h * 0.6, z], [x + 0.5, 2.33, z], 0.035, 0.035, 0.006);
  }
  // control cabinet
  g.box('hull_primary', 1.42, 0.95, 0.55, 0.62, 1.5, 1.2, 0.04, 0.6);
  g.box('screen', 1.74, 1.25, 0.55, 0.02, 0.4, 0.7, 0.006);
  for (let i = 0; i < 4; i++) g.box(i === 0 ? 'emissive_secondary' : 'emissive_primary', 1.74, 0.86, 0.25 + i * 0.2, 0.02, 0.07, 0.07, 0.006);
  g.box('metal_dark', 1.42, 1.74, 0.55, 0.66, 0.08, 1.24, 0.02);
  // fuel cell + cabling
  g.tube('copper', [1.35, 0.55, -1.2], [1.35, 0.55, -0.35], 0.32, 14, true);
  g.lathe('plate_trim', 1.35, 0.2, -0.78, [[0.2, 0], [0.2, 0.1]], 8);
  g.pipe('rubber', [[1.1, 0.25, 1.25], [1.1, 0.25, 1.4], [0.4, 0.25, 1.4], [0.4, 0.5, 1.3]], 0.05, 6);
  g.pipe('rubber', [[1.35, 0.88, -0.35], [1.35, 1.2, -0.2], [1.35, 1.2, -0.06]], 0.045, 6);
  return g;
}

/** kit_block_b — tank cluster. */
export function blockTanks(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('metal_dark', 0, 0.09, 0, 3.6, 0.18, 3.6, 0.04, 0.5);
  g.box('plate_trim', 0, 0.2, 0, 3.3, 0.06, 3.3, 0.02);
  tank(g, -0.86, -0.8, 0.8, 3.5, 'hull_primary');
  tank(g, 0.95, -0.65, 0.68, 2.7, 'hull_secondary');
  tank(g, 0.1, 0.95, 0.84, 4.4, 'hull_primary');
  g.lathe('hazard', 0.95, 1.95, -0.65, [[0.69, 0], [0.69, 0.24]], 22);
  // manifold
  const yM = 0.62;
  g.pipe('pipe', [[-0.86, yM, -0.1], [-0.86, yM, 0.35], [-0.62, yM, 0.6]], 0.11, 8);
  g.pipe('pipe', [[0.95, yM, -0.05], [0.95, yM, 0.5], [0.82, yM, 0.7]], 0.1, 8);
  g.pipe('pipe', [[-1.5, 0.5, 1.5], [1.55, 0.5, 1.5], [1.55, 0.5, 0.2], [1.5, 0.5, -0.1]], 0.09, 8);
  flange(g, 'plate_trim', -1.5, 0.46, 1.5, 0.09);
  // riser to the tall tank's crown
  g.pipe('copper', [[-0.72, 0.5, 1.5], [-0.72, 0.5, 1.62], [-0.72, 4.1, 1.62], [-0.3, 4.3, 1.2]], 0.06, 8);
  // ladder on the tall tank
  const lx = 0.1 + 0.84 + 0.08;
  for (const dz of [-0.2, 0.2]) g.beam('metal_bare', [lx, 0.3, 0.95 + dz], [lx, 4.2, 0.95 + dz], 0.04, 0.04, 0.008);
  for (let i = 0; i < 12; i++) g.beam('metal_bare', [lx, 0.55 + i * 0.32, 0.75], [lx, 0.55 + i * 0.32, 1.15], 0.03, 0.03, 0.006);
  // valve wheel + gauge
  g.lathe('hull_accent', 1.55, 0.72, 0.9, [[0.2, 0], [0.23, 0.02], [0.2, 0.04], [0.17, 0.02], [0.2, 0]], 14);
  g.tube('metal_bare', [1.55, 0.5, 0.9], [1.55, 0.76, 0.9], 0.025, 6);
  g.box('hull_secondary', -1.5, 0.6, -1.55, 0.5, 0.8, 0.3, 0.03, 0.6);
  g.box('screen', -1.5, 0.75, -1.39, 0.34, 0.24, 0.02, 0.006);
  return g;
}

function crate(g: GeoBuilder, slot: string, sx: number, sy: number, sz: number): void {
  g.box(slot, 0, sy / 2, 0, sx, sy, sz, 0.04, 0.6);
  // corrugation
  const n = Math.round(sx / 0.28);
  for (let i = 0; i < n; i++) {
    const x = -sx / 2 + ((i + 0.5) / n) * sx;
    for (const s of [-1, 1]) g.box(slot, x, sy / 2, s * (sz / 2 + 0.012), 0.12, sy - 0.26, 0.03, 0.012);
    g.box(slot, x, sy + 0.01, 0, 0.12, 0.03, sz - 0.24, 0.012);
  }
  // frame + corner castings
  for (const ex of [-1, 1]) for (const ez of [-1, 1]) {
    g.box('metal_dark', ex * (sx / 2 - 0.05), sy / 2, ez * (sz / 2 - 0.05), 0.13, sy + 0.02, 0.13, 0.02);
  }
  for (const ey of [0.05, sy - 0.05]) for (const ez of [-1, 1]) g.box('metal_dark', 0, ey, ez * (sz / 2 - 0.04), sx, 0.1, 0.11, 0.02);
  // doors on the +X end
  g.box('plate_trim', sx / 2 + 0.012, sy / 2, 0, 0.03, sy - 0.22, sz - 0.26, 0.01);
  for (const z of [-sz * 0.22, -0.07, 0.07, sz * 0.22]) g.beam('metal_bare', [sx / 2 + 0.04, 0.12, z], [sx / 2 + 0.04, sy - 0.12, z], 0.035, 0.035, 0.008);
  g.box('hazard', sx / 2 + 0.03, sy * 0.5, 0, 0.02, 0.1, sz * 0.5, 0.005);
}

/** kit_block_c — container stack. */
export function blockContainers(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('plate_trim', 0, 0.03, 0, 3.7, 0.06, 3.6, 0.02);
  g.push(0, 0.06, -0.88, 0);
  crate(g, 'hull_accent', 3.5, 1.5, 1.6);
  g.pop();
  g.push(0, 0.06, 0.9, 0);
  crate(g, 'hull_secondary', 3.5, 1.5, 1.6);
  g.pop();
  g.push(-0.15, 1.58, -0.2, 0.16);
  crate(g, 'hull_primary', 3.0, 1.4, 1.7);
  g.pop();
  g.push(0.9, 3.0, -0.3, -0.3);
  crate(g, 'hull_secondary', 1.3, 1.0, 1.2);
  g.pop();
  // lashing + a loose drum
  g.beam('rubber', [-1.2, 1.6, 1.72], [-1.2, 0.08, 1.72], 0.07, 0.02, 0.004);
  g.beam('rubber', [0.9, 1.6, 1.72], [0.9, 0.08, 1.72], 0.07, 0.02, 0.004);
  g.lathe('hull_accent', -1.25, 1.58, 1.15, [[0.28, 0], [0.3, 0.04], [0.3, 0.38], [0.31, 0.42], [0.3, 0.46], [0.3, 0.8], [0.28, 0.84], [0, 0.84]], 14);
  return g;
}

/** kit_block_d — pump station. */
export function blockPump(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('concrete', 0, 0.16, 0, 3.6, 0.32, 3.2, 0.05, 0.5);
  g.box('hazard', 0, 0.3, 1.58, 3.2, 0.06, 0.05, 0.01);
  // pump casing (volute) + motor on a skid
  g.box('metal_dark', 0.1, 0.44, 0.2, 2.9, 0.24, 1.3, 0.04);
  g.tube('hull_secondary', [-1.15, 1.15, 0.2], [-0.15, 1.15, 0.2], 0.66, 20, true);
  g.tube('plate_trim', [-1.25, 1.15, 0.2], [-1.15, 1.15, 0.2], 0.72, 20, true);
  g.tube('plate_trim', [-0.15, 1.15, 0.2], [-0.03, 1.15, 0.2], 0.72, 20, true);
  g.tube('metal_bare', [-0.03, 1.15, 0.2], [0.35, 1.15, 0.2], 0.16, 10);
  g.tube('hull_accent', [0.35, 1.15, 0.2], [1.5, 1.15, 0.2], 0.46, 18, true);
  for (let i = 0; i < 6; i++) g.tube('metal_dark', [0.5 + i * 0.16, 1.15, 0.2], [0.56 + i * 0.16, 1.15, 0.2], 0.52, 18, true);
  g.box('hull_secondary', 0.95, 1.72, 0.2, 0.5, 0.2, 0.4, 0.03);
  for (const x of [-1.0, -0.3, 0.6, 1.3]) g.box('metal_dark', x, 0.6, 0.2, 0.18, 0.3, 1.0, 0.03);
  // discharge riser → over the top → down into the deck
  const R = 0.24;
  g.pipe('pipe', [[-0.65, 1.7, 0.2], [-0.65, 2.75, 0.2], [-0.65, 2.75, -1.25], [-0.65, 0.32, -1.25]], R, 12);
  flange(g, 'plate_trim', -0.65, 1.78, 0.2, R);
  flange(g, 'plate_trim', -0.65, 0.34, -1.25, R, 0.1);
  g.tube('plate_trim', [-0.65, 2.75, -0.6], [-0.65, 2.75, -0.48], R + 0.07, 12, true);
  // suction line out the end, elbow down
  g.pipe('pipe', [[-1.25, 1.15, 0.2], [-1.62, 1.15, 0.2], [-1.62, 1.15, 1.2], [-1.62, 0.32, 1.2]], 0.2, 12);
  flange(g, 'plate_trim', -1.62, 0.34, 1.2, 0.2, 0.1);
  // gate valve with hand wheel on the riser
  g.box('hull_secondary', -0.65, 2.3, 0.2, 0.62, 0.34, 0.62, 0.05);
  g.tube('metal_bare', [-0.65, 2.3, 0.5], [-0.65, 2.3, 0.86], 0.035, 6);
  g.pushE(-0.65, 2.3, 0.86, Math.PI / 2, 0, 0);
  g.lathe('hull_accent', 0, 0, 0, [[0.26, -0.03], [0.3, 0], [0.26, 0.03], [0.22, 0], [0.26, -0.03]], 16);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI;
    g.beam('hull_accent', [Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26], [-Math.cos(a) * 0.26, 0, -Math.sin(a) * 0.26], 0.035, 0.035, 0.006);
  }
  g.pop();
  // control kiosk + copper lines
  g.box('hull_primary', 1.25, 1.1, -1.15, 0.8, 1.6, 0.55, 0.04, 0.6);
  g.box('screen', 1.25, 1.4, -0.87, 0.5, 0.36, 0.02, 0.006);
  for (let i = 0; i < 3; i++) g.box(i === 0 ? 'emissive_secondary' : 'emissive_primary', 1.05 + i * 0.2, 1.02, -0.87, 0.08, 0.08, 0.02, 0.006);
  g.box('metal_dark', 1.25, 1.94, -1.15, 0.86, 0.08, 0.62, 0.02);
  g.pipe('copper', [[0.9, 0.7, -0.88], [0.9, 0.5, -0.5], [0.9, 0.5, -0.3]], 0.04, 6);
  g.pipe('copper', [[1.05, 0.7, -0.88], [1.05, 0.42, -0.5], [1.05, 0.42, -0.3]], 0.04, 6);
  // gauge
  g.tube('metal_bare', [-1.0, 1.8, 0.2], [-1.0, 2.05, 0.2], 0.025, 6);
  g.tube('hull_primary', [-1.0, 2.14, 0.14], [-1.0, 2.14, 0.26], 0.13, 12, true);
  return g;
}

/** kit_block_e — antenna relay. */
export function blockAntenna(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('metal_dark', 0, 0.12, 0, 3.0, 0.24, 3.0, 0.04, 0.5);
  g.box('plate_trim', 0, 0.27, 0, 2.2, 0.06, 2.2, 0.02);
  // lattice mast
  const baseR = 0.72, topR = 0.24, y0 = 0.3, y1 = 5.3;
  const bays = 6;
  const corner = (i: number, t: number): P3 => {
    const r = baseR + (topR - baseR) * t;
    const sx = i === 0 || i === 3 ? -1 : 1, sz = i < 2 ? -1 : 1;
    return [sx * r, y0 + (y1 - y0) * t, sz * r];
  };
  for (let i = 0; i < 4; i++) g.beam('hull_primary', corner(i, 0), corner(i, 1), 0.1, 0.1, 0.02);
  for (let b = 0; b <= bays; b++) {
    const t = b / bays;
    for (let i = 0; i < 4; i++) {
      g.beam('metal_dark', corner(i, t), corner((i + 1) % 4, t), 0.055, 0.055, 0.01);
      if (b < bays) {
        const t2 = (b + 1) / bays;
        if ((b + i) % 2 === 0) g.beam('metal_dark', corner(i, t), corner((i + 1) % 4, t2), 0.045, 0.045, 0.008);
        else g.beam('metal_dark', corner((i + 1) % 4, t), corner(i, t2), 0.045, 0.045, 0.008);
      }
    }
  }
  g.box('plate_trim', 0, y1 + 0.04, 0, 0.7, 0.08, 0.7, 0.02);
  // whip antennas + beacon
  g.taper('metal_bare', [0, y1 + 0.08, 0], [0, 6.25, 0], 0.035, 0.012, 6);
  g.taper('metal_bare', [0.26, y1 + 0.08, -0.26], [0.34, 5.95, -0.34], 0.02, 0.008, 6);
  g.ball('emissive_secondary', 0, 6.28, 0, 0.06, 9, 5);
  // main dish, tilted up and out toward +Z/+X
  g.pushE(0.32, 3.9, 0.42, 1.05, 0.6, 0);
  const dish: P2[] = [];
  for (let i = 0; i <= 6; i++) {
    const r = (i / 6) * 1.05;
    dish.push([r, 0.34 * (r / 1.05) ** 2]);
  }
  g.lathe('hull_primary', 0, 0, 0, [...dish].reverse(), 24);
  g.lathe('hull_secondary', 0, -0.012, 0, dish, 24);
  g.lathe('plate_trim', 0, 0.33, 0, [[1.05, 0], [1.08, 0.02], [1.05, 0.04]], 24);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    g.beam('metal_bare', [Math.cos(a) * 0.9, 0.26, Math.sin(a) * 0.9], [0, 0.82, 0], 0.03, 0.03, 0.006);
  }
  g.lathe('metal_dark', 0, 0.76, 0, [[0.09, 0], [0.11, 0.06], [0.07, 0.16], [0, 0.16]], 8);
  g.lathe('emissive_primary', 0, 0.74, 0, [[0.05, 0.02], [0.05, 0], [0, 0]], 8);
  g.tube('metal_dark', [0, -0.5, 0], [0, 0, 0], 0.09, 8);
  g.pop();
  g.beam('metal_dark', [0.1, 3.5, 0.1], [0.45, 3.5, 0.55], 0.1, 0.1, 0.02);
  // drum antennas
  g.tube('hull_primary', [-0.5, 2.7, -0.46], [-0.86, 2.7, -0.8], 0.26, 14, true);
  g.tube('hull_primary', [0.46, 4.6, -0.3], [0.8, 4.6, -0.52], 0.18, 12, true);
  // equipment cabinet + cable tray
  g.box('hull_secondary', -1.0, 0.85, 0.95, 0.9, 1.2, 0.8, 0.04, 0.6);
  g.box('hull_primary', -1.0, 1.48, 0.95, 0.96, 0.08, 0.86, 0.02);
  g.box('screen', -0.84, 1.0, 1.36, 0.36, 0.26, 0.02, 0.006);
  statusLights(g, -1.3, 1.08, 1.36, 2, 0.11);
  g.pipe('rubber', [[-0.7, 0.5, 0.56], [-0.6, 0.34, 0.3], [-0.5, 0.34, -0.3], [-0.6, 1.2, -0.62]], 0.045, 6);
  g.box('solar_cell', 0.95, 0.62, -0.9, 1.1, 0.04, 1.3, 0.01);
  g.beam('metal_dark', [0.95, 0.3, -0.9], [0.95, 0.6, -0.9], 0.08, 0.08, 0.01);
  return g;
}

/** kit_block_f — vent stack. */
export function blockVents(): GeoBuilder {
  const g = new GeoBuilder();
  g.box('metal_dark', 0, 0.08, 0, 3.6, 0.16, 3.4, 0.04, 0.5);
  g.box('hull_secondary', 0, 0.82, 0, 3.3, 1.3, 3.0, 0.1, 0.55);
  g.box('plate_trim', 0, 1.5, 0, 3.36, 0.1, 3.06, 0.03);
  for (const sz of [-1, 1]) {
    g.box('metal_dark', 0, 0.8, sz * 1.502, 2.4, 0.8, 0.03, 0.008);
    for (let i = 0; i < 6; i++) g.box('grating', -1.0 + i * 0.4, 0.8, sz * 1.52, 0.26, 0.72, 0.05, 0.015);
  }
  for (const sx of [-1, 1]) {
    g.box('hull_primary', sx * 1.66, 0.9, 0, 0.03, 0.8, 1.6, 0.01);
    g.box('hazard', sx * 1.672, 0.38, 0, 0.02, 0.12, 2.6, 0.005);
  }
  const stacks: readonly (readonly [number, number, number, number])[] = [[-0.9, -0.55, 0.5, 4.5], [0.62, -0.7, 0.4, 3.5], [0.05, 0.75, 0.58, 5.4]];
  for (const [x, z, r, h] of stacks) {
    const y0 = 1.55;
    g.lathe('plate_trim', x, y0, z, [[r + 0.16, 0], [r + 0.16, 0.1], [r + 0.04, 0.18], [r, 0.18]], 18);
    g.lathe('metal_dark', x, y0, z, [[r, 0.18], [r, h - y0 - 0.8]], 18);
    g.lathe('metal_heat', x, 0, z, [[r, h - 0.8], [r, h - 0.3], [r + 0.07, h - 0.26], [r + 0.07, h - 0.02], [r + 0.02, h], [r - 0.06, h], [r - 0.06, h - 0.5]], 18);
    g.lathe('rubber', x, 0, z, [[r - 0.06, h - 0.5], [0, h - 0.5]], 18);
    for (const t of [0.35, 0.68]) {
      const y = y0 + (h - y0) * t;
      g.lathe('plate_trim', x, y, z, [[r, 0], [r + 0.04, 0.012], [r + 0.04, 0.08], [r, 0.092]], 18);
    }
  }
  g.lathe('hazard', 0.05, 3.9, 0.75, [[0.585, 0], [0.585, 0.3]], 18);
  // bracing between the stacks + service ladder + beacon
  g.beam('metal_bare', [-0.9, 3.4, -0.55], [0.05, 3.9, 0.75], 0.06, 0.06, 0.01);
  g.beam('metal_bare', [0.62, 3.0, -0.7], [0.05, 3.4, 0.75], 0.06, 0.06, 0.01);
  g.beam('metal_bare', [-0.9, 2.9, -0.55], [0.62, 2.9, -0.7], 0.06, 0.06, 0.01);
  for (const dx of [-0.18, 0.18]) g.beam('metal_bare', [0.05 + dx, 1.55, 1.37], [0.05 + dx, 5.1, 1.37], 0.04, 0.04, 0.008);
  for (let i = 0; i < 11; i++) g.beam('metal_bare', [-0.13, 1.8 + i * 0.3, 1.37], [0.23, 1.8 + i * 0.3, 1.37], 0.03, 0.03, 0.006);
  g.ball('emissive_secondary', 0.05, 5.46, 0.75 + 0.6, 0.06, 9, 5);
  g.tube('metal_dark', [0.05, 5.3, 0.75 + 0.6], [0.05, 5.42, 0.75 + 0.6], 0.02, 6);
  return g;
}

/** Top-of-stack offsets (local space) of blockVents — steam/heat-haze anchors. */
export const VENT_STACK_TOPS: readonly P3[] = [[-0.9, 4.5, -0.55], [0.62, 3.5, -0.7], [0.05, 5.4, 0.75]];
