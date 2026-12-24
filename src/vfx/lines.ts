/**
 * Camera-facing line geometry: instanced joined segments (lightning bolts, ribbon trails) and
 * stateless tracer streaks. One draw call per system.
 */
import * as THREE from 'three';
import { LAYERS } from '../core/engine';
import type { Rng } from '../core/util';

export interface LineShared {
  uTime: { value: number };
  uViewH: { value: number };
  uNoise: { value: THREE.Texture };
}

const SEG_FLOATS = 28;

const SEG_VERT = /* glsl */ `
uniform float uTime, uViewH;
attribute vec3 iPrev; attribute vec3 iA; attribute vec3 iB; attribute vec3 iNext;
attribute vec2 iWidth; attribute vec4 iColA; attribute vec4 iColB; attribute vec4 iT; attribute vec2 iU;
varying vec4 vCol; varying vec4 vP; // side, u, env, seed
varying float vAdd;
void main(){
#ifdef STYLE_BOLT
  if (uTime < iT.x || uTime > iT.y){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float env = clamp((uTime - iT.x)/max(iT.y - iT.x, 1e-4), 0.0, 1.0);
#else
  float env = 0.0;
#endif
  float k = position.x;
  vec3 P = mix(iA, iB, k);
  vec3 d0 = iB - iA;
  vec3 tn = k < 0.5 ? (iA - iPrev) + d0 : d0 + (iNext - iB);
  tn = normalize(dot(tn, tn) > 1e-8 ? tn : d0);
  vec3 toCam = cameraPosition - P;
  vec3 side = cross(tn, toCam); float sl = length(side);
  side = sl > 1e-5 ? side/sl : vec3(1.0, 0.0, 0.0);
  float w = mix(iWidth.x, iWidth.y, k);
  vec4 col = mix(iColA, iColB, k);
  float px = w*projectionMatrix[1][1]/max(length(toCam), 0.1)*uViewH*0.5;
  float minPx = 2.5;
  if (px < minPx){ float s = minPx/max(px, 0.02); w *= s; col.a /= s; }
  vec3 wp = P + side*(position.y*w*0.5);
  gl_Position = projectionMatrix*viewMatrix*vec4(wp, 1.0);
  vCol = col; vP = vec4(position.y, mix(iU.x, iU.y, k), env, iT.z); vAdd = iT.w;
}`;

const SEG_FRAG = /* glsl */ `
uniform float uTime; uniform sampler2D uNoise;
varying vec4 vCol; varying vec4 vP; varying float vAdd;
void main(){
  float v = vP.x;
  vec3 col; float a;
#ifdef STYLE_BOLT
  float e = vP.z;
  float flick = 0.72 + 0.28*sin(uTime*97.0 + vP.w*51.0)*sin(uTime*41.0 + vP.w*17.0);
  float I = pow(1.0 - e, 1.6)*flick;
  float core = smoothstep(0.2, 0.02, abs(v))*(1.0 - smoothstep(0.25, 0.8, e));
  float glow = exp(-v*v*9.0);
  float halo = exp(-v*v*2.4)*0.28;
  col = vCol.rgb*(glow*2.2 + halo)*I + vec3(1.0, 0.98, 0.95)*core*9.0*I;
  a = clamp((glow + halo)*I, 0.0, 1.0)*vCol.a;
#else
  float prof = pow(max(1.0 - v*v, 0.0), 1.4);
  vec2 nuv = vec2(vP.y*0.11, v*0.25 + vP.w);
  float n = texture2D(uNoise, nuv).r*0.6 + texture2D(uNoise, nuv*2.7 + 0.3).g*0.4;
  float nz = mix(1.0, smoothstep(0.2, 0.75, n)*1.5, 1.0 - vAdd*0.6);
  float corew = smoothstep(0.45, 0.0, abs(v));
  col = vCol.rgb*(1.0 + corew*vAdd*1.5);
  a = prof*nz*vCol.a;
#endif
  if (!(a >= 0.003)) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb*a, a*(1.0 - vAdd));
}`;

/** Instanced segment strip renderer. */
export class SegmentMesh {
  readonly mesh: THREE.Mesh;
  readonly data: Float32Array;
  readonly capacity: number;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geometry: THREE.InstancedBufferGeometry;
  private material: THREE.ShaderMaterial;

