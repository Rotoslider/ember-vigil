/**
 * Path guide lights: one ribbon down the centre line of every route (centreline.ts), hugging the walk-only deck and its
 * ramps, with chevrons that flow from each entrance to the Hearth (cyan) and from the Hearth to the exits (amber): one
 * every four metres, quiet during the fight and bright while a tower is being placed (`setFocus`).
 * Power-driven: dims, flickers and shifts colour with the base power level.
 */
import * as THREE from 'three';
import { CELL } from '../../core/types';
import { damp } from '../../core/util';
import { guideLines } from './centreline';
import type { PlatformGrid } from './grid';
import { ADDITIVE_FOG_GLSL, POWER_GLSL, type PowerState } from './power';

const LIFT = 0.05;
/** Half width of the ribbon in a one-cell lane; wide lanes get slightly larger chevrons. */
const HALF_W = 0.85;
/** Brightness of the chevrons when nobody is placing a tower. */
const QUIET = 0.72; // a first-time player must see the route at the default zoom without placing a tower

const VERT = /* glsl */ `
attribute vec2 aUv;
attribute vec2 aInfo; // x: route kind (1 in, 2 out)  y: end fade
varying vec2 vUv;
varying vec2 vInfo;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vUv = aUv;
  vInfo = aInfo;
  vec4 wp = modelMatrix * vec4( position, 1.0 );
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform vec3 uColIn;
uniform vec3 uColOut;
uniform float uIntensity;
uniform float uFocus;
varying vec2 vUv;
varying vec2 vInfo;
varying vec3 vWorld;
#include <fog_pars_fragment>
${POWER_GLSL}
void main() {
  float u = abs(vUv.x);
  float v = vUv.y;
  const float PERIOD = 4.0;
  float t = fract((v + u * 0.7 - uPlatTime * 1.25) / PERIOD);
  float aa = fwidth(v / PERIOD) * 1.5 + 1e-4;
  // brighter leading edge, soft tail; from far away the band widens so that it stays a mark instead of a sparkle
  float len = max(0.135, aa * 1.6);
  float band = smoothstep(0.0, aa, t) * (1.0 - smoothstep(len, len + aa, t));
  float lead = mix(0.55, 1.0, smoothstep(0.0, len, t));
  float width = 1.0 - smoothstep(0.66, 0.72, u);
  float chev = band * lead * width;
  float far = smoothstep(0.16, 0.45, aa);
  chev = mix(chev, 0.11 * width, far);
  // a hairline seam ties the marks together; a surge travels along it every ~25 m
  float seam = (1.0 - smoothstep(0.02, 0.05, u)) * 0.16;
  float surge = pow(0.5 + 0.5 * sin((v - uPlatTime * 7.0) * 0.25), 10.0);
  float glow = (1.0 - smoothstep(0.0, 0.95, u));
  float a = chev * (0.8 + 0.9 * surge) + seam * (0.5 + surge) + glow * glow * (0.03 + 0.1 * surge);
  vec3 nominal = vInfo.x > 1.5 ? uColOut : uColIn;
  vec3 col = platGlow(nominal, vWorld) * a * vInfo.y * uIntensity * uFocus;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${ADDITIVE_FOG_GLSL}
}`;

export interface Guides {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  /** Bright while the player decides where to build, quiet otherwise. */
  setFocus(on: boolean): void;
  update(dt: number): void;
  dispose(): void;
}

export function buildGuides(grid: PlatformGrid, power: PowerState): Guides {
  const pos: number[] = [];
  const uv: number[] = [];
  const info: number[] = [];
  const idx: number[] = [];

  /** Grid lines crossed between a and b (0..1): the ribbon bends exactly where a ramp begins. */
  const cuts = (ax: number, az: number, bx: number, bz: number): number[] => {
    const out: number[] = [];
    for (const [a, b] of [[ax, bx], [az, bz]]) {
      const k = Math.round((a + b) / 2 / CELL) * CELL, t = (k - a) / (b - a);
      if (t > 0.02 && t < 0.98) out.push(t);
    }
    return out.sort((p, q) => p - q);
  };
  for (const line of guideLines(grid)) {
    const n = line.pts.length / 2, kind = line.outbound ? 2 : 1;
    const rows: { x: number; z: number; v: number; half: number }[] = [];
    for (let i = 0; i < n; i++) {
      const x = line.pts[i * 2], z = line.pts[i * 2 + 1];
      if (i > 0) {
        const px = line.pts[i * 2 - 2], pz = line.pts[i * 2 - 1];
        for (const t of cuts(px, pz, x, z)) rows.push({ x: px + (x - px) * t, z: pz + (z - pz) * t, v: line.left[i - 1] + (line.left[i] - line.left[i - 1]) * t, half: line.half[i] });
      }
      rows.push({ x, z, v: line.left[i], half: line.half[i] });
    }
    // only the lanes are lit, not the yards and the Hearth court; every lit stretch fades in and out
    const lit = rows.map((r) => grid.isPath(Math.floor(r.x / CELL), Math.floor(r.z / CELL)));
    const edge = new Array<number>(rows.length).fill(Infinity);
    for (const dir of [1, -1]) {
      let d = 0;
      for (let k = dir > 0 ? 0 : rows.length - 1; k >= 0 && k < rows.length; k += dir) {
        const q = rows[k - dir];
        d = !lit[k] ? 0 : q ? d + Math.hypot(rows[k].x - q.x, rows[k].z - q.z) : 0;
        edge[k] = Math.min(edge[k], d);
      }
    }
    let prev = -1;
    rows.forEach((r, i) => {
      if (!lit[i] && !lit[i - 1] && !lit[i + 1]) { prev = -1; return; }
      const a = rows[Math.max(0, i - 2)], b = rows[Math.min(rows.length - 1, i + 2)];
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l;
      const hw = HALF_W * (r.half > CELL * 0.75 ? 1.25 : 1), at = pos.length / 3;
      const y = grid.heightAt(r.x, r.z) + LIFT;
      for (const side of [-1, 1]) {
        pos.push(r.x - tz * hw * side, y, r.z + tx * hw * side);
        uv.push(side, -r.v);
        info.push(kind, Math.min(1, edge[i] / 1.6));
      }
      if (prev >= 0) idx.push(prev, at, prev + 1, prev + 1, at, at + 1);
      prev = at;
    });
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aUv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uColIn: { value: new THREE.Color(0.25, 0.85, 1.0) },
        uColOut: { value: new THREE.Color(1.0, 0.62, 0.18) },
        uIntensity: { value: 1.7 },
        uFocus: { value: QUIET },
      },
    ]),
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  Object.assign(material.uniforms, power.uniforms);
  material.name = 'platform_guides';
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'path_guides';
  mesh.renderOrder = 2;
  mesh.frustumCulled = true;
  let goal = QUIET;
  return {
    mesh, material,
    setFocus(on): void { goal = on ? 1 : QUIET; },
    update(dt): void { material.uniforms.uFocus.value = damp(material.uniforms.uFocus.value, goal, 6, dt); },
    dispose(): void {
      geo.dispose();
      material.dispose();
      mesh.removeFromParent();
    },
  };
}
