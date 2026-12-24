/**
 * Procedural stand-ins for the biome props in docs/ASSET_SPEC.md (used whenever the GLB is missing)
 * and for ground-cover pieces. Every generator returns one merged geometry with:
 *   position, normal, color (linear albedo; also the emissive colour where glowing),
 *   aFx = (glow 0–1, sway weight 0–1, gloss 0–1).
 * Scale 1 = metres. Origin = ground contact.
 */
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../../core/util';

type RGB = [number, number, number];
type ColorFn = (p: THREE.Vector3, n: THREE.Vector3) => RGB;
type NumFn = (p: THREE.Vector3) => number;
interface PartOpts {
  color: RGB | ColorFn;
  glow?: number | NumFn;
  sway?: number | NumFn;
  gloss?: number;
  flat?: boolean;
  displace?: (p: THREE.Vector3) => void;
  m?: THREE.Matrix4;
}

const _c = new THREE.Color();
export const rgb = (hex: string, mul = 1): RGB => { _c.set(hex); return [_c.r * mul, _c.g * mul, _c.b * mul]; };
const lerp3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sat = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function h3(x: number, y: number, z: number, s: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** 3D value noise, [−1, 1]. */
function n3(x: number, y: number, z: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  return l(
    l(l(h3(xi, yi, zi, s), h3(xi + 1, yi, zi, s), u), l(h3(xi, yi + 1, zi, s), h3(xi + 1, yi + 1, zi, s), u), v),
    l(l(h3(xi, yi, zi + 1, s), h3(xi + 1, yi, zi + 1, s), u), l(h3(xi, yi + 1, zi + 1, s), h3(xi + 1, yi + 1, zi + 1, s), u), v),
    w,
  ) * 2 - 1;
}
function fbm3(x: number, y: number, z: number, s: number, oct = 3): number {
  let a = 0, amp = 0.5, n = 0;
  for (let i = 0; i < oct; i++) { a += amp * n3(x, y, z, s + i * 13); n += amp; amp *= 0.5; x = x * 2.03 + 1.7; y = y * 2.03 - 3.1; z = z * 2.03 + 0.4; }
  return a / n;
}

const _e = new THREE.Euler(), _q = new THREE.Quaternion();
function T(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));
}

