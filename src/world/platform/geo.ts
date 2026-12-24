/**
 * Tiny procedural hard-surface geometry builder used by the platform's fallback kit.
 *
 * - Geometry is accumulated per *slot* (a palette material name, or a platform-local `@slot`).
 * - Every primitive has real chamfers whose vertex normals are borrowed from the adjacent
 *   faces (the "weighted normal" trick) so bevels shade as rounded edges.
 * - Vertex colours follow docs/ASSET_SPEC.md: R = AO (1 open), G = edge wear, B = cavity dirt, A = 1.
 */
import * as THREE from 'three';

export type P3 = readonly [number, number, number];
export type P2 = readonly [number, number];
type C3 = readonly [number, number, number];

interface Slot {
  pos: number[];
  nrm: number[];
  col: number[];
  idx: number[];
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

export class GeoBuilder {
  private slots = new Map<string, Slot>();
  private m = new THREE.Matrix4();
  private nm = new THREE.Matrix3();
  private flip = false;
  private stack: THREE.Matrix4[] = [];
  /** Default vertex colour state for subsequently emitted primitives. */
  ao = 1;
  wear = 0;
  dirt = 0;

  // ─────────────────────────────────────────── transform stack
  push(x = 0, y = 0, z = 0, rotY = 0, sx = 1, sy = sx, sz = sx): this {
    const t = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromAxisAngle(Y_AXIS, rotY),
      new THREE.Vector3(sx, sy, sz),
    );
    return this.pushM(t);
  }
  pushM(t: THREE.Matrix4): this {
    this.stack.push(this.m.clone());
    this.m.multiply(t);
    this.refresh();
    return this;
  }
  /** Push a rotation given as Euler XYZ (radians) plus a translation. */
  pushE(x: number, y: number, z: number, rx: number, ry: number, rz: number): this {
    const t = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    );
    return this.pushM(t);
  }
  pop(): this {
    const p = this.stack.pop();
    if (p) this.m.copy(p);
    this.refresh();
    return this;
  }
  private refresh(): void {
    this.nm.getNormalMatrix(this.m);
    this.flip = this.m.determinant() < 0;
  }

  // ─────────────────────────────────────────── low level
  private slot(name: string): Slot {
    let s = this.slots.get(name);
    if (!s) {
      s = { pos: [], nrm: [], col: [], idx: [] };
      this.slots.set(name, s);
    }
    return s;
  }
  private vert(s: Slot, p: P3, n: P3, c: C3): number {
    const i = s.pos.length / 3;
    _v.set(p[0], p[1], p[2]).applyMatrix4(this.m);
    _n.set(n[0], n[1], n[2]).applyMatrix3(this.nm).normalize();
    s.pos.push(_v.x, _v.y, _v.z);
    s.nrm.push(_n.x, _n.y, _n.z);
    s.col.push(c[0], c[1], c[2], 1);
    return i;
  }
  private tri(s: Slot, a: number, b: number, c: number): void {
    if (this.flip) s.idx.push(a, c, b);
    else s.idx.push(a, b, c);
  }

  /**
   * Convex polygon. The winding is fixed automatically so the face looks along `out`.
   * `normals`/`cols` are optional per-vertex overrides (same order as `pts`).
   */
  poly(slotName: string, pts: readonly P3[], out: P3, normals?: readonly P3[], cols?: readonly C3[]): void {
    if (pts.length < 3) return;
    // Newell normal
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      nx += (p[1] - q[1]) * (p[2] + q[2]);
      ny += (p[2] - q[2]) * (p[0] + q[0]);
      nz += (p[0] - q[0]) * (p[1] + q[1]);
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-10) return;
    nx /= len; ny /= len; nz /= len;
    const rev = nx * out[0] + ny * out[1] + nz * out[2] < 0;
    if (rev) { nx = -nx; ny = -ny; nz = -nz; }
    const s = this.slot(slotName);
    const def: C3 = [this.ao, this.wear, this.dirt];
    const flat: P3 = [nx, ny, nz];
    const ids: number[] = [];
    const count = pts.length;
    for (let k = 0; k < count; k++) {
      const i = rev ? count - 1 - k : k;
      ids.push(this.vert(s, pts[i], normals ? normals[i] : flat, cols ? cols[i] : def));
    }
    for (let k = 1; k < count - 1; k++) this.tri(s, ids[0], ids[k], ids[k + 1]);
  }

  // ─────────────────────────────────────────── primitives
  /**
   * Chamfered box centred at (cx,cy,cz). `aoBottom` darkens the AO channel towards the bottom
   * (contact shadow). Chamfers carry edge wear.
   */
  box(slot: string, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, bevel = 0.02, aoBottom?: number): void {
    const h = [sx / 2, sy / 2, sz / 2];
    const c = [cx, cy, cz];
    const b = Math.max(0, Math.min(bevel, h[0] * 0.49, h[1] * 0.49, h[2] * 0.49));
    const aoTop = this.ao;
    const aoBot = aoBottom ?? this.ao;
    const P = (s: readonly number[], axis: number): P3 => [
      c[0] + s[0] * (h[0] - (axis === 0 ? 0 : b)),
      c[1] + s[1] * (h[1] - (axis === 1 ? 0 : b)),
      c[2] + s[2] * (h[2] - (axis === 2 ? 0 : b)),
    ];
    const N = (s: readonly number[], axis: number): P3 => [axis === 0 ? s[0] : 0, axis === 1 ? s[1] : 0, axis === 2 ? s[2] : 0];
    const col = (p: P3, wear: number): C3 => {
      const t = sy > 1e-6 ? (p[1] - (cy - h[1])) / sy : 1;
      return [aoBot + (aoTop - aoBot) * t, wear, this.dirt];
    };
    // main faces
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, w = (axis + 2) % 3;
      for (const sgn of [-1, 1]) {
        const pts: P3[] = [];
        for (const [su, sw] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
          const s = [0, 0, 0];
          s[axis] = sgn; s[u] = su; s[w] = sw;
          pts.push(P(s, axis));
        }
        const out: P3 = [axis === 0 ? sgn : 0, axis === 1 ? sgn : 0, axis === 2 ? sgn : 0];
        this.poly(slot, pts, out, undefined, pts.map((p) => col(p, this.wear)));
      }
    }
    if (b <= 0) return;
    // edge chamfers
    for (let along = 0; along < 3; along++) {
      const u = (along + 1) % 3, w = (along + 2) % 3;
      for (const su of [-1, 1]) for (const sw of [-1, 1]) {
        const s0 = [0, 0, 0], s1 = [0, 0, 0];
        s0[along] = -1; s1[along] = 1;
        s0[u] = s1[u] = su; s0[w] = s1[w] = sw;
        const pts = [P(s0, u), P(s1, u), P(s1, w), P(s0, w)];
        const nrm = [N(s0, u), N(s1, u), N(s1, w), N(s0, w)];
        const o = [0, 0, 0];
        o[u] = su; o[w] = sw;
        this.poly(slot, pts, [o[0], o[1], o[2]], nrm, pts.map((p) => col(p, 1)));
      }
    }
    // corners
    for (const sx_ of [-1, 1]) for (const sy_ of [-1, 1]) for (const sz_ of [-1, 1]) {
      const s = [sx_, sy_, sz_];
      const pts = [P(s, 0), P(s, 1), P(s, 2)];
      const nrm = [N(s, 0), N(s, 1), N(s, 2)];
      this.poly(slot, pts, [sx_, sy_, sz_], nrm, pts.map((p) => col(p, 1)));
    }
  }

  /** Raised deck plate: top quad + chamfered rim dropping `drop` below `y` (no bottom, no walls). */
  plate(slot: string, x0: number, z0: number, x1: number, z1: number, y: number, bevel = 0.04, drop = bevel): void {
    const top: C3 = [this.ao, this.wear, this.dirt];
    const edge: C3 = [this.ao, 1, this.dirt];
    const low: C3 = [this.ao * 0.45, 0.2, 1];
    const a0 = x0 + bevel, a1 = x1 - bevel, c0 = z0 + bevel, c1 = z1 - bevel;
    this.poly(slot, [[a0, y, c0], [a1, y, c0], [a1, y, c1], [a0, y, c1]], [0, 1, 0], undefined, [top, top, top, top]);
    const k = Math.SQRT1_2;
    const yl = y - drop;
    const up: P3 = [0, 1, 0];
    const side = (p0: P3, p1: P3, q1: P3, q0: P3, n: P3): void =>
      this.poly(slot, [p0, p1, q1, q0], [n[0] * k, k, n[2] * k], [up, up, n, n], [edge, edge, low, low]);
    side([a0, y, c0], [a1, y, c0], [x1, yl, z0], [x0, yl, z0], [0, 0, -1]);
    side([a1, y, c1], [a0, y, c1], [x0, yl, z1], [x1, yl, z1], [0, 0, 1]);
    side([a0, y, c1], [a0, y, c0], [x0, yl, z0], [x0, yl, z1], [-1, 0, 0]);
    side([a1, y, c0], [a1, y, c1], [x1, yl, z1], [x1, yl, z0], [1, 0, 0]);
  }

  /**
   * Surface of revolution around +Y at (cx,cy,cz). `profile` is a list of (radius, y) going from
   * the bottom outside upwards and then inwards (outward normal on the right-hand side).
   * Adjacent segments meeting at < ~40° are smoothed; sharper joints stay hard. `segs` = sides
   * (6 → hex, 8 → octagon…), `phase` rotates the first side.
   */
  lathe(slot: string, cx: number, cy: number, cz: number, profile: readonly P2[], segs = 16, phase = 0, arc = Math.PI * 2): void {
    const n = profile.length;
    if (n < 2) return;
    // segment normals in (r, y)
    const sn: P2[] = [];
    const slen: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const dr = profile[i + 1][0] - profile[i][0];
      const dy = profile[i + 1][1] - profile[i][1];
      const l = Math.hypot(dr, dy) || 1;
      sn.push([dy / l, -dr / l]);
      slen.push(l);
    }
    const smoothCos = Math.cos((40 * Math.PI) / 180);
    const blend = (i: number, j: number): P2 => {
      if (j < 0 || j >= sn.length) return sn[i];
      const d = sn[i][0] * sn[j][0] + sn[i][1] * sn[j][1];
      if (d < smoothCos) return sn[i];
      const x = sn[i][0] + sn[j][0], y = sn[i][1] + sn[j][1];
      const l = Math.hypot(x, y) || 1;
      return [x / l, y / l];
    };
    const sharp = (i: number, j: number): boolean => {
      if (j < 0 || j >= sn.length) return true;
      return sn[i][0] * sn[j][0] + sn[i][1] * sn[j][1] < smoothCos;
    };
    const closed = Math.abs(arc - Math.PI * 2) < 1e-6;
    // facet the normals when the lathe has few sides (hex/oct prisms)
    const faceted = segs <= 8;
    for (let i = 0; i < n - 1; i++) {
      const [r0, y0] = profile[i];
      const [r1, y1] = profile[i + 1];
      if (r0 < 1e-6 && r1 < 1e-6) continue;
      const na = blend(i, i - 1), nb = blend(i, i + 1);
      const short = slen[i] < 0.16;
      const w0 = short || (sharp(i, i - 1) && slen[i] < 0.5) ? 1 : this.wear;
      const w1 = short || (sharp(i, i + 1) && slen[i] < 0.5) ? 1 : this.wear;
      for (let j = 0; j < segs; j++) {
        const t0 = phase + (j / segs) * arc, t1 = phase + ((j + 1) / segs) * arc;
        const tm = (t0 + t1) / 2;
        const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
        const cm = Math.cos(tm), sm = Math.sin(tm);
        const A: P3 = [cx + r0 * c0, cy + y0, cz + r0 * s0];
        const B: P3 = [cx + r0 * c1, cy + y0, cz + r0 * s1];
        const C: P3 = [cx + r1 * c1, cy + y1, cz + r1 * s1];
        const D: P3 = [cx + r1 * c0, cy + y1, cz + r1 * s0];
        const nA: P3 = faceted ? [na[0] * cm, na[1], na[0] * sm] : [na[0] * c0, na[1], na[0] * s0];
        const nB: P3 = faceted ? [na[0] * cm, na[1], na[0] * sm] : [na[0] * c1, na[1], na[0] * s1];
        const nC: P3 = faceted ? [nb[0] * cm, nb[1], nb[0] * sm] : [nb[0] * c1, nb[1], nb[0] * s1];
        const nD: P3 = faceted ? [nb[0] * cm, nb[1], nb[0] * sm] : [nb[0] * c0, nb[1], nb[0] * s0];
        const out: P3 = [sn[i][0] * cm, sn[i][1], sn[i][0] * sm];
        const ca: C3 = [this.ao, w0, this.dirt], cb: C3 = [this.ao, w1, this.dirt];
        if (r0 < 1e-6) this.poly(slot, [A, C, D], out, [nA, nC, nD], [ca, cb, cb]);
        else if (r1 < 1e-6) this.poly(slot, [A, B, C], out, [nA, nB, nC], [ca, ca, cb]);
        else this.poly(slot, [A, B, C, D], out, [nA, nB, nC, nD], [ca, ca, cb, cb]);
      }
    }
    void closed;
  }

  /** Solid cylinder with chamfered top (and optional bottom cap). */
  cyl(slot: string, cx: number, cy: number, cz: number, r: number, h: number, segs = 12, bevel = 0.02, phase = 0): void {
    const b = Math.min(bevel, r * 0.4, h * 0.4);
    this.lathe(slot, cx, cy, cz, [[r, 0], [r, h - b], [r - b, h], [0, h]], segs, phase);
  }

  /** Extruded convex polygon (points in XZ) from y0 to y1 with a chamfered top rim. */
  prism(slot: string, pts: readonly P2[], y0: number, y1: number, bevel = 0.02, capBottom = false): void {
    const n = pts.length;
    let mx = 0, mz = 0;
    for (const p of pts) { mx += p[0]; mz += p[1]; }
    mx /= n; mz /= n;
    const inset: P2[] = pts.map((p) => {
      const dx = p[0] - mx, dz = p[1] - mz;
      const d = Math.hypot(dx, dz) || 1;
      const k = Math.max(0, d - bevel * 1.25) / d;
      return [mx + dx * k, mz + dz * k];
    });
    const yb = y1 - bevel;
    const base: C3 = [this.ao * 0.6, this.wear, this.dirt];
    const mid: C3 = [this.ao, this.wear, this.dirt];
    const edge: C3 = [this.ao, 1, this.dirt];
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[(i + 1) % n];
      const ex = q[0] - p[0], ez = q[1] - p[1];
      let ox = ez, oz = -ex;
      const cxm = (p[0] + q[0]) / 2 - mx, czm = (p[1] + q[1]) / 2 - mz;
      if (ox * cxm + oz * czm < 0) { ox = -ox; oz = -oz; }
      const l = Math.hypot(ox, oz) || 1;
      ox /= l; oz /= l;
      const sideN: P3 = [ox, 0, oz];
      this.poly(slot, [[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], yb, q[1]], [p[0], yb, p[1]]], sideN, undefined, [base, base, edge, edge]);
      const ip = inset[i], iq = inset[(i + 1) % n];
      const up: P3 = [0, 1, 0];
      this.poly(slot, [[p[0], yb, p[1]], [q[0], yb, q[1]], [iq[0], y1, iq[1]], [ip[0], y1, ip[1]]], [ox * 0.7, 0.7, oz * 0.7], [sideN, sideN, up, up], [edge, edge, edge, edge]);
    }
    this.poly(slot, inset.map((p): P3 => [p[0], y1, p[1]]), [0, 1, 0], undefined, inset.map(() => mid));
    if (capBottom) this.poly(slot, pts.map((p): P3 => [p[0], y0, p[1]]), [0, -1, 0]);
  }

  /** Oriented chamfered box running from `a` to `b` (w across, h along the local up). */
  beam(slot: string, a: P3, b: P3, w: number, h: number, bevel = 0.015, up: P3 = [0, 1, 0]): void {
    _a.set(a[0], a[1], a[2]);
    _b.set(b[0], b[1], b[2]);
    const dir = _c.subVectors(_b, _a);
    const len = dir.length();
    if (len < 1e-6) return;
    dir.normalize();
    const upv = new THREE.Vector3(up[0], up[1], up[2]);
    if (Math.abs(upv.dot(dir)) > 0.98) upv.set(1, 0, 0);
    const side = new THREE.Vector3().crossVectors(upv, dir).normalize();
    const up2 = new THREE.Vector3().crossVectors(dir, side).normalize();
    const mid = new THREE.Vector3().addVectors(_a, _b).multiplyScalar(0.5);
    const t = new THREE.Matrix4().makeBasis(side, up2, dir.clone()).setPosition(mid);
    this.pushM(t);
    this.box(slot, 0, 0, 0, w, h, len, bevel);
    this.pop();
  }

  /** Round tube from `a` to `b`. */
  tube(slot: string, a: P3, b: P3, r: number, segs = 8, caps = false): void {
    this.taper(slot, a, b, r, r, segs, caps);
  }

  /** Tapered round/faceted segment from `a` (radius r0) to `b` (radius r1); r1 = 0 makes a spike. */
  taper(slot: string, a: P3, b: P3, r0: number, r1: number, segs = 8, caps = false, phase = 0): void {
    _a.set(a[0], a[1], a[2]);
    _b.set(b[0], b[1], b[2]);
    const dir = new THREE.Vector3().subVectors(_b, _a);
    const len = dir.length();
    if (len < 1e-6) return;
    dir.normalize();
    const ref = Math.abs(dir.y) > 0.98 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(ref, dir).normalize();
    const fwd = new THREE.Vector3().crossVectors(side, dir).normalize();
    // local Y = dir
    const t = new THREE.Matrix4().makeBasis(side, dir, fwd).setPosition(_a);
    this.pushM(t);
    const prof: P2[] = [];
    if (caps && r0 > 1e-6) prof.push([0, 0]);
    prof.push([r0, 0], [r1, len]);
    if (caps && r1 > 1e-6) prof.push([0, len]);
    this.lathe(slot, 0, 0, 0, prof, segs, phase);
    this.pop();
  }

  /** Polyline of tubes with sphere-ish joints (pipes, cables, handrails). */
  pipe(slot: string, pts: readonly P3[], r: number, segs = 8): void {
    for (let i = 0; i < pts.length - 1; i++) this.tube(slot, pts[i], pts[i + 1], r, segs, i === 0 || i === pts.length - 2);
    for (let i = 1; i < pts.length - 1; i++) this.ball(slot, pts[i][0], pts[i][1], pts[i][2], r * 1.02, segs, 4);
  }

  /** UV sphere (optionally squashed in Y). */
  ball(slot: string, cx: number, cy: number, cz: number, r: number, segs = 12, rings = 6, yScale = 1): void {
    const prof: P2[] = [];
    for (let i = 0; i <= rings; i++) {
      const a = -Math.PI / 2 + (i / rings) * Math.PI;
      prof.push([Math.max(0, Math.cos(a)) * r, Math.sin(a) * r * yScale]);
    }
    prof[0] = [0, -r * yScale];
    prof[rings] = [0, r * yScale];
    this.lathe(slot, cx, cy, cz, prof, Math.max(segs, 9));
  }

  /** Flat quad lying in XZ at height y (overlays, decals). */
  flat(slot: string, x0: number, z0: number, x1: number, z1: number, y: number): void {
    this.poly(slot, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, 1, 0]);
  }

  // ─────────────────────────────────────────── output
  slotNames(): string[] {
    return [...this.slots.keys()];
  }
  triangleCount(): number {
    let t = 0;
    for (const s of this.slots.values()) t += s.idx.length / 3;
    return t;
  }
  /** One BufferGeometry per slot (position, normal, color[4], index). */
  build(): Map<string, THREE.BufferGeometry> {
    const out = new Map<string, THREE.BufferGeometry>();
    for (const [name, s] of this.slots) {
      if (!s.idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(s.nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(s.col, 4));
      const count = s.pos.length / 3;
      g.setIndex(count > 65535 ? new THREE.Uint32BufferAttribute(s.idx, 1) : new THREE.Uint16BufferAttribute(s.idx, 1));
      g.computeBoundingBox();
      g.computeBoundingSphere();
      out.set(name, g);
    }
    return out;
  }
}
