/**
 * Tileable procedural detail textures shared by every terrain-side shader (generated once on the CPU,
 * mip-mapped + anisotropic so triplanar detail stays stable at distance):
 *   detail  RGBA8: R soft fbm · G worley F1 (pebbles/cells) · B worley F2−F1 (cracks, 0 = crack) · A fine grain
 *   normal  RGBA8: RG normal.xy of the fbm+grain height · BA normal.xy of the cracked-plates height
 */
import * as THREE from 'three';

export interface DetailTextures {
  detail: THREE.DataTexture;
  normal: THREE.DataTexture;
  dispose(): void;
}

function ih(x: number, y: number, s: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function perlinTile(x: number, y: number, period: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const g = (ix: number, iy: number, dx: number, dy: number): number => {
    const a = ih(((ix % period) + period) % period, ((iy % period) + period) % period, s) * Math.PI * 2;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const a = g(xi, yi, fx, fy), b = g(xi + 1, yi, fx - 1, fy);
  const c = g(xi, yi + 1, fx, fy - 1), d = g(xi + 1, yi + 1, fx - 1, fy - 1);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.4;
}

function fbmTile(x: number, y: number, period: number, oct: number, s: number): number {
  let a = 0, amp = 0.5, n = 0;
  for (let i = 0; i < oct; i++) {
    a += amp * perlinTile(x * period, y * period, period, s + i);
    n += amp; amp *= 0.5; period *= 2;
  }
  return a / n;
}

function worleyTile(x: number, y: number, cells: number, s: number, out: { f1: number; f2: number }): void {
  const px = x * cells, py = y * cells;
  const xi = Math.floor(px), yi = Math.floor(py);
  let f1 = 9, f2 = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j;
    const wx = ((cx % cells) + cells) % cells, wy = ((cy % cells) + cells) % cells;
    const dx = cx + ih(wx, wy, s) - px, dy = cy + ih(wx, wy, s + 7) - py;
    const d = dx * dx + dy * dy;
    if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d;
  }
  out.f1 = Math.sqrt(f1); out.f2 = Math.sqrt(f2);
}

let cached: { tex: DetailTextures; refs: number } | null = null;

/** Shared, ref-counted (several terrains may exist across dev pages / rebuilds). */
export function getDetailTextures(renderer: THREE.WebGLRenderer): DetailTextures {
  if (cached) { cached.refs++; return cached.tex; }
  const S = 512;
  const detail = new Uint8Array(S * S * 4);
  const hA = new Float32Array(S * S), hB = new Float32Array(S * S);
  const w = { f1: 0, f2: 0 };
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S, k = y * S + x;
      const f = fbmTile(u, v, 5, 6, 11) * 0.5 + 0.5;
      const warpX = fbmTile(u, v, 8, 3, 91) * 0.035, warpY = fbmTile(u, v, 8, 3, 57) * 0.035;
      worleyTile(u + warpX, v + warpY, 15, 23, w);
      const cell = Math.min(1, w.f1 * 1.25);
      worleyTile(u + warpX * 1.6, v + warpY * 1.6, 8, 41, w);
      const crack = Math.min(1, (w.f2 - w.f1) * 2.6);
      const grain = fbmTile(u, v, 56, 3, 77) * 0.5 + 0.5;
      detail[k * 4] = Math.max(0, Math.min(255, f * 255));
      detail[k * 4 + 1] = cell * 255;
      detail[k * 4 + 2] = crack * 255;
      detail[k * 4 + 3] = Math.max(0, Math.min(255, grain * 255));
      hA[k] = f * 1.0 + grain * 0.22 + (1 - cell) * 0.25;
      hB[k] = Math.min(1, crack * 3.2) * 0.7 + f * 0.25 + grain * 0.1;
    }
  }
  const normal = new Uint8Array(S * S * 4);
  const enc = (h: Float32Array, x: number, y: number, str: number, o: number, k: number): void => {
    const xm = (x + S - 1) % S, xp = (x + 1) % S, ym = (y + S - 1) % S, yp = (y + 1) % S;
    let nx = (h[y * S + xm] - h[y * S + xp]) * str, ny = (h[ym * S + x] - h[yp * S + x]) * str;
    const il = 1 / Math.hypot(nx, ny, 1);
    nx *= il; ny *= il;
    normal[k * 4 + o] = (nx * 0.5 + 0.5) * 255;
    normal[k * 4 + o + 1] = (ny * 0.5 + 0.5) * 255;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x;
    enc(hA, x, y, 14, 0, k);
    enc(hB, x, y, 11, 2, k);
  }
  const mk = (data: Uint8Array): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const tex: DetailTextures = {
    detail: mk(detail), normal: mk(normal),
    dispose() {
      if (!cached) return;
      if (--cached.refs <= 0) { cached.tex.detail.dispose(); cached.tex.normal.dispose(); cached = null; }
    },
  };
  cached = { tex, refs: 1 };
  return tex;
}