  constructor(capacity: number, shared: LineShared, style: 'bolt' | 'ribbon', renderOrder: number) {
    this.capacity = capacity;
    this.data = new Float32Array(capacity * SEG_FLOATS);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, SEG_FLOATS, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const add = (name: string, size: number, off: number): void => { geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, size, off)); };
    add('iPrev', 3, 0); add('iA', 3, 3); add('iB', 3, 6); add('iNext', 3, 9);
    add('iWidth', 2, 12); add('iColA', 4, 14); add('iColB', 4, 18); add('iT', 4, 22); add('iU', 2, 26);
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: shared as unknown as Record<string, THREE.IUniform>,
      defines: style === 'bolt' ? { STYLE_BOLT: '' } : {},
      vertexShader: SEG_VERT, fragmentShader: SEG_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.enable(LAYERS.FX);
  }

  /** Write a segment at slot i. */
  write(
    i: number, px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number,
    nx: number, ny: number, nz: number, wA: number, wB: number, r: number, g: number, b: number, aA: number, aB: number,
    t0: number, t1: number, seed: number, add: number, uA: number, uB: number,
  ): void {
    const d = this.data;
    const o = i * SEG_FLOATS;
    d[o] = px; d[o + 1] = py; d[o + 2] = pz; d[o + 3] = ax; d[o + 4] = ay; d[o + 5] = az;
    d[o + 6] = bx; d[o + 7] = by; d[o + 8] = bz; d[o + 9] = nx; d[o + 10] = ny; d[o + 11] = nz;
    d[o + 12] = wA; d[o + 13] = wB;
    d[o + 14] = r; d[o + 15] = g; d[o + 16] = b; d[o + 17] = aA;
    d[o + 18] = r; d[o + 19] = g; d[o + 20] = b; d[o + 21] = aB;
    d[o + 22] = t0; d[o + 23] = t1; d[o + 24] = seed; d[o + 25] = add; d[o + 26] = uA; d[o + 27] = uB;
  }
  setCount(n: number): void { this.geometry.instanceCount = n; }
  upload(): void { this.buffer.needsUpdate = true; }
  dispose(): void { this.geometry.dispose(); this.material.dispose(); }
}

// ───────────────────────────────────────────── lightning
const MAIN_SEGS = 32;
const BRANCH_SEGS = 8;

export class Lightning {
  readonly segs: SegmentMesh;
  /** Effect instance the next strikes belong to (0 = none), see release(). */
  owner = 0;
  private owners: Int32Array;
  private cursor = 0;
  private filled = 0;
  private dirty = false;
  private pts = new Float32Array((MAIN_SEGS + 1) * 3);
  private bpts = new Float32Array((BRANCH_SEGS + 1) * 3);

  constructor(shared: LineShared, private rng: Rng) {
    this.segs = new SegmentMesh(8192, shared, 'bolt', 15);
    this.owners = new Int32Array(this.segs.capacity);
  }

  private path(out: Float32Array, n: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, disp: number): void {
    const rng = this.rng;
    out[0] = x0; out[1] = y0; out[2] = z0;
    out[n * 3] = x1; out[n * 3 + 1] = y1; out[n * 3 + 2] = z1;
    let dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len; dy /= len; dz /= len;
    // perpendicular basis
    let ux = dy * 0 - dz * 1, uy = dz * 0 - dx * 0, uz = dx * 1 - dy * 0; // d × (0,1,0)
    if (Math.abs(dy) > 0.95) { ux = 0; uy = -dz; uz = dy; } // d × (1,0,0)
    const ul = Math.hypot(ux, uy, uz) || 1;
    ux /= ul; uy /= ul; uz /= ul;
    const wx = dy * uz - dz * uy, wy = dz * ux - dx * uz, wz = dx * uy - dy * ux;
    let amp = disp;
    for (let step = n; step > 1; step >>= 1) {
      const h = step >> 1;
      for (let i = h; i < n; i += step) {
        const a = (i - h) * 3, b = (i + h) * 3, o = i * 3;
        const ru = (rng.next() * 2 - 1) * amp, rw = (rng.next() * 2 - 1) * amp;
        out[o] = (out[a] + out[b]) * 0.5 + ux * ru + wx * rw;
        out[o + 1] = (out[a + 1] + out[b + 1]) * 0.5 + uy * ru + wy * rw;
        out[o + 2] = (out[a + 2] + out[b + 2]) * 0.5 + uz * ru + wz * rw;
      }
      amp *= 0.52;
    }
  }

