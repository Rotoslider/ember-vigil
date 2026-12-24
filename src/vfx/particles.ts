/**
 * GPU-instanced, stateless particles. The CPU only writes 20 floats per particle at spawn into a
 * ring buffer; all motion (drag, gravity, wind, curl turbulence, analytic ground bounce), colour /
 * size / additivity-over-life curves, flipbook blending, velocity stretch and lighting are
 * evaluated in the shaders. Per-type parameters live in one float "type texture" row.
 *
 * Output is premultiplied with a per-particle additivity (rgb·a, a·(1−add)) so fire can cool into
 * smoke inside one draw call.
 */
import * as THREE from 'three';
import { LAYERS } from '../core/engine';
import { SPRITES, type SpriteName } from './atlas';

export type ColorStop = readonly [t: number, hex: number, intensity: number, alpha: number];
export type CurveStop = readonly [t: number, v: number];

export interface ParticleTypeDef {
  sprite: SpriteName;
  /** life: play the flipbook once over life; random: one random frame; loop: cycle at fps. */
  frames?: 'life' | 'random' | 'loop';
  fps?: number;
  /** frames 'life': skip this fraction of the flipbook at birth (flames that start already torn open). */
  start?: number;
  facing?: 'billboard' | 'stretch' | 'ground' | 'upright';
  /** Colour (hex sRGB × HDR intensity) and alpha over life. */
  ramp: readonly ColorStop[];
  /** Size multiplier over life. */
  size?: readonly CurveStop[];
  /** Additivity: 1 = additive glow, 0 = alpha-blended. Number or curve over life. */
  add?: number | readonly CurveStop[];
  gravity?: number;
  drag?: number;
  /** Ground restitution (0 = no ground collision). Bouncing particles ignore drag. */
  bounce?: number;
  friction?: number;
  /** Curl turbulence: displacement amplitude (m), spatial frequency (1/m), scroll speed. */
  turb?: readonly [number, number, number];
  /** Velocity stretch in seconds of travel (facing: 'stretch'). */
  stretch?: number;
  /** Height / width. */
  aspect?: number;
  /** 0–1: how much scene lighting (sun, ambient, flash lights) affects the sprite. */
  lit?: number;
  /** Extra white-hot boost driven by the sprite's detail/heat channel. */
  hot?: number;
  /** 0–1: how much the sprite's detail channel modulates colour. */
  detail?: number;
  /** 0–1 black-body shaping by the heat channel (white-yellow core → orange → red edges). */
  body?: number;
  /** Soft fade distance (m) against the ground plane / scene depth; negative = fraction of the particle's size. */
  soft?: number;
  /** 0–1 wind influence. */
  wind?: number;
  /** back = drawn first (smoke, debris), front = drawn on top (fire, sparks), distort = refraction pass. */
  layer?: 'back' | 'front' | 'distort';
}

const RAMP_W = 64;
const TEX_W = 136;
const MAX_TYPES = 256;
const FACING = { billboard: 0, stretch: 1, ground: 2, upright: 3 } as const;
const FRAME_MODE = { life: 0, random: 1, loop: 2 } as const;
export const PARTICLE_LAYER = { back: 0, front: 1, distort: 2 } as const;

function sampleCurve(stops: readonly CurveStop[], t: number): number {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const a = stops[i - 1], b = stops[i];
      const k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * k;
    }
  }
  return stops[stops.length - 1][1];
}

/** Registry that bakes ParticleTypeDefs into rows of a float texture. */
export class ParticleTypes {
  readonly data = new Float32Array(TEX_W * MAX_TYPES * 4);
  readonly texture: THREE.DataTexture;
  readonly layerOf = new Uint8Array(MAX_TYPES);
  private map = new Map<ParticleTypeDef, number>();
  private count = 0;

