/**
 * Drawing many static instances for the price of what the camera can resolve.
 *
 * - `CoverField`: ground cover by the hundred thousand. Split into square chunks, each one InstancedMesh that three
 *   culls against the view. Far chunks use coarser blades and draw only the first part of their (shuffled) instances;
 *   the vertex shader shrinks instances away as they near that cut and widens the rest, so nothing pops.
 * - `PropField`: thousands of props. Whenever the camera moves, instances are culled one by one and packed into one
 *   InstancedMesh per level of detail; a second, coarser set holds the shadow casters around the view.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYERS } from '../../core/engine';
import { materialTwin, mergeComposites, type PartSpin } from '../../materials';
import { castWithLod, lodView, requestLods, viewDistance, type LodSet } from '../../render';

/** Ground-cover density: everything up to `full` metres, then falling with distance to `min`. */
export interface CoverFalloff { full: number; min: number }

/** Same curve as COVER_DENSITY_GLSL. */
function density(d: number, f: CoverFalloff): number {
  return d <= f.full ? 1 : Math.max(f.min, Math.pow(f.full / d, 1.35));
}
/** `coverDensity(distance)`; uCoverLod = full distance, min density. */
export const COVER_DENSITY_GLSL = /* glsl */ `
uniform vec2 uCoverLod;
attribute float aRank;
float coverDensity(float d) { return d <= uCoverLod.x ? 1.0 : max(uCoverLod.y, pow(uCoverLod.x / d, 1.35)); }
`;

/** Side of a chunk, metres: small for dense cover, larger where a chunk would hold only a handful. */
const chunkSize = (count: number): number => (count > 60000 ? 52 : 68);
/** A coarser cover mesh takes over when a pixel covers this many metres. */
const COVER_LOD_AT = [0.012, 0.042];

interface Chunk { mesh: THREE.InstancedMesh; total: number; x: number; y: number; z: number; r: number }

export class CoverField {
  private chunks: Chunk[] = [];

  constructor(
    private parent: THREE.Group, name: string, private geos: THREE.BufferGeometry[], material: THREE.Material,
    matrices: Float32Array, colors: Float32Array, count: number, private falloff: CoverFalloff, reach: number,
  ) {
    const cells = new Map<string, number[]>();
    const CHUNK = chunkSize(count);
    for (let i = 0; i < count; i++) {
      const key = `${Math.floor(matrices[i * 16 + 12] / CHUNK)},${Math.floor(matrices[i * 16 + 14] / CHUNK)}`;
      const list = cells.get(key);
      if (list) list.push(i); else cells.set(key, [i]);
    }
    for (const list of cells.values()) {
      const n = list.length;
      const m = new Float32Array(n * 16), c = new Float32Array(n * 3), rank = new Float32Array(n);
      const box = new THREE.Box3();
      const p = new THREE.Vector3();
      for (let k = 0; k < n; k++) {
        const i = list[k];
        m.set(matrices.subarray(i * 16, i * 16 + 16), k * 16);
        c.set(colors.subarray(i * 3, i * 3 + 3), k * 3);
        rank[k] = (k + 0.5) / n;
        box.expandByPoint(p.set(m[k * 16 + 12], m[k * 16 + 13], m[k * 16 + 14]));
      }
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      sphere.radius += reach;
      const rankAttr = new THREE.InstancedBufferAttribute(rank, 1);
      const wrap = geos.map((g) => {
        const w = new THREE.BufferGeometry();
        w.index = g.index;
        for (const a of Object.keys(g.attributes)) w.setAttribute(a, g.attributes[a]);
        w.setAttribute('aRank', rankAttr);
        w.boundingSphere = sphere;
        return w;
      });
      const mesh = new THREE.InstancedMesh(wrap[0], material, n);
      mesh.name = name;
      mesh.instanceMatrix = new THREE.InstancedBufferAttribute(m, 16);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(c, 3);
      mesh.boundingSphere = sphere;
      mesh.userData.lods = wrap;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      this.chunks.push({ mesh, total: n, x: sphere.center.x, y: sphere.center.y, z: sphere.center.z, r: sphere.radius });
    }
  }

  update(): void {
    for (let i = 0; i < this.chunks.length; i++) {
      const c = this.chunks[i];
      const d = Math.max(0, viewDistance(c.x, c.y, c.z) - c.r);
      const px = d * lodView.metresPerPixel;
      const lods = c.mesh.userData.lods as THREE.BufferGeometry[];
      const level = px > COVER_LOD_AT[1] ? 2 : px > COVER_LOD_AT[0] ? 1 : 0;
      c.mesh.geometry = lods[Math.min(level, lods.length - 1)];
      c.mesh.count = Math.max(1, Math.ceil(c.total * density(d, this.falloff)));
    }
  }

