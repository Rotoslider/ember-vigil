/** Screen-facing marks: the readable refusal label and the target line with its lock-on bracket. */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import type { BuildRefusal } from '../../sim';
import type { ViewContext } from '../types';

const REASON: Record<BuildRefusal, string> = {
  'game over': 'BATTLE IS OVER',
  'tower locked': 'TOWER NOT UNLOCKED',
  'out of bounds': 'OUTSIDE THE PLATFORM',
  'not buildable': 'CANNOT BUILD HERE',
  occupied: 'CELL OCCUPIED',
  'tower limit reached': 'TOWER LIMIT REACHED',
  'insufficient flux': 'NOT ENOUGH FLUX',
  'enemy in cell': 'ENEMY IN THE WAY',
  'would block the path': 'WOULD SEAL THE ROUTE',
  'would trap enemies': 'WOULD TRAP ENEMIES',
};
export const refusalText = (reason: string): string => (REASON as Record<string, string>)[reason] ?? reason.toUpperCase();

const LW = 512, LH = 96;

/** A constant-screen-size plate; its canvas is redrawn only when the text or colour changes. */
export class Label {
  private readonly canvas = document.createElement('canvas');
  private readonly tex: THREE.CanvasTexture;
  private readonly sprite: THREE.Sprite;
  private key = '';
  constructor(private readonly root: THREE.Group) {
    this.canvas.width = LW;
    this.canvas.height = LH;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false }));
    this.sprite.name = 'fb.label';
    this.sprite.layers.set(LAYERS.FX);
    this.sprite.renderOrder = 60;
    this.sprite.center.set(0.5, 0);
    this.sprite.scale.set(0.24, (0.24 * LH) / LW, 1);
    this.sprite.visible = false;
    root.add(this.sprite);
  }
  show(text: string, color: string, pos: THREE.Vector3): void {
    this.sprite.visible = true;
    this.sprite.position.copy(pos);
    const key = text + color;
    if (key === this.key) return;
    this.key = key;
    const g = this.canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, LW, LH);
    g.font = '700 34px "Bahnschrift", "DIN Alternate", "Segoe UI", "Inter", "Noto Sans", system-ui, sans-serif';
    const tw = Math.min(LW - 92, g.measureText(text).width);
    const w = tw + 84, x = (LW - w) / 2, c = 14;
    g.beginPath();
    g.moveTo(x + c, 8);
    g.lineTo(x + w, 8);
    g.lineTo(x + w, LH - 8 - c);
    g.lineTo(x + w - c, LH - 8);
    g.lineTo(x, LH - 8);
    g.lineTo(x, 8 + c);
    g.closePath();
    g.fillStyle = 'rgba(10,6,10,0.86)';
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 3;
    g.stroke();
    g.save();
    g.translate(x + 34, LH / 2);
    g.beginPath();
    g.arc(0, 0, 14, 0, Math.PI * 2);
    g.moveTo(-9.5, -9.5);
    g.lineTo(9.5, 9.5);
    g.lineWidth = 5;
    g.stroke();
    g.restore();
    g.fillStyle = '#ffffff';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.fillText(text, x + 62, LH / 2 + 2, LW - 92);
    this.tex.needsUpdate = true;
  }
  hide(): void {
    this.sprite.visible = false;
  }
  dispose(): void {
    this.root.remove(this.sprite);
    this.sprite.material.dispose();
    this.tex.dispose();
  }
}