  constructor() {
    this.texture = new THREE.DataTexture(this.data, TEX_W, MAX_TYPES, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
  }

  register(def: ParticleTypeDef): number {
    const hit = this.map.get(def);
    if (hit !== undefined) return hit;
    if (this.count >= MAX_TYPES) throw new Error('vfx: too many particle types');
    const row = this.count++;
    this.map.set(def, row);
    const d = this.data;
    const base = row * TEX_W * 4;
    const c0 = new THREE.Color(), c1 = new THREE.Color();
    const sizeCurve = def.size ?? [[0, 1], [1, 1]];
    const addDefault = def.layer === 'back' ? 0 : 1;
    const addCurve: readonly CurveStop[] = typeof def.add === 'number' ? [[0, def.add], [1, def.add]] : def.add ?? [[0, addDefault], [1, addDefault]];
    for (let x = 0; x < RAMP_W; x++) {
      const t = x / (RAMP_W - 1);
      const st = def.ramp;
      let i = 1;
      while (i < st.length - 1 && t > st[i][0]) i++;
      const a = st[Math.max(0, i - 1)], b = st[Math.min(st.length - 1, i)];
      const k = st.length === 1 ? 0 : Math.min(1, Math.max(0, (t - a[0]) / Math.max(1e-6, b[0] - a[0])));
      c0.setHex(a[1]);
      c1.setHex(b[1]);
      const ia = a[2], ib = b[2];
      const o = base + x * 4;
      d[o] = c0.r * ia + (c1.r * ib - c0.r * ia) * k;
      d[o + 1] = c0.g * ia + (c1.g * ib - c0.g * ia) * k;
      d[o + 2] = c0.b * ia + (c1.b * ib - c0.b * ia) * k;
      d[o + 3] = a[3] + (b[3] - a[3]) * k;
      const q = base + (RAMP_W + x) * 4;
      d[q] = sampleCurve(sizeCurve, t);
      d[q + 1] = sampleCurve(addCurve, t);
    }
    const sp = SPRITES[def.sprite];
    const mode = def.frames ?? (sp[1] > 1 ? (def.sprite === 'flame' ? 'life' : 'random') : 'random');
    const p = base + RAMP_W * 2 * 4;
    const layer = def.layer ?? (addCurve[0][1] > 0.5 ? 'front' : 'back');
    this.layerOf[row] = PARTICLE_LAYER[layer];
    // P0
    d[p] = sp[0]; d[p + 1] = sp[1]; d[p + 2] = FRAME_MODE[mode]; d[p + 3] = def.fps ?? 12;
    // P1
    d[p + 4] = FACING[def.facing ?? 'billboard']; d[p + 5] = def.gravity ?? 0; d[p + 6] = def.drag ?? 0; d[p + 7] = def.bounce ?? 0;
    // P2
    d[p + 8] = def.turb?.[0] ?? 0; d[p + 9] = def.turb?.[1] ?? 0.1; d[p + 10] = def.turb?.[2] ?? 0.1; d[p + 11] = def.stretch ?? 0;
    // P3
    d[p + 12] = def.lit ?? 0; d[p + 13] = def.hot ?? 0; d[p + 14] = def.soft ?? 0; d[p + 15] = def.wind ?? 0;
    // P4
    d[p + 16] = def.friction ?? 0.6; d[p + 17] = def.aspect ?? 1; d[p + 18] = def.detail ?? (def.sprite === 'flame' ? 1 : 0); d[p + 19] = def.body ?? 0;
    // P5
    d[p + 20] = def.start ?? 0;
    this.texture.needsUpdate = true;
    return row;
  }
}

export const PARTICLE_VERT = /* glsl */ `
uniform float uTime, uRealTime, uClearTime, uViewH;
uniform sampler2D uTypeTex;
uniform highp sampler3D uCurl;
uniform vec3 uWind;
uniform vec3 uSunDir, uAmbSky, uAmbGnd;
uniform vec4 uFlashPos[4];
uniform vec3 uFlashCol[4];
attribute vec4 a0; attribute vec4 a1; attribute vec4 a2; attribute vec4 a3; attribute vec4 a4;
varying vec2 vUvA; varying vec2 vUvB;
varying vec4 vColor;
varying vec4 vMix;      // frame blend, additivity, lit, hot
varying vec4 vLight;    // sun dir in sprite space xyz, detail amount
varying vec3 vAmb;      // ambient + flash light
varying vec4 vLocal;    // corner xy (-1..1), ground fade, flip
varying vec3 vDepth;    // view depth, soft distance, black-body amount

vec4 tfetch(int x, int row){ return texelFetch(uTypeTex, ivec2(x, row), 0); }
vec3 curl3(vec3 q){ return textureLod(uCurl, q, 0.0).xyz*2.0 - 1.0; }

vec3 ballistic(float t, vec3 p0, vec3 v, float g, float rest, float fric, float gy){
  float h0 = max(p0.y - gy, 0.0);
  float disc = v.y*v.y + 2.0*g*h0;
  float vImp = sqrt(disc);
  float t1 = (v.y + vImp)/g;
  if (t < t1) return p0 + v*t - vec3(0.0, 0.5*g*t*t, 0.0);
  float v1 = vImp*rest;
  float tau = t - t1;
  float A = 2.0*v1/g;
  vec2 hp = p0.xz + v.xz*t1;
  float x = 1.0 - tau*(1.0-rest)/max(A, 1e-5);
  float fr = fric*rest;
  if (x <= 0.02 || v1 < 0.25){
    float tot = fric*A/(1.0 - fr);
    return vec3(hp.x + v.x*tot, gy, hp.y + v.z*tot);
  }
  float n = floor(log(x)/log(rest));
  float rn = pow(rest, n);
  float Sn = A*(1.0-rn)/(1.0-rest);
  float tl = tau - Sn;
  float vn = v1*rn;
  float y = vn*tl - 0.5*g*tl*tl;
  float horiz = fric*A*(1.0 - pow(fr, n))/(1.0 - fr) + pow(fric, n+1.0)*tl;
  return vec3(hp.x + v.x*horiz, gy + max(y, 0.0), hp.y + v.z*horiz);
}

vec3 simulate(float t, vec3 p0, vec3 v0, vec4 P1, vec4 P2, float windK, float fric, float gy, float seed){
  vec3 p;
  if (P1.w > 0.0){
    p = ballistic(t, p0, v0, max(P1.y, 0.5), P1.w, fric, gy);
  } else {
    float k = P1.z;
    float e = k > 1e-3 ? (1.0 - exp(-k*t))/k : t;
    p = p0 + v0*e;
    float ge = k > 1e-3 ? (t - e)/k : 0.5*t*t;
    p.y -= P1.y*ge;
    float kw = max(k, 0.7);
    p += uWind*windK*(t - (1.0 - exp(-kw*t))/kw);
  }
  if (P2.x > 0.0){
    vec3 q = p*P2.y + vec3(0.0, -t*P2.z, 0.0) + seed*7.31;
    vec3 c = curl3(q) + 0.5*curl3(q*2.07 + 0.41);
    p += c*P2.x*(1.0 - exp(-t*1.8));
  }
  return p;
}

void main(){
  float t = uTime - a0.w;
  float life = a1.w;
  float age = t/life;
  float gone = a4.w > 0.0 ? (uRealTime - a4.w)/0.35 : 0.0; // released during a pause: fades in real time
  if (t < 0.0 || age >= 1.0 || gone >= 1.0 || a0.w < uClearTime){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  int row = int(a2.w + 0.5);
  vec4 P0 = tfetch(128, row), P1 = tfetch(129, row), P2 = tfetch(130, row), P3 = tfetch(131, row), P4 = tfetch(132, row);
  float seed = a2.z;
  float fx = age*63.0; int ix = int(floor(fx)); float ff = fx - float(ix); int ix1 = min(ix+1, 63);
  vec4 ramp = mix(tfetch(ix, row), tfetch(ix1, row), ff);
  vec4 curve = mix(tfetch(64+ix, row), tfetch(64+ix1, row), ff);

  vec3 p = simulate(t, a0.xyz, a1.xyz, P1, P2, P3.w, P4.x, a4.x, seed);
  float size = a2.x*curve.r;
  float alpha = ramp.a*a3.a*(1.0 - max(gone, 0.0));

  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec4 mvc = viewMatrix*vec4(p, 1.0);
  float px = size*projectionMatrix[1][1]/max(-mvc.z, 0.1)*uViewH*0.5;
  if (px < 1.6){ float k = 1.6/max(px, 0.05); size *= k; alpha /= k; }

  vec2 c = position.xy;
  float rot = a2.y + a4.y*t;
  float cs = cos(rot), sn = sin(rot);
  vec3 ax, ay; float sx = size, sy = size*P4.y;
  int facing = int(P1.x + 0.5);
  if (facing == 1){
    vec3 pp = simulate(t - 0.016, a0.xyz, a1.xyz, P1, P2, P3.w, P4.x, a4.x, seed);
    vec3 vel = (p - pp)/0.016; float sp = length(vel);
    vec3 toCam = normalize(cameraPosition - p);
    vec3 d = sp > 1e-3 ? vel/sp : camU;
    vec3 side = cross(d, toCam); float sl = length(side);
    ax = sl > 1e-3 ? side/sl : camR; ay = d;
    sy = size*P4.y + sp*P2.w;
    p -= d*sy*0.35;
  } else if (facing == 2){
    ax = vec3(cs, 0.0, sn); ay = vec3(sn, 0.0, -cs);
  } else if (facing == 3){
    ay = vec3(0.0, 1.0, 0.0); vec3 h = cross(ay, cameraPosition - p); float hl = length(h); ax = hl > 1e-3 ? h/hl : camR;
  } else {
    ax = camR*cs + camU*sn; ay = -camR*sn + camU*cs;
  }
  vec3 az = cross(ax, ay);
  vec3 wp = p + ax*(c.x*sx) + ay*(c.y*sy);
  vec4 mv = viewMatrix*vec4(wp, 1.0);
  gl_Position = projectionMatrix*mv;

  float fc = P0.y; float fA, fB, bl;
  int mode = int(P0.z + 0.5);
  if (mode == 0){ float f = mix(tfetch(133, row).x, 1.0, age)*(fc - 1.0); fA = floor(f); fB = min(fA + 1.0, fc - 1.0); bl = f - fA; }
  else if (mode == 1){ fA = floor(fract(seed*7.77)*fc); fB = fA; bl = 0.0; }
  else { float f = mod(t*P0.w + seed*fc, fc); fA = floor(f); fB = mod(fA + 1.0, fc); bl = f - fA; }
  vec2 uv = position.xy + 0.5;
  float flip = (fract(seed*13.7) > 0.5 && facing != 1) ? -1.0 : 1.0;
  if (flip < 0.0) uv.x = 1.0 - uv.x;
  fA += P0.x; fB += P0.x;
  vUvA = (vec2(mod(fA, 8.0), floor(fA/8.0)) + uv)/8.0;
  vUvB = (vec2(mod(fB, 8.0), floor(fB/8.0)) + uv)/8.0;

  vColor = vec4(ramp.rgb*a3.rgb, alpha);
  vMix = vec4(bl, curve.g, P3.x, P3.y);
  vLight = vec4(dot(uSunDir, ax), dot(uSunDir, ay), dot(uSunDir, az), P4.z);
  vec3 nC = normalize(ax*(c.x*1.8) + ay*(c.y*1.8) + az*0.75);
  vec3 amb = mix(uAmbGnd, uAmbSky, nC.y*0.5 + 0.5);
  if (P3.x > 0.0){
    for (int i = 0; i < 4; i++){
      vec3 L = uFlashPos[i].xyz - wp; float d2 = dot(L, L); float r = uFlashPos[i].w;
      float att = max(0.0, 1.0 - d2/(r*r)); att = att*att/(1.0 + d2*0.08);
      amb += uFlashCol[i]*att*(dot(nC, L*inversesqrt(d2 + 1e-4))*0.5 + 0.5);
    }
  }
  vAmb = amb;
  if (P3.z < 0.0) P3.z *= -size;
  // ground sprites: bias toward the camera so large flat rings don't z-fight with the terrain
  if (facing == 2) gl_Position.z -= 0.0004*gl_Position.w;
  float gfade = (P3.z > 0.0 && facing != 2) ? (wp.y - a4.x)/P3.z + 0.15 : 1.0;
  vLocal = vec4(c*2.0, gfade, flip);
  vDepth = vec3(-mv.z, P3.z, P4.w);
}`;

const FRAG_COMMON = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec3 uSunCol;
uniform vec3 uFogColor; uniform float uFogDensity;
#ifdef SOFT_DEPTH
uniform sampler2D uDepthTex; uniform vec4 uDepthParams;
#endif
varying vec2 vUvA; varying vec2 vUvB;
varying vec4 vColor; varying vec4 vMix; varying vec4 vLight; varying vec3 vAmb; varying vec4 vLocal; varying vec3 vDepth;
float softFade(){
  float f = clamp(vLocal.z, 0.0, 1.0);
#ifdef SOFT_DEPTH
  if (vDepth.y > 0.0){
    float d = texture2D(uDepthTex, gl_FragCoord.xy*uDepthParams.zw).x;
    float zn = d*2.0 - 1.0;
    float sceneZ = 2.0*uDepthParams.x*uDepthParams.y/(uDepthParams.y + uDepthParams.x - zn*(uDepthParams.y - uDepthParams.x));
    f = min(f + 1.0, clamp((sceneZ - vDepth.x)/vDepth.y, 0.0, 1.0));
  }
#endif
  return f;
}`;

export const PARTICLE_FRAG = /* glsl */ `
${FRAG_COMMON}
void main(){
  vec4 tex = mix(texture2D(uAtlas, vUvA), texture2D(uAtlas, vUvB), vMix.x);
  float a = tex.a*vColor.a*softFade();
  if (!(a >= 0.003)) discard;
  vec3 shape = mix(vec3(tex.r), pow(vec3(tex.r), vec3(0.6, 1.05, 2.2))*vec3(1.1, 1.05, 0.8), vDepth.z);
  vec3 col = vColor.rgb*mix(vec3(1.0), shape, vLight.w);
  col += mix(vColor.rgb, mix(vec3(1.0), vec3(1.0, 0.56, 0.13), vDepth.z)*max(vColor.r, max(vColor.g, vColor.b)), 0.6)*vMix.w*tex.r*tex.r*tex.r;
  if (vMix.z > 0.0){
    vec2 nxy = (tex.gb - 0.5)*2.0; nxy.x *= vLocal.w;
    vec3 n = normalize(vec3(nxy*0.9 + vLocal.xy*0.75, 0.9));
    float ndl = dot(n, vLight.xyz);
    float wrap = clamp(ndl*0.62 + 0.38, 0.0, 1.0);
    vec3 light = vAmb + uSunCol*wrap*wrap*mix(0.6, 1.0, tex.r);
    col = mix(col, col*light, vMix.z);
  }
  float fog = 1.0 - exp(-uFogDensity*uFogDensity*vDepth.x*vDepth.x);
  col = mix(col, uFogColor*(1.0 - vMix.y), fog);
  gl_FragColor = vec4(clamp(col, 0.0, 64.0), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb*a, a*(1.0 - vMix.y));
}`;

/** Refraction sprites: writes a signed screen-space offset (RG) into the distortion buffer. */
export const DISTORT_FRAG = /* glsl */ `
${FRAG_COMMON}
void main(){
  vec4 tex = mix(texture2D(uAtlas, vUvA), texture2D(uAtlas, vUvB), vMix.x);
  float a = tex.a*vColor.a*softFade();
  if (a < 0.003) discard;
  vec2 dir = (tex.gb - 0.5)*2.0 + vLocal.xy*0.35;
  gl_FragColor = vec4(dir*a*vColor.r, 0.0, a);
}`;

export interface ParticleShared {
  uTime: { value: number };
  /** Seconds that also pass while the game is paused. */
  uRealTime: { value: number };
  uClearTime: { value: number };
  uViewH: { value: number };
  uTypeTex: { value: THREE.Texture };
  uCurl: { value: THREE.Texture };
  uAtlas: { value: THREE.Texture };
  uWind: { value: THREE.Vector3 };
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uAmbSky: { value: THREE.Color };
  uAmbGnd: { value: THREE.Color };
  uFlashPos: { value: THREE.Vector4[] };
  uFlashCol: { value: THREE.Vector3[] };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
  uDepthTex: { value: THREE.Texture | null };
  uDepthParams: { value: THREE.Vector4 };
}

export const FLOATS = 20;

export class ParticleMesh {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly capacity: number;
  private data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geometry: THREE.InstancedBufferGeometry;
  private cursor = 0;
  /** Start / length of the span written since the GPU last received data (update() may run several times per render). */
  private uploadStart = 0;
  private pending = 0;
  private emitted = 0;
  private touched = false;
  private filled = 0;
  private r0 = { start: 0, count: 0 };
  private r1 = { start: 0, count: 0 };
  /** Total particles ever emitted (stats). */
  total = 0;

  constructor(capacity: number, shared: ParticleShared, kind: 'back' | 'front' | 'distort', renderOrder: number) {
    this.capacity = capacity;
    this.data = new Float32Array(capacity * FLOATS);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, FLOATS, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.buffer.onUpload(() => { this.uploadStart = this.cursor; this.pending = 0; });
    for (let i = 0; i < 5; i++) geo.setAttribute('a' + i, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4));
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = geo;
    const distort = kind === 'distort';
    this.material = new THREE.ShaderMaterial({
      uniforms: shared as unknown as Record<string, THREE.IUniform>,
      vertexShader: PARTICLE_VERT,
      fragmentShader: distort ? DISTORT_FRAG : PARTICLE_FRAG,
      transparent: true, depthWrite: false, depthTest: true,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor, blendDst: distort ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: distort ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.matrixAutoUpdate = false;
    if (distort) this.mesh.layers.set(LAYERS.DISTORTION);
    else this.mesh.layers.enable(LAYERS.FX);
  }

  /** Write one particle. No allocations. */
  emit(
    type: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, t0: number, life: number,
    size: number, rot: number, spin: number, r: number, g: number, b: number, a: number, groundY: number, seed: number, owner: number,
  ): void {
    const d = this.data;
    const o = this.cursor * FLOATS;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = t0;
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = size; d[o + 9] = rot; d[o + 10] = seed; d[o + 11] = type;
    d[o + 12] = r; d[o + 13] = g; d[o + 14] = b; d[o + 15] = a;
    d[o + 16] = groundY; d[o + 17] = spin; d[o + 18] = owner; d[o + 19] = 0;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.emitted++;
    this.total++;
  }

  /** Fade out, in real time, what `owner` has in the air (its particles stand still while the game is paused). */
  release(owner: number, time: number, realTime: number): void {
    const d = this.data;
    let any = false;
    for (let i = 0, n = Math.min(this.capacity, this.filled + this.emitted); i < n; i++) {
      const o = i * FLOATS;
      if (d[o + 18] !== owner || d[o + 19] > 0 || d[o + 3] + d[o + 7] <= time) continue;
      d[o + 19] = Math.max(realTime, 1e-3);
      any = true;
    }
    if (any) { this.pending = this.capacity; this.touched = true; } // scattered slots: upload the whole buffer once
  }

  /** Upload what was written this frame. */
  flush(): void {
    if (this.emitted === 0 && !this.touched) return;
    this.touched = false;
    const cap = this.capacity;
    this.filled = Math.min(cap, this.filled + this.emitted);
    this.pending = Math.min(cap, this.pending + this.emitted);
    this.emitted = 0;
    this.geometry.instanceCount = this.filled;
    const ranges = this.buffer.updateRanges;
    ranges.length = 0;
    const n = this.pending;
    if (n < cap) {
      const s = this.uploadStart;
      this.r0.start = s * FLOATS; this.r0.count = Math.min(n, cap - s) * FLOATS;
      ranges.push(this.r0);
      if (s + n > cap) {
        this.r1.start = 0; this.r1.count = (n - (cap - s)) * FLOATS;
        ranges.push(this.r1);
      }
    }
    this.buffer.needsUpdate = true;
  }

  setSoftDepth(on: boolean): void {
    const has = this.material.defines?.SOFT_DEPTH !== undefined;
    if (on === has) return;
    if (on) this.material.defines = { ...(this.material.defines ?? {}), SOFT_DEPTH: '' };
    else if (this.material.defines) delete this.material.defines.SOFT_DEPTH;
    this.material.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
