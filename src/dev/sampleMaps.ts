/** Shared fixture maps for dev pages and tests. Legend: see CellChar in src/core/types.ts. */
import type { MapDef } from '../core/types';

export const SAMPLE_MAP_A: MapDef = {
  id: 'sample_a',
  name: 'Proving Ground',
  biome: 'verdant',
  width: 26,
  height: 18,
  cells: [
    '..........................',
    '.....................BBBB.',
    '.BBBBBBBBB...........#==E.',
    '.E=======B...........B=B#.',
    '.BB#B#BB=B...B#BBBBBBB=B..',
    '.......B=B...BooooooBB=B..',
    '.......B=BBBB#ooooooBB=#..',
    '.......B======oo#oooBB=B..',
    '.......BBBBB#Booo#oo===B..',
    '.............BooooooBB=#..',
    '.............#ooooooBB=B..',
    '.............BB##BBBBB=B..',
    '............BBBBBB#BBB=#..',
    '.##BBB##BBBBBHH========B..',
    '.X===========HHBBBBB#BBB..',
    '.BB#B#BBBBBBBBBB..........',
    '..........................',
    '..........................',
  ],
  levels: [
    '00000000000000111111111111',
    '00000000000000111111111111',
    '00000000000000111111111111',
    '00000000000000111111111111',
    '00000000000001111111111111',
    '00000000000001111111111111',
    '00000000000001111111111111',
    '00000000000000111111111111',
    '00000000000001111111111111',
    '00000000000001111111111111',
    '00000000000001111111111111',
    '00000000000001111111110100',
    '00000000000000000000000000',
    '00000000000000000000000000',
    '00000000000000000000000000',
    '00000000000000000000000000',
    '00000000000000000000000000',
    '00000000000000000000000000',
  ],
  entrances: [
    { id: 'A', x: 1, z: 3, dir: { x: -1, z: 0 } },
    { id: 'B', x: 24, z: 2, dir: { x: 1, z: 0 } },
  ],
  exits: [{ id: 'X', x: 1, z: 14, dir: { x: -1, z: 0 } }],
  hearth: { x: 13, z: 13 },
  coreCount: 8,
  airLanes: [{ id: 'air1', points: [{ x: 25, z: 17 }, { x: 18, z: 12 }, { x: 13.5, z: 13.5 }, { x: 6, z: 9 }, { x: 0, z: 6 }] }],
  env: { sky: 'clear', timeOfDay: 16.5, sunAzimuthDeg: 120, fogDensity: 0.004, weather: 'spores', weatherIntensity: 0.3 },
  seed: 1337,
  meta: { author: 'campaign', description: 'Two entrances, a raised open field for mazing, one exit.' },
};

/** Same layout in every biome, for look-dev. */
export function sampleMapForBiome(biome: MapDef['biome']): MapDef {
  const env: Record<MapDef['biome'], MapDef['env']> = {
    verdant: { sky: 'clear', timeOfDay: 16.5, weather: 'spores', weatherIntensity: 0.3 },
    glacier: { sky: 'aurora', timeOfDay: 20.5, weather: 'snow', weatherIntensity: 0.5, fogColor: '#9fb4c8' },
    dunes: { sky: 'dusk', timeOfDay: 18.2, weather: 'dust', weatherIntensity: 0.4, fogColor: '#c9a27a' },
    caldera: { sky: 'ashfall', timeOfDay: 13, weather: 'embers', weatherIntensity: 0.6, fogColor: '#4a2a22' },
    orbital: { sky: 'space', timeOfDay: 12, weather: 'none', weatherIntensity: 0, fogDensity: 0.0005 },
  };
  const { fogDensity, ...base } = SAMPLE_MAP_A.env ?? {};
  // caldera keeps the preset's fog: any more on top of the ash and the map turns milky
  return { ...SAMPLE_MAP_A, id: `sample_${biome}`, biome, env: { ...base, ...(biome === 'caldera' ? {} : { fogDensity }), ...env[biome] } };
}
