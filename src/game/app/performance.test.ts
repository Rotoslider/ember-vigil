import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../core/types';
import type { GraphicsDevice } from '../../core/types';
import { FrameGovernor, GOVERNOR } from '../../render/governor';
import { describeDevice } from '../../render/device';
import {
  CARD_SHARE, FrameWindow, GAP_MS, HANDED_OUT_FPS, LOST_MS, NOTED_KEY, QUALITY_FPS, SETTLE_MS, SLOW_FPS, WINDOW_MS, beingFilmed, deviceNoted, noteDevice, performanceReport, shortAgent,
  slowNotice, startQuality, SOUND_LOST_S, soundNotice } from './performance';
import type { ReportInput, SlowFacts } from './performance';
import { hasQuality, sanitizeSettings, settingsToSave } from './persist';

const INTEL: GraphicsDevice = { name: 'Intel UHD Graphics 770', api: 'Direct3D 11', kind: 'integrated' };
const ADA: GraphicsDevice = { name: 'NVIDIA RTX 4000 Ada Generation', api: 'Direct3D 11', kind: 'separate' };
const SWIFT: GraphicsDevice = { name: 'SwiftShader (software)', api: 'Vulkan', kind: 'software' };
const APPLE: GraphicsDevice = { name: 'Apple M1 Pro', api: 'Metal', kind: 'unknown' };

/** `seconds` of battle at `fps` frames a second. */
function play(w: FrameWindow, seconds: number, fps: number): void {
  for (let t = 0; t < seconds * 1000; t += 1000 / fps) w.add(1000 / fps);
}
const settled = (): FrameWindow => { const w = new FrameWindow(); play(w, SETTLE_MS / 1000 + 0.1, 60); return w; };

describe('the last ten seconds of battle', () => {
  it('leaves out the first seconds after a start, then counts every frame', () => {
    const w = new FrameWindow();
    play(w, SETTLE_MS / 1000 - 0.5, 20);
    expect(w.frames).toBe(0);
    play(w, 5, 20);
    expect(w.seconds).toBeGreaterThan(4);
    expect(w.fps).toBeCloseTo(20, 5);
    expect(w.slowestMs).toBeCloseTo(50, 5);
    expect(w.steady).toBe(false);
  });

  it('is steady after ten seconds, and holds no more than those', () => {
    const w = settled();
    play(w, 9.5, 13);
    expect(w.steady).toBe(false);
    play(w, 1, 13);
    expect(w.steady).toBe(true);
    play(w, 60, 50);
    expect(w.seconds).toBeGreaterThanOrEqual(WINDOW_MS / 1000 - 0.03);
    expect(w.seconds).toBeLessThan(WINDOW_MS / 1000 + 0.03);
    expect(w.fps).toBeCloseTo(50, 3); // the slow start has left the window
    expect(w.slowestMs).toBeCloseTo(20, 5);
  });

  it('remembers the slowest frame while it is in the window', () => {
    const w = settled();
    play(w, 3, 60);
    w.add(180);
    play(w, 3, 60);
    expect(Math.round(w.slowestMs)).toBe(180);
    play(w, 11, 60);
    expect(w.slowestMs).toBeLessThan(20);
  });

  it('starts the ten seconds again after a pause, and keeps the frames for the report', () => {
    const w = settled();
    play(w, 12, 12);
    expect(w.steady).toBe(true);
    w.interrupt(); // paused, or the menu opened
    expect(w.steady).toBe(false);
    expect(Math.round(w.fps)).toBe(12);
    expect(w.seconds).toBeGreaterThan(9.9);
    play(w, SETTLE_MS / 1000 + 9, 12);
    expect(w.steady).toBe(false);
    play(w, 1.2, 12);
    expect(w.steady).toBe(true);
  });

  it('takes one long frame among quick ones for a hidden tab, and long frame after long frame for a slow computer', () => {
    const w = settled();
    play(w, 12, 12);
    w.add(GAP_MS + 1); // a load, a breakpoint, a few seconds in another tab
    expect(w.steady).toBe(false);
    play(w, 0.5, 12);
    w.add(25_000);
    play(w, 0.5, 12);
    for (const not of [0, -5, Number.NaN, LOST_MS + 1, Infinity]) w.add(not);
    expect(Math.round(w.slowestMs)).toBe(83); // none of them was kept
    const slow = settled();
    play(slow, 11, 2); // half a second a frame: slow, and measured
    expect(slow.steady).toBe(true);
    expect(slow.fps).toBeCloseTo(2, 5);
    const crawl = new FrameWindow(); // software drawing at its worst: four seconds a frame, every frame
    for (let i = 0; i < 3; i++) crawl.add(4000);
    expect(crawl.steady).toBe(false);
    for (let i = 0; i < 3; i++) crawl.add(4000);
    expect(crawl.steady).toBe(true);
    expect(crawl.fps).toBeCloseTo(0.25, 5);
    crawl.stop(); // paused: the long frame that comes after the pause follows nothing
    crawl.add(4000);
    crawl.add(60);
    expect(crawl.steady).toBe(false);
    expect(crawl.slowestMs).toBe(4000);
  });

  it('forgets everything when the settings change', () => {
    const w = settled();
    play(w, 12, 12);
    w.clear();
    expect([w.frames, w.fps, w.seconds, w.slowestMs, w.steady]).toEqual([0, 0, 0, 0, false]);
  });

  it('holds at any frame rate a display has', () => {
    const w = settled();
    play(w, 12, 500);
    expect(w.frames).toBeLessThanOrEqual(4096);
    expect(w.fps).toBeCloseTo(500, 0);
  });
});

