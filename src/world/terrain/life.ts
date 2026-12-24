/**
 * Ambient life — all cheap and instanced/point-based:
 *   · motes: fireflies / spindrift snow / blowing sand / rising embers (one Points cloud, animated in the vertex shader)
 *   · ground fog banks: stacked sheets cut from the terrain grid, drifting with the wind, torn open by blasts
 *   · snow/dust devils wandering down-wind (they nudge the ReactiveField so cover bends as they pass)
 *   · distant lightning flicker behind the horizon silhouettes
 *   · liquid glow lights (lava / algae pools) and heat glow over lava
 */
import * as THREE from 'three';
import { LAYERS, type WorldBuildContext } from '../../core/engine';
import type { MapDef } from '../../core/types';
import { Rng } from '../../core/util';
import type { TerrainPart } from './buildTerrain';
import type { FootprintField } from './footprint';
import type { HeightField } from './heightfield';
import { REACTIVE_GLSL, type ReactiveFieldInternal } from './reactiveField';
import { SHARED_PARS, type SharedUniforms } from './shared';
import { buildSheetGeometry, tileSheet } from './terrainMesh';
import type { BiomePreset } from './types';

const OUT_CHUNKS = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
const QUALITY_SCALE = { low: 0.3, medium: 0.6, high: 0.85, ultra: 1 } as const;
const MODE = { fireflies: 0, snow: 1, sand: 1, embers: 2, dust: 3, none: 0 } as const;
const MAX_DEVILS = 6;

const MOTE_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uPx;
uniform float uSize;
varying float vA;
varying float vK;
${SHARED_PARS}
void main() {
  vec3 p = position;
  float t = uTime * aSeed.y + aSeed.x * 6.283;
  float a = 1.0, k = 0.0;
  #if MODE == 0
    p += vec3(sin(t * 0.7 + aSeed.w * 9.0), sin(t * 1.1) * 0.5, cos(t * 0.6 + aSeed.x * 5.0)) * (0.8 + aSeed.w * 1.8);
    p.xz += uWind.xy * sin(t * 0.21) * 1.5;
    a = smoothstep(0.15, 0.85, sin(t * 1.9 + aSeed.w * 20.0) * 0.5 + 0.5);
  #elif MODE == 1
    k = fract(uTime * aSeed.y * 0.085 * (0.5 + uWind.z * 1.5) + aSeed.x);
    p.xz += uWind.xy * (k - 0.5) * 44.0 + vec2(-uWind.y, uWind.x) * sin(k * 9.0 + aSeed.w * 6.0) * 1.6;
    p.y += sin(k * 13.0 + aSeed.w * 6.283) * 0.3 + aSeed.w * 0.6;
    a = sin(k * 3.14159);
  #elif MODE == 2
    k = fract(uTime * aSeed.y * 0.11 + aSeed.x);
    p.y += k * (5.0 + aSeed.w * 13.0);
    p.xz += uWind.xy * k * 6.0 + vec2(sin(t * 2.0 + k * 9.0), cos(t * 1.7 + k * 7.0)) * 0.9 * k;
    a = (1.0 - k) * smoothstep(0.0, 0.06, k) * (0.6 + 0.4 * sin(t * 9.0));
  #else
    p += vec3(sin(t * 0.13), sin(t * 0.09 + 2.0), cos(t * 0.11)) * 6.0;
    a = 0.5 + 0.5 * sin(t * 1.3 + aSeed.w * 20.0);
  #endif
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float sz = aSeed.z * uSize * uPx / max(0.5, -mv.z);
  a *= min(1.0, sz * sz * 0.6);
  gl_PointSize = max(sz, 1.6);
  float fd = -mv.z * uFogDensity;
  vA = a * exp(-fd * fd);
  vK = k;
}
`;
const MOTE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uGain;
varying float vA;
varying float vK;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float s = pow(max(0.0, 1.0 - d), 1.6) + pow(max(0.0, 1.0 - d * 3.0), 2.0) * 1.5;
  vec3 c = uColor;
  #if MODE == 2
    c = mix(vec3(1.0, 0.75, 0.3), uColor, smoothstep(0.0, 0.5, vK));
  #endif
  gl_FragColor = vec4(c * uGain * s * vA, s * vA);
  ${OUT_CHUNKS}
}
`;

