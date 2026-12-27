/**
 * How the game runs on this computer and what it tells the player about it: the frame times of the last ten seconds of battle, the
 * one notice a page load may show when they stay slow, the Quality a first start begins on, and the performance report.
 * Numbers in, text out: no browser and no engine here, so the rules are all in performance.test.ts.
 */
import type { GraphicsDevice, GraphicsKind, Settings } from '../../core/types';
import { DEFAULT_SETTINGS } from '../../core/types';

/** The stretch of battle that is judged and reported, milliseconds. */
export const WINDOW_MS = 10_000;
/**
 * A longer frame that follows quick ones is not a measurement: the tab was hidden, something loaded, a debugger held the page. One
 * that follows another slow one is: that is a computer on which every frame takes this long. Nothing over LOST_MS is a frame.
 */
export const GAP_MS = 1000;
export const LOST_MS = 30_000;
/** After a pause, a hidden tab or a change of settings, frames count again after this long. */
export const SETTLE_MS = 3000;
/**
 * Under SLOW_FPS frames a second the game is slow on any setting; under QUALITY_FPS a lower Quality is worth a word.
 * SLOW_FPS stands below 30 on purpose. A display or television that refreshes 30 times a second, and a browser that saves energy,
 * hand out 30 frames a second to a computer that keeps up, and the last ten seconds then measure 29.97 to 30.00: no reason to warn.
 */
export const SLOW_FPS = 27;
export const QUALITY_FPS = 45;
/** Up to here a rate from SLOW_FPS on may be the 30 that the display or the browser hands out. */
export const HANDED_OUT_FPS = 30.5;
/** How long the notice stays on the screen, seconds. */
export const NOTICE_SECONDS = 16;
/** Where the browser can time the graphics card: the share of a frame it has to be busy to count as what limits the frame rate. */
export const CARD_SHARE = 0.5;

const QUALITY_NAME: Record<Settings['quality'], string> = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

// ─────────────────────────────────────────────── the last ten seconds of battle
/** Frame times of a running battle: the newest ten seconds of them, and whether those ten seconds ran without a break. */
export class FrameWindow {
  private readonly ms = new Float64Array(4096);
  private head = 0;
  private count = 0;
  private sum = 0;
  private unbroken = 0;
  private settle = SETTLE_MS;
  /** The frame before this one, ms. */
  private before = 0;

  /** One frame of a running battle: the time since the frame before, by the browser's clock. */
  add(intervalMs: number): void {
    const before = this.before;
    this.before = intervalMs > 0 && intervalMs <= LOST_MS ? intervalMs : 0;
    if (this.before === 0 || (intervalMs > GAP_MS && before <= GAP_MS / 2)) {
      this.interrupt();
      return;
    }
    if (this.settle > 0) {
      this.settle -= intervalMs;
      return;
    }
    if (this.count === this.ms.length) this.drop();
    this.ms[(this.head + this.count++) % this.ms.length] = intervalMs;
    this.sum += intervalMs;
    this.unbroken += intervalMs;
    while (this.count > 1 && this.sum - this.ms[this.head] >= WINDOW_MS) this.drop();
  }

  /** The battle stopped, or what follows cannot be compared with what came before. The frames so far stay, for the report. */
  interrupt(): void {
    this.unbroken = 0;
    this.settle = SETTLE_MS;
  }

  /** The battle is not running (paused, a menu, the tab hidden): as `interrupt`, and the next frame follows nothing. */
  stop(): void {
    this.before = 0;
    this.interrupt();
  }

  /** Forget everything: these frames were drawn with other settings. */
  clear(): void {
    this.head = this.count = 0;
    this.sum = 0;
    this.stop();
  }

  /** Ten seconds of battle without a break are in. */
  get steady(): boolean { return this.unbroken >= WINDOW_MS; }
  get frames(): number { return this.count; }
  get seconds(): number { return this.sum / 1000; }
  /** Frames a second, on average. */
  get fps(): number { return this.sum > 0 ? (this.count * 1000) / this.sum : 0; }
  /** The longest frame, ms. */
  get slowestMs(): number {
    let most = 0;
    for (let i = 0; i < this.count; i++) most = Math.max(most, this.ms[(this.head + i) % this.ms.length]);
    return most;
  }

  private drop(): void {
    this.sum -= this.ms[this.head];
    this.head = (this.head + 1) % this.ms.length;
    this.count--;
  }
}

