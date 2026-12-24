/**
 * Small plates over things whose state must never be missed, readable by shape alone (one instanced draw, constant size on screen):
 *
 *   cores, hexagon plate:   carried = solid claw and a pointer down at the carrier · adrift = open ring in a dashed frame ·
 *                           floating home = chevrons up in a dashed frame · lost = a cross where it left the map
 *   towers, round plate:    jammed = struck out · hexed = a triangle on its tip with a dot in it · overclocked = chevrons up
 *
 * The HUD pips use the same shapes for cores (src/ui/hud/TopBar.tsx). Colours come from ../shared/palette.
 */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import type { SimEvent } from '../../sim';
import { stateColors, type StateColors } from '../shared/palette';
import type { FrameInfo, ViewContext } from '../types';
import type { FeedbackPart } from './shared';

const CAPACITY = 96;
/** Seconds the cross stays at the exit after a core was lost. */
const LOST_HOLD = 3;
const G = { carried: 0, adrift: 1, homeward: 2, lost: 3, jammed: 4, hexed: 5, overclocked: 6 } as const;

const VERT = /* glsl */ `
attribute vec4 iPos;  // xyz, lift (px at 1080 lines)
attribute vec4 iLook; // rgb, alpha
attribute vec2 iKind; // glyph, half size (px at 1080 lines)
uniform vec2 uView;
varying vec2 vQ; varying vec4 vLook; varying float vPx; flat varying int vKind;
void main() {
  float k = uView.y / 1080.0;
  vKind = int(iKind.x + 0.5); vLook = iLook;
  vPx = iKind.y * k;
  vQ = position.xy * 1.45;
  vec4 c = projectionMatrix * viewMatrix * vec4(iPos.xyz, 1.0);
  c.xy += (vQ * vPx + vec2(0.0, iPos.w * k)) / uView * 2.0 * c.w;
  gl_Position = c;
}`;
const FRAG = /* glsl */ `
uniform float uTime, uSafe;
varying vec2 vQ; varying vec4 vLook; varying float vPx; flat varying int vKind;
float seg(vec2 p, vec2 a, vec2 b) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)); }
float hex(vec2 p, float r) { p = abs(p); return max(p.x * 0.8660254 + p.y * 0.5, p.y) - r; }
float tri(vec2 p, float r) { p.x = abs(p.x); return max(p.x * 0.8660254 + p.y * 0.5, -p.y) - r; }
float chev(vec2 p, float y) { p.x = abs(p.x); return seg(p, vec2(0.0, y), vec2(0.42, y - 0.36)); }
float cover(float d) { return clamp(0.5 - d * vPx, 0.0, 1.0); }
void main() {
  vec2 p = vQ;
  bool core = vKind < 4;
  float plate = core ? hex(p.yx, 0.86) : length(p) - 0.9;
  float body = plate;
  if (vKind == 0) body = min(body, max(max(abs(p.x) * 0.9 + p.y * 0.5 + 0.64, -1.4 - p.y), p.y + 0.5)); // pointer below the plate
  float a = cover(body - 0.1);
  if (a <= 0.0) discard;
  float frame = abs(plate) - 0.085;
  if (vKind == 1 || vKind == 2) {
    float s = fract(atan(p.y, p.x) / 6.2831853 * 9.0 + uTime * 0.25);
    frame = max(frame, (abs(s - 0.5) - 0.3) * 0.7);
  }
  float g;
  if (vKind == 0) {
    vec2 q = vec2(abs(p.x), p.y);                       // claw: two prongs closing on a spark
    g = max(max(q.x - 0.5, -0.45 - q.y), min(q.y - 0.04, max(q.y - (q.x * 1.5 - 0.22), 0.2 - q.x)));
    g = max(g, 0.15 - length(p + vec2(0.0, 0.16)));
    g = min(g, max(body, p.y + 0.86));
  } else if (vKind == 1) g = min(abs(length(p) - 0.42) - 0.11, length(p) - 0.15);
  else if (vKind == 2) g = min(chev(p, 0.44), chev(p, 0.06)) - 0.1;
  else if (vKind == 3) g = min(seg(p, vec2(-0.36, -0.36), vec2(0.36, 0.36)), seg(p, vec2(-0.36, 0.36), vec2(0.36, -0.36))) - 0.1;
  else if (vKind == 4) g = seg(p, vec2(-0.56, -0.56), vec2(0.56, 0.56)) - 0.12;
  else if (vKind == 5) g = min(abs(tri(vec2(p.x, 0.1 - p.y), 0.34)) - 0.08, length(p - vec2(0.0, 0.1)) - 0.13);
  else g = min(chev(p, 0.44), chev(p, 0.06)) - 0.1;
  float ink = max(cover(frame), cover(g));
  if (vKind == 0 && uSafe > 0.5) ink = cover(max(body, -max(g, -0.86 - p.y))); // colour-blind mode: dark claw on a full plate, like the HUD pip
  // scene light: 1.0 would look grey beside a core. The hex plate is filled with its colour: it stands in a shell of the same magenta
  vec3 c = vKind == 5 ? mix(vLook.rgb * 0.45, vec3(1.7), ink) : mix(vec3(0.004, 0.006, 0.011), vLook.rgb * 1.7, ink);
  gl_FragColor = vec4(c, a * vLook.a * mix(0.92, 1.0, ink));
}`;