const SHIMMER_FRAG = /* glsl */ `
uniform sampler2D uDetail;
uniform float uTime;
uniform float uGain;
varying float vA;
void main() {
  vec2 q = gl_PointCoord;
  float m = smoothstep(1.0, 0.2, length(q - 0.5) * 2.0) * vA;
  vec2 n = texture2D(uDetail, q * 0.35 + vec2(0.0, uTime * 0.09)).rg + texture2D(uDetail, q * 0.8 + vec2(0.3, uTime * 0.17)).ga - 1.0;
  gl_FragColor = vec4(n * uGain * m, 0.0, 0.0);
}
`;

const FOG_VERT = /* glsl */ `
attribute float aDepth;
varying vec3 vP;
varying float vDepth;
void main() {
  vDepth = aDepth;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vP = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;
const FOG_FRAG = /* glsl */ `
varying vec3 vP;
varying float vDepth;
uniform vec3 uFogCol;
uniform vec4 uFogBank;   // layer offset, opacity, radius, softness
uniform vec2 uCenter;
${SHARED_PARS}
${REACTIVE_GLSL}
void main() {
  vec3 V = normalize(cameraPosition - vP);
  vec2 drift = uWind.xy * uWind.w;
  float n1 = texture2D(uDetail, vP.xz * 0.0057 - drift * 0.0042 + uFogBank.x * 0.37).r;
  float n2 = texture2D(uDetail, vP.xz * 0.021 - drift * 0.0081 + uFogBank.x * 0.11).r;
  float n3 = texture2D(uDetail, vP.xz * 0.071 - drift * 0.013).a;
  float dens = smoothstep(0.5, 0.82, n1 * 0.78 + n2 * 0.36 + (n3 - 0.5) * 0.12);
  float soft = smoothstep(0.0, uFogBank.w, vDepth);
  float push = 1.0 - clamp(reactiveWind(vP.xz).z * 1.6, 0.0, 1.0);
  float rf = 1.0 - smoothstep(uFogBank.z * 0.55, uFogBank.z, distance(vP.xz, uCenter));
  // a thin slab: optical depth grows as the view grazes it
  float alpha = (1.0 - exp(-dens * uFogBank.y / max(abs(V.y), 0.1))) * soft * push * rf;
  vec3 light = uFogColorLin * 0.6 + uSunColor * (0.05 + 0.1 * max(uSunDir.y, 0.0)) + uColGlow * 0.05;
  vec3 col = uFogCol * light;
  float fd = distance(cameraPosition, vP) * uFogDensity;
  col = mix(uFogColorLin, col, exp(-fd * fd));
  gl_FragColor = vec4(col, alpha);
  ${OUT_CHUNKS}
}
`;

const DEVIL_VERT = /* glsl */ `
attribute vec4 aSeed;
uniform float uPx;
uniform vec4 uDevil[${MAX_DEVILS}];
varying float vA;
${SHARED_PARS}
void main() {
  vec4 dv = uDevil[int(aSeed.w + 0.5)];
  float k = fract(uTime * 0.16 * aSeed.y + aSeed.x);
  float hgt = k * (9.0 + aSeed.z * 9.0);
  float r = 0.35 + k * k * 3.6 + sin(k * 21.0 + aSeed.x * 6.0) * 0.25 + aSeed.z * 0.6 * k;
  float ang = uTime * (4.6 - k * 2.6) * (0.7 + aSeed.y * 0.5) + aSeed.x * 18.85;
  vec3 p = dv.xyz + vec3(cos(ang) * r, hgt, sin(ang) * r);
  p.xz += uWind.xy * k * k * 4.0 + vec2(sin(uTime * 0.9 + k * 4.0), cos(uTime * 0.7 + k * 3.0)) * k * 0.9;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float sz = (0.5 + aSeed.z * 0.9 + k * 1.4) * uPx / max(0.5, -mv.z);
  gl_PointSize = max(sz, 1.5);
  float fd = -mv.z * uFogDensity;
  vA = dv.w * sin(k * 3.14159) * exp(-fd * fd);
}
`;
const DEVIL_FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float s = pow(max(0.0, 1.0 - d), 1.4);
  gl_FragColor = vec4(uColor, s * vA * 0.16);
  ${OUT_CHUNKS}
}
`;

const FLASH_FRAG = /* glsl */ `
varying vec2 vUv;
uniform vec3 uColor;
uniform float uI;
uniform sampler2D uDetail;
uniform float uSeed;
void main() {
  vec2 q = vUv - 0.5;
  float n = texture2D(uDetail, vUv * 0.6 + uSeed).r;
  float g = exp(-dot(q, q) * 9.0) * (0.55 + 0.9 * n);
  float core = exp(-dot(q, q) * 60.0);
  gl_FragColor = vec4(uColor * (g + core * 1.5) * uI, 1.0);
  ${OUT_CHUNKS}
}
`;