// ─────────────────────────────────────────────── the notice
export interface SlowFacts {
  /** Frames a second over the last ten seconds of battle, and whether they ran without a break (FrameWindow). */
  fps: number;
  steady: boolean;
  device: Pick<GraphicsDevice, 'name' | 'kind'>;
  quality: Settings['quality'];
  resolutionScale: number;
  /** "Hold frame rate": see `frameRateHold` of the render engine. */
  hold: { on: boolean; spent: boolean; busy: boolean };
  /** Graphics card time of a frame, ms; negative where the browser cannot measure it. */
  gpuMs: number;
  /** The Quality is the one the game chose for this device (`startQuality`), not one the player chose. */
  byGame: boolean;
  /** The player has seen what Settings says about this device (`GraphicsDesk.noted`). */
  seen: boolean;
}

/**
 * Is the graphics card what limits the frame rate? Only then is a lower Quality or resolution good advice.
 * - Where the browser can time the card: yes if the card is busy for half of each frame or more. A browser hands out frames in step
 *   with the display, so a card that needs 20 ms gives 30 frames a second on a 60 Hz display, busy for 60% of the time. A processor
 *   that is busy with other programs, or a display that refreshes 30 times a second, leaves the card idle for most of the frame, and
 *   then nothing is said: on the computer this was written on, other people's jobs brought a very fast card down to 12 to 18 frames a
 *   second with a quarter of each frame spent on the card, and Low gave two frames a second more.
 * - No timer, "Hold frame rate" on: yes when it went all the way down; no when it tried and a smaller picture bought nothing.
 * - No timer, "Hold frame rate" off: nothing tells. Yes, unless the rate is the 30 that a display or a browser hands out by itself.
 */
function cardLimits(f: SlowFacts): boolean {
  if (f.gpuMs >= 0) return f.fps > 0 && f.gpuMs >= CARD_SHARE * (1000 / f.fps);
  if (f.hold.on) return f.hold.spent;
  return f.fps < SLOW_FPS || f.fps > HANDED_OUT_FPS;
}

/**
 * What to tell the player in a battle about this computer, or null. In this order:
 * - The browser draws without a graphics card, or with the graphics built into the processor. Said when frames are slow, and also
 *   when they are not but the game itself has put the Quality on Low for that device: a laptop with two graphics chips whose browser
 *   took the small one would otherwise play the plainest picture and never learn why. Not said again once the player has seen what
 *   Settings says about the device (`seen`): a computer that has no other chip must not hear it at every visit.
 * - The Quality is too much for the card; on Low, the resolution is.
 *
 * Nothing is said while "Hold frame rate" is still lowering the resolution. The two messages that blame a setting are for a card that
 * limits the frame rate (`cardLimits`), and for nothing else: a wrong warning is worse than none.
 */
export function slowNotice(f: SlowFacts): string | null {
  if (!f.steady || (f.hold.on && f.hold.busy)) return null;
  const { kind, name } = f.device;
  const slow = f.fps < SLOW_FPS;
  if (!f.seen && (kind === 'software' || kind === 'integrated') && (slow || (f.byGame && f.quality === 'low'))) {
    const start = slow ? 'The browser is drawing' : 'The game is on Low because the browser is drawing';
    return kind === 'software'
      ? `${start} without a graphics card. Press Esc, then Settings: Graphics says what to do`
      : `${start} with ${name || 'a slow graphics device'}, the graphics built into the processor. If this computer has a separate graphics card, press Esc, then Settings: Graphics says what to do`;
  }
  if (!cardLimits(f)) return null;
  // from a battle, Esc opens the menu that leads to Settings
  if (f.quality !== 'low') return f.fps < QUALITY_FPS ? `The game is running slowly on ${QUALITY_NAME[f.quality]}. A lower Quality will help: press Esc, then Settings, Graphics` : null;
  return slow && f.resolutionScale > 0.5 ? 'The game is running slowly. A lower Resolution scale will help: press Esc, then Settings, Graphics' : null;
}

/** Sound lost in one stretch of battle from which on the player is told, seconds. Less than this is a click, not a drop-out. */
export const SOUND_LOST_S = 0.25;

/**
 * What a battle tells about the sound of this computer: said once in a battle, when the browser has counted this much sound as
 * lost because its output was not fed in time (src/audio/output.ts). The game cannot know what kept the computer busy; it can say
 * that it was not the battle's own sound that failed.
 */
