import { describe, expect, it } from 'vitest';
import { sampleMapForBiome } from '../../dev/sampleMaps';
import { BIOME_PRESETS } from './biomes';
import { buildFootprintField } from './footprint';
import { buildHeightField } from './heightfield';

describe('heightfield', () => {
  for (const biome of ['verdant', 'glacier', 'dunes', 'caldera'] as const) {
    for (const seed of [1337, 77, 9001]) {
      it(`${biome}/${seed}: ground clears the deck, is finite and deterministic`, () => {
        const map = { ...sampleMapForBiome(biome), seed };
        const fp = buildFootprintField(map);
        const hf = buildHeightField(map, BIOME_PRESETS[biome], fp, 'low');
        expect(hf.h.every(Number.isFinite)).toBe(true);
        expect(hf.size).toBeGreaterThanOrEqual(600);
        const gaps: number[] = [];
        for (let z = fp.fp.minZ + 1; z < fp.fp.maxZ; z += 2) for (let x = fp.fp.minX + 1; x < fp.fp.maxX; x += 2) {
          if (fp.covered(x, z)) gaps.push(fp.deck(x, z) - hf.heightAt(x, z));
        }
        expect(Math.min(...gaps)).toBeGreaterThan(2);
        const again = buildHeightField(map, BIOME_PRESETS[biome], fp, 'low');
        expect(again.heightAt(fp.cx + 33, fp.cz - 71)).toBe(hf.heightAt(fp.cx + 33, fp.cz - 71));
      });
    }
  }
});
