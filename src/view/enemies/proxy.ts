/**
 * Procedural stand-in rigs for enemies whose GLB has not landed yet. They follow the same node contract as the
 * real models (body, head, jaws, IK legs, tails, wings, spin parts, anchors) and use the Chorus palette, so the
 * whole animation system works, and looks like the right creature, without a single asset on disk.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnemyKind } from '../../core/types';
import { bakeVertexMasks } from '../../materials';

interface ProxySpec {
  /** Body half extents (x, y, z) and its centre height. */
  w: number; h: number; l: number; y: number;
  legs?: { n: number; reach: number; knee: number; r: number; raptor?: boolean; fan?: number };
  tail?: { n: number; len: number; r: number; hang?: boolean; chains?: number };
  wings?: { n: number; span: number; chord: number; mat: string };
  /** Crystal pipes: count, height, radius. */
  pipes?: [number, number, number];
  plates?: number;
  head?: number;
  spinRing?: number;
  bell?: boolean;
  sac?: number;
  mast?: number;
}

const SPECS: Record<EnemyKind, ProxySpec> = {
  skitter: { w: 0.24, h: 0.17, l: 0.45, y: 0.42, legs: { n: 3, reach: 0.55, knee: 0.34, r: 0.045 }, pipes: [4, 0.3, 0.035], plates: 3, head: 0.16 },
  thrall: { w: 0.42, h: 0.32, l: 0.75, y: 1.05, legs: { n: 2, reach: 0.62, knee: 0.45, r: 0.095, fan: 0.35 }, tail: { n: 3, len: 0.38, r: 0.13 }, pipes: [8, 0.6, 0.06], plates: 4, head: 0.24 },
  husk: { w: 0.95, h: 0.6, l: 1.35, y: 1.25, legs: { n: 3, reach: 0.75, knee: 0.4, r: 0.17 }, pipes: [6, 0.5, 0.09], plates: 5, head: 0.36 },
  dart: { w: 0.2, h: 0.2, l: 0.5, y: 0.95, legs: { n: 1, reach: 0.12, knee: 0.1, r: 0.08, raptor: true }, tail: { n: 4, len: 0.28, r: 0.09 }, pipes: [4, 0.3, 0.035], plates: 3, head: 0.17 },
  warder: { w: 0.46, h: 0.34, l: 0.75, y: 1.1, legs: { n: 2, reach: 0.65, knee: 0.45, r: 0.1, fan: 0.35 }, tail: { n: 2, len: 0.3, r: 0.13 }, pipes: [4, 0.4, 0.06], plates: 3, head: 0.22, mast: 1.7 },
  mender: { w: 0.7, h: 0.5, l: 0.7, y: 1.5, bell: true, tail: { n: 4, len: 0.36, r: 0.06, hang: true, chains: 5 }, pipes: [5, 0.45, 0.06] },
  shade: { w: 0.34, h: 0.22, l: 0.95, y: 0.72, legs: { n: 2, reach: 0.68, knee: 0.4, r: 0.075, fan: 0.4 }, tail: { n: 3, len: 0.42, r: 0.1 }, pipes: [2, 0.25, 0.04], plates: 5, head: 0.2 },
  brood: { w: 0.7, h: 0.55, l: 0.95, y: 1.25, legs: { n: 3, reach: 0.85, knee: 0.55, r: 0.13 }, sac: 0.95, pipes: [4, 0.4, 0.07], plates: 3, head: 0.3 },
  wisp: { w: 0.16, h: 0.15, l: 0.45, y: 0.5, wings: { n: 2, span: 0.95, chord: 0.34, mat: 'crystal' }, tail: { n: 3, len: 0.24, r: 0.06 }, pipes: [2, 0.2, 0.03], plates: 3, head: 0.14 },
  manta: { w: 0.6, h: 0.28, l: 1.3, y: 0.7, wings: { n: 1, span: 2.3, chord: 1.7, mat: 'chitin_mid' }, tail: { n: 4, len: 0.5, r: 0.12 }, pipes: [6, 0.4, 0.07], plates: 5, head: 0.32 },
  crusher: { w: 1.5, h: 1.15, l: 2.3, y: 2.7, legs: { n: 2, reach: 0.75, knee: 0.5, r: 0.45, fan: 0.25 }, tail: { n: 2, len: 0.7, r: 0.4 }, pipes: [9, 1.1, 0.16], plates: 5, head: 0.85 },
  hexer: { w: 0.42, h: 0.42, l: 0.45, y: 1.5, tail: { n: 3, len: 0.4, r: 0.055, hang: true, chains: 4 }, pipes: [6, 0.9, 0.05], plates: 2, spinRing: 0.95 },
  burrower: { w: 0.62, h: 0.6, l: 0.55, y: 0.65, tail: { n: 6, len: 0.72, r: 0.58 }, pipes: [3, 0.35, 0.07], plates: 2, head: 0.55, spinRing: 0.5 },
  cantor: { w: 1.7, h: 1.3, l: 3.0, y: 3.6, legs: { n: 3, reach: 2.4, knee: 1.7, r: 0.34 }, tail: { n: 3, len: 0.95, r: 0.7 }, pipes: [16, 3.4, 0.24], plates: 6, head: 0.95 },
  seraph: { w: 0.9, h: 0.8, l: 2.3, y: 2.2, wings: { n: 3, span: 4.4, chord: 1.5, mat: 'membrane' }, tail: { n: 5, len: 0.75, r: 0.4 }, pipes: [8, 1.3, 0.14], plates: 5, head: 0.6, spinRing: 1.7 },
};

