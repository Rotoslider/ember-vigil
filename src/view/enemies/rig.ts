/**
 * Rig parsing: a loaded `enemy_<kind>` object → a flat, topologically sorted list of nodes with roles, rest
 * transforms and motion props, plus the metrics the animator needs (leg chains, tail depths, bounds, anchors).
 */
import * as THREE from 'three';
import type { EnemyKind } from '../../core/types';

export type NodeRole = 'static' | 'body' | 'head' | 'jaw' | 'tail' | 'legA' | 'legB' | 'tip' | 'wing' | 'spin' | 'slide' | 'hinge' | 'sway';

export interface RigNode {
  name: string;
  role: NodeRole;
  /** Index of the parent node, −1 = the unit's root. */
  parent: number;
  /** Rest position in the parent. */
  px: number; py: number; pz: number;
  /** Rest rotation × scale (3×3, column major), and whether it is the identity. */
  rest: Float64Array;
  identity: boolean;
  /** Motion axis (three.js space) and amount: rad for hinges/flaps, metres for slides, rad/s for spins. */
  ax: number; ay: number; az: number;
  amount: number;
  /** Position in a chain (tails: 0 = first segment; wings: pair index). */
  depth: number;
  /** Rest position in the model's root space. */
  rx: number; ry: number; rz: number;
  /** Tail chains that hang down swing instead of yawing. */
  hanging: boolean;
  /** −1 right, +1 left, 0 centre. */
  side: number;
  meshes: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
}

export interface RigLeg {
  a: number; b: number; tip: number;
  /** Node the hip hangs from. */
  parent: number;
  side: number;
  /** 0 = front pair. */
  pair: number;
  /** Hip in parent space, segment lengths. */
  hx: number; hy: number; hz: number;
  l1: number; l2: number;
  /** Rest foot position in model root space. */
  footX: number; footY: number; footZ: number;
  /** Rest hip height above the foot. */
  hipH: number;
  /** Rest frames (rows) of both segments in parent space: inverse bases that map rest directions to axes. */
  invA: Float64Array; invB: Float64Array;
  /** Rest pole: knee direction perpendicular to hip→foot, and the hip→foot heading in xz. */
  poleX: number; poleY: number; poleZ: number; dirYaw: number;
}

export interface Rig {
  kind: EnemyKind;
  placeholder: boolean;
  nodes: RigNode[];
  body: number;
  head: number;
  legs: RigLeg[];
  pairs: number;
  /** Node index per anchor. */
  hitCenter: number;
  fxMain: number;
  coreAnchors: number[];
  /** Model bounds (rest pose, root space). */
  bounds: THREE.Box3;
  height: number;
  length: number;
  width: number;
  /** Mean leg length (l1 + l2), 0 without legs. */
  legLen: number;
  /** Longest foot travel relative to the body during one stance that the legs can reach. */
  travel: number;
  /** Smallest fore-aft distance between neighbouring feet of one side: a longer stance would make them cross. */
  footGap: number;
  tailCount: number;
  wingPairs: number;
}

const _m = new THREE.Matrix4();
const _box = new THREE.Box3();

/** Blender-local axis letter → three.js axis (Z-up → Y-up: X→X, Y→−Z, Z→Y). */
function axisOf(letter: unknown, out: { ax: number; ay: number; az: number }): void {
  const s = String(letter ?? 'X').toUpperCase();
  const neg = s.startsWith('-') ? -1 : 1;
  const c = s.replace(/[^XYZ]/g, '')[0] ?? 'X';
  out.ax = c === 'X' ? neg : 0;
  out.ay = c === 'Z' ? neg : 0;
  out.az = c === 'Y' ? -neg : 0;
}

function num(v: unknown, d: number): number {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== null ? n : d;
}

function sideOf(name: string): number {
  const m = /_([LR])\d*(_|$|\d)/.exec(name);
  return m ? (m[1] === 'L' ? 1 : -1) : 0;
}

function classify(node: RigNode, props: Record<string, unknown>): void {
  const n = node.name;
  node.side = sideOf(n);
  axisOf(props.axis, node);
  const deg = Math.PI / 180;
  if (/^leg_[LR]\d+_a/.test(n)) node.role = 'legA';
  else if (/^leg_[LR]\d+_b/.test(n)) node.role = 'legB';
  else if (/^leg_[LR]\d+_tip/.test(n)) node.role = 'tip';
  else if (/^body/.test(n)) node.role = 'body';
  else if (/^head/.test(n)) node.role = 'head';
  else if (/^jaw/.test(n)) {
    node.role = 'jaw';
    node.amount = num(props.angle, 25) * deg;
  } else if (/^(tail|abdomen|tendril)/.test(n)) node.role = 'tail';
  else if (/^wing/.test(n) || props.motion === 'flap') {
    node.role = 'wing';
    if (props.axis === undefined) { node.ax = 0; node.ay = 0; node.az = -1; }
    const a = num(props.angle, 40) * deg;
    // the sign convention (left +, right −) may be missing in the props: symmetric angles get mirrored here
    node.amount = node.side < 0 ? -Math.abs(a) : Math.abs(a);
    node.depth = Math.max(0, num(/(\d+)\D*$/.exec(n)?.[1], 1) - 1);
  } else if (/^spin/.test(n) || props.motion === 'spin') {
    node.role = 'spin';
    if (props.axis === undefined) { node.ax = 0; node.ay = 1; node.az = 0; }
    node.amount = num(props.speed, 1.5);
  } else if (props.motion === 'slide') {
    node.role = 'slide';
    node.amount = num(props.dist, 0.1);
  } else if (props.motion === 'hinge') {
    node.role = 'hinge';
    node.amount = num(props.angle, 20) * deg;
  } else if (/^anim/.test(n)) {
    node.role = 'sway';
    node.amount = num(props.angle, 7) * deg;
  }
}

