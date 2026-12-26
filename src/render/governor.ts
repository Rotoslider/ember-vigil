/**
 * "Hold frame rate": lowers the internal resolution a little when the graphics card cannot keep up, and gives it back
 * when there is room again. Pure arithmetic on measured times (no WebGL), so the whole behaviour is in governor.test.ts.
 *
 * - One second over budget takes a step of 4%, three seconds with clear headroom give one back; never below `floor`.
 * - It has to be worth it. When four steps (15%) did not make frames at least 7% shorter, the resolution comes back and stays for
 *   a minute, longer each time: the processor is the slow part, the display refreshes at 30 or 50 Hz, or the driver answered
 *   the smaller load with a lower clock (NVIDIA's adaptive power mode does, see NOTES.md). With a GPU timer the processor and the
 *   display are recognised at once.
 * - The way back asks whether the larger picture would still fit into the frame, not whether the card is idle: a driver that
 *   lowers the clock with the load shows 13 ms at any size, and the picture would stay small for good.
 * - A size that did not hold is not tried again for a while, and for longer each time: no pumping up and down.
 * - Nothing changes while the game is paused or in the first seconds after the loop starts (`settle`).
 */
export interface GovernorConfig {
  /** Smallest scale, a factor on top of the player's own resolution setting. */
  floor: number;
  /** One change, as a factor. */
  step: number;
  /** Frame interval (ms) that counts as a missed frame rate: a little over 1/60 s. */
  slowFrame: number;
  /** GPU time (ms) that is too much in any case, and the least that can be blamed for slow frames. */
  gpuOver: number;
  gpuBusy: number;
  /** The larger picture may cost this much GPU time (ms) and still be worth a try, while frames arrive in time. */
  gpuRoom: number;
  /** Seconds over budget before a step down; seconds of headroom before a step up; seconds without changes after a start. */
  downAfter: number;
  upAfter: number;
  settle: number;
  /** After this many steps in a row frames must have become shorter by `gain`, or the resolution comes back. */
  trial: number;
  gain: number;
}

export const GOVERNOR: GovernorConfig = { floor: 0.7, step: 0.96, slowFrame: 17.6, gpuOver: 15.5, gpuBusy: 10.5, gpuRoom: 14.5, downAfter: 1, upAfter: 3, settle: 6, trial: 4, gain: 0.07 };

/** Longest frame that is a measurement; anything above is a hidden tab, a load or a breakpoint. */
const GAP_MS = 250;
/** Unless this many of them come one after the other: then the computer is that slow, and there is nothing to govern. */
const BLIND = 3;
/** Seconds without a frame over budget before the governor counts as idle: a card on the edge is over and under by turns. */
const CALM = 3;
const MAX_WAIT = 60;
/** Rest after steps that did not help, first and longest; the way back takes a step every BACK seconds. */
const REST = 60, MAX_REST = 600, BACK = 0.5;

export class FrameGovernor {
  /** Current factor on the render resolution, floor–1. */
  scale = 1;
  private quiet: number;
  private over = 0;
  private under = 0;
  private avg = 0;
  /** Frame time before the first of a run of steps, and how many there were. */
  private before = 0;
  private tries = 0;
  /** Seconds to rest after steps that did not help, and how long the next rest will be. */
  private rest = 0;
  private nextRest = REST;
  /** Seconds of headroom wanted before the next step up: doubles when a step up did not hold. */
  private wait: number;
  private sinceUp = Infinity;
  /** Seconds since a frame was over budget, by the rule in `frame`. */
  private calm = Infinity;
  /** Frames in a row that were too long to be measurements. */
  private blind = 0;

  constructor(readonly cfg: GovernorConfig = GOVERNOR) {
    this.quiet = cfg.settle;
    this.wait = cfg.upAfter;
  }

  /** The loop (re)starts, a mission begins: hold still for a moment and measure afresh. */
  settle(seconds = this.cfg.settle): void {
    this.quiet = Math.max(this.quiet, seconds);
    this.forget();
  }

