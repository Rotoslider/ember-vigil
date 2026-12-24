/** Tiny CPU texture synthesis for the render showcase (no downloaded assets). Not used by the game. */
import * as THREE from 'three';

function hash2(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const wrap = (n: number, p: number): number => ((n % p) + p) % p;

/** Tileable value noise: lattice of `period` cells. */
export function vnoise(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const xa = wrap(x0, period), xb = wrap(x0 + 1, period), ya = wrap(y0, period), yb = wrap(y0 + 1, period);
  const a = hash2(xa, ya, seed), b = hash2(xb, ya, seed), c = hash2(xa, yb, seed), d = hash2(xb, yb, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Tileable fbm over u,v ∈ [0,1). */
export function fbmTile(u: number, v: number, octaves: number, baseFreq: number, seed: number): number {
  let amp = 0.5, sum = 0, norm = 0, f = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u * f, v * f, f, seed + o * 31);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** Non-tiling fbm for terrain heights. */
export function fbm(x: number, y: number, octaves: number, seed: number): number {
  let amp = 0.5, sum = 0, norm = 0, f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(x * f, y * f, 1 << 20, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

function dataTex(data: Uint8Array<ArrayBuffer>, size: number, srgb: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 16;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

function normalFromHeight(h: Float32Array, size: number, strength: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + wrap(x - 1, size)], r = h[y * size + wrap(x + 1, size)];
      const d = h[wrap(y - 1, size) * size + x], u = h[wrap(y + 1, size) * size + x];
      let nx = (l - r) * strength, ny = (d - u) * strength;
      const inv = 1 / Math.hypot(nx, ny, 1);
      nx *= inv;
      ny *= inv;
      const i = (y * size + x) * 4;
      out[i] = (nx * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * 0.5 + 0.5) * 255;
      out[i + 2] = (inv * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

const toSrgb = (c: number): number => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

export interface PbrMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

/** Mossy rock / soil ground: albedo, normal, roughness (G) + metalness (B = 0). */
export function makeGroundMaps(size = 512): PbrMaps {
  const h = new Float32Array(size * size);
  const alb = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const base = fbmTile(u, v, 6, 4, 1);
      const ridged = 1 - Math.abs(fbmTile(u, v, 5, 8, 7) * 2 - 1);
      const cracks = Math.pow(ridged, 9);
      const peb = Math.max(0, vnoise(u * 40, v * 40, 40, 13) - 0.62) * 2.6;
      const grit = vnoise(u * 160, v * 160, 160, 21);
      const moss = Math.min(1, Math.max(0, (fbmTile(u, v, 4, 6, 33) - 0.46) * 5));
      const height = base * 0.7 + peb * 0.22 - cracks * 0.18 + grit * 0.04 + moss * 0.03;
      h[y * size + x] = height;
      const soil = [0.105, 0.085, 0.066], rock = [0.27, 0.262, 0.25], mossC = [0.075, 0.115, 0.05];
      const rk = Math.min(1, Math.max(0, (base - 0.42) * 4) + peb);
      const i = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) {
        let c = soil[k] + (rock[k] - soil[k]) * rk;
        c = c + (mossC[k] - c) * moss * (1 - peb) * 0.85;
        c *= 0.78 + grit * 0.36 - cracks * 0.45;
        alb[i + k] = toSrgb(Math.max(0, c));
      }
      alb[i + 3] = 255;
      const r = 0.93 - rk * 0.22 + moss * 0.05 - peb * 0.1;
      rough[i] = 255;
      rough[i + 1] = Math.min(255, Math.max(0, r * 255));
      rough[i + 2] = 0;
      rough[i + 3] = 255;
    }
  }
  return { map: dataTex(alb, size, true), normalMap: dataTex(normalFromHeight(h, size, 5.5), size, false), roughnessMap: dataTex(rough, size, false) };
}

/** Deck plating: bevelled panels, seams, bolts, scuffs. One tile = one 4 m plate. */
export function makePlateMaps(size = 512): PbrMaps {
  const h = new Float32Array(size * size);
  const alb = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  const sub = (u: number, v: number): { seam: number; bolt: number; panel: number } => {
    // 2×2 sub-panels with an inset tread strip
    const pu = (u * 2) % 1, pv = (v * 2) % 1;
    const edge = Math.min(pu, 1 - pu, pv, 1 - pv);
    const seam = Math.max(0, 1 - edge / 0.022);
    const bu = Math.min(pu, 1 - pu) - 0.07, bv = Math.min(pv, 1 - pv) - 0.07;
    const bd = Math.hypot(bu, bv);
    const bolt = Math.max(0, 1 - bd / 0.022);
    const panel = Math.floor(u * 2) + Math.floor(v * 2) * 2;
    return { seam, bolt, panel };
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const s = sub(u, v);
      const outer = Math.min(u, 1 - u, v, 1 - v);
      const outerSeam = Math.max(0, 1 - outer / 0.012);
      const wear = fbmTile(u, v, 5, 6, 51);
      const scratch = Math.pow(1 - Math.abs(fbmTile(u * 1.0, v * 0.25, 4, 16, 77) * 2 - 1), 14);
      const tread = s.panel === 1 || s.panel === 2 ? Math.max(0, Math.sin((u + v) * Math.PI * 28)) * 0.5 : 0;
      const seam = Math.max(s.seam, outerSeam);
      h[y * size + x] = -seam * 0.9 + s.bolt * 0.7 + tread * 0.25 + wear * 0.08 - scratch * 0.05;
      const i = (y * size + x) * 4;
      const tint = [0.2, 0.215, 0.24];
      const pv = 0.9 + ((s.panel * 37) % 5) * 0.035;
      for (let k = 0; k < 3; k++) {
        let c = tint[k] * pv * (0.8 + wear * 0.45);
        c *= 1 - seam * 0.75;
        c += scratch * 0.12 + s.bolt * 0.1;
        alb[i + k] = toSrgb(Math.max(0, c));
      }
      alb[i + 3] = 255;
      const r = 0.5 + wear * 0.28 - scratch * 0.25 + seam * 0.3 - tread * 0.1;
      rough[i] = 255;
      rough[i + 1] = Math.min(255, Math.max(0, r * 255));
      rough[i + 2] = 255;
      rough[i + 3] = 255;
    }
  }
  return { map: dataTex(alb, size, true), normalMap: dataTex(normalFromHeight(h, size, 3.2), size, false), roughnessMap: dataTex(rough, size, false) };
}

/** Alpha-tested industrial grating. */
export function makeGratingMap(size = 256): THREE.Texture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * 8, v = (y / size) * 8;
      const bar = Math.min(Math.abs((u % 1) - 0.5), Math.abs((v % 1) - 0.5)) > 0.34 ? 1 : 0;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 60 + 30 * hash2(x, y, 5);
      data[i + 3] = bar ? 255 : 0;
    }
  }
  return dataTex(data, size, true);
}
