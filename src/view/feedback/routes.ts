/** Route preview: animated dashes along the way the Chorus will walk from every entrance (and out again with a core). */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import { CELL } from '../../core/types';
import type { Vec2 } from '../../core/types';
import { clamp, damp } from '../../core/util';
import type { ViewContext } from '../types';
import { COLOR } from './shared';

const STEP = 0.5;
const WIDTH = 0.95;
const LIFT = 0.14;
/** Metres per second at which a changed route redraws itself from its entrance. */
const REVEAL_SPEED = 95;
const ROUTE_COLORS = ['#ff4fd0', '#a884ff', '#ff7d5c', '#ff5f8f'];

/** Round the corners of a cell path and resample it evenly. Returns flat [x, z, …]. */
export function smoothRoute(cells: readonly Vec2[], step = STEP): number[] {
  const out: number[] = [];
  const n = cells.length;
  if (n === 0) return out;
  if (n === 1) return [cells[0].x, cells[0].z];
  let px = cells[0].x, pz = cells[0].z;
  out.push(px, pz);
  let carry = 0;
  const lineTo = (x: number, z: number): void => {
    const dx = x - px, dz = z - pz;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return;
    let t = step - carry;
    while (t <= len) {
      out.push(px + (dx * t) / len, pz + (dz * t) / len);
      t += step;
    }
    carry = len - (t - step);
    px = x;
    pz = z;
  };
  for (let i = 1; i < n - 1; i++) {
    const a = cells[i - 1], b = cells[i], c = cells[i + 1];
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, nx = (b.x + c.x) / 2, nz = (b.z + c.z) / 2;
    lineTo(mx, mz);
    if (Math.abs((b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x)) > 1e-6) {
      for (let k = 1; k <= 6; k++) {
        const t = k / 6, u = 1 - t;
        lineTo(u * u * mx + 2 * u * t * b.x + t * t * nx, u * u * mz + 2 * u * t * b.z + t * t * nz);
      }
    } else lineTo(nx, nz);
  }
  lineTo(cells[n - 1].x, cells[n - 1].z);
  if (carry > 1e-3) out.push(px, pz);
  return out;
}

const VERT = /* glsl */ `
attribute vec2 aPath; // side (-1..1), distance along the route
varying vec2 vPath; varying float vView;
void main(){
  vPath = aPath;
  vec4 mv = modelViewMatrix*vec4(position, 1.0);
  vView = -mv.z;
  gl_Position = projectionMatrix*mv;
  gl_Position.z -= 0.00025*gl_Position.w;
}`;
const FRAG = /* glsl */ `
uniform float uTime, uAlpha, uReveal, uLength; uniform vec3 uColor;
varying vec2 vPath; varying float vView;
void main(){
  float s = abs(vPath.x), d = vPath.y;
  float shown = 1.0 - smoothstep(uReveal - 0.4, uReveal, d);
  if (shown*uAlpha < 0.004) discard;
  float far = smoothstep(60.0, 170.0, vView);
  // chevron dashes marching towards the Hearth
  float f = fract((d + s*0.75)/2.6 - uTime*1.25);
  float dash = smoothstep(0.42, 0.5, f)*(1.0 - smoothstep(0.9, 0.98, f));
  float body = (1.0 - smoothstep(0.72, 1.0, s))*dash;
  float rail = smoothstep(0.86, 0.92, s)*(1.0 - smoothstep(0.96, 1.0, s))*0.35;
  // a bright runner shows the direction at a glance, even zoomed out
  float run = fract(d/46.0 - uTime*0.55);
  float comet = pow(run, 9.0)*(1.0 - s*s);
  float front = exp(-abs(uReveal - d)*0.35)*step(d, uReveal)*step(uReveal, uLength + 8.0);
  float a = body*(0.85 + 0.35*far) + rail + comet*1.1 + front*1.5 + 0.05;
  float ends = smoothstep(0.0, 3.0, d)*smoothstep(0.0, 2.5, uLength - d);
  a *= shown*uAlpha*ends;
  vec3 c = mix(uColor, vec3(1.0), clamp(comet*0.55 + front*0.5, 0.0, 0.8));
  gl_FragColor = vec4(c*a*1.9, a*0.45);
}`;

