/**
 * Light pools on the ground, one instanced draw for the whole field:
 *  - a soft magenta glow under every enemy, so the swarm reads as a moving stream of light from the overview and each
 *    unit is cut out from the dark deck up close;
 *  - a ring in the signature colour under every tower, so tower kinds can be told apart at the default zoom.
 */
import * as THREE from 'three';
import { LAYERS } from '../../core/engine';
import { clamp } from '../../core/util';
import { TOWERS } from '../../data';
import type { FrameInfo, ViewContext } from '../types';
import type { FeedbackPart } from './shared';

const CAPACITY = 640;
/** Peak radiance of the pool and its size relative to the unit's radius. */
const STRENGTH = 0.2;
const SPREAD = 2.0;
/** Tower ring: radius (m) and radiance while working / while building, upgrading or jammed. */
const TOWER_RADIUS = 2.9;
const TOWER_ON = 0.55, TOWER_OFF = 0.18;
const GROUND = new THREE.Color(1.0, 0.1, 0.62);
const AIR = new THREE.Color(0.62, 0.2, 1.0);
const ELITE = new THREE.Color(1.0, 0.4, 0.06);

const VERT = /* glsl */ `
attribute vec4 iPos;   // centre, radius
attribute vec4 iTint;  // colour × strength
varying vec2 vUv; varying vec4 vTint;
void main() {
  vUv = position.xz * 2.0; vTint = iTint;
  gl_Position = projectionMatrix * viewMatrix * vec4(iPos.xyz + vec3(position.x, 0.0, position.z) * iPos.w * 2.0, 1.0);
}`;
const FRAG = /* glsl */ `
varying vec2 vUv; varying vec4 vTint;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float pool = pow(1.0 - r, 1.5);
  float w = (r - 0.62) / 0.07;
  gl_FragColor = vec4(vTint.rgb * (pool + 0.3 * exp(-w * w)) * vTint.a, 0.0);
}`;

export class EnemyGlow implements FeedbackPart {
  private readonly pos = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly tint = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4).setUsage(THREE.DynamicDrawUsage);
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly mat: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly signature = new Map<string, THREE.Color>();

  constructor(private readonly ctx: ViewContext) {
    for (const [kind, def] of Object.entries(TOWERS)) this.signature.set(kind, new THREE.Color(def.color));
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.geo.setAttribute('position', quad.getAttribute('position'));
    this.geo.setIndex(quad.getIndex());
    this.geo.setAttribute('iPos', this.pos);
    this.geo.setAttribute('iTint', this.tint);
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      name: 'ev.enemyGlow', vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'fb.enemyGlow';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 3;
    this.mesh.layers.set(LAYERS.FX);
    this.mesh.visible = false;
    ctx.engine.scene.add(this.mesh);
  }

  update(frame: FrameInfo): void {
    const { engine, sim, world } = this.ctx;
    const p = this.pos.array as Float32Array, c = this.tint.array as Float32Array;
    // pools grow a little with the camera distance: from the overview a small unit is only a few pixels wide
    const zoom = clamp(engine.camera.position.distanceTo(engine.cameraRig.target) / 70, 0.85, 1.7);
    const a = frame.alpha;
    let n = 0;
    for (const t of sim.state.towers) {
      if (n >= CAPACITY) break;
      const o = n++ * 4, k = this.signature.get(t.kind) ?? GROUND;
      p[o] = t.x; p[o + 1] = world.heightAt(t.x, t.z) + 0.09; p[o + 2] = t.z; p[o + 3] = TOWER_RADIUS;
      c[o] = k.r; c[o + 1] = k.g; c[o + 2] = k.b;
      c[o + 3] = t.state === 'active' ? TOWER_ON : TOWER_OFF;
    }
    for (const e of sim.state.enemies) {
      if (n >= CAPACITY) break;
      if (e.hp <= 0 || !e.visible || e.cloaked || e.burrowed) continue;
      const x = e.px + (e.x - e.px) * a, y = e.py + (e.y - e.py) * a, z = e.pz + (e.z - e.pz) * a;
      const o = n++ * 4;
      p[o] = x;
      p[o + 1] = e.flying ? Math.max(world.heightAt(x, z), y - 12) + 0.07 : y + 0.07;
      p[o + 2] = z;
      p[o + 3] = e.radius * SPREAD * zoom;
      const k = e.elite ? ELITE : e.flying ? AIR : GROUND;
      c[o] = k.r; c[o + 1] = k.g; c[o + 2] = k.b;
      c[o + 3] = STRENGTH * (0.85 + 0.15 * Math.sin(frame.time * 3 + e.id));
    }
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.pos.clearUpdateRanges(); this.pos.addUpdateRange(0, n * 4); this.pos.needsUpdate = true;
      this.tint.clearUpdateRanges(); this.tint.addUpdateRange(0, n * 4); this.tint.needsUpdate = true;
    }
  }

  resync(): void { this.geo.instanceCount = 0; this.mesh.visible = false; }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