export function soundNotice(lostSec: number): string | null {
  if (!(lostSec >= SOUND_LOST_S)) return null;
  return 'The sound dropped out for a moment: this computer was too busy to keep it fed. Another program working hard beside the game is the usual cause';
}

/**
 * Has the player seen what Settings says about this graphics device? Kept in the browser, by the device's name: the device belongs to
 * this browser on this computer, the saved settings may be shared with others, and the name is to leave the page for nowhere.
 */
export const NOTED_KEY = 'ember-vigil-graphics-noted';
type Keep = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function deviceNoted(keep: Keep | null | undefined, device: Pick<GraphicsDevice, 'name' | 'kind'>): boolean {
  try {
    return keep?.getItem(NOTED_KEY) === `${device.kind} ${device.name}`;
  } catch {
    return false; // the browser keeps nothing for this page
  }
}

/**
 * The player has seen it. A device that is not slow by its kind takes the note away again, so that a browser which falls back to the
 * small chip later is reported once more.
 */
export function noteDevice(keep: Keep | null | undefined, device: Pick<GraphicsDevice, 'name' | 'kind'>): void {
  try {
    if (device.kind === 'software' || device.kind === 'integrated') keep?.setItem(NOTED_KEY, `${device.kind} ${device.name}`);
    else keep?.removeItem(NOTED_KEY);
  } catch {
    /* then it is said again at the next visit */
  }
}

/**
 * The video recorder is at work (tools/record). It turns the page's clock by hand, takes larger steps off camera and can pretend that
 * the graphics card is slow, so frame times say nothing about this computer; in its real-time mode the filming itself costs frames.
 * It marks every page before the game's first line runs: `__recConfig` always, `__clock` with the hand-turned clock, `__tap` without.
 */
export function beingFilmed(page: object = globalThis): boolean {
  return '__recConfig' in page || '__clock' in page || '__tap' in page;
}

// ─────────────────────────────────────────────── a fitting start
/** The Quality the game starts on until the player chooses one: Low where the graphics are slow by their kind. */
export function startQuality(kind: GraphicsKind): Settings['quality'] {
  return kind === 'software' || kind === 'integrated' ? 'low' : DEFAULT_SETTINGS.quality;
}

