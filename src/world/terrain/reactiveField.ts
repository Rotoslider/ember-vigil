/**
 * ReactiveField — a world-aligned, ping-ponged float render target over the play area.
 *   main  RGBA16F: R scorch (persistent) · G trail/trample (slow decay) · B creep (grows per entrance) · A heat (fresh burn, cools)
 *   wind  RGBA16F: RG impulse vector in world xz (points away from blasts) · B magnitude
 * One full-screen pass per frame decays the channels, grows creep toward its per-entrance target
 * and applies queued stamps. Consumers sample it through `uniforms` + `glsl`.
 */
import * as THREE from 'three';
import type { ReactiveField, ReactiveUniforms } from './types';

const MAX_STAMPS = 16;
const MAX_ENTRANCES = 8;

export const REACTIVE_GLSL = /* glsl */ `
uniform sampler2D uReactiveTex;
uniform sampler2D uReactiveWind;
uniform vec4 uReactiveRect;
uniform float uReactiveTime;
vec2 reactiveUv(vec2 xz) { return (xz - uReactiveRect.xy) * uReactiveRect.zw; }
float reactiveInside(vec2 uv) { vec2 s = step(vec2(0.002), uv) * step(uv, vec2(0.998)); return s.x * s.y; }
/** x scorch · y trail · z creep · w heat (all 0–1). */
vec4 reactiveSample(vec2 xz) { vec2 uv = reactiveUv(xz); return texture2D(uReactiveTex, uv) * reactiveInside(uv); }
/** xy = push direction·strength in world xz, z = magnitude. */
vec3 reactiveWind(vec2 xz) { vec2 uv = reactiveUv(xz); return texture2D(uReactiveWind, uv).xyz * reactiveInside(uv); }
`;

