/**
 * Per-cell overlays:
 *  - SiteOverlay: socket lights on every buildable cell (pad ring / corner brackets, open-floor
 *    hex) that react when a tower is seated, plus the locking bollards on procedural pads.
 *  - BuildGridOverlay: the holographic placement grid with hover highlight.
 */
import * as THREE from 'three';
import { materialTwin } from '../../materials';
import { CELL } from '../../core/types';
import { damp } from '../../core/util';
import type { PadSite } from './assemble';
import type { PlatformGrid } from './grid';
import type { Kit } from './kit';
import { ADDITIVE_FOG_GLSL, POWER_GLSL, type PowerState } from './power';

const OVERLAY_VERT = /* glsl */ `
attribute vec2 aUv;
attribute vec3 aState;
varying vec2 vUv;
varying vec3 vState;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vUv = aUv;
  vState = aState;
  vec4 wp = modelMatrix * vec4( position, 1.0 );
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// aState: x = occupied target (0/1), y = time of the last change, z = type (0 pad, 1 open floor)
const SITE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uLocked;
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vState;
varying vec3 vWorld;
#include <fog_pars_fragment>
${POWER_GLSL}
float lineMask(float d, float halfW, float aa) { return 1.0 - smoothstep(halfW, halfW + aa, abs(d)); }
void main() {
  vec2 p = vUv * ${(CELL / 2).toFixed(1)};
  vec2 ap = abs(p);
  float r = length(p);
  float aa = fwidth(r) * 1.3 + 1e-4;
  float since = max(0.0, uPlatTime - vState.y);
  // y == 0 means the cell has never changed state: no transition to play
  float k = vState.y > 0.0 ? clamp(since / 0.55, 0.0, 1.0) : 1.0;
  k = k * k * (3.0 - 2.0 * k);
  float occ = mix(1.0 - vState.x, vState.x, k);
  float flash = exp(-since * 3.2) * step(0.001, vState.y);
  float wave = lineMask(r - since * 3.4, 0.09, aa) * flash * 2.4;
  float a;
  vec3 tint = mix(uColor, uLocked, occ);
  if (vState.z < 0.5) {
    // build pad: socket ring (dashed, idling) + corner brackets (lock indicators)
    float ang = atan(p.y, p.x);
    float ring = lineMask(r - 1.34, 0.04, aa);
    float dash = smoothstep(-0.15, 0.15, sin(ang * 8.0 + uPlatTime * 0.5));
    float breathe = 0.6 + 0.4 * sin(uPlatTime * 1.7 + vWorld.x * 0.37 + vWorld.z * 0.23);
    float idle = ring * mix(0.25, 1.0, dash) * breathe * (1.0 - occ) * 0.55;
    float sq = max(ap.x, ap.y) - 1.5;
    float bracket = lineMask(sq, 0.028, aa) * smoothstep(1.02, 1.1, min(ap.x, ap.y));
    a = idle + bracket * mix(0.3 * breathe, 0.9, occ) + wave;
  } else {
    // open floor: a hex outline lights up under a seated tower
    float hd = max(ap.y * 0.8660254 + ap.x * 0.5, ap.x);
    float hex = lineMask(hd - 1.36, 0.035, aa);
    float ticks = lineMask(max(ap.x, ap.y) - 1.82, 0.025, aa) * smoothstep(1.5, 1.6, min(ap.x, ap.y));
    a = (hex * 1.4 + ticks * 1.2) * occ + wave * 0.8;
  }
  vec3 col = platGlow(tint, vWorld) * a * uIntensity;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${ADDITIVE_FOG_GLSL}
}`;

function additive(uniforms: Record<string, THREE.IUniform>, fragmentShader: string, name: string): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, uniforms]),
    vertexShader: OVERLAY_VERT,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: true,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  m.name = name;
  return m;
}

