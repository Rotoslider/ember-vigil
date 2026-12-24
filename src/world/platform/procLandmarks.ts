/**
 * Procedural fallbacks for the three landmark models (hearth.glb, portal_entrance.glb,
 * portal_exit.glb). They follow the node contract in docs/ASSET_SPEC.md (core_slot_*, spin*,
 * fx_main) so callers treat them exactly like the GLBs.
 */
import * as THREE from 'three';
import { GeoBuilder, type P3 } from './geo';
import { meshesFromBuilder, type PlatformMaterials } from './materials';
import { ADDITIVE_FOG_GLSL } from './power';

export const HEARTH_SLOT_COUNT = 12;

function spinRing(mats: PlatformMaterials, name: string, radius: number, tiltX: number, tiltZ: number, speed: number, y: number): THREE.Group {
  const g = new GeoBuilder();
  const w = 0.11, hgt = 0.09;
  g.lathe('hull_primary', 0, 0, 0, [[radius + w, -hgt], [radius + w, hgt], [radius - w, hgt], [radius - w, -hgt], [radius + w, -hgt]], 56);
  g.lathe('@hearth', 0, 0, 0, [[radius + w + 0.006, -0.03], [radius + w + 0.006, 0.03]], 56);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    g.push(Math.cos(a) * radius, 0, Math.sin(a) * radius, -a);
    g.box('metal_dark', 0, 0, 0, 0.34, 0.26, 0.42, 0.03);
    g.box('@hearth', 0, 0.135, 0, 0.16, 0.02, 0.24, 0.006);
    g.pop();
  }
  const tilt = new THREE.Group();
  tilt.name = `${name}_tilt`;
  tilt.position.y = y;
  tilt.rotation.set(tiltX, 0, tiltZ);
  const spin = meshesFromBuilder(g, mats, name);
  // three-space spin axis (the GLB contract uses Blender-space `axis`; see resolveSpinAxis)
  spin.userData.spinAxis = [0, 1, 0];
  spin.userData.speed = speed;
  tilt.add(spin);
  return tilt;
}

