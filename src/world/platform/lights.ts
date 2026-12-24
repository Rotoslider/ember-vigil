/**
 * Platform lighting rig.
 *  - A fixed pool of real PointLights hops between the lamp posts nearest the camera target
 *    (fade out → move → fade in, so the light count never changes and nothing pops).
 *  - Every lamp also gets a cheap additive halo billboard and a light-pool decal that conforms
 *    to the deck, so distant posts still read as lit.
 *  - Everything follows the PowerState (level, tint, zone flicker, emergency pulse).
 */
import * as THREE from 'three';
import type { QualityLevel } from '../../core/engine';
import { CELL } from '../../core/types';
import type { LampAnchor } from './assemble';
import type { PlatformGrid } from './grid';
import { LAMP_COLOR } from './materials';
import { ADDITIVE_FOG_GLSL, POWER_GLSL, type PowerState } from './power';

const POOL_SIZE: Record<QualityLevel, number> = { low: 4, medium: 8, high: 12, ultra: 16 };
const POOL_RADIUS = 6.5;

const HALO_VERT = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vUv = position.xy * 2.0;
  vec4 centre = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
  vWorld = centre.xyz;
  vec4 mvPosition = viewMatrix * centre;
  mvPosition.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const HALO_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vWorld;
#include <fog_pars_fragment>
${POWER_GLSL}
void main() {
  float r = length(vUv);
  float core = exp(-r * r * 28.0);
  float glow = exp(-r * r * 4.5) * 0.28;
  float streak = exp(-abs(vUv.y) * 26.0) * exp(-vUv.x * vUv.x * 5.0) * 0.22;
  float a = (core + glow + streak) * (1.0 - smoothstep(0.8, 1.0, r));
  gl_FragColor = vec4(platGlow(uColor, vWorld) * a * uIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${ADDITIVE_FOG_GLSL}
}`;

const POOL_VERT = /* glsl */ `
attribute vec2 aLocal;
attribute vec3 aLamp;
varying vec2 vLocal;
varying vec3 vLamp;
#include <fog_pars_vertex>
void main() {
  vLocal = aLocal;
  vLamp = aLamp;
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const POOL_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uIntensity;
varying vec2 vLocal;
varying vec3 vLamp;
#include <fog_pars_fragment>
${POWER_GLSL}
void main() {
  float r = length(vLocal) / ${POOL_RADIUS.toFixed(1)};
  float a = pow(max(0.0, 1.0 - r), 2.2);
  gl_FragColor = vec4(platGlow(uColor, vLamp) * a * uIntensity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${ADDITIVE_FOG_GLSL}
}`;

interface Slot {
  light: THREE.PointLight;
  anchor: number; // lamp index or −1
  fade: number;
}

export interface PlatformLightsOptions {
  quality: QualityLevel;
  /** Point the pool follows (camera look-at target). */
  focus: () => THREE.Vector3;
  /** Extra always-on lights (Hearth glow) that follow power. */
  hearth?: THREE.Vector3;
  /** Upper limit for the pool of real lamp lights (the world shares a fixed light budget). */
  maxLamps?: number;
}

export class PlatformLights {
  readonly group = new THREE.Group();
  private slots: Slot[] = [];
  private zones: number[];
  private haloMat: THREE.ShaderMaterial | null = null;
  private poolMat: THREE.ShaderMaterial | null = null;
  private disposables: { dispose(): void }[] = [];
  private hearthLight: THREE.PointLight | null = null;
  private hearthZone = 0;
  private timer = 0;
  private color = new THREE.Color();
  private hearthNominal = new THREE.Color(1.0, 0.62, 0.22);
  private order: number[] = [];
  /** Peak intensity (candela) of one lamp-post light at full power. */
  lampIntensity = 46;
  hearthIntensity = 160;

  constructor(private lamps: readonly LampAnchor[], grid: PlatformGrid, private power: PowerState, private opts: PlatformLightsOptions) {
    this.group.name = 'platform_lights';
    this.zones = lamps.map((l) => power.zoneOf(l.pos.x, l.pos.z));
    const n = Math.min(POOL_SIZE[opts.quality] ?? 12, lamps.length, opts.maxLamps ?? Infinity);
    for (let i = 0; i < n; i++) {
      const light = new THREE.PointLight(LAMP_COLOR, 0, 17, 1.6);
      light.name = `lamp_pool_${i}`;
      light.castShadow = false;
      this.group.add(light);
      this.slots.push({ light, anchor: -1, fade: 0 });
    }
    if (opts.hearth) {
      this.hearthLight = new THREE.PointLight(this.hearthNominal, 0, 30, 1.5);
      this.hearthLight.name = 'hearth_glow';
      this.hearthLight.position.copy(opts.hearth);
      this.hearthZone = power.zoneOf(opts.hearth.x, opts.hearth.z);
      this.group.add(this.hearthLight);
    }
    if (lamps.length) {
      this.buildHalos();
      this.buildPools(grid);
    }
    this.assign(true);
  }

  private buildHalos(): void {
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: LAMP_COLOR.clone() }, uIntensity: { value: 1.5 }, uSize: { value: 2.6 } }]),
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: true,
    });
    Object.assign(mat.uniforms, this.power.uniforms);
    mat.name = 'platform_lamp_halo';
    const im = new THREE.InstancedMesh(geo, mat, this.lamps.length);
    im.name = 'lamp_halos';
    const m = new THREE.Matrix4();
    this.lamps.forEach((l, i) => im.setMatrixAt(i, m.makeTranslation(l.pos.x, l.pos.y - 0.12, l.pos.z)));
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    im.renderOrder = 7;
    this.group.add(im);
    this.haloMat = mat;
    this.disposables.push(geo, mat, im);
  }

  /** Light-pool decals: one quad per deck cell near each lamp, following that cell's surface. */
  private buildPools(grid: PlatformGrid): void {
    const pos: number[] = [], local: number[] = [], lamp: number[] = [], idx: number[] = [];
    const reach = Math.ceil(POOL_RADIUS / CELL);
    for (const l of this.lamps) {
      const gx = l.ground.x, gz = l.ground.z;
      const c0x = Math.floor(gx / CELL), c0z = Math.floor(gz / CELL);
      for (let cz = c0z - reach; cz <= c0z + reach; cz++) for (let cx = c0x - reach; cx <= c0x + reach; cx++) {
        if (!grid.isSolid(cx, cz)) continue;
        const x0 = cx * CELL, z0 = cz * CELL;
        // skip cells fully outside the pool
        const nx = Math.max(x0, Math.min(gx, x0 + CELL)), nz = Math.max(z0, Math.min(gz, z0 + CELL));
        if (Math.hypot(nx - gx, nz - gz) > POOL_RADIUS) continue;
        // decks well above the lamp are not lit by it
        if (grid.levelAt(cx, cz) * 1.5 > l.pos.y - 1.5) continue;
        const base = pos.length / 3;
        for (const [sx, sz] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
          const x = x0 + sx * CELL, z = z0 + sz * CELL;
          pos.push(x, grid.surfaceY(cx, cz, x, z) + 0.05, z);
          local.push(x - gx, z - gz);
          lamp.push(l.pos.x, l.pos.y, l.pos.z);
        }
        idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
    }
    if (!idx.length) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 2));
    geo.setAttribute('aLamp', new THREE.Float32BufferAttribute(lamp, 3));
    geo.setIndex(idx);
    geo.computeBoundingSphere();
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uColor: { value: LAMP_COLOR.clone() }, uIntensity: { value: 0.11 } }]),
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    Object.assign(mat.uniforms, this.power.uniforms);
    mat.name = 'platform_lamp_pool';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'lamp_pools';
    mesh.renderOrder = 1;
    this.group.add(mesh);
    this.poolMat = mat;
    this.disposables.push(geo, mat);
  }

  /** Decide which lamps own a real light. */
  private assign(immediate: boolean): void {
    const f = this.opts.focus();
    const n = this.lamps.length;
    if (this.order.length !== n) this.order = [...Array(n).keys()];
    const d = (i: number): number => (this.lamps[i].pos.x - f.x) ** 2 + (this.lamps[i].pos.z - f.z) ** 2;
    this.order.sort((a, b) => d(a) - d(b));
    const wanted = new Set(this.order.slice(0, this.slots.length));
    const held = new Set<number>();
    for (const s of this.slots) if (s.anchor >= 0 && wanted.has(s.anchor)) held.add(s.anchor);
    const free = this.order.slice(0, this.slots.length).filter((i) => !held.has(i));
    for (const s of this.slots) {
      if (s.anchor >= 0 && wanted.has(s.anchor)) continue;
      if (s.anchor >= 0 && s.fade > 0.02 && !immediate) continue; // still fading out
      const next = free.shift();
      if (next === undefined) { s.anchor = -1; continue; }
      s.anchor = next;
      s.fade = immediate ? 1 : 0;
      // aim the light slightly below the lamp head so the fixture does not clip it
      s.light.position.copy(this.lamps[next].pos).y -= 0.35;
    }
    this.wanted = wanted;
  }
  private wanted = new Set<number>();

  update(dt: number): void {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.2;
      this.assign(false);
    }
    const bright = this.power.brightness();
    this.power.tint(LAMP_COLOR, this.color);
    for (const s of this.slots) {
      const keep = s.anchor >= 0 && this.wanted.has(s.anchor);
      s.fade = keep ? Math.min(1, s.fade + dt * 2.5) : Math.max(0, s.fade - dt * 3.5);
      if (s.anchor < 0) { s.light.intensity = 0; continue; }
      const fl = this.power.flicker(this.zones[s.anchor]);
      s.light.color.copy(this.color);
      s.light.intensity = this.lampIntensity * bright * fl * s.fade;
    }
    if (this.hearthLight) {
      this.power.tint(this.hearthNominal, this.hearthLight.color);
      this.hearthLight.intensity = this.hearthIntensity * bright * this.power.flicker(this.hearthZone) * (0.35 + 0.65 * this.power.level);
    }
  }

  /** Number of real lights (for stats). */
  get realLightCount(): number {
    return this.slots.length + (this.hearthLight ? 1 : 0);
  }
  setDecalStrength(halo: number, pool: number): void {
    if (this.haloMat) this.haloMat.uniforms.uIntensity.value = halo;
    if (this.poolMat) this.poolMat.uniforms.uIntensity.value = pool;
  }
  dispose(): void {
    for (const d of this.disposables) d.dispose();
    for (const s of this.slots) s.light.dispose();
    this.hearthLight?.dispose();
    this.group.removeFromParent();
  }
}