class Builder {
  private parts: THREE.BufferGeometry[] = [];
  add(src: THREE.BufferGeometry, o: PartOpts): this {
    let g = src;
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    if (!o.flat || o.displace) g = mergeVertices(g, 1e-4);
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    if (o.displace) {
      for (let i = 0; i < pos.count; i++) { p.fromBufferAttribute(pos, i); o.displace(p); pos.setXYZ(i, p.x, p.y, p.z); }
    }
    if (o.m) g.applyMatrix4(o.m);
    if (o.flat && g.index) g = g.toNonIndexed();
    g.computeVertexNormals();
    const P = g.getAttribute('position') as THREE.BufferAttribute, Nn = g.getAttribute('normal') as THREE.BufferAttribute;
    const col = new Float32Array(P.count * 3), fx = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i); n.fromBufferAttribute(Nn, i);
      const c = typeof o.color === 'function' ? o.color(p, n) : o.color;
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
      fx[i * 3] = typeof o.glow === 'function' ? o.glow(p) : o.glow ?? 0;
      fx[i * 3 + 1] = typeof o.sway === 'function' ? o.sway(p) : o.sway ?? 0;
      fx[i * 3 + 2] = o.gloss ?? 0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aFx', new THREE.BufferAttribute(fx, 3));
    if (!g.index) {
      const idx = new Uint32Array(P.count);
      for (let i = 0; i < idx.length; i++) idx[i] = i;
      g.setIndex(new THREE.BufferAttribute(idx, 1));
    }
    this.parts.push(g);
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

/** Tapered tube along a polyline. */
function tube(pts: THREE.Vector3[], radius: (t: number) => number, radial = 7): THREE.BufferGeometry {
  const n = pts.length;
  const pos: number[] = [], idx: number[] = [];
  const tan = new THREE.Vector3(), side = new THREE.Vector3(), up = new THREE.Vector3(), ref = new THREE.Vector3(0.31, 0.2, 0.93).normalize();
  for (let i = 0; i < n; i++) {
    tan.copy(pts[Math.min(n - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
    side.crossVectors(tan, ref).normalize();
    up.crossVectors(side, tan).normalize();
    const r = radius(i / (n - 1));
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
      pos.push(pts[i].x + side.x * ca + up.x * sa, pts[i].y + side.y * ca + up.y * sa, pts[i].z + side.z * ca + up.z * sa);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * radial + j, b = i * radial + ((j + 1) % radial), c = a + radial, d = b + radial;
    idx.push(a, c, b, b, c, d);
  }
  const tip = pos.length / 3;
  pos.push(pts[n - 1].x, pts[n - 1].y, pts[n - 1].z);
  for (let j = 0; j < radial; j++) idx.push((n - 1) * radial + j, tip, (n - 1) * radial + ((j + 1) % radial));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** Leaf/blade strip with a centre fold: pts along the spine, width(t), `out` = sideways direction. */
function strip(pts: THREE.Vector3[], width: (t: number) => number, out: THREE.Vector3, fold = 0.25): THREE.BufferGeometry {
  const n = pts.length;
  const pos: number[] = [], idx: number[] = [];
  const tan = new THREE.Vector3(), side = new THREE.Vector3(), nor = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    tan.copy(pts[Math.min(n - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
    side.copy(out).addScaledVector(tan, -out.dot(tan)).normalize();
    nor.crossVectors(tan, side);
    const w = width(i / (n - 1));
    pos.push(pts[i].x - side.x * w + nor.x * w * fold, pts[i].y - side.y * w + nor.y * w * fold, pts[i].z - side.z * w + nor.z * w * fold);
    pos.push(pts[i].x, pts[i].y, pts[i].z);
    pos.push(pts[i].x + side.x * w + nor.x * w * fold, pts[i].y + side.y * w + nor.y * w * fold, pts[i].z + side.z * w + nor.z * w * fold);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = i * 3;
    idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function arc(n: number, f: (t: number) => [number, number, number]): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) { const p = f(i / (n - 1)); out.push(new THREE.Vector3(p[0], p[1], p[2])); }
  return out;
}

/** Angular boulder: noise-displaced icosphere with a few planar chisel cuts. */
function rockPart(rng: Rng, detail: number, rough: number, cuts: number, squash: number, seed: number): { geo: THREE.BufferGeometry; displace: (p: THREE.Vector3) => void } {
  const planes: { n: THREE.Vector3; d: number }[] = [];
  for (let i = 0; i < cuts; i++) {
    planes.push({ n: new THREE.Vector3(rng.range(-1, 1), rng.range(-0.4, 1), rng.range(-1, 1)).normalize(), d: rng.range(0.62, 0.92) });
  }
  const f = rng.range(0.9, 1.5);
  return {
    geo: new THREE.IcosahedronGeometry(1, detail),
    displace(p) {
      const k = 1 + fbm3(p.x * f + 3, p.y * f, p.z * f - 2, seed, 4) * rough;
      p.multiplyScalar(k);
      for (const pl of planes) { const d = p.dot(pl.n) - pl.d; if (d > 0) p.addScaledVector(pl.n, -d * 0.92); }
      p.y *= squash;
    },
  };
}

export interface PropPalette { rock: string; rockAlt: string; soil: string; cover: string; coverAlt: string; accent: string; glow: string }

type Gen = (rng: Rng, pal: PropPalette, variant: number) => THREE.BufferGeometry;

const GENERATORS: Record<string, Gen> = {
  rock(rng, pal, v) {
    const b = new Builder();
    const a = rgb(pal.rock), d = rgb(pal.rockAlt);
    const seed = rng.int(1, 9999);
    const main = rockPart(rng, 3, 0.34, 5 + v, [0.72, 0.55, 0.9][v % 3], seed);
    const colorFn: ColorFn = (p) => lerp3(d, a, sat(0.5 + fbm3(p.x * 1.3, p.y * 1.3, p.z * 1.3, seed + 5, 3) * 1.1 + p.y * 0.15));
    b.add(main.geo, { color: colorFn, displace: main.displace, m: T(0, 0.35, 0, 0, rng.range(0, 6), 0, 1.1, 1.1, [1, 1.5, 0.9][v % 3]) });
    for (let i = 0; i < 2 + v; i++) {
      const s = rockPart(rng, 2, 0.3, 3, 0.7, seed + i * 7);
      const ang = rng.range(0, 6.28), r = rng.range(0.9, 1.5), sc = rng.range(0.25, 0.5);
      b.add(s.geo, { color: colorFn, displace: s.displace, m: T(Math.cos(ang) * r, sc * 0.25, Math.sin(ang) * r, rng.range(-0.3, 0.3), rng.range(0, 6), 0, sc) });
    }
    return b.build();
  },
  asteroid(rng, pal) {
    const b = new Builder();
    const a = rgb(pal.rock), d = rgb(pal.rockAlt), acc = rgb(pal.accent, 0.6);
    const seed = rng.int(1, 9999);
    const craters = Array.from({ length: 7 }, () => ({ c: new THREE.Vector3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).normalize(), r: rng.range(0.25, 0.55) }));
    const sx = rng.range(0.8, 1.3), sz = rng.range(0.7, 1.2);
    b.add(new THREE.IcosahedronGeometry(1, 4), {
      displace(p) {
        const dir = p.clone().normalize();
        let k = 1 + fbm3(dir.x * 1.4, dir.y * 1.4, dir.z * 1.4, seed, 4) * 0.5;
        for (const cr of craters) {
          const dd = dir.distanceTo(cr.c) / cr.r;
          if (dd < 1.25) k -= (1 - Math.min(1, dd * dd)) * cr.r * 0.3 - Math.max(0, 1 - Math.abs(dd - 1) * 5) * cr.r * 0.07;
        }
        p.copy(dir).multiplyScalar(k);
        p.x *= sx; p.z *= sz;
      },
      color: (p) => lerp3(lerp3(d, a, sat(0.5 + fbm3(p.x * 2, p.y * 2, p.z * 2, seed + 3, 3) * 1.3)), acc, sat(fbm3(p.x * 0.8, p.y * 0.8, p.z * 0.8, seed + 9, 2) * 1.6 - 0.4)),
    });
    return b.build();
  },
  glowcap(rng, pal, v) {
    const b = new Builder();
    const bark = rgb('#3a2a2c'), barkHi = rgb('#5b4a52'), capA = rgb(pal.cover, 0.9), capB = rgb(pal.accent, 0.8), glow = rgb(pal.glow);
    const H = v === 0 ? 6.4 : 8.2, lean = rng.range(0.4, 1.1), la = rng.range(0, 6.28);
    const trunk = arc(9, (t) => [Math.cos(la) * lean * t * t, H * t, Math.sin(la) * lean * t * t]);
    b.add(tube(trunk, (t) => 0.55 * (1 - t) ** 1.6 + 0.2 + (t < 0.12 ? (0.12 - t) * 3.2 : 0), 9), {
      color: (p) => lerp3(bark, barkHi, sat(0.5 + fbm3(p.x * 3, p.y * 0.8, p.z * 3, 7, 3))),
      displace: (p) => { const k = fbm3(p.x * 2, p.y * 0.6, p.z * 2, 3, 2) * 0.09; p.x += k; p.z += k; },
      sway: (p) => (p.y / H) ** 2 * 0.35,
    });
    const cap = (cx: number, cy: number, cz: number, R: number, hgt: number, tilt: number, ta: number): void => {
      const prof: THREE.Vector2[] = [];
      for (let i = 0; i <= 9; i++) { const t = i / 9; prof.push(new THREE.Vector2(Math.sin(t * Math.PI * 0.5) * R * (1 + 0.06 * Math.sin(t * 9)), Math.cos(t * Math.PI * 0.5) * hgt - t * t * t * hgt * 0.35)); }
      const m = T(cx, cy, cz, Math.cos(ta) * tilt, 0, Math.sin(ta) * tilt);
      const swayW = sat(cy / H) * 0.5;
      b.add(new THREE.LatheGeometry(prof, 24), {
        m, sway: swayW,
        displace: (p) => { const a = Math.atan2(p.z, p.x); const k = 1 + 0.07 * Math.sin(a * 5 + R) + 0.05 * Math.sin(a * 9); p.x *= k; p.z *= k; },
        color: (p) => lerp3(capA, capB, sat(0.55 + fbm3(p.x * 0.5, p.y, p.z * 0.5, 5, 2) * 1.3)),
        glow: 0.5,
      });
      // glowing gills: an inverted shallow cone under the rim
      const under: THREE.Vector2[] = [new THREE.Vector2(0.12, hgt * 0.3), new THREE.Vector2(R * 0.55, -hgt * 0.1), new THREE.Vector2(R * 0.98, -hgt * 0.36)];
      b.add(new THREE.LatheGeometry(under, 20), { m, sway: swayW, color: (p) => lerp3(glow, capB, sat(0.3 + 0.4 * Math.sin(Math.atan2(p.z - cz, p.x - cx) * 22))), glow: 0.85 });
      // hanging tendrils
      for (let i = 0; i < 7; i++) {
        const a = rng.range(0, 6.28), rr = R * rng.range(0.55, 0.95), len = rng.range(0.6, 2.2);
        const base = new THREE.Vector3(Math.cos(a) * rr, -hgt * 0.3, Math.sin(a) * rr).applyMatrix4(m);
        b.add(tube(arc(4, (t) => [base.x, base.y - len * t, base.z]), (t) => 0.035 * (1 - t) + 0.012, 4), {
          color: lerp3(glow, capA, 0.3), glow: (p) => sat((base.y - p.y) / len) * 0.9, sway: (p) => swayW + sat((base.y - p.y) / len) * 0.5, flat: true,
        });
      }
    };
    const top = trunk[trunk.length - 1];
    cap(top.x, top.y - 0.2, top.z, v === 0 ? 3.1 : 2.5, v === 0 ? 1.5 : 1.9, 0.18, la);
    for (let i = 0; i < 2 + v; i++) {
      const t = rng.range(0.42, 0.78), a = la + rng.range(1.2, 5), len = rng.range(1.4, 2.4);
      const o = trunk[Math.round(t * 8)];
      const br = arc(5, (s) => [o.x + Math.cos(a) * len * s, o.y + len * 0.7 * s * (2 - s) * 0.6, o.z + Math.sin(a) * len * s]);
      b.add(tube(br, (s) => 0.16 * (1 - s) + 0.07, 6), { color: bark, sway: (p) => (p.y / H) ** 2 * 0.4 });
      const e = br[4];
      cap(e.x, e.y + 0.1, e.z, rng.range(0.9, 1.5), rng.range(0.5, 0.8), 0.3, a);
    }
    return b.build();
  },
  canopy(rng, pal, v) {
    // far-field tree: ~120 triangles, reads as a glow-cap from a distance
    const b = new Builder();
    const capA = rgb(pal.cover, 1.15), capB = rgb(pal.accent, 0.9), glow = rgb(pal.glow);
    const H = v === 0 ? 4.6 : 6.6, R = v === 0 ? 3.6 : 2.9;
    b.add(new THREE.CylinderGeometry(0.2, 0.55, H, 5, 1, true), { color: rgb('#3a2a2c'), m: T(0, H / 2, 0) });
    const prof = [new THREE.Vector2(0.01, 1.7), new THREE.Vector2(R * 0.5, 1.4), new THREE.Vector2(R * 0.9, 0.5), new THREE.Vector2(R, -0.5), new THREE.Vector2(R * 0.4, -0.1), new THREE.Vector2(0.2, 0.1)];
    b.add(new THREE.LatheGeometry(prof.reverse(), 10), {
      m: T(0, H, 0, rng.range(-0.2, 0.2), 0, rng.range(-0.2, 0.2)),
      displace: (p) => { const a = Math.atan2(p.z, p.x); const k = 1 + 0.12 * Math.sin(a * 3 + v * 2) + 0.08 * Math.sin(a * 7); p.x *= k; p.z *= k; },
      color: (p) => (p.y < H - 0.1 ? lerp3(glow, capA, 0.5) : lerp3(capA, capB, sat(0.5 + fbm3(p.x * 0.6, p.y, p.z * 0.6, 4 + v, 2) * 1.6))),
      glow: (p) => (p.y < H - 0.1 ? 0.8 : 0.5),
    });
    return b.build();
  },
  fern(rng, pal, v) {
    const b = new Builder();
    const lo = rgb(pal.cover, 0.6), hi = rgb(v === 0 ? pal.coverAlt : pal.glow, v === 0 ? 1 : 0.5);
    const nF = 9 + v * 3;
    for (let i = 0; i < nF; i++) {
      const a = (i / nF) * 6.28 + rng.range(-0.25, 0.25), len = rng.range(0.9, 1.5), rise = rng.range(0.5, 1.0);
      const ca = Math.cos(a), sa = Math.sin(a);
      const spine = arc(7, (t) => [ca * len * t, rise * Math.sin(t * 2.2) - t * t * 0.25, sa * len * t]);
      b.add(strip(spine, (t) => 0.2 * Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.7 + 0.02, new THREE.Vector3(-sa, 0, ca), 0.35), {
        color: (p) => lerp3(lo, hi, sat(Math.hypot(p.x, p.z) / len)),
        sway: (p) => sat(Math.hypot(p.x, p.z) / len) ** 1.5,
        glow: v === 1 ? (p) => sat(Math.hypot(p.x, p.z) / len - 0.7) * 1.2 : 0,
      });
    }
    return b.build();
  },
  sporepod(rng, pal, v) {
    const b = new Builder();
    const skin = rgb(pal.accent, 0.7), skin2 = rgb(pal.cover, 0.7), glow = rgb(pal.glow);
    const n = 1 + v * 2;
    for (let i = 0; i < n; i++) {
      const ox = i === 0 ? 0 : rng.range(-0.6, 0.6), oz = i === 0 ? 0 : rng.range(-0.6, 0.6), s = i === 0 ? 1 : rng.range(0.4, 0.7), h = rng.range(0.5, 0.9) * s;
      b.add(tube(arc(4, (t) => [ox + 0.08 * t, h * t, oz]), (t) => 0.07 * s * (1.3 - t), 5), { color: skin2, sway: (p) => p.y * 0.3 });
      const prof: THREE.Vector2[] = [];
      for (let k = 0; k <= 8; k++) { const t = k / 8; prof.push(new THREE.Vector2(Math.sin(t * Math.PI) ** 0.8 * 0.34 * s * (1 - t * 0.25), t * 0.75 * s)); }
      b.add(new THREE.LatheGeometry(prof, 10), {
        m: T(ox + 0.08, h, oz),
        color: (p) => { const a = Math.atan2(p.z - oz, p.x - ox - 0.08); return Math.sin(a * 5) > 0.72 || p.y > h + 0.62 * s ? glow : lerp3(skin2, skin, sat((p.y - h) / (0.7 * s))); },
        glow: (p) => { const a = Math.atan2(p.z - oz, p.x - ox - 0.08); return Math.sin(a * 5) > 0.72 || p.y > h + 0.62 * s ? 1 : 0; },
        sway: (p) => p.y * 0.3,
      });
    }
    return b.build();
  },
  vinearch(rng, pal) {
    const b = new Builder();
    const a = rgb(pal.rock), d = rgb(pal.rockAlt), moss = rgb(pal.cover), glow = rgb(pal.glow);
    const seed = rng.int(1, 999), R = 4.2;
    const pts = arc(13, (t) => { const an = Math.PI * (1 - t); return [Math.cos(an) * R, Math.sin(an) * R * 1.1 - 0.4, Math.sin(t * 6) * 0.3]; });
    b.add(tube(pts, (t) => 1.25 - 0.55 * Math.sin(t * Math.PI), 9), {
      displace: (p) => { const k = fbm3(p.x * 0.8, p.y * 0.8, p.z * 0.8, seed, 3) * 0.45; p.x += k; p.y += k * 0.6; p.z += k; },
      color: (p, n) => lerp3(lerp3(d, a, sat(0.5 + fbm3(p.x, p.y, p.z, seed + 2, 3))), moss, sat(n.y * 1.4 - 0.3)),
    });
    for (let i = 0; i < 12; i++) {
      const t = rng.range(0.15, 0.85), an = Math.PI * (1 - t), len = rng.range(1.2, 3.4);
      const x = Math.cos(an) * R * 0.9, y = Math.sin(an) * R * 1.1 - 1.2, z = rng.range(-0.7, 0.7);
      b.add(tube(arc(5, (s) => [x, y - len * s, z]), () => 0.035, 4), { color: moss, sway: (p) => sat((y - p.y) / len) * 0.8, flat: true });
      b.add(new THREE.OctahedronGeometry(0.13, 1), { m: T(x, y - len, z), color: glow, glow: 1, sway: 0.8 });
    }
    return b.build();
  },
  icespire(rng, pal, v) {
    const b = new Builder();
    const deep = rgb(pal.accent, 0.75), pale = rgb('#d8f0ff');
    const n = 3 + v * 2;
    for (let i = 0; i < n; i++) {
      const main = i === 0;
      const h = main ? rng.range(4.5, 7) : rng.range(1.2, 3.6), r = h * rng.range(0.12, 0.2);
      const ang = rng.range(0, 6.28), d = main ? 0 : rng.range(0.6, 1.6);
      b.add(new THREE.ConeGeometry(r, h, 5 + (i % 2), 3), {
        flat: true, gloss: 0.85,
        displace: (p) => { const k = 1 + n3(p.x * 2 + i, p.y * 1.2, p.z * 2, 17) * 0.22; p.x *= k; p.z *= k; },
        m: T(Math.cos(ang) * d, h * 0.42, Math.sin(ang) * d, main ? rng.range(-0.1, 0.1) : rng.range(-0.45, 0.45), rng.range(0, 6), main ? rng.range(-0.1, 0.1) : rng.range(-0.45, 0.45)),
        color: (p) => lerp3(deep, pale, sat(p.y / 5.5 + n3(p.x * 3, p.y * 3, p.z * 3, 5) * 0.25)),
        glow: (p) => 0.12 * sat(1 - p.y / 5),
      });
    }
    return b.build();
  },
  icearch(rng, pal) {
    const b = new Builder();
    const deep = rgb(pal.accent, 0.7), pale = rgb('#d8f0ff');
    const R = 4.4, seed = rng.int(1, 999);
    const pts = arc(11, (t) => { const an = Math.PI * (1 - t); return [Math.cos(an) * R, Math.sin(an) * R * 0.95 - 0.5, Math.sin(t * 5) * 0.4]; });
    b.add(tube(pts, (t) => 1.3 - 0.7 * Math.sin(t * Math.PI), 6), {
      flat: true, gloss: 0.85,
      displace: (p) => { const k = fbm3(p.x * 0.7, p.y * 0.7, p.z * 0.7, seed, 2) * 0.5; p.x += k; p.z += k; },
      color: (p) => lerp3(deep, pale, sat(p.y / 4.5 + n3(p.x * 2, p.y * 2, p.z * 2, 3) * 0.3)), glow: 0.08,
    });
    for (let i = 0; i < 9; i++) {
      const t = rng.range(0.25, 0.75), an = Math.PI * (1 - t), len = rng.range(0.5, 1.6);
      b.add(new THREE.ConeGeometry(0.12, len, 5), { flat: true, gloss: 0.9, m: T(Math.cos(an) * R * 0.92, Math.sin(an) * R * 0.95 - 1.2 - len / 2, rng.range(-0.5, 0.5), Math.PI), color: pale, glow: 0.1 });
    }
    return b.build();
  },
  wreck(rng) {
    const b = new Builder();
    const metal = rgb('#59606a'), dark = rgb('#23272d'), paint = rgb('#c9792b'), white = rgb('#cfd3d6');
    const tilt = rng.range(0.9, 1.2);
    const mast = T(0, 0.6, 0, 0, rng.range(0, 6), tilt);
    for (let i = 0; i < 4; i++) {
      const sx = i & 1 ? 0.45 : -0.45, sz = i & 2 ? 0.45 : -0.45;
      b.add(new THREE.BoxGeometry(0.12, 11, 0.12), { flat: true, color: metal, gloss: 0.4, m: mast.clone().multiply(T(sx, 5.2, sz)) });
    }
    for (let k = 0; k < 9; k++) {
      b.add(new THREE.BoxGeometry(1.0, 0.07, 0.07), { flat: true, color: k % 3 === 0 ? paint : dark, m: mast.clone().multiply(T(0, 0.6 + k * 1.2, 0.45, 0, 0, k % 2 ? 0.75 : -0.75)) });
      b.add(new THREE.BoxGeometry(0.07, 0.07, 1.0), { flat: true, color: dark, m: mast.clone().multiply(T(0.45, 0.6 + k * 1.2, 0, k % 2 ? 0.75 : -0.75)) });
    }
    const prof: THREE.Vector2[] = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; prof.push(new THREE.Vector2(t * 2.4, t * t * 0.9)); }
    b.add(new THREE.LatheGeometry(prof, 18), { color: white, gloss: 0.5, m: T(3.2, 0.5, 1.8, 1.15, 0.6, 0.2) });
    b.add(new THREE.BoxGeometry(1.8, 1.3, 1.4), { flat: true, color: (p) => (p.y > 1.0 ? paint : dark), m: T(-1.6, 0.45, -1.2, 0.12, 0.5, -0.1) });
    b.add(new THREE.SphereGeometry(0.09, 6, 4), { color: rgb('#ff5a30'), glow: 1, m: T(-1.6, 1.2, -0.45) });
    return b.build();
  },
  mesarock(rng, pal, v) {
    const b = new Builder();
    const a = rgb(pal.rock), l = rgb(pal.rockAlt), dk = rgb(pal.accent);
    const seed = rng.int(1, 999), layers = 3 + v;
    let y = 0, r = rng.range(1.5, 2.1);
    const band = (py: number): RGB => { const t = Math.sin(py * 4.1 + seed) * 0.5 + 0.5, u = Math.sin(py * 11.3 + seed * 2) * 0.5 + 0.5; return lerp3(lerp3(a, l, t), dk, u > 0.86 ? 0.6 : 0); };
    for (let i = 0; i < layers; i++) {
      const h = rng.range(0.5, 1.1), ox = rng.range(-0.2, 0.2), oz = rng.range(-0.2, 0.2), yy = y;
      b.add(new THREE.CylinderGeometry(r * rng.range(0.82, 1.0), r, h, 14, 2), {
        displace: (p) => { const ang = Math.atan2(p.z, p.x); const k = 1 + fbm3(Math.cos(ang) * 1.6, p.y * 0.8 + i * 3, Math.sin(ang) * 1.6, seed, 3) * 0.32; p.x *= k; p.z *= k; },
        m: T(ox, yy + h / 2, oz), color: (p) => band(p.y),
      });
      y += h * 0.96; r *= rng.range(0.62, 0.96);
    }
    return b.build();
  },
  windpillar(rng, pal, v) {
    const b = new Builder();
    const a = rgb(pal.rock), l = rgb(pal.rockAlt), dk = rgb(pal.accent);
    const seed = rng.int(1, 999), H = v === 0 ? 7 : 5;
    const prof: THREE.Vector2[] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const r = 1.1 - 0.75 * Math.sin(Math.min(1, t * 1.25) * Math.PI) ** 1.2 * 0.75 + (t > 0.78 ? Math.sin((t - 0.78) / 0.22 * Math.PI) * 0.9 : 0) + n3(t * 6, seed, 0, 3) * 0.12;
      prof.push(new THREE.Vector2(Math.max(0.05, t >= 1 ? 0.02 : r), t * H));
    }
    b.add(new THREE.LatheGeometry(prof, 12), {
      displace: (p) => { const k = 1 + fbm3(p.x * 0.9, p.y * 1.4, p.z * 0.9, seed, 3) * 0.22; p.x *= k; p.z *= k; },
      color: (p) => { const t = Math.sin(p.y * 3.3 + seed) * 0.5 + 0.5; return lerp3(lerp3(a, l, t), dk, Math.sin(p.y * 9.1 + seed) > 0.8 ? 0.55 : 0); },
    });
    return b.build();
  },
  ribarch(rng) {
    const b = new Builder();
    const bone = rgb('#d9cfb8'), shade = rgb('#8f7f66');
    const n = 6;
    for (let i = 0; i < n; i++) {
      const z = (i - (n - 1) / 2) * 1.7, R = 3.4 * (1 - Math.abs(i - (n - 1) / 2) * 0.09), lean = (i - (n - 1) / 2) * 0.06;
      for (const sgn of [-1, 1]) {
        const pts = arc(9, (t) => { const an = t * Math.PI * 0.56; return [sgn * (0.35 + Math.sin(an) * R), Math.sin(an * 1.75) * R * 0.9 + 0.2 - t * 0.2, z + lean * t * 3 + Math.sin(t * 3) * 0.15]; });
        b.add(tube(pts, (t) => 0.24 * (1 - t) ** 0.8 + 0.05, 6), { color: (p) => lerp3(shade, bone, sat(p.y / 3 + 0.25 + n3(p.x * 3, p.y * 3, p.z * 3, 9) * 0.2)) });
      }
    }
    const spine = arc(8, (t) => [0, 0.35 + Math.sin(t * 3.1) * 0.25, (t - 0.5) * n * 1.9]);
    b.add(tube(spine, (t) => 0.42 - 0.2 * Math.abs(t - 0.5), 7), { color: (p) => lerp3(shade, bone, sat(0.5 + n3(p.x * 2, p.y * 2, p.z * 4, 4) * 0.5)), displace: (p) => { p.y += Math.abs(Math.sin(p.z * 3.6)) * 0.12; } });
    void rng;
    return b.build();
  },
  coraltree(rng, pal, v) {
    const b = new Builder();
    const base = rgb(v === 0 ? '#b99a7a' : '#a8746a'), tipC = rgb(v === 0 ? '#efe2c8' : pal.glow, v === 0 ? 1 : 0.8);
    const H = 4.2;
    const branch = (o: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number): void => {
      const bend = new THREE.Vector3(rng.range(-0.4, 0.4), rng.range(0.1, 0.5), rng.range(-0.4, 0.4));
      const pts = arc(5, (t) => [o.x + dir.x * len * t + bend.x * t * t * len * 0.4, o.y + dir.y * len * t + bend.y * t * t * len * 0.4, o.z + dir.z * len * t + bend.z * t * t * len * 0.4]);
      b.add(tube(pts, (t) => rad * (1 - t * 0.45), depth === 0 ? 7 : 5), {
        color: (p) => lerp3(base, tipC, sat(p.y / H) ** 2), sway: (p) => sat(p.y / H) ** 2 * 0.6, flat: depth > 1,
        glow: v === 1 && depth >= 2 ? (p) => sat(p.y / H - 0.5) * 0.9 : 0,
      });
      if (depth >= 3) return;
      const end = pts[4], kids = depth === 0 ? 4 : 3;
      for (let i = 0; i < kids; i++) {
        const a = (i / kids) * 6.28 + rng.range(0, 1.5);
        const d = new THREE.Vector3(Math.cos(a) * 0.75, rng.range(0.55, 1), Math.sin(a) * 0.75).normalize();
        branch(end, d, len * rng.range(0.55, 0.75), rad * 0.55, depth + 1);
      }
    };
    branch(new THREE.Vector3(0, -0.1, 0), new THREE.Vector3(rng.range(-0.15, 0.15), 1, rng.range(-0.15, 0.15)).normalize(), 1.7, 0.26, 0);
    return b.build();
  },
  basalt(rng, pal, v) {
    const b = new Builder();
    const a = rgb(pal.rock, 1.5), top = rgb(pal.rockAlt, 1.7), hot = rgb(pal.glow);
    const R = 0.42, rings = 2 + v, hMax = 2.6 + v * 1.4;
    const cx = rng.range(-0.5, 0.5), cz = rng.range(-0.5, 0.5);
    for (let q = -rings; q <= rings; q++) for (let r = -rings; r <= rings; r++) {
      if (Math.abs(q + r) > rings) continue;
      const x = R * 1.5 * q, z = R * Math.sqrt(3) * (r + q / 2);
      const d = Math.hypot(x - cx, z - cz) / (rings * R * 1.8);
      if (d > 1 && rng.chance(0.6)) continue;
      const h = Math.max(0.25, hMax * (1 - d * 0.85) * rng.range(0.55, 1.1));
      b.add(new THREE.CylinderGeometry(R * 0.98, R * 0.98, h + 1, 6, 1), {
        flat: true, gloss: 0.35, m: T(x, h / 2 - 0.5, z, rng.range(-0.03, 0.03), 0, rng.range(-0.03, 0.03)),
        color: (p, n) => (n.y > 0.7 ? lerp3(top, a, rng.next() * 0.3) : lerp3(a, hot, p.y < 0.15 ? 0.0 : 0)),
      });
    }
    return b.build();
  },
  lavavent(rng, pal) {
    const b = new Builder();
    const a = rgb(pal.rock, 1.4), d = rgb(pal.accent, 0.8), hot = rgb(pal.glow), hot2 = rgb('#ffd27a');
    const seed = rng.int(1, 999);
    const prof = [[0.05, 0.25], [0.45, 0.35], [0.75, 1.55], [1.0, 1.75], [1.5, 1.05], [2.3, 0.35], [3.0, 0.0], [3.2, -0.4]].map((p) => new THREE.Vector2(p[0], p[1]));
    b.add(new THREE.LatheGeometry(prof, 18), {
      displace: (p) => { const ang = Math.atan2(p.z, p.x); const k = 1 + fbm3(Math.cos(ang) * 2, p.y * 1.5, Math.sin(ang) * 2, seed, 3) * 0.3; p.x *= k; p.z *= k; p.y *= 1 + n3(Math.cos(ang) * 3, Math.sin(ang) * 3, 0, seed) * 0.12; },
      color: (p) => { const r = Math.hypot(p.x, p.z); return r < 0.7 ? lerp3(hot2, hot, r / 0.7) : lerp3(a, d, sat(fbm3(p.x * 2, p.y * 2, p.z * 2, seed, 2) + 0.3)); },
      glow: (p) => { const r = Math.hypot(p.x, p.z); const crack = Math.abs(n3(p.x * 2.4, p.y * 2.4, p.z * 2.4, seed + 4)) < 0.07 ? 0.8 : 0; return r < 0.75 ? 1 : crack * sat(1.6 - r * 0.6); },
      gloss: 0.3,
    });
    for (let i = 0; i < 6; i++) {
      const s = rockPart(rng, 1, 0.3, 2, 0.7, seed + i);
      const ang = rng.range(0, 6.28), r = rng.range(1.8, 3.1), sc = rng.range(0.18, 0.4);
      b.add(s.geo, { flat: true, color: a, displace: s.displace, m: T(Math.cos(ang) * r, sc * 0.3, Math.sin(ang) * r, 0, rng.range(0, 6), 0, sc) });
    }
    return b.build();
  },
  slag(rng, pal, v) {
    const b = new Builder();
    const a = rgb(pal.rock, 1.5), d = rgb(pal.rockAlt, 1.6), hot = rgb(pal.glow);
    const seed = rng.int(1, 999);
    for (let i = 0; i < 4 + v * 2; i++) {
      const s = rockPart(rng, 2, 0.5, 2, 0.6, seed + i * 5);
      const ang = rng.range(0, 6.28), r = i === 0 ? 0 : rng.range(0.6, 1.5), sc = i === 0 ? 1.1 : rng.range(0.4, 0.8);
      b.add(s.geo, {
        displace: s.displace, gloss: 0.5, m: T(Math.cos(ang) * r, sc * 0.3, Math.sin(ang) * r, rng.range(-0.2, 0.2), rng.range(0, 6), 0, sc),
        color: (p) => (Math.abs(n3(p.x * 3, p.y * 3, p.z * 3, seed + 2)) < 0.05 ? hot : lerp3(a, d, sat(0.5 + fbm3(p.x * 2, p.y * 2, p.z * 2, seed, 2)))),
        glow: (p) => (Math.abs(n3(p.x * 3, p.y * 3, p.z * 3, seed + 2)) < 0.05 ? 0.7 : 0),
      });
    }
    return b.build();
  },
  obsidian(rng, pal, v) {
    const b = new Builder();
    const a = rgb('#0b0a10'), e = rgb(pal.accent, 0.5), vio = rgb('#3a2a5a');
    const n = 3 + v * 2;
    for (let i = 0; i < n; i++) {
      const h = i === 0 ? rng.range(2.2, 3.6) : rng.range(0.7, 2), r = h * rng.range(0.13, 0.22);
      const ang = rng.range(0, 6.28), d = i === 0 ? 0 : rng.range(0.4, 1.2);
      b.add(new THREE.ConeGeometry(r, h, 4, 2), {
        flat: true, gloss: 0.95,
        displace: (p) => { p.x *= 1 + (p.y < 0 ? 0.25 : 0); p.z *= 0.55; },
        m: T(Math.cos(ang) * d, h * 0.4, Math.sin(ang) * d, rng.range(-0.5, 0.5), rng.range(0, 6), rng.range(-0.5, 0.5)),
        color: (p) => lerp3(lerp3(a, vio, sat(p.y / 3)), e, sat(0.3 - p.y) * 0.8),
      });
    }
    return b.build();
  },
  crystal(rng) {
    const b = new Builder();
    const core = rgb('#ff7af2'), dark = rgb('#3a0f55');
    const n = rng.int(3, 6);
    for (let i = 0; i < n; i++) {
      const h = i === 0 ? rng.range(0.9, 1.5) : rng.range(0.35, 0.9), r = h * rng.range(0.13, 0.2);
      const ang = rng.range(0, 6.28), d = i === 0 ? 0 : rng.range(0.15, 0.45);
      b.add(new THREE.CylinderGeometry(r * 0.15, r, h, 5, 2), {
        flat: true, gloss: 0.9,
        displace: (p) => { if (Math.abs(p.y) < h * 0.1) { p.x *= 1.25; p.z *= 1.25; } },
        m: T(Math.cos(ang) * d, h * 0.42, Math.sin(ang) * d, rng.range(-0.55, 0.55), rng.range(0, 6), rng.range(-0.55, 0.55)),
        color: (p) => lerp3(dark, core, sat(p.y / 1.1)), glow: (p) => 0.25 + 0.75 * sat(p.y / 1.1),
      });
    }
    return b.build();
  },
  beacon() {
    const b = new Builder();
    const metal = rgb('#4a5058'), dark = rgb('#1f2328'), lamp = rgb('#7fe9ff'), amber = rgb('#ffb347');
    b.add(new THREE.CylinderGeometry(0.28, 0.4, 0.35, 8), { flat: true, color: dark, m: T(0, 0.15, 0) });
    b.add(new THREE.CylinderGeometry(0.055, 0.075, 2.6, 6), { color: metal, gloss: 0.5, m: T(0, 1.5, 0) });
    for (let i = 0; i < 3; i++) b.add(new THREE.BoxGeometry(0.05, 0.9, 0.05), { flat: true, color: metal, m: T(Math.cos(i * 2.094) * 0.3, 0.42, Math.sin(i * 2.094) * 0.3, Math.sin(i * 2.094) * -0.6, 0, Math.cos(i * 2.094) * 0.6) });
    b.add(new THREE.CylinderGeometry(0.13, 0.13, 0.3, 8), { color: lamp, glow: 1, m: T(0, 2.9, 0) });
    b.add(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 8), { flat: true, color: dark, m: T(0, 3.08, 0) });
    b.add(new THREE.BoxGeometry(0.5, 0.32, 0.03), { flat: true, color: rgb('#0b1a3a'), gloss: 0.8, m: T(0.2, 2.2, 0, 0.5, 0.4, 0) });
    b.add(new THREE.SphereGeometry(0.05, 6, 4), { color: amber, glow: 0.9, m: T(0, 1.2, 0.09) });
    return b.build();
  },
  // ── orbital hardware
  truss() {
    // one 8 m lattice segment along +X, 2.2 m square section
    const b = new Builder();
    const metal = rgb('#6a7078'), dark = rgb('#2a2e34');
    const s = 1.1;
    for (const [y, z] of [[s, s], [s, -s], [-s, s], [-s, -s]]) b.add(new THREE.BoxGeometry(8, 0.16, 0.16), { flat: true, color: metal, gloss: 0.5, m: T(0, y, z) });
    for (let k = 0; k < 4; k++) {
      const x = -4 + k * 2;
      b.add(new THREE.BoxGeometry(0.1, 2.2, 0.1), { flat: true, color: dark, m: T(x, 0, s) });
      b.add(new THREE.BoxGeometry(0.1, 2.2, 0.1), { flat: true, color: dark, m: T(x, 0, -s) });
      b.add(new THREE.BoxGeometry(0.1, 0.1, 2.2), { flat: true, color: dark, m: T(x, s, 0) });
      b.add(new THREE.BoxGeometry(0.1, 0.1, 2.2), { flat: true, color: dark, m: T(x, -s, 0) });
      b.add(new THREE.BoxGeometry(2.9, 0.07, 0.07), { flat: true, color: metal, m: T(x + 1, 0, s, 0, 0, k % 2 ? 0.83 : -0.83) });
      b.add(new THREE.BoxGeometry(2.9, 0.07, 0.07), { flat: true, color: metal, m: T(x + 1, 0, -s, 0, 0, k % 2 ? -0.83 : 0.83) });
      b.add(new THREE.BoxGeometry(2.9, 0.07, 0.07), { flat: true, color: metal, m: T(x + 1, s, 0, 0, k % 2 ? 0.83 : -0.83, 0) });
    }
    b.add(new THREE.CylinderGeometry(0.12, 0.12, 8, 6), { color: rgb('#b8793a'), gloss: 0.6, m: T(0, -s + 0.3, 0.4, 0, 0, Math.PI / 2) });
    return b.build();
  },
  keel() {
    // under-deck cell: 4 × 4 m footprint hanging from y = 0 down to −5
    const b = new Builder();
    const metal = rgb('#5a6068'), dark = rgb('#24282e'), plate = rgb('#3a4048'), lamp = rgb('#7fe9ff');
    for (const [x, z] of [[1.8, 1.8], [1.8, -1.8], [-1.8, 1.8], [-1.8, -1.8]]) b.add(new THREE.BoxGeometry(0.22, 5, 0.22), { flat: true, color: metal, gloss: 0.4, m: T(x, -2.5, z) });
    b.add(new THREE.BoxGeometry(4, 0.25, 4), { flat: true, color: (p) => (Math.abs(p.x) > 1.7 || Math.abs(p.z) > 1.7 ? dark : plate), gloss: 0.4, m: T(0, -5, 0) });
    b.add(new THREE.BoxGeometry(5.3, 0.1, 0.1), { flat: true, color: dark, m: T(0, -2.5, 1.8, 0, 0, 0.78) });
    b.add(new THREE.BoxGeometry(5.3, 0.1, 0.1), { flat: true, color: dark, m: T(0, -2.5, -1.8, 0, 0, -0.78) });
    b.add(new THREE.BoxGeometry(0.1, 0.1, 5.3), { flat: true, color: dark, m: T(1.8, -2.5, 0, 0.78) });
    b.add(new THREE.BoxGeometry(0.1, 0.1, 5.3), { flat: true, color: dark, m: T(-1.8, -2.5, 0, -0.78) });
    b.add(new THREE.CylinderGeometry(0.5, 0.5, 2.6, 10), { color: rgb('#8a8f96'), gloss: 0.6, m: T(0.6, -3.6, -0.4, 0, 0, Math.PI / 2) });
    b.add(new THREE.BoxGeometry(1.2, 0.9, 1.6), { flat: true, color: plate, gloss: 0.3, m: T(-0.9, -4.4, 0.8) });
    b.add(new THREE.BoxGeometry(0.5, 0.06, 0.12), { flat: true, color: lamp, glow: 1, m: T(-0.9, -5.16, 0.8) });
    return b.build();
  },
  solar() {
    const b = new Builder();
    const frame = rgb('#7a8088'), cell = rgb('#0b1c44'), cell2 = rgb('#12306a'), gold = rgb('#b8873a');
    b.add(new THREE.CylinderGeometry(0.35, 0.35, 44, 8), { color: frame, gloss: 0.6, m: T(0, 0, 0, Math.PI / 2) });
    for (const sgn of [-1, 1]) for (let k = 0; k < 4; k++) {
      const z = sgn * (4 + k * 5.2);
      b.add(new THREE.BoxGeometry(15, 0.05, 4.8), { flat: true, gloss: 0.6, m: T(0, 0, z), color: frame });
      for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
        b.add(new THREE.BoxGeometry(2.36, 0.09, 1.1), { flat: true, gloss: 0.92, m: T(-6.25 + i * 2.5, 0, z - 1.8 + j * 1.2), color: (i + j + k) % 2 ? cell : cell2 });
      }
      b.add(new THREE.BoxGeometry(15.4, 0.14, 0.14), { flat: true, color: frame, m: T(0, 0, z + 2.45) });
      b.add(new THREE.BoxGeometry(15.4, 0.14, 0.14), { flat: true, color: frame, m: T(0, 0, z - 2.45) });
    }
    b.add(new THREE.BoxGeometry(1.6, 1.6, 1.6), { flat: true, color: gold, gloss: 0.7, m: T(0, 0, 0) });
    return b.build();
  },
  hull(rng, _pal, v) {
    const b = new Builder();
    const white = rgb('#c9ccd0'), grey = rgb('#5a6068'), dark = rgb('#22262c'), lamp = rgb('#ffb347'), win = rgb('#7fe9ff');
    const L = v === 0 ? 16 : 11, R = v === 0 ? 3 : 2.3;
    b.add(new THREE.CylinderGeometry(R, R, L, 20, 6), { m: T(0, 0, 0, 0, 0, Math.PI / 2), gloss: 0.5, color: white });
    for (let i = 0; i < 5; i++) b.add(new THREE.CylinderGeometry(R + 0.07, R + 0.07, i % 2 ? 0.9 : 0.25, 20), { m: T(-L / 2 + (i + 0.5) * L / 5, 0, 0, 0, 0, Math.PI / 2), gloss: 0.5, color: i % 2 ? grey : dark });
    for (const sgn of [-1, 1]) {
      b.add(new THREE.CylinderGeometry(R * 0.6, R, 1.6, 20), { m: T(sgn * (L / 2 + 0.8), 0, 0, 0, 0, sgn * -Math.PI / 2), color: grey, gloss: 0.5 });
      b.add(new THREE.CylinderGeometry(R * 0.5, R * 0.5, 0.5, 14), { m: T(sgn * (L / 2 + 1.8), 0, 0, 0, 0, Math.PI / 2), color: dark });
    }
    for (let i = 0; i < 7; i++) {
      const x = -L / 2 + 1.5 + i * (L - 3) / 6, a = rng.range(-0.5, 0.5);
      b.add(new THREE.BoxGeometry(0.7, 0.1, 0.35), { flat: true, color: win, glow: 0.9, m: T(x, Math.cos(a) * (R + 0.02), Math.sin(a) * (R + 0.02), a) });
    }
    b.add(new THREE.SphereGeometry(0.16, 6, 4), { color: lamp, glow: 1, m: T(L / 2 + 2.1, 0, 0) });
    b.add(new THREE.BoxGeometry(2.4, 0.3, 5), { flat: true, color: grey, gloss: 0.6, m: T(rng.range(-3, 3), -R - 0.1, 0) });
    return b.build();
  },
  boom(rng) {
    const b = new Builder();
    const metal = rgb('#7a8088'), dark = rgb('#2a2e34'), white = rgb('#d0d3d6'), lamp = rgb('#ff5a30');
    const L = 26;
    for (let i = 0; i < 3; i++) { const a = i * 2.094; b.add(new THREE.CylinderGeometry(0.07, 0.07, L, 5), { color: metal, gloss: 0.5, m: T(Math.cos(a) * 0.5, -L / 2, Math.sin(a) * 0.5) }); }
    for (let k = 0; k < 13; k++) for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + 1.047;
      b.add(new THREE.BoxGeometry(0.87, 0.05, 0.05), { flat: true, color: dark, m: T(Math.cos(a) * 0.25, -1 - k * 2, Math.sin(a) * 0.25, 0, -a + Math.PI / 2, 0) });
    }
    const prof: THREE.Vector2[] = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8; prof.push(new THREE.Vector2(t * 3.2, t * t * 1.1)); }
    b.add(new THREE.LatheGeometry(prof, 20), { color: white, gloss: 0.6, m: T(0, -L - 1.2, 0, Math.PI + rng.range(-0.4, 0.4), 0, rng.range(-0.4, 0.4)) });
    b.add(new THREE.CylinderGeometry(0.04, 0.04, 2, 4), { color: metal, m: T(0, -L - 1.8, 0) });
    b.add(new THREE.SphereGeometry(0.14, 6, 4), { color: lamp, glow: 1, m: T(0, -L - 2.9, 0) });
    return b.build();
  },
  clamp() {
    const b = new Builder();
    const metal = rgb('#5a6068'), haz = rgb('#d0a020'), dark = rgb('#22262c'), lamp = rgb('#7fe9ff');
    b.add(new THREE.BoxGeometry(3, 2.2, 3), { flat: true, color: (p) => (p.y > 0.8 ? haz : metal), gloss: 0.4, m: T(0, 0, 0) });
    for (const sgn of [-1, 1]) {
      const pts = arc(7, (t) => { const an = t * Math.PI * 0.8; return [sgn * (1.6 + Math.sin(an) * 3.2), -1.2 - (1 - Math.cos(an)) * 3.2, 0]; });
      b.add(tube(pts, (t) => 0.55 - t * 0.25, 6), { flat: true, color: dark, gloss: 0.5 });
      b.add(new THREE.BoxGeometry(0.2, 0.2, 2.4), { flat: true, color: lamp, glow: 1, m: T(sgn * 1.6, -1.15, 0) });
    }
    return b.build();
  },
};

