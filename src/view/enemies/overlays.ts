/**
 * Instanced overlays: health/shield bars, shield domes and bubbles (hex-lattice fresnel shells with ripples),
 * elite/boss ground sigils and the burrower's moving mound. One draw call each; all on the FX layer.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYERS } from '../../core/engine';
import type { EngineApi, MaterialLibraryApi } from '../../core/engine';
import { bakeVertexMasks } from '../../materials';
import { stateColors } from '../shared/palette';

/** A fixed-capacity instanced draw with interleave-free attributes rebuilt from scratch each frame. */
class Pool {
  readonly mesh: THREE.Mesh;
  readonly geo: THREE.InstancedBufferGeometry;
  readonly data: Float32Array[] = [];
  private attrs: THREE.InstancedBufferAttribute[] = [];
  n = 0;
  constructor(base: THREE.BufferGeometry, material: THREE.Material, readonly cap: number, layout: Record<string, number>, name: string) {
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = base.index;
    for (const k of Object.keys(base.attributes)) this.geo.setAttribute(k, base.attributes[k]);
    for (const [k, size] of Object.entries(layout)) {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(k, a);
      this.attrs.push(a);
      this.data.push(a.array as Float32Array);
    }
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(LAYERS.FX);
    this.mesh.name = name;
    this.mesh.matrixAutoUpdate = false;
  }
  begin(): void { this.n = 0; }
  end(): void {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n > 0) for (const a of this.attrs) a.needsUpdate = true;
  }
  dispose(): void { this.geo.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}

// ───────────────────────────────────────────────────────────── bars

