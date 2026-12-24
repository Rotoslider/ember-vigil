/** Numeric checks of the synthesized bank: nobody can listen in CI, so measure every sound instead. */
import { describe, expect, it } from 'vitest';
import { analyze } from './analysis';
import { BIOMES_MUSIC, GROOVES, STATES, STINGERS } from './music/data';
import { BANK_PEAK, SFX_DEFS, SFX_IDS, SFX_LOOP_IDS, renderSfx } from './sfx/index';
import { cantorLayers, trimAndNormalize } from './voicedsp';

describe('sfx bank', () => {
  it('has a definition for every public id with the right loop flag', () => {
    for (const id of SFX_IDS) {
      expect(SFX_DEFS[id], id).toBeDefined();
      expect(SFX_DEFS[id].loop, id).toBe(SFX_LOOP_IDS.includes(id));
      if (!SFX_DEFS[id].loop && SFX_DEFS[id].cat !== 'ui') expect(SFX_DEFS[id].vars, id).toBeGreaterThan(1);
    }
  });

  for (const id of Object.keys(SFX_DEFS)) {
    it(`renders ${id}`, () => {
      const d = SFX_DEFS[id];
      const first = renderSfx(id, 0);
      for (let v = 0; v < d.vars; v++) {
        const r = v === 0 ? first : renderSfx(id, v);
        const m = analyze(r.channels, r.sampleRate);
        expect(m.duration).toBeGreaterThan(0.01);
        expect(m.duration).toBeLessThan(16);
        expect(m.peak).toBeLessThanOrEqual(BANK_PEAK + 1e-4);
        expect(m.loudDb).toBeGreaterThan(-45);
        expect(m.dc).toBeLessThan(0.01);
        if (d.loop) expect(m.seam).toBeLessThan(6);
        else expect(m.tailDb).toBeLessThan(-40);
        if (v > 0) {
          const a = first.channels[0], b = r.channels[0];
          let diff = 0;
          for (let i = 0; i < Math.min(a.length, b.length); i++) diff += Math.abs(a[i] - b[i]);
          expect(diff).toBeGreaterThan(0.1); // variations really differ
        }
      }
    }, 30000);
  }

  it('is deterministic', () => {
    expect(renderSfx('arc_zap', 1).channels[0]).toEqual(renderSfx('arc_zap', 1).channels[0]);
  });
});

describe('score data', () => {
  it('patterns are 16 steps and reference drums that exist', () => {
    for (const tiers of Object.values(GROOVES)) for (const g of tiers) for (const row of Object.values(g)) expect(row).toHaveLength(16);
    for (const s of Object.values(STATES)) expect(GROOVES[s.groove], s.groove).toHaveLength(3);
    for (const p of Object.values(BIOMES_MUSIC)) {
      const k = p.kit;
      for (const d of [k.kick, k.snare, k.hat, k.open, k.perc, ...k.tom, k.big, 'riser', 'impact', 'crash', 'taiko']) expect(SFX_DEFS[`drum_${d}`], d).toBeDefined();
      for (const a of p.arps) expect(a).toHaveLength(16);
      for (const s of Object.values(p.scale)) expect(s).toHaveLength(7);
    }
    for (const s of Object.values(STINGERS)) for (const e of s.events) expect(e.at).toBeLessThan(s.bars * 16);
  });
});

describe('voice dsp', () => {
  it('normalises, and the Cantor layering stays bounded', () => {
    const sr = 24000;
    const x = Float32Array.from({ length: sr }, (_, i) => 0.05 * Math.sin((2 * Math.PI * 180 * i) / sr) * (0.6 + 0.4 * Math.sin(i / 900)));
    const n = trimAndNormalize(x, sr);
    expect(analyze([n], sr).rmsDb).toBeGreaterThan(-26);
    const c = cantorLayers(n, sr);
    const m = analyze([c[0], c[1]], sr);
    expect(m.peak).toBeLessThanOrEqual(1.5);
    expect(m.corr).toBeLessThan(0.999); // the layers are spread in stereo
  });
});