  private emitPath(p: Float32Array, n: number, w0: number, w1: number, r: number, g: number, b: number, alpha: number, t0: number, t1: number, seed: number): void {
    const s = this.segs;
    for (let i = 0; i < n; i++) {
      const ip = Math.max(0, i - 1) * 3, ia = i * 3, ib = (i + 1) * 3, inx = Math.min(n, i + 2) * 3;
      const ka = i / n, kb = (i + 1) / n;
      s.write(this.cursor, p[ip], p[ip + 1], p[ip + 2], p[ia], p[ia + 1], p[ia + 2], p[ib], p[ib + 1], p[ib + 2], p[inx], p[inx + 1], p[inx + 2],
        w0 + (w1 - w0) * ka, w0 + (w1 - w0) * kb, r, g, b, alpha, alpha, t0, t1, seed, 1, ka, kb);
      this.owners[this.cursor] = this.owner;
      this.cursor = (this.cursor + 1) % s.capacity;
      this.filled = Math.min(s.capacity, this.filled + 1);
    }
    this.dirty = true;
  }

  /** Jagged branching bolt with re-strike flicker (several jittered variants in time) and afterglow. */
  strike(
    time: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number,
    r: number, g: number, b: number, width: number, branches: number, duration: number,
  ): void {
    const rng = this.rng;
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    if (len < 1e-3) return;
    const variants = duration < 0.16 ? 2 : 3;
    const flickT = Math.min(0.07, duration * 0.28);
    const wq = width * 7; // quad is wider than the core to hold the glow
    for (let v = 0; v < variants; v++) {
      const last = v === variants - 1;
      const t0 = time + v * flickT * 0.85;
      const t1 = last ? time + duration : t0 + flickT * 1.25;
      const seed = rng.next();
      const alpha = last ? 1 : 0.75;
      this.path(this.pts, MAIN_SEGS, x0, y0, z0, x1, y1, z1, len * 0.11);
      this.emitPath(this.pts, MAIN_SEGS, wq, wq * 0.8, r, g, b, alpha, t0, t1, seed);
      for (let k = 0; k < branches; k++) {
        const i = rng.int(3, MAIN_SEGS - 8);
        const o = i * 3;
        const tx = this.pts[o + 3] - this.pts[o], ty = this.pts[o + 4] - this.pts[o + 1], tz = this.pts[o + 5] - this.pts[o + 2];
        const tl = Math.hypot(tx, ty, tz) || 1;
        const bl = len * rng.range(0.14, 0.34) * (1 - i / MAIN_SEGS * 0.5);
        const spread = 0.75;
        const ex = this.pts[o] + (tx / tl + (rng.next() * 2 - 1) * spread) * bl;
        const ey = this.pts[o + 1] + (ty / tl + (rng.next() * 2 - 1) * spread) * bl;
        const ez = this.pts[o + 2] + (tz / tl + (rng.next() * 2 - 1) * spread) * bl;
        this.path(this.bpts, BRANCH_SEGS, this.pts[o], this.pts[o + 1], this.pts[o + 2], ex, ey, ez, bl * 0.16);
        this.emitPath(this.bpts, BRANCH_SEGS, wq * 0.55, wq * 0.12, r, g, b, alpha * 0.7, t0, last ? time + duration * 0.7 : t1, seed + 0.37);
      }
    }
  }

  /** End the bolts of an effect instance now (they stand still while the game is paused). */
  release(owner: number): void {
    for (let i = 0; i < this.filled; i++) {
      if (this.owners[i] !== owner) continue;
      this.owners[i] = 0;
      this.segs.data[i * SEG_FLOATS + 23] = -1; // t1: over
      this.dirty = true;
    }
  }

  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.segs.setCount(this.filled);
    this.segs.upload();
  }
  clear(): void { this.filled = 0; this.cursor = 0; this.segs.setCount(0); }
}

// ───────────────────────────────────────────── ribbons
export interface RibbonDef {
  width: number;
  /** Seconds a trail point lives. */
  life: number;
  /** Hex colour or 'tint' (effect colour). */
  color: number | 'tint';
  intensity?: number;
  alpha?: number;
  /** 1 additive energy trail, 0 smoky. */
  add?: number;
  /** Distance between recorded points. */
  step?: number;
}

const R_MAX = 160;
const R_PTS = 32;

export class Ribbons {
  readonly segs: SegmentMesh;
  private px = new Float32Array(R_MAX * R_PTS);
  private py = new Float32Array(R_MAX * R_PTS);
  private pz = new Float32Array(R_MAX * R_PTS);
  private birth = new Float32Array(R_MAX * R_PTS);
  private count = new Int32Array(R_MAX);
  private state = new Uint8Array(R_MAX); // 0 free, 1 live, 2 released
  private width = new Float32Array(R_MAX);
  private life = new Float32Array(R_MAX);
  private step = new Float32Array(R_MAX);
  private col = new Float32Array(R_MAX * 4);
  private addv = new Float32Array(R_MAX);
  private seed = new Float32Array(R_MAX);
  private c = new THREE.Color();

