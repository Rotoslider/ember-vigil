/**
 * Cascaded shadow maps for one key light, built on plain DirectionalLights so three's own shadow
 * renderer does the depth passes. The patched light chunk (globals.ts) treats the first N
 * directional lights as cascades of a single sun.
 *
 * RTS-specific fit: instead of slicing [near, far] we intersect the view frustum with the slab of
 * world heights where receivers live, so every cascade is spent on what the camera actually sees.
 * Each slice is wrapped in a rotation-invariant bounding sphere and snapped to shadow texels, so
 * panning and orbiting never shimmer; only zoom/tilt change the (quantised) fit.
 */
import * as THREE from 'three';
import { LAYERS } from '../core/engine';
import { G, setG } from './globals';

export const MAX_CASCADES = 4;

const _dir = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _c = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _ray = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

const quantUp = (v: number, base: number): number => Math.pow(base, Math.ceil(Math.log(v) / Math.log(base)));
const quantDown = (v: number, base: number): number => Math.pow(base, Math.floor(Math.log(v) / Math.log(base)));

export class CascadedShadows {
  /** lights[0] is the engine's public `sun`; the others carry no colour and only own a shadow map. */
  readonly lights: THREE.DirectionalLight[] = [];
  /** Receiver slab (world heights) used to fit the cascades. */
  minY = -8;
  maxY = 36;
  /** Hard cap on shadowed view distance. */
  maxDistance = 700;
  /** Fraction of each cascade used to cross-fade into the next. */
  fade = 0.12;
  /** Penumbra growth per metre of blocker distance (≈ 2·tan of the light's angular radius). */
  lightSize = 0.03;
  /** Largest penumbra width in metres. */
  maxPenumbra = 1.6;
  /** Extra light-space depth in front of each cascade for off-screen casters. */
  casterMargin = 140;
  strength = 1;
  /** Cascade split distances of the last update (view depth). */
  readonly splits: number[] = [0, 0, 0, 0, 0];
  readonly texelWorld: number[] = [0, 0, 0, 0];
  readonly depthRange: number[] = [1, 1, 1, 1];
  private count = 4;
  private mapSize = 2048;
  private blockerTaps = 10;
  private pcfTaps = 18;
  private ratio = 1.7;
  /** Light-space bounds (along _x / _y) of what each cascade must catch: tighter than its map, used to cull casters. */
  private readonly cull = Array.from({ length: MAX_CASCADES }, () => ({ minX: 0, maxX: 0, minY: 0, maxY: 0 }));
  private readonly axisX = new THREE.Vector3(1, 0, 0);
  private readonly axisY = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < MAX_CASCADES; i++) {
      const l = new THREE.DirectionalLight(0xffffff, i === 0 ? 3 : 0);
      l.name = i === 0 ? 'ev.sun' : `ev.sunCascade${i}`;
      l.castShadow = true;
      l.layers.enableAll();
      // an explicit mask (anything beyond layer 0) makes three use it instead of the main camera's
      const lm = l.shadow.camera.layers;
      lm.enableAll();
      lm.disable(LAYERS.FX);
      lm.disable(LAYERS.DISTORTION);
      lm.disable(LAYERS.DEBUG);
      l.shadow.camera.up.copy(UP);
      const shadow = l.shadow as THREE.DirectionalLightShadow & { _frustum: THREE.Frustum };
      const update = shadow.updateMatrices;
      const box = this.cull[i];
      shadow.updateMatrices = (light) => {
        update.call(shadow, light);
        const p = shadow._frustum.planes;
        p[0].normal.copy(this.axisX).negate(); p[0].constant = box.maxX;
        p[1].normal.copy(this.axisX); p[1].constant = -box.minX;
        p[2].normal.copy(this.axisY); p[2].constant = -box.minY;
        p[3].normal.copy(this.axisY).negate(); p[3].constant = box.maxY;
      };
      scene.add(l, l.target);
      this.lights.push(l);
    }
    this.configure(4, 2048, 10, 18, 1.7);
  }

  configure(cascades: number, mapSize: number, blockerTaps: number, pcfTaps: number, ratio: number): void {
    this.count = Math.min(MAX_CASCADES, Math.max(1, cascades));
    this.mapSize = mapSize;
    this.blockerTaps = blockerTaps;
    this.pcfTaps = pcfTaps;
    this.ratio = ratio;
    this.lights.forEach((l, i) => {
      l.visible = i < this.count;
      if (l.shadow.mapSize.x !== mapSize) {
        l.shadow.mapSize.set(mapSize, mapSize);
        // Never setSize(): a cascade that is not drawn keeps its map unused, but lit shaders still sample its depth
        // texture, which brings that texture alone back at the old size and leaves an incomplete framebuffer behind.
        this.dropMap(l);
      }
    });
  }

  /** three makes a new map, of the size the light asks for, the next time the cascade is drawn. */
  private dropMap(l: THREE.DirectionalLight): void {
    const map = l.shadow.map;
    if (!map) return;
    map.depthTexture?.dispose();
    map.dispose();
    l.shadow.map = null;
  }

  get cascadeCount(): number {
    return this.count;
  }
  /** Cascades drawn this frame. */
  active = 4;

  /** Visible receiver depth range → [near, far] view depths. */
  private fitDepthRange(camera: THREE.PerspectiveCamera): [number, number] {
    const e = camera.matrixWorld.elements;
    _right.set(e[0], e[1], e[2]);
    _up.set(e[4], e[5], e[6]);
    _fwd.set(-e[8], -e[9], -e[10]);
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const tx = ty * camera.aspect;
    const oy = e[13];
    let zn = Infinity;
    let zf = 0;
    for (let i = 0; i < 9; i++) {
      const sx = (i % 3) - 1;
      const sy = Math.floor(i / 3) - 1;
      // ray with unit view depth
      _ray.copy(_fwd).addScaledVector(_right, sx * tx).addScaledVector(_up, sy * ty);
      const dy = _ray.y;
      let t0: number;
      let t1: number;
      if (Math.abs(dy) < 1e-5) {
        if (oy < this.minY || oy > this.maxY) continue;
        t0 = camera.near;
        t1 = this.maxDistance;
      } else {
        const a = (this.maxY - oy) / dy;
        const b = (this.minY - oy) / dy;
        t0 = Math.min(a, b);
        t1 = Math.max(a, b);
        if (t1 <= camera.near) continue;
      }
      t0 = Math.max(t0, camera.near);
      t1 = Math.min(t1, this.maxDistance);
      if (t0 >= t1) continue;
      zn = Math.min(zn, t0);
      zf = Math.max(zf, t1);
    }
    if (!(zf > 0)) return [camera.near, 60];
    zn = Math.max(camera.near, quantDown(Math.max(zn, 0.5), 1.1) * 0.85);
    zf = Math.min(this.maxDistance, quantUp(zf, 1.1));
    if (zf < zn * 1.5) zf = zn * 1.5;
    return [zn, zf];
  }

  /**
   * Fit all cascades to the camera. `lightDir` points FROM the scene TO the light.
   * Writes cascade data into the shader globals and positions the lights.
   */
  update(camera: THREE.PerspectiveCamera, lightDir: THREE.Vector3): void {
    const [zn, zf] = this.fitDepthRange(camera);
    // Steep cameras see a shallow depth range, where a cascade more would cover almost the same ground at almost the
    // same resolution: draw only as many as the range is worth. The light count (and every program) stays the same.
    const n = Math.min(this.count, Math.max(1, Math.ceil(Math.log(zf / zn) / Math.log(this.ratio) - 0.05)));
    this.active = n;
    const lambda = 0.72;
    this.splits[0] = zn;
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const log = zn * Math.pow(zf / zn, f);
      const uni = zn + (zf - zn) * f;
      this.splits[i] = THREE.MathUtils.lerp(uni, log, lambda);
    }

    _dir.copy(lightDir).normalize();
    _x.crossVectors(UP, _dir).normalize();
    _y.crossVectors(_dir, _x);
    this.axisX.copy(_x);
    this.axisY.copy(_y);
    const e = camera.matrixWorld.elements;
    _fwd.set(-e[8], -e[9], -e[10]);
    const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const tx = ty * camera.aspect;
    _right.set(e[0], e[1], e[2]);
    _up.set(e[4], e[5], e[6]);
    const camX = _c.set(e[12], e[13], e[14]).dot(_x), camY = _c.dot(_y);
    const fX = _fwd.dot(_x), fY = _fwd.dot(_y);
    const sX = Math.abs(_right.dot(_x)) * tx + Math.abs(_up.dot(_x)) * ty, sY = Math.abs(_right.dot(_y)) * tx + Math.abs(_up.dot(_y)) * ty;
    const k2 = ty * ty * (1 + camera.aspect * camera.aspect);

    for (let i = 0; i < MAX_CASCADES; i++) {
      const l = this.lights[i];
      l.shadow.autoUpdate = i < n;
      if (i >= n) {
        setG(G.CASCADE0 + i, 1e9, 1e9, 1, 1);
        continue;
      }
      const a = i === 0 ? zn * 0.6 : this.splits[i] * (1 - this.fade) * 0.98;
      const b = this.splits[i + 1];
      // minimal sphere around the frustum slice [a, b], centred on the view axis
      let cz = 0.5 * (a + b) * (1 + k2);
      if (cz > b) cz = b;
      let r = Math.sqrt((b - cz) * (b - cz) + b * b * k2);
      r = quantUp(r, 1.07);
      const texel = (2 * r) / this.mapSize;
      const box = this.cull[i], pad = this.maxPenumbra + texel * 4 + 0.5;
      box.minX = camX + Math.min(a * (fX - sX), b * (fX - sX)) - pad;
      box.maxX = camX + Math.max(a * (fX + sX), b * (fX + sX)) + pad;
      box.minY = camY + Math.min(a * (fY - sY), b * (fY - sY)) - pad;
      box.maxY = camY + Math.max(a * (fY + sY), b * (fY + sY)) + pad;
      _c.set(e[12], e[13], e[14]).addScaledVector(_fwd, cz);
      // snap the centre to whole texels in light space
      const cx = _c.dot(_x);
      const cy = _c.dot(_y);
      _c.addScaledVector(_x, Math.round(cx / texel) * texel - cx);
      _c.addScaledVector(_y, Math.round(cy / texel) * texel - cy);

      const dist = r + this.casterMargin;
      const far = 2 * r + this.casterMargin;
      l.target.position.copy(_c);
      l.position.copy(_c).addScaledVector(_dir, dist);
      const sc = l.shadow.camera;
      if (sc.right !== r || sc.far !== far) {
        sc.left = -r;
        sc.right = r;
        sc.top = r;
        sc.bottom = -r;
        sc.near = 0.5;
        sc.far = far;
        sc.updateProjectionMatrix();
      }
      const range = far - 0.5;
      // constant + texel-proportional bias in light-space depth; normal offset in world units
      l.shadow.bias = -(0.02 + texel * 1.2) / range;
      l.shadow.normalBias = texel * 1.6 + 0.01;
      this.texelWorld[i] = texel;
      this.depthRange[i] = range;
      setG(G.CASCADE0 + i, this.splits[i], b, texel, range);
    }
    setG(G.CSM, this.count, this.fade, this.lightSize, this.maxPenumbra);
    setG(G.SHADOW_Q, this.blockerTaps, this.pcfTaps, 1.25, this.strength);
  }

  dispose(): void {
    for (const l of this.lights) {
      this.dropMap(l);
      l.removeFromParent();
      l.target.removeFromParent();
    }
  }
}