export function buildLife(
  map: MapDef, ctx: WorldBuildContext, preset: BiomePreset, hf: HeightField, fp: FootprintField,
  shared: SharedUniforms, field: ReactiveFieldInternal, root: THREE.Group,
): TerrainPart {
  const group = new THREE.Group();
  group.name = 'terrain_life';
  root.add(group);
  const life = preset.life;
  const rng = new Rng(hf.seed ^ 0x7f4a7c15);
  const qs = QUALITY_SCALE[ctx.quality];
  const L = hf.liquidLevel ?? -1e6;
  const disposables: { dispose(): void }[] = [];
  const px = { value: 1000 };
  const liquidSpots: THREE.Vector3[] = [];
  if (preset.water === 'lava' || preset.water === 'water') {
    for (let i = 0; i < 6000 && liquidSpots.length < 700; i++) {
      const a = rng.range(0, 6.283), r = (fp.radius + 150) * Math.sqrt(rng.next());
      const x = fp.cx + Math.cos(a) * r, z = fp.cz + Math.sin(a) * r;
      if (hf.heightAt(x, z) < L - 0.5) liquidSpots.push(new THREE.Vector3(x, L, z));
    }
  }

  // ── motes
  if (life.motes !== 'none' && life.moteCount > 0) {
    const mode = MODE[life.motes];
    const n = Math.round(life.moteCount * qs);
    const pos = new Float32Array(n * 3), seed = new Float32Array(n * 4);
    let made = 0;
    for (let i = 0; i < n * 6 && made < n; i++) {
      let x: number, y: number, z: number;
      if (mode === 2 && liquidSpots.length) {
        const s = liquidSpots[rng.int(0, liquidSpots.length - 1)];
        x = s.x + rng.range(-2, 2); z = s.z + rng.range(-2, 2); y = L + 0.2;
      } else {
        const a = rng.range(0, 6.283), r = (fp.radius + 110) * Math.pow(rng.next(), 0.7);
        x = fp.cx + Math.cos(a) * r; z = fp.cz + Math.sin(a) * r;
        const g = Math.max(hf.heightAt(x, z), L);
        if (mode === 3) {
          y = fp.deckMin + rng.range(-35, 45);
        } else if (mode === 0) {
          // fireflies gather over water, in hollows and under the deck
          const near = g < L + 1.2 || fp.occl(x, z) > 0.4;
          if (!near && rng.next() < 0.55) continue;
          y = g + rng.range(0.4, fp.occl(x, z) > 0.4 ? 2.2 : 4.5);
        } else {
          if (fp.occl(x, z) > 0.5) continue;
          y = g + rng.range(0.12, 1.3);
        }
      }
      pos[made * 3] = x; pos[made * 3 + 1] = y; pos[made * 3 + 2] = z;
      seed[made * 4] = rng.next(); seed[made * 4 + 1] = rng.range(0.6, 1.4); seed[made * 4 + 2] = rng.range(0.5, 1.3); seed[made * 4 + 3] = rng.next();
      made++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, made * 3), 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed.subarray(0, made * 4), 4));
    const soft = life.motes === 'snow' || life.motes === 'sand';
    const mat = new THREE.ShaderMaterial({
      defines: { MODE: mode },
      uniforms: { ...shared, uPx: px, uSize: { value: soft ? 0.16 : mode === 2 ? 0.2 : 0.24 }, uColor: { value: new THREE.Color(life.moteColor) }, uGain: { value: soft ? 0.9 : mode === 2 ? 5 : 4 } },
      vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG,
      transparent: true, depthWrite: false, blending: soft ? THREE.NormalBlending : THREE.AdditiveBlending,
      premultipliedAlpha: soft,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = `motes_${life.motes}`;
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    group.add(pts);
    disposables.push(geo, mat);
  }

  // ── ground fog banks
  if (life.fogBanks > 0) {
    const baseY = fp.deckMin - preset.basinDepth;
    const layers = ctx.quality === 'low' ? 2 : 4;
    for (let i = 0; i < layers; i++) {
      const y = baseY + 0.7 + i * 0.8;
      const geo = buildSheetGeometry(hf, y, -0.02, ctx.quality === 'ultra' ? 3 : 4, fp.radius + 330);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          ...shared,
          uFogCol: { value: new THREE.Color(life.fogColor) },
          uFogBank: { value: new THREE.Vector4(i * 1.7 + 0.3, (life.fogBanks * 0.11) / (layers / 4), fp.radius + 320, 1.3 + i * 0.5) },
          uCenter: { value: new THREE.Vector2(fp.cx, fp.cz) },
        },
        vertexShader: FOG_VERT, fragmentShader: FOG_FRAG,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      for (const g of tileSheet(geo, 300)) {
        const mesh = new THREE.Mesh(g, mat);
        mesh.name = `fog_bank_${i}`;
        mesh.renderOrder = 4 + i * 0.1;
        mesh.matrixAutoUpdate = false;
        group.add(mesh);
        disposables.push(g);
      }
      disposables.push(geo, mat);
    }
  }

  // ── devils
  const devils: { x: number; z: number; life: number; dur: number; phase: number; stamp: number }[] = [];
  const devilU = Array.from({ length: MAX_DEVILS }, () => new THREE.Vector4(0, -999, 0, 0));
  const nDevils = Math.min(MAX_DEVILS, life.devils);
  if (nDevils > 0) {
    const per = Math.round(420 * qs);
    const pos = new Float32Array(nDevils * per * 3), seed = new Float32Array(nDevils * per * 4);
    for (let d = 0; d < nDevils; d++) {
      devils.push({ x: 0, z: 0, life: rng.range(0, 20), dur: 0, phase: rng.range(0, 6.28), stamp: 0 });
      for (let i = 0; i < per; i++) {
        const k = (d * per + i) * 4;
        seed[k] = rng.next(); seed[k + 1] = rng.range(0.6, 1.4); seed[k + 2] = rng.next(); seed[k + 3] = d;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    const mat = new THREE.ShaderMaterial({
      uniforms: { ...shared, uPx: px, uDevil: { value: devilU }, uColor: { value: new THREE.Color(life.fogColor) } },
      vertexShader: DEVIL_VERT, fragmentShader: DEVIL_FRAG, transparent: true, depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = 'devils';
    pts.frustumCulled = false;
    pts.renderOrder = 7;
    group.add(pts);
    disposables.push(geo, mat);
  }

  // ── distant lightning
  const flashes: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; next: number; t: number; seq: number[] }[] = [];
  if (life.lightning > 0) {
    const n = 5;
    const geo = new THREE.PlaneGeometry(1, 1);
    disposables.push(geo);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rng.range(-0.4, 0.4), r = rng.range(560, 760);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uColor: { value: new THREE.Color(life.lightningColor) }, uI: { value: 0 }, uDetail: shared.uDetail, uSeed: { value: rng.next() } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: FLASH_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.position.set(fp.cx + Math.cos(a) * r, rng.range(70, 190), fp.cz + Math.sin(a) * r);
      m.scale.set(rng.range(380, 620), rng.range(220, 340), 1);
      m.lookAt(fp.cx, m.position.y, fp.cz);
      m.renderOrder = 1;
      m.visible = false;
      group.add(m);
      flashes.push({ mesh: m, mat, next: rng.range(1, 9) / life.lightning, t: -1, seq: [] });
      disposables.push(mat);
    }
  }

  // ── liquid glow: lights over pools near the deck + heat glow sprites over lava
  const glowLights: { light: THREE.PointLight; base: number; ph: number }[] = [];
  if (liquidSpots.length) {
    const isLava = preset.water === 'lava';
    const near = liquidSpots.filter((s) => Math.hypot(s.x - fp.cx, s.z - fp.cz) < fp.radius + 45);
    const picked: THREE.Vector3[] = [];
    const want = isLava ? 6 : 4;
    for (let i = 0; i < want && near.length; i++) {
      // farthest-point sampling keeps the lights spread out
      let best = near[0], bestD = -1;
      for (let k = 0; k < 60; k++) {
        const c = near[rng.int(0, near.length - 1)];
        let dmin = 1e9;
        for (const o of picked) dmin = Math.min(dmin, c.distanceToSquared(o));
        if (dmin > bestD) { bestD = dmin; best = c; }
      }
      picked.push(best);
      const light = new THREE.PointLight(isLava ? 0xff6a1e : new THREE.Color(preset.palette.glow).getHex(), 1, isLava ? 52 : 30, 2);
      light.position.set(best.x, L + (isLava ? 2.6 : 1.4), best.z);
      group.add(light);
      glowLights.push({ light, base: isLava ? 170 : 26, ph: rng.range(0, 6.28) });
    }
    if (isLava) {
      const n = Math.min(liquidSpots.length, Math.round(260 * qs));
      const pos = new Float32Array(n * 3), seed = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const s = liquidSpots[Math.floor((i / n) * liquidSpots.length)];
        pos[i * 3] = s.x; pos[i * 3 + 1] = L + 1.2; pos[i * 3 + 2] = s.z;
        seed[i * 4] = rng.next(); seed[i * 4 + 1] = rng.range(0.2, 0.5); seed[i * 4 + 2] = rng.range(18, 34); seed[i * 4 + 3] = rng.next();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
      const mat = new THREE.ShaderMaterial({
        defines: { MODE: 3 },
        uniforms: { ...shared, uPx: px, uSize: { value: 1 }, uColor: { value: new THREE.Color('#ff5a14') }, uGain: { value: 0.06 } },
        vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const pts = new THREE.Points(geo, mat);
      pts.name = 'heat_glow';
      pts.frustumCulled = false;
      pts.renderOrder = 5;
      group.add(pts);
      disposables.push(geo, mat);
      // heat shimmer: the same spots refract the frame through the engine's distortion buffer (rg = uv offset)
      const heat = new THREE.ShaderMaterial({
        defines: { MODE: 3 },
        uniforms: { ...shared, uPx: px, uSize: { value: 0.55 }, uColor: { value: new THREE.Color(1, 1, 1) }, uGain: { value: 0.0018 } },
        vertexShader: MOTE_VERT, fragmentShader: SHIMMER_FRAG, transparent: true, depthWrite: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      });
      const haze = new THREE.Points(geo, heat);
      haze.name = 'heat_shimmer';
      haze.layers.set(LAYERS.DISTORTION);
      haze.position.y = 2.2;
      haze.frustumCulled = false;
      group.add(haze);
      disposables.push(heat);
    }
  }

  const size = new THREE.Vector2();
  const env0 = preset.env;
  return {
    update(dt, elapsed) {
      const cam = ctx.engine.camera;
      ctx.engine.renderer.getDrawingBufferSize(size);
      px.value = size.y / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2));
      const wx = shared.uWind.value.x, wz = shared.uWind.value.y, ws = shared.uWind.value.z || env0.windStrength;
      for (let i = 0; i < devils.length; i++) {
        const d = devils[i];
        d.life += dt;
        if (d.life > d.dur) {
          // respawn up-wind
          const side = rng.range(-1, 1) * (fp.radius + 60);
          d.x = fp.cx - wx * (fp.radius + 70) - wz * side;
          d.z = fp.cz - wz * (fp.radius + 70) + wx * side;
          d.life = 0; d.dur = rng.range(16, 30); d.phase = rng.range(0, 6.28);
        }
        const sp = 3 + ws * 7;
        d.x += (wx * sp + -wz * Math.sin(elapsed * 0.5 + d.phase) * 2.2) * dt;
        d.z += (wz * sp + wx * Math.sin(elapsed * 0.5 + d.phase) * 2.2) * dt;
        const env = Math.min(1, d.life / 3) * Math.min(1, (d.dur - d.life) / 3);
        const covered = fp.occl(d.x, d.z);
        devilU[i].set(d.x, hf.heightAt(d.x, d.z), d.z, Math.max(0, env) * (1 - covered));
        d.stamp -= dt;
        if (d.stamp <= 0 && env > 0.3) { d.stamp = 0.22; field.stamp(2, d.x, d.z, 5.5, 0.35); }
      }
      for (const f of flashes) {
        f.next -= dt;
        if (f.next <= 0 && f.t < 0) {
          f.t = 0;
          f.seq = [rng.range(0.5, 1), rng.range(0.1, 0.5), rng.range(0.6, 1.2), rng.range(0, 0.4)];
          f.next = rng.range(3, 13) / life.lightning;
        }
        if (f.t >= 0) {
          f.t += dt;
          const k = f.t / 0.11, i0 = Math.floor(k);
          const v = i0 < f.seq.length ? f.seq[i0] * (1 - (k - i0) * 0.7) : Math.max(0, 0.4 - (f.t - 0.44) * 1.3);
          f.mat.uniforms.uI.value = v * 3.2;
          f.mesh.visible = true;
          if (f.t > 0.8) { f.t = -1; f.mat.uniforms.uI.value = 0; f.mesh.visible = false; }
        }
      }
      for (const g of glowLights) {
        g.light.intensity = g.base * (0.82 + 0.18 * Math.sin(elapsed * 1.7 + g.ph) + 0.08 * Math.sin(elapsed * 5.3 + g.ph * 3));
      }
    },
    dispose() {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