type Piece = [THREE.BufferGeometry, string];
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function clean(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
  return q;
}
function ball(rx: number, ry: number, rz: number, x: number, y: number, z: number, seg = 14): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, seg, Math.max(6, seg - 4));
  g.scale(rx, ry, rz).translate(x, y, z);
  return clean(g);
}
/** Tapered limb between two points. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, seg = 8): THREE.BufferGeometry {
  _v.subVectors(b, a);
  const len = _v.length() || 0.01;
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 2);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, _v.normalize()));
  g.translate(a.x, a.y, a.z);
  return clean(g);
}
/** Overlapping shell plate: a slice of a flattened ellipsoid. */
function shell(rx: number, ry: number, rz: number, y: number, z: number, tilt: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  g.scale(rx, ry, rz).rotateX(tilt).translate(0, y, z);
  return clean(g);
}
function pipe(base: THREE.Vector3, dir: THREE.Vector3, h: number, r: number): Piece[] {
  const d = dir.clone().normalize();
  const tip = base.clone().addScaledVector(d, h);
  const neck = base.clone().addScaledVector(d, h * 0.82);
  return [[limb(base, neck, r, r * 0.92, 6), 'crystal'], [limb(neck, tip, r * 0.92, r * 0.08, 6), 'crystal_core']];
}