const BAR_VERT = /* glsl */ `
attribute vec4 iPos;   // xyz, world width
attribute vec4 iData;  // hp, shield, lagging hp, alpha
attribute vec4 iKind;  // elite, boss segments, has shield, slim (small kinds)
attribute float iMark; // glyph beside the bar: 0 none, 1 slowed, 2 stunned, 3 being healed
uniform vec4 uView;    // viewport w,h, _, _
varying vec2 vQ; varying vec4 vData; varying vec4 vKind; varying vec2 vPx; varying vec2 vMark;
void main() {
  vData = iData; vKind = iKind;
  vec4 mv = viewMatrix * vec4(iPos.xyz, 1.0);
  float pxPerM = projectionMatrix[1][1] * uView.y * 0.5 / max(-mv.z, 0.1);
  float boss = step(0.5, iKind.y);
  // constant world size, but never smaller than readable and never huge when zoomed in
  float k = uView.y / 1080.0;
  float wpx = clamp(iPos.w * pxPerM, mix(mix(24.0, 17.0, iKind.w), 90.0, boss) * k, mix(mix(92.0, 60.0, iKind.w), 300.0, boss) * k);
  float hpx = clamp(wpx * mix(mix(0.17, 0.12, iKind.w), 0.08, boss), mix(7.0, 4.5 * max(k, 1.0), iKind.w), mix(20.0, 9.0, iKind.w) * k);
  vPx = vec2(wpx, hpx);
  mv.z += min(3.0, -mv.z * 0.3) * 1.0; // pull toward the camera so its own body never hides it
  vec4 c = projectionMatrix * mv;
  vec4 c0 = projectionMatrix * (viewMatrix * vec4(iPos.xyz, 1.0));
  c.xy = c0.xy / c0.w * c.w;
  // room for the glyph on the right and the elite gem on the left
  float g = max(hpx * 1.7, 12.0 * k);
  float right = iMark > 0.5 ? g + 2.0 : 0.0, left = iKind.x > 0.5 ? g * 0.7 : 0.0;
  vMark = vec2(iMark, g);
  vQ = position.xy * vec2(wpx + right + left, max(hpx, right + left > 0.0 ? g : hpx)) + vec2((right - left) * 0.5, 0.0);
  c.xy += vQ / uView.xy * 2.0 * c.w;
  gl_Position = c;
}`;
const BAR_FRAG = /* glsl */ `
uniform vec3 uHealthy, uCritical, uElite, uShield, uStatus[3];
varying vec2 vQ; varying vec4 vData; varying vec4 vKind; varying vec2 vPx; varying vec2 vMark;
float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }
/** Distance to the strokes of a status glyph, p in -1..1. */
float glyph(vec2 p, float kind) {
  if (kind < 1.5) { p.x = abs(p.x); return min(seg(p, vec2(0.0, -0.62), vec2(0.5, -0.14)), seg(p, vec2(0.0, 0.0), vec2(0.5, 0.48))); }
  if (kind < 2.5) return min(seg(p, vec2(0.2, 0.68), vec2(-0.3, -0.04)), min(seg(p, vec2(-0.3, -0.04), vec2(0.3, 0.04)), seg(p, vec2(0.3, 0.04), vec2(-0.2, -0.68))));
  return min(seg(p, vec2(-0.55, 0.0), vec2(0.55, 0.0)), seg(p, vec2(0.0, -0.55), vec2(0.0, 0.55)));
}
float box(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec2 px = vQ + vPx * 0.5, half2 = vPx * 0.5;
  // glyph on a dark disc: a second cue for states the body only shows as a tint
  vec4 mark = vec4(0.0);
  if (vMark.x > 0.5) {
    float r = vMark.y * 0.5;
    vec2 q = (vQ - vec2(half2.x + r + 1.0, 0.0)) / r;
    float disc = clamp((1.0 - length(q)) * r + 0.5, 0.0, 1.0);
    float ink = clamp((0.17 - glyph(q, vMark.x)) * r + 0.5, 0.0, 1.0);
    mark = vec4(mix(vec3(0.008, 0.010, 0.018), uStatus[int(vMark.x + 0.5) - 1], ink), disc);
  }
  if (vKind.x > 0.5) {
    float r = vMark.y * 0.5;
    vec2 q = abs(vQ + vec2(half2.x, 0.0)) / r;
    float d = (1.0 - q.x - q.y) * r * 0.7;                 // elite gem on the left end
    float on = clamp(d + 0.5, 0.0, 1.0);
    if (on > mark.a) mark = vec4(mix(vec3(0.012, 0.010, 0.018), mix(uElite, vec3(1.0), 0.35), clamp(d - 0.9, 0.0, 1.0)), on);
  }
  float slant = (px.y - half2.y) * 0.35;                 // forward-leaning ends
  vec2 p = vec2(px.x - half2.x - slant, px.y - half2.y);
  float d = box(p, vec2(half2.x - half2.y * 0.4, half2.y), 1.0);
  float a = clamp(0.5 - d, 0.0, 1.0);
  if (a <= 0.0) {
    if (mark.a <= 0.0) discard;
    gl_FragColor = vec4(mark.rgb, mark.a * vData.w * 0.95);
    return;
  }
  float x = (p.x + half2.x - half2.y * 0.4 - 1.5) / (vPx.x - half2.y * 0.8 - 3.0);
  float aa = 1.0 / vPx.x;
  float inner = clamp(0.5 - (d + mix(1.5, 1.0, vKind.w)), 0.0, 1.0);
  float split = vKind.z > 0.5 ? 0.66 : 1.0;               // the shield gets the top third
  float yy = px.y / vPx.y;
  float hp = vData.x;
  vec3 hull = mix(uCritical, uHealthy, smoothstep(0.15, 0.6, hp));
  if (vKind.x > 0.5) hull = mix(hull, uElite, 0.8);
  vec3 col = vec3(0.012, 0.010, 0.018);
  float hullRow = 1.0 - smoothstep(split - 0.06, split - 0.02, yy);
  if (vKind.z < 0.5) hullRow = 1.0;
  float gloss = 0.70 + 0.55 * smoothstep(0.2, 0.85, yy / split);
  col = mix(col, vec3(0.75, 0.70, 0.62), hullRow * smoothstep(vData.z + aa, vData.z - aa, x) * 0.8);
  col = mix(col, hull * gloss, hullRow * smoothstep(hp + aa, hp - aa, x));
  if (vKind.z > 0.5) {
    float row = smoothstep(split + 0.02, split + 0.06, yy);
    col = mix(col, vec3(0.012, 0.03, 0.045), row);
    col = mix(col, uShield, row * smoothstep(vData.y + aa, vData.y - aa, x));
  }
  if (vKind.y > 0.5) {                                     // phase notches
    float s = abs(fract(x * vKind.y + 0.5) - 0.5) / vKind.y * vPx.x;
    float inside = step(0.02, x) * step(x, 0.98);
    col = mix(col, vec3(0.0), hullRow * inside * (1.0 - smoothstep(0.8, 1.8, s)));
  }
  else if (vPx.x > 26.0) {                                 // the last quarter is marked off: left of it, nearly dead
    float q = abs(x - 0.25) * vPx.x;
    col = mix(col, vec3(0.0), hullRow * (1.0 - smoothstep(0.5, 1.2, q)) * 0.85);
  }
  vec3 rim = vKind.x > 0.5 ? vec3(0.80, 0.40, 0.05) : vKind.y > 0.5 ? vec3(0.45, 0.18, 0.75) : vec3(0.012, 0.010, 0.018);
  col = mix(rim, col, inner);
  col = mix(col, mark.rgb, mark.a);
  gl_FragColor = vec4(col, max(a, mark.a) * vData.w * mix(0.95, 0.9, inner));
}`;

