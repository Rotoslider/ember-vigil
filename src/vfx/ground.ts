/**
 * Ground-aligned effects: expanding shockwave rings (colour + a refraction twin on
 * LAYERS.DISTORTION) and instanced fading decals (scorch, crater, creep, glow ring).
 */
import * as THREE from 'three';
import { LAYERS } from '../core/engine';
import type { LineShared } from './lines';

const QUAD = new Float32Array([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1]);
const QUAD_IDX = [0, 2, 1, 0, 3, 2];

function instGeo(buffer: THREE.InstancedInterleavedBuffer, names: string[]): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(QUAD, 3));
  geo.setIndex(QUAD_IDX);
  names.forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
  geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return geo;
}

// ───────────────────────────────────────────── shockwaves
const SW_VERT = /* glsl */ `
uniform float uTime;
attribute vec4 iPos; attribute vec4 iPar; attribute vec4 iCol; // iPar: radius, duration, distortion, seed
varying vec4 vCol; varying vec4 vP; // local xz (m), radius, age
varying vec3 vQ; // seed, distortion, full radius
varying vec2 vDir;
void main(){
  float age = (uTime - iPos.w)/iPar.y;
  if (age < 0.0 || age >= 1.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float e = 1.0 - pow(1.0 - age, 3.0);
  float R = iPar.x*e;
  float ext = R*1.08 + 0.6;
  vec3 wp = iPos.xyz + vec3(position.x*ext, 0.06, position.z*ext);
  gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
  gl_Position.z -= 0.0004*gl_Position.w;
  vec4 cc = projectionMatrix*viewMatrix*vec4(iPos.xyz, 1.0);
  vDir = gl_Position.xy/gl_Position.w - cc.xy/cc.w;
  vCol = iCol; vP = vec4(position.xz*ext, R, age); vQ = vec3(iPar.w, iPar.z, iPar.x);
}`;
const SW_FRAG = /* glsl */ `
uniform float uTime; uniform sampler2D uNoise;
varying vec4 vCol; varying vec4 vP; varying vec3 vQ; varying vec2 vDir;
void main(){
  float r = length(vP.xy); float R = vP.z; float age = vP.w;
  float an = atan(vP.y, vP.x);
  float n = texture2D(uNoise, vec2(an*0.159 + vQ.x, r*0.05 - uTime*0.2)).r;
  float n2 = texture2D(uNoise, vec2(an*0.477 + vQ.x*2.0, r*0.11)).g;
  float w = max(0.16, vQ.z*0.035);
  float d = r - R;
  float edge = exp(-(d*d)/(w*w));
  float trail = d < 0.0 ? exp(d/(w*4.0 + vQ.z*0.07))*0.3*(0.4 + 0.9*n) : 0.0;
  float fade = pow(1.0 - age, 1.6);
#ifdef DISTORT
  float prof = (edge + trail*0.6)*fade*vQ.y;
  vec2 dir = normalize(vDir + 1e-5);
  gl_FragColor = vec4(dir*prof*0.035, 0.0, prof);
#else
  float I = (edge*(0.25 + 0.9*n2) + trail)*fade;
  vec3 col = vCol.rgb*I*1.7 + vec3(1.0)*edge*edge*n2*fade*0.8;
  float a = clamp(I, 0.0, 1.0)*vCol.a;
  if (!(a >= 0.003)) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb*a, 0.0);
#endif
}`;

export class Shockwaves {
  readonly mesh: THREE.Mesh;
  readonly distortMesh: THREE.Mesh;
  private data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geometry: THREE.InstancedBufferGeometry;
  private cursor = 0;
  private filled = 0;
  private dirty = false;
  readonly capacity = 128;

