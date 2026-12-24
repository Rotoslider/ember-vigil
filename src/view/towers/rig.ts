/**
 * Rig parser: turns a tower GLB (docs/ASSET_SPEC.md "Towers") into a `RigModel` — a flat bone list, the meshes that hang
 * on each bone, and the bones' roles (yaw, pitch, barrels, muzzles, spins, glows, anims, fx anchors). Done once per model.
 */
import * as THREE from 'three';
import type { TowerKind } from '../../core/types';

const ROLE = /^(yaw|pitch|barrel|muzzle|spin|glow|fx_|anim_)/;
/** Blender local axes → three (Z-up to Y-up export). */
const AXES: Record<string, THREE.Vector3> = {
  X: new THREE.Vector3(1, 0, 0), Y: new THREE.Vector3(0, 0, -1), Z: new THREE.Vector3(0, 1, 0),
};

export interface Bone {
  name: string;
  parent: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: THREE.Vector3;
}

export interface RigPart {
  bone: number;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Never moves relative to the tower root. */
  fixed: boolean;
  /** Index into `glows`, or −1 for body parts. */
  glow: number;
}

export interface SpinDef { bone: number; axis: THREE.Vector3; speed: number }
export interface AnimDef { bone: number; name: string; slide: boolean; axis: THREE.Vector3; amount: number }
export type GlowRole = 'main' | 'warn' | 'heat';
export interface GlowDef { bone: number; name: string; role: GlowRole }

export interface RigModel {
  kind: TowerKind;
  mark: number;
  name: string;
  /** True when a procedural stand-in is used because the GLB does not exist yet. */
  standin: boolean;
  bones: Bone[];
  parts: RigPart[];
  yaw: number;
  pitch: number;
  barrels: number[];
  muzzles: number[];
  spins: SpinDef[];
  anims: AnimDef[];
  glows: GlowDef[];
  ejects: number[];
  vents: number[];
  fxMain: number;
  /** Bone name → index, for anchors. */
  byName: Map<string, number>;
  height: number;
  /** Rest pose merged into one geometry (position, normal, aTop = 1 for everything below `yaw`). */
  holo: THREE.BufferGeometry;
}

const suffix = (n: string): number => { const m = /(\d+)$/.exec(n); return m ? Number(m[1]) : 0; };

function isIdentity(o: THREE.Object3D): boolean {
  return o.position.lengthSq() < 1e-10 && Math.abs(o.quaternion.w) > 0.999999 && Math.abs(o.scale.x - 1) + Math.abs(o.scale.y - 1) + Math.abs(o.scale.z - 1) < 1e-5;
}

/** GLTFLoader turns a multi-material mesh node into a Group with one child mesh per primitive: those are not rig nodes. */
function isPrimitive(o: THREE.Object3D): boolean {
  const p = o.parent as (THREE.Object3D & { isGroup?: boolean }) | null;
  if (!(o as THREE.Mesh).isMesh || !p?.isGroup || !isIdentity(o)) return false;
  return !ROLE.test(o.name) || (p.name.length > 0 && o.name.startsWith(p.name));
}