  dispose(): void {
    for (const c of this.chunks) {
      this.parent.remove(c.mesh);
      c.mesh.dispose();
      for (const g of c.mesh.userData.lods as THREE.BufferGeometry[]) g.dispose();
    }
    for (const g of this.geos) g.dispose();
    this.chunks = [];
  }
}

// ───────────────────────────────────────────────────────────── props

/** Surface deviation allowed for simplified props of about metre size, metres. */
const PROP_LODS = [0.03, 0.1, 0.25];
/** Sets drawn at once per part: full detail, first level, second level. */
const BANDS = 3;

interface PropPart {
  lods: LodSet;
  meshes: THREE.InstancedMesh[];
}

export interface PropPartSource { geometry: THREE.BufferGeometry; material: THREE.Material; spin?: PartSpin }

const _frustum = new THREE.Frustum();
const _m = new THREE.Matrix4();

/** All instances of one prop variant. */
export class PropField {
  private parts: PropPart[] = [];
  private owned: THREE.BufferGeometry[] = [];
  /** One caster for all parts of the model. */
  private shadow: THREE.InstancedMesh | null = null;
  private n: number;
  private x: Float32Array; private y: Float32Array; private z: Float32Array; private r: Float32Array; private scale: Float32Array;
  private matrices: Float32Array;
  private colors: Float32Array;
  /** Distance of the nearest caster in units of its scale. */
  private nearCaster = 0;

  constructor(private parent: THREE.Group, name: string, sources: PropPartSource[], list: THREE.Matrix4[], colors: Float32Array, private radius: number, private center: THREE.Vector3, castShadow: boolean) {
    const n = this.n = list.length;
    this.matrices = new Float32Array(n * 16);
    this.colors = colors;
    this.x = new Float32Array(n); this.y = new Float32Array(n); this.z = new Float32Array(n); this.r = new Float32Array(n); this.scale = new Float32Array(n);
    const p = new THREE.Vector3();
    list.forEach((m, i) => {
      m.toArray(this.matrices, i * 16);
      p.copy(this.center).applyMatrix4(m);
      this.scale[i] = m.getMaxScaleOnAxis();
      this.x[i] = p.x; this.y[i] = p.y; this.z[i] = p.z; this.r[i] = this.radius * this.scale[i];
    });
    // many palette materials, one draw per level of detail
    const joined = mergeComposites(sources);
    for (const src of joined.parts) {
      const joint = 'composite' in src;
      if (joint) this.owned.push(src.geometry);
      const material = materialTwin(src.material, 'tinted');
      const make = (suffix: string): THREE.InstancedMesh => {
        const g = new THREE.BufferGeometry();
        g.index = src.geometry.index;
        for (const a of Object.keys(src.geometry.attributes)) g.setAttribute(a, src.geometry.attributes[a]);
        g.boundingSphere = src.geometry.boundingSphere;
        const im = new THREE.InstancedMesh(g, material, n);
        im.name = `${name}${suffix}`;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        im.instanceColor.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.visible = false;
        im.frustumCulled = false;
        im.matrixAutoUpdate = false;
        im.castShadow = false;
        im.receiveShadow = true;
        parent.add(im);
        return im;
      };
      const part: PropPart = { lods: requestLods(src.geometry, PROP_LODS, { colorWeight: 0.4, extraAttribute: 'aFx', vanish: joined.parts.length > 1, groupAttribute: joint ? 'aEvMat' : undefined }), meshes: [] };
      for (let b = 0; b < BANDS; b++) part.meshes.push(make(`_lod${b}`));
      this.parts.push(part);
    }
    if (castShadow) this.shadow = this.makeCaster(name, sources, n);
  }

