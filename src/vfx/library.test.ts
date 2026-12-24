import { describe, expect, it } from 'vitest';
import { BEAM_DEFS, BEAM_IDS, DECAL_DEFAULTS, DECAL_IDS, EFFECTS, FX_IDS, FX_LOOP_IDS, FX_RADIUS } from './library';
import { ParticleTypes } from './particles';

describe('vfx library', () => {
  it('defines every public effect, beam and decal', () => {
    for (const id of FX_IDS) { expect(EFFECTS[id], id).toBeDefined(); expect(FX_RADIUS[id], id).toBeGreaterThan(0); }
    for (const id of BEAM_IDS) expect(BEAM_DEFS[id], id).toBeDefined();
    for (const id of DECAL_IDS) expect(DECAL_DEFAULTS[id], id).toBeDefined();
  });
  it('stays inside the runtime budgets', () => {
    for (const [id, d] of Object.entries(EFFECTS)) {
      expect((d.emitters ?? []).filter((e) => e.rate).length, id).toBeLessThanOrEqual(20); // MAX_RATE
      expect((d.bolts ?? []).filter((b) => b.every).length, id).toBeLessThanOrEqual(4);
      for (const c of d.carriers ?? []) {
        expect(c.trail.length, id).toBeLessThanOrEqual(4);
        if (c.death) expect(EFFECTS[c.death], `${id} → ${c.death}`).toBeDefined();
      }
    }
  });
  it('loops emit continuously, one-shots end', () => {
    const loops = new Set<string>(FX_LOOP_IDS);
    for (const id of FX_IDS) {
      const endless = (EFFECTS[id].emitters ?? []).some((e) => e.rate && e.dur === undefined);
      expect(endless, id).toBe(loops.has(id));
    }
  });
  it('bakes finite particle curves', () => {
    const t = new ParticleTypes();
    for (const d of Object.values(EFFECTS)) for (const e of [...(d.emitters ?? []), ...(d.carriers ?? []).flatMap((c) => c.trail)]) t.register(e.p);
    expect(t.data.every(Number.isFinite)).toBe(true);
  });
});
