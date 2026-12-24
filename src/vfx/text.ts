/**
 * Pooled floating text (damage numbers, +flux): instanced glyph quads from a canvas glyph atlas
 * drawn once with a system font. Rise / pop / fade are evaluated in the vertex shader.
 */
import * as THREE from 'three';
import { LAYERS } from '../core/engine';

const COLS = 16, ROWS = 7, CW = 64, CH = 88;
const EXTRA = '×•▲▼★◆→←↑↓±∞°…';
const G_FLOATS = 12;
const LIFE = 1.25;

const VERT = /* glsl */ `
uniform float uTime, uLife;
attribute vec4 iPos; attribute vec4 iGlyph; attribute vec4 iCol; // iGlyph: x offset (em), cell u, cell v, width frac
varying vec2 vUv; varying vec4 vCol;
void main(){
  float age = (uTime - iPos.w)/uLife;
  if (age < 0.0 || age >= 1.0 || iCol.a <= 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float dist = length(cameraPosition - iPos.xyz);
  float s = iCol.a*clamp(dist/48.0, 0.6, 3.0);
  float pop = 1.0 + 0.55*exp(-age*14.0) - 0.25*smoothstep(0.7, 1.0, age);
  s *= pop;
  vec3 c = iPos.xyz + camU*(age*(2.0 - age)*1.5*s + 0.2);
  vec2 q = vec2(iGlyph.x + position.x*iGlyph.w, position.y*${(CH / CW).toFixed(4)});
  vec3 wp = c + (camR*q.x + camU*q.y)*s;
  gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
  vUv = vec2((iGlyph.y + 0.5 + position.x*iGlyph.w)/${COLS}.0, 1.0 - (iGlyph.z + 1.0 - (position.y + 0.5))/${ROWS}.0);
  vCol = vec4(iCol.rgb, smoothstep(1.0, 0.62, age));
}`;
const FRAG = /* glsl */ `
uniform sampler2D uGlyphs;
varying vec2 vUv; varying vec4 vCol;
void main(){
  vec4 t = texture2D(uGlyphs, vUv);
  float a = t.a*vCol.a;
  if (!(a >= 0.01)) discard;
  vec3 col = mix(vec3(0.0), vCol.rgb, t.r);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb*a, a);
}`;

export class FloatingText {
  readonly mesh: THREE.Mesh;
  private data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geometry: THREE.InstancedBufferGeometry;
  private material: THREE.ShaderMaterial;
  private texture: THREE.CanvasTexture;
  private advance = new Float32Array(COLS * ROWS);
  private extra = new Map<string, number>();
  private cursor = 0;
  private filled = 0;
  private dirty = false;
  readonly capacity = 2048;

  constructor(uTime: { value: number }) {
    const canvas = document.createElement('canvas');
    canvas.width = COLS * CW;
    canvas.height = ROWS * CH;
    const ctx = canvas.getContext('2d')!;
    ctx.font = `800 58px "Bahnschrift", "DIN Alternate", "Segoe UI", "Inter", "Noto Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const chars: string[] = [];
    for (let c = 32; c < 127; c++) chars.push(String.fromCharCode(c));
    for (const ch of EXTRA) { this.extra.set(ch, chars.length); chars.push(ch); }
    chars.forEach((ch, i) => {
      const cx = (i % COLS) * CW + CW / 2, cy = Math.floor(i / COLS) * CH + CH / 2 + 2;
      const w = ctx.measureText(ch).width;
      this.advance[i] = Math.min(1, (w + 6) / CW);
      ctx.strokeStyle = 'rgba(0,0,0,0.92)';
      ctx.lineWidth = 9;
      ctx.strokeText(ch, cx, cy, CW - 8);
      ctx.fillStyle = '#fff';
      ctx.fillText(ch, cx, cy, CW - 8);
    });
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.NoColorSpace;
    this.texture.anisotropy = 4;
    this.data = new Float32Array(this.capacity * G_FLOATS);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, G_FLOATS, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    geo.setAttribute('iGlyph', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    geo.setAttribute('iCol', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8));
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime, uLife: { value: LIFE }, uGlyphs: { value: this.texture } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 30;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.enable(LAYERS.FX);
  }

  private glyph(ch: string): number {
    const c = ch.charCodeAt(0);
    if (c >= 32 && c < 127) return c - 32;
    return this.extra.get(ch) ?? 31; // '?'
  }

  spawn(time: number, text: string, x: number, y: number, z: number, r: number, g: number, b: number, size: number): void {
    const n = Math.min(text.length, 24);
    let total = 0;
    for (let i = 0; i < n; i++) total += this.advance[this.glyph(text[i])] * 0.9;
    let pen = -total / 2;
    const d = this.data;
    for (let i = 0; i < n; i++) {
      const gi = this.glyph(text[i]);
      const adv = this.advance[gi] * 0.9;
      if (text[i] !== ' ') {
        const o = this.cursor * G_FLOATS;
        d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = time;
        d[o + 4] = pen + adv / 2; d[o + 5] = gi % COLS; d[o + 6] = Math.floor(gi / COLS); d[o + 7] = Math.min(1, this.advance[gi] + 0.16);
        d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = size;
        this.cursor = (this.cursor + 1) % this.capacity;
        this.filled = Math.min(this.capacity, this.filled + 1);
      }
      pen += adv;
    }
    this.dirty = true;
  }
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.geometry.instanceCount = this.filled;
    this.buffer.needsUpdate = true;
  }
  clear(): void { this.filled = 0; this.cursor = 0; this.geometry.instanceCount = 0; }
  dispose(): void { this.geometry.dispose(); this.material.dispose(); this.texture.dispose(); }
}
