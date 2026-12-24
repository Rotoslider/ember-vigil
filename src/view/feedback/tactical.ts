/**
 * Tactical overlay: rings, reticles, strips and lit cells projected onto the battlefield.
 * One full-screen pass rebuilds the world position from scene depth, so shapes drape over ramps, steps and terrain
 * with pixel-sharp edges. A height map of the deck keeps the light off towers and units standing in it.
 */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import { CELL } from '../../core/types';
import type { ViewContext } from '../types';

export const MAX_RINGS = 4;
export const MAX_BOXES = 3;
/** Height-map texels per cell. */
const RES = 4;

/** range = tower reach (with optional dead zone), reticle = ability area, ping = waves rolling out from a point. */
export type RingStyle = 'range' | 'reticle' | 'ping';
const STYLE: Record<RingStyle, number> = { range: 0, reticle: 1, ping: 2 };

const VERT = /* glsl */ `
void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FRAG = /* glsl */ `
precision highp float;
uniform highp sampler2D tDepth;
uniform highp sampler2D tHeight;   // r = deck height, g = 1 on the platform
uniform sampler2D tCells;          // r = strength of the lit cell
uniform vec4 uDepth;               // near, far, 1/w, 1/h
uniform mat4 uInvVP;
uniform vec3 uEye;
uniform vec2 uMap;                 // map size in metres
uniform float uTime, uPx, uCellAlpha;
uniform vec3 uCellColor;
uniform vec4 uRing[${MAX_RINGS}];  // x, z, radius, inner radius
uniform vec4 uRingCol[${MAX_RINGS}]; // rgb, alpha
uniform float uRingStyle[${MAX_RINGS}];
uniform float uRingMark[${MAX_RINGS}];  // teeth on the edge: 1 outward (range raised), -1 inward (range cut)
uniform float uBoxNo[${MAX_BOXES}];     // 1 = crossed out
uniform vec4 uBox[${MAX_BOXES}];   // x, z, half size, alpha
uniform vec3 uBoxCol[${MAX_BOXES}];
uniform vec4 uStrip;               // x, z, dirX, dirZ
uniform vec4 uStripDim;            // half length, half width, alpha, charge
uniform vec3 uStripCol;

float line(float d, float w, float pw){ return 1.0 - smoothstep(w, w + pw*1.5, abs(d)); }

