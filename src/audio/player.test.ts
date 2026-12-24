/** Cues: one-shots that have to be over at a moment of the battle. The audio graph is a stand-in with a clock. */
import { describe, expect, it } from 'vitest';
import type { SoundBank } from './bank';
import type { Mixer } from './mixer';
import { SfxPlayer } from './player';

const LENGTH: Record<string, number> = { orbital_charge: 2.2, rail_charge: 1.25, mortar_whistle: 0.5, ui_click: 0.1, explosion_large: 2 };

interface Source { buffer: { duration: number }; at: number; offset: number; stopped: number; rate: number }

function setup() {
  const sources: Source[] = [];
  const param = (value = 1) => ({ value, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = () => ({ connect: (n: unknown) => n, disconnect() {}, gain: param() });
  const ctx = {
    currentTime: 0, createGain: node, createStereoPanner: () => ({ ...node(), pan: param() }), createBiquadFilter: () => ({ ...node(), frequency: param(), Q: param() }),
    createBufferSource() {
      const playbackRate = param();
      const s = {
        ...node(), buffer: { duration: 0 }, at: -1, offset: 0, stopped: Infinity, playbackRate, get rate() { return playbackRate.value; },
        start(at: number, offset = 0) { s.at = at; s.offset = offset; }, stop(at: number) { s.stopped = at; },
      };
      sources.push(s);
      return s;
    },
  };
  const mixer = { ctx, worldIn: node(), cueIn: node(), uiIn: node(), stageIn: node(), sends: { env: node(), room: node(), outdoor: node(), cathedral: node() }, dip() {} };
  const bank = { pick: (id: string) => ({ duration: LENGTH[id] }), whenReady: () => Promise.resolve() };
  const player = new SfxPlayer(mixer as unknown as Mixer, bank as unknown as SoundBank);
  const end = (s: Source): number => Math.min(s.stopped, s.at + (s.buffer.duration - s.offset) / s.rate);
  return { ctx, player, sources, end };
}

describe('cues', () => {
  it('end with the moment they lead up to, at every game speed', () => {
    for (const speed of [1, 2, 4, 8]) {
      const t = setup();
      t.player.setGameSpeed(speed);
      t.player.cue('orbital_charge', { until: 1.2 });
      t.player.cue('rail_charge', { until: 0.9, pitch: 0.94 });
      expect(t.sources.map(t.end)).toEqual([expect.closeTo(1.2 / speed, 5), expect.closeTo(0.9 / speed, 5)]);
    }
  });
  it('start late when the sound is shorter than the wait', () => {
    const t = setup();
    t.player.cue('mortar_whistle', { until: 0.9 });
    expect(t.sources[0]).toMatchObject({ offset: 0 });
    expect(t.sources[0].at).toBeGreaterThan(0.3);
    expect(t.end(t.sources[0])).toBeCloseTo(0.9, 5);
  });
  it('wait out a pause and follow a change of speed', () => {
    const t = setup();
    t.player.cue('orbital_charge', { until: 1.2 });
    t.ctx.currentTime = 0.4;
    t.player.setGameSpeed(0);
    expect(t.end(t.sources[0])).toBeLessThan(0.5);
    t.ctx.currentTime = 10;
    t.player.setGameSpeed(2); // 0.8 game seconds are left
    expect(t.sources).toHaveLength(2);
    expect(t.end(t.sources[1])).toBeCloseTo(10.4, 5);
    t.ctx.currentTime = 11;
    t.player.setGameSpeed(1);
    expect(t.sources).toHaveLength(2); // it has struck
  });
  it('stop when the moment will not come, also during a pause', () => {
    const t = setup();
    const shot = t.player.cue('rail_charge', { until: 0.9 });
    t.ctx.currentTime = 0.2;
    shot.stop(0.1);
    expect(t.end(t.sources[0])).toBeCloseTo(0.3, 5);
    const other = t.player.cue('orbital_charge', { until: 1.2 });
    t.player.setGameSpeed(0);
    other.stop();
    t.player.setGameSpeed(1);
    expect(t.sources).toHaveLength(2);
  });
});

describe('the end of a mission', () => {
  it('silences the battle but not the click that ended it', () => {
    const t = setup();
    t.player.play('explosion_large');
    t.player.play('ui_click');
    t.player.cue('orbital_charge', { until: 1.2 });
    t.player.stopAll();
    expect(t.sources.map((s) => s.stopped < 0.1)).toEqual([true, false, true]);
    t.player.setGameSpeed(2);
    expect(t.sources).toHaveLength(3);
  });
});
