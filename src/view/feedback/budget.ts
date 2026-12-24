/** Rate limits that keep effect spam bounded no matter how fast the game runs. */
import { clamp } from '../../core/util';

/** Token bucket refilled in REAL time, so 4× speed produces denser battles, not 4× the particles. */
export class Budget {
  private tokens: number;
  constructor(private readonly perSecond: number, private readonly burst: number) {
    this.tokens = burst;
  }
  update(dt: number): void {
    this.tokens = Math.min(this.burst, this.tokens + dt * this.perSecond);
  }
  take(cost = 1): boolean {
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
  /** 0 (spent) .. 1 (full). */
  get level(): number {
    return clamp(this.tokens / this.burst, 0, 1);
  }
}

/** Per-key minimum spacing (real seconds). Old keys are swept so ids of dead units do not pile up. */
export class Cooldowns {
  private readonly until = new Map<number, number>();
  private now = 0;
  private sweepIn = 5;
  update(dt: number): void {
    this.now += dt;
    if ((this.sweepIn -= dt) > 0) return;
    this.sweepIn = 5;
    for (const [k, t] of this.until) if (t <= this.now) this.until.delete(k);
  }
  /** True (and starts the cooldown) when the key is free. */
  take(key: number, seconds: number): boolean {
    const t = this.until.get(key);
    if (t !== undefined && t > this.now) return false;
    this.until.set(key, this.now + seconds);
    return true;
  }
  clear(): void {
    this.until.clear();
  }
}

/** Impact effect scale for a damage amount: logarithmic, so a rail slug reads big without filling the screen. */
export function impactScale(damage: number): number {
  return clamp(0.55 + 0.32 * Math.log10(1 + Math.max(0, damage)), 0.55, 1.9);
}