describe('the notice about slow frames', () => {
  const OFF = { on: false, spent: false, busy: false };
  const FLOOR = { on: true, spent: true, busy: false };
  const WORKING = { on: true, spent: false, busy: true };
  /** The resolution came back after steps that bought nothing, or the timer shows an idle card. */
  const NO_USE = { on: true, spent: false, busy: false };
  const facts = (f: Partial<SlowFacts>): SlowFacts => ({ fps: 14, steady: true, device: ADA, quality: 'ultra', resolutionScale: 1, hold: FLOOR, gpuMs: -1, byGame: false, seen: false, ...f });
  const BUILT_IN = 'The browser is drawing with Intel UHD Graphics 770, the graphics built into the processor. If this computer has a separate graphics card, press Esc, then Settings: Graphics says what to do';
  const NO_CARD = 'The browser is drawing without a graphics card. Press Esc, then Settings: Graphics says what to do';
  const ON_LOW = 'The game is on Low because the browser is drawing with Intel UHD Graphics 770, the graphics built into the processor. If this computer has a separate graphics card, press Esc, then Settings: Graphics says what to do';
  const QUALITY = (name: string): string => `The game is running slowly on ${name}. A lower Quality will help: press Esc, then Settings, Graphics`;
  const RESOLUTION = 'The game is running slowly. A lower Resolution scale will help: press Esc, then Settings, Graphics';

  it('says nothing before ten seconds of battle are in, or while "Hold frame rate" is still lowering the resolution', () => {
    for (const device of [INTEL, SWIFT, ADA, APPLE]) for (const byGame of [false, true]) {
      expect(slowNotice(facts({ device, byGame, steady: false }))).toBeNull();
      expect(slowNotice(facts({ device, byGame, hold: WORKING }))).toBeNull();
    }
  });

  it('names the cause: no graphics card', () => {
    expect(slowNotice(facts({ device: SWIFT, quality: 'low', fps: 6 }))).toBe(NO_CARD);
    expect(slowNotice(facts({ device: SWIFT, quality: 'ultra', fps: 3, hold: OFF }))).toBe(NO_CARD);
  });

  it('names the cause: the graphics built into the processor, with the name of the chip', () => {
    // the report this was built for: Low, 3440x1440, 11 to 16 frames a second
    for (const fps of [11, 16, 26.9]) expect(slowNotice(facts({ device: INTEL, quality: 'low', fps }))).toBe(BUILT_IN);
    expect(slowNotice(facts({ device: { name: '', kind: 'integrated' }, quality: 'low' }))).toMatch(/^The browser is drawing with a slow graphics device, the graphics built into the processor/);
  });

  it('says so for those two whatever "Hold frame rate" found, once it has stopped trying', () => {
    for (const hold of [OFF, FLOOR, NO_USE]) for (const gpuMs of [-1, 4, 40]) {
      expect(slowNotice(facts({ device: INTEL, quality: 'low', hold, gpuMs }))).toBe(BUILT_IN);
      expect(slowNotice(facts({ device: SWIFT, quality: 'low', hold, gpuMs }))).toBe(NO_CARD);
    }
  });

  it('does not take the 30 frames a second that a display or a browser hands out for a slow computer', () => {
    // a display or television at 30 Hz, a browser that saves energy: the last ten seconds measure 29.97 to 30.00, a hair under 30 as often as over
    for (const fps of [29.97, 29.971, 29.9999, 30, 30.002]) for (const hold of [OFF, FLOOR, NO_USE]) for (const gpuMs of [-1, 9]) {
      expect(slowNotice(facts({ device: INTEL, quality: 'low', fps, hold, gpuMs }))).toBeNull();
      expect(slowNotice(facts({ device: SWIFT, quality: 'low', fps, hold, gpuMs }))).toBeNull();
    }
    expect(SLOW_FPS).toBeLessThan(29); // room for frames that such a display drops now and then
    expect(slowNotice(facts({ device: INTEL, quality: 'low', fps: SLOW_FPS }))).toBeNull();
    expect(slowNotice(facts({ device: SWIFT, quality: 'low', fps: 44 }))).toBeNull();
    // no timer and "Hold frame rate" off: nothing tells whether the card is the limit, so a setting is not blamed at that rate
    for (const device of [ADA, APPLE]) for (const fps of [SLOW_FPS, 29.97, 29.9999, 30, 30.002, HANDED_OUT_FPS]) {
      expect(slowNotice(facts({ device, fps, hold: OFF, gpuMs: -1 }))).toBeNull();
      expect(slowNotice(facts({ device, fps, hold: OFF, gpuMs: -1, quality: 'low' }))).toBeNull();
    }
    // on either side of it the card is taken for the limit as before
    expect(slowNotice(facts({ fps: 26, hold: OFF }))).toBe(QUALITY('Ultra'));
    expect(slowNotice(facts({ fps: 36, hold: OFF }))).toBe(QUALITY('Ultra'));
  });

  it('holds its tongue through two minutes of a display at 30 Hz, with the game\'s own frame window and "Hold frame rate"', () => {
    // Frames arrive on the display's ticks; the time the browser reports for each wobbles a little, as it does.
    let seed = 12345;
    const rnd = (): number => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const run = (o: { hz: number; wobble: number; device: GraphicsDevice; quality: 'low' | 'ultra'; holdOn: boolean; gpuMs: number; byGame?: boolean }): string | null => {
      const w = new FrameWindow(), g = new FrameGovernor();
      let last = 0;
      for (let n = 1; n < 120 * o.hz; n++) {
        const now = (n * 1000) / o.hz + (rnd() - 0.5) * 2 * o.wobble;
        const interval = now - last;
        last = now;
        if (o.holdOn) g.frame(interval, o.gpuMs);
        w.add(interval);
        if (!w.steady) continue;
        const said = slowNotice(facts({ fps: w.fps, device: o.device, quality: o.quality, hold: { on: o.holdOn, spent: o.holdOn && g.spent, busy: o.holdOn && g.busy }, gpuMs: o.gpuMs, byGame: o.byGame ?? false }));
        if (said) return said;
      }
      return null;
    };
    for (const hz of [30, 29.97]) for (const wobble of [0, 0.3]) {
      // built-in graphics that keep up on Low, with a timer (Chrome) and without (Firefox, Safari)
      for (const gpuMs of [9, -1]) expect(run({ hz, wobble, device: INTEL, quality: 'low', holdOn: true, gpuMs })).toBeNull();
      // a separate card and one of a kind not known, on Ultra
      for (const device of [ADA, APPLE]) {
        expect(run({ hz, wobble, device, quality: 'ultra', holdOn: true, gpuMs: 9 })).toBeNull();
        expect(run({ hz, wobble, device, quality: 'ultra', holdOn: true, gpuMs: -1 })).toBeNull();
        expect(run({ hz, wobble, device, quality: 'ultra', holdOn: false, gpuMs: -1 })).toBeNull();
      }
      // where the game chose Low for built-in graphics it says that, and not that anything is slow
      expect(run({ hz, wobble, device: INTEL, quality: 'low', holdOn: true, gpuMs: 9, byGame: true })).toBe(ON_LOW);
    }
    // the same watch does speak when the computer cannot keep up: 20 frames a second on a 60 Hz display
    expect(run({ hz: 20, wobble: 0.3, device: INTEL, quality: 'low', holdOn: true, gpuMs: 45 })).toBe(BUILT_IN);
    expect(run({ hz: 20, wobble: 0.3, device: ADA, quality: 'ultra', holdOn: false, gpuMs: -1 })).toBe(QUALITY('Ultra'));
  });

  it('tells a player whose frames are fine that the game chose Low for a slow device, and why', () => {
    // a laptop with two graphics chips whose browser took the small one: 30 to 50 frames a second on Low, and nothing else would say it
    for (const fps of [27, 30, 49, 60, 144]) for (const hold of [OFF, FLOOR, NO_USE]) {
      expect(slowNotice(facts({ device: INTEL, quality: 'low', byGame: true, fps, hold }))).toBe(ON_LOW);
      expect(slowNotice(facts({ device: SWIFT, quality: 'low', byGame: true, fps, hold }))).toBe('The game is on Low because the browser is drawing without a graphics card. Press Esc, then Settings: Graphics says what to do');
    }
    // slow frames are the stronger word
    expect(slowNotice(facts({ device: INTEL, quality: 'low', byGame: true, fps: 13 }))).toBe(BUILT_IN);
    // not for a Low the player chose, and not for a device that got the usual start
    expect(slowNotice(facts({ device: INTEL, quality: 'low', byGame: false, fps: 49 }))).toBeNull();
    for (const device of [ADA, APPLE]) expect(slowNotice(facts({ device, quality: 'ultra', byGame: true, fps: 60 }))).toBeNull();
  });

  it('does not repeat what Settings has already told about the device, and then speaks of the settings', () => {
    for (const device of [INTEL, SWIFT]) {
      expect(slowNotice(facts({ device, quality: 'low', byGame: true, seen: true, fps: 49 }))).toBeNull();
      // a computer with nothing but built-in graphics: the next thing that helps
      expect(slowNotice(facts({ device, quality: 'low', byGame: true, seen: true, fps: 13 }))).toBe(RESOLUTION);
      // a Quality that an earlier version saved, or one chosen on another card
      expect(slowNotice(facts({ device, quality: 'ultra', seen: true, fps: 13 }))).toBe(QUALITY('Ultra'));
    }
    // still only where the card is the limit
    expect(slowNotice(facts({ device: INTEL, quality: 'low', seen: true, fps: 13, hold: OFF, gpuMs: 6 }))).toBeNull();
  });

  it('points a good card at the Quality below 45 frames a second, not only below 30', () => {
    // the same computer with the right card: 35 to 60 on Ultra, and High held 60
    for (const fps of [35, 40, 44.9]) expect(slowNotice(facts({ fps }))).toBe(QUALITY('Ultra'));
    for (const fps of [QUALITY_FPS, 52, 60]) expect(slowNotice(facts({ fps }))).toBeNull();
    expect(slowNotice(facts({ fps: 20, quality: 'high', hold: OFF }))).toBe(QUALITY('High'));
    expect(slowNotice(facts({ fps: 20, quality: 'medium', device: APPLE }))).toBe(QUALITY('Medium'));
    // a slow chip that someone has put on High: between 30 and 45 the Quality is the thing to change
    expect(slowNotice(facts({ fps: 38, quality: 'high', device: INTEL }))).toBe(QUALITY('High'));
  });

  it('on Low, points at the resolution, if there is any left to give', () => {
    expect(slowNotice(facts({ quality: 'low', fps: 22 }))).toBe(RESOLUTION);
    expect(slowNotice(facts({ quality: 'low', fps: 35 }))).toBeNull();
    expect(slowNotice(facts({ quality: 'low', fps: 22, resolutionScale: 0.5 }))).toBeNull();
  });

  it('does not blame a setting when the card is not what limits', () => {
    // a smaller picture bought nothing, and there is no timer to say more: the processor is busy, or the display refreshes at 30 Hz
    expect(slowNotice(facts({ fps: 30, hold: NO_USE }))).toBeNull();
    expect(slowNotice(facts({ fps: 14, hold: NO_USE, quality: 'low' }))).toBeNull();
    // the development computer under other people's load: 12 to 18 frames a second on Ultra with a very fast card that the timer puts
    // at 17 to 29 ms, a quarter of each frame. Low gave two frames a second more. Once the resolution even went down to its floor.
    for (const gpuMs of [17, 24, 29]) for (const hold of [NO_USE, OFF, FLOOR]) expect(slowNotice(facts({ fps: 12, hold, gpuMs }))).toBeNull();
    expect(slowNotice(facts({ fps: 18, hold: FLOOR, gpuMs: 17.4 }))).toBeNull();
    // a display at 30 Hz and a card that needs 12 ms
    for (const hold of [NO_USE, OFF, FLOOR]) expect(slowNotice(facts({ fps: 30, hold, gpuMs: 12 }))).toBeNull();
    // the timer shows an idle card
    expect(slowNotice(facts({ fps: 14, hold: OFF, gpuMs: 6 }))).toBeNull();
    expect(slowNotice(facts({ fps: 14, hold: OFF, gpuMs: 6, quality: 'low' }))).toBeNull();
  });

  it('knows a card that is too slow by the time it takes, whatever "Hold frame rate" found', () => {
    // a 60 Hz display and a card that needs 28 ms: 30 frames a second at 100% and at 85% alike, so "Hold frame rate" gave up
    expect(slowNotice(facts({ fps: 30, hold: NO_USE, gpuMs: 28 }))).toBe(QUALITY('Ultra'));
    expect(slowNotice(facts({ fps: 30, hold: OFF, gpuMs: 28 }))).toBe(QUALITY('Ultra'));
    expect(slowNotice(facts({ fps: 20, hold: NO_USE, gpuMs: 45, quality: 'low' }))).toBe(RESOLUTION);
    // the same display, and 18 ms at the smallest resolution: every second refresh is missed
    expect(slowNotice(facts({ fps: 30, hold: FLOOR, gpuMs: 18 }))).toBe(QUALITY('Ultra'));
    // the card of the report: 40 frames a second on Ultra, the card at work all the time
    expect(slowNotice(facts({ fps: 40, hold: FLOOR, gpuMs: 23 }))).toBe(QUALITY('Ultra'));
    expect(CARD_SHARE).toBe(0.5); // one refresh in two on a display that the card cannot keep up with
  });

  it('never uses the word that would make the alert point at an Ember core, and says how to reach Settings from a battle', () => {
    const every = [facts({ device: SWIFT }), facts({ device: INTEL }), facts({ device: INTEL, quality: 'low', byGame: true, fps: 50 }), facts({ device: SWIFT, quality: 'low', byGame: true, fps: 50 }), facts({}), facts({ quality: 'low' })].map(slowNotice);
    expect(new Set(every).size).toBe(6);
    for (const t of every) {
      expect(t).not.toBeNull();
      expect(t).not.toMatch(/\bcore\b/i); // see isCoreAlert in src/ui/hud/Overlays.tsx
      expect(t).toMatch(/[Pp]ress Esc, then Settings/);
      expect(t).not.toMatch(/!|\.$/);
    }
  });

  it('follows "Hold frame rate" as it really behaves', () => {
    const run = (g: FrameGovernor, seconds: number, ms: (scale: number) => number, gpu: (scale: number) => number): void => {
      for (let t = 0; t < seconds * 1000; t += ms(g.scale)) g.frame(ms(g.scale), gpu(g.scale));
    };
    // a card that is too slow: busy on the way down, spent at the floor
    const card = new FrameGovernor();
    run(card, GOVERNOR.settle + 2, (s) => 40 * s * s, () => -1);
    expect([card.busy, card.spent]).toEqual([true, false]);
    run(card, 30, (s) => 40 * s * s, () => -1);
    expect([card.scale, card.busy, card.spent]).toEqual([GOVERNOR.floor, false, true]);
    // a display at 30 Hz: four steps buy nothing, the resolution comes back, and it is neither busy nor spent
    const display = new FrameGovernor();
    run(display, GOVERNOR.settle + 30, () => 33.3, () => -1);
    expect([display.scale, display.busy, display.spent]).toEqual([1, false, false]);
    // a busy processor, seen by the timer: nothing to do from the first second
    const processor = new FrameGovernor();
    run(processor, GOVERNOR.settle + 5, () => 70, () => 6);
    expect([processor.scale, processor.busy, processor.spent]).toEqual([1, false, false]);
    // a card on the edge is over budget in one frame and under it in the next: still at work
    const edge = new FrameGovernor();
    let n = 0;
    run(edge, GOVERNOR.settle + 2.5, () => 40, () => (n++ % 3 === 0 ? 11 : 10));
    expect(edge.busy).toBe(true);
    // three frames a second, or one in four seconds: no frame is a measurement, so there is nothing it could do
    for (const ms of [330, 4000]) {
      const crawl = new FrameGovernor();
      for (let i = 0; i < 3; i++) crawl.frame(ms, -1);
      expect([crawl.scale, crawl.busy, crawl.spent]).toEqual([1, false, true]);
    }
    // one long frame is a hidden tab: that says nothing, and it goes on waiting
    const hidden = new FrameGovernor();
    run(hidden, 2, () => 20, () => -1);
    hidden.frame(30_000, -1);
    expect([hidden.busy, hidden.spent]).toEqual([true, false]);
  });
});

