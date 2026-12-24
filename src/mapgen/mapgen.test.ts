import { describe, expect, it } from 'vitest';
import type { AiClient, ChatResult } from '../core/ai';
import { BIOMES, type MapDef, type SkirmishConfig } from '../core/types';
import { SAMPLE_MAP_A } from '../dev/sampleMaps';
import { Rng } from '../core/util';
import { SKY_LOOKS, makeAtmoFrame, resolveAtmosphere } from '../render/atmosphere';
import { BIOME_PRESETS } from '../world/terrain/biomes';
import { looseJson } from './atlas';
import { pickEnv } from './env';
import {
  ARCHETYPES, MAP_SIZES, MAP_SIZE_NAMES, atlasDesignMap, atlasGenerateMap, coverageMap, distanceToHearth, distanceToNearestExit,
  emergencyMap, findChokes, findRamps, generateMap, generateMapTraced, rateGround, readWish, repairMap, validateMap,
} from './index';
import type { GroundRating } from './index';

const base = (): MapDef => structuredClone(generateMap({ seed: 7, biome: 'verdant', size: 'medium', archetype: 'serpentine', entrances: 1, exits: 1, params: { openField: 0 } }));
const put = (m: MapDef, x: number, z: number, c: string): void => { m.cells[z] = m.cells[z].slice(0, x) + c + m.cells[z].slice(x + 1); };
const errs = (m: MapDef): string => validateMap(m).errors.join('\n');
const pathCells = (m: MapDef): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  m.cells.forEach((r, z) => [...r].forEach((c, x) => { if (c === '=') out.push([x, z]); }));
  return out;
};

describe('validateMap', () => {
  it('accepts the shared sample map and a generated one', () => {
    expect(errs(SAMPLE_MAP_A)).toBe('');
    expect(errs(base())).toBe('');
  });

  it('reports each kind of damage, and repairMap fixes it', () => {
    const cases: Array<[string, RegExp, (m: MapDef) => void]> = [
      ['illegal character', /outside the legend/, (m) => put(m, 0, 0, '?')],
      ['ragged row', /characters wide/, (m) => { m.cells[3] = m.cells[3].slice(0, -2); }],
      ['missing rows', /rows/, (m) => { m.cells.pop(); }],
      ['cut road', /cannot reach the Hearth/, (m) => { const p = pathCells(m); const c = p[Math.floor(p.length / 2)]; for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (m.cells[c[1] + dz][c[0] + dx] === '=') put(m, c[0] + dx, c[1] + dz, 'B'); }],
      ['hearth broken', /2×2/, (m) => put(m, m.hearth.x, m.hearth.z, 'B')],
      ['hearth misnamed', /not on the 'H' block/, (m) => { m.hearth = { x: 0, z: 0 }; }],
      ['portal dir', /rim/, (m) => { const e = m.entrances[0]; e.dir = { x: -e.dir.x, z: -e.dir.z }; }],
      ['portal cell', /sits on/, (m) => put(m, m.entrances[0].x, m.entrances[0].z, '=')],
      ['air lane out of bounds', /leaves the map bounds/, (m) => { m.airLanes = [{ id: 'a', points: [{ x: -9, z: 0 }, { x: m.hearth.x + 0.5, z: m.hearth.z + 0.5 }, { x: 0, z: 0 }] }]; }],
      ['air lane misses the hearth', /does not pass over/, (m) => { m.airLanes = [{ id: 'a', points: [{ x: 0, z: 0 }, { x: 0, z: m.height - 1 }] }]; }],
      ['no pads', /build pads/, (m) => { m.cells = m.cells.map((r) => r.replace(/B/g, '#')); }],
      ['bad env', /weather/, (m) => { m.env = { weather: 'frogs' as never }; }],
    ];
    for (const [label, re, damage] of cases) {
      const m = base();
      damage(m);
      const v = validateMap(m);
      expect(v.ok, label).toBe(false);
      expect(v.errors.join('\n'), label).toMatch(re);
      expect(errs(repairMap(m)), `repair: ${label}`).toBe('');
    }
  });

  it('flags a buildable ramp cell and an unreachable walkable island', () => {
    const m = generateMap({ seed: 3, biome: 'dunes', size: 'medium', archetype: 'serpentine', params: { elevation: 'shelf', openField: 0 } });
    const ramp = findRamps(m)[0];
    expect(ramp).toBeDefined();
    const bad = structuredClone(m);
    put(bad, ramp.x, ramp.z, 'o');
    expect(errs(bad)).toMatch(/ramp cells are not '='/);
    expect(errs(repairMap(bad))).toBe('');
    const isl = base();
    put(isl, 0, 0, '=');
    expect(errs(isl)).toMatch(/cut off/);
    expect(errs(repairMap(isl))).toBe('');
  });

  it('repairMap leaves a sound map alone and does not mutate its input', () => {
    const m = base();
    const before = JSON.stringify(m);
    expect(repairMap(m).cells).toEqual(m.cells);
    expect(JSON.stringify(m)).toBe(before);
  });
});