  constructor(shared: LineShared, private rng: Rng) {
    this.segs = new SegmentMesh(R_MAX * (R_PTS - 1), shared, 'ribbon', 11);
  }

  acquire(def: RibbonDef, x: number, y: number, z: number, tr: number, tg: number, tb: number, scale: number, time: number): number {
    let id = -1;
    for (let i = 0; i < R_MAX; i++) if (this.state[i] === 0) { id = i; break; }
    if (id < 0) return -1;
    this.state[id] = 1;
    this.width[id] = def.width * scale;
    this.life[id] = def.life;
    this.step[id] = (def.step ?? 0.35) * Math.max(0.5, scale);
    const I = def.intensity ?? 1;
    if (def.color === 'tint') { this.col[id * 4] = tr * I; this.col[id * 4 + 1] = tg * I; this.col[id * 4 + 2] = tb * I; }
    else { this.c.setHex(def.color); this.col[id * 4] = this.c.r * I; this.col[id * 4 + 1] = this.c.g * I; this.col[id * 4 + 2] = this.c.b * I; }
    this.col[id * 4 + 3] = def.alpha ?? 1;
    this.addv[id] = def.add ?? 1;
    this.seed[id] = this.rng.next();
    const o = id * R_PTS;
    this.px[o] = x; this.py[o] = y; this.pz[o] = z; this.birth[o] = time;
    this.px[o + 1] = x; this.py[o + 1] = y; this.pz[o + 1] = z; this.birth[o + 1] = time;
    this.count[id] = 2;
    return id;
  }

  /** Move the head. Points are stored oldest → newest; the last point is the live head. */
  move(id: number, x: number, y: number, z: number, time: number): void {
    if (id < 0 || this.state[id] !== 1) return;
    const o = id * R_PTS;
    let n = this.count[id];
    const h = o + n - 1;
    this.px[h] = x; this.py[h] = y; this.pz[h] = z; this.birth[h] = time;
    const q = h - 1;
    const dx = x - this.px[q], dy = y - this.py[q], dz = z - this.pz[q];
    if (dx * dx + dy * dy + dz * dz > this.step[id] * this.step[id]) {
      if (n >= R_PTS) {
        this.px.copyWithin(o, o + 1, o + R_PTS); this.py.copyWithin(o, o + 1, o + R_PTS);
        this.pz.copyWithin(o, o + 1, o + R_PTS); this.birth.copyWithin(o, o + 1, o + R_PTS);
        n--;
      }
      const k = o + n;
      this.px[k] = x; this.py[k] = y; this.pz[k] = z; this.birth[k] = time;
      this.count[id] = n + 1;
    }
  }

  release(id: number): void { if (id >= 0 && this.state[id] === 1) this.state[id] = 2; }

  update(time: number): void {
    const s = this.segs;
    let w = 0;
    for (let id = 0; id < R_MAX; id++) {
      const st = this.state[id];
      if (st === 0) continue;
      const o = id * R_PTS;
      let n = this.count[id];
      const life = this.life[id];
      // drop expired tail points
      let drop = 0;
      while (drop < n - 1 && time - this.birth[o + drop + 1] > life) drop++;
      if (drop > 0) {
        this.px.copyWithin(o, o + drop, o + n); this.py.copyWithin(o, o + drop, o + n);
        this.pz.copyWithin(o, o + drop, o + n); this.birth.copyWithin(o, o + drop, o + n);
        n -= drop;
        this.count[id] = n;
      }
      if (st === 2 && (n < 2 || time - this.birth[o + n - 1] > life)) { this.state[id] = 0; continue; }
      const c = id * 4;
      const wd = this.width[id];
      for (let i = 0; i < n - 1; i++) {
        const ia = o + i, ib = ia + 1, ip = i > 0 ? ia - 1 : ia, inx = i < n - 2 ? ib + 1 : ib;
        const fa = Math.max(0, 1 - (time - this.birth[ia]) / life), fb = Math.max(0, 1 - (time - this.birth[ib]) / life);
        s.write(w++, this.px[ip], this.py[ip], this.pz[ip], this.px[ia], this.py[ia], this.pz[ia], this.px[ib], this.py[ib], this.pz[ib],
          this.px[inx], this.py[inx], this.pz[inx], wd * (0.35 + 0.65 * fa), wd * (0.35 + 0.65 * fb),
          this.col[c], this.col[c + 1], this.col[c + 2], this.col[c + 3] * fa * fa, this.col[c + 3] * fb * fb,
          0, 0, this.seed[id], this.addv[id], (i + this.seed[id] * 9) * 1.0, (i + 1 + this.seed[id] * 9) * 1.0);
      }
    }
    s.setCount(w);
    if (w > 0) s.upload();
  }