describe('what Settings has told about the device', () => {
  const store = (): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { all: Map<string, string> } => {
    const all = new Map<string, string>();
    return { all, getItem: (k) => all.get(k) ?? null, setItem: (k, v) => void all.set(k, v), removeItem: (k) => void all.delete(k) };
  };

  it('is kept by the name of the device, for a device that is slow by its kind', () => {
    const keep = store();
    expect(deviceNoted(keep, INTEL)).toBe(false);
    noteDevice(keep, INTEL);
    expect(deviceNoted(keep, INTEL)).toBe(true);
    expect([...keep.all.keys()]).toEqual([NOTED_KEY]);
    // another chip, or the same name as another kind, has not been told of
    expect(deviceNoted(keep, { name: 'Intel Iris Xe Graphics', kind: 'integrated' })).toBe(false);
    expect(deviceNoted(keep, SWIFT)).toBe(false);
    noteDevice(keep, SWIFT);
    expect(deviceNoted(keep, SWIFT)).toBe(true);
    expect(deviceNoted(keep, INTEL)).toBe(false);
  });

  it('is forgotten when the browser draws with a card again, so that a fall back to the small chip is told once more', () => {
    const keep = store();
    noteDevice(keep, INTEL);
    for (const device of [ADA, APPLE]) {
      noteDevice(keep, INTEL);
      noteDevice(keep, device);
      expect(keep.all.size).toBe(0);
      expect(deviceNoted(keep, device)).toBe(false);
      expect(deviceNoted(keep, INTEL)).toBe(false);
    }
  });

  it('does without a browser that keeps nothing', () => {
    const refusing = { getItem: (): string => { throw new Error('denied'); }, setItem: (): void => { throw new Error('denied'); }, removeItem: (): void => { throw new Error('denied'); } };
    for (const keep of [null, undefined, refusing]) {
      expect(() => noteDevice(keep, INTEL)).not.toThrow();
      expect(() => noteDevice(keep, ADA)).not.toThrow();
      expect(deviceNoted(keep, INTEL)).toBe(false);
    }
  });
});

