/**
 * Persistent beams: hot white core + coloured glow + scrolling noise filaments, optional sinuous
 * wobble, and flickering bloom flares at both ends. Instanced: one draw call for all beams.
 */
import * as THREE from 'three';
import { LAYERS } from '../core/engine';
import type { LineShared } from './lines';

export const BEAM_STYLES = { lance: 0, tow: 1, heal: 2, shield_link: 3, orbital: 4 } as const;
export type BeamStyle = keyof typeof BEAM_STYLES;

const SEGS = 32;
const B_FLOATS = 16;
export const MAX_BEAMS = 64;

const VERT = /* glsl */ `
uniform float uTime, uViewH;
attribute float aPart;
attribute vec4 iFrom; attribute vec4 iTo; attribute vec4 iCol; attribute vec4 iPar; // seed, flare, wobble, fade
varying vec4 vCol; varying vec4 vP; // side/qx, u metres/qy, part, style
varying vec3 vQ; // intensity, seed, length
void main(){
  float I = iTo.w*iPar.w;
  if (I <= 0.001){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 d = iTo.xyz - iFrom.xyz; float len = length(d); d /= max(len, 1e-4);
  float style = iCol.a;
  float w = iFrom.w*(style > 3.5 ? 9.0 : 7.0);
  vec3 wp;
  if (aPart < 0.5){
    float k = position.x;
    vec3 P = iFrom.xyz + d*(k*len);
    vec3 toCam = cameraPosition - P;
    vec3 side = normalize(cross(d, toCam));
    if (iPar.z > 0.0){
      vec3 up = normalize(cross(side, d));
      float env = sin(k*3.14159);
      float ph = k*len*0.9 - uTime*5.0 + iPar.x*20.0;
      P += (side*sin(ph) + up*cos(ph*0.77))*iPar.z*env;
    }
    float px = w*projectionMatrix[1][1]/max(length(toCam), 0.1)*uViewH*0.5;
    if (px < 8.0) w *= 8.0/max(px, 0.05);
    wp = P + side*(position.y*w*0.5);
    vP = vec4(position.y, k*len, 0.0, style);
  } else {
    vec3 c = aPart < 1.5 ? iFrom.xyz : iTo.xyz;
    vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float s = iFrom.w*iPar.y*(aPart < 1.5 ? 4.5 : 9.0);
    wp = c + (camR*position.x + camU*position.y)*s;
    vP = vec4(position.xy*2.0, aPart, style);
  }
  gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
  vCol = vec4(iCol.rgb, 1.0); vQ = vec3(I, iPar.x, len);
}`;

const FRAG = /* glsl */ `
uniform float uTime; uniform sampler2D uNoise;
varying vec4 vCol; varying vec4 vP; varying vec3 vQ;
void main(){
  float I = vQ.x; float seed = vQ.y; float style = vP.w;
  vec3 col; float a;
  if (vP.z < 0.5){
    float v = vP.x; float u = vP.y; float len = vQ.z;
    float scroll = style < 0.5 ? 2.6 : style < 1.5 ? 1.4 : style < 2.5 ? 0.8 : style < 3.5 ? 0.5 : 4.5;
    float n1 = texture2D(uNoise, vec2(u*0.07 - uTime*scroll, v*0.16 + seed)).r;
    float n2 = texture2D(uNoise, vec2(u*0.19 - uTime*scroll*1.8, v*0.3 + seed*3.1)).g;
    float n3 = texture2D(uNoise, vec2(u*0.035 - uTime*scroll*0.6, v*0.5 + seed*1.7)).a;
    float cw = style > 3.5 ? 0.16 : 0.07; float gw = style > 3.5 ? 0.5 : 0.36;
    float pulse = 0.88 + 0.12*sin(uTime*37.0 + seed*9.0);
    float core = exp(-v*v/(cw*cw))*pulse*(style > 3.5 ? 0.45 + 0.75*n1 : 1.0);
    float glow = exp(-v*v/(gw*gw));
    float halo = exp(-v*v*3.2)*0.22;
    float fil = smoothstep(0.52, 0.95, n1*0.55 + n2*0.65)*exp(-v*v*10.0);
    float body = glow*(0.55 + 0.9*n1) + fil*1.6 + halo;
    if (style > 0.5 && style < 1.5){            // tow: travelling pulses along a thin tether
      float dash = smoothstep(0.35, 0.9, sin(u*2.2 - uTime*14.0)*0.5 + 0.5);
      body = glow*(0.5 + 0.9*dash) + halo*0.6; core *= 0.3 + 0.5*dash;
    } else if (style > 1.5 && style < 2.5){     // heal: soft braided strands
      float s1 = exp(-pow((v - sin(u*1.7 - uTime*4.0)*0.3)/0.14, 2.0));
      float s2 = exp(-pow((v + sin(u*1.7 - uTime*4.0)*0.3)/0.14, 2.0));
      body = (s1 + s2)*0.42 + glow*0.1 + halo*0.5; core = (pow(s1, 6.0) + pow(s2, 6.0))*0.1;
    } else if (style > 2.5 && style < 3.5){     // shield link: faint beaded line
      float bead = smoothstep(0.7, 1.0, sin(u*5.0 - uTime*3.0)*0.5 + 0.5);
      body = glow*(0.3 + bead) + halo*0.4; core *= 0.25 + bead*0.6;
    } else if (style > 3.5){                    // orbital pillar: streaming plasma
      float streaks = smoothstep(0.35, 0.95, n3)*exp(-v*v*5.0);
      body = glow*(0.7 + 0.8*n1) + streaks*1.3 + fil + exp(-v*v*3.0)*0.14*smoothstep(1.0, 0.6, abs(v));
    }
    float ends = smoothstep(0.0, 0.25, u)*smoothstep(0.0, 0.25, len - u);
    // narrow hot core, colour around it: brighter than this and the whole beam blooms white up close
    float hot = style > 3.5 ? 6.5 : 4.2;
    col = vCol.rgb*body*(style > 3.5 ? 1.9 : 1.35)*I + mix(vCol.rgb, vec3(1.0, 0.97, 0.94), 0.8)*core*hot*I;
    a = clamp(body + core, 0.0, 1.0)*ends*min(I, 1.0);
  } else {
    vec2 q = vP.xy; float r = length(q); float an = atan(q.y, q.x);
    float fl = 0.8 + 0.2*sin(uTime*53.0 + seed*31.0);
    float rays = pow(texture2D(uNoise, vec2(an*0.318 + seed, uTime*0.9)).r, 3.0)*3.0;
    float g = exp(-r*r*26.0)*1.2 + exp(-r*r*5.0)*0.35 + rays*exp(-r*4.5)*0.5;
    g *= smoothstep(1.0, 0.7, r)*fl;
    col = vCol.rgb*g*1.7*I + vec3(1.0)*exp(-r*r*60.0)*5.0*I;
    a = clamp(g, 0.0, 1.0)*min(I, 1.0);
  }
  if (!(a >= 0.003)) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb*a, 0.0);
}`;

