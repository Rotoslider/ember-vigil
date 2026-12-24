/**
 * Base power model shared by every platform light: one smoothed power level drives brightness,
 * the cyan → amber → emergency-red colour shift, per-zone brown-out flicker and the alarm pulse.
 * The same maths exists in GLSL (emissive materials / overlays) and in JS (real pooled lights),
 * using an integer hash so a lamp's lens and its light flicker in the same frames.
 */
import * as THREE from 'three';
import { clamp01, damp } from '../../core/util';

export interface PowerUniforms {
  uPlatPower: { value: number };
  uPlatTime: { value: number };
  uPlatSurge: { value: number };
}

/** World-space size of one flicker zone (metres). */
const ZONE = 12;

export const POWER_GLSL = /* glsl */ `
uniform float uPlatPower;
uniform float uPlatTime;
uniform float uPlatSurge;
uint platHashU(uint x) {
  x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u;
  return x;
}
float platRand(float zone, float tick) {
  uint h = platHashU(uint(zone) * 0x9e3779b9u + uint(tick) * 0x85ebca6bu + 0x27d4eb2fu);
  return float(h >> 8u) * (1.0 / 16777216.0);
}
float platZone(vec3 wp) {
  vec2 c = floor(wp.xz / ${ZONE.toFixed(1)}) + 512.0;
  return c.x + c.y * 1024.0;
}
float platFlicker(float zone) {
  float brown = clamp(1.0 - uPlatPower, 0.0, 1.0);
  float pSputter = clamp(brown * brown * 0.8 + uPlatSurge, 0.0, 1.0);
  float slow = platRand(zone, floor(uPlatTime * 0.8));
  float sput = 1.0 - step(pSputter, slow);
  float fast = platRand(zone + 7919.0, floor(uPlatTime * 13.0));
  return 1.0 - sput * (1.0 - step(0.5, fast)) * 0.9;
}
vec3 platTint(vec3 nominal) {
  vec3 amber = vec3(1.0, 0.50, 0.09);
  vec3 red = vec3(1.0, 0.06, 0.025);
  vec3 c = mix(amber, nominal, smoothstep(0.5, 0.85, uPlatPower));
  return mix(red, c, smoothstep(0.12, 0.42, uPlatPower));
}
float platLevel() {
  float base = mix(0.3, 1.0, smoothstep(0.0, 0.85, uPlatPower));
  float alarm = 1.0 - smoothstep(0.12, 0.38, uPlatPower);
  float pulse = 0.5 + 0.5 * sin(uPlatTime * 3.6);
  return base * mix(1.0, 0.35 + 0.95 * pulse * pulse, alarm);
}
vec3 platGlow(vec3 nominal, vec3 wp) {
  return platTint(nominal) * (platLevel() * platFlicker(platZone(wp)));
}
`;

/** Fog for additive overlays: attenuate toward black instead of blending toward the fog colour. */
export const ADDITIVE_FOG_GLSL = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float platFog = evG[ 3 ].w > 0.5 ? evFog( vFogDepth ).a : 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float platFog = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  gl_FragColor.rgb *= 1.0 - platFog;
#endif
`;

function hashU(x: number): number {
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return x >>> 0;
}
function rand(zone: number, tick: number): number {
  const h = hashU((Math.imul(zone, 0x9e3779b9) + Math.imul(tick, 0x85ebca6b) + 0x27d4eb2f) >>> 0);
  return (h >>> 8) / 16777216;
}
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const AMBER = new THREE.Color(1.0, 0.5, 0.09);
const RED = new THREE.Color(1.0, 0.06, 0.025);

export class PowerState {
  readonly uniforms: PowerUniforms = {
    uPlatPower: { value: 1 },
    uPlatTime: { value: 0 },
    uPlatSurge: { value: 0 },
  };
  /** Requested level. */
  target = 1;
  /** Smoothed level actually shown. */
  level = 1;
  private surge = 0;
  private time = 0;

  set(level: number): void {
    const l = clamp01(level);
    if (l < this.target - 1e-4) this.surge = Math.max(this.surge, Math.min(1, 0.4 + (this.target - l) * 1.6));
    this.target = l;
  }
  /** Jump straight to a level (no transition, no surge). */
  snap(level: number): void {
    this.target = this.level = clamp01(level);
    this.surge = 0;
    this.uniforms.uPlatPower.value = this.level;
    this.uniforms.uPlatSurge.value = 0;
  }
  update(dt: number, elapsed: number): void {
    this.level = damp(this.level, this.target, 2.4, dt);
    if (Math.abs(this.level - this.target) < 5e-4) this.level = this.target;
    this.surge = Math.max(0, this.surge - dt * 0.8);
    this.time = elapsed;
    this.uniforms.uPlatPower.value = this.level;
    this.uniforms.uPlatTime.value = elapsed;
    this.uniforms.uPlatSurge.value = this.surge;
  }

  // ───────────── JS mirrors of the GLSL above (for real lights)
  zoneOf(x: number, z: number): number {
    return Math.floor(x / ZONE) + 512 + (Math.floor(z / ZONE) + 512) * 1024;
  }
  flicker(zone: number): number {
    const brown = clamp01(1 - this.level);
    const pSputter = clamp01(brown * brown * 0.8 + this.surge);
    const t = Math.fround(this.time);
    const slow = rand(zone, Math.floor(Math.fround(t * 0.8)));
    const sput = slow < pSputter ? 1 : 0;
    const fast = rand(zone + 7919, Math.floor(Math.fround(t * 13)));
    return 1 - sput * (fast < 0.5 ? 1 : 0) * 0.9;
  }
  brightness(): number {
    const base = 0.3 + 0.7 * smooth(0, 0.85, this.level);
    const alarm = 1 - smooth(0.12, 0.38, this.level);
    const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.6);
    return base * (1 + (0.35 + 0.95 * pulse * pulse - 1) * alarm);
  }
  tint(nominal: THREE.Color, out: THREE.Color): THREE.Color {
    out.copy(AMBER).lerp(nominal, smooth(0.5, 0.85, this.level));
    const k = smooth(0.12, 0.42, this.level);
    return out.set(RED.r + (out.r - RED.r) * k, RED.g + (out.g - RED.g) * k, RED.b + (out.b - RED.b) * k);
  }
}

/**
 * Emissive MeshStandardMaterial whose glow follows the PowerState (tint, level, zone flicker).
 * `nominal` is the full-power colour, `intensity` its emissive strength.
 */
export function createPowerMaterial(power: PowerState, name: string, nominal: THREE.ColorRepresentation, intensity: number): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x0b0d10,
    roughness: 0.28,
    metalness: 0.1,
    emissive: new THREE.Color(nominal),
    emissiveIntensity: intensity,
  });
  mat.name = name;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, power.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPlatWorld;')
      .replace(
        '#include <project_vertex>',
        /* glsl */ `#include <project_vertex>
        {
          vec4 platWp = vec4( transformed, 1.0 );
          #ifdef USE_INSTANCING
            platWp = instanceMatrix * platWp;
          #endif
          vPlatWorld = ( modelMatrix * platWp ).xyz;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vPlatWorld;\n${POWER_GLSL}`)
      .replace(
        '#include <emissivemap_fragment>',
        /* glsl */ `#include <emissivemap_fragment>
        {
          float platE = max( totalEmissiveRadiance.r, max( totalEmissiveRadiance.g, totalEmissiveRadiance.b ) );
          totalEmissiveRadiance = platGlow( totalEmissiveRadiance / max( platE, 1e-4 ), vPlatWorld ) * platE;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'ev-platform-power';
  return mat;
}