describe('the recorder', () => {
  const root = new URL('../../../tools/record/', import.meta.url);
  const source = (file: string): string => readFileSync(new URL(file, root), 'utf8');
  /** A page as bare as the recorder's scripts need it. */
  const page = (): Record<string, unknown> => {
    const w: Record<string, unknown> = {
      setTimeout, clearTimeout, requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined, Date, performance: { now: () => 0 },
      Element: class { scrollIntoView(): void { /* the clock replaces it */ } }, document: { getAnimations: () => [], timeline: { currentTime: 0 } },
      AudioNode: class { connect(): void { /* the tap replaces it */ } }, AudioContext: class { },
    };
    w.window = w;
    return w;
  };

  it('is not there on a player\'s page', () => {
    expect(beingFilmed(page())).toBe(false);
    expect(beingFilmed({})).toBe(false);
  });

  it('is recognised by the clock it turns by hand', () => {
    const w = page();
    runInNewContext(source('page/clock.js'), w);
    expect(typeof (w.__clock as { advance?: unknown }).advance).toBe('function'); // the script ran as the recorder runs it
    expect(beingFilmed(w)).toBe(true);
  });

  it('is recognised in its real-time mode', () => {
    const w = page();
    runInNewContext(source('page/tap.js'), w);
    expect(beingFilmed(w)).toBe(true);
  });

  it('marks every page before the game starts, in both modes', () => {
    // The recorder is not this module's to change, and its lines may be written another way tomorrow. So this asks only for what the
    // game depends on: that its stage puts the mark and both page scripts in with `addInitScript`, which runs before any line of the game.
    const stage = source('lib/stage.mjs').replace(/\s+/g, ' ');
    const early = [...stage.matchAll(/addInitScript\(((?:[^()]|\([^()]*\))*)\)/g)].map((m) => m[1]).join(' ; ');
    expect(early).toContain('__recConfig');
    expect(early).toContain('clock.js');
    expect(early).toContain('tap.js');
    expect(beingFilmed({ __recConfig: {} })).toBe(true);
  });
});