/**
 * Flat stand-ins for strip(): level 1 keeps the bend (one quad and a tip per leaf), level 2 is a single wider triangle.
 * `belly` = where along the leaf it is widest.
 */
function leaf(pts: THREE.Vector3[], width: (t: number) => number, out: THREE.Vector3, fold: number, lod: number, belly = 0): THREE.BufferGeometry {
  if (lod === 0) return strip(pts, width, out, fold);
  const n = pts.length - 1, pos: number[] = [];
  const push = (i: number, w: number): void => { const p = pts[i]; pos.push(p.x + out.x * w, p.y + out.y * w, p.z + out.z * w); };
  const idx: number[] = [];
  if (lod === 1) {
    const m = belly > 0 ? Math.max(1, Math.round(n * belly)) : n >> 1;
    push(0, -width(0)); push(0, width(0)); push(m, -width(m / n)); push(m, width(m / n)); push(n, 0);
    idx.push(0, 2, 1, 1, 2, 3, 2, 4, 3);
  } else if (belly > 0) {
    const m = Math.max(1, Math.round(n * belly)), w = width(m / n) * 1.25;
    push(0, 0); push(m, -w); push(m, w); push(n, 0);
    idx.push(0, 1, 2, 1, 3, 2);
  } else {
    const w = width(0) * 1.5;
    push(0, -w); push(0, w); push(n, 0);
    idx.push(0, 2, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** Ground-cover pieces (tiny, instanced by the tens of thousands), at three levels of detail (0 = close up). */
const COVER_GEN: Record<string, (rng: Rng, lod: number) => THREE.BufferGeometry> = {
  blade(rng, lod) {
    const b = new Builder();
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * 6.28 + rng.range(-0.5, 0.5), lean = rng.range(0.12, 0.55), hgt = rng.range(0.6, 1.0);
      const ca = Math.cos(a), sa = Math.sin(a), ox = ca * rng.range(0, 0.14), oz = sa * rng.range(0, 0.14);
      const spine = arc(3, (t) => [ox + ca * lean * t * t, hgt * t, oz + sa * lean * t * t]);
      b.add(leaf(spine, (t) => 0.06 * (1 - t) ** 0.7 + 0.005, new THREE.Vector3(-sa, 0, ca), 0.2, lod), { color: (p) => [p.y, p.y, p.y], sway: (p) => p.y * p.y });
    }
    return b.build();
  },
  tuft(rng, lod) {
    const b = new Builder();
    for (let i = 0; i < 9; i++) {
      const a = rng.range(0, 6.28), lean = rng.range(0.2, 0.75), hgt = rng.range(0.5, 1.0);
      const ca = Math.cos(a), sa = Math.sin(a);
      const spine = arc(3, (t) => [ca * lean * t, hgt * t * (1 - 0.25 * t), sa * lean * t]);
      b.add(leaf(spine, (t) => 0.022 * (1 - t) + 0.004, new THREE.Vector3(-sa, 0, ca), 0, lod), { color: (p) => [p.y, p.y, p.y], sway: (p) => p.y * p.y });
    }
    return b.build();
  },
  fern(rng, lod) {
    const b = new Builder();
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 6.28 + rng.range(-0.3, 0.3), len = rng.range(0.7, 1.0), rise = rng.range(0.45, 0.8);
      const ca = Math.cos(a), sa = Math.sin(a);
      const spine = arc(5, (t) => [ca * len * t, rise * Math.sin(t * 2.3) - t * t * 0.2, sa * len * t]);
      b.add(leaf(spine, (t) => 0.16 * Math.sin(Math.min(1, t * 1.1) * Math.PI) ** 0.6 + 0.01, new THREE.Vector3(-sa, 0, ca), 0.4, lod, 0.5), { color: (p) => { const t = sat(Math.hypot(p.x, p.z)); return [t, t, t]; }, sway: (p) => sat(Math.hypot(p.x, p.z)) ** 1.5 });
    }
    return b.build();
  },
  sprout(rng, lod) {
    const b = new Builder();
    for (let i = 0; i < 3; i++) {
      const ox = rng.range(-0.18, 0.18), oz = rng.range(-0.18, 0.18), h = rng.range(0.5, 1.0), lx = rng.range(-0.15, 0.15);
      const spine = arc(4, (t) => [ox + lx * t * t, h * t, oz]);
      const stem = (t: number): number => 0.02 * (1.4 - t);
      b.add(lod === 0 ? tube(spine, stem, 4) : leaf(spine, stem, new THREE.Vector3(1, 0, 0), 0, lod), { flat: true, color: (p) => [p.y * 0.5, p.y * 0.5, p.y * 0.5], sway: (p) => p.y * p.y });
      b.add(lod === 2 ? new THREE.TetrahedronGeometry(0.095) : new THREE.OctahedronGeometry(lod === 0 ? 0.07 : 0.076, lod === 0 ? 1 : 0), { m: T(ox + lx, h + 0.04, oz, 0, 0, 0, 1, 1.5, 1), color: [1, 1, 1], glow: 1, sway: 1 });
    }
    return b.build();
  },
  pebble(rng, lod) {
    const b = new Builder();
    const s = rockPart(rng, lod === 0 ? 1 : 0, 0.3, 3, 0.62, rng.int(1, 999));
    b.add(lod === 2 ? new THREE.OctahedronGeometry(1.1, 0) : s.geo, { flat: true, displace: s.displace, m: T(0, 0.2, 0), color: (p) => { const t = sat(0.35 + p.y * 0.9); return [t, t, t]; } });
    return b.build();
  },
  drift(_rng, lod) {
    const b = new Builder();
    b.add(new THREE.SphereGeometry(1, lod === 0 ? 10 : 7, lod === 0 ? 5 : lod === 1 ? 3 : 2, 0, Math.PI * 2, 0, Math.PI / 2), {
      displace: (p) => { p.y = p.y * 0.42 * (1 + 0.3 * n3(p.x * 2, 0, p.z * 2, 5)); p.x *= 1.9 * (p.x > 0 ? 1.5 : 0.8); p.z *= 0.9; },
      color: (p) => { const t = sat(0.55 + p.y * 1.2); return [t, t, t]; },
    });
    return b.build();
  },
  shard(rng, lod) {
    const b = new Builder();
    for (let i = 0; i < 4; i++) {
      const h = rng.range(0.45, 1.0), a = rng.range(0, 6.28), d = i === 0 ? 0 : rng.range(0.1, 0.35);
      // the buried base of the cone is never seen
      b.add(new THREE.ConeGeometry(h * 0.16, h, lod === 2 ? 3 : 4, 1, lod > 0), { flat: true, gloss: 0.85, m: T(Math.cos(a) * d, h * 0.4, Math.sin(a) * d, rng.range(-0.5, 0.5), rng.range(0, 6), rng.range(-0.5, 0.5)), color: (p) => { const t = sat(p.y); return [t, t, t]; }, glow: (p) => sat(p.y) * 0.5 });
    }
    return b.build();
  },
};

export function hasGenerator(id: string): boolean {
  return id in GENERATORS;
}

export function generateProp(id: string, seed: number, pal: PropPalette, variant: number): THREE.BufferGeometry {
  const gen = GENERATORS[id] ?? GENERATORS.rock;
  return gen(new Rng(seed * 7919 + variant * 104729 + 13), pal, variant);
}

/** Cover geometry: vertex colour is a 0–1 root→tip ramp (R channel) that the shader maps to the rule's colours. */
export function generateCover(kind: string, seed: number, lod = 0): THREE.BufferGeometry {
  const gen = COVER_GEN[kind] ?? COVER_GEN.pebble;
  const g = gen(new Rng(seed * 31337 + 7), lod);
  // move the ramp into aFx.z (the "gloss" slot) and whiten the vertex colour so instance tint stays pure
  const col = g.getAttribute('color') as THREE.BufferAttribute, fx = g.getAttribute('aFx') as THREE.BufferAttribute;
  for (let i = 0; i < col.count; i++) { fx.setZ(i, Math.min(1, Math.max(0, col.getX(i)))); col.setXYZ(i, 1, 1, 1); }
  return g;
}