  /** Nothing more to give: at the smallest scale, or every frame takes so long that none is a measurement. */
  get spent(): boolean { return this.scale <= this.cfg.floor + 1e-6 || this.blind >= BLIND; }

  /**
   * Still at work on the frame rate: waiting out the first seconds, or over budget with resolution left to give. False while frames
   * arrive in time, when spent, during a rest after steps that did not help, and when a GPU timer shows that the card is not the slow part.
   */
  get busy(): boolean { return !this.spent && (this.quiet > 0 || (this.calm < CALM && this.rest <= 0)); }

  reset(): void {
    this.scale = 1;
    this.calm = Infinity;
    this.blind = 0;
    this.rest = 0;
    this.nextRest = REST;
    this.wait = this.cfg.upAfter;
    this.sinceUp = Infinity;
    this.tries = 0;
    this.settle();
  }

  /** One frame: its interval and the GPU time (−1 = no timer). Returns the scale to draw with. */
  frame(intervalMs: number, gpuMs: number, frozen = false): number {
    const c = this.cfg;
    if (frozen || !(intervalMs > 0) || intervalMs > GAP_MS) {
      this.blind = !frozen && intervalMs > GAP_MS ? this.blind + 1 : 0;
      this.forget();
      return this.scale;
    }
    this.blind = 0;
    const dt = intervalMs / 1000;
    if (this.quiet > 0) { this.quiet -= dt; return this.scale; }
    this.sinceUp += dt;
    if (this.rest > 0) {
      this.rest -= dt;
      if (this.scale < 1 && (this.under += dt) >= BACK) this.change(this.scale / c.step);
      return this.scale;
    }
    this.avg = this.avg === 0 ? intervalMs : this.avg + (intervalMs - this.avg) * Math.min(1, dt * 3);

    const timed = gpuMs >= 0;
    const slow = timed ? gpuMs > c.gpuOver || (this.avg > c.slowFrame && gpuMs > c.gpuBusy) : this.avg > c.slowFrame;
    // room for one step up: what the larger picture would cost, not what this one does
    const room = this.avg <= c.slowFrame && (!timed || gpuMs / (c.step * c.step) < c.gpuRoom);
    this.calm = slow ? 0 : this.calm + dt;
    this.over = slow ? this.over + dt : 0;
    this.under = room ? this.under + dt : 0;

    if (this.over >= c.downAfter && this.scale > c.floor) {
      if (this.tries === 0) this.before = this.avg;
      if (this.tries >= c.trial && this.avg > this.before * (1 - c.gain)) {
        this.tries = 0;
        this.rest = this.nextRest;
        this.nextRest = Math.min(MAX_REST, this.nextRest * 2);
        this.forget();
        return this.scale;
      }
      if (this.sinceUp < this.wait + 5) this.wait = Math.min(MAX_WAIT, this.wait * 2);
      this.tries++;
      this.sinceUp = Infinity;
      this.change(this.scale * c.step);
    } else if (this.under >= this.wait && this.scale < 1) {
      if (this.sinceUp < Infinity) this.wait = Math.max(c.upAfter, this.wait / 2); // the last step up held
      this.sinceUp = 0;
      this.tries = 0;
      this.change(this.scale / c.step);
    }
    if (room) this.tries = 0;
    return this.scale;
  }

  private change(to: number): void {
    this.scale = to > 0.995 ? 1 : Math.max(this.cfg.floor, to);
    this.forget();
  }
  /** Start measuring again: times from before a change or a pause say nothing about now. */
  private forget(): void {
    this.over = this.under = 0;
    this.avg = 0;
  }
}

let shown = 1;
/** The factor the picture is drawn with right now, for the performance readout (1 = the chosen resolution). */
export function renderScaleNow(): number { return shown; }
export function publishRenderScale(scale: number): void { shown = scale; }