describe('a fitting start', () => {
  it('begins on Low where the graphics are slow by their kind, and on the usual Quality everywhere else', () => {
    expect(startQuality('software')).toBe('low');
    expect(startQuality('integrated')).toBe('low');
    expect(startQuality('separate')).toBe(DEFAULT_SETTINGS.quality);
    expect(startQuality('unknown')).toBe(DEFAULT_SETTINGS.quality);
  });

  it('knows a saved Quality from none', () => {
    expect(hasQuality(null)).toBe(false);
    expect(hasQuality({})).toBe(false);
    expect(hasQuality({ volumeMaster: 0.3 })).toBe(false);
    expect(hasQuality({ quality: 'cinema' })).toBe(false);
    expect(hasQuality({ quality: 'ultra' })).toBe(true);
    expect(hasQuality({ quality: 'low' })).toBe(true);
  });

  it('saves a Quality only when it is not the one the device would get anyway', () => {
    const low = { ...DEFAULT_SETTINGS, quality: 'low' as const, volumeMusic: 0.2 };
    expect(settingsToSave(low, 'low')).not.toHaveProperty('quality');
    expect(settingsToSave(low, 'low').volumeMusic).toBe(0.2);
    expect(settingsToSave(low, 'ultra').quality).toBe('low');
    expect(settingsToSave({ ...DEFAULT_SETTINGS }, 'ultra')).not.toHaveProperty('quality');
    expect(settingsToSave({ ...DEFAULT_SETTINGS }, 'low').quality).toBe('ultra');
    // what comes back from the store reads as "none saved", and everything else is kept
    const back = JSON.parse(JSON.stringify(settingsToSave(low, 'low'))) as unknown;
    expect(hasQuality(back)).toBe(false);
    expect(sanitizeSettings(back)).toEqual({ ...low, quality: DEFAULT_SETTINGS.quality });
  });

  it('lets a Quality that is the device\'s own follow the device, and keeps every other', () => {
    // Ultra on a fast card, chosen by hand or not, is not saved: should the browser draw with built-in graphics next time, the game starts on Low
    const ultra = JSON.parse(JSON.stringify(settingsToSave({ ...DEFAULT_SETTINGS, quality: 'ultra' }, startQuality('separate')))) as unknown;
    expect(hasQuality(ultra)).toBe(false);
    // High chosen there is kept on any device
    const high = JSON.parse(JSON.stringify(settingsToSave({ ...DEFAULT_SETTINGS, quality: 'high' }, startQuality('separate')))) as unknown;
    expect(hasQuality(high)).toBe(true);
    expect(sanitizeSettings(high).quality).toBe('high');
    // a document of the version before this one names every setting, Ultra among them, chosen or not: it is kept as it is
    const before = JSON.parse(JSON.stringify({ ...DEFAULT_SETTINGS, volumeMusic: 0.5 })) as unknown;
    expect(hasQuality(before)).toBe(true);
    expect(sanitizeSettings(before).quality).toBe('ultra');
  });
});