  clear(): void { this.state.fill(0); this.segs.setCount(0); }
}

// ───────────────────────────────────────────── tracers
const TR_FLOATS = 16;
const TR_VERT = /* glsl */ `
uniform float uTime, uViewH;
attribute vec4 iFrom; attribute vec4 iTo; attribute vec4 iCol; attribute vec4 iPar; // width, length, wake, seed
varying vec4 vCol; varying vec4 vP; // side, behind (m), speed, wake
varying float vLen;
void main(){
  float t = uTime - iFrom.w; float speed = iTo.w;
  vec3 d = iTo.xyz - iFrom.xyz; float dist = length(d); d /= max(dist, 1e-4);
  float end = dist/speed + (iPar.z > 0.0 ? 0.45 : iPar.y/speed*3.0);
  if (t < 0.0 || t > end){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float headD = t*speed;
  float s = position.x*min(headD, dist);
  vec3 P = iFrom.xyz + d*s;
  vec3 toCam = cameraPosition - P;
  vec3 side = normalize(cross(d, toCam));
  float w = iPar.x; float alpha = iCol.a;
  float px = w*projectionMatrix[1][1]/max(length(toCam), 0.1)*uViewH*0.5;
  if (px < 2.5){ float k = 2.5/max(px, 0.02); w *= k; alpha /= k; }
  gl_Position = projectionMatrix*viewMatrix*vec4(P + side*(position.y*w*0.5), 1.0);
  vCol = vec4(iCol.rgb, alpha); vP = vec4(position.y, headD - s, speed, iPar.z); vLen = iPar.y;
}`;
const TR_FRAG = /* glsl */ `
varying vec4 vCol; varying vec4 vP; varying float vLen;
void main(){
  float v = vP.x;
  float streak = exp(-vP.y/vLen);
  float wake = vP.w*exp(-(vP.y/vP.z)/0.11);
  float core = smoothstep(0.3, 0.0, abs(v));
  float glow = exp(-v*v*6.0);
  float I = streak + wake;
  vec3 col = vCol.rgb*glow*(streak*2.6 + wake*1.4) + vec3(1.0)*core*(streak*6.0 + wake*2.0);
  float a = clamp(glow*I, 0.0, 1.0)*vCol.a;
  if (!(a >= 0.003)) discard;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb*a, 0.0);
}`;

export class Tracers {
  readonly mesh: THREE.Mesh;
  private data: Float32Array;
  private buffer: THREE.InstancedInterleavedBuffer;
  private geometry: THREE.InstancedBufferGeometry;
  private material: THREE.ShaderMaterial;
  private cursor = 0;
  private filled = 0;
  private dirty = false;
  readonly capacity = 1024;

  constructor(shared: LineShared) {
    this.data = new Float32Array(this.capacity * TR_FLOATS);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, TR_FLOATS, 1);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iFrom', new THREE.InterleavedBufferAttribute(this.buffer, 4, 0));
    geo.setAttribute('iTo', new THREE.InterleavedBufferAttribute(this.buffer, 4, 4));
    geo.setAttribute('iCol', new THREE.InterleavedBufferAttribute(this.buffer, 4, 8));
    geo.setAttribute('iPar', new THREE.InterleavedBufferAttribute(this.buffer, 4, 12));
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: shared as unknown as Record<string, THREE.IUniform>,
      vertexShader: TR_VERT, fragmentShader: TR_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 14;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.enable(LAYERS.FX);
  }

  fire(time: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, r: number, g: number, b: number, speed: number, width: number, length: number, wake: number, seed: number): void {
    const d = this.data, o = this.cursor * TR_FLOATS;
    d[o] = x0; d[o + 1] = y0; d[o + 2] = z0; d[o + 3] = time;
    d[o + 4] = x1; d[o + 5] = y1; d[o + 6] = z1; d[o + 7] = speed;
    d[o + 8] = r; d[o + 9] = g; d[o + 10] = b; d[o + 11] = 1;
    d[o + 12] = width; d[o + 13] = length; d[o + 14] = wake; d[o + 15] = seed;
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
  dispose(): void { this.geometry.dispose(); this.material.dispose(); }
}
