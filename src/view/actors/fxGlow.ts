/**
 * Instanced FX primitives shared by all actors:
 *  - GlowSprites: camera-facing halos with a minimum on-screen size, so a core reads from any zoom.
 *  - GroundMarks: markings projected onto whatever is below (deck steps, ramps, props) via scene depth.
 * Both are immediate mode: begin() → add()… → end() every frame. One draw call each.
 */
import * as THREE from 'three';
import { LAYERS, type EngineApi } from '../../core/engine';

export const FX_BLEND = {
  transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

export const DEPTH_GLSL = /* glsl */ `
uniform sampler2D uDepthTex; uniform vec4 uDepthParams;
float sceneDepth(){
  float d = texture2D(uDepthTex, gl_FragCoord.xy*uDepthParams.zw).x;
  return uDepthParams.x*uDepthParams.y/(uDepthParams.y - d*(uDepthParams.y - uDepthParams.x));
}`;

export const NOISE2_GLSL = /* glsl */ `
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f);
  return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ return vn(p)*0.5 + vn(p*2.03 + 7.1)*0.27 + vn(p*4.1 + 3.7)*0.15 + vn(p*8.3)*0.08; }
// distance to the nearest hex cell edge (0 at the edge), cell size 1
float hexEdge(vec2 p){ const vec2 s = vec2(1.0, 1.7320508); vec4 c = floor(vec4(p, p - vec2(0.5, 1.0))/s.xyxy) + 0.5;
  vec4 h = vec4(p - c.xy*s, p - (c.zw + 0.5)*s); vec2 q = abs(dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw);
  return 0.5 - max(dot(q, s*0.5), q.x); }`;

export interface FxShared { uTime: { value: number }; uDepthTex: { value: THREE.Texture | null }; uDepthParams: { value: THREE.Vector4 }; uViewH: { value: number } }

export function createFxShared(engine: EngineApi): FxShared {
  return { uTime: { value: 0 }, uDepthTex: { value: engine.getDepthTexture() }, uDepthParams: engine.depthParams, uViewH: { value: 1080 } };
}

export const GLOW = { halo: 0, star: 1, ring: 2 } as const;

class Batch {
  readonly mesh: THREE.Mesh;
  protected n = 0;
  protected readonly data: Float32Array;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  constructor(base: THREE.BufferGeometry, readonly capacity: number, names: readonly string[], material: THREE.ShaderMaterial, renderOrder: number) {
    this.data = new Float32Array(capacity * names.length * 4);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, names.length * 4);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry.index = base.index;
    this.geometry.setAttribute('position', base.getAttribute('position'));
    names.forEach((name, i) => this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    this.geometry.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.layers.set(LAYERS.FX);
  }
  begin(): void { this.n = 0; }
  end(): void {
    this.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) this.buffer.needsUpdate = true;
  }
  dispose(): void { this.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.removeFromParent(); }
}

export class GlowSprites extends Batch {
  constructor(shared: FxShared, capacity = 256) {
    super(new THREE.PlaneGeometry(2, 2), capacity, ['iPos', 'iCol', 'iPar'], new THREE.ShaderMaterial({
      ...FX_BLEND, depthTest: false, uniforms: shared as unknown as Record<string, THREE.IUniform>,
      vertexShader: /* glsl */ `
uniform float uViewH; uniform float uTime;
attribute vec4 iPos; attribute vec4 iCol; attribute vec4 iPar; // kind, min px, see-through, seed
varying vec2 vQ; varying vec4 vC; varying vec3 vP; varying float vZ;
void main(){
  vec4 mv = viewMatrix*vec4(iPos.xyz, 1.0);
  float s = max(iPos.w, iPar.y*2.0*(-mv.z)/(projectionMatrix[1][1]*uViewH));
  // up close the model carries the look: thin the halo out as it grows on screen
  float px = s*projectionMatrix[1][1]*uViewH*0.5/(-mv.z);
  vQ = position.xy; vC = vec4(iCol.rgb, iCol.w*mix(0.22, 1.0, clamp(70.0/max(px, 1.0), 0.0, 1.0))); vP = vec3(iPar.x, iPar.z, iPar.w); vZ = -mv.z;
  mv.xy += position.xy*s;
  gl_Position = projectionMatrix*mv;
}`,
      fragmentShader: /* glsl */ `
uniform float uTime; ${DEPTH_GLSL} ${NOISE2_GLSL}
varying vec2 vQ; varying vec4 vC; varying vec3 vP; varying float vZ;
void main(){
  float r = length(vQ); if (r > 1.0) discard;
  float a = atan(vQ.y, vQ.x); float edge = smoothstep(1.0, 0.55, r); float g;
  if (vP.x < 0.5){
    float rays = vn(vec2(a*2.55 + vP.z*9.0, uTime*0.5 + vP.z))*vn(vec2(a*5.1 - uTime*0.3, vP.z*3.0));
    g = exp(-r*r*34.0)*0.9 + exp(-r*r*7.0)*0.3 + exp(-r*3.4)*(0.1 + rays*0.4);
  } else if (vP.x < 1.5){
    float h = exp(-abs(vQ.y)*46.0)*exp(-abs(vQ.x)*3.2), v = exp(-abs(vQ.x)*60.0)*exp(-abs(vQ.y)*5.0);
    g = h + v*0.6 + exp(-r*r*40.0)*1.4 + exp(-r*4.5)*0.22;
  } else {
    float w = (r - 0.8)/0.035; g = exp(-w*w) + smoothstep(0.35, 0.8, r)*step(r, 0.8)*0.12; edge = 1.0;
  }
  // the emitter itself sits in the depth buffer: tolerate ~1.4 m before counting as hidden
  float vis = mix(vP.y, 1.0, smoothstep(-2.4, -1.4, sceneDepth() - vZ));
  gl_FragColor = vec4(vC.rgb*g*edge*vC.w*vis, 0.0);
}`,
    }), 17);
  }
  add(kind: number, p: THREE.Vector3, size: number, c: THREE.Color, intensity: number, minPx = 0, through = 0, seed = 0): void {
    if (this.n >= this.capacity || intensity <= 0.002) return;
    const d = this.data, o = this.n++ * 12;
    d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z; d[o + 3] = size;
    d[o + 4] = c.r; d[o + 5] = c.g; d[o + 6] = c.b; d[o + 7] = intensity;
    d[o + 8] = kind; d[o + 9] = minPx; d[o + 10] = through; d[o + 11] = seed;
  }
}