export function parseRig(root: THREE.Object3D, kind: TowerKind, mark: number, standin: boolean): RigModel {
  const bones: Bone[] = [];
  const parts: RigPart[] = [];
  const glows: GlowDef[] = [];
  const spins: SpinDef[] = [];
  const anims: AnimDef[] = [];
  const barrels: number[] = [], muzzles: number[] = [], ejects: number[] = [], vents: number[] = [];
  const byName = new Map<string, number>();
  let yaw = -1, pitch = -1, fxMain = -1;

  const walk = (o: THREE.Object3D, parent: number, moving: boolean, glow: number): void => {
    if ((o as unknown as THREE.Sprite).isSprite) return;
    let bone = parent;
    if (parent < 0 || !isPrimitive(o)) {
      bone = bones.length;
      const top = parent < 0;
      bones.push({
        name: o.name, parent,
        pos: top ? new THREE.Vector3() : o.position.clone(),
        quat: top ? new THREE.Quaternion() : o.quaternion.clone(),
        scale: top ? new THREE.Vector3(1, 1, 1) : o.scale.clone(),
      });
      const n = o.name;
      const ud = o.userData as { axis?: string; speed?: number; motion?: string; dist?: number; angle?: number };
      if (n && !byName.has(n)) byName.set(n, bone);
      if (/^yaw/.test(n) && yaw < 0) { yaw = bone; moving = true; }
      else if (/^pitch/.test(n) && pitch < 0) { pitch = bone; moving = true; }
      else if (/^barrel/.test(n)) { barrels.push(bone); moving = true; }
      else if (/^muzzle/.test(n)) muzzles.push(bone);
      else if (/^spin/.test(n)) { spins.push({ bone, axis: AXES[ud.axis ?? 'Z'] ?? AXES.Z, speed: ud.speed ?? 1 }); moving = true; }
      else if (/^anim_/.test(n)) {
        const slide = ud.motion !== 'hinge';
        anims.push({ bone, name: n, slide, axis: AXES[ud.axis ?? 'Z'] ?? AXES.Z, amount: slide ? ud.dist ?? 0.3 : THREE.MathUtils.degToRad(ud.angle ?? 30) });
        moving = true;
      } else if (/^fx_main/.test(n) && fxMain < 0) fxMain = bone;
      else if (/^fx_eject/.test(n)) ejects.push(bone);
      else if (/^fx_(vent|exhaust|steam)/.test(n)) vents.push(bone);
      if (/^glow/.test(n)) {
        glow = glows.length;
        glows.push({ bone, name: n, role: /warn|status/.test(n) ? 'warn' : /heat|throat|pilot|barrel/.test(n) ? 'heat' : 'main' });
      }
    }
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      parts.push({ bone, geometry: mesh.geometry, material: mats[0], fixed: !moving, glow });
    }
    for (const c of o.children) walk(c, bone, moving, glow);
  };
  walk(root, -1, false, -1);

  const order = (a: number, b: number): number => suffix(bones[a].name) - suffix(bones[b].name) || a - b;
  barrels.sort(order); muzzles.sort(order); ejects.sort(order); vents.sort(order);

  const { geometry: holo, height } = mergeRest(bones, parts, yaw);
  return { kind, mark, name: root.name, standin, bones, parts, yaw, pitch, barrels, muzzles, spins, anims, glows, ejects, vents, fxMain, byName, height, holo };
}

/** Bones for one tower: plain Object3Ds (kept out of the scene), index-aligned with `model.bones`. */
export function makeSkeleton(model: RigModel): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (const b of model.bones) {
    const o = new THREE.Object3D();
    o.position.copy(b.pos); o.quaternion.copy(b.quat); o.scale.copy(b.scale);
    if (b.parent >= 0) out[b.parent].add(o);
    out.push(o);
  }
  return out;
}

/** One position + normal geometry from several meshes of the same bone (shadow casters need no materials). */
export function mergeLocal(geos: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const g of geos) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  const v = new THREE.Vector3();
  let o = 0, k = 0;
  for (const g of geos) {
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).toArray(pos, (o + i) * 3);
      if (N) v.fromBufferAttribute(N, i).toArray(nor, (o + i) * 3);
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.getX(i) + o;
    else for (let i = 0; i < P.count; i++) idx[k++] = i + o;
    o += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function mergeRest(bones: Bone[], parts: RigPart[], yaw: number): { geometry: THREE.BufferGeometry; height: number } {
  const world: THREE.Matrix4[] = [];
  const top: boolean[] = [];
  bones.forEach((b, i) => {
    const m = new THREE.Matrix4().compose(b.pos, b.quat, b.scale);
    if (b.parent >= 0) m.premultiply(world[b.parent]);
    world.push(m);
    top.push(i === yaw || (b.parent >= 0 && top[b.parent]));
  });
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.geometry.attributes.position.count; ni += p.geometry.index ? p.geometry.index.count : p.geometry.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), tp = new Float32Array(nv), idx = new Uint32Array(ni);
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  let o = 0, k = 0, height = 0;
  for (const p of parts) {
    const g = p.geometry, m = world[p.bone], P = g.attributes.position, N = g.attributes.normal;
    nm.getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m).toArray(pos, (o + i) * 3);
      if (v.y > height) height = v.y;
      if (N) v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(nor, (o + i) * 3);
      tp[o + i] = top[p.bone] ? 1 : 0;
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.getX(i) + o;
    else for (let i = 0; i < P.count; i++) idx[k++] = i + o;
    o += P.count;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geometry.setAttribute('aTop', new THREE.BufferAttribute(tp, 1));
  geometry.setIndex(new THREE.BufferAttribute(idx, 1));
  return { geometry, height };
}