// ───────────────────────────────────────────────────────────── domes

const DOME_VERT = /* glsl */ `
attribute vec4 iPos;    // centre, radius
attribute vec4 iLook;   // strength, hex density, kind (0 warder, 1 escort, 2 body bubble), seed
attribute vec4 iRip0;   // direction, age (s)
attribute vec4 iRip1;
attribute float iSlot;  // index in the shell list (-1: a skin-tight bubble)
varying vec3 vN; varying vec3 vL; varying vec3 vW; varying float vZ;
varying vec4 vLook; varying vec4 vRip0; varying vec4 vRip1; varying float vRad;
flat varying int vSlot;
void main() {
  vSlot = int(floor(iSlot + 0.5));
  vL = position; vN = normalize(position); vLook = iLook; vRip0 = iRip0; vRip1 = iRip1; vRad = iPos.w;
  float wob = 1.0 + 0.012 * sin(iLook.w * 20.0 + position.y * 7.0 + position.x * 5.0);
  vec3 w = iPos.xyz + position * iPos.w * wob;
  vW = w;
  vec4 mv = viewMatrix * vec4(w, 1.0);
  vZ = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
/** Domes that merge into one shell; further ones only add their own light. */
const MAX_SHELLS = 48;
const DOME_FRAG = /* glsl */ `
uniform vec4 uShell[${MAX_SHELLS}]; uniform float uShellK[${MAX_SHELLS}]; uniform int uShellN; // centre + radius, strength
flat varying int vSlot;
uniform float uTime; uniform sampler2D uDepth; uniform vec4 uDepthP; uniform float uHasDepth;
varying vec3 vN; varying vec3 vL; varying vec3 vW; varying float vZ;
varying vec4 vLook; varying vec4 vRip0; varying vec4 vRip1; varying float vRad;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.7, 289.3))) * 43758.5453); }
// distance to the nearest hexagon edge (0 = edge) and the cell id
vec3 hexGrid(vec2 p) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec4 hc = floor(vec4(p, p - vec2(0.5, 1.0)) / s.xyxy) + 0.5;
  vec4 h = vec4(p - hc.xy * s, p - (hc.zw + 0.5) * s);
  vec4 r = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, hc.xy) : vec4(h.zw, hc.zw + 0.5);
  vec2 q = abs(r.xy);
  return vec3(0.5 - max(dot(q, s * 0.5), q.x), r.zw);
}
float ripple(vec4 r, vec3 n, float rad) {
  if (r.w > 1.2 || r.w < 0.0) return 0.0;
  float a = acos(clamp(dot(n, r.xyz), -1.0, 1.0)) * rad;
  float front = r.w * (4.0 + rad * 0.9);
  float ring = exp(-pow((a - front) * (2.2 / sqrt(rad)), 2.0));
  float core = exp(-a * a * 1.2 / max(rad * 0.4, 0.3)) * (1.0 - smoothstep(0.0, 0.35, r.w));
  return (ring * 1.3 + core * 2.0) * (1.0 - smoothstep(0.45, 1.2, r.w));
}
/**
 * Overlapping domes draw as one merged shell: x = how much of this fragment is on the outside of the union,
 * y = the bright seam where two shells cross. Near-parallel shells (units standing on top of each other) would
 * both be "outside"; the lower slot wins there, so exactly one of them is drawn.
 */
