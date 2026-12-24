/**
 * GPU skinning for rigid rigs, shared by enemies and towers. All part matrices of all units live in one float texture
 * (3 texels = rows of a 3×4 matrix, plus an optional fourth holding the part's own emissive gain). A kind's parts are merged per material with a bone index per vertex, and the library materials get a twin
 * whose `instanceMatrix` is fetched from the texture, so 300 creatures of 20–40 parts cost a few dozen draw calls.
 */
import * as THREE from 'three';

const WIDTH = 1024;

export class RigTexture {
  readonly uniform: { value: THREE.DataTexture };
  data: Float32Array;
  private capacity: number;
  private twins = new Map<THREE.Material, THREE.Material>();

  /** Texels per part: 4 when every part carries its own glow (`setGlow`), else 3. */
  readonly stride: 3 | 4;

  constructor(matrices: number, partGlow = false) {
    this.stride = partGlow ? 4 : 3;
    this.capacity = 0;
    this.data = new Float32Array(0);
    this.uniform = { value: null as unknown as THREE.DataTexture };
    this.ensure(matrices);
  }

  /** Make room for this many matrices. Contents are cleared (everything is rewritten each frame). */
  ensure(matrices: number): void {
    if (matrices <= this.capacity) { this.data.fill(0); return; }
    const rows = Math.max(16, Math.ceil((matrices * this.stride * 1.25) / WIDTH));
    this.data = new Float32Array(WIDTH * rows * 4);
    this.capacity = Math.floor((WIDTH * rows) / this.stride);
    const t = new THREE.DataTexture(this.data, WIDTH, rows, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    this.uniform.value?.dispose();
    this.uniform.value = t;
  }

  /** Store a column-major affine matrix at index `i`. */
  set(i: number, m: ArrayLike<number>, o: number): void {
    const d = this.data, k = i * this.stride * 4;
    d[k] = m[o]; d[k + 1] = m[o + 4]; d[k + 2] = m[o + 8]; d[k + 3] = m[o + 12];
    d[k + 4] = m[o + 1]; d[k + 5] = m[o + 5]; d[k + 6] = m[o + 9]; d[k + 7] = m[o + 13];
    d[k + 8] = m[o + 2]; d[k + 9] = m[o + 6]; d[k + 10] = m[o + 10]; d[k + 11] = m[o + 14];
  }
  /** Emissive gain of part `i` (stride 4 only). */
  setGlow(i: number, glow: number): void { this.data[i * 16 + 12] = glow; }
  clear(i: number, count: number): void { this.data.fill(0, i * this.stride * 4, (i + count) * this.stride * 4); }
  upload(): void { this.uniform.value.needsUpdate = true; }

  /** The skinned twin of a (shared, never mutated) material. */
  material<T extends THREE.Material>(src: T): T {
    const known = this.twins.get(src);
    if (known) return known as T;
    // Material.copy() deep-copies userData through JSON, which the library's handles do not survive
    const keep = src.userData;
    src.userData = {};
    const twin = src.clone() as T;
    src.userData = keep;
    const patched = src as T & { defines?: Record<string, unknown> };
    if (patched.defines) (twin as T & { defines?: Record<string, unknown> }).defines = { ...patched.defines };
    twin.name = `${src.name}_rig`;
    // three would draw see-through skins twice and look their program up twice per frame
    twin.forceSinglePass = true;
    const uniform = this.uniform;
    const key = src.customProgramCacheKey(), stride = this.stride;
    twin.customProgramCacheKey = () => `${key}|evRig${stride}`;
    twin.onBeforeCompile = (shader, renderer) => {
      src.onBeforeCompile(shader, renderer);
      shader.uniforms.evRigTex = uniform;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
uniform highp sampler2D evRigTex;
attribute float aBone;
attribute float aRigBase;
mat4 evRigMatrix() {
  int i = int(aRigBase + aBone + 0.5) * ${stride};
  ivec2 p = ivec2(i % ${WIDTH}, i / ${WIDTH}); // 3 texels may straddle a row
  vec4 a = texelFetch(evRigTex, p, 0);
  i++; vec4 b = texelFetch(evRigTex, ivec2(i % ${WIDTH}, i / ${WIDTH}), 0);
  i++; vec4 c = texelFetch(evRigTex, ivec2(i % ${WIDTH}, i / ${WIDTH}), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
${stride === 4 ? `float evRigGlow() {
  int i = int(aRigBase + aBone + 0.5) * 4 + 3;
  return texelFetch(evRigTex, ivec2(i % ${WIDTH}, i / ${WIDTH}), 0).x;
}
` : ''}#define instanceMatrix evRigMatrix()`);
      if (stride === 4) shader.vertexShader = shader.vertexShader.replace('vEvmGlow = aEvGlow;', 'vEvmGlow = evRigGlow();');
    };
    this.twins.set(src, twin);
    return twin;
  }

  dispose(): void {
    this.uniform.value.dispose();
    for (const m of this.twins.values()) m.dispose();
    this.twins.clear();
  }
}

const casterMaterials = new Map<THREE.Side, THREE.Material>();
/** Shadow-only meshes are never shaded: one trivial material per side keeps their real one from being compiled for nothing. */
export function casterMaterialFor(side: THREE.Side): THREE.Material {
  let m = casterMaterials.get(side);
  if (!m) casterMaterials.set(side, m = new THREE.MeshBasicMaterial({ side }));
  return m;
}

/**
 * Merge rig parts that share a material: positions stay part-local, `aBone` says which matrix moves a vertex. Parts with a
 * `row` share a composite material (materials/composite.ts): `aEvMat` says which one a vertex is made of.
 */
export function mergeParts(parts: readonly { geometry: THREE.BufferGeometry; bone: number; row?: number }[], colors: boolean): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of parts) {
    const n = p.geometry.getAttribute('position').count;
    nv += n;
    ni += p.geometry.index ? p.geometry.index.count : n;
  }
  const position = new Float32Array(nv * 3), normal = new Float32Array(nv * 3), bone = new Float32Array(nv);
  const color = colors ? new Float32Array(nv * 4) : null;
  const mat = colors && parts.some((p) => p.row !== undefined) ? new Float32Array(nv) : null;
  const index = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, k = 0;
  for (const { geometry: g, bone: b, row } of parts) {
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), C = g.getAttribute('color');
    for (let i = 0; i < P.count; i++) {
      const o = v + i;
      position[o * 3] = P.getX(i); position[o * 3 + 1] = P.getY(i); position[o * 3 + 2] = P.getZ(i);
      normal[o * 3] = N ? N.getX(i) : 0; normal[o * 3 + 1] = N ? N.getY(i) : 1; normal[o * 3 + 2] = N ? N.getZ(i) : 0;
      bone[o] = b;
      if (mat) mat[o] = row ?? 0;
      if (!color) continue;
      color[o * 4] = C ? C.getX(i) : 1;     // AO
      color[o * 4 + 1] = C ? C.getY(i) : 0; // wear
      color[o * 4 + 2] = C ? C.getZ(i) : 0; // dirt
      color[o * 4 + 3] = 1;
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) index[k++] = v + g.index.getX(i);
    else for (let i = 0; i < P.count; i++) index[k++] = v + i;
    v += P.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  if (color) out.setAttribute('color', new THREE.BufferAttribute(color, 4));
  if (mat) out.setAttribute('aEvMat', new THREE.BufferAttribute(mat, 1));
  out.setAttribute('aBone', new THREE.BufferAttribute(bone, 1));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  return out;
}