const STEP_VERT = /* glsl */ `
out vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const STEP_FRAG = /* glsl */ `
precision highp float;
layout(location = 0) out highp vec4 outMain;
layout(location = 1) out highp vec4 outWind;
in vec2 vUv;
uniform sampler2D uPrevA;
uniform sampler2D uPrevB;
uniform sampler2D uDetail;
uniform vec4 uRect;          // minX, minZ, sizeX, sizeZ
uniform vec4 uDecay;         // trail mul, heat mul, impulse mul, creep lerp
uniform vec2 uTexel;
uniform int uCount;
uniform vec4 uStamp[${MAX_STAMPS}];   // x, z, radius, strength
uniform float uStampType[${MAX_STAMPS}];
uniform int uEntranceCount;
uniform vec4 uEntrance[${MAX_ENTRANCES}]; // x, z, amount, max radius
void main() {
  vec2 p = uRect.xy + vUv * uRect.zw;
  vec4 a = texture(uPrevA, vUv);
  // impulses spread a little as they fade (cheap pressure-wave feel)
  vec4 w = texture(uPrevB, vUv) * 0.52
         + (texture(uPrevB, vUv + vec2(uTexel.x, 0.0)) + texture(uPrevB, vUv - vec2(uTexel.x, 0.0))
          + texture(uPrevB, vUv + vec2(0.0, uTexel.y)) + texture(uPrevB, vUv - vec2(0.0, uTexel.y))) * 0.12;
  a.g *= uDecay.x;
  a.a *= uDecay.y;
  w.xy *= uDecay.z;
  vec4 dn = texture(uDetail, p * 0.021);
  vec4 dn2 = texture(uDetail, p * 0.083 + 0.37);
  for (int i = 0; i < ${MAX_STAMPS}; i++) {
    if (i >= uCount) break;
    vec4 s = uStamp[i];
    vec2 dv = p - s.xy;
    float d = length(dv) / max(s.z, 0.01);
    if (d > 1.6) continue;
    float t = uStampType[i];
    if (t < 0.5) {
      // scorch: ragged splatter edge + radial streaks
      float ang = atan(dv.y, dv.x);
      float streak = sin(ang * 9.0 + dn.r * 12.0) * 0.5 + 0.5;
      float edge = d + (dn.r - 0.5) * 0.55 + (dn2.g - 0.5) * 0.3 - streak * 0.16 * smoothstep(0.4, 1.0, d);
      float f = 1.0 - smoothstep(0.35, 1.0, edge);
      a.r = min(1.0, max(a.r, f * s.w) + f * s.w * 0.12);
      a.a = max(a.a, (1.0 - smoothstep(0.2, 1.1, edge)) * min(1.0, s.w * 1.2));
      a.g *= 1.0 - f * 0.8;
    } else if (t < 1.5) {
      float f = 1.0 - smoothstep(0.5, 1.0, d + (dn2.a - 0.5) * 0.25);
      a.g = max(a.g, f * s.w);
    } else {
      float f = (1.0 - smoothstep(0.0, 1.0, d)) * smoothstep(0.0, 0.18, d);
      w.xy += normalize(dv + 1e-4) * f * s.w;
    }
  }
  // creep grows toward a veined, noise-eaten disc around each entrance
  float target = 0.0;
  for (int e = 0; e < ${MAX_ENTRANCES}; e++) {
    if (e >= uEntranceCount) break;
    vec4 en = uEntrance[e];
    float r = en.w * en.z;
    if (r < 0.05) continue;
    float d = distance(p, en.xy);
    float vein = 1.0 - dn2.b;                         // 1 on crack lines
    float dd = d * (1.0 + (dn.r - 0.5) * 0.7) - vein * r * 0.32 - (dn.g - 0.5) * r * 0.2;
    target = max(target, 1.0 - smoothstep(r * 0.45, r, dd));
  }
  a.b += (target - a.b) * uDecay.w;
  w.z = length(w.xy);
  w.xy *= min(1.0, 3.0 / max(w.z, 1e-4));
  outMain = clamp(a, 0.0, 1.0);
  outWind = vec4(w.xy, min(w.z, 3.0), 1.0);
}
`;

export interface ReactiveFieldInternal extends ReactiveField {
  stamp(type: 0 | 1 | 2, x: number, z: number, radius: number, strength: number): void;
  setEntrances(list: { x: number; z: number; maxRadius: number }[]): void;
  setCreep(index: number, amount: number): void;
  update(renderer: THREE.WebGLRenderer, dt: number, elapsed: number): void;
  dispose(): void;
}

export function createReactiveField(
  bounds: { minX: number; minZ: number; maxX: number; maxZ: number },
  resolution: number,
  detailTex: THREE.Texture,
): ReactiveFieldInternal {
  const mkTarget = (): THREE.WebGLRenderTarget => {
    const rt = new THREE.WebGLRenderTarget(resolution, resolution, {
      count: 2, type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
      magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping,
      generateMipmaps: false,
    });
    for (const t of rt.textures) { t.colorSpace = THREE.NoColorSpace; }
    return rt;
  };
  let read = mkTarget(), write = mkTarget();
  let cleared = false;
  const sizeX = bounds.maxX - bounds.minX, sizeZ = bounds.maxZ - bounds.minZ;
  const uniforms: ReactiveUniforms = {
    uReactiveTex: { value: read.textures[0] },
    uReactiveWind: { value: read.textures[1] },
    uReactiveRect: { value: new THREE.Vector4(bounds.minX, bounds.minZ, 1 / sizeX, 1 / sizeZ) },
    uReactiveTime: { value: 0 },
  };
  const stampArr = Array.from({ length: MAX_STAMPS }, () => new THREE.Vector4());
  const typeArr = new Array<number>(MAX_STAMPS).fill(0);
  const entrArr = Array.from({ length: MAX_ENTRANCES }, () => new THREE.Vector4());
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: STEP_VERT,
    fragmentShader: STEP_FRAG,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    uniforms: {
      uPrevA: { value: read.textures[0] }, uPrevB: { value: read.textures[1] }, uDetail: { value: detailTex },
      uRect: { value: new THREE.Vector4(bounds.minX, bounds.minZ, sizeX, sizeZ) },
      uDecay: { value: new THREE.Vector4(1, 1, 1, 0) },
      uTexel: { value: new THREE.Vector2(1 / resolution, 1 / resolution) },
      uCount: { value: 0 }, uStamp: { value: stampArr }, uStampType: { value: typeArr },
      uEntranceCount: { value: 0 }, uEntrance: { value: entrArr },
    },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const queue: number[] = []; // type, x, z, radius, strength
  let entranceCount = 0;
  const clearCol = new THREE.Color();

  const pass = (renderer: THREE.WebGLRenderer, dt: number): void => {
    const n = Math.min(MAX_STAMPS, queue.length / 5);
    for (let i = 0; i < n; i++) {
      typeArr[i] = queue[i * 5];
      stampArr[i].set(queue[i * 5 + 1], queue[i * 5 + 2], queue[i * 5 + 3], queue[i * 5 + 4]);
    }
    queue.splice(0, n * 5);
    const u = mat.uniforms;
    u.uCount.value = n;
    u.uEntranceCount.value = entranceCount;
    u.uPrevA.value = read.textures[0];
    u.uPrevB.value = read.textures[1];
    (u.uDecay.value as THREE.Vector4).set(Math.exp(-dt / 55), Math.exp(-dt / 5.5), Math.exp(-dt / 0.45), 1 - Math.exp(-dt * 0.55));
    renderer.setRenderTarget(write);
    renderer.render(scene, cam);
    const t = read; read = write; write = t;
    uniforms.uReactiveTex.value = read.textures[0];
    uniforms.uReactiveWind.value = read.textures[1];
  };

  return {
    get texture() { return read.textures[0]; },
    get windTexture() { return read.textures[1]; },
    uniforms,
    glsl: REACTIVE_GLSL,
    bounds,
    resolution,
    stamp(type, x, z, radius, strength) {
      if (queue.length > 5 * 512) return;
      queue.push(type, x, z, radius, strength);
    },
    setEntrances(list) {
      entranceCount = Math.min(MAX_ENTRANCES, list.length);
      for (let i = 0; i < entranceCount; i++) entrArr[i].set(list[i].x, list[i].z, 0, list[i].maxRadius);
    },
    setCreep(index, amount) {
      if (index >= 0 && index < entranceCount) entrArr[index].z = Math.min(1, Math.max(0, amount));
    },
    update(renderer, dt, elapsed) {
      uniforms.uReactiveTime.value = elapsed;
      const prevTarget = renderer.getRenderTarget();
      const prevAuto = renderer.autoClear;
      const prevXr = renderer.xr.enabled;
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      renderer.xr.enabled = false;
      renderer.shadowMap.autoUpdate = false;
      if (!cleared) {
        renderer.getClearColor(clearCol);
        const alpha = renderer.getClearAlpha();
        renderer.setClearColor(0x000000, 0);
        for (const rt of [read, write]) { renderer.setRenderTarget(rt); renderer.clear(true, false, false); }
        renderer.setClearColor(clearCol, alpha);
        cleared = true;
      }
      renderer.autoClear = false;
      pass(renderer, dt);
      let guard = 0;
      while (queue.length > 0 && guard++ < 8) pass(renderer, 0);
      renderer.autoClear = prevAuto;
      renderer.xr.enabled = prevXr;
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setRenderTarget(prevTarget);
    },
    dispose() {
      read.dispose(); write.dispose(); mat.dispose(); quad.geometry.dispose();
    },
  };
}
