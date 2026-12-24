/**
 * Raymarched cloud volumes (spore fog, EMP storm cell): an ellipsoid of tileable 3D noise, clipped by
 * scene depth so towers and units really sink into it, lit by the sun with one density gradient tap.
 */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import { Rng } from '../../core/util';
import { DEPTH_GLSL, FX_BLEND, type FxShared } from './fxGlow';

const N = 48;
let noiseTex: THREE.Data3DTexture | null = null;

/** R: billowy fbm, G: finer wisps. Tiles in all axes. */
function noise3D(): THREE.Data3DTexture {
  if (noiseTex) return noiseTex;
  const rng = new Rng(0x5f0c);
  const lattice = (p: number): Float32Array => { const a = new Float32Array(p * p * p); for (let i = 0; i < a.length; i++) a[i] = rng.next(); return a; };
  const oct = [[3, 0.5], [6, 0.27], [12, 0.15], [24, 0.08]].map(([p, w]) => ({ p, w, a: lattice(p) }));
  const fade = (t: number): number => t * t * (3 - 2 * t);
  const sample = (a: Float32Array, p: number, x: number, y: number, z: number): number => {
    const fx = (x / N) * p, fy = (y / N) * p, fz = (z / N) * p;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz);
    const tx = fade(fx - x0), ty = fade(fy - y0), tz = fade(fz - z0);
    const at = (i: number, j: number, k: number): number => a[((k % p) * p + (j % p)) * p + (i % p)];
    const mx = (j: number, k: number): number => at(x0, j, k) + (at(x0 + 1, j, k) - at(x0, j, k)) * tx;
    const my = (k: number): number => mx(y0, k) + (mx(y0 + 1, k) - mx(y0, k)) * ty;
    return my(z0) + (my(z0 + 1) - my(z0)) * tz;
  };
  const d = new Uint8Array(N * N * N * 2);
  let o = 0;
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let r = 0, g = 0;
    for (let i = 0; i < oct.length; i++) {
      const v = sample(oct[i].a, oct[i].p, x, y, z);
      r += v * oct[i].w;
      if (i > 0) g += (1 - Math.abs(v * 2 - 1)) * oct[i].w * 2;
    }
    d[o++] = Math.min(255, r * 255);
    d[o++] = Math.min(255, g * 255);
  }
  const t = new THREE.Data3DTexture(d, N, N, N);
  t.format = THREE.RGFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return (noiseTex = t);
}

export interface VolumeUniforms {
  uCenter: { value: THREE.Vector3 };
  uRadii: { value: THREE.Vector3 };
  uColA: { value: THREE.Color };
  uColB: { value: THREE.Color };
  uGlow: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uAmb: { value: THREE.Color };
  /** Overall opacity 0–1. */
  uDensity: { value: number };
  /** Inner lightning 0–1 and its position. */
  uFlash: { value: THREE.Vector4 };
  /** 1 = ground fog (dense at the bottom), 0 = free cloud. */
  uGround: { value: number };
  uSwirl: { value: number };
}

