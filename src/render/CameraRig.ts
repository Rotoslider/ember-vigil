/**
 * RTS camera rig: orbit-style camera around a ground target.
 *  - WASD / arrows pan, Q / E rotate, wheel zooms toward the cursor, MMB drag pans (grab),
 *    RMB drag rotates/tilts, optional edge pan.
 *  - Pitch eases flatter as you zoom in (hero angles up close, map overview far out).
 *  - focus() glides, shake() is trauma-based (smooth noise, rotational), orbit() for cinematics.
 */
import * as THREE from 'three';
import type { CameraRigApi } from '../core/engine';
import type { Vec3 } from '../core/types';
import { clamp, damp, lerp, smoothstep } from '../core/util';

const DEG = Math.PI / 180;

export interface CameraRigOptions {
  minDistance?: number;
  maxDistance?: number;
  /** Pitch (deg above the horizon) at min / max zoom distance. */
  pitchNearDeg?: number;
  pitchFarDeg?: number;
}

export interface CameraRigState {
  x: number;
  y: number;
  z: number;
  distance: number;
  yawDeg: number;
  pitchDeg: number;
}

/** Smooth pseudo-noise in [-1, 1] for shake. */
function wobble(t: number, seed: number): number {
  return (Math.sin(t * 13.1 + seed * 1.7) + Math.sin(t * 22.7 + seed * 4.1) * 0.6 + Math.sin(t * 37.3 + seed * 9.3) * 0.3) / 1.9;
}

export class RtsCameraRig implements CameraRigApi {
  readonly target = new THREE.Vector3();
  /** Multiplier on all shake (Settings.cameraShake). */
  shakeScale = 1;
  /** Optional terrain follower: the target's height eases to this. */
  heightAt: ((x: number, z: number) => number) | null = null;
  /** Distance from the camera to the target (smoothed). */
  distance = 70;

