/** Placement ghost: the real tower model drawn as a hologram on the hovered cell. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { LAYERS } from '../../core/engine';
import type { TowerKind } from '../../core/types';
import { damp } from '../../core/util';
import { TOWERS } from '../../data';
import type { ViewContext } from '../types';

const VERT = /* glsl */ `
uniform float uTime, uGlitch;
invariant gl_Position;
varying vec3 vN; varying vec3 vW; varying vec3 vV;
void main(){
  vec4 w = modelMatrix*vec4(position, 1.0);
  // refused placements tear sideways in thin bands
  float band = step(0.93, fract(sin(floor(w.y*5.0)*17.3 + floor(uTime*14.0)*7.7)*437.5));
  w.x += band*uGlitch*0.22*sin(uTime*90.0 + w.y*9.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix)*normal);
  vV = cameraPosition - w.xyz;
  gl_Position = projectionMatrix*viewMatrix*w;
}`;
const FRAG = /* glsl */ `
uniform float uTime, uAlpha, uBase, uRise; uniform vec3 uColor, uCore;
varying vec3 vN; varying vec3 vW; varying vec3 vV;
void main(){
  float y = vW.y - uBase;
  if (y > uRise) discard;
  vec3 n = normalize(vN);
  float nv = abs(dot(n, normalize(vV)));
  float rim = pow(1.0 - nv, 2.2);
  float scan = 0.72 + 0.28*sin(y*26.0 - uTime*7.0);
  float sweep = exp(-abs(fract(y*0.22 - uTime*0.45) - 0.5)*18.0);
  // Solid, shaded body (planes stay readable against the lit deck) wrapped in a hot rim.
  float key = max(dot(n, normalize(vec3(0.55, 0.75, 0.35))), 0.0);
  float body = (0.08 + 0.5*key*key)*scan;
  float edge = exp(-(uRise - y)*6.0);
  float a = body + rim*2.4 + sweep*0.35 + edge*2.0;
  vec3 c = mix(uColor, uCore, clamp(rim*0.6 + key*0.25 + edge*0.6, 0.0, 0.9));
  gl_FragColor = vec4(c*a*1.3*uAlpha, clamp(0.93 + rim*0.05, 0.0, 0.98)*uAlpha);
}`;

export class PlacementGhost {
  private readonly models = new Map<TowerKind, THREE.Group>();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly loading = new Set<TowerKind>();
  private readonly holo: THREE.ShaderMaterial;
  private readonly depth: THREE.ShaderMaterial;
  private readonly root = new THREE.Group();
  private readonly goal = new THREE.Vector3();
  private current: TowerKind | null = null;
  private alpha = 0;
  private rise = 0;
  private placed = false;
  private disposed = false;

  constructor(private readonly ctx: ViewContext) {
    const uniforms = {
      uTime: { value: 0 }, uAlpha: { value: 0 }, uBase: { value: 0 }, uRise: { value: 0 }, uGlitch: { value: 0 },
      uColor: { value: new THREE.Color() }, uCore: { value: new THREE.Color('#ffffff') },
    };
    this.holo = new THREE.ShaderMaterial({
      name: 'ev.ghost', vertexShader: VERT, fragmentShader: FRAG, uniforms, transparent: true, depthWrite: false, toneMapped: false,
      depthFunc: THREE.LessEqualDepth, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    // Same vertex path, depth only: hides the back of the hologram so it reads as a solid shape.
    this.depth = new THREE.ShaderMaterial({
      name: 'ev.ghostDepth', vertexShader: VERT, uniforms, transparent: true, colorWrite: false,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4,
      fragmentShader: 'uniform float uBase, uRise; varying vec3 vW; void main(){ if (vW.y - uBase > uRise) discard; gl_FragColor = vec4(0.0); }',
    });
    this.root.name = 'fb.ghost';
    this.root.visible = false;
    ctx.root.add(this.root);
  }

  /** Fetch the models the player may place, so the first ghost appears instantly. */
  preload(kinds: readonly TowerKind[]): void {
    for (const k of kinds) void this.ensure(k);
  }
  private async ensure(kind: TowerKind): Promise<void> {
    if (this.models.has(kind) || this.loading.has(kind)) return;
    this.loading.add(kind);
    const src = await this.ctx.assets.load(`${TOWERS[kind].model}_mk1`);
    if (this.disposed) return;
    const g = new THREE.Group();
    src.updateMatrixWorld(true);
    const parts: THREE.BufferGeometry[] = [];
    src.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as unknown as THREE.Sprite).isSprite) return;
      const p = m.geometry.clone();
      for (const a of Object.keys(p.attributes)) if (a !== 'position' && a !== 'normal') p.deleteAttribute(a);
      parts.push(p.applyMatrix4(m.matrixWorld));
    });
    const mixed = parts.some((p) => !p.index);
    const geo = parts.length ? mergeGeometries(mixed ? parts.map((p) => (p.index ? p.toNonIndexed() : p)) : parts) : null;
    if (geo) {
      this.geometries.push(geo);
      for (const [mat, order] of [[this.depth, 5], [this.holo, 6]] as const) {
        const c = new THREE.Mesh(geo, mat);
        c.matrixAutoUpdate = false;
        c.renderOrder = order;
        c.layers.set(LAYERS.FX);
        g.add(c);
      }
    }
    g.visible = false;
    this.root.add(g);
    this.models.set(kind, g);
    this.loading.delete(kind);
  }

  /** `kind` null = nothing to show. */
  update(dt: number, time: number, kind: TowerKind | null, pos: THREE.Vector3 | null, color: string, ok: boolean): void {
    const want = kind !== null && pos !== null;
    if (kind !== null && !this.models.has(kind)) void this.ensure(kind);
    if (want && kind !== this.current) {
      const prev = this.current && this.models.get(this.current);
      if (prev) prev.visible = false;
      this.current = kind;
      this.rise = 0;
    }
    if (want) {
      this.goal.copy(pos);
      if (!this.placed) {
        this.root.position.copy(this.goal);
        this.rise = 0;
      }
    }
    this.placed = want;
    this.alpha = damp(this.alpha, want ? 1 : 0, want ? 16 : 22, dt);
    this.root.visible = this.alpha > 0.01;
    if (!this.root.visible) return;
    const m = this.current && this.models.get(this.current);
    if (m) m.visible = true;
    const p = this.root.position;
    p.x = damp(p.x, this.goal.x, 26, dt);
    p.y = damp(p.y, this.goal.y, 26, dt);
    p.z = damp(p.z, this.goal.z, 26, dt);
    this.rise = Math.min(14, this.rise + dt * 26);
    const u = this.holo.uniforms;
    u.uTime.value = time;
    u.uAlpha.value = this.alpha * (ok ? 1 : 0.85);
    u.uBase.value = p.y;
    u.uRise.value = this.rise;
    u.uGlitch.value = ok ? 0 : 1;
    (u.uColor.value as THREE.Color).set(color);
  }

  resync(): void {
    this.placed = false;
    this.alpha = 0;
    this.root.visible = false;
  }
  dispose(): void {
    this.disposed = true;
    this.ctx.root.remove(this.root);
    this.holo.dispose();
    this.depth.dispose();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    this.models.clear();
  }
}