interface Lost { t: number; x: number; y: number; z: number }

export class StateMarks implements FeedbackPart {
  private readonly pos = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly look = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly kind = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2).setUsage(THREE.DynamicDrawUsage);
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly size = new THREE.Vector2();
  private readonly p = new THREE.Vector3();
  private readonly lost: Lost[] = [];
  private readonly colors: THREE.Color[] = Array.from({ length: 7 }, () => new THREE.Color());
  private set: StateColors | null = null;
  private n = 0;

  constructor(private readonly ctx: ViewContext) {
    const quad = new THREE.PlaneGeometry(2, 2);
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setIndex(quad.getIndex());
    this.geo.setAttribute('iPos', this.pos);
    this.geo.setAttribute('iLook', this.look);
    this.geo.setAttribute('iKind', this.kind);
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      name: 'ev.stateMarks', vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { uView: { value: this.size }, uTime: { value: 0 }, uSafe: { value: 0 } },
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'fb.stateMarks';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 58; // under the health bars: a carrier's bar stays readable
    this.mesh.layers.set(LAYERS.FX);
    this.mesh.visible = false;
    ctx.root.add(this.mesh);
  }

  onEvent(e: SimEvent): void {
    if (e.type !== 'coreLost') return;
    const at = this.ctx.world.anchors.exits[e.exitId];
    this.lost.push({ t: 0, x: at?.x ?? e.x, y: (at?.y ?? e.y) + 3.2, z: at?.z ?? e.z });
  }

  private add(glyph: number, x: number, y: number, z: number, lift: number, half: number, alpha: number): void {
    if (this.n >= CAPACITY || alpha < 0.02) return;
    const i = this.n++, o = i * 4, c = this.colors[glyph];
    const p = this.pos.array as Float32Array, l = this.look.array as Float32Array, k = this.kind.array as Float32Array;
    p[o] = x; p[o + 1] = y; p[o + 2] = z; p[o + 3] = lift;
    l[o] = c.r; l[o + 1] = c.g; l[o + 2] = c.b; l[o + 3] = alpha;
    k[i * 2] = glyph; k[i * 2 + 1] = half;
  }

  private recolor(): void {
    const set = stateColors(this.ctx.settings), C = this.colors;
    if (set === this.set) return;
    this.set = set;
    this.mat.uniforms.uSafe.value = this.ctx.settings.colorblind ? 1 : 0;
    C[G.carried].set(set.core.carried);
    C[G.adrift].set(set.core.adrift);
    C[G.homeward].set(set.core.adrift);
    C[G.lost].set(this.ctx.settings.colorblind ? '#ffffff' : set.core.lost); // the cross has to be seen: the shape says it
    C[G.jammed].set(set.tower.jammed);
    C[G.hexed].set(set.tower.hexed);
    C[G.overclocked].set(set.tower.overclocked);
  }

  update(f: FrameInfo): void {
    const { engine, sim, query } = this.ctx, st = sim.state;
    this.recolor();
    this.n = 0;
    for (const t of st.towers) {
      const jam = t.state === 'jammed';
      if (!jam && !t.overclocked) continue;
      let glyph: number = G.overclocked;
      if (jam) {
        glyph = G.jammed;
        for (const z of st.zones) if (z.kind === 'hex' && z.towerId === t.id) { glyph = G.hexed; break; }
      }
      if (query.towers.anchor(t.id, 'fx_main', this.p)) this.p.y += glyph === G.hexed ? 3.4 : 1.5; // above the hex shell, clear of the sparks
      else this.p.set(t.x, t.y + 5, t.z);
      this.add(glyph, t.x, this.p.y, t.z, 24, 13, 1);
    }
    for (const c of st.cores) {
      if (c.state === 'home' || c.state === 'lost' || !query.actors.corePosition(c.id, this.p)) continue;
      const carried = c.state === 'carried', bob = carried ? 2.5 * Math.abs(Math.sin(f.time * 4 + c.id)) : 0;
      this.add(carried ? G.carried : c.state === 'dropped' ? G.adrift : G.homeward, this.p.x, this.p.y + 0.9, this.p.z, (carried ? 36 : 24) + bob, 15.5, 1);
    }
    for (let i = this.lost.length - 1; i >= 0; i--) {
      const l = this.lost[i];
      if ((l.t += f.gameDt) > LOST_HOLD) { this.lost.splice(i, 1); continue; }
      this.add(G.lost, l.x, l.y, l.z, 0, 18, Math.min(1, l.t * 6, (LOST_HOLD - l.t) * 2));
    }
    const n = this.n;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    engine.renderer.getDrawingBufferSize(this.size);
    this.mat.uniforms.uTime.value = engine.elapsed;
    this.pos.needsUpdate = this.look.needsUpdate = this.kind.needsUpdate = true;
  }

  resync(): void { this.lost.length = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
