/** Camera framing maths: the gameplay shot that fits the whole platform under the HUD. */
import * as THREE from 'three';
import { CELL, LEVEL_H, levelAt } from '../../core/types';
import type { MapDef, Vec3 } from '../../core/types';

export interface Framing { pos: Vec3; distance: number; yawDeg: number; pitchDeg: number }

/** World-space rectangle covered by the platform (everything that is not '.'). */
export function platformBounds(map: MapDef): { minX: number; minZ: number; maxX: number; maxZ: number } {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let z = 0; z < map.height; z++) for (let x = 0; x < map.width; x++) {
    if ((map.cells[z][x] ?? '.') === '.') continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z + 1);
  }
  if (x1 < x0) return { minX: 0, minZ: 0, maxX: map.width * CELL, maxZ: map.height * CELL };
  return { minX: x0 * CELL, minZ: z0 * CELL, maxX: x1 * CELL, maxZ: z1 * CELL };
}

/** Part of the screen (NDC) the platform may use: clear of the top bar and the build bar. */
const SAFE = { x: 0.93, top: 0.82, bottom: -0.7 };
/**
 * HUD panels at the start of a mission, in design pixels of a 1920x1080 screen (the HUD scales with the smaller side):
 * distance of the box from the left or right edge, from the top or bottom edge, and its size. Next to them a gate or
 * the Hearth would be covered; plain deck may pass below.
 */
const PANELS: readonly { side: -1 | 0 | 1; top: boolean; w: number; h: number }[] = [
  { side: -1, top: true, w: 362, h: 390 }, // wave tracker + next wave (two rows of unit chips)
  { side: 0, top: true, w: 868, h: 82 }, // flux, cores, score
  { side: 1, top: true, w: 392, h: 106 }, // time controls
  { side: -1, top: false, w: 434, h: 346 }, // comms
  { side: 0, top: false, w: 1030, h: 124 }, // build bar
];
/** Free space kept between a gate and a panel, design pixels. */
const PANEL_GAP = 14;
/** Height of what stands on the deck (portals, towers): it has to fit too. */
const HEADROOM = 5;
/** Yaw offsets from a map axis that read as a dynamic three-quarter view; the tightest one wins. */
const YAW_OFFSETS = [12, 16, 20, 24, 28];

/** Corners of the platform's silhouette: the first and last solid cell of every row and column. */
function outline(map: MapDef): number[] {
  const pts: number[] = [];
  const solid = (x: number, z: number): boolean => (map.cells[z]?.[x] ?? '.') !== '.';
  const add = (x: number, z: number): void => {
    const y = levelAt(map, x, z) * LEVEL_H;
    for (const dx of [0, 1]) for (const dz of [0, 1]) for (const h of [0, HEADROOM]) pts.push((x + dx) * CELL, y + h, (z + dz) * CELL);
  };
  for (let z = 0; z < map.height; z++) {
    let a = -1, b = -1;
    for (let x = 0; x < map.width; x++) if (solid(x, z)) { if (a < 0) a = x; b = x; }
    if (a >= 0) { add(a, z); add(b, z); }
  }
  for (let x = 0; x < map.width; x++) {
    let a = -1, b = -1;
    for (let z = 0; z < map.height; z++) if (solid(x, z)) { if (a < 0) a = z; b = z; }
    if (a >= 0) { add(x, a); add(x, b); }
  }
  return pts;
}

/** Outline of every gate and of the Hearth: what the player has to see in the opening shot. */
function landmarks(map: MapDef): number[] {
  const pts: number[] = [];
  const box = (x: number, z: number, half: number, y: number, h: number): void => {
    for (const dx of [-half, half]) for (const dz of [-half, half]) for (const dy of [0, h]) pts.push(x + dx, y + dy, z + dz);
  };
  for (const p of [...map.entrances, ...map.exits]) {
    const l = Math.hypot(p.dir.x, p.dir.z) || 1;
    box((p.x + 0.5) * CELL + (p.dir.x / l) * CELL * 0.55, (p.z + 0.5) * CELL + (p.dir.z / l) * CELL * 0.55, 1.8, levelAt(map, p.x, p.z) * LEVEL_H, 4.6);
  }
  box((map.hearth.x + 0.5) * CELL, (map.hearth.z + 0.5) * CELL, 2.6, levelAt(map, map.hearth.x, map.hearth.z) * LEVEL_H, 4.5);
  return pts;
}

/** Panel rectangles in NDC (x0, y0, x1, y1) for a screen of this shape. */
function panelRects(aspect: number): number[][] {
  // one design pixel is min(height / 1080, width / 1720), see ui/theme/tokens.css
  const s = Math.min(1, aspect / (1720 / 1080)), hw = (540 * aspect) / s, hh = 540 / s;
  return PANELS.map((p) => {
    const w = (p.w + PANEL_GAP) / hw, h = (p.h + PANEL_GAP) / hh;
    const x0 = p.side < 0 ? -1 : p.side > 0 ? 1 - w : -w / 2;
    return [x0, p.top ? 1 - h : -1, x0 + w, p.top ? 1 : -1 + h];
  });
}

/**
 * The tightest shot that keeps the whole platform inside the safe area. Fits the real silhouette
 * (not its bounding box), centres it on the free part of the screen, and turns the camera to the
 * map axis that fills the view best, so 22×16 and 40×28 maps look equally big.
 * Gates and the Hearth never end up under a HUD panel: where they would, the shot slides aside, backs off a little or
 * turns to another heading, whichever costs the least size.
 * Pass `yawDeg` to force a heading.
 */