export function buildProxy(kind: EnemyKind): THREE.Object3D {
  const s = SPECS[kind];
  const root = new THREE.Group();
  root.name = `enemy_${kind}`;
  root.userData.evSpace = 'object';
  const world = new Map<THREE.Object3D, THREE.Vector3>([[root, new THREE.Vector3()]]);

  const part = (name: string, parent: THREE.Object3D, at: THREE.Vector3, pieces: Piece[], props: Record<string, unknown> = {}): THREE.Object3D => {
    const o = new THREE.Group();
    o.name = name;
    o.position.copy(at).sub(world.get(parent)!);
    world.set(o, at.clone());
    Object.assign(o.userData, props);
    const byMat = new Map<string, THREE.BufferGeometry[]>();
    for (const [g, m] of pieces) (byMat.get(m) ?? byMat.set(m, []).get(m)!).push(g);
    for (const [m, list] of byMat) {
      const g = mergeGeometries(list, false);
      if (!g) continue;
      g.translate(-at.x, -at.y, -at.z);
      bakeVertexMasks(g, { edgeGain: 2.5, groundAO: 0.1 });
      const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name: m }));
      mesh.name = `mesh_${m}`;
      o.add(mesh);
    }
    parent.add(o);
    return o;
  };
  const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

  // ── body
  const B: Piece[] = [];
  if (s.bell) {
    const g = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.58);
    g.scale(s.w, s.h, s.l).translate(0, s.y, 0);
    B.push([clean(g), 'membrane'], [ball(s.w * 0.34, s.h * 0.5, s.l * 0.34, 0, s.y + s.h * 0.1, 0), 'crystal_core']);
    const rim = new THREE.TorusGeometry(s.w * 0.97, 0.05, 8, 32);
    rim.rotateX(Math.PI / 2).translate(0, s.y - s.h * 0.22, 0);
    B.push([clean(rim), 'chitin_light']);
  } else {
    B.push([ball(s.w * 0.86, s.h * 0.86, s.l * 0.95, 0, s.y, 0, 20), 'chitin_mid']);
    const n = s.plates ?? 3;
    for (let i = 0; i < n; i++) {
      const f = n === 1 ? 0 : i / (n - 1);
      const z = THREE.MathUtils.lerp(s.l * 0.62, -s.l * 0.62, f);
      const k = 1 - 0.42 * Math.abs(f - 0.42) * 1.7;
      const rl = (s.l * 1.5) / n;
      B.push([shell(s.w * k * 1.04, s.h * k * 1.1, rl, s.y - s.h * 0.02 + i * 0.004, z, -0.16), 'chitin_dark']);
      const rim = new THREE.TorusGeometry(1, 0.035, 6, 22, Math.PI);
      rim.scale(s.w * k * 0.92, s.h * k * 1.03, s.w * 0.9).rotateX(-0.42).translate(0, s.y, z - rl * 0.45);
      B.push([clean(rim), 'chitin_light']);
    }
  }
  const [pn, ph, pr] = s.pipes ?? [0, 0, 0];
  for (let i = 0; i < pn; i++) {
    const row = Math.floor(i / 2), side = i % 2 ? -1 : 1, rows = Math.ceil(pn / 2);
    const f = rows <= 1 ? 0.5 : row / (rows - 1);
    const z = THREE.MathUtils.lerp(s.l * 0.35, -s.l * 0.75, f);
    const x = side * s.w * (0.5 - f * 0.18);
    const y = s.y + s.h * Math.sqrt(Math.max(0.1, 1 - (x / s.w) ** 2 - (z / s.l) ** 2 * 0.8)) * 0.8;
    B.push(...pipe(V(x, y, z), V(side * (0.42 - f * 0.12), 1, -0.12 - f * 0.4), ph * (0.45 + 0.55 * Math.sin((0.25 + f * 0.6) * Math.PI)), pr));
  }
  if (s.mast) {
    for (const side of [1, -1]) {
      const a = V(side * 0.12, s.y + s.h * 0.7, -0.15), b = V(side * 0.32, s.y + s.h + s.mast * 0.5, -0.32), c = V(side * 0.16, s.y + s.h + s.mast, -0.22);
      B.push([limb(a, b, 0.09, 0.075, 6), 'chitin_light'], [limb(b, c, 0.085, 0.015, 6), 'crystal']);
    }
  }
  if (s.sac) {
    B.push([ball(s.sac * 0.9, s.sac * 0.8, s.sac * 1.15, 0, s.y + 0.15, -s.l - s.sac * 0.55, 22), 'membrane']);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      B.push([ball(0.17, 0.15, 0.2, Math.sin(a) * s.sac * 0.5, s.y + 0.12 + Math.cos(a * 1.7) * s.sac * 0.4, -s.l - s.sac * 0.55 + Math.cos(a) * s.sac * 0.6, 8), i % 3 ? 'crystal_core' : 'flesh']);
    }
  }
  const body = part('body', root, V(0, s.y, 0), B);

  // ── head, eyes, mandibles
  if (s.head) {
    const r = s.head, z = s.l * 0.98, y = s.y - s.h * 0.12;
    const H: Piece[] = [
      [ball(r * 0.95, r * 0.7, r * 1.15, 0, y, z + r * 0.6), 'chitin_mid'], [shell(r * 1.12, r * 0.95, r * 1.2, y, z + r * 0.45, 0.2), 'chitin_dark'],
      [limb(V(r * 0.7, y + r * 0.5, z + r * 0.2), V(r * 1.1, y + r * 1.1, z - r * 0.6), r * 0.16, r * 0.02), 'chitin_light'],
      [limb(V(-r * 0.7, y + r * 0.5, z + r * 0.2), V(-r * 1.1, y + r * 1.1, z - r * 0.6), r * 0.16, r * 0.02), 'chitin_light'],
    ];
    for (const side of [1, -1]) for (let i = 0; i < 3; i++) H.push([ball(r * (0.17 - i * 0.03), r * (0.17 - i * 0.03), r * 0.14, side * r * (0.34 + i * 0.2), y + r * (0.32 + i * 0.12), z + r * (1.45 - i * 0.24), 8), 'eye']);
    const head = part('head', body, V(0, y, z - r * 0.2), H);
    for (const side of [1, -1]) {
      const a = V(side * r * 0.5, y - r * 0.3, z + r * 1.2), b = V(side * r * 0.95, y - r * 0.38, z + r * 1.9), c = V(side * r * 0.25, y - r * 0.42, z + r * 2.6);
      part(side > 0 ? 'jaw_L' : 'jaw_R', head, a, [[limb(a, b, r * 0.17, r * 0.13), 'chitin_dark'], [limb(b, c, r * 0.13, r * 0.015), 'chitin_light']], { motion: 'hinge', axis: 'Z', angle: side * 25 });
    }
  }

  // ── legs
  if (s.legs) {
    const L = s.legs;
    for (let i = 0; i < L.n; i++) for (const side of [1, -1]) {
      const f = L.n === 1 ? 0.45 : i / (L.n - 1);
      const hz = THREE.MathUtils.lerp(s.l * 0.52, -s.l * 0.52, f);
      const fan = (0.5 - f) * 2 * (L.fan ?? 0.5) * L.reach;
      const hip = V(side * s.w * 0.72, s.y - s.h * 0.2, hz);
      const knee = L.raptor ? V(side * s.w * 0.95, s.y * 0.6, hz + 0.3) : V(side * (s.w * 0.72 + L.reach * 0.55), s.y - s.h * 0.2 + L.knee, hz + fan * 0.45);
      const tip = L.raptor ? V(side * s.w * 0.95, 0, hz + 0.05) : V(side * (s.w * 0.72 + L.reach), 0, hz + fan);
      const n = `leg_${side > 0 ? 'L' : 'R'}${i + 1}`;
      const A = part(`${n}_a`, body, hip, [[ball(L.r * 1.25, L.r * 1.25, L.r * 1.25, hip.x, hip.y, hip.z, 10), 'chitin_mid'], [limb(hip, knee, L.r * 1.1, L.r * 0.85), 'chitin_dark'], [ball(L.r, L.r, L.r, knee.x, knee.y, knee.z, 10), 'chitin_light']]);
      const mid = knee.clone().lerp(tip, 0.62);
      const Bn = part(`${n}_b`, A, knee, [[limb(knee, mid, L.r * 0.9, L.r * 0.5), 'chitin_dark'], [limb(mid, tip, L.r * 0.52, L.r * 0.1), 'chitin_light']]);
      part(`${n}_tip`, Bn, tip, []);
    }
  }

  // ── tails / tendrils
  if (s.tail) {
    const T = s.tail, chains = T.chains ?? 1;
    for (let c = 0; c < chains; c++) {
      let par: THREE.Object3D = body;
      const a = (c / chains) * Math.PI * 2 + 0.4;
      let p = T.hang ? V(Math.sin(a) * s.w * 0.55, s.y - s.h * 0.25, Math.cos(a) * s.l * 0.55) : V(0, s.y, -s.l * 0.9);
      for (let i = 0; i < T.n; i++) {
        const f = i / T.n, big = kind === 'burrower' ? 1 - f * 0.45 : 1 - f * 0.75;
        const q = T.hang ? p.clone().add(V(Math.sin(a) * 0.02, -T.len, Math.cos(a) * 0.02)) : p.clone().add(V(0, kind === 'burrower' ? 0 : -T.len * 0.08, -T.len));
        const P: Piece[] = [[limb(p, q, T.r * big, T.r * big * 0.8, 12), T.hang ? 'flesh' : 'chitin_mid']];
        if (!T.hang) {
          P.push([shell(T.r * big * 1.12, T.r * big * 1.2, T.len * 0.75, p.y, (p.z + q.z) / 2, -0.12), 'chitin_dark']);
          for (const side of [1, -1]) P.push([limb(V(side * T.r * big * 0.9, p.y, p.z - T.len * 0.3), V(side * T.r * big * 1.8, p.y + T.r * 0.2, p.z - T.len * 0.9), T.r * big * 0.16, 0.004, 5), 'chitin_light']);
        } else P.push([ball(T.r * 1.3, T.r * 1.3, T.r * 1.3, p.x, p.y, p.z, 8), 'crystal']);
        if (i === T.n - 1) P.push(...pipe(q, q.clone().sub(p), T.len * 0.7, T.r * big * 0.5));
        par = part(chains > 1 ? `tail${c + 1}_${i + 1}` : `tail${i + 1}`, par, p, P);
        p = q;
      }
    }
  }

  // ── wings
  if (s.wings) {
    const W = s.wings;
    for (let i = 0; i < W.n; i++) for (const side of [1, -1]) {
      const f = W.n === 1 ? 0.35 : i / (W.n - 1);
      const r = V(side * s.w * 0.55, s.y + s.h * 0.35, THREE.MathUtils.lerp(s.l * 0.4, -s.l * 0.35, f));
      const span = W.span * (1 - 0.18 * i), sweep = (f - 0.25) * W.span * 0.55;
      const lead = V(r.x + side * span, r.y + span * 0.12, r.z - sweep), rear = V(r.x + side * span * 0.55, r.y, r.z - sweep - W.chord), root2 = V(r.x, r.y, r.z - W.chord * 0.75);
      const q = new THREE.BufferGeometry();
      const pts = [r, lead, rear, r, rear, root2];
      const flip = side < 0 ? [0, 2, 1, 3, 5, 4] : [0, 1, 2, 3, 4, 5];
      const pos: number[] = [];
      for (const t of [0.02, -0.02]) for (const k of flip) { const e = t > 0 ? k : flip[flip.length - 1 - flip.indexOf(k)]; const v = pts[e]; pos.push(v.x, v.y + t, v.z); }
      q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      q.computeVertexNormals();
      part(`wing_${side > 0 ? 'L' : 'R'}${i + 1}`, body, r, [
        [q, W.mat], [limb(r, lead, s.w * 0.16, 0.015), 'chitin_dark'], [limb(r, rear, s.w * 0.1, 0.012), 'chitin_dark'],
      ], { motion: 'flap', axis: 'Y', angle: side * (kind === 'manta' ? 20 : 34) });
    }
  }
  if (s.spinRing) {
    const R = s.spinRing, P: Piece[] = [];
    const worm = kind === 'burrower';
    const c = worm ? V(0, s.y - s.h * 0.12, s.l + (s.head ?? 0) * 1.7) : V(0, s.y + (kind === 'seraph' ? s.h + 1.1 : 0.05), kind === 'seraph' ? 0.6 : 0);
    const n = worm ? 7 : 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const e = worm ? V(Math.sin(a) * R * 0.75, c.y + Math.cos(a) * R * 0.75, c.z) : V(c.x + Math.sin(a) * R, c.y, c.z + Math.cos(a) * R);
      const d = worm ? V(-Math.sin(a) * 0.5, -Math.cos(a) * 0.5, 1) : V(Math.sin(a) * 0.5, i % 2 ? 0.6 : -0.6, Math.cos(a) * 0.5);
      if (worm) P.push([limb(e, e.clone().addScaledVector(d, R), 0.11, 0.01, 6), 'chitin_light']);
      else P.push(...pipe(e, d, R * 0.32, R * 0.07));
    }
    const t = new THREE.TorusGeometry(worm ? R * 0.75 : R, R * 0.05, 8, 36);
    if (!worm) t.rotateX(Math.PI / 2);
    t.translate(c.x, c.y, c.z);
    P.push([clean(t), 'chitin_light']);
    part('spin_ring', body, c, P, { axis: worm ? 'Y' : 'Z', speed: worm ? 7 : 1.4 });
  }
  const top = s.y + s.h * (s.bell ? -0.9 : 1.15);
  const n = kind === 'cantor' ? 3 : kind === 'crusher' || kind === 'seraph' ? 2 : 1;
  for (let i = 0; i < n; i++) part(i ? `core_anchor00${i}` : 'core_anchor', body, V(0, top + 0.3, s.l * 0.1 - (i - (n - 1) / 2) * 1.1), []);
  part('hit_center', body, V(0, s.y, 0), []);
  part('fx_main', body, V(0, s.y + s.h + (s.mast ?? 0.2), s.mast ? -0.22 : 0), []);
  return root;
}
