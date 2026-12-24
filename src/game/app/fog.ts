import type { MissionDef } from '../../core/types';

/** The ashfall sky already multiplies fog: a density on top of it hides the map, so the biome preset decides. */
export function withoutCalderaFog(m: MissionDef): MissionDef {
  if (m.map.biome !== 'caldera') return m;
  const { fogDensity: _fog, ...env } = m.map.env ?? {};
  return {
    ...m,
    map: { ...m.map, env },
    envEvents: m.envEvents?.map((e) => { const { fogDensity: _f, ...rest } = e.env; return { ...e, env: rest }; }),
  };
}