const LINE_VERT = /* glsl */ `
uniform vec3 uA, uB; uniform float uPx;
varying vec2 vP; varying float vLen;
void main(){
  vec3 c = mix(uA, uB, position.y);
  vec3 dir = normalize(uB - uA + 1e-5);
  vec3 side = normalize(cross(dir, cameraPosition - c));
  float w = max(0.09, length(cameraPosition - c)*uPx*3.0);
  vLen = length(uB - uA);
  vP = vec2(position.x, position.y*vLen);
  gl_Position = projectionMatrix*viewMatrix*vec4(c + side*position.x*w, 1.0);
}`;
const LINE_FRAG = /* glsl */ `
uniform float uTime, uAlpha; uniform vec3 uColor;
varying vec2 vP; varying float vLen;
void main(){
  float f = fract(vP.y/1.5 - uTime*2.2);
  float dash = smoothstep(0.35, 0.42, f)*(1.0 - smoothstep(0.9, 0.98, f));
  float core = 1.0 - smoothstep(0.35, 1.0, abs(vP.x));
  float ends = smoothstep(0.0, 1.2, vP.y)*smoothstep(0.0, 1.0, vLen - vP.y);
  float a = core*(0.18 + dash)*ends*uAlpha;
  gl_FragColor = vec4(uColor*a*1.8, a*0.3);
}`;
const LOCK_VERT = /* glsl */ `
uniform vec3 uB; uniform float uSize, uPx;
varying vec2 vP;
void main(){
  vec4 mv = viewMatrix*vec4(uB, 1.0);
  float s = max(uSize, -mv.z*uPx*16.0);
  mv.xy += position.xy*s*1.3;
  mv.z += uSize;
  vP = position.xy*1.3;
  gl_Position = projectionMatrix*mv;
}`;
const LOCK_FRAG = /* glsl */ `
uniform float uTime, uAlpha; uniform vec3 uColor;
varying vec2 vP;
void main(){
  float r = length(vP), an = atan(vP.y, vP.x) + uTime*0.9;
  float fw = fwidth(r);
  float arc = smoothstep(0.1, 0.14, abs(fract(an/6.2831853*3.0) - 0.5));
  float ring = (1.0 - smoothstep(0.045, 0.045 + fw*1.5, abs(r - 1.0)))*arc;
  float tick = (1.0 - smoothstep(0.03, 0.03 + fw*1.5, min(abs(vP.x), abs(vP.y))))*step(0.72, r)*step(r, 0.92);
  float a = (ring + tick*0.8)*uAlpha;
  if (a < 0.005) discard;
  gl_FragColor = vec4(uColor*a*2.0, a*0.4);
}`;

export class TargetMark {
  private readonly line: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly lock: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly u = {
    uA: { value: new THREE.Vector3() }, uB: { value: new THREE.Vector3() }, uSize: { value: 1 }, uPx: { value: 0.001 },
    uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color() },
  };
  constructor(private readonly ctx: ViewContext) {
    const make = (vs: string, fs: string, pos: number[], depthTest: boolean): THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      geo.setIndex([0, 1, 2, 2, 1, 3]);
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        name: 'ev.target', vertexShader: vs, fragmentShader: fs, uniforms: this.u, transparent: true, depthTest, depthWrite: false,
        toneMapped: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }));
      m.frustumCulled = false;
      m.renderOrder = 40;
      m.layers.set(LAYERS.FX);
      m.visible = false;
      ctx.root.add(m);
      return m;
    };
    this.line = make(LINE_VERT, LINE_FRAG, [-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], true);
    this.lock = make(LOCK_VERT, LOCK_FRAG, [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], false);
  }
  show(from: THREE.Vector3, to: THREE.Vector3, size: number, color: string, alpha: number, time: number): void {
    this.u.uA.value.copy(from);
    this.u.uB.value.copy(to);
    this.u.uSize.value = size;
    this.u.uAlpha.value = alpha;
    this.u.uTime.value = time;
    this.u.uColor.value.set(color);
    this.u.uPx.value = (2 / this.ctx.engine.camera.projectionMatrix.elements[5]) * this.ctx.engine.depthParams.value.w;
    this.line.visible = this.lock.visible = alpha > 0.01;
  }
  hide(): void {
    this.line.visible = this.lock.visible = false;
  }
  dispose(): void {
    for (const m of [this.line, this.lock]) {
      this.ctx.root.remove(m);
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