describe('analysis', () => {
  it('distance fields, coverage and chokes agree with the map', () => {
    const m = base();
    const v = validateMap(m);
    const e = m.entrances[0];
    expect(distanceToHearth(m)[e.z * m.width + e.x]).toBe(v.stats.entrances[0].toHearth);
    expect(distanceToNearestExit(m)[m.exits[0].z * m.width + m.exits[0].x]).toBe(0);
    expect(Math.max(...coverageMap(m))).toBeGreaterThan(5);
    expect(findChokes(m).length).toBeGreaterThan(0);
  });
});

describe('generateMap', () => {
  it('is deterministic per seed and varies between seeds', () => {
    const o = { biome: 'caldera', size: 'large' } as const;
    expect(generateMap({ ...o, seed: 42 })).toEqual(generateMap({ ...o, seed: 42 }));
    expect(new Set(Array.from({ length: 30 }, (_, s) => generateMap({ ...o, seed: s }).cells.join())).size).toBe(30);
  });

  it('honours archetype, gate counts, air lanes, name and size for every combination', () => {
    for (const archetype of ARCHETYPES) {
      for (const size of MAP_SIZE_NAMES) {
        for (const entrances of [1, 2, 3] as const) {
          for (const exits of [1, 2] as const) {
            const { map, trace } = generateMapTraced({ seed: 1234, biome: 'glacier', size, archetype, entrances, exits, airLanes: 2, name: 'Test Site' });
            const at = `${archetype} ${size} ${entrances}/${exits}`;
            expect(errs(map), at).toBe('');
            expect(trace.archetype, at).toBe(archetype);
            expect([map.entrances.length, map.exits.length, map.airLanes?.length, map.name, map.width], at).toEqual([entrances, exits, 2, 'Test Site', MAP_SIZES[size].width]);
          }
        }
      }
    }
  });

  // MAPGEN_SWEEP=2000 for the full sweep
  const N = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.MAPGEN_SWEEP) || 400;
  it(`always validates (${N} seeds)`, () => {
    for (let s = 0; s < N; s++) {
      const { map, trace } = generateMapTraced({ seed: s * 7919, biome: BIOMES[s % BIOMES.length], size: MAP_SIZE_NAMES[s % 3] });
      expect(errs(map), `seed ${s * 7919}`).toBe('');
      expect(trace.fallback, `seed ${s * 7919}`).toBe(false);
    }
  }, 60000);

  it('leaves caldera fog to the biome preset and keeps every other sky thin enough to see through', () => {
    for (const biome of BIOMES) for (let s = 0; s < 60; s++) {
      const env = { ...BIOME_PRESETS[biome].env, ...pickEnv(biome, new Rng(s * 131 + 7)) };
      if (biome === 'caldera') expect(pickEnv(biome, new Rng(s * 131 + 7)).fogDensity).toBeUndefined();
      const seen = resolveAtmosphere({ look: SKY_LOOKS[env.sky], timeOfDay: env.timeOfDay, sunAzimuthDeg: env.sunAzimuthDeg, fogDensity: env.fogDensity, fogColor: [0.4, 0.4, 0.4], exposure: 1 }, makeAtmoFrame());
      // a blizzard may close in; nothing may hide the far side of a map
      expect(seen.fogDensity, `${biome} ${env.mood}`).toBeLessThan(biome === 'caldera' || biome === 'orbital' ? 0.0015 : 0.0076);
    }
    expect(repairMap({ ...generateMap({ seed: 3, biome: 'caldera', size: 'small' }), env: { fogDensity: 0.01 } }).env?.fogDensity).toBeUndefined();
  });

  it('the emergency layout validates at every size', () => {
    for (const size of MAP_SIZE_NAMES) expect(errs(emergencyMap(5, 'orbital', size))).toBe('');
  });
});

