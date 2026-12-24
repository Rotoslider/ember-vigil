/**
 * Path guide lights: one ribbon mesh hugging the walk-only deck (including ramps) with animated
 * chevrons that flow from each entrance to the Hearth (cyan) and from the Hearth to the exits
 * (amber). Power-driven: dims, flickers and shifts colour with the base power level.
 */
import * as THREE from 'three';
import { CELL } from '../../core/types';
import { PlatformGrid, ROUTE_IN, ROUTE_NONE, ROUTE_OUT, SIDE_DX, SIDE_DZ } from './grid';
import { ADDITIVE_FOG_GLSL, POWER_GLSL, type PowerState } from './power';

const HALF_W = 0.8;
const LIFT = 0.04;
const STEPS = 8;

const VERT = /* glsl */ `
attribute vec2 aUv;
attribute vec2 aInfo; // x: route kind (1 in, 2 out, 0 other)  y: end fade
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
varying vec2 vUv;
varying vec2 vInfo;
varying vec3 vWorld;
#include <fog_pars_fragment>
${POWER_GLSL}
void main() {
  float u = abs(vUv.x);
  float v = vUv.y;
  const float PERIOD = 2.0;
  float t = fract((v + u * 0.62 - uPlatTime * 1.25) / PERIOD);
  float aa = fwidth(v / PERIOD) * 1.5 + 1e-4;
  float band = smoothstep(0.0, aa, t) * (1.0 - smoothstep(0.2, 0.2 + aa, t));
  // brighter leading edge, soft tail
  float lead = mix(0.55, 1.0, smoothstep(0.0, 0.2, t));
  float width = 1.0 - smoothstep(0.56, 0.62, u);
  float chev = band * lead * width;
  // when chevrons go sub-pixel, fall back to their average so the lane does not shimmer
  float far = smoothstep(0.12, 0.45, aa);
  chev = mix(chev, 0.16 * width, far);
  // thin centre seam + a travelling surge every ~25 m
  float seam = (1.0 - smoothstep(0.02, 0.05, u)) * 0.35;
  float surge = pow(0.5 + 0.5 * sin((v - uPlatTime * 7.0) * 0.25), 10.0);
  float glow = (1.0 - smoothstep(0.0, 0.95, u));
  float a = chev * (0.7 + 1.3 * surge) + seam * (0.5 + surge) + glow * glow * (0.05 + 0.16 * surge);
  float kind = vInfo.x;
  vec3 nominal = kind > 1.5 ? uColOut : uColIn;
  float dim = kind < 0.5 ? 0.45 : 1.0;
  vec3 col = platGlow(nominal, vWorld) * a * vInfo.y * dim * uIntensity;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${ADDITIVE_FOG_GLSL}
}`;

export interface Guides {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  dispose(): void;
}

