/** Small helpers and constants shared by the feedback parts. */
import * as THREE from 'three';
import type { SimEvent } from '../../sim';
import type { FrameInfo, ViewContext } from '../types';

export interface FeedbackPart {
  onEvent?(e: SimEvent, frame: FrameInfo): void;
  update(frame: FrameInfo): void;
  resync(): void;
  dispose(): void;
}

export const COLOR = {
  cyan: '#4fe3ff',
  amber: '#ffb347',
  gold: '#ffd27a',
  green: '#6dffb0',
  red: '#ff3b4e',
  magenta: '#ff4fd8',
  violet: '#a070ff',
  jam: '#c07bff',
  dust: '#c8b090',
} as const;

/** Things on screen (with margin) deserve particles; the rest only needs sound. */
export class ViewCull {
  private readonly frustum = new THREE.Frustum();
  private readonly m = new THREE.Matrix4();
  private readonly s = new THREE.Sphere();
  constructor(private readonly ctx: ViewContext) {}
  update(): void {
    const cam = this.ctx.engine.camera;
    this.m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m, cam.coordinateSystem, cam.reversedDepth);
  }
  visible(x: number, y: number, z: number, radius = 4): boolean {
    this.s.center.set(x, y, z);
    this.s.radius = radius;
    return this.frustum.intersectsSphere(this.s);
  }
}

/** Camera shake falls off with the distance between the event and what the player is looking at. */
export function shakeAt(ctx: ViewContext, x: number, z: number, amount: number): void {
  const t = ctx.engine.cameraRig.target;
  const zoom = ctx.engine.camera.position.distanceTo(t);
  const reach = 22 + zoom * 0.7;
  const d = Math.hypot(x - t.x, z - t.z);
  const k = 1 - Math.min(1, d / (reach * 1.6));
  const a = amount * k * k; // the rig applies Settings.cameraShake itself
  if (a > 0.004) ctx.engine.cameraRig.shake(a);
}

/** Deferred one-shots (staggered beats of victory, thunder after a flash…), in the seconds that update() is given. */
export class Schedule {
  private readonly items: { t: number; fn: () => void }[] = [];
  after(seconds: number, fn: () => void): void {
    this.items.push({ t: seconds, fn });
  }
  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if ((it.t -= dt) > 0) continue;
      this.items.splice(i, 1);
      it.fn();
    }
  }
  clear(): void {
    this.items.length = 0;
  }
}