describe('ATLAS', () => {
  const cfg: SkirmishConfig = { mapSource: 'atlas', seed: 5, biome: 'random', size: 'medium', waves: 20, difficulty: 'warden', mutators: [], directorMode: 'adaptive' };
  const client = (chat: AiClient['chat']): AiClient => ({
    status: async () => ({ server: true, llm: true, tts: false, stt: false }), chat, tts: async () => null, stt: async () => null,
    store: { get: async () => null, set: async () => true, list: async () => [], remove: async () => true },
  });
  const says = (json: unknown): AiClient => client(async (): Promise<ChatResult> => ({ text: JSON.stringify(json), json, ms: 1 }));
  const sketch = { hearth: [4, 3], entrances: [[[0, 0], [8, 0], [8, 2], [2, 2], [2, 4], [4, 4], [4, 3]]], exits: [[[4, 3], [6, 3], [6, 5]]], fields: [] };

  it('realises a sketched route', async () => {
    const lines: string[] = [];
    const r = await atlasDesignMap(says({ archetype: 'serpentine', biome: 'dunes', entrances: 1, exits: 1, name: 'Salt Ladder', lore: 'Old.', narration: ['Two folds and a drop.'], sketch }), cfg, (l) => lines.push(l));
    expect(r.source).toBe('sketch');
    expect(errs(r.map)).toBe('');
    expect(r.map).toMatchObject({ name: 'Salt Ladder', biome: 'dunes', meta: { author: 'atlas', lore: 'Old.' } });
    expect(lines).toContain('Two folds and a drop.');
  });

  it('survives nonsense, silence and exceptions', async () => {
    const replies: AiClient[] = [
      client(async () => null), client(async () => { throw new Error('down'); }), client(async () => ({ text: 'I would rather not.', ms: 1 })),
      says([]), says({ archetype: 'moebius' }), says({ archetype: 'ring', biome: 7, entrances: 'many', name: 9, narration: 'x', sketch: { hearth: 'x' } }),
      says({ archetype: 'spiral', entrances: 99, sketch: { hearth: [0, 0], entrances: [[[0, 0]], [[-5, 80], [3, 3]]], exits: [[[4, 4]]], fields: [[[0, 0], [90, 90]]] } }),
      says({ sketch: { hearth: [4, 2], entrances: [[[4, 2], [4, 2]]], exits: [] } }),
    ];
    for (const c of replies) for (const size of MAP_SIZE_NAMES) expect(errs(await atlasGenerateMap(c, { ...cfg, size }, () => { throw new Error('ui'); }))).toBe('');
  });

  it('fuzz: random sketches never yield an invalid map', async () => {
    let x = 9;
    const rnd = (n: number): number => { x = (x * 48271) % 2147483647; return x % n; };
    const walk = (): number[][] => Array.from({ length: 1 + rnd(8) }, () => [rnd(12) - 1, rnd(9) - 1]);
    for (let k = 0; k < 60; k++) {
      const s = { hearth: [rnd(9), rnd(6)], entrances: Array.from({ length: 1 + rnd(3) }, walk), exits: Array.from({ length: rnd(3) }, walk), fields: [[[rnd(9), rnd(6)], [rnd(9), rnd(6)]]] };
      expect(errs(await atlasGenerateMap(says({ archetype: 'ring', sketch: s }), { ...cfg, seed: k, size: MAP_SIZE_NAMES[k % 3] }))).toBe('');
    }
  }, 30000);

  it('explicit counts in the wish beat the model; keywords steer the offline fallback', async () => {
    const r = await atlasGenerateMap(says({ archetype: 'spiral', entrances: 1, exits: 1 }), { ...cfg, prompt: 'three entrances please, no flyers' });
    expect([r.entrances.length, r.airLanes?.length ?? 0]).toEqual([3, 0]);
    expect(readWish('two entrances, long spiral, lots of open floor')).toEqual({ entrances: 2, archetype: 'spiral', params: { openField: 1, pathLength: 1.25 } });
    const off = await atlasGenerateMap(client(async () => null), { ...cfg, prompt: 'two entrances, a ring in the snow' });
    expect([off.biome, off.entrances.length, off.meta?.tags?.[0]]).toEqual(['glacier', 2, 'ring']);
  });

  it('recovers a plan from a truncated or fenced reply', () => {
    expect(looseJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(looseJson('{"archetype":"ring","name":"A, B","sketch":{"hearth":[4,3],"entrances":[[[0,0],[8,')).toMatchObject({ archetype: 'ring', name: 'A, B' });
  });
});

describe('rating', () => {
  it('calls a short way out harsh and a long gauntlet gentle, and evens both out', () => {
    const rated = Array.from({ length: 60 }, (_, i) => rateGround(generateMap({ seed: i * 977 + 5, biome: 'dunes', size: 'medium' })));
    const mean = (l: string, f: (r: GroundRating) => number): number => { const v = rated.filter((r) => r.label === l).map(f); expect(v.length, l).toBeGreaterThan(2); return v.reduce((a, b) => a + b, 0) / v.length; };
    expect(mean('Harsh', (r) => r.facts.exit)).toBeLessThan(mean('Gentle', (r) => r.facts.exit));
    expect(mean('Harsh', (r) => r.hull)).toBeLessThan(0.95);
    expect(mean('Gentle', (r) => r.hull)).toBeGreaterThan(1.1);
    for (const r of rated) { expect(r.score).toBeGreaterThanOrEqual(0); expect(r.score).toBeLessThanOrEqual(1); expect(r.reason).not.toBe(''); }
  });
  it('leaves no pad on its own and a real run for thieves', () => {
    for (const archetype of ARCHETYPES) for (const size of MAP_SIZE_NAMES) for (let seed = 1; seed < 6; seed++) {
      const { map, trace } = generateMapTraced({ seed: seed * 71 + 7, biome: 'verdant', size, archetype });
      const w = map.width;
      const seen = new Set([map.hearth.z * w + map.hearth.x]);
      for (const i of seen) for (let k = 0; k < 9; k++) {
        const x = (i % w) + (k % 3) - 1;
        const z = Math.floor(i / w) + Math.floor(k / 3) - 1;
        if ((map.cells[z]?.[x] ?? '.') !== '.') seen.add(z * w + x);
      }
      expect(seen.size, `${archetype} ${size} ${seed}`).toBe(map.cells.join('').replace(/\./g, '').length);
      if (!trace.issues.length) expect(validateMap(map).stats.exitLength).toBeGreaterThanOrEqual(MAP_SIZES[size].minExit);
    }
  });
});