/** Core housing: stepped dais, twelve cradles, six containment claws, two gimbal rings, plasma focus. */
export function buildHearthFallback(mats: PlatformMaterials): THREE.Group {
  const root = new THREE.Group();
  root.name = 'hearth';
  const g = new GeoBuilder();
  // dais
  g.lathe('plate_trim', 0, 0, 0, [[3.5, 0], [3.5, 0.17], [3.42, 0.25], [3.16, 0.25]], 64);
  g.lathe('@strip', 0, 0, 0, [[3.16, 0.262], [3.04, 0.262]], 64);
  g.lathe('plate_trim', 0, 0, 0, [[3.04, 0.25], [2.9, 0.25]], 64);
  g.lathe('hull_secondary', 0, 0, 0, [[2.9, 0.25], [2.9, 0.5], [2.82, 0.58], [1.55, 0.58]], 64);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    g.push(0, 0, 0, -a);
    g.box('plate_trim', 2.2, 0.585, 0, 1.2, 0.012, 0.05, 0.004);
    g.box('hazard', 3.3, 0.256, 0, 0.26, 0.012, 0.36, 0.004);
    g.pop();
  }
  // core cradles
  const slotR = 2.25, slotY = 1.3;
  for (let i = 0; i < HEARTH_SLOT_COUNT; i++) {
    const a = (i / HEARTH_SLOT_COUNT) * Math.PI * 2;
    const x = Math.cos(a) * slotR, z = Math.sin(a) * slotR;
    g.lathe('metal_dark', x, 0.58, z, [[0.36, 0], [0.36, 0.1], [0.3, 0.16], [0.2, 0.16]], 14);
    g.lathe('@hearth', x, 0.58, z, [[0.2, 0.166], [0.1, 0.166]], 14);
    g.lathe('metal_dark', x, 0.58, z, [[0.1, 0.16], [0, 0.16]], 14);
    for (let k = 0; k < 3; k++) {
      const b = a + (k / 3) * Math.PI * 2;
      const px = x + Math.cos(b) * 0.3, pz = z + Math.sin(b) * 0.3;
      g.taper('metal_bare', [px, 0.7, pz], [x + Math.cos(b) * 0.46, 1.12, z + Math.sin(b) * 0.46], 0.045, 0.03, 6);
      g.taper('metal_bare', [x + Math.cos(b) * 0.46, 1.12, z + Math.sin(b) * 0.46], [x + Math.cos(b) * 0.36, 1.42, z + Math.sin(b) * 0.36], 0.03, 0.012, 6);
    }
  }
  // reactor plinth and focus column
  g.lathe('metal_dark', 0, 0, 0, [[1.55, 0.58], [1.55, 0.82], [1.3, 1.0], [0.95, 1.0], [0.95, 1.55], [0.7, 1.8], [0.55, 2.25], [0.68, 2.36], [0.68, 2.5], [0.34, 2.66], [0, 2.66]], 40);
  g.lathe('hull_primary', 0, 0, 0, [[1.34, 1.0], [1.34, 1.14], [1.0, 1.3], [0.955, 1.3]], 40);
  g.lathe('@hearth', 0, 0, 0, [[0.96, 1.36], [0.96, 1.5]], 40);
  g.lathe('copper', 0, 0, 0, [[0.6, 1.92], [0.64, 1.96], [0.6, 2.0], [0.56, 1.96], [0.6, 1.92]], 28);
  g.lathe('copper', 0, 0, 0, [[0.57, 2.06], [0.61, 2.1], [0.57, 2.14], [0.53, 2.1], [0.57, 2.06]], 28);
  // plasma focus
  g.ball('@hearth', 0, 3.55, 0, 0.56, 24, 12);
  g.lathe('@hearth', 0, 0, 0, [[0.2, 2.66], [0.07, 3.0]], 12);
  // containment claws
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    g.push(0, 0, 0, -a);
    const pts: P3[] = [[3.02, 0.25, 0], [3.2, 2.3, 0], [2.45, 4.25, 0], [1.25, 5.0, 0]];
    g.box('metal_dark', 3.0, 0.42, 0, 0.7, 0.36, 0.9, 0.05, 0.6);
    g.beam('hull_primary', pts[0], pts[1], 0.56, 0.3, 0.05, [1, 0, 0]);
    g.beam('hull_primary', pts[1], pts[2], 0.46, 0.26, 0.045, [1, 0, 0]);
    g.beam('hull_primary', pts[2], pts[3], 0.34, 0.2, 0.04, [1, 0, 0]);
    g.beam('metal_dark', [2.9, 0.5, 0], [3.02, 2.2, 0], 0.3, 0.16, 0.03, [1, 0, 0]);
    g.beam('@strip', [2.86, 0.8, 0], [2.97, 2.0, 0], 0.07, 0.06, 0.01, [1, 0, 0]);
    g.ball('metal_dark', pts[1][0], pts[1][1], 0, 0.3, 10, 6);
    g.ball('metal_dark', pts[2][0], pts[2][1], 0, 0.25, 10, 6);
    g.taper('metal_bare', pts[3], [0.86, 4.55, 0], 0.09, 0.02, 8);
    g.ball('@hearth', 0.84, 4.52, 0, 0.09, 9, 5);
    g.pop();
  }
  root.add(meshesFromBuilder(g, mats, 'base'));
  root.add(spinRing(mats, 'spin_ring_a', 1.72, 0.32, 0.1, 0.55, 3.55));
  root.add(spinRing(mats, 'spin_ring_b', 1.3, -0.5, 0.35, -0.85, 3.55));
  for (let i = 0; i < HEARTH_SLOT_COUNT; i++) {
    const a = (i / HEARTH_SLOT_COUNT) * Math.PI * 2;
    const e = new THREE.Object3D();
    e.name = `core_slot_${i}`;
    e.position.set(Math.cos(a) * slotR, slotY, Math.sin(a) * slotR);
    root.add(e);
  }
  const fx = new THREE.Object3D();
  fx.name = 'fx_main';
  fx.position.set(0, 3.55, 0);
  root.add(fx);
  root.userData.proceduralFallback = true;
  return root;
}

const RIFT_VERT = /* glsl */ `
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const RIFT_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColA;
uniform vec3 uColB;
uniform float uIntensity;
varying vec2 vUv;
#include <fog_pars_fragment>
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 17.3; a *= 0.5; }
  return s;
}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float tw = r * 3.2 - uTime * 0.55;
  mat2 rot = mat2(cos(tw), -sin(tw), sin(tw), cos(tw));
  vec2 q = rot * p;
  float swirl = fbm(q * 2.6 + vec2(0.0, uTime * 0.12));
  float fil = pow(fbm(q * 6.0 - vec2(uTime * 0.2, 0.0)), 3.0);
  float edge = 1.0 - smoothstep(0.62, 1.0, r);
  float core = 1.0 - smoothstep(0.0, 0.7, r);
  float veil = edge * (0.18 + 0.82 * swirl * swirl * 1.6);
  vec3 col = mix(uColA, uColB, clamp(swirl * 1.5 - 0.2, 0.0, 1.0)) * veil;
  col += uColB * fil * edge * 3.0;
  col += vec3(1.0, 0.9, 1.0) * core * core * 0.35;
  gl_FragColor = vec4(col * uIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${ADDITIVE_FOG_GLSL}
}`;

export function createRiftMaterial(kind: 'entrance' | 'exit'): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uColA: { value: kind === 'entrance' ? new THREE.Color(0.75, 0.05, 0.9) : new THREE.Color(0.22, 0.1, 0.95) },
        uColB: { value: kind === 'entrance' ? new THREE.Color(1.0, 0.25, 0.75) : new THREE.Color(0.55, 0.35, 1.0) },
        uIntensity: { value: 1.6 },
      },
    ]),
    vertexShader: RIFT_VERT,
    fragmentShader: RIFT_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: true,
  });
  mat.name = `platform_rift_${kind}`;
  return mat;
}