  private goal = new THREE.Vector3();
  private yaw = Math.PI * 0.25;
  private goalYaw = Math.PI * 0.25;
  private goalDist = 70;
  private pitch = 55 * DEG;
  private pitchOffset = 0;
  private bounds = { minX: -1e4, minZ: -1e4, maxX: 1e4, maxZ: 1e4 };
  private enabled = true;
  private edgePan = false;
  private trauma = 0;
  private shakeT = 0;
  private follow = 12;
  private keys = new Set<string>();
  private drag: { button: number; x: number; y: number; id: number } | null = null;
  private pointer = { x: 0, y: 0, inside: false };
  private orbiting: { speed: number } | null = null;
  private opts: Required<CameraRigOptions>;
  private unlisten: Array<() => void> = [];
  private ray = new THREE.Ray();
  private tmp = new THREE.Vector3();
  private ndc = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera, private dom: HTMLElement, opts: CameraRigOptions = {}) {
    this.opts = { minDistance: opts.minDistance ?? 9, maxDistance: opts.maxDistance ?? 260, pitchNearDeg: opts.pitchNearDeg ?? 34, pitchFarDeg: opts.pitchFarDeg ?? 62 };
    this.pitchOffset = 55 * DEG - this.basePitch(this.goalDist);
    const on = <K extends keyof GlobalEventHandlersEventMap>(el: HTMLElement | Window, type: K, fn: (e: GlobalEventHandlersEventMap[K]) => void, o?: AddEventListenerOptions): void => {
      el.addEventListener(type, fn as EventListener, o);
      this.unlisten.push(() => el.removeEventListener(type, fn as EventListener, o));
    };
    on(dom, 'wheel', (e) => this.onWheel(e), { passive: false });
    on(dom, 'pointerdown', (e) => {
      if (!this.enabled || this.orbiting || (e.button !== 1 && e.button !== 2)) return;
      e.preventDefault();
      this.drag = { button: e.button, x: e.clientX, y: e.clientY, id: e.pointerId };
      try {
        dom.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic events */
      }
      this.follow = 14;
    });
    on(window, 'pointerup', (e) => {
      if (this.drag && e.pointerId === this.drag.id) this.drag = null;
    });
    on(window, 'pointermove', (e) => this.onMove(e));
    on(dom, 'pointerleave', () => (this.pointer.inside = false));
    on(dom, 'pointerenter', () => (this.pointer.inside = true));
    on(dom, 'contextmenu', (e) => e.preventDefault());
    on(window, 'keydown', (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      this.keys.add(e.code);
    });
    on(window, 'keyup', (e) => this.keys.delete(e.code));
    on(window, 'blur', () => {
      this.keys.clear();
      this.drag = null;
    });
    this.apply(0);
  }

  // ─────────────────────────────────────────────── contract
  setBounds(minX: number, minZ: number, maxX: number, maxZ: number): void {
    this.bounds = { minX, minZ, maxX, maxZ };
  }

  focus(pos: Vec3, opts?: { distance?: number; yawDeg?: number; pitchDeg?: number; immediate?: boolean }): void {
    this.goal.set(pos.x, pos.y, pos.z);
    if (opts?.distance !== undefined && opts.distance > 0) this.goalDist = clamp(opts.distance, 1, 4000);
    if (opts?.yawDeg !== undefined) this.goalYaw = this.nearestYaw(opts.yawDeg * DEG);
    if (opts?.pitchDeg !== undefined) this.pitchOffset = opts.pitchDeg * DEG - this.basePitch(this.goalDist);
    this.follow = 3.2; // cinematic glide until the player takes over
    if (opts?.immediate) {
      this.target.copy(this.goal);
      this.distance = this.goalDist;
      this.yaw = this.goalYaw;
      this.pitch = this.goalPitch();
      this.apply(0);
    }
  }

  shake(amount: number): void {
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) {
      this.keys.clear();
      this.drag = null;
    }
  }

  orbit(center: Vec3, opts?: { distance?: number; pitchDeg?: number; speedDegPerSec?: number }): () => void {
    this.goal.set(center.x, center.y, center.z);
    if (opts?.distance !== undefined && opts.distance > 0) this.goalDist = opts.distance;
    if (opts?.pitchDeg !== undefined) this.pitchOffset = opts.pitchDeg * DEG - this.basePitch(this.goalDist);
    const o = { speed: (opts?.speedDegPerSec ?? 6) * DEG };
    this.orbiting = o;
    this.follow = 2.6;
    return () => {
      if (this.orbiting === o) this.orbiting = null;
    };
  }

  update(dt: number): void {
    if (this.orbiting) {
      this.goalYaw += this.orbiting.speed * dt;
    } else if (this.enabled) {
      let mx = 0, mz = 0;
      const k = this.keys;
      if (k.has('KeyW') || k.has('ArrowUp')) mz -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) mz += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
      if (this.edgePan && this.pointer.inside && !this.drag) {
        const r = this.dom.getBoundingClientRect();
        const m = 14;
        if (this.pointer.x < r.left + m) mx -= 1;
        else if (this.pointer.x > r.right - m) mx += 1;
        if (this.pointer.y < r.top + m) mz -= 1;
        else if (this.pointer.y > r.bottom - m) mz += 1;
      }
      if (mx !== 0 || mz !== 0) {
        const len = Math.hypot(mx, mz);
        const sp = (this.goalDist * 0.95 + 6) * dt * (k.has('ShiftLeft') || k.has('ShiftRight') ? 2 : 1);
        const s = Math.sin(this.goalYaw), c = Math.cos(this.goalYaw);
        this.goal.x += ((mx * c + mz * s) / len) * sp;
        this.goal.z += ((-mx * s + mz * c) / len) * sp;
        this.follow = 12;
      }
      if (k.has('KeyQ')) this.goalYaw += dt * 1.5;
      if (k.has('KeyE')) this.goalYaw -= dt * 1.5;
      if (k.has('Equal') || k.has('NumpadAdd')) this.goalDist *= Math.exp(-dt * 1.4);
      if (k.has('Minus') || k.has('NumpadSubtract')) this.goalDist *= Math.exp(dt * 1.4);
    }
    this.goalDist = clamp(this.goalDist, this.orbiting ? 1 : this.opts.minDistance, Math.max(this.opts.maxDistance, this.orbiting ? 4000 : 0));
    this.goal.x = clamp(this.goal.x, this.bounds.minX, this.bounds.maxX);
    this.goal.z = clamp(this.goal.z, this.bounds.minZ, this.bounds.maxZ);
    if (this.heightAt) this.goal.y = damp(this.goal.y, this.heightAt(this.goal.x, this.goal.z), 6, dt);

    const f = this.follow;
    this.target.x = damp(this.target.x, this.goal.x, f, dt);
    this.target.y = damp(this.target.y, this.goal.y, f, dt);
    this.target.z = damp(this.target.z, this.goal.z, f, dt);
    this.distance = damp(this.distance, this.goalDist, Math.min(f, 9), dt);
    this.yaw = damp(this.yaw, this.goalYaw, Math.min(f * 1.2, 14), dt);
    this.pitch = damp(this.pitch, this.goalPitch(), Math.min(f, 8), dt);
    // drift back to a snappy follow once a glide has mostly arrived
    if (this.follow < 12 && !this.orbiting && this.target.distanceToSquared(this.goal) < 0.01) this.follow = 12;
    this.apply(dt);
  }

  // ─────────────────────────────────────────────── extras
  setEdgePan(on: boolean): void {
    this.edgePan = on;
  }
  getState(): CameraRigState {
    return { x: this.target.x, y: this.target.y, z: this.target.z, distance: this.distance, yawDeg: this.yaw / DEG, pitchDeg: this.pitch / DEG };
  }
  dispose(): void {
    for (const u of this.unlisten) u();
    this.unlisten.length = 0;
  }

  // ─────────────────────────────────────────────── internals
  private basePitch(dist: number): number {
    const { minDistance, maxDistance, pitchNearDeg, pitchFarDeg } = this.opts;
    const t = smoothstep(0, 1, Math.log(Math.max(dist, minDistance) / minDistance) / Math.log(Math.max(maxDistance * 0.45, minDistance * 2) / minDistance));
    return lerp(pitchNearDeg, pitchFarDeg, t) * DEG;
  }
  private goalPitch(): number {
    return clamp(this.basePitch(this.goalDist) + this.pitchOffset, 4 * DEG, 88 * DEG);
  }
  private nearestYaw(yaw: number): number {
    const twoPi = Math.PI * 2;
    return this.goalYaw + ((((yaw - this.goalYaw) % twoPi) + twoPi * 1.5) % twoPi) - Math.PI;
  }

  private onWheel(e: WheelEvent): void {
    if (!this.enabled || this.orbiting) return;
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const factor = Math.exp(clamp(e.deltaY * unit, -300, 300) * 0.0013);
    const before = this.goalDist;
    const after = clamp(before * factor, this.opts.minDistance, this.opts.maxDistance);
    if (after === before) return;
    // keep the ground point under the cursor fixed
    const p = this.groundUnderPointer(e.clientX, e.clientY);
    if (p) {
      const k = after / before;
      this.goal.x = p.x + (this.goal.x - p.x) * k;
      this.goal.z = p.z + (this.goal.z - p.z) * k;
    }
    this.goalDist = after;
    this.follow = 12;
  }

  private onMove(e: PointerEvent): void {
    this.pointer.x = e.clientX;
    this.pointer.y = e.clientY;
    const d = this.drag;
    if (!d || !this.enabled || this.orbiting) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    if (d.button === 2) {
      this.goalYaw -= dx * 0.0052;
      const p = clamp(this.goalPitch() + dy * 0.0042, 12 * DEG, 86 * DEG);
      this.pitchOffset = p - this.basePitch(this.goalDist);
    } else {
      // grab-pan: world units per pixel at the target, ground-projected
      const h = this.dom.clientHeight || 1;
      const s = (2 * this.distance * Math.tan(this.camera.fov * 0.5 * DEG)) / h;
      const sn = Math.sin(this.goalYaw), cs = Math.cos(this.goalYaw);
      const fwd = (dy * s) / Math.max(Math.sin(this.pitch), 0.25);
      const right = dx * s;
      this.goal.x -= right * cs + fwd * sn;
      this.goal.z -= -right * sn + fwd * cs;
    }
    this.follow = 16;
  }

  private groundUnderPointer(clientX: number, clientY: number): THREE.Vector3 | null {
    const r = this.dom.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -(((clientY - r.top) / r.height) * 2 - 1), 0.5);
    this.ndc.unproject(this.camera);
    this.ray.origin.copy(this.camera.position);
    this.ray.direction.copy(this.ndc).sub(this.camera.position).normalize();
    if (this.ray.direction.y > -0.02) return null;
    const t = (this.target.y - this.ray.origin.y) / this.ray.direction.y;
    if (t <= 0 || t > 5000) return null;
    return this.tmp.copy(this.ray.origin).addScaledVector(this.ray.direction, t);
  }

  private apply(dt: number): void {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cam = this.camera;
    cam.position.set(this.target.x + Math.sin(this.yaw) * cp * this.distance, this.target.y + sp * this.distance, this.target.z + Math.cos(this.yaw) * cp * this.distance);
    cam.lookAt(this.target);
    if (this.trauma > 0) {
      this.shakeT += dt;
      const s = this.trauma * this.trauma * this.shakeScale;
      const t = this.shakeT;
      const ang = 0.02 * s;
      cam.rotateX(wobble(t, 1) * ang);
      cam.rotateY(wobble(t, 2) * ang);
      cam.rotateZ(wobble(t, 3) * ang * 0.7);
      const pos = 0.012 * this.distance * s;
      cam.position.x += wobble(t, 4) * pos;
      cam.position.y += wobble(t, 5) * pos * 0.6;
      cam.position.z += wobble(t, 6) * pos;
      this.trauma = Math.max(0, this.trauma - dt * 1.35);
    }
    cam.updateMatrixWorld();
  }
}