/** Quad per cell following the cell's surface (ramps included). */
function cellQuads(grid: PlatformGrid, cells: readonly { cx: number; cz: number }[], lift: number): { geo: THREE.BufferGeometry; state: THREE.BufferAttribute } {
  const n = cells.length;
  const pos = new Float32Array(n * 12), uv = new Float32Array(n * 8), st = new Float32Array(n * 12);
  const idx: number[] = [];
  const corners: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  cells.forEach(({ cx, cz }, q) => {
    const ox = (cx + 0.5) * CELL, oz = (cz + 0.5) * CELL;
    corners.forEach(([sx, sz], k) => {
      const x = ox + (sx * CELL) / 2, z = oz + (sz * CELL) / 2;
      pos.set([x, grid.surfaceY(cx, cz, x, z) + lift, z], (q * 4 + k) * 3);
      uv.set([sx, sz], (q * 4 + k) * 2);
    });
    idx.push(q * 4, q * 4 + 2, q * 4 + 1, q * 4, q * 4 + 3, q * 4 + 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
  const state = new THREE.BufferAttribute(st, 3);
  state.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aState', state);
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return { geo, state };
}

// ───────────────────────────────────────────────────────────── socket lights + bollards
export class SiteOverlay {
  readonly group = new THREE.Group();
  private state: THREE.BufferAttribute;
  private geo: THREE.BufferGeometry;
  private material: THREE.ShaderMaterial;
  private siteOf = new Map<number, number>();
  private occupied: Uint8Array;
  private rise: Float32Array;
  private bollards: THREE.InstancedMesh[] = [];
  private padSlots: number[] = [];
  private animating = new Set<number>();
  private time = 0;
  private m = new THREE.Matrix4();

  constructor(private grid: PlatformGrid, private sites: readonly PadSite[], kit: Kit, power: PowerState) {
    this.group.name = 'site_overlay';
    const { geo, state } = cellQuads(grid, sites, 0.04);
    this.geo = geo;
    this.state = state;
    sites.forEach((s, q) => {
      this.siteOf.set(s.cell, q);
      for (let k = 0; k < 4; k++) state.setXYZ(q * 4 + k, 0, 0, s.isPad ? 0 : 1);
    });
    this.occupied = new Uint8Array(sites.length);
    this.rise = new Float32Array(sites.length);
    this.material = additive(
      { uColor: { value: new THREE.Color(0.3, 0.88, 1.0) }, uLocked: { value: new THREE.Color(0.75, 1.0, 1.0) }, uIntensity: { value: 1.5 } },
      SITE_FRAG,
      'platform_sites',
    );
    Object.assign(this.material.uniforms, power.uniforms);
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.name = 'site_lights';
    mesh.renderOrder = 2;
    this.group.add(mesh);

    // locking bollards (procedural pads only — an art pad brings its own detail)
    const pad = kit.pieces.get('pad_build');
    const piece = kit.pieces.get('pad_bollard');
    if (piece && pad && !pad.fromGlb) {
      sites.forEach((s, q) => { if (s.isPad) this.padSlots.push(q); });
      const count = this.padSlots.length * 4;
      if (count > 0) {
        for (const part of piece.parts) {
          const im = new THREE.InstancedMesh(part.geometry, materialTwin(part.material, 'instanced'), count);
          im.name = `kit:pad_bollard:${part.material.name}`;
          im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          im.castShadow = part.castShadow;
          im.receiveShadow = true;
          this.bollards.push(im);
          this.group.add(im);
        }
        this.padSlots.forEach((_, slot) => this.writeBollards(slot));
        for (const im of this.bollards) {
          im.instanceMatrix.needsUpdate = true;
          im.computeBoundingSphere();
          im.computeBoundingBox();
        }
      }
    }
  }

  private writeBollards(slot: number): void {
    const q = this.padSlots[slot];
    const s = this.sites[q];
    const e = this.rise[q];
    const ease = e * e * (3 - 2 * e);
    const d = 1.76 * Math.SQRT1_2;
    for (let k = 0; k < 4; k++) {
      const sx = k === 0 || k === 3 ? 1 : -1, sz = k < 2 ? 1 : -1;
      this.m.makeTranslation(s.x + sx * d, s.y + 0.012 + ease * 0.26, s.z + sz * d);
      for (const im of this.bollards) im.setMatrixAt(slot * 4 + k, this.m);
    }
  }

  isOccupied(cell: number): boolean {
    const q = this.siteOf.get(cell);
    return q !== undefined && this.occupied[q] === 1;
  }
  occupiedCells(): number[] {
    const out: number[] = [];
    this.sites.forEach((s, q) => { if (this.occupied[q]) out.push(s.cell); });
    return out;
  }
  setOccupied(cell: number, occupied: boolean): void {
    const q = this.siteOf.get(cell);
    if (q === undefined) return;
    const v = occupied ? 1 : 0;
    if (this.occupied[q] === v) return;
    this.occupied[q] = v;
    // keep `time of change` strictly positive so the shader can tell "never changed"
    const t = Math.max(0.001, this.time);
    for (let k = 0; k < 4; k++) this.state.setXY(q * 4 + k, v, t);
    this.state.needsUpdate = true;
    this.animating.add(q);
  }
  update(dt: number, elapsed: number): void {
    this.time = elapsed;
    if (!this.animating.size) return;
    let dirty = false;
    for (const q of this.animating) {
      const target = this.occupied[q];
      const speed = 2.6;
      const cur = this.rise[q];
      const next = target > cur ? Math.min(target, cur + dt * speed) : Math.max(target, cur - dt * speed);
      this.rise[q] = next;
      const slot = this.padSlots.indexOf(q);
      if (slot >= 0 && this.bollards.length) {
        this.writeBollards(slot);
        dirty = true;
      }
      if (next === target) this.animating.delete(q);
    }
    if (dirty) for (const im of this.bollards) im.instanceMatrix.needsUpdate = true;
  }
  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
    for (const im of this.bollards) im.dispose();
    this.group.removeFromParent();
  }
}

// ───────────────────────────────────────────────────────────── build grid
const GRID_FRAG = /* glsl */ `
uniform float uOpacity;
uniform float uTime;
uniform float uReveal;
uniform vec2 uOrigin;
varying vec2 vUv;
varying vec3 vState;
varying vec3 vWorld;
#include <fog_pars_fragment>
float sdRound(vec2 p, float h, float r) { vec2 q = abs(p) - (h - r); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec2 p = vUv * ${(CELL / 2).toFixed(1)};
  vec2 ap = abs(p);
  float sd = sdRound(p, 1.8, 0.3);
  float aa = fwidth(sd) * 1.2 + 1e-4;
  float inside = 1.0 - smoothstep(-aa, aa, sd);
  float line = 1.0 - smoothstep(0.018, 0.018 + aa, abs(sd));
  float corner = smoothstep(0.95, 1.12, min(ap.x, ap.y));
  float bracket = (1.0 - smoothstep(0.045, 0.045 + aa, abs(sd + 0.02))) * corner;
  float scan = 0.5 + 0.5 * sin((vWorld.x + vWorld.z) * 1.9 - uTime * 1.5);
  float pip = 1.0 - smoothstep(0.03, 0.03 + aa, abs(length(p) - 0.2));
  float cross = (1.0 - smoothstep(0.02, 0.02 + aa, min(ap.x, ap.y))) * (1.0 - smoothstep(0.3, 0.34, max(ap.x, ap.y)));
  float occ = vState.x;
  float free = 1.0 - occ;
  float a = inside * (0.045 + 0.05 * scan * scan) * free
          + line * (0.2 * free + 0.1)
          + bracket * (0.95 * free + 0.1)
          + (pip + cross) * 0.4 * free;
  // occupied cells: quiet diagonal hatch
  float hatch = smoothstep(0.75, 0.95, sin((p.x - p.y) * 7.0));
  a += inside * hatch * 0.05 * occ;
  float dist = distance(vWorld.xz, uOrigin);
  float wipe = smoothstep(0.0, 5.0, uReveal - dist);
  float front = (1.0 - smoothstep(0.0, 3.5, abs(uReveal - dist - 1.5))) * inside;
  vec3 base = mix(vec3(0.22, 0.82, 1.0), vec3(0.42, 0.5, 0.6), occ);
  vec3 col = base * a * wipe * 1.5 + vec3(0.5, 0.95, 1.0) * front * 0.5;
  gl_FragColor = vec4(col * uOpacity, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${ADDITIVE_FOG_GLSL}
}`;

const HOVER_FRAG = /* glsl */ `
uniform float uOpacity;
uniform float uTime;
uniform float uOk;
uniform float uPulse;
varying vec2 vUv;
varying vec3 vWorld;
#include <fog_pars_fragment>
float sdRound(vec2 p, float h, float r) { vec2 q = abs(p) - (h - r); return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  vec2 p = vUv * ${(CELL / 2).toFixed(1)};
  vec2 ap = abs(p);
  float beat = 0.5 + 0.5 * sin(uTime * 5.0);
  float sd = sdRound(p, 1.88 + 0.04 * beat, 0.3);
  float aa = fwidth(sd) * 1.2 + 1e-4;
  float inside = 1.0 - smoothstep(-aa, aa, sd);
  float line = 1.0 - smoothstep(0.03, 0.03 + aa, abs(sd));
  float corner = smoothstep(0.9, 1.05, min(ap.x, ap.y));
  float bracket = (1.0 - smoothstep(0.08, 0.08 + aa, abs(sd + 0.05))) * corner;
  float r = length(p);
  // tower footprint ring + sweeping sector when placement is allowed
  float ring = 1.0 - smoothstep(0.022, 0.022 + aa, abs(r - 1.7));
  float sweep = pow(0.5 + 0.5 * sin(atan(p.y, p.x) - uTime * 2.4), 8.0);
  float okA = inside * (0.14 + 0.05 * beat) + line * 0.9 + bracket * 1.6 + ring * (0.35 + 0.9 * sweep);
  // blocked: hazard hatch + cross
  float hatch = smoothstep(0.2, 0.5, sin((p.x + p.y) * 5.5 - uTime * 2.0));
  float xbar = (1.0 - smoothstep(0.05, 0.05 + aa, abs(ap.x - ap.y))) * (1.0 - smoothstep(0.75, 0.8, max(ap.x, ap.y)));
  float noA = inside * (0.1 + 0.16 * hatch) + line * 0.9 + bracket * 1.4 + xbar * 1.2;
  vec3 okCol = vec3(0.25, 0.9, 1.0), noCol = vec3(1.0, 0.16, 0.1);
  vec3 col = mix(noCol * noA, okCol * okA, uOk);
  // click-in pulse when the hovered cell changes
  float ringIn = 1.0 - smoothstep(0.0, 0.12, abs(sd + uPulse * 1.6));
  col += mix(noCol, okCol, uOk) * ringIn * uPulse * inside * 1.2;
  gl_FragColor = vec4(col * uOpacity * 1.7, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${ADDITIVE_FOG_GLSL}
}`;

export interface BuildGridOptions {
  /** Extra occupied cells (index = cz * width + cx), merged with setCellOccupied state. */
  occupied?: Set<number>;
  hover?: { cx: number; cz: number; ok: boolean } | null;
}

export class BuildGridOverlay {
  readonly group = new THREE.Group();
  private geo: THREE.BufferGeometry;
  private state: THREE.BufferAttribute;
  private material: THREE.ShaderMaterial;
  private hoverGeo: THREE.BufferGeometry;
  private hoverMat: THREE.ShaderMaterial;
  private hoverMesh: THREE.Mesh;
  private cells: { cx: number; cz: number; cell: number }[] = [];
  private on = false;
  private opacity = 0;
  private hoverOpacity = 0;
  private hoverOn = false;
  private hoverCell = -1;
  private pulse = 0;
  private reveal = 0;
  private maxDist = 100;
  private lastOcc = '';

  constructor(private grid: PlatformGrid) {
    this.group.name = 'build_grid';
    for (let cz = 0; cz < grid.height; cz++) for (let cx = 0; cx < grid.width; cx++) {
      const cell = grid.index(cx, cz);
      if (grid.buildable[cell]) this.cells.push({ cx, cz, cell });
    }
    const { geo, state } = cellQuads(grid, this.cells, 0.07);
    this.geo = geo;
    this.state = state;
    this.material = additive(
      { uOpacity: { value: 0 }, uTime: { value: 0 }, uReveal: { value: 0 }, uOrigin: { value: new THREE.Vector2(grid.hearthX, grid.hearthZ) } },
      GRID_FRAG,
      'platform_build_grid',
    );
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.name = 'build_grid_cells';
    mesh.renderOrder = 5;
    this.group.add(mesh);
    this.maxDist = Math.hypot(grid.width, grid.height) * CELL;

    const hover = cellQuads(grid, [{ cx: 0, cz: 0 }], 0.09);
    this.hoverGeo = hover.geo;
    (this.hoverGeo.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
    this.hoverMat = additive({ uOpacity: { value: 0 }, uTime: { value: 0 }, uOk: { value: 1 }, uPulse: { value: 0 } }, HOVER_FRAG, 'platform_build_hover');
    this.hoverMesh = new THREE.Mesh(this.hoverGeo, this.hoverMat);
    this.hoverMesh.name = 'build_grid_hover';
    this.hoverMesh.renderOrder = 6;
    this.hoverMesh.frustumCulled = false;
    this.group.add(this.hoverMesh);
    this.group.visible = false;
  }

  show(on: boolean, opts: BuildGridOptions | undefined, internal: (cell: number) => boolean): void {
    if (on && !this.on) {
      this.reveal = 0;
      const h = opts?.hover;
      this.material.uniforms.uOrigin.value.set(h ? (h.cx + 0.5) * CELL : this.grid.hearthX, h ? (h.cz + 0.5) * CELL : this.grid.hearthZ);
    }
    this.on = on;
    if (!on) {
      this.hoverOn = false;
      return;
    }
    // occupancy
    let key = '';
    for (let q = 0; q < this.cells.length; q++) {
      const c = this.cells[q].cell;
      key += internal(c) || opts?.occupied?.has(c) ? '1' : '0';
    }
    if (key !== this.lastOcc) {
      this.lastOcc = key;
      for (let q = 0; q < this.cells.length; q++) {
        const v = key.charCodeAt(q) === 49 ? 1 : 0;
        for (let k = 0; k < 4; k++) this.state.setX(q * 4 + k, v);
      }
      this.state.needsUpdate = true;
    }
    // hover
    const h = opts?.hover ?? null;
    if (h && this.grid.isSolid(h.cx, h.cz)) {
      const cell = this.grid.index(h.cx, h.cz);
      if (cell !== this.hoverCell) {
        this.hoverCell = cell;
        this.pulse = 1;
        const pos = this.hoverGeo.attributes.position as THREE.BufferAttribute;
        const ox = (h.cx + 0.5) * CELL, oz = (h.cz + 0.5) * CELL;
        const corners: readonly (readonly [number, number])[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
        corners.forEach(([sx, sz], k) => {
          const x = ox + (sx * CELL) / 2, z = oz + (sz * CELL) / 2;
          pos.setXYZ(k, x, this.grid.surfaceY(h.cx, h.cz, x, z) + 0.09, z);
        });
        pos.needsUpdate = true;
      }
      this.hoverMat.uniforms.uOk.value = h.ok ? 1 : 0;
      this.hoverOn = true;
    } else {
      this.hoverOn = false;
      this.hoverCell = -1;
    }
  }

  update(dt: number, elapsed: number): void {
    this.opacity = damp(this.opacity, this.on ? 1 : 0, this.on ? 9 : 12, dt);
    this.hoverOpacity = damp(this.hoverOpacity, this.hoverOn ? 1 : 0, 18, dt);
    this.pulse = Math.max(0, this.pulse - dt * 3.5);
    if (this.on) this.reveal = Math.min(this.maxDist + 12, this.reveal + dt * Math.max(60, this.maxDist * 1.4));
    const visible = this.opacity > 0.004;
    this.group.visible = visible;
    if (!visible) return;
    const u = this.material.uniforms;
    u.uOpacity.value = this.opacity;
    u.uTime.value = elapsed;
    u.uReveal.value = this.reveal;
    const hu = this.hoverMat.uniforms;
    hu.uOpacity.value = this.hoverOpacity * this.opacity;
    hu.uTime.value = elapsed;
    hu.uPulse.value = this.pulse;
    this.hoverMesh.visible = this.hoverOpacity > 0.004;
  }

  /** Skip the fade/wipe (screenshots, tests). */
  settle(): void {
    this.opacity = this.on ? 1 : 0;
    this.reveal = this.on ? this.maxDist + 12 : 0;
    this.hoverOpacity = this.hoverOn ? 1 : 0;
    this.pulse = 0;
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
    this.hoverGeo.dispose();
    this.hoverMat.dispose();
    this.group.removeFromParent();
  }
}