function shard(g: GeoBuilder, slot: string, base: P3, tip: P3, r: number): void {
  const mid: P3 = [base[0] + (tip[0] - base[0]) * 0.3, base[1] + (tip[1] - base[1]) * 0.3, base[2] + (tip[2] - base[2]) * 0.3];
  g.taper(slot, base, mid, r * 0.55, r, 5);
  g.taper(slot, mid, tip, r, 0, 5);
}

/**
 * Chorus rift gate: two segmented chitin horns arching ~6 m wide over a swirling rift.
 * Faces +Z (enemies walk out toward +Z). The exit variant is squatter with splayed tips.
 */
export function buildPortalFallback(kind: 'entrance' | 'exit', mats: PlatformMaterials, rift: THREE.Material): THREE.Group {
  const root = new THREE.Group();
  root.name = `portal_${kind}`;
  const g = new GeoBuilder();
  const exit = kind === 'exit';
  const W = exit ? 3.05 : 2.9;
  const Ht = exit ? 4.5 : 5.3;
  const N = 8;
  for (const side of [-1, 1]) {
    const pts: P3[] = [];
    const rad: number[] = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const phi = t * (exit ? 1.2 : 1.38);
      let x = W * Math.cos(phi) + (exit ? 0.5 * Math.max(0, t - 0.7) * 3.0 : 0);
      const y = Ht * Math.sin(phi) ** 0.85 * (exit ? 1.02 : 1);
      if (!exit && t > 0.85) x = Math.max(0.28, x);
      pts.push([side * x, y, Math.sin(t * 5.0 + side) * 0.12]);
      rad.push(0.58 - 0.44 * t ** 0.8);
    }
    for (let i = 0; i < N; i++) {
      g.taper('chitin_dark', pts[i], pts[i + 1], rad[i], rad[i + 1] * 1.06, 7, false, i * 0.3);
      g.ball('chitin_mid', pts[i][0], pts[i][1], pts[i][2], rad[i] * 1.08, 9, 5);
      // bone ridges along the outer curve
      const ox = side * Math.cos((i / N) * 1.3), oy = Math.sin((i / N) * 1.3);
      const b: P3 = [pts[i][0] + ox * rad[i] * 0.7, pts[i][1] + oy * rad[i] * 0.7, pts[i][2]];
      const len = 0.75 - 0.05 * i;
      g.taper('chitin_light', b, [b[0] + ox * len, b[1] + oy * len + 0.25, b[2]], 0.13, 0, 5);
      if (i > 0 && i % 2 === 0) {
        // resonant crystals facing the rift
        const c: P3 = [pts[i][0] - ox * rad[i] * 0.6, pts[i][1] - oy * rad[i] * 0.4, pts[i][2]];
        shard(g, 'crystal', c, [c[0] - ox * 0.7, c[1] - oy * 0.5 - 0.1, c[2] + 0.1], 0.14);
      }
    }
    // tip crystal
    const tip = pts[N];
    shard(g, 'crystal_core', tip, [tip[0] - side * (exit ? -0.5 : 0.1), tip[1] + (exit ? 0.9 : 0.75), tip[2]], 0.17);
    // roots gripping the deck + crystal cluster at the foot
    const foot = pts[0];
    for (const [dx, dz] of [[0.9, 0.9], [1.1, -0.6], [-0.5, 1.0], [-0.6, -0.9]] as const) {
      g.taper('chitin_mid', [foot[0], 0.3, foot[2]], [foot[0] + side * dx, 0.03, foot[2] + dz], 0.3, 0.05, 6);
    }
    shard(g, 'crystal', [foot[0] + side * 0.35, 0.1, 0.5], [foot[0] + side * 0.8, 1.5, 0.85], 0.2);
    shard(g, 'crystal', [foot[0] - side * 0.3, 0.1, -0.5], [foot[0] - side * 0.55, 1.15, -0.9], 0.16);
    shard(g, 'crystal_core', [foot[0] + side * 0.1, 0.1, 0.62], [foot[0] + side * 0.2, 0.9, 1.05], 0.12);
  }
  root.add(meshesFromBuilder(g, mats, 'arch'));
  const riftMesh = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.9, Ht * 0.98), rift);
  riftMesh.name = 'rift';
  riftMesh.position.set(0, Ht * 0.47, 0);
  riftMesh.renderOrder = 4;
  root.add(riftMesh);
  const fx = new THREE.Object3D();
  fx.name = 'fx_main';
  fx.position.set(0, Ht * 0.47, 0);
  root.add(fx);
  root.userData.proceduralFallback = true;
  return root;
}