vec2 mergeShells() {
  float open = 1.0, seam = 0.0;
  for (int i = 0; i < uShellN; i++) {
    if (i == vSlot) continue;
    vec4 S = uShell[i];
    vec3 q = vW - S.xyz;
    float l = length(q), sd = l - S.w;
    if (sd > 0.8) continue;
    float par = pow(max(dot(q / max(l, 1e-3), vN), 0.0), 6.0);
    float bias = (i < vSlot ? 0.45 : -0.45) * par;
    float k = uShellK[i];
    open = min(open, mix(1.0, smoothstep(-0.12, 0.12, sd - bias), k));
    seam = max(seam, exp(-abs(sd - bias) * 5.5) * (1.0 - par) * k);
  }
  return vec2(open, seam);
}
void main() {
  if (vLook.z < 1.5 && vL.y * vRad < -0.25) discard; // domes stand on the deck, only bubbles are closed
  vec2 mg = vSlot >= 0 ? mergeShells() : vec2(1.0, 0.0);
  float keep = mix(0.035, 1.0, mg.x);   // the buried part stays as a ghost: each projector can still be made out
  vec3 V = normalize(cameraPosition - vW);
  float nv = abs(dot(vN, V));
  float fres = pow(1.0 - nv, 2.6);
  // octahedral-ish unwrap keeps cells even over the whole dome
  vec3 n = vN;
  vec2 o = n.xz / (1.0 + max(n.y, -0.6)) ;
  vec3 h = hexGrid(o * vLook.y + vLook.w);
  float w = fwidth(o.x * vLook.y) + fwidth(o.y * vLook.y);
  float fade = 1.0 - smoothstep(0.35, 1.0, w);
  float edge = (1.0 - smoothstep(0.025, 0.045 + w, h.x)) * fade;
  float cell = hash(h.yz + floor(vLook.w * 100.0));
  float tw = pow(0.5 + 0.5 * sin(uTime * (0.7 + cell * 1.6) + cell * 40.0), 6.0);
  float rip = ripple(vRip0, n, vRad) + ripple(vRip1, n, vRad);
  float sweep = exp(-pow((fract(uTime * 0.16 + vLook.w) * 2.4 - 0.7 - n.y) * 7.0, 2.0));
  float touch = 0.0;
  if (uHasDepth > 0.5) {
    float d = texture2D(uDepth, gl_FragCoord.xy * uDepthP.zw).x * 2.0 - 1.0;
    float sz = 2.0 * uDepthP.x * uDepthP.y / (uDepthP.y + uDepthP.x - d * (uDepthP.y - uDepthP.x));
    touch = exp(-abs(sz - vZ) * 3.0);
  }
  float bubble = step(1.5, vLook.z);
  float a = fres * 0.36 + edge * (0.05 + 0.34 * fres) + tw * 0.035 * fade + sweep * (0.05 + edge * 0.3) + touch * 0.35;
  a = mix(a, fres * 0.5 + edge * 0.3, bubble);
  // under steady fire the shell is always rippling: the wave runs along the lattice, the cells stay clear
  a += min(rip, 1.2) * (0.05 + edge * 0.6);
  a = a * keep + mg.y * 0.16 * (0.4 + fres);
  a *= gl_FrontFacing ? 1.0 : 0.45;
  vec3 tint = vLook.z < 0.5 ? vec3(0.42, 0.28, 1.0) : vLook.z < 1.5 ? vec3(1.0, 0.34, 0.80) : vec3(0.30, 0.62, 1.0);
  vec3 col = mix(tint, vec3(0.75, 0.88, 1.0), clamp(min(rip, 1.2) * 0.32 + touch * 0.25 + edge * 0.15, 0.0, 0.85));
  a *= vLook.x;
  gl_FragColor = vec4(col * a * 1.15, a * 0.16); // premultiplied: mostly additive, slightly occluding
}`;

// ───────────────────────────────────────────────────────────── sigils

const SIGIL_VERT = /* glsl */ `
attribute vec4 iPos; attribute vec4 iLook; // xyz + radius; alpha, kind (0 elite, 1 boss), seed, _
varying vec2 vP; varying vec4 vLook;
void main() { vP = position.xz; vLook = iLook; gl_Position = projectionMatrix * viewMatrix * vec4(iPos.xyz + position * iPos.w, 1.0); }`;
const SIGIL_FRAG = /* glsl */ `
uniform float uTime; varying vec2 vP; varying vec4 vLook;
void main() {
  float r = length(vP), a = atan(vP.y, vP.x), t = uTime * 0.5 + vLook.z * 6.28;
  if (r > 1.0) discard;
  float w = fwidth(r) * 1.2 + 0.006;
  float seg = smoothstep(0.35, 0.5, abs(fract((a + t) * 6.0 / 6.2831853) - 0.5) * 2.0);
  float seg2 = smoothstep(0.55, 0.7, abs(fract((a - t * 1.7) * 3.0 / 6.2831853) - 0.5) * 2.0);
  float ring = (1.0 - smoothstep(0.018, 0.018 + w, abs(r - 0.92))) * seg;
  float ring2 = (1.0 - smoothstep(0.012, 0.012 + w, abs(r - 0.76))) * seg2;
  float glow = smoothstep(1.0, 0.55, r) * smoothstep(0.15, 0.8, r) * 0.16 * (0.8 + 0.2 * sin(uTime * 3.0 + vLook.z * 30.0));
  float rays = pow(max(0.0, cos((a - t * 0.6) * 5.0)), 24.0) * smoothstep(0.95, 0.4, r) * smoothstep(0.3, 0.6, r) * 0.35;
  float v = (ring * 0.9 + ring2 * 0.55 + glow + rays) * vLook.x;
  vec3 c = vLook.y < 0.5 ? vec3(1.0, 0.52, 0.10) : vec3(0.86, 0.22, 1.0);
  gl_FragColor = vec4(c * v, 0.0);
}`;

const PREMUL = {
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

function moundGeometry(): THREE.BufferGeometry {
  // cracked slabs heaved up in a ring plus loose chunks: reads as something big shoving through under the deck
  const list: THREE.BufferGeometry[] = [];
  const rnd = (i: number): number => { const v = Math.sin(i * 127.1 + 3.7) * 43758.5; return v - Math.floor(v); };
  for (let ring = 0; ring < 3; ring++) {
    const n = [6, 9, 11][ring], r = [0.34, 0.74, 1.12][ring];
    for (let i = 0; i < n; i++) {
      const s = ring * 31 + i, a = ((i + rnd(s) * 0.6) / n) * Math.PI * 2;
      const size = [0.5, 0.42, 0.24][ring] * (0.75 + rnd(s + 9) * 0.5);
      const g = new THREE.CylinderGeometry(size * 0.86, size, [0.24, 0.17, 0.12][ring], 5 + (s % 3), 1);
      g.rotateY(rnd(s + 5) * 6);
      g.rotateX([0.35, 0.62, 0.3][ring] + rnd(s + 2) * 0.25);
      g.rotateY(a);
      g.translate(Math.sin(a) * r, [0.36, 0.16, 0.0][ring] + rnd(s + 7) * 0.08, Math.cos(a) * r);
      const q = g.toNonIndexed();
      q.deleteAttribute('uv');
      q.computeVertexNormals();
      list.push(q);
    }
  }
  return bakeVertexMasks(mergeGeometries(list, false)!, { groundAO: 0.6 });
}

/** A unit that owns a bar: `barRoom` is how much of it shows (0–1), eased between frames. */
export interface BarOwner { readonly id: number; barRoom: number }
/** How quickly a bar gives way to its neighbours or comes back (1/s). */
const ROOM_RATE = 9;

const MAX_BARS = 700, MAX_DOMES = 160, MAX_SIGILS = 200, MAX_MOUNDS = 48;

export class Overlays {
  private bars: Pool;
  private domes: Pool;
  private sigils: Pool;
  private mounds: THREE.InstancedMesh;
  private moundN = 0;
  /** Strength each dome or bubble was asked for this frame. */
  private bubbleK = new Float32Array(MAX_DOMES);
  private barU = {
    uView: { value: new THREE.Vector4(1920, 1080, 0, 0) },
    uHealthy: { value: new THREE.Color() }, uCritical: { value: new THREE.Color() }, uElite: { value: new THREE.Color() }, uShield: { value: new THREE.Color() },
    uStatus: { value: [new THREE.Color(), new THREE.Color(), new THREE.Color()] },
  };
  private safe: boolean | null = null;
  private domeU = {
    uShell: { value: Array.from({ length: MAX_SHELLS }, () => new THREE.Vector4()) }, uShellK: { value: new Float32Array(MAX_SHELLS) }, uShellN: { value: 0 },
    uTime: { value: 0 }, uDepth: { value: null as THREE.Texture | null }, uDepthP: { value: new THREE.Vector4() }, uHasDepth: { value: 0 },
  };
  private sigilU = { uTime: this.domeU.uTime };
  private size = new THREE.Vector2();
  private m = new THREE.Matrix4();
  // declutter: owner, rank and screen box of every bar this frame
  private owners: (BarOwner | null)[] = new Array<BarOwner | null>(MAX_BARS).fill(null);
  private rank = new Float32Array(MAX_BARS);
  private box = new Float32Array(MAX_BARS * 4);
  private order: number[] = [];
  private placed = new Int32Array(MAX_BARS);
  private byRank = (a: number, b: number): number => this.rank[b] - this.rank[a];
  private v = new THREE.Vector3();
  private dt = 0;

  constructor(private engine: EngineApi, materials: MaterialLibraryApi, parent: THREE.Object3D) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.bars = new Pool(quad, new THREE.ShaderMaterial({
      uniforms: this.barU, vertexShader: BAR_VERT, fragmentShader: BAR_FRAG, transparent: true, depthWrite: false, depthTest: true, toneMapped: false,
    }), MAX_BARS, { iPos: 4, iData: 4, iKind: 4, iMark: 1 }, 'enemy_bars');
    this.bars.mesh.renderOrder = 60;

    const sphere = new THREE.IcosahedronGeometry(1, 9);
    this.domeU.uDepthP = engine.depthParams;
    this.domes = new Pool(sphere, new THREE.ShaderMaterial({
      uniforms: this.domeU, vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, ...PREMUL,
    }), MAX_DOMES, { iPos: 4, iLook: 4, iRip0: 4, iRip1: 4, iSlot: 1 }, 'enemy_domes');
    this.domes.mesh.renderOrder = 20;

    const flat = new THREE.PlaneGeometry(2, 2);
    flat.rotateX(-Math.PI / 2);
    this.sigils = new Pool(flat, new THREE.ShaderMaterial({
      uniforms: this.sigilU, vertexShader: SIGIL_VERT, fragmentShader: SIGIL_FRAG, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, ...PREMUL,
    }), MAX_SIGILS, { iPos: 4, iLook: 4 }, 'enemy_sigils');
    this.sigils.mesh.renderOrder = 5;

    const slab = new THREE.Mesh(moundGeometry(), new THREE.MeshStandardMaterial({ name: 'basalt' }));
    slab.userData.evSpace = 'object'; // it moves: the surface pattern must travel with it
    materials.apply(slab);
    this.mounds = new THREE.InstancedMesh(slab.geometry, slab.material, MAX_MOUNDS);
    this.mounds.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mounds.castShadow = this.mounds.receiveShadow = true;
    this.mounds.frustumCulled = false;
    this.mounds.name = 'enemy_mounds';
    parent.add(this.bars.mesh, this.domes.mesh, this.sigils.mesh, this.mounds);
  }

  /** Bar colours for the current setting; does something only when it changed. */
  setColorblind(on: boolean): void {
    if (this.safe === on) return;
    this.safe = on;
    const c = stateColors({ colorblind: on }), u = this.barU;
    u.uHealthy.value.set(c.hull.healthy); u.uCritical.value.set(c.hull.critical); u.uElite.value.set(c.hull.elite); u.uShield.value.set(c.hull.shield);
    u.uStatus.value[0].set(c.status.slowed); u.uStatus.value[1].set(c.status.stunned); u.uStatus.value[2].set(c.status.healing);
  }

  begin(dt: number, realDt = dt): void {
    this.domeU.uTime.value += dt;
    this.dt = realDt;
    this.bars.begin(); this.domes.begin(); this.sigils.begin();
    this.moundN = 0;
    this.domeU.uShellN.value = 0;
  }

  /** `must`: always shown in full (elites, bosses, the unit under the pointer). `slim`: short thin bar of a small kind. `mark`: 1 slowed, 2 stunned, 3 being healed. */
  bar(owner: BarOwner, x: number, y: number, z: number, width: number, hp: number, shield: number, lag: number, alpha: number, elite: boolean, segments: number, hasShield: boolean, slim: boolean, must: boolean, mark: 0 | 1 | 2 | 3 = 0): void {
    const p = this.bars, i = p.n * 4;
    if (p.n >= p.cap) return;
    const [a, b, c, m] = p.data;
    m[p.n] = mark;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = width;
    b[i] = hp; b[i + 1] = shield; b[i + 2] = lag; b[i + 3] = alpha;
    c[i] = elite ? 1 : 0; c[i + 1] = segments; c[i + 2] = hasShield ? 1 : 0; c[i + 3] = slim ? 1 : 0;
    this.owners[p.n] = owner;
    // big units first; a bar that is showing keeps its place, or neighbours would take turns
    this.rank[p.n] = must ? 1e6 + width : width * 4 + (owner.barRoom > 0.5 ? 6 : 0) + ((owner.id * 0.618034) % 1);
    p.n++;
  }

  /**
   * A packed group shows a few clear bars instead of a wall of them: the highest rank takes its place on the screen,
   * whatever would overlap it fades out until there is room.
   */
  private declutter(): void {
    const p = this.bars, n = p.n, [pos, look, kind, mark] = p.data, cam = this.engine.camera, B = this.box, order = this.order;
    const h = this.size.y, k = h / 1080, py = cam.projectionMatrix.elements[5] * h * 0.5;
    order.length = n;
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      order[i] = i;
      const v = this.v.set(pos[o], pos[o + 1], pos[o + 2]).applyMatrix4(cam.matrixWorldInverse), z = Math.max(-v.z, 0.1), slim = kind[o + 3] > 0.5;
      const w = Math.min((slim ? 60 : 92) * k, Math.max((slim ? 17 : 24) * k, (pos[o + 3] * py) / z));
      B[o] = (v.x * py) / z; B[o + 1] = (v.y * py) / z; B[o + 2] = w * 0.5 + (mark[i] > 0 ? 6 * k : 0); B[o + 3] = Math.max(slim ? 5 : 7, w * 0.17);
    }
    order.sort(this.byRank);
    let m = 0;
    const ease = 1 - Math.exp(-ROOM_RATE * this.dt);
    for (let r = 0; r < n; r++) {
      const i = order[r], o = i * 4, own = this.owners[i]!;
      let free = true;
      if (this.rank[i] < 1e6) for (let j = 0; j < m && free; j++) {
        const q = this.placed[j] * 4;
        // more air above and below than at the sides: bars stack into a ladder along a path that climbs the screen
        free = Math.abs(B[o] - B[q]) > B[o + 2] + B[q + 2] + 3 * k || Math.abs(B[o + 1] - B[q + 1]) > (B[o + 3] + B[q + 3]) * 1.5;
      }
      if (free) this.placed[m++] = i;
      own.barRoom += ((free ? 1 : 0) - own.barRoom) * (this.rank[i] >= 1e6 ? 1 : ease);
      look[o + 3] *= own.barRoom < 0.02 ? 0 : own.barRoom;
      this.owners[i] = null;
    }
  }

  /** `rip` holds two ripples: direction xyz + age. */
  dome(x: number, y: number, z: number, radius: number, strength: number, kind: 0 | 1 | 2, seed: number, rip: Float32Array | null): void {
    const p = this.domes, i = p.n * 4;
    if (p.n >= p.cap || strength < 0.01) return;
    const [a, b, c, d, slot] = p.data;
    const n = this.domeU.uShellN.value;
    slot[p.n] = -1;
    if (kind !== 2 && n < MAX_SHELLS) {
      this.domeU.uShell.value[n].set(x, y, z, radius);
      this.domeU.uShellK.value[n] = Math.min(1, strength);
      slot[p.n] = n;
      this.domeU.uShellN.value = n + 1;
    }
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = radius;
    this.bubbleK[p.n] = strength;
    b[i] = strength; b[i + 1] = kind === 2 ? 5 : radius * 1.6; b[i + 2] = kind; b[i + 3] = seed;
    for (let k = 0; k < 4; k++) { c[i + k] = rip ? rip[k] : k === 3 ? 9 : 0; d[i + k] = rip ? rip[4 + k] : k === 3 ? 9 : 0; }
    p.n++;
  }

  sigil(x: number, y: number, z: number, radius: number, alpha: number, kind: 0 | 1, seed: number): void {
    const p = this.sigils, i = p.n * 4;
    if (p.n >= p.cap) return;
    const [a, b] = p.data;
    a[i] = x; a[i + 1] = y; a[i + 2] = z; a[i + 3] = radius;
    b[i] = alpha; b[i + 1] = kind; b[i + 2] = seed; b[i + 3] = 0;
    p.n++;
  }

  mound(x: number, y: number, z: number, yaw: number, size: number, height: number): void {
    if (this.moundN >= MAX_MOUNDS || height < 0.02) return;
    this.m.makeRotationY(yaw);
    const e = this.m.elements;
    for (let k = 0; k < 3; k++) { e[k] *= size; e[4 + k] *= size * height; e[8 + k] *= size; }
    e[12] = x; e[13] = y; e[14] = z;
    this.mounds.setMatrixAt(this.moundN++, this.m);
  }

  /** Skin-tight bubbles of a packed group share one bubble's worth of light, more or less. */
  private thinBubbles(): void {
    const p = this.domes, [pos, look, , , slot] = p.data;
    for (let i = 0; i < p.n; i++) {
      if (slot[i] >= 0 || look[i * 4 + 2] < 1.5) continue;
      const x = pos[i * 4], y = pos[i * 4 + 1], z = pos[i * 4 + 2], r = pos[i * 4 + 3];
      let crowd = 0;
      for (let j = 0; j < p.n; j++) {
        if (j === i || look[j * 4 + 2] < 1.5) continue;
        const d = Math.hypot(pos[j * 4] - x, pos[j * 4 + 1] - y, pos[j * 4 + 2] - z) / (r + pos[j * 4 + 3]);
        if (d < 1) crowd += (1 - d) * Math.min(1, this.bubbleK[j]);
      }
      look[i * 4] = this.bubbleK[i] / (1 + crowd * 1.6);
    }
  }

  end(): void {
    this.thinBubbles();
    this.engine.renderer.getDrawingBufferSize(this.size);
    this.barU.uView.value.set(this.size.x, this.size.y, 0, 0);
    this.declutter();
    const d = this.engine.getDepthTexture();
    this.domeU.uDepth.value = d;
    this.domeU.uHasDepth.value = d ? 1 : 0;
    this.bars.end(); this.domes.end(); this.sigils.end();
    this.mounds.count = this.moundN;
    this.mounds.visible = this.moundN > 0;
    if (this.moundN) this.mounds.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const p of [this.bars, this.domes, this.sigils]) { p.mesh.removeFromParent(); p.dispose(); }
    this.mounds.removeFromParent();
    this.mounds.geometry.dispose();
    this.mounds.dispose();
  }
}
