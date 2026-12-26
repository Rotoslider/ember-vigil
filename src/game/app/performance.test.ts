import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../core/types';
import type { GraphicsDevice } from '../../core/types';
import { FrameGovernor, GOVERNOR } from '../../render/governor';
import { CARD_SHARE, FrameWindow, GAP_MS, LOST_MS, QUALITY_FPS, SETTLE_MS, SLOW_FPS, WINDOW_MS, beingFilmed, performanceReport, shortAgent, slowNotice, startQuality } from './performance';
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
  const facts = (f: Partial<SlowFacts>): SlowFacts => ({ fps: 14, steady: true, device: ADA, quality: 'ultra', resolutionScale: 1, hold: FLOOR, gpuMs: -1, ...f });

  it('says nothing before ten seconds of battle are in, or while "Hold frame rate" is still lowering the resolution', () => {
    for (const device of [INTEL, SWIFT, ADA, APPLE]) {
      expect(slowNotice(facts({ device, steady: false }))).toBeNull();
      expect(slowNotice(facts({ device, hold: WORKING }))).toBeNull();
    }
  });

  it('names the cause: no graphics card', () => {
    expect(slowNotice(facts({ device: SWIFT, quality: 'low', fps: 6 }))).toBe('The browser is drawing without a graphics card. Settings, Graphics says what to do');
    expect(slowNotice(facts({ device: SWIFT, quality: 'ultra', fps: 3, hold: OFF }))).toMatch(/^The browser is drawing without a graphics card/);
  });

  it('names the cause: the graphics built into the processor, with the name of the chip', () => {
    // the report this was built for: Low, 3440x1440, 11 to 16 frames a second
    for (const fps of [11, 16, 29.9]) {
      expect(slowNotice(facts({ device: INTEL, quality: 'low', fps }))).toBe(
        'The browser is drawing with Intel UHD Graphics 770, the graphics built into the processor. If this computer has a separate graphics card, see Settings, Graphics');
    }
    expect(slowNotice(facts({ device: { name: '', kind: 'integrated' }, quality: 'low' }))).toMatch(/^The browser is drawing with a slow graphics device, the graphics built into the processor/);
  });

  it('says so for those two whatever "Hold frame rate" found, once it has stopped trying', () => {
    for (const hold of [OFF, FLOOR, NO_USE]) for (const gpuMs of [-1, 4, 40]) {
      expect(slowNotice(facts({ device: INTEL, quality: 'low', hold, gpuMs }))).toMatch(/built into the processor/);
      expect(slowNotice(facts({ device: SWIFT, quality: 'low', hold, gpuMs }))).toMatch(/without a graphics card/);
    }
  });

  it('is content with a slow chip that manages 30 frames a second on Low', () => {
    expect(slowNotice(facts({ device: INTEL, quality: 'low', fps: SLOW_FPS }))).toBeNull();
    expect(slowNotice(facts({ device: SWIFT, quality: 'low', fps: 44 }))).toBeNull();
  });

  it('points a good card at the Quality below 45 frames a second, not only below 30', () => {
    // the same computer with the right card: 35 to 60 on Ultra, and High held 60
    for (const fps of [35, 40, 44.9]) expect(slowNotice(facts({ fps }))).toBe('Frames are slow on Ultra. A lower Quality in Settings, Graphics will help');
    for (const fps of [QUALITY_FPS, 52, 60]) expect(slowNotice(facts({ fps }))).toBeNull();
    expect(slowNotice(facts({ fps: 20, quality: 'high', hold: OFF }))).toBe('Frames are slow on High. A lower Quality in Settings, Graphics will help');
    expect(slowNotice(facts({ fps: 20, quality: 'medium', device: APPLE }))).toBe('Frames are slow on Medium. A lower Quality in Settings, Graphics will help');
    // a slow chip that someone has put on High: between 30 and 45 the Quality is the thing to change
    expect(slowNotice(facts({ fps: 38, quality: 'high', device: INTEL }))).toBe('Frames are slow on High. A lower Quality in Settings, Graphics will help');
  });

  it('on Low, points at the resolution, if there is any left to give', () => {
    expect(slowNotice(facts({ quality: 'low', fps: 22 }))).toBe('Frames are slow. A lower Resolution scale in Settings, Graphics will help');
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
    expect(slowNotice(facts({ fps: 30, hold: NO_USE, gpuMs: 28 }))).toBe('Frames are slow on Ultra. A lower Quality in Settings, Graphics will help');
    expect(slowNotice(facts({ fps: 30, hold: OFF, gpuMs: 28 }))).toMatch(/A lower Quality/);
    expect(slowNotice(facts({ fps: 20, hold: NO_USE, gpuMs: 45, quality: 'low' }))).toMatch(/A lower Resolution scale/);
    // the same display, and 18 ms at the smallest resolution: every second refresh is missed
    expect(slowNotice(facts({ fps: 30, hold: FLOOR, gpuMs: 18 }))).toMatch(/A lower Quality/);
    // the card of the report: 40 frames a second on Ultra, the card at work all the time
    expect(slowNotice(facts({ fps: 40, hold: FLOOR, gpuMs: 23 }))).toMatch(/A lower Quality/);
    expect(CARD_SHARE).toBe(0.5); // one refresh in two on a display that the card cannot keep up with
  });

  it('never uses the word that would make the alert point at an Ember core', () => {
    const every = [facts({ device: SWIFT }), facts({ device: INTEL }), facts({}), facts({ quality: 'low' })].map(slowNotice);
    expect(every.every((t) => t !== null && !/\bcore\b/i.test(t))).toBe(true); // see isCoreAlert in src/ui/hud/Overlays.tsx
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
    const stage = source('lib/stage.mjs');
    expect(stage).toMatch(/addInitScript\(`window\.__recConfig = /);
    expect(stage).toMatch(/addInitScript\(exact \? pageScript\('clock\.js'\) : pageScript\('tap\.js'\)\)/);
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
});

describe('the performance report', () => {
  const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const input = (r: Partial<ReportInput> = {}): ReportInput => ({
    device: INTEL, userAgent: CHROME_WIN, window: { width: 3440, height: 1329, pixelRatio: 1 },
    settings: { quality: 'low', resolutionScale: 1, holdFrameRate: true },
    frames: { fps: 13.4, slowestMs: 112.3, seconds: 10.02 },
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
      'Quality: Low',
      'Resolution scale: 100%',
      'Hold frame rate: on, drawing at 70% of the resolution',
      'Size drawn: 1926 x 744',
      'Frames a second: 13 on average, slowest frame 112 ms, over the last 10 s of battle',
      'Processor time per frame: 9.8 ms',
      'Graphics card time per frame: 68.0 ms',
      'Draw calls: 578',
      'Triangles: 1.7 million',
    ].join('\n'));
  });

  it('says what it does not know', () => {
    const text = performanceReport(input({
      device: { name: '', api: '', kind: 'unknown' }, frames: 'none', window: { width: 1280, height: 720, pixelRatio: 1.25 },
      settings: { quality: 'ultra', resolutionScale: 1.5, holdFrameRate: false },
      cost: { cpuMs: 3.1, gpuMs: -1, drawCalls: 212, triangles: 480_300, width: 2400, height: 1350, scale: 1 },
    }));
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
    expect(performanceReport(input({ device: SWIFT }))).toContain('Graphics device: SwiftShader (software) (software, no graphics card)');
    expect(performanceReport(input({ device: ADA }))).toContain('Graphics device: NVIDIA RTX 4000 Ada Generation (separate graphics card)');
    expect(performanceReport(input({ cost: { ...input().cost, scale: 1 } }))).toContain('Hold frame rate: on, drawing at the full resolution');
    expect(performanceReport(input({ frames: { fps: 41.6, slowestMs: 52, seconds: 4.4 } }))).toContain('Frames a second: 42 on average, slowest frame 52 ms, over the last 4 s of battle');
    // software drawing on a busy computer: a frame every few seconds must not read as none
    expect(performanceReport(input({ frames: { fps: 0.36, slowestMs: 4133, seconds: 12.1 } }))).toContain('Frames a second: 0.4 on average, slowest frame 4133 ms, over the last 12 s of battle');
    expect(performanceReport(input({ frames: { fps: 9.96, slowestMs: 120, seconds: 10 } }))).toContain('Frames a second: 10 on average');
    expect(performanceReport(input({ cost: { ...input().cost, triangles: 999_600 } }))).toContain('Triangles: 1.0 million');
    expect(performanceReport(input({ cost: { ...input().cost, triangles: 8200 } }))).toContain('Triangles: 8200');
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
    expect(text.split('\n')).toHaveLength(14);
    for (const line of text.split('\n').slice(1)) expect(line).toMatch(/^[A-Z][a-z ]+: \S/);
  });
});