export function gameplayFraming(map: MapDef, fovDeg: number, aspect: number, yawDeg?: number, pitchDeg = 50): Framing {
  const b = platformBounds(map);
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const y = levelAt(map, Math.floor(map.width / 2), Math.floor(map.height / 2)) * LEVEL_H;
  let pts = outline(map);
  if (!pts.length) pts = [b.minX, 0, b.minZ, b.maxX, 0, b.maxZ, b.minX, 0, b.maxZ, b.maxX, 0, b.minZ];
  const ty = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2), tx = ty * aspect;
  const p = THREE.MathUtils.degToRad(pitchDeg), sp = Math.sin(p), cp = Math.cos(p);

  const marks = landmarks(map), rects = panelRects(aspect);

  const solve = (yaw: number): Framing & { cost: number } => {
    const r = THREE.MathUtils.degToRad(yaw), s = Math.sin(r), c = Math.cos(r);
    let px = cx, pz = cz;
    let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    /** Screen-space bounds of the outline from distance d; false when something is behind the lens. */
    const measure = (d: number): boolean => {
      x0 = y0 = Infinity; x1 = y1 = -Infinity;
      for (let i = 0; i < pts.length; i += 3) {
        const dx = pts[i] - px, dy = pts[i + 1] - y, dz = pts[i + 2] - pz;
        const right = dx * c - dz * s, back = dx * s + dz * c;
        const depth = d - back * cp - dy * sp;
        if (depth < 1) return false;
        const u = right / (depth * tx), v = (dy * cp - back * sp) / (depth * ty);
        x0 = Math.min(x0, u); x1 = Math.max(x1, u);
        y0 = Math.min(y0, v); y1 = Math.max(y1, v);
      }
      return true;
    };
    let dist = 200;
    for (let pass = 0; pass < 6; pass++) {
      let lo = 18, hi = 400;
      for (let i = 0; i < 16; i++) {
        const mid = (lo + hi) / 2;
        if (measure(mid) && x1 - x0 <= SAFE.x * 2 && y1 - y0 <= SAFE.top - SAFE.bottom) hi = mid;
        else lo = mid;
      }
      dist = hi;
      measure(dist);
      // slide the look-at point over the ground until the silhouette is centred in the safe area
      const du = ((x0 + x1) / 2) * dist * tx;
      const dv = (-((y0 + y1) / 2 - (SAFE.top + SAFE.bottom) / 2) * dist * ty) / sp;
      px += du * c + dv * s;
      pz += -du * s + dv * c;
    }
    dist = Math.min(dist * 1.01, 230);

    /** How far landmarks reach into panels or off the screen when the look-at point sits at (qx, qz); 0 = all clear. */
    const covered = (qx: number, qz: number, d: number): number => {
      let sum = 0;
      for (let i = 0; i < marks.length; i += 3) {
        const dx = marks[i] - qx, dy = marks[i + 1] - y, dz = marks[i + 2] - qz;
        const right = dx * c - dz * s, back = dx * s + dz * c, depth = d - back * cp - dy * sp;
        if (depth < 1) return 1e3;
        const u = right / (depth * tx), v = (dy * cp - back * sp) / (depth * ty);
        sum += Math.max(0, Math.abs(u) - 0.98) + Math.max(0, Math.abs(v) - 0.98);
        for (const q of rects) {
          const in0 = Math.min(u - q[0], q[2] - u, v - q[1], q[3] - v);
          if (in0 > 0) sum += in0;
        }
      }
      return sum;
    };
    let best = { x: px, z: pz, d: dist, cost: covered(px, pz, dist) * 40 };
    if (best.cost > 0) {
      for (const zoom of [1, 1.05, 1.1, 1.16, 1.24, 1.34]) for (let i = -6; i <= 6; i++) for (let j = -5; j <= 5; j++) {
        const slide = Math.hypot(i, j * 1.4) * 0.012, cost0 = zoom - 1 + slide;
        if (cost0 >= best.cost) continue;
        const d = dist * zoom, du = i * 0.04 * d * tx, dv = (j * 0.04 * d * ty) / sp;
        const qx = px + du * c + dv * s, qz = pz - du * s + dv * c;
        const cost = cost0 + covered(qx, qz, d) * 40;
        if (cost < best.cost) best = { x: qx, z: qz, d, cost };
      }
    }
    return { pos: { x: best.x, y, z: best.z }, distance: Math.min(best.d, 240), yawDeg: yaw, pitchDeg, cost: dist * (1 + best.cost) };
  };

  const plain = ({ pos, distance, yawDeg: yaw }: Framing): Framing => ({ pos, distance, yawDeg: yaw, pitchDeg });
  if (yawDeg !== undefined) return plain(solve(yawDeg));
  let best: Framing | null = null, bestCost = Infinity;
  for (const axis of [0, 90]) for (const o of YAW_OFFSETS) for (const turn of [1, -1]) {
    const f = solve(axis + o * turn);
    // slight preference for the authored orientation and for a livelier angle
    const cost = f.cost * (1 + (axis ? 0.08 : 0) + (turn < 0 ? 0.05 : 0) - o * 0.0015);
    if (cost < bestCost) { best = f; bestCost = cost; }
  }
  return plain(best!);
}