/** Orthonormal rows (dir, n × dir, n): maps a segment's rest direction and bend normal onto the axes. */
function inverseBasis(dx: number, dy: number, dz: number, nx: number, ny: number, nz: number): Float64Array {
  const cx = ny * dz - nz * dy, cy = nz * dx - nx * dz, cz = nx * dy - ny * dx;
  return Float64Array.of(dx, dy, dz, cx, cy, cz, nx, ny, nz);
}

export function parseRig(kind: EnemyKind, root: THREE.Object3D, placeholder: boolean): Rig {
  const nodes: RigNode[] = [];
  const index = new Map<THREE.Object3D, number>();
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const bounds = new THREE.Box3();

  const addMesh = (at: number, mesh: THREE.Mesh, bake: THREE.Matrix4 | null): void => {
    let geometry = mesh.geometry;
    if (bake) { geometry = geometry.clone(); geometry.applyMatrix4(bake); }
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    nodes[at].meshes.push({ geometry, material: mats[0] });
  };

  const visit = (o: THREE.Object3D, parent: number, isRoot: boolean): void => {
    if ((o as THREE.Sprite).isSprite || (o as THREE.Light).isLight) return;
    const mesh = o as THREE.Mesh;
    let at = parent;
    const props = o.userData as Record<string, unknown>;
    if (!isRoot) {
      o.updateMatrix();
      const e = o.matrix.elements;
      const identity = Math.abs(e[0] - 1) + Math.abs(e[5] - 1) + Math.abs(e[10] - 1) + Math.abs(e[1]) + Math.abs(e[2]) + Math.abs(e[4]) < 1e-5;
      const unmoved = identity && Math.abs(e[12]) + Math.abs(e[13]) + Math.abs(e[14]) < 1e-6;
      // GLTFLoader splits a multi-material part into child meshes: fold those (and other inert leaves) into the part
      const inert = mesh.isMesh && o.children.length === 0 && props.motion === undefined && props.speed === undefined;
      if (inert && parent >= 0 && (unmoved || !/^(leg_|wing|spin|tail|head|jaw|anim|abdomen|tendril)/.test(o.name))) {
        addMesh(parent, mesh, unmoved ? null : o.matrix);
        return;
      }
      _m.multiplyMatrices(inv, o.matrixWorld);
      const node: RigNode = {
        name: o.name, role: 'static', parent,
        px: e[12], py: e[13], pz: e[14],
        rest: Float64Array.of(e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]),
        identity, ax: 1, ay: 0, az: 0, amount: 0, depth: 0,
        rx: _m.elements[12], ry: _m.elements[13], rz: _m.elements[14],
        hanging: false, side: 0, meshes: [],
      };
      classify(node, props);
      at = nodes.length;
      nodes.push(node);
      index.set(o, at);
      if (mesh.isMesh) addMesh(at, mesh, null);
    } else if (mesh.isMesh) {
      at = nodes.length;
      nodes.push({ name: 'root', role: 'static', parent: -1, px: 0, py: 0, pz: 0, rest: Float64Array.of(1, 0, 0, 0, 1, 0, 0, 0, 1), identity: true, ax: 1, ay: 0, az: 0, amount: 0, depth: 0, rx: 0, ry: 0, rz: 0, hanging: false, side: 0, meshes: [] });
      addMesh(at, mesh, null);
    }
    for (const c of o.children) visit(c, at, false);
  };
  // the GLB scene may wrap the model's own root empty
  let top = root;
  if (root.children.length === 1 && !(root.children[0] as THREE.Mesh).isMesh && /^enemy_/.test(root.children[0].name)) top = root.children[0];
  visit(top, -1, true);

  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    _m.multiplyMatrices(inv, m.matrixWorld);
    bounds.union(_box.copy(m.geometry.boundingBox!).applyMatrix4(_m));
  });
  if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));

  const find = (re: RegExp): number => nodes.findIndex((n) => re.test(n.name));
  // tails: depth along the chain, hanging if the segment's rest direction is mostly vertical
  let tailCount = 0;
  let wingPairs = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.role === 'wing') wingPairs = Math.max(wingPairs, n.depth + 1);
    if (n.role !== 'tail') continue;
    tailCount++;
    const p = n.parent >= 0 ? nodes[n.parent] : null;
    n.depth = p && p.role === 'tail' ? p.depth + 1 : 0;
    let dx = 0, dy = 0, dz = 0;
    const child = nodes.find((c) => c.parent === i && c.role === 'tail');
    if (child) { dx = child.px; dy = child.py; dz = child.pz; } else if (n.meshes.length) {
      const g = n.meshes[0].geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(new THREE.Vector3());
      dx = c.x; dy = c.y; dz = c.z;
    }
    n.hanging = dy < -0.75 * Math.hypot(dx, dz);
  }

  // legs
  const legs: RigLeg[] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (nodes[i].role !== 'legA') continue;
    const a = nodes[i];
    const bi = nodes.findIndex((n) => n.role === 'legB' && n.parent === i);
    const ti = bi < 0 ? -1 : nodes.findIndex((n) => n.role === 'tip' && n.parent === bi);
    if (bi < 0 || ti < 0) { a.role = 'static'; continue; }
    const b = nodes[bi], t = nodes[ti];
    const p = a.parent >= 0 ? nodes[a.parent] : null;
    const kx = b.rx - a.rx, ky = b.ry - a.ry, kz = b.rz - a.rz;
    const sx = t.rx - b.rx, sy = t.ry - b.ry, sz = t.rz - b.rz;
    const l1 = Math.hypot(kx, ky, kz), l2 = Math.hypot(sx, sy, sz);
    let nx = ky * sz - kz * sy, ny = kz * sx - kx * sz, nz = kx * sy - ky * sx;
    let nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-4) { nx = 1; ny = 0; nz = 0; nl = 1; }
    nx /= nl; ny /= nl; nz /= nl;
    const fx = t.rx - a.rx, fy = t.ry - a.ry, fz = t.rz - a.rz;
    const fl = Math.hypot(fx, fy, fz) || 1;
    const along = (kx * fx + ky * fy + kz * fz) / (fl * fl);
    let qx = kx - fx * along, qy = ky - fy * along, qz = kz - fz * along;
    const ql = Math.hypot(qx, qy, qz) || 1;
    qx /= ql; qy /= ql; qz /= ql;
    const id = /^leg_[LR](\d+)/.exec(a.name);
    legs.push({
      a: i, b: bi, tip: ti, parent: a.parent, side: a.side || 1, pair: Math.max(0, Number(id?.[1] ?? 1) - 1),
      hx: a.rx - (p?.rx ?? 0), hy: a.ry - (p?.ry ?? 0), hz: a.rz - (p?.rz ?? 0), l1, l2,
      footX: t.rx, footY: t.ry, footZ: t.rz, hipH: a.ry - t.ry,
      invA: inverseBasis(kx / l1, ky / l1, kz / l1, nx, ny, nz), invB: inverseBasis(sx / l2, sy / l2, sz / l2, nx, ny, nz),
      poleX: qx, poleY: qy, poleZ: qz, dirYaw: Math.atan2(fx, fz),
    });
  }
  let legLen = 0;
  let travel = Infinity;
  let pairs = 0;
  for (const L of legs) {
    legLen += (L.l1 + L.l2) / legs.length;
    pairs = Math.max(pairs, L.pair + 1);
    // reach on the ground from under the hip, minus what the splayed stance already uses
    const r = Math.sqrt(Math.max(0.01, ((L.l1 + L.l2) * 0.97) ** 2 - (L.hipH * 0.96) ** 2));
    const hip = nodes[L.a];
    const lat = L.footX - hip.rx, fore = L.footZ - hip.rz;
    const half = Math.sqrt(Math.max(0.0025, r * r - lat * lat)) - Math.abs(fore);
    travel = Math.min(travel, Math.max(0.12 * (L.l1 + L.l2), half) * 2);
  }
  if (!legs.length) travel = 1;
  travel = Math.min(Math.max(travel * 0.92, legLen * 0.28), Math.max(0.2, legLen * 0.72));

  let footGap = Infinity;
  for (const L of legs) for (const M of legs) if (M.side === L.side && M.pair === L.pair + 1) footGap = Math.min(footGap, L.footZ - M.footZ);

  const size = bounds.getSize(new THREE.Vector3());
  return {
    kind, placeholder, nodes, legs, pairs,
    body: Math.max(0, find(/^body/)), head: find(/^head/),
    hitCenter: find(/^hit_center/), fxMain: find(/^fx_main/),
    coreAnchors: nodes.map((n, i) => ({ n, i })).filter((q) => /^core_anchor/.test(q.n.name)).sort((p, q) => (p.n.name < q.n.name ? -1 : 1)).map((q) => q.i),
    bounds, height: size.y, length: size.z, width: size.x, legLen, travel, footGap, tailCount, wingPairs,
  };
}
