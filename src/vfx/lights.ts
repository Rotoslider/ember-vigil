/**
 * Budgeted flash lights: up to 64 virtual lights (flashes + persistent flickering loop lights);
 * each frame the strongest N are mapped onto a fixed pool of real THREE.PointLights (no shadows,
 * always present in the scene so materials never recompile). The top 4 also light the smoke.
 */
import * as THREE from 'three';

const VIRTUAL = 64;

export class LightPool {
  readonly lights: THREE.PointLight[] = [];
  private x = new Float32Array(VIRTUAL);
  private y = new Float32Array(VIRTUAL);
  private z = new Float32Array(VIRTUAL);
  private r = new Float32Array(VIRTUAL);
  private g = new Float32Array(VIRTUAL);
  private b = new Float32Array(VIRTUAL);
  private intensity = new Float32Array(VIRTUAL);
  private radius = new Float32Array(VIRTUAL);
  private life = new Float32Array(VIRTUAL); // <= 0: persistent
  private age = new Float32Array(VIRTUAL);
  private flicker = new Float32Array(VIRTUAL);
  private state = new Uint8Array(VIRTUAL); // 0 free, 1 flash, 2 persistent, 3 released
  private cur = new Float32Array(VIRTUAL);
  private order = new Int32Array(VIRTUAL);

  constructor(private scene: THREE.Scene, readonly budget: number, private flashPos: THREE.Vector4[], private flashCol: THREE.Vector3[]) {
    for (let i = 0; i < budget; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 2);
      l.castShadow = false;
      l.visible = true;
      scene.add(l);
      this.lights.push(l);
    }
  }

  private alloc(): number {
    let weakest = -1, wv = Infinity;
    for (let i = 0; i < VIRTUAL; i++) {
      if (this.state[i] === 0) return i;
      if (this.state[i] !== 2 && this.cur[i] < wv) { wv = this.cur[i]; weakest = i; }
    }
    return weakest;
  }

  /** One-shot flash that decays over `life` seconds. */
  flash(x: number, y: number, z: number, r: number, g: number, b: number, intensity: number, radius: number, life: number): void {
    const i = this.alloc();
    if (i < 0) return;
    this.state[i] = 1;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.r[i] = r; this.g[i] = g; this.b[i] = b;
    this.intensity[i] = intensity; this.radius[i] = radius; this.life[i] = life; this.age[i] = 0; this.flicker[i] = 0;
    this.cur[i] = intensity;
  }

  /** Persistent (looping) light; returns an id for move()/setIntensity()/release(). */
  attach(x: number, y: number, z: number, r: number, g: number, b: number, intensity: number, radius: number, flicker: number): number {
    const i = this.alloc();
    if (i < 0) return -1;
    this.state[i] = 2;
    this.x[i] = x; this.y[i] = y; this.z[i] = z; this.r[i] = r; this.g[i] = g; this.b[i] = b;
    this.intensity[i] = intensity; this.radius[i] = radius; this.life[i] = 0; this.age[i] = 0; this.flicker[i] = flicker;
    this.cur[i] = 0;
    return i;
  }
  move(i: number, x: number, y: number, z: number): void { if (i >= 0) { this.x[i] = x; this.y[i] = y; this.z[i] = z; } }
  setIntensity(i: number, v: number): void { if (i >= 0) this.intensity[i] = v; }
  release(i: number): void {
    if (i < 0 || this.state[i] !== 2) return;
    // fade out as a short flash, also while the game is paused
    this.state[i] = 3; this.life[i] = 0.25; this.age[i] = 0; this.intensity[i] = this.cur[i];
  }

  /** `real`: seconds that also pass while the game is paused (dt 0). */
  update(dt: number, time: number, real = 0): void {
    let n = 0;
    for (let i = 0; i < VIRTUAL; i++) {
      const st = this.state[i];
      if (st === 0) continue;
      this.age[i] += st === 3 && dt === 0 ? real : dt;
      if (st !== 2) {
        const k = 1 - this.age[i] / this.life[i];
        if (k <= 0) { this.state[i] = 0; this.cur[i] = 0; continue; }
        this.cur[i] = this.intensity[i] * k * k;
      } else {
        const f = this.flicker[i];
        const fl = 1 - f + f * (0.5 + 0.5 * Math.sin(time * 31 + i * 7.1) * Math.sin(time * 17.3 + i * 3.3));
        this.cur[i] = this.intensity[i] * fl * Math.min(1, this.age[i] * 8);
      }
      // insertion sort into order[] by current intensity (descending)
      let j = n++;
      while (j > 0 && this.cur[this.order[j - 1]] < this.cur[i]) { this.order[j] = this.order[j - 1]; j--; }
      this.order[j] = i;
    }
    for (let k = 0; k < this.budget; k++) {
      const l = this.lights[k];
      if (k < n) {
        const i = this.order[k];
        l.position.set(this.x[i], this.y[i], this.z[i]);
        l.color.setRGB(this.r[i], this.g[i], this.b[i]);
        l.intensity = this.cur[i];
        l.distance = this.radius[i];
      } else if (l.intensity !== 0) l.intensity = 0;
    }
    for (let k = 0; k < 4; k++) {
      if (k < n) {
        const i = this.order[k];
        this.flashPos[k].set(this.x[i], this.y[i], this.z[i], this.radius[i]);
        const s = this.cur[i] * 0.02;
        this.flashCol[k].set(this.r[i] * s, this.g[i] * s, this.b[i] * s);
      } else this.flashCol[k].set(0, 0, 0);
    }
  }

  clear(): void {
    this.state.fill(0);
    this.cur.fill(0);
    for (const l of this.lights) l.intensity = 0;
    for (let k = 0; k < 4; k++) this.flashCol[k].set(0, 0, 0);
  }
  dispose(): void {
    for (const l of this.lights) { this.scene.remove(l); l.dispose(); }
  }
}