export function buildGuides(grid: PlatformGrid, power: PowerState): Guides {
  const pos: number[] = [];
  const uv: number[] = [];
  const info: number[] = [];
  const idx: number[] = [];
  const w = grid.width;
  const map = grid.map;

  const portalSide = (cx: number, cz: number, list: typeof map.entrances): number => {
    for (const p of list) {
      if (p.x !== cx || p.z !== cz) continue;
      for (let s = 0; s < 4; s++) if (SIDE_DX[s] === Math.sign(p.dir.x) && SIDE_DZ[s] === Math.sign(p.dir.z)) return s;
    }
    return -1;
  };

  /** Emit one ribbon inside cell (cx,cz) from side `sin` (or the centre) to side `sout` (or the centre). */
  const ribbon = (cx: number, cz: number, sin: number, sout: number, vCentre: number, kind: number): void => {
    const ox = (cx + 0.5) * CELL, oz = (cz + 0.5) * CELL;
    const half = CELL / 2;
    const base = pos.length / 3;
    const straight = sin < 0 || sout < 0 || (sin + 2) % 4 === sout;
    if (!straight && sin === sout) return;
    const ax = sin >= 0 ? SIDE_DX[sin] * half : 0, az = sin >= 0 ? SIDE_DZ[sin] * half : 0;
    const bx = sout >= 0 ? SIDE_DX[sout] * half : 0, bz = sout >= 0 ? SIDE_DZ[sout] * half : 0;
    const v0 = sin >= 0 ? vCentre - half : vCentre;
    const v1 = sout >= 0 ? vCentre + half : vCentre;
    for (let k = 0; k <= STEPS; k++) {
      const t = k / STEPS;
      let px: number, pz: number, tx: number, tz: number;
      if (straight) {
        px = ax + (bx - ax) * t; pz = az + (bz - az) * t;
        tx = bx - ax; tz = bz - az;
      } else {
        // quarter arc around the corner shared by both sides
        const kx = ax + bx, kz = az + bz;
        const c = Math.cos((t * Math.PI) / 2), s = Math.sin((t * Math.PI) / 2);
        px = kx - bx * c - ax * s; pz = kz - bz * c - az * s;
        tx = bx * s - ax * c; tz = bz * s - az * c;
      }
      const tl = Math.hypot(tx, tz) || 1;
      tx /= tl; tz /= tl;
      const nx = -tz, nz = tx;
      const fade = (sin < 0 ? Math.min(1, t * 2.2) : 1) * (sout < 0 ? Math.min(1, (1 - t) * 2.2) : 1);
      for (const side of [-1, 1]) {
        const x = ox + px + nx * HALF_W * side, z = oz + pz + nz * HALF_W * side;
        pos.push(x, grid.surfaceY(cx, cz, x, z) + LIFT, z);
        uv.push(side, v0 + (v1 - v0) * t);
        info.push(kind, fade);
      }
      if (k < STEPS) {
        const i = base + k * 2;
        idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
      }
    }
  };

  for (let cz = 0; cz < grid.height; cz++) {
    for (let cx = 0; cx < w; cx++) {
      const i = cz * w + cx;
      if (!grid.isPath(cx, cz)) continue;
      const route = grid.route[i];
      const outbound = route === ROUTE_OUT;
      const field = outbound ? grid.exitFields[grid.routeExit[i]] : grid.distHearth;
      const d = field[i];
      if (d < 0) continue;
      const ins: number[] = [];
      const outs: number[] = [];
      for (let s = 0; s < 4; s++) {
        const nx = cx + SIDE_DX[s], nz = cz + SIDE_DZ[s];
        if (!grid.inside(nx, nz)) continue;
        const j = nz * w + nx;
        if (!grid.connected(i, j) || field[j] < 0) continue;
        if (field[j] === d - 1) outs.push(s);
        else if (field[j] === d + 1 && (route === ROUTE_NONE || grid.route[j] === route || grid.chars[j] === 'H')) ins.push(s);
      }
      if (!ins.length && !outbound) {
        const s = portalSide(cx, cz, map.entrances);
        if (s >= 0) ins.push(s);
      }
      if (!outs.length && outbound) {
        const s = portalSide(cx, cz, map.exits);
        if (s >= 0) outs.push(s);
      }
      const vCentre = -d * CELL;
      const kind = route === ROUTE_IN ? 1 : route === ROUTE_OUT ? 2 : 0;
      if (!ins.length && !outs.length) continue;
      // prefer the straight-through pairing
      const primaryOut = outs.find((o) => ins.some((n) => (n + 2) % 4 === o)) ?? outs[0] ?? -1;
      const primaryIn = ins.find((n) => (n + 2) % 4 === primaryOut) ?? ins[0] ?? -1;
      if (!ins.length) for (const o of outs) ribbon(cx, cz, -1, o, vCentre, kind);
      else {
        for (const n of ins) ribbon(cx, cz, n, primaryOut, vCentre, kind);
        for (const o of outs) if (o !== primaryOut) ribbon(cx, cz, primaryIn, o, vCentre, kind);
      }
    }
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
  return {
    mesh, material,
    dispose(): void {
      geo.dispose();
      material.dispose();
      mesh.removeFromParent();
    },
  };
}