  constructor(shared: LineShared) {
    this.data = new Float32Array(this.capacity * 12);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, 12, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry = instGeo(this.buffer, ['iPos', 'iPar', 'iCol']);
    const mk = (distort: boolean): THREE.ShaderMaterial => new THREE.ShaderMaterial({
      uniforms: shared as unknown as Record<string, THREE.IUniform>, defines: distort ? { DISTORT: '' } : {},
      vertexShader: SW_VERT, fragmentShader: SW_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: distort ? THREE.OneFactor : THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(this.geometry, mk(false));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 3; this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.enable(LAYERS.FX);
    this.distortMesh = new THREE.Mesh(this.geometry, mk(true));
    this.distortMesh.frustumCulled = false; this.distortMesh.matrixAutoUpdate = false;
    this.distortMesh.layers.set(LAYERS.DISTORTION);
  }
  add(time: number, x: number, y: number, z: number, radius: number, duration: number, r: number, g: number, b: number, a: number, distortion: number, seed: number): void {
    const d = this.data, o = this.cursor * 12;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = time;
    d[o + 4] = radius; d[o + 5] = duration; d[o + 6] = distortion; d[o + 7] = seed;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = a;
    this.cursor = (this.cursor + 1) % this.capacity;
    this.filled = Math.min(this.capacity, this.filled + 1);
    this.dirty = true;
  }
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.geometry.instanceCount = this.filled;
    this.buffer.needsUpdate = true;
  }
  clear(): void { this.filled = 0; this.cursor = 0; this.geometry.instanceCount = 0; }
  dispose(): void {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    (this.distortMesh.material as THREE.Material).dispose();
  }
}

// ───────────────────────────────────────────── decals
export const DECAL_KINDS = { scorch: 0, crater: 1, creep: 2, glow_ring: 3 } as const;

const DC_VERT = /* glsl */ `
uniform float uTime;
attribute vec4 iPos; attribute vec4 iPar; attribute vec4 iCol; // iPos.w rotation; iPar: size, t0, life, kind
varying vec4 vCol; varying vec4 vP; // uv (-1..1), age seconds, fade
varying vec3 vQ; // kind, seed, size
varying vec2 vD; // view depth, height of the camera above the mark
void main(){
  float age = uTime - iPar.y; float life = iPar.z;
  if (iPar.x <= 0.0 || age < 0.0 || (life > 0.0 && age > life)){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float fade = life > 0.0 ? smoothstep(life, life*0.7, age) : 1.0;
  float kind = iPar.w;
  float grow = kind > 1.5 && kind < 2.5 ? smoothstep(0.0, 1.6, age)*0.35 + 0.65 : 1.0;
  fade *= smoothstep(0.0, kind > 1.5 ? 0.6 : 0.12, age);
  float cs = cos(iPos.w), sn = sin(iPos.w);
  vec2 q = vec2(position.x*cs - position.z*sn, position.x*sn + position.z*cs)*iPar.x*grow;
  vec3 wp = iPos.xyz + vec3(q.x, 0.035 + fract(iPar.y*0.731)*0.02, q.y);
  gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
  vD = vec2(gl_Position.w, cameraPosition.y - wp.y);
  vCol = iCol; vP = vec4(position.xz, age, fade); vQ = vec3(kind, fract(iPar.y*7.31 + iPos.x*0.137), iPar.x);
}`;
const DC_FRAG = /* glsl */ `
uniform float uTime; uniform sampler2D uNoise; uniform sampler2D uDepthTex; uniform vec4 uDepthParams;
varying vec4 vCol; varying vec4 vP; varying vec3 vQ; varying vec2 vD;
// 1 on the surface the mark was made on, 0 where the flat quad hangs over a deck edge with nothing under it
float grounded(){
  float d = texture2D(uDepthTex, gl_FragCoord.xy*uDepthParams.zw).x;
  float z = uDepthParams.x*uDepthParams.y/(uDepthParams.y - d*(uDepthParams.y - uDepthParams.x));
  float drop = (z/vD.x - 1.0)*vD.y; // metres the seen surface lies below the mark
  return 1.0 - smoothstep(0.45, 0.9, drop);
}
void main(){
  vec2 p = vP.xy; float r = length(p); float age = vP.z; float kind = vQ.x; float seed = vQ.y;
  if (r > 1.0) discard;
  float ground = grounded();
  if (ground <= 0.0) discard;
  float an = atan(p.y, p.x);
  vec2 nuv = p*0.5*max(0.5, vQ.z*0.2) + seed*5.0;
  vec4 n = texture2D(uNoise, nuv*0.5);
  vec4 nf = texture2D(uNoise, nuv*1.9 + 0.37);
  float ang = texture2D(uNoise, vec2(an*0.159*2.0 + seed, 0.3 + seed)).r;
  float angF = texture2D(uNoise, vec2(an*0.159*6.0 + seed, r*0.12)).g;
  vec3 col = vec3(0.0); float a = 0.0; vec3 glow = vec3(0.0);
  if (kind < 0.5){            // scorch: sooty blotch with radial streaks + cooling embers
    float edge = 0.55 + ang*0.5;
    float m = smoothstep(edge, edge*0.25, r + (n.r - 0.5)*0.35);
    float streak = smoothstep(0.45, 0.9, angF)*smoothstep(1.0, 0.3, r)*0.5;
    a = clamp(m*(0.55 + 0.45*nf.g) + streak*smoothstep(0.98, 0.6, r), 0.0, 1.0)*0.86;
    col = mix(vec3(0.035, 0.03, 0.028), vec3(0.09, 0.075, 0.06), nf.r*0.7);
    float heat = exp(-age/1.3);
    float cracks = smoothstep(0.86, 1.04, n.a*0.6 + nf.a*0.5)*smoothstep(0.7, 0.1, r);
    glow = vec3(3.2, 0.95, 0.14)*cracks*heat*1.5 + vec3(1.2, 0.3, 0.04)*m*smoothstep(0.45, 0.0, r)*heat*0.2;
  } else if (kind < 1.5){     // crater: dark pit, bright rim, ejecta rays
    float pit = smoothstep(0.5, 0.12, r + (n.r - 0.5)*0.2);
    float rim = exp(-pow((r - 0.5 - (ang - 0.5)*0.12)/0.07, 2.0));
    float rays = smoothstep(0.5, 0.95, angF)*smoothstep(1.0, 0.45, r)*smoothstep(0.4, 0.55, r);
    float soot = smoothstep(0.95, 0.35, r + (n.g - 0.5)*0.3)*0.6;
    a = clamp(pit*0.92 + soot*(0.6 + 0.4*nf.g) + rays*0.55 + rim*0.5, 0.0, 1.0)*0.9;
    col = mix(vec3(0.03, 0.027, 0.025), vec3(0.12, 0.1, 0.085), rim*0.8*(0.5 + nf.r)) ;
    col = mix(col, vec3(0.012), pit*0.8);
    float heat = exp(-age/1.6);
    float cracks = smoothstep(0.86, 1.04, n.a*0.6 + nf.a*0.5)*smoothstep(0.55, 0.05, r);
    glow = vec3(3.2, 0.95, 0.14)*(cracks*1.6 + pit*0.1*nf.r)*heat;
  } else if (kind < 2.5){     // creep: violet-black organic growth with pulsing veins
    float edge = 0.6 + ang*0.4;
    float m = smoothstep(edge, edge*0.45, r + (n.r - 0.5)*0.5);
    float cells = nf.b; float veins = smoothstep(0.28, 0.08, cells)*m;
    float fine = smoothstep(0.7, 0.95, n.a)*m;
    a = clamp(m*(0.7 + 0.3*nf.g), 0.0, 1.0)*0.9;
    col = mix(vec3(0.03, 0.012, 0.05), vec3(0.11, 0.04, 0.16), cells*nf.r*1.4);
    float pulse = 0.55 + 0.45*sin(uTime*1.7 - r*5.0 + seed*20.0);
    glow = vCol.rgb*(veins*1.9*pulse + fine*0.6);
  } else {                    // glow ring: additive marker
    float ring = exp(-pow((r - 0.86)/0.035, 2.0));
    float inner = exp(-pow((r - 0.62)/0.012, 2.0))*0.35;
    float ticks = step(0.5, fract(an*0.159*24.0 + uTime*0.05))*exp(-pow((r - 0.74)/0.03, 2.0))*0.45;
    float fill = smoothstep(0.9, 0.0, r)*0.07;
    float pulse = 0.8 + 0.2*sin(uTime*3.0 + seed*10.0);
    glow = vCol.rgb*(ring*1.3 + inner*0.7 + ticks*0.7 + fill*0.5)*pulse;
    a = 0.0;
  }
  float fade = vP.w*vCol.a*ground;
  float gl = clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 1.0);
  float cov = max(a, gl);
  if (!(cov*fade >= 0.003)) discard;
  gl_FragColor = vec4((col*a + glow)/cov, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb*cov*fade, a*fade);
}`;

/** First slots of the decal buffer, kept for marks that never fade (creep at the gates), which the ring must not overwrite. */
export const PERMANENT_DECALS = 48;

/** Scene depth, shared with the particles (the texture is swapped inside the same uniform object). */
export interface DepthShared { uDepthTex: { value: THREE.Texture | null }; uDepthParams: { value: THREE.Vector4 } }

export class Decals {
  readonly mesh: THREE.Mesh;
  private data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geometry: THREE.InstancedBufferGeometry;
  private permanent = 0;
  private cursor = PERMANENT_DECALS;
  private filled = 0;
  private dirty = false;
  readonly capacity = 768;