void main(){
  vec2 uv = gl_FragCoord.xy*uDepth.zw;
  float z = texture2D(tDepth, uv).r;
  if (z >= 0.999999) discard;
  vec4 h = uInvVP*vec4(vec3(uv, z)*2.0 - 1.0, 1.0);
  vec3 p = h.xyz/h.w;
  float dist = length(p - uEye);
  float pw = dist*uPx;
  vec2 mapUv = p.xz/uMap;
  float solid = 0.0, onDeck = 0.32;
  if (mapUv.x > 0.0 && mapUv.y > 0.0 && mapUv.x < 1.0 && mapUv.y < 1.0){
    vec2 hm = texture2D(tHeight, mapUv).rg;
    solid = step(0.5, hm.g);
    if (solid > 0.5){
      float dy = p.y - hm.r;
      onDeck = 1.0 - smoothstep(0.32, 0.62, dy); // towers, units and props stay dark
    }
  }
  if (onDeck < 0.01) discard;

  vec3 col = vec3(0.0);
  float cover = 0.0;

  // ── lit cells
  if (uCellAlpha > 0.003 && solid > 0.5){
    float v = texture2D(tCells, mapUv).r;
    if (v > 0.01){
      vec2 q = abs(fract(p.xz/${CELL.toFixed(1)}) - 0.5)*${CELL.toFixed(1)};
      float m = max(q.x, q.y);
      float inside = 1.0 - smoothstep(1.72, 1.72 + pw, m);
      float rim = line(m - 1.66, 0.045, pw);
      float corner = rim*smoothstep(0.9, 1.3, min(q.x, q.y));
      float scan = 0.75 + 0.25*sin((p.x + p.z)*1.6 - uTime*3.0);
      float a = (inside*0.10*scan + rim*0.22 + corner*0.7)*v*uCellAlpha;
      col += uCellColor*a; cover += a*0.35;
    }
  }

  // ── rings
  for (int i = 0; i < ${MAX_RINGS}; i++){
    float A = uRingCol[i].a;
    if (A < 0.003) continue;
    vec2 d2 = p.xz - uRing[i].xy;
    float d = length(d2), R = uRing[i].z, r0 = uRing[i].w;
    if (d > R + 1.5 + pw*3.0) continue;
    float an = atan(d2.y, d2.x);
    float a = 0.0;
    float st = uRingStyle[i];
    if (st > 1.5){
      // ping: concentric waves
      float w = fract(d/11.0 - uTime*1.1);
      float crest = pow(w, 7.0)*(1.0 - smoothstep(0.96, 1.0, w));
      a = (crest*0.85 + 0.03)*(1.0 - d/R)*step(d, R);
    } else {
      float w = max(0.07, pw*0.9);
      float inR = step(d, R);
      a += line(d - R, w, pw)*1.15;
      a += exp(-(R - d)*0.55)*inR*0.2;           // glow hugging the inside of the edge
      float ticks = floor(R*2.2);
      float seg = abs(fract(an/6.2831853*ticks + uTime*(st > 0.5 ? 0.5 : 0.12)) - 0.5);
      if (st < 0.5){
        a += line(d - R + 0.55, w*0.8, pw)*smoothstep(0.2, 0.26, seg)*0.55;
        a += inR*0.035;
        float mk = uRingMark[i];
        if (mk != 0.0){
          // solid triangles standing on the edge, one every 2.4 m or so
          float n = max(8.0, floor(R*2.6));
          float t = abs(fract(an/6.2831853*n + uTime*0.06*mk) - 0.5)*6.2831853*R/n;
          float hgt = (d - R)*mk, H = max(0.85, pw*6.0);
          a += step(0.0, hgt)*(1.0 - smoothstep(0.0, pw*1.5, t - (H - hgt)*0.62))*step(hgt, H)*0.95;
        }
        if (r0 > 0.01){
          // dead zone: hatched disc
          float inner = 1.0 - smoothstep(r0 - pw, r0, d);
          float hatch = smoothstep(0.62, 0.72, fract((p.x + p.z)*0.55 - uTime*0.15));
          float dz = line(d - r0, w, pw) + inner*hatch*0.17;
          col += vec3(1.0, 0.32, 0.2)*dz*A*onDeck; cover += dz*A*0.4;
          a *= 1.0 - inner*0.85;
        }
      } else {
        float sweep = pow(fract(an/6.2831853 - uTime*0.55), 5.0);
        a += line(d - R*0.86, max(0.2, w*2.0), pw)*smoothstep(0.24, 0.3, seg)*0.8;
        a += inR*(0.07 + 0.22*sweep);
        a += line(d - R*fract(uTime*0.7), w, pw)*0.45*(1.0 - fract(uTime*0.7));
        float cross_ = min(abs(d2.x), abs(d2.y));
        a += (1.0 - smoothstep(w, w + pw*1.5, cross_))*step(0.7, d)*step(d, 2.2)*0.9;
      }
    }
    a *= A;
    col += uRingCol[i].rgb*a; cover += a*0.4;
  }

  // ── corner brackets
  for (int i = 0; i < ${MAX_BOXES}; i++){
    float A = uBox[i].w;
    if (A < 0.003) continue;
    vec2 q = abs(p.xz - uBox[i].xy);
    float H = uBox[i].z;
    float m = max(q.x, q.y);
    if (m > H + 0.6) continue;
    float edge = line(m - H, max(0.09, pw), pw)*smoothstep(H*0.45, H*0.55, min(q.x, q.y));
    if (uBoxNo[i] > 0.5){
      vec2 s2 = p.xz - uBox[i].xy;
      float x_ = min(abs(s2.x - s2.y), abs(s2.x + s2.y))*0.7071;
      edge = max(edge, line(x_, max(0.13, pw*1.2), pw)*step(m, H*0.78));
    }
    float a = (edge*1.4 + exp(-abs(m - H)*2.6)*0.18*step(m, H))*A;
    col += uBoxCol[i]*a; cover += a*0.45;
  }

  // ── strike strip
  if (uStripDim.z > 0.003){
    vec2 d2 = p.xz - uStrip.xy;
    float u = dot(d2, uStrip.zw), v = dot(d2, vec2(-uStrip.w, uStrip.z));
    float L = uStripDim.x, W = uStripDim.y;
    float du = abs(u) - L, dv = abs(v) - W;
    float sd = max(du, dv);
    if (sd < 1.0){
      float w = max(0.09, pw);
      float in_ = step(sd, 0.0);
      float a = line(sd, w, pw)*1.4 + exp(sd*0.8)*in_*0.16;
      float chev = fract((u - abs(v)*0.8)/4.4 - uTime*1.5);
      a += in_*smoothstep(0.55, 0.62, chev)*(1.0 - smoothstep(0.86, 0.95, chev))*0.42;
      a += in_*line(v, w*0.6, pw)*0.8;
      float head = fract(uTime*0.6)*2.0*L - L;
      a += in_*exp(-abs(u - head)*0.9)*0.7;
      a *= uStripDim.z;
      col += uStripCol*a; cover += a*0.45;
    }
  }

  cover = clamp(cover, 0.0, 0.55)*onDeck;
  col *= onDeck;
  if (cover + col.r + col.g + col.b < 0.004) discard;
  gl_FragColor = vec4(col*1.7, cover);
}`;

export class TacticalOverlay {
  private readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly heightTex: THREE.DataTexture;
  private readonly cellTex: THREE.DataTexture;
  private readonly cellData: Uint8Array<ArrayBuffer>;
  private readonly rings: THREE.Vector4[];
  private readonly ringCols: THREE.Vector4[];
  private readonly ringStyle: number[];
  private readonly ringMark: number[];
  private readonly boxNo: number[];
  private readonly boxes: THREE.Vector4[];
  private readonly boxCols: THREE.Color[];
  private readonly tmp = new THREE.Color();
  private readonly w: number;
  private readonly h: number;

  constructor(private readonly ctx: ViewContext) {
    const { map } = ctx.world;
    this.w = map.width;
    this.h = map.height;
    const tw = this.w * RES, th = this.h * RES;
    const heights = new Float32Array(tw * th * 2);
    for (let z = 0; z < th; z++) for (let x = 0; x < tw; x++) {
      const o = (z * tw + x) * 2;
      const cell = map.cells[Math.floor(z / RES)]?.[Math.floor(x / RES)] ?? '.';
      heights[o] = ctx.world.heightAt(((x + 0.5) / RES) * CELL, ((z + 0.5) / RES) * CELL);
      heights[o + 1] = cell === '.' ? 0 : 1;
    }
    this.heightTex = new THREE.DataTexture(heights, tw, th, THREE.RGFormat, THREE.FloatType);
    this.heightTex.needsUpdate = true;
    this.cellData = new Uint8Array(this.w * this.h);
    this.cellTex = new THREE.DataTexture(this.cellData, this.w, this.h, THREE.RedFormat, THREE.UnsignedByteType);
    this.cellTex.unpackAlignment = 1;
    this.cellTex.needsUpdate = true;

    this.rings = Array.from({ length: MAX_RINGS }, () => new THREE.Vector4());
    this.ringCols = Array.from({ length: MAX_RINGS }, () => new THREE.Vector4());
    this.ringStyle = new Array<number>(MAX_RINGS).fill(0);
    this.ringMark = new Array<number>(MAX_RINGS).fill(0);
    this.boxNo = new Array<number>(MAX_BOXES).fill(0);
    this.boxes = Array.from({ length: MAX_BOXES }, () => new THREE.Vector4());
    this.boxCols = Array.from({ length: MAX_BOXES }, () => new THREE.Color());

    const mat = new THREE.ShaderMaterial({
      name: 'ev.tactical', vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        tDepth: { value: null }, tHeight: { value: this.heightTex }, tCells: { value: this.cellTex },
        uDepth: ctx.engine.depthParams, uInvVP: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() },
        uMap: { value: new THREE.Vector2(this.w * CELL, this.h * CELL) },
        uTime: { value: 0 }, uPx: { value: 0.001 }, uCellAlpha: { value: 0 }, uCellColor: { value: new THREE.Color() },
        uRing: { value: this.rings }, uRingCol: { value: this.ringCols }, uRingStyle: { value: this.ringStyle }, uRingMark: { value: this.ringMark }, uBoxNo: { value: this.boxNo },
        uBox: { value: this.boxes }, uBoxCol: { value: this.boxCols },
        uStrip: { value: new THREE.Vector4(0, 0, 1, 0) }, uStripDim: { value: new THREE.Vector4() }, uStripCol: { value: new THREE.Color() },
      },
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = 'fb.tactical';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -20;
    this.mesh.layers.set(LAYERS.FX);
    this.mesh.visible = false;
    this.mesh.onBeforeRender = (_r, _s, camera) => {
      const cam = camera as THREE.PerspectiveCamera;
      const u = mat.uniforms;
      (u.uInvVP.value as THREE.Matrix4).multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
      (u.uEye.value as THREE.Vector3).setFromMatrixPosition(cam.matrixWorld);
      u.uPx.value = (2 / cam.projectionMatrix.elements[5]) * ctx.engine.depthParams.value.w;
    };
    ctx.root.add(this.mesh);
  }

  /** `mark` puts teeth on a range ring: 1 points outward (range raised), -1 inward (range cut). */
  ring(i: number, x: number, z: number, radius: number, color: string, alpha: number, style: RingStyle = 'range', inner = 0, mark: -1 | 0 | 1 = 0): void {
    this.rings[i].set(x, z, radius, inner);
    this.tmp.set(color);
    this.ringCols[i].set(this.tmp.r, this.tmp.g, this.tmp.b, alpha);
    this.ringStyle[i] = STYLE[style];
    this.ringMark[i] = mark;
  }
  ringOff(i: number): void {
    this.ringCols[i].w = 0;
  }
  /** `crossed`: strike the cell out (nothing can be built here). */
  box(i: number, x: number, z: number, half: number, color: string, alpha: number, crossed = false): void {
    this.boxNo[i] = crossed ? 1 : 0;
    this.boxes[i].set(x, z, half, alpha);
    this.boxCols[i].set(color);
  }
  boxOff(i: number): void {
    this.boxes[i].w = 0;
  }
  strip(x: number, z: number, dirX: number, dirZ: number, length: number, width: number, color: string, alpha: number): void {
    const u = this.mesh.material.uniforms;
    (u.uStrip.value as THREE.Vector4).set(x, z, dirX, dirZ);
    (u.uStripDim.value as THREE.Vector4).set(length / 2, width / 2, alpha, 0);
    (u.uStripCol.value as THREE.Color).set(color);
  }
  stripOff(): void {
    (this.mesh.material.uniforms.uStripDim.value as THREE.Vector4).z = 0;
  }

  /** Rewrite the lit-cell mask; `test` returns 0..1 per cell. Call only when the shape changes. */
  setCells(test: ((cx: number, cz: number) => number) | null): void {
    if (test) for (let z = 0; z < this.h; z++) for (let x = 0; x < this.w; x++) this.cellData[z * this.w + x] = Math.round(test(x, z) * 255);
    else this.cellData.fill(0);
    this.cellTex.needsUpdate = true;
  }
  cells(color: string, alpha: number): void {
    const u = this.mesh.material.uniforms;
    (u.uCellColor.value as THREE.Color).set(color);
    u.uCellAlpha.value = alpha;
  }

  update(time: number): void {
    const u = this.mesh.material.uniforms;
    let on = (u.uCellAlpha.value as number) > 0.003 || (u.uStripDim.value as THREE.Vector4).z > 0.003;
    for (const c of this.ringCols) on ||= c.w > 0.003;
    for (const b of this.boxes) on ||= b.w > 0.003;
    u.uTime.value = time;
    // The depth target is recreated when the quality tier changes: read it every frame.
    const depth = this.ctx.engine.getDepthTexture();
    u.tDepth.value = depth;
    this.mesh.visible = on && depth !== null;
  }

  dispose(): void {
    this.ctx.root.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.heightTex.dispose();
    this.cellTex.dispose();
  }
}