describe('the performance report', () => {
  const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const input = (r: Partial<ReportInput> = {}): ReportInput => ({
    device: INTEL, userAgent: CHROME_WIN, window: { width: 3440, height: 1329, pixelRatio: 1 },
    settings: { quality: 'low', resolutionScale: 1, holdFrameRate: true }, qualityByGame: true,
    frames: { fps: 13.4, slowestMs: 112.3, seconds: 10.02, wave: 3, waves: 8, speed: 1 },
    cost: { cpuMs: 9.84, gpuMs: 68.02, drawCalls: 578, triangles: 1_720_000, width: 2752, height: 1063, scale: 0.7 },
    ...r,
  });

  it('reads like this', () => {
    expect(performanceReport(input())).toBe([
      'EMBER VIGIL performance report',
      'Graphics device: Intel UHD Graphics 770 (built into the processor)',
      'Drawing interface: Direct3D 11',
      'Browser and system: Chrome 131 on Windows',
      'Window: 3440 x 1329, pixel ratio 1',
      'Quality: Low, which the game chose for this graphics device',
      'Resolution scale: 100%',
      'Hold frame rate: on, drawing at 70% of the resolution',
      'Size drawn: 1926 x 744',
      'Frames a second: 13 on average, slowest frame 112 ms, over the last 10 s of battle',
      'Battle: wave 3 of 8, at normal speed',
      'Processor time per frame: 9.8 ms',
      'Graphics card time per frame: 68.0 ms',
      'Draw calls: 578',
      'Triangles: 1.7 million',
    ].join('\n'));
  });

  it('says what it does not know', () => {
    const text = performanceReport(input({
      device: { name: '', api: '', kind: 'unknown' }, frames: 'none', window: { width: 1280, height: 720, pixelRatio: 1.25 },
      settings: { quality: 'ultra', resolutionScale: 1.5, holdFrameRate: false }, qualityByGame: false,
      cost: { cpuMs: 3.1, gpuMs: -1, drawCalls: 212, triangles: 480_300, width: 2400, height: 1350, scale: 1 },
    }));
    expect(text).toContain('Quality: Ultra, from the saved settings');
    expect(text).not.toContain('Battle:');
    expect(text.split('\n')).toHaveLength(14);
    expect(text).toContain('Graphics device: not named by the browser (kind not known)');
    expect(text).toContain('Drawing interface: not told by the browser');
    expect(text).toContain('Window: 1280 x 720, pixel ratio 1.25');
    expect(text).toContain('Resolution scale: 150%');
    expect(text).toContain('Hold frame rate: off');
    expect(text).toContain('Size drawn: 2400 x 1350');
    expect(text).toContain('Frames a second: no battle yet');
    expect(text).toContain('Processor time per frame: 3.1 ms (in the menus)');
    expect(text).toContain('Graphics card time per frame: this browser cannot measure it');
    expect(text).toContain('Draw calls: 212 (in the menus)');
    expect(text).toContain('Triangles: 480 thousand (in the menus)');
    expect(performanceReport(input({ frames: 'changed' }))).toContain('Frames a second: no battle since the settings changed');
    expect(performanceReport(input({ device: ADA }))).toContain('Graphics device: NVIDIA RTX 4000 Ada Generation (separate graphics card)');
    expect(performanceReport(input({ cost: { ...input().cost, scale: 1 } }))).toContain('Hold frame rate: on, drawing at the full resolution');
    const at = { wave: 3, waves: 8, speed: 1 };
    expect(performanceReport(input({ frames: { fps: 41.6, slowestMs: 52, seconds: 4.4, ...at } }))).toContain('Frames a second: 42 on average, slowest frame 52 ms, over the last 4 s of battle');
    // software drawing on a busy computer: a frame every few seconds must not read as none
    expect(performanceReport(input({ frames: { fps: 0.36, slowestMs: 4133, seconds: 12.1, ...at } }))).toContain('Frames a second: 0.4 on average, slowest frame 4133 ms, over the last 12 s of battle');
    expect(performanceReport(input({ frames: { fps: 9.96, slowestMs: 120, seconds: 10, ...at } }))).toContain('Frames a second: 10 on average');
    expect(performanceReport(input({ cost: { ...input().cost, triangles: 999_600 } }))).toContain('Triangles: 1.0 million');
    expect(performanceReport(input({ cost: { ...input().cost, triangles: 8200 } }))).toContain('Triangles: 8200');
  });

  it('tells where in the battle the frames were counted: four times speed costs the processor more', () => {
    const at = (wave: number, waves: number, speed: number): string => performanceReport(input({ frames: { fps: 30, slowestMs: 40, seconds: 10, wave, waves, speed } })).split('\n')[10];
    expect(at(3, 8, 1)).toBe('Battle: wave 3 of 8, at normal speed');
    expect(at(8, 8, 4)).toBe('Battle: wave 8 of 8, at 4 times speed');
    expect(at(0, 8, 2)).toBe('Battle: before wave 1 of 8, at 2 times speed');
    expect(at(14, 0, 8)).toBe('Battle: wave 14 of an endless run, at 8 times speed');
  });

  it('says of every software device once that it is software, in the words the names come in', () => {
    for (const text of ['Google SwiftShader', 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe, or similar',
      'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0), or similar', 'ANGLE (Mesa, llvmpipe (LLVM 15.0.7, 256 bits), OpenGL 4.5 (Core Profile) Mesa 23.0.4-0ubuntu1~22.04.1)']) {
      const device = describeDevice(text);
      expect(device.kind).toBe('software');
      expect(device.name).toMatch(/ \(software\)$/); // on the screen the name says it
      const line = performanceReport(input({ device })).split('\n')[1];
      expect(line).toBe(`Graphics device: ${device.name.replace(' (software)', '')} (software, no graphics card)`);
      expect(line.match(/software/g)).toHaveLength(1);
    }
    expect(performanceReport(input({ device: SWIFT }))).toContain('Graphics device: SwiftShader (software, no graphics card)');
    // the processor draws there as well, in the browser and not in the game: the number is the game's alone
    expect(performanceReport(input({ device: SWIFT }))).toContain('Processor time per frame: 9.8 ms, without the drawing, which the processor does as well here');
    expect(performanceReport(input({ device: INTEL }))).toContain('Processor time per frame: 9.8 ms\n');
  });

  it('shortens the user agent to browser and system', () => {
    expect(shortAgent(CHROME_WIN)).toBe('Chrome 131 on Windows');
    expect(shortAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.86')).toBe('Edge 131 on Windows');
    expect(shortAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36')).toBe('Chrome 159 on Linux');
    expect(shortAgent('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.0.0 Safari/537.36')).toBe('Chrome 159, headless on Linux');
    expect(shortAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome 131 on macOS');
    expect(shortAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15')).toBe('Safari 17 on macOS');
    expect(shortAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox 133 on Windows');
    expect(shortAgent('Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox 133 on Linux');
    expect(shortAgent('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome 131 on ChromeOS');
    expect(shortAgent('')).toBe('a browser that does not say which on a system that it does not name');
  });

  it('holds nothing that tells who or where', () => {
    // A user agent with everything in it that a report must not repeat.
    const noisy = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; DESKTOP-9F3KQ2; jsmith) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.140 Safari/537.36 http://203.0.113.7:8787/ C:\\Users\\jsmith';
    const text = performanceReport(input({ userAgent: noisy }));
    expect(text).not.toMatch(/DESKTOP|jsmith|\d+\.\d+\.\d+\.\d+|https?:|localhost|[A-Z]:\\|\/home\/|\/Users\/|6778|AppleWebKit|llm|voice|key/i);
    expect(text.split('\n')).toHaveLength(15);
    for (const line of text.split('\n').slice(1)) expect(line).toMatch(/^[A-Z][a-z ]+: \S/);
  });
});

describe('sound that dropped out', () => {
  it('is told of once it is more than a click, in words that do not blame the battle', () => {
    expect(soundNotice(0)).toBeNull();
    expect(soundNotice(SOUND_LOST_S - 0.01)).toBeNull();
    expect(soundNotice(Number.NaN)).toBeNull();
    const text = soundNotice(SOUND_LOST_S);
    expect(text).toMatch(/^The sound dropped out for a moment: this computer was too busy/);
    expect(text).toMatch(/Another program working hard beside the game/);
    expect(text!.length).toBeLessThan(160);
    expect(text).not.toMatch(/[.—]$/);
  });
});