  private makeCaster(name: string, sources: PropPartSource[], n: number): THREE.InstancedMesh | null {
    const solid = sources.filter((s) => !s.material.transparent);
    const flat = solid.map((s) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', s.geometry.getAttribute('position').clone());
      if (s.geometry.index) g.setIndex(s.geometry.index);
      return g;
    });
    const geo = flat.length > 1 ? mergeGeometries(flat.some((g) => !g.index) ? flat.map((g) => (g.index ? g.toNonIndexed() : g)) : flat) : flat[0];
    if (!geo) return null;
    geo.computeBoundingSphere();
    const lods = requestLods(geo, PROP_LODS, { shadow: true });
    const side = solid.some((s) => s.material.side === THREE.DoubleSide) ? THREE.DoubleSide : THREE.FrontSide;
    const im = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ side }), n);
    im.name = `${name}_shadow`;
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.count = 0;
    im.visible = false;
    im.frustumCulled = false;
    im.matrixAutoUpdate = false;
    im.castShadow = true;
    im.layers.set(LAYERS.SHADOW_ONLY);
    castWithLod(im, lods, () => this.nearCaster, PROP_LODS[1]);
    this.parent.add(im);
    return im;
  }

  /** Pack the visible instances. `casterReach`: casters farther than this outside the view are dropped. */
  cull(frustum: THREE.Frustum, casterReach: number, maxShadowDistance: number): void {
    const n = this.n, P = this.parts, planes = frustum.planes;
    const mpp = lodView.metresPerPixel;
    const counts = [0, 0, 0];
    let casters = 0, near = Infinity;
    for (let i = 0; i < n; i++) {
      let out = -Infinity;
      for (let k = 0; k < 5; k++) { // near plane excluded: it is index 5
        const pl = planes[k];
        out = Math.max(out, -(pl.normal.x * this.x[i] + pl.normal.y * this.y[i] + pl.normal.z * this.z[i] + pl.constant) - this.r[i]);
      }
      if (out > casterReach) continue;
      const d = viewDistance(this.x[i], this.y[i], this.z[i]) - this.r[i];
      if (out <= 0) {
        const px = (d * mpp) / this.scale[i]; // metres of the unscaled mesh under one pixel
        const band = px < PROP_LODS[0] ? 0 : px < PROP_LODS[1] ? 1 : 2;
        const at = counts[band]++;
        for (let p = 0; p < P.length; p++) this.put(P[p].meshes[band], at, i);
      }
      if (this.shadow && d < maxShadowDistance) {
        near = Math.min(near, Math.max(0, d) / this.scale[i]);
        this.put(this.shadow, casters++, i);
      }
    }
    this.nearCaster = Number.isFinite(near) ? near : 0;
    for (let p = 0; p < P.length; p++) {
      const part = P[p];
      for (let b = 0; b < BANDS; b++) {
        this.flush(part.meshes[b], counts[b]);
        const index = part.lods.forError(b === 0 ? 0 : PROP_LODS[b - 1]);
        part.meshes[b].geometry.index = index;
        if (index.count === 0) part.meshes[b].visible = false;
      }
    }
    if (this.shadow) this.flush(this.shadow, casters);
  }

  private put(mesh: THREE.InstancedMesh, at: number, i: number): void {
    const M = mesh.instanceMatrix.array as Float32Array, C = mesh.instanceColor?.array as Float32Array | undefined, S = this.matrices, T = this.colors;
    for (let k = 0, a = at * 16, b = i * 16; k < 16; k++) M[a + k] = S[b + k];
    if (!C) return;
    C[at * 3] = T[i * 3]; C[at * 3 + 1] = T[i * 3 + 1]; C[at * 3 + 2] = T[i * 3 + 2];
  }

  private flush(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (!count) return;
    for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
      if (!a) continue;
      a.clearUpdateRanges();
      a.addUpdateRange(0, count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.shadow) (this.shadow.material as THREE.Material).dispose();
    for (const m of [...this.parts.flatMap((p) => p.meshes), ...(this.shadow ? [this.shadow] : [])]) { this.parent.remove(m); m.geometry.dispose(); m.dispose(); }
    for (const g of this.owned) g.dispose();
    this.owned = [];
    this.parts = [];
  }
}

/** Re-culls prop fields when the camera has moved. */
export class PropCuller {
  readonly fields: PropField[] = [];
  private last = new THREE.Matrix4();
  private age = 1e9;
  private pending = true;

  /** Call after the fields exist: their simplified meshes arrive later and need one more pass. */
  constructor(private camera: THREE.PerspectiveCamera, private maxShadowDistance: number) {}

  update(dt: number): void {
    const cam = this.camera;
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.age += dt;
    let moved = this.pending || this.age > 1;
    if (!moved) {
      const a = _m.elements, b = this.last.elements;
      for (let i = 0; i < 16; i++) if (Math.abs(a[i] - b[i]) > 1e-4 * (1 + Math.abs(b[i]))) { moved = true; break; }
    }
    if (!moved) return;
    this.pending = false;
    this.age = 0;
    this.last.copy(_m);
    _frustum.setFromProjectionMatrix(_m);
    // the frustum is one frame old: widen it a little so a fast pan never shows an empty edge
    for (const p of _frustum.planes) p.constant += 2;
    for (const f of this.fields) f.cull(_frustum, 45, this.maxShadowDistance);
  }
  dispose(): void {
    for (const f of this.fields) f.dispose();
    this.fields.length = 0;
  }
}