export class Beams {
  readonly mesh: THREE.Mesh;
  readonly data = new Float32Array(MAX_BEAMS * B_FLOATS);
  /** 0 free, 1 live, 2 fading out. */
  readonly state = new Uint8Array(MAX_BEAMS);
  readonly gen = new Uint32Array(MAX_BEAMS);
  private buffer: THREE.InstancedInterleavedBuffer;
  private geometry: THREE.InstancedBufferGeometry;
  private material: THREE.ShaderMaterial;

  constructor(shared: LineShared) {
    const pos: number[] = [], part: number[] = [], idx: number[] = [];
    for (let i = 0; i <= SEGS; i++) {
      pos.push(i / SEGS, -1, 0, i / SEGS, 1, 0);
      part.push(0, 0);
      if (i < SEGS) { const a = i * 2; idx.push(a, a + 2, a + 3, a, a + 3, a + 1); }
    }
    for (let p = 1; p <= 2; p++) {
      const b = pos.length / 3;
      pos.push(-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0);
      part.push(p, p, p, p);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(part), 1));
    geo.setIndex(idx);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, B_FLOATS, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iFrom', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    geo.setAttribute('iTo', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    geo.setAttribute('iCol', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8));
    geo.setAttribute('iPar', new THREE.InterleavedBufferAttribute(this.buffer, 4, 12));
    geo.instanceCount = MAX_BEAMS;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: shared as unknown as Record<string, THREE.IUniform>,
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 13;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.enable(LAYERS.FX);
    this.mesh.visible = false;
  }

  acquire(style: number, r: number, g: number, b: number, width: number, wobble: number, flare: number, seed: number): number {
    for (let i = 0; i < MAX_BEAMS; i++) {
      if (this.state[i] !== 0) continue;
      this.state[i] = 1;
      this.gen[i]++;
      const o = i * B_FLOATS, d = this.data;
      d[o + 3] = width; d[o + 7] = 1;
      d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = style;
      d[o + 12] = seed; d[o + 13] = flare; d[o + 14] = wobble; d[o + 15] = 0;
      return i;
    }
    return -1;
  }
  set(i: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, intensity: number): void {
    const o = i * B_FLOATS, d = this.data;
    d[o] = x0; d[o + 1] = y0; d[o + 2] = z0; d[o + 4] = x1; d[o + 5] = y1; d[o + 6] = z1; d[o + 7] = intensity;
  }
  setWidth(i: number, w: number): void { this.data[i * B_FLOATS + 3] = w; }
  endX(i: number): number { return this.data[i * B_FLOATS + 4]; }
  endY(i: number): number { return this.data[i * B_FLOATS + 5]; }
  endZ(i: number): number { return this.data[i * B_FLOATS + 6]; }
  intensity(i: number): number { return this.data[i * B_FLOATS + 7] * this.data[i * B_FLOATS + 15]; }
  release(i: number): void { if (this.state[i] === 1) this.state[i] = 2; }

  /** `real`: seconds that also pass while the game is paused (dt 0); a beam that was let go fades with it. */
  update(dt: number, real = 0): void {
    let any = false;
    for (let i = 0; i < MAX_BEAMS; i++) {
      const st = this.state[i];
      if (st === 0) continue;
      const o = i * B_FLOATS + 15;
      if (st === 1) this.data[o] = Math.min(1, this.data[o] + dt * 14);
      else {
        this.data[o] -= (dt > 0 ? dt : real) * 7;
        if (this.data[o] <= 0) { this.data[o] = 0; this.state[i] = 0; }
      }
      any = true;
    }
    if (any || this.mesh.visible) this.buffer.needsUpdate = true;
    this.mesh.visible = any;
  }
  clear(): void {
    this.state.fill(0);
    for (let i = 0; i < MAX_BEAMS; i++) { this.data[i * B_FLOATS + 15] = 0; this.gen[i]++; }
    this.buffer.needsUpdate = true;
    this.mesh.visible = false;
  }
  dispose(): void { this.geometry.dispose(); this.material.dispose(); }
}