  constructor(shared: LineShared, depth: DepthShared) {
    this.data = new Float32Array(this.capacity * 12);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, 12, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry = instGeo(this.buffer, ['iPos', 'iPar', 'iCol']);
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared, uDepthTex: depth.uDepthTex, uDepthParams: depth.uDepthParams }, vertexShader: DC_VERT, fragmentShader: DC_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 1; this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.enable(LAYERS.FX);
  }
  add(time: number, kind: number, x: number, y: number, z: number, size: number, rot: number, life: number, r: number, g: number, b: number, a: number): void {
    const d = this.data, slot = life > 0 ? this.cursor : this.permanent, o = slot * 12;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = rot;
    d[o + 4] = size; d[o + 5] = time; d[o + 6] = life; d[o + 7] = kind;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = a;
    if (life > 0) this.cursor = slot + 1 < this.capacity ? slot + 1 : PERMANENT_DECALS;
    else this.permanent = (slot + 1) % PERMANENT_DECALS;
    this.filled = Math.max(this.filled, slot + 1);
    this.dirty = true;
  }
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.geometry.instanceCount = this.filled;
    this.buffer.needsUpdate = true;
  }
  clear(): void {
    this.data.fill(0, 0, PERMANENT_DECALS * 12); // size 0 = not drawn: these slots are inside the drawn range before they are used
    this.filled = 0; this.permanent = 0; this.cursor = PERMANENT_DECALS;
    this.geometry.instanceCount = 0;
  }
  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