export class CloudVolume {
  readonly mesh: THREE.Mesh;
  readonly u: VolumeUniforms;
  constructor(shared: FxShared) {
    this.u = {
      uCenter: { value: new THREE.Vector3() }, uRadii: { value: new THREE.Vector3(1, 1, 1) }, uColA: { value: new THREE.Color() }, uColB: { value: new THREE.Color() },
      uGlow: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uAmb: { value: new THREE.Color(0.3, 0.3, 0.35) },
      uDensity: { value: 0 }, uFlash: { value: new THREE.Vector4() }, uGround: { value: 1 }, uSwirl: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      ...FX_BLEND, depthTest: false, side: THREE.BackSide,
      uniforms: { ...(shared as unknown as Record<string, THREE.IUniform>), ...(this.u as unknown as Record<string, THREE.IUniform>), uNoise3: { value: noise3D() } },
      vertexShader: /* glsl */ `
uniform vec3 uCenter, uRadii; varying vec3 vRay; varying float vVz;
void main(){ vec3 wp = uCenter + position*uRadii*1.02; vec4 mv = viewMatrix*vec4(wp, 1.0); vRay = wp - cameraPosition; vVz = -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `
precision highp sampler3D;
uniform float uTime, uDensity, uGround, uSwirl; uniform vec3 uCenter, uRadii, uColA, uColB, uGlow, uSunDir, uSunCol, uAmb; uniform vec4 uFlash; uniform sampler3D uNoise3;
${DEPTH_GLSL}
varying vec3 vRay; varying float vVz;
float dens(vec3 p, out float h){
  vec3 q = (p - uCenter)/uRadii; float r2 = dot(q.xz, q.xz);
  h = q.y;
  float a = uSwirl*(uTime*0.05 + (1.0 - sqrt(r2))*(0.9 + 0.35*sin(uTime*0.21))); float s = sin(a), c = cos(a);
  vec3 w = vec3(c*(p.x - uCenter.x) - s*(p.z - uCenter.z), p.y, s*(p.x - uCenter.x) + c*(p.z - uCenter.z)) + uCenter*0.37;
  vec3 drift = vec3(uTime*0.35, -uTime*0.12, uTime*0.22);
  vec2 n = texture(uNoise3, (w*vec3(1.0, 1.5, 1.0) + drift)*0.052).rg;
  vec2 n2 = texture(uNoise3, (w - drift*1.7)*0.16).rg;
  float base = n.r*0.72 + n2.g*0.3;
  float shape;
  if (uGround > 0.5){ float top = 0.35 + 0.65*n.r*1.5; shape = smoothstep(1.0, 0.62, r2)*smoothstep(top, top - 0.55, h)*smoothstep(-0.5, -0.1, h); return clamp((base - 0.3)*3.2, 0.0, 1.0)*shape + shape*0.2; }
  shape = smoothstep(1.0, 0.35, r2 + h*h);
  return clamp((base - 0.62 + shape*0.42)*3.4, 0.0, 1.0)*shape;
}
void main(){
  float zS = sceneDepth()/vVz; vec3 ro = (cameraPosition - uCenter)/uRadii, rd = vRay/uRadii;
  float A = dot(rd, rd), B = dot(ro, rd), C = dot(ro, ro) - 1.0; float D = B*B - A*C; if (D <= 0.0) discard;
  D = sqrt(D); float t0 = max((-B - D)/A, 0.0), t1 = min((-B + D)/A, zS); if (t1 <= t0) discard;
  float L = length(vRay); const int S = 30; float dt = (t1 - t0)/float(S), step = dt*L;
  float j = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float T = 1.0; vec3 col = vec3(0.0); float t = t0 + dt*j;
  for (int i = 0; i < S; i++){
    vec3 p = cameraPosition + vRay*t; float h; float d = dens(p, h);
    if (d > 0.01){
      float hh; float d2 = dens(p + uSunDir*1.3, hh); float lit = clamp(0.2 + (d - d2)*1.6, 0.02, 1.0)*(0.35 + 0.65*clamp(h*1.4 + 0.3, 0.0, 1.0));
      vec3 alb = mix(uColA, uColB, clamp(d*1.1 + h*0.3, 0.0, 1.0));
      vec3 c = alb*(uSunCol*lit + uAmb*(0.6 + 0.4*h)) + uGlow*(0.16 + 0.5*d*d);
      vec3 fl = p - uFlash.xyz; c += (uGlow*1.6 + 0.5)*uFlash.w*exp(-dot(fl, fl)*0.045)*(0.4 + d)*5.0;
      float a = 1.0 - exp(-d*step*0.62*uDensity);
      col += c*a*T; T *= 1.0 - a; if (T < 0.02) break;
    }
    t += dt;
  }
  gl_FragColor = vec4(col, 1.0 - T);
}`,
    });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1.06, 3), mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.layers.set(LAYERS.FX);
    this.mesh.visible = false;
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.removeFromParent(); }
}
