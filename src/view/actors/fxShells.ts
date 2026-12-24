/** Energy shells (EMP dome, hex cage, overclock wall) and the orbital pillar. One small mesh each, pooled. */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import { DEPTH_GLSL, FX_BLEND, NOISE2_GLSL, type FxShared } from './fxGlow';

export const SHELL = { dome: 0, cage: 1, wall: 2 } as const;
export type ShellKind = keyof typeof SHELL;

export interface ShellUniforms { uCol: { value: THREE.Color }; uK: { value: number }; uAppear: { value: number }; uHeight: { value: number }; uRadius: { value: number } }

function uni(shared: FxShared, own: object): Record<string, THREE.IUniform> {
  return { ...(shared as unknown as Record<string, THREE.IUniform>), ...(own as Record<string, THREE.IUniform>) };
}

export class Shell {
  readonly mesh: THREE.Mesh;
  readonly u: ShellUniforms;
  constructor(shared: FxShared, kind: ShellKind) {
    this.u = { uCol: { value: new THREE.Color() }, uK: { value: 0 }, uAppear: { value: 0 }, uHeight: { value: 1 }, uRadius: { value: 1 } };
    const geo = kind === 'dome' ? new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, Math.PI * 0.55)
      : new THREE.CylinderGeometry(kind === 'cage' ? 0.72 : 1, 1, 1, 96, 1, true).translate(0, 0.5, 0);
    const mat = new THREE.ShaderMaterial({
      ...FX_BLEND, side: THREE.DoubleSide, defines: { KIND: SHELL[kind] }, uniforms: uni(shared, this.u),
      vertexShader: /* glsl */ `
varying vec3 vL; varying vec3 vN; varying vec3 vV; varying float vZ;
void main(){ vL = position; vec4 wp = modelMatrix*vec4(position, 1.0); vN = normalize(mat3(modelMatrix)*normal); vV = cameraPosition - wp.xyz;
  vec4 mv = viewMatrix*wp; vZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `
uniform float uTime, uK, uAppear, uHeight, uRadius; uniform vec3 uCol; ${DEPTH_GLSL} ${NOISE2_GLSL}
varying vec3 vL; varying vec3 vN; varying vec3 vV; varying float vZ;
void main(){
  float gap = sceneDepth() - vZ; if (gap < -0.05) discard;
  float touch = exp(-max(gap, 0.0)*2.2);
  float f = 1.0 - abs(dot(normalize(vN), normalize(vV)));
  float ang = atan(vL.z, vL.x); vec3 c = uCol; float I = 0.0;
#if KIND == 0
  vec2 uv = vec2(ang*uRadius*0.5, asin(clamp(vL.y, -1.0, 1.0))*uRadius*0.75);
  float hex = 1.0 - smoothstep(0.015, 0.08, hexEdge(uv*0.8));
  float bolt = smoothstep(0.03, 0.0, abs(fbm(uv*0.42 + vec2(uTime*1.1, -uTime*0.8)) - 0.5));
  float bolt2 = smoothstep(0.018, 0.0, abs(fbm(uv*0.8 - vec2(uTime*1.7, uTime*0.4)) - 0.48));
  float gate = h21(vec2(floor(uTime*18.0), 2.0));
  I = pow(f, 2.6)*0.8 + hex*(0.07 + 0.35*vn(uv*0.35 + uTime*0.8)*f) + (bolt*(0.5 + gate) + bolt2*0.8)*(0.35 + 0.65*f) + touch*0.9;
  I *= smoothstep(-0.02, 0.04, uAppear - (1.0 - vL.y)*0.98); c = mix(c, vec3(1.0), clamp(bolt*gate*0.6, 0.0, 1.0));
#elif KIND == 1
  vec2 uv = vec2(ang/6.2831853*12.0 + uTime*0.35, vL.y*uHeight*0.85);
  float hex = 1.0 - smoothstep(0.03, 0.085, hexEdge(uv)); float inner = 1.0 - smoothstep(0.0, 0.3, hexEdge(uv));
  float glyph = step(0.72, h21(floor(uv*vec2(6.0, 5.0)) + floor(uTime*5.0)))*step(0.18, hexEdge(uv));
  float sweep = pow(fract(vL.y*0.9 - uTime*0.55), 8.0);
  I = hex*(0.9 + 1.6*sweep) + inner*0.12 + glyph*0.1 + sweep*0.16 + pow(f, 3.0)*0.35 + touch*0.8;
  float cut = uAppear*1.05; I *= smoothstep(0.0, 0.03, cut - vL.y); I += exp(-abs(cut - vL.y)*26.0)*step(uAppear, 0.995)*2.2;
  I *= smoothstep(1.0, 0.9, vL.y)*0.75 + 0.25; if (!gl_FrontFacing) I *= 0.5;
#else
  float y = vL.y*uHeight; float streak = vn(vec2(ang*uRadius*1.6, y*0.5 - uTime*4.0));
  I = pow(1.0 - vL.y, 2.4)*(0.25 + 0.75*streak*streak) + exp(-y*7.0)*0.8 + touch*0.25;
  float bar = smoothstep(0.44, 0.5, abs(fract(ang*uRadius*0.32 + uTime*0.25) - 0.5)); I += bar*pow(1.0 - vL.y, 1.5)*0.55; I *= uAppear*0.55;
#endif
  gl_FragColor = vec4(c*I*uK, min(I*uK*0.12, 0.4));
}`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.layers.set(LAYERS.FX);
    this.mesh.visible = false;
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.removeFromParent(); }
}

/** Camera-facing column of streaming plasma from the sky to a ground point. */
export class Pillar {
  readonly mesh: THREE.Mesh;
  readonly uBase = { value: new THREE.Vector3() };
  /** Core half width (m), intensity, height, telegraph (1 = thin aiming shaft). */
  readonly uPar = { value: new THREE.Vector4(1, 0, 170, 0) };
  constructor(shared: FxShared, color: THREE.Color) {
    const geo = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0);
    const mat = new THREE.ShaderMaterial({
      ...FX_BLEND, side: THREE.DoubleSide, uniforms: uni(shared, { uBase: this.uBase, uPar: this.uPar, uCol: { value: color } }),
      vertexShader: /* glsl */ `
uniform vec3 uBase; uniform vec4 uPar; varying vec2 vQ; varying float vH; varying float vZ;
void main(){ vec3 c = cameraPosition - uBase; vec3 side = normalize(vec3(c.z, 0.0, -c.x)); float y = position.y*uPar.z;
  float flare = 1.0 + 1.1*exp(-y*0.22); vec3 wp = uBase + side*position.x*uPar.x*7.0*flare + vec3(0.0, y, 0.0);
  vQ = vec2(position.x*7.0, position.y); vH = y; vec4 mv = viewMatrix*vec4(wp, 1.0); vZ = -mv.z; gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `
uniform float uTime; uniform vec4 uPar; uniform vec3 uCol; ${DEPTH_GLSL} ${NOISE2_GLSL}
varying vec2 vQ; varying float vH; varying float vZ;
void main(){
  float v = abs(vQ.x);
  float n = fbm(vec2(vQ.x*1.3, vH*0.09 + uTime*7.0)), n2 = fbm(vec2(vQ.x*3.0 + 5.0, vH*0.22 + uTime*13.0));
  float e = v + (n - 0.5)*0.55;
  float core = smoothstep(1.0, 0.25, e)*(0.75 + 0.6*n2);
  float sheath = exp(-e*e*0.45)*(0.45 + 0.9*n);
  float strands = smoothstep(0.62, 0.95, n2 + n*0.35)*exp(-v*v*0.22);
  float halo = exp(-v*0.85)*0.2;
  float rings = pow(0.5 + 0.5*sin(vH*0.42 + uTime*46.0), 14.0)*exp(-v*v*0.5)*0.5;
  float edge = smoothstep(7.0, 4.5, v);
  vec3 c = uCol*(sheath*0.95 + strands*1.1 + halo*0.7 + rings) + vec3(1.0, 0.98, 0.94)*core*3.2;
  float top = smoothstep(1.0, 0.75, vQ.y);
  float vis = clamp((sceneDepth() - vZ)*0.35 + 1.0, 0.0, 1.0);
  gl_FragColor = vec4(c*edge*top*uPar.y*vis, clamp(core*uPar.y, 0.0, 1.0)*0.8*top*edge);
}`,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.mesh.layers.set(LAYERS.FX);
    this.mesh.visible = false;
  }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.removeFromParent(); }
}