// ─────────────────────────────────────────────── the performance report
/** Browser and system out of a user agent, and nothing else of it: "Chrome 131 on Windows". */
export function shortAgent(userAgent: string): string {
  const version = (re: RegExp): string | null => re.exec(userAgent)?.[1] ?? null;
  const named = (name: string, v: string | null): string | null => (v ? `${name} ${v}` : null);
  const browser = named('Edge', version(/\bEdg(?:e|A|iOS)?\/(\d+)/))
    ?? named('Opera', version(/\bOPR\/(\d+)/))
    ?? named('Firefox', version(/\bFirefox\/(\d+)/))
    ?? (version(/\bHeadlessChrome\/(\d+)/) ? `Chrome ${version(/\bHeadlessChrome\/(\d+)/)}, headless` : null)
    ?? named('Chrome', version(/\bChrom(?:e|ium)\/(\d+)/))
    ?? (/\bSafari\//.test(userAgent) ? named('Safari', version(/\bVersion\/(\d+)/)) : null)
    ?? 'a browser that does not say which';
  const system = /Windows/.test(userAgent) ? 'Windows'
    : /\bCrOS\b/.test(userAgent) ? 'ChromeOS'
      : /Android/.test(userAgent) ? 'Android'
        : /iPhone|iPad|iPod/.test(userAgent) ? 'iOS'
          : /Mac OS X|Macintosh/.test(userAgent) ? 'macOS'
            : /Linux|X11/.test(userAgent) ? 'Linux'
              : 'a system that it does not name';
  return `${browser} on ${system}`;
}

/** What one frame costs, smoothed over a second or so. */
export interface FrameCost {
  /** Processor time inside the frame, ms. */
  cpuMs: number;
  /** Graphics card time, ms; negative where the browser cannot measure it. */
  gpuMs: number;
  drawCalls: number;
  triangles: number;
  /** Size of the picture at the chosen resolution, pixels, and the factor "Hold frame rate" draws it with. */
  width: number;
  height: number;
  scale: number;
}

export interface ReportInput {
  device: GraphicsDevice;
  userAgent: string;
  window: { width: number; height: number; pixelRatio: number };
  settings: Pick<Settings, 'quality' | 'resolutionScale' | 'holdFrameRate'>;
  /**
   * The Quality is the one the game chose for this device. Otherwise it comes from the saved settings: chosen by the player, or
   * written there by a version of the game that saved every setting.
   */
  qualityByGame: boolean;
  /**
   * The last ten seconds of battle, and where in the battle they were: the wave, how many there are (0 = endless) and the game speed.
   * 'none' before the first battle, 'changed' when the settings changed after the last one.
   */
  frames: { fps: number; slowestMs: number; seconds: number; wave: number; waves: number; speed: number } | 'none' | 'changed';
  /** In that battle if there are `frames`, else as the menus are drawn now. */
  cost: FrameCost;
}

const KIND_WORDS: Record<GraphicsKind, string> = {
  software: 'software, no graphics card', integrated: 'built into the processor', separate: 'separate graphics card', unknown: 'kind not known',
};
const trim = (n: number, digits: number): string => String(Number(n.toFixed(digits)));
/** Whole frames a second, with a decimal below ten: 0.4 is not 0. */
const rate = (fps: number): string => (fps < 9.95 ? trim(fps, 1) : String(Math.round(fps)));
const count = (n: number): string => (n >= 999_500 ? `${(n / 1e6).toFixed(1)} million` : n >= 10_000 ? `${Math.round(n / 1000)} thousand` : String(Math.round(n)));

/**
 * The performance report: a few plain lines for the player to copy when they ask for help. It names the graphics device, the browser
 * and the system, and the numbers of the game. Nothing in it tells who or where: no address, no name of a computer or a person, no
 * path, nothing about AI services.
 */
export function performanceReport(r: ReportInput): string {
  const { cost, settings } = r;
  const battle = typeof r.frames === 'object' ? r.frames : null;
  const where = battle ? '' : ' (in the menus)';
  const software = r.device.kind === 'software';
  // "SwiftShader (software)" (render/device.ts) would say it twice here
  const named = software ? r.device.name.replace(/\s*\(software\)$/, '') : r.device.name;
  const scaled = settings.holdFrameRate !== false && cost.scale < 0.995;
  const drawn = (v: number): number => Math.min(v, Math.round(v * cost.scale));
  const frames = r.frames === 'none' ? 'no battle yet'
    : r.frames === 'changed' ? 'no battle since the settings changed'
      : `${rate(r.frames.fps)} on average, slowest frame ${Math.round(r.frames.slowestMs)} ms, over the last ${Math.max(1, Math.round(r.frames.seconds))} s of battle`;
  return [
    'EMBER VIGIL performance report',
    `Graphics device: ${named || 'not named by the browser'} (${KIND_WORDS[r.device.kind]})`,
    `Drawing interface: ${r.device.api || 'not told by the browser'}`,
    `Browser and system: ${shortAgent(r.userAgent)}`,
    `Window: ${Math.round(r.window.width)} x ${Math.round(r.window.height)}, pixel ratio ${trim(r.window.pixelRatio, 2)}`,
    `Quality: ${QUALITY_NAME[settings.quality]}${r.qualityByGame ? ', which the game chose for this graphics device' : ', from the saved settings'}`,
    `Resolution scale: ${Math.round(settings.resolutionScale * 100)}%`,
    `Hold frame rate: ${settings.holdFrameRate === false ? 'off' : scaled ? `on, drawing at ${Math.round(cost.scale * 100)}% of the resolution` : 'on, drawing at the full resolution'}`,
    `Size drawn: ${drawn(Math.round(cost.width))} x ${drawn(Math.round(cost.height))}`,
    `Frames a second: ${frames}`,
    battle ? `Battle: ${battle.wave > 0 ? `wave ${battle.wave}` : 'before wave 1'}${battle.waves > 0 ? ` of ${battle.waves}` : ' of an endless run'}, at ${battle.speed === 1 ? 'normal speed' : `${trim(battle.speed, 2)} times speed`}` : '',
    `Processor time per frame: ${cost.cpuMs.toFixed(1)} ms${where}${software ? ', without the drawing, which the processor does as well here' : ''}`,
    `Graphics card time per frame: ${cost.gpuMs < 0 ? 'this browser cannot measure it' : `${cost.gpuMs.toFixed(1)} ms${where}`}`,
    `Draw calls: ${Math.round(cost.drawCalls)}${where}`,
    `Triangles: ${count(cost.triangles)}${where}`,
  ].filter(Boolean).join('\n');
}
