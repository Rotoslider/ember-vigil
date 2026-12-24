/**
 * Additive helpers drawn on the FX layer: construction holograms (one draw per model), pad / scan rings, and small glow
 * sprites (arc charge orbs). All are immediate-mode: call begin(), push what is visible this frame, then end().
 */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import { requestLods, viewDistance, type LodSet } from '../../render';
import type { RigModel } from './rig';

const HOLO_VERT = /* glsl */ `
attribute float aTop;
attribute vec4 aHolo; // scan height, alpha, turret yaw, seed
uniform float uTime;
varying vec3 vN; varying vec3 vW; varying float vH; varying vec3 vP;
void main(){
  vec3 p = position + normal*0.022; vec3 n = normal;
  float c = cos(aHolo.z*aTop), s = sin(aHolo.z*aTop);
  p.xz = vec2(c*p.x + s*p.z, -s*p.x + c*p.z);
  n.xz = vec2(c*n.x + s*n.z, -s*n.x + c*n.z);
  float slice = floor(p.y*7.0);
  float g = fract(sin(slice*12.9898 + floor(uTime*14.0)*78.233 + aHolo.w)*43758.5453);
  p.x += step(0.955, g)*(g - 0.975)*4.0;
  vec4 w = modelMatrix*instanceMatrix*vec4(p, 1.0);
  vW = w.xyz; vH = p.y; vP = aHolo.xyw;
  vN = normalize(mat3(instanceMatrix)*n);
  gl_Position = projectionMatrix*viewMatrix*w;
}`;
const HOLO_FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uTime;
varying vec3 vN; varying vec3 vW; varying float vH; varying vec3 vP;
void main(){
  float above = vH - vP.x;
  if (above > 0.0) discard;
  vec3 V = normalize(cameraPosition - vW);
  float f = pow(1.0 - abs(dot(normalize(vN), V)), 1.6);
  float lines = 0.62 + 0.38*sin(vH*62.0 - uTime*9.0);
  float band = exp(above*5.5);
  float edge = exp(above*34.0);
  float flick = 0.88 + 0.12*sin(uTime*41.0 + vP.z*9.0);
  vec3 col = uColor*(0.10 + 1.5*f)*lines + uColor*band*0.7 + mix(uColor, vec3(1.0), 0.6)*edge*2.6;
  gl_FragColor = vec4(col*vP.y*flick, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.a = 0.0;
}`;

const uTime = { value: 0 };
const additive = {
  transparent: true, depthWrite: false, depthTest: true,
  blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
} as const;

function fxMesh(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, order: number): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.count = 0; m.visible = false; m.frustumCulled = false; m.renderOrder = order;
  m.castShadow = m.receiveShadow = false;
  m.raycast = () => undefined;
  m.layers.set(LAYERS.FX);
  return m;
}

const HOLO_CAP = 24;
interface HoloSet { lods: LodSet; near: number; depth: THREE.InstancedMesh; color: THREE.InstancedMesh; data: THREE.InstancedBufferAttribute; n: number }

function holoMaterials(uniforms: Record<string, THREE.IUniform>): [THREE.Material, THREE.Material] {
  return [
    new THREE.ShaderMaterial({ vertexShader: HOLO_VERT, fragmentShader: 'varying float vH; varying vec3 vP; void main(){ if (vH > vP.x) discard; gl_FragColor = vec4(0.0); }', uniforms, colorWrite: false, depthWrite: true, transparent: true }),
    new THREE.ShaderMaterial({ vertexShader: HOLO_VERT, fragmentShader: HOLO_FRAG, uniforms, ...additive }),
  ];
}

export class Holograms {
  private sets = new Map<RigModel, HoloSet>();
  /** Two empty meshes whose only job is to have the hologram shaders compiled during loading and kept. */
  private warm: THREE.InstancedMesh[];
  constructor(private parent: THREE.Object3D) {
    const geo = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['aTop', 1]] as const) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
    geo.setAttribute('aHolo', new THREE.InstancedBufferAttribute(new Float32Array(4), 4));
    this.warm = holoMaterials({ uTime, uColor: { value: new THREE.Color() } }).map((m) => fxMesh(geo, m, 1, 1));
    parent.add(...this.warm);
  }

  private set(model: RigModel, color: string): HoloSet {
    let s = this.sets.get(model);
    if (s) return s;
    const uniforms = { uTime, uColor: { value: new THREE.Color(color).lerp(new THREE.Color('#38e0ff'), 0.45).multiplyScalar(1.5) } };
    const data = new THREE.InstancedBufferAttribute(new Float32Array(HOLO_CAP * 4), 4);
    data.setUsage(THREE.DynamicDrawUsage);
    const lods = requestLods(model.holo, [0.02, 0.05, 0.1], { groupAttribute: 'aTop' }, `${model.name}:holo`);
    const geo = model.holo;
    geo.setAttribute('aHolo', data);
    // depth first, so only the nearest shell of the hologram glows
    const [dMat, cMat] = holoMaterials(uniforms);
    const depth = fxMesh(geo, dMat, HOLO_CAP, 1), col = fxMesh(geo, cMat, HOLO_CAP, 2);
    col.instanceMatrix = depth.instanceMatrix;
    this.parent.add(depth, col);
    s = { depth, color: col, data, n: 0, lods, near: Infinity };
    this.sets.set(model, s);
    return s;
  }

  begin(time: number): void { uTime.value = time; for (const s of this.sets.values()) { s.n = 0; s.near = Infinity; } }
  push(model: RigModel, color: string, root: THREE.Matrix4, scanY: number, alpha: number, yaw: number, seed: number): void {
    const s = this.set(model, color);
    if (s.n >= HOLO_CAP) return;
    const e = root.elements;
    s.near = Math.min(s.near, viewDistance(e[12], e[13], e[14]));
    root.toArray(s.depth.instanceMatrix.array as Float32Array, s.n * 16);
    s.data.setXYZW(s.n, scanY, alpha, yaw, seed);
    s.n++;
  }
  end(): void {
    for (const s of this.sets.values()) {
      s.depth.count = s.color.count = s.n;
      s.depth.visible = s.color.visible = s.n > 0;
      if (s.n) s.depth.geometry.index = s.lods.pick(s.near);
      if (s.n) { s.depth.instanceMatrix.needsUpdate = true; s.data.needsUpdate = true; }
    }
  }
  dispose(): void {
    for (const m of this.warm) { this.parent.remove(m); (m.material as THREE.Material).dispose(); m.geometry.dispose(); m.dispose(); }
    for (const s of this.sets.values()) {
      this.parent.remove(s.depth, s.color);
      (s.depth.material as THREE.Material).dispose(); (s.color.material as THREE.Material).dispose();
      s.depth.dispose(); s.color.dispose(); s.depth.geometry.dispose();
    }
    this.sets.clear();
  }
}

const RING_VERT = /* glsl */ `
attribute vec4 aRing; attribute vec3 aCol;
varying vec2 vQ; varying vec4 vR; varying vec3 vC;
void main(){
  vQ = position.xz; vR = aRing; vC = aCol;
  gl_Position = projectionMatrix*viewMatrix*modelMatrix*instanceMatrix*vec4(position, 1.0);
}`;
const RING_FRAG = /* glsl */ `
uniform float uTime; varying vec2 vQ; varying vec4 vR; varying vec3 vC;
float band(float r, float c, float w){ float d = abs(r - c); float a = fwidth(r)*1.2 + w; return 1.0 - smoothstep(w, a + 0.004, d); }
void main(){
  float r = length(vQ); float an = atan(vQ.x, vQ.y)/6.2831853 + 0.5;
  float g;
  if (vR.z < 0.5){
    float done = step(an, vR.x);
    float seg = smoothstep(0.03, 0.09, abs(fract(an*24.0) - 0.5)*0.0 + min(fract(an*24.0), 1.0 - fract(an*24.0)));
    g = band(r, 0.86, 0.035)*seg*(0.12 + done*1.4);
    g += band(r, 0.95, 0.006)*0.5 + band(r, 0.77, 0.004)*0.35;
    float head = exp(-pow((an - vR.x)*40.0, 2.0))*exp(-pow((r - 0.86)*9.0, 2.0));
    g += head*2.6;
    float sw = fract(an - uTime*0.35 + vR.w);
    g += band(r, 0.68, 0.01)*pow(sw, 3.0)*0.8;
  } else {
    float sw = fract(an*2.0 + uTime*0.9 + vR.w);
    g = band(r, 0.9, 0.012)*(0.8 + 1.6*pow(sw, 6.0));
    g += exp(-pow((r - 0.9)*7.0, 2.0))*0.35;
    g += smoothstep(0.2, 0.9, r)*step(r, 0.9)*0.10*(0.6 + 0.4*sin(r*70.0 - uTime*12.0));
  }
  if (!(g > 0.003)) discard;
  gl_FragColor = vec4(vC*g*vR.y, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.a = 0.0;
}`;

const _m = new THREE.Matrix4();
const RING_CAP = 96;

/** Flat holographic rings: kind 0 = build progress on the pad, kind 1 = the travelling scan plane. */
export class Rings {
  private mesh: THREE.InstancedMesh;
  private par: THREE.InstancedBufferAttribute;
  private col: THREE.InstancedBufferAttribute;
  private n = 0;
  constructor(private parent: THREE.Object3D) {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.par = new THREE.InstancedBufferAttribute(new Float32Array(RING_CAP * 4), 4);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(RING_CAP * 3), 3);
    g.setAttribute('aRing', this.par); g.setAttribute('aCol', this.col);
    this.mesh = fxMesh(g, new THREE.ShaderMaterial({ vertexShader: RING_VERT, fragmentShader: RING_FRAG, uniforms: { uTime }, side: THREE.DoubleSide, ...additive }), RING_CAP, 3);
    parent.add(this.mesh);
  }
  begin(): void { this.n = 0; }
  push(kind: 0 | 1, x: number, y: number, z: number, radius: number, progress: number, alpha: number, color: THREE.Color, seed: number): void {
    if (this.n >= RING_CAP) return;
    _m.makeScale(radius, 1, radius).setPosition(x, y, z).toArray(this.mesh.instanceMatrix.array as Float32Array, this.n * 16);
    this.par.setXYZW(this.n, progress, alpha, kind, seed);
    this.col.setXYZ(this.n, color.r, color.g, color.b);
    this.n++;
  }
  end(): void {
    this.mesh.count = this.n; this.mesh.visible = this.n > 0;
    if (this.n) { this.mesh.instanceMatrix.needsUpdate = true; this.par.needsUpdate = true; this.col.needsUpdate = true; }
  }
  dispose(): void { this.parent.remove(this.mesh); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}

const ORB_CAP = 512;
/** Camera-facing plasma beads. */
export class Orbs {
  private mesh: THREE.InstancedMesh;
  private col: THREE.InstancedBufferAttribute;
  private n = 0;
  constructor(private parent: THREE.Object3D) {
    const g = new THREE.PlaneGeometry(2, 2);
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(ORB_CAP * 4), 4);
    g.setAttribute('aCol', this.col);
    this.mesh = fxMesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime }, ...additive,
      vertexShader: /* glsl */ `attribute vec4 aCol; varying vec2 vQ; varying vec4 vC;
        void main(){ vQ = position.xy; vC = aCol; vec4 c = viewMatrix*modelMatrix*instanceMatrix*vec4(0.0,0.0,0.0,1.0);
        c.xy += position.xy*instanceMatrix[0][0]; gl_Position = projectionMatrix*c; }`,
      fragmentShader: /* glsl */ `uniform float uTime; varying vec2 vQ; varying vec4 vC;
        void main(){ float r = length(vQ); float an = atan(vQ.y, vQ.x);
        float spk = 0.5 + 0.5*sin(an*5.0 + uTime*23.0 + vC.a*40.0)*sin(an*3.0 - uTime*17.0);
        float g = exp(-r*r*9.0)*0.9 + exp(-r*r*46.0)*4.0 + exp(-r*5.0)*spk*0.35;
        g *= smoothstep(1.0, 0.6, r); if (!(g > 0.003)) discard;
        gl_FragColor = vec4(mix(vC.rgb, vec3(1.0), exp(-r*r*40.0)*0.8)*g, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.a = 0.0; }`,
    }), ORB_CAP, 4);
    parent.add(this.mesh);
  }
  begin(): void { this.n = 0; }
  push(x: number, y: number, z: number, size: number, color: THREE.Color, intensity: number, seed: number): void {
    if (this.n >= ORB_CAP || size <= 0) return;
    _m.makeScale(size, size, size).setPosition(x, y, z).toArray(this.mesh.instanceMatrix.array as Float32Array, this.n * 16);
    this.col.setXYZW(this.n++, color.r * intensity, color.g * intensity, color.b * intensity, seed);
  }
  end(): void {
    this.mesh.count = this.n; this.mesh.visible = this.n > 0;
    if (this.n) { this.mesh.instanceMatrix.needsUpdate = true; this.col.needsUpdate = true; }
  }
  dispose(): void { this.parent.remove(this.mesh); this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.dispose(); }
}