/** p0/p1 meaning per kind is noted next to each entry. */
export const MARK = {
  /** soft pool of light */ glow: 0,
  /** thin ring; p0 = half width fraction */ ring: 1,
  /** alarm: heartbeat rings running outward; p0 = beat phase 0–1 */ alarm: 2,
  /** EMP telegraph; p0 = countdown progress 0–1 */ emp: 3,
  /** overclock field; p0 = appear 0–1 */ overclock: 4,
  /** orbital targeting strip; p0 = painted 0–1, p1 = urgency 0–1 */ strip: 5,
  /** molten trench; p0 = heat 0–1, p1 = front along the strip 0–1 */ trench: 6,
  /** hex sigil; p0 = lock-on 0–1 */ sigil: 7,
  /** breach cracks; p0 = growth 0–1 */ cracks: 8,
  /** hatched landing reticle; p0 = countdown 0–1 */ reticle: 9,
} as const;

export class GroundMarks extends Batch {
  constructor(shared: FxShared, capacity = 192) {
    super(new THREE.BoxGeometry(2, 2, 2), capacity, ['iPos', 'iDir', 'iCol', 'iPar'], new THREE.ShaderMaterial({
      ...FX_BLEND, depthTest: false, side: THREE.BackSide, uniforms: shared as unknown as Record<string, THREE.IUniform>,
      vertexShader: /* glsl */ `
attribute vec4 iPos; attribute vec4 iDir; attribute vec4 iCol; attribute vec4 iPar;
flat varying vec4 vPos; flat varying vec4 vDir; flat varying vec4 vCol; flat varying vec4 vPar;
varying vec3 vRay; varying float vVz;
void main(){
  vec2 o = iDir.xy*position.x*iPos.w + vec2(-iDir.y, iDir.x)*position.z*iDir.z;
  vec3 wp = iPos.xyz + vec3(o.x, position.y*iDir.w, o.y);
  vec4 mv = viewMatrix*vec4(wp, 1.0);
  vRay = wp - cameraPosition; vVz = -mv.z;
  vPos = iPos; vDir = iDir; vCol = iCol; vPar = iPar;
  gl_Position = projectionMatrix*mv;
}`,
      fragmentShader: /* glsl */ `
uniform float uTime; ${DEPTH_GLSL} ${NOISE2_GLSL}
flat varying vec4 vPos; flat varying vec4 vDir; flat varying vec4 vCol; flat varying vec4 vPar;
varying vec3 vRay; varying float vVz;
float line(float d, float w){ return exp(-d*d/(w*w)); }
void main(){
  vec3 P = cameraPosition + vRay*(sceneDepth()/vVz);
  vec3 N = normalize(cross(dFdx(P), dFdy(P)));
  vec3 L = P - vPos.xyz;
  if (abs(L.y) > vDir.w) discard;
  vec2 m = vec2(dot(L.xz, vDir.xy), dot(L.xz, vec2(-vDir.y, vDir.x)));  // metres along / across
  vec2 q = m/vec2(vPos.w, vDir.z);
  if (max(abs(q.x), abs(q.y)) > 1.0) discard;
  float face = mix(0.3, 1.0, smoothstep(0.35, 0.75, abs(N.y)))*smoothstep(1.0, 0.7, abs(L.y)/vDir.w);
  float r = length(q), R = vPos.w, a = atan(q.y, q.x), k = vPar.x, p0 = vPar.y, p1 = vPar.z, sd = vPar.w;
  float I = 0.0, dark = 0.0; vec3 c = vCol.rgb, add = vec3(0.0);
  if (k < 0.5) I = pow(max(1.0 - r, 0.0), 2.0)*0.6;
  else if (k < 1.5) I = line(r - 0.9, p0) + smoothstep(0.3, 0.9, r)*step(r, 0.9)*0.12;
  else if (k < 2.5){
    for (int i = 0; i < 2; i++){ float t = fract(p0 + float(i)*0.5); I += line(r - t, 0.02 + 0.05*t)*pow(1.0 - t, 1.3)*1.5; }
    I += pow(max(1.0 - r*1.6, 0.0), 2.0)*(0.35 + 0.65*pow(1.0 - p0, 3.0));
  } else if (k < 3.5){
    float px = 1.0/R;
    float dash = smoothstep(0.35, 0.45, abs(fract(a*7.6394 + uTime*0.35) - 0.5));
    I = line(r - 0.965, 0.12*px)*1.6 + line(r - 0.92, 0.2*px)*dash;
    I += line(r - (1.0 - p0)*0.92, 0.22*px)*1.6 + smoothstep((1.0 - p0)*0.92 - 0.06, (1.0 - p0)*0.92 + 0.02, r)*step(r, 0.92)*0.16;
    float hatch = smoothstep(0.42, 0.5, abs(fract((m.x + m.y)*0.35 - uTime*0.6) - 0.5));
    I += hatch*0.22*step(r, 0.92)*smoothstep(0.35, 0.9, r);
    float arcs = smoothstep(0.045, 0.0, abs(fbm(m*0.45 + vec2(uTime*0.9, -uTime*0.6)) - 0.5));
    I += arcs*(0.3 + 1.4*p0)*step(r, 0.92)*(0.4 + 0.6*h21(vec2(floor(uTime*16.0), sd)));
    I *= 0.75 + 0.25*sin(uTime*(8.0 + 14.0*p0)); I *= step(r, 1.0);
  } else if (k < 4.5){
    float px = 1.0/R, reach = p0*1.02;
    float hex = 1.0 - smoothstep(0.02, 0.075, hexEdge(m*0.62));
    float wave = pow(fract(r*1.5 - uTime*0.7), 4.0);
    I = hex*(0.1 + 0.75*wave)*smoothstep(0.1, 0.6, r)*step(r, 0.93);
    I += line(r - 0.965*min(p0, 1.0), 0.13*px)*1.8;
    float seg = smoothstep(0.2, 0.26, abs(fract(a*3.8197 - uTime*0.22) - 0.5));
    I += line(r - 0.9*min(p0, 1.0), 0.26*px)*seg*1.1 + smoothstep(0.55, 0.95, r)*step(r, 0.965)*0.14;
    I *= step(r, 1.0)*smoothstep(reach, reach - 0.03, r);
  } else if (k < 5.5){
    float u = q.x*0.5 + 0.5; float on = smoothstep(p0, p0 - 0.012, u);
    float side = abs(m.y), hw = vDir.z*0.94;
    float edge = line(side - hw + 0.12, 0.11)*2.0 + line(side - hw + 0.55, 0.06)*step(0.4, fract(m.x*0.5 - uTime*2.0));
    float chev = fract((m.x - side*0.9)*0.24 - uTime*1.6);
    float ch = smoothstep(0.5, 0.56, chev)*smoothstep(0.86, 0.8, chev)*step(side, hw - 0.9);
    float head = line((u - p0)*vPos.w*2.0, 0.5)*step(side, hw)*step(p0, 0.999);
    float caps = line(abs(m.x) - vPos.w*0.985, 0.14)*step(side, hw);
    float fill = step(side, hw)*(0.1 + 0.3*p1*(0.5 + 0.5*sin(uTime*34.0)));
    I = (edge + ch*(0.55 + p1) + fill + caps*2.0)*on + head*3.0;
    c = mix(c, vec3(1.0, 0.16, 0.05), step(side, hw - 0.9)*0.85); c = mix(c, vec3(1.0, 0.8, 0.65), p1*0.4);
  } else if (k < 6.5){
    float u = q.x*0.5 + 0.5; float n = fbm(m*0.55 + sd), n2 = fbm(m*1.7 + 9.0 + sd);
    float w = (0.55 + 0.4*n)*vDir.z; float body = smoothstep(w, w*0.55, abs(m.y))*smoothstep(1.0, 0.93, abs(q.x) + n*0.05);
    float hot = smoothstep(p1, p1 - 0.05, u)*p0; float cool = clamp(hot*1.5 - n2*0.9, 0.0, 1.0);
    float veins = smoothstep(0.09, 0.0, abs(n2 - 0.47));
    float fresh = smoothstep(p1 - 0.16, p1 - 0.02, u)*smoothstep(p1, p1 - 0.02, u)*step(p1, 0.999);
    dark = body*smoothstep(p1, p1 - 0.03, u)*0.82*min(1.0, p0*4.0)*(0.7 + 0.3*n);
    add = body*(vec3(1.0, 0.2, 0.03)*cool*2.2 + vec3(1.0, 0.45, 0.1)*veins*hot*4.5 + vec3(1.0, 0.75, 0.45)*fresh*7.0)*vCol.w;
    add += vec3(1.0, 0.3, 0.06)*exp(-abs(m.y)/vDir.z*2.4)*hot*0.22*smoothstep(1.0, 0.9, abs(q.x))*vCol.w;
  } else if (k < 7.5){
    float px = 1.0/R, rot = uTime*0.9, tri = 0.0;
    I = line(r - 0.94, 0.07*px)*1.8 + line(r - 0.62, 0.045*px);
    for (int i = 0; i < 2; i++){
      float s = i == 0 ? 1.0 : -1.0; float b = a + rot*s; float sect = mod(b + 0.5235988, 1.0471976) - 0.5235988;
      float hx = r*cos(mod(b, 2.0943951) - 1.0471976);
      tri += line(hx - 0.44, 0.05*px); I += line(r - 0.78, 0.18*px)*step(abs(sect), 0.16);
    }
    I += tri*step(r, 0.92)*1.2 + pow(max(1.0 - r, 0.0), 1.5)*0.35; I *= step(r, 1.0)*(0.3 + 0.7*p0)*(0.8 + 0.2*sin(uTime*18.0));
  } else if (k < 8.5){
    float n = fbm(m*0.9 + sd*7.0); float b = a + (n - 0.5)*1.6*r; float idx = floor(b*1.4324) + 0.5;
    float w = abs(fract(b*1.4324) - 0.5); float len = p0*(0.6 + 0.4*h21(vec2(idx, sd)));
    float crack = smoothstep(0.07 + 0.03/max(r, 0.05), 0.0, abs(w - 0.25*h21(vec2(idx, 3.0)))*(0.6 + r))*smoothstep(len, len*0.6, r);
    float ringc = smoothstep(0.03, 0.0, abs(r - 0.42*p0 - (n - 0.5)*0.22))*p0; crack = max(crack, ringc);
    dark = clamp(crack*1.3 + smoothstep(0.55*p0, 0.0, r)*0.5, 0.0, 0.85);
    I = crack*crack*(1.0 + 1.4*pow(0.5 + 0.5*sin(uTime*9.0 - r*6.0), 3.0))*1.4 + pow(max(1.0 - r, 0.0), 3.0)*0.5*p0;
  } else {
    float px = 1.0/R; float rr = mix(1.0, 0.45, p0);
    I = line(r - rr*0.92, 0.05*px + 0.015)*step(0.3, fract(a*1.909859 + uTime*0.4)) + line(r - 0.95, 0.04*px + 0.008)*0.5;
    float cr = min(abs(m.x), abs(m.y)); I += line(cr, 0.05)*step(0.12, r)*step(r, 0.34)*0.8;
    I *= step(r, 1.0);
  }
  gl_FragColor = vec4((c*I*vCol.w + add)*face, dark*face);
}`,
    }), 2.5);
  }
  /** Round mark. `h` = vertical reach of the projection. */
  disc(kind: number, x: number, y: number, z: number, radius: number, c: THREE.Color, intensity: number, p0 = 0, p1 = 0, seed = 0, h = 2.2): void {
    this.strip(kind, x, y, z, 1, 0, radius, radius, c, intensity, p0, p1, seed, h);
  }
  strip(kind: number, x: number, y: number, z: number, dx: number, dz: number, halfLen: number, halfWidth: number, c: THREE.Color, intensity: number, p0 = 0, p1 = 0, seed = 0, h = 2.2): void {
    if (this.n >= this.capacity || intensity <= 0.002) return;
    const d = this.data, o = this.n++ * 16;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = halfLen;
    d[o + 4] = dx; d[o + 5] = dz; d[o + 6] = halfWidth; d[o + 7] = h;
    d[o + 8] = c.r; d[o + 9] = c.g; d[o + 10] = c.b; d[o + 11] = intensity;
    d[o + 12] = kind; d[o + 13] = p0; d[o + 14] = p1; d[o + 15] = seed;
  }
}