class Ribbon {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  length = 0;
  fade = 1;
  reveal = 0;
  private key = '';
  constructor(color: string, root: THREE.Group) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      name: 'ev.route', vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, toneMapped: false,
      side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uReveal: { value: 0 }, uLength: { value: 1 }, uColor: { value: new THREE.Color(color) } },
    }));
    this.mesh.name = 'fb.route';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
    this.mesh.layers.set(LAYERS.FX);
    this.mesh.visible = false;
    root.add(this.mesh);
  }
  private static keyOf(cells: readonly Vec2[]): string {
    let key = '#';
    for (const c of cells) key += `${Math.round(c.x)},${Math.round(c.z)};`;
    return key;
  }
  /** True when this ribbon already draws exactly this route. */
  holds(cells: readonly Vec2[]): boolean {
    return this.key === Ribbon.keyOf(cells);
  }
  build(cells: readonly Vec2[], lateral: number, heightAt: (x: number, z: number) => number): void {
    if (this.holds(cells)) return;
    this.key = Ribbon.keyOf(cells);
    const pts = smoothRoute(cells);
    const n = pts.length / 2;
    this.mesh.geometry.dispose();
    const geo = new THREE.BufferGeometry();
    this.mesh.geometry = geo;
    if (n < 2) {
      this.length = 0;
      return;
    }
    const pos = new Float32Array(n * 9);
    const path = new Float32Array(n * 6);
    const idx: number[] = [];
    let dist = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = pts[b * 2] - pts[a * 2], tz = pts[b * 2 + 1] - pts[a * 2 + 1];
      const l = Math.hypot(tx, tz) || 1;
      tx /= l;
      tz /= l;
      const cx = pts[i * 2] - tz * lateral, cz = pts[i * 2 + 1] + tx * lateral;
      if (i > 0) dist += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
      const cy = heightAt(cx, cz);
      for (let k = 0; k < 3; k++) {
        const s = k - 1;
        const x = cx - tz * s * WIDTH * 0.5, z = cz + tx * s * WIDTH * 0.5;
        const o = (i * 3 + k) * 3;
        pos[o] = x;
        pos[o + 1] = Math.max(cy, Math.min(heightAt(x, z), cy + 0.3)) + LIFT;
        pos[o + 2] = z;
        path[(i * 3 + k) * 2] = s;
        path[(i * 3 + k) * 2 + 1] = dist;
      }
      if (i > 0) {
        const p = (i - 1) * 3, q = i * 3;
        idx.push(p, q, p + 1, p + 1, q, q + 1, p + 1, q + 1, p + 2, p + 2, q + 1, q + 2);
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aPath', new THREE.BufferAttribute(path, 2));
    geo.setIndex(idx);
    this.length = dist;
  }
  dispose(root: THREE.Group): void {
    root.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

interface Route { id: string; live: Ribbon; old: Ribbon; lateral: number; level: number }

export class RoutePreview {
  private readonly routes: Route[] = [];
  private readonly exit: Route;
  private version = -1;
  private alpha = 0;
  private first = true;

  constructor(private readonly ctx: ViewContext) {
    const ent = ctx.sim.options.map.entrances;
    ent.forEach((e, i) => {
      const color = ROUTE_COLORS[i % ROUTE_COLORS.length];
      // Routes that merge run side by side instead of on top of each other.
      const lateral = clamp((i - (ent.length - 1) / 2) * 1.05, -CELL * 0.35, CELL * 0.35);
      this.routes.push({ id: e.id, live: new Ribbon(color, ctx.root), old: new Ribbon(color, ctx.root), lateral, level: 1 });
    });
    this.exit = { id: '', live: new Ribbon(COLOR.amber, ctx.root), old: new Ribbon(COLOR.amber, ctx.root), lateral: 0, level: 0.5 };
  }

  private refresh(): void {
    const { sim, world } = this.ctx;
    this.version = sim.state.pathVersion;
    const h = (x: number, z: number): number => world.heightAt(x, z);
    const animate = !this.first && this.alpha > 0.05;
    const swap = (r: Route, cells: readonly Vec2[]): void => {
      if (r.live.holds(cells)) return;
      const prev = r.old;
      prev.build(cells, r.lateral, h);
      r.old = r.live;
      r.live = prev;
      r.old.fade = animate ? 1 : 0;
      r.live.fade = 1;
      r.live.reveal = animate ? 0 : 1e6;
    };
    for (const r of this.routes) swap(r, sim.pathPreview(r.id));
    swap(this.exit, sim.exitPreview());
    this.first = false;
  }

  /** `want` 0..1: how strongly the routes should show right now. */
  update(dt: number, time: number, want: number): void {
    this.alpha = damp(this.alpha, want, 7, dt);
    if (this.alpha < 0.004) {
      for (const r of this.routes) r.live.mesh.visible = r.old.mesh.visible = false;
      this.exit.live.mesh.visible = this.exit.old.mesh.visible = false;
      return;
    }
    if (this.version !== this.ctx.sim.state.pathVersion) this.refresh();
    for (const r of this.routes) this.draw(r, dt, time);
    this.draw(this.exit, dt, time);
  }
  private draw(r: Route, dt: number, time: number): void {
    r.live.reveal = Math.min(1e6, r.live.reveal + REVEAL_SPEED * dt);
    r.old.fade = Math.max(0, r.old.fade - dt * 2.4);
    for (let i = 0; i < 2; i++) {
      const b = i === 0 ? r.live : r.old;
      const a = this.alpha * r.level * b.fade;
      b.mesh.visible = a > 0.004 && b.length > 0;
      if (!b.mesh.visible) continue;
      const u = b.mesh.material.uniforms;
      u.uTime.value = time;
      u.uAlpha.value = a;
      u.uReveal.value = b.reveal;
      u.uLength.value = b.length;
    }
  }

  resync(): void {
    this.version = -1;
    this.first = true;
  }
  dispose(): void {
    for (const r of [...this.routes, this.exit]) {
      r.live.dispose(this.ctx.root);
      r.old.dispose(this.ctx.root);
    }
    this.routes.length = 0;
  }
}
