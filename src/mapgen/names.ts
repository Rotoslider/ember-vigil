/**
 * Procedural map names and lore, per biome — the fallback when ATLAS (the LLM) is offline, and the
 * voice of every purely procedural skirmish map. Original fiction only: Hearth stations, Ember
 * cores, the Warden, the Chorus.
 */
import type { BiomeId } from '../core/types';
import { Rng, hashString } from '../core/util';
import type { Archetype } from './archetypes';

interface NameBank {
  /** Adjective-like first words. */
  first: string[];
  /** Place nouns. */
  place: string[];
  /** Proper names for "X's Y" and "Y of X" forms. */
  proper: string[];
  /** One-clause descriptions of the ground, used in lore. */
  ground: string[];
}

const BANKS: Record<BiomeId, NameBank> = {
  verdant: {
    first: ['Verdant', 'Mossbound', 'Rootwoven', 'Greenlit', 'Sporefall', 'Canopy', 'Fernshade', 'Lichen', 'Hollowroot', 'Dewlight', 'Thornward', 'Overgrown'],
    place: ['Reach', 'Terrace', 'Causeway', 'Hollow', 'Arbor', 'Weald', 'Stair', 'Garden', 'Thicket', 'Crossing', 'Glade', 'Ramble'],
    proper: ['Halloran', 'Ysolde', 'Tamsin', 'Okafor', 'Brannock', 'Liesl', 'Marrow', 'Quill'],
    ground: [
      'The old survey road is half swallowed by root and moss',
      'Spore drifts hang in the light between the giant ferns',
      'The canopy closes overhead and the platform sweats with dew',
      'Vines have pulled two pylons down and are working on a third',
    ],
  },
  glacier: {
    first: ['Frostbound', 'Rimeglass', 'Whitewake', 'Bluecrack', 'Icefall', 'Hoarfrost', 'Palelight', 'Snowblind', 'Glacier', 'Coldharbor', 'Driftline', 'Starfrost'],
    place: ['Line', 'Shelf', 'Crevasse', 'Moraine', 'Pass', 'Floe', 'Spur', 'Watch', 'Traverse', 'Cairn', 'Saddle', 'Icefield'],
    proper: ['Aldous', 'Sorrel', 'Ivarsen', 'Petra', 'Kestrel', 'Nomvula', 'Dagny', 'Wren'],
    ground: [
      'The ice groans under the deck plates and the wind never quite stops',
      'Meltwater has frozen in long blue ribs along the causeway',
      'Snow buries the outer pylons to the shoulder',
      'The aurora throws slow green light across the shelf',
    ],
  },
  dunes: {
    first: ['Sunscour', 'Saltwind', 'Glassdune', 'Amberdrift', 'Dustward', 'Mirage', 'Emberglass', 'Longshadow', 'Windcut', 'Dryreach', 'Ochre', 'Sandveil'],
    place: ['Sea', 'Wadi', 'Escarpment', 'Basin', 'Ridge', 'Cistern', 'Caravan', 'Drift', 'Flats', 'Gate', 'Trench', 'Outpost'],
    proper: ['Idris', 'Samira', 'Calloway', 'Tariq', 'Odalys', 'Ferro', 'Zenaide', 'Marek'],
    ground: [
      'Sand has drifted knee-deep against the windward walls',
      'The heat makes the far pylons swim',
      'Wind-polished glass shows where the last lance strike landed',
      'Every surface carries a skin of fine red dust',
    ],
  },
  caldera: {
    first: ['Cinder', 'Ashen', 'Slagfire', 'Blackglass', 'Emberfall', 'Sulphur', 'Magma', 'Scoria', 'Redvent', 'Smoulder', 'Furnace', 'Basalt'],
    place: ['Forge', 'Rim', 'Vent', 'Crucible', 'Fissure', 'Cauldron', 'Anvil', 'Flow', 'Kiln', 'Throat', 'Ledge', 'Bellows'],
    proper: ['Vulcan-9', 'Corvin', 'Maddox', 'Ines', 'Thessaly', 'Garrick', 'Obi', 'Soledad'],
    ground: [
      'Lava light pulses up through the cracks in the old flow',
      'Ash falls so steadily the crews sweep the pads between waves',
      'The rock is still warm enough to feel through a boot',
      'Vents along the rim breathe sparks into the dark',
    ],
  },
  orbital: {
    first: ['Orbital', 'Starward', 'Zenith', 'Vacuum', 'Highwatch', 'Apogee', 'Sunline', 'Deepfield', 'Halo', 'Perigee', 'Voidlit', 'Lagrange'],
    place: ['Hearth', 'Truss', 'Ring', 'Spindle', 'Gantry', 'Array', 'Dock', 'Lattice', 'Spar', 'Annex', 'Concourse', 'Keel'],
    proper: ['Kepler', 'Amara', 'Voss', 'Hypatia', 'Linde', 'Okoro', 'Sagan-4', 'Mireille'],
    ground: [
      'Nothing but deck plating between the lanes and a very long fall',
      'The planet turns slowly under the truss work',
      'Sunlight comes in hard and flat with no air to soften it',
      'Station lights mark the edges where the deck simply ends',
    ],
  },
};

const ARCHETYPE_LORE: Record<Archetype, string[]> = {
  serpentine: [
    'The road doubles back on itself again and again before it reaches the core housing — every switchback is another chance to stop them.',
    'A single switchback road: the Chorus must pass the same guns from both sides.',
  ],
  spiral: [
    'The approach coils inward ring by ring; the Hearth sits at the centre like the pin of a watch spring.',
    'They built this station as a spiral so that nothing could reach the cores without circling them first.',
  ],
  crossroads: [
    'Roads from every quarter meet at one junction a stone\u2019s throw from the cores. Hold the junction and you hold the Hearth.',
    'Whoever laid this station out liked symmetry more than safety: all roads cross beside the housing.',
  ],
  twin_lanes: [
    'Two lanes run side by side until they merge — the spine between them is the best ground on the map.',
    'Twin approaches, one trunk. Split your fire early or mass it late.',
  ],
  open_field: [
    'The old landing field was never walled. Raise towers on the open deck and make the Chorus walk your maze.',
    'Open floor, wide and bare: the Warden decides which way the road runs today.',
  ],
  islands: [
    'Fortified islands strung on long bare bridges. Out on the spans there is nowhere to build — make the islands count.',
    'The bridges are too narrow for emplacements, so every island has to be a fortress.',
  ],
  gauntlet_loop: [
    'The gauntlet splits around a strongpoint and joins again. Plug one side and they all take the other.',
    'Two ways around the kill island and a valve on each: the Warden chooses which one stays open.',
  ],
  ring: [
    'A ring road circles the core housing and a single spoke leads in. Everything that wants an Ember has to walk the ring.',
    'The Hearth sits inside a ring road like a gem in a setting; the inner pads see all of it.',
  ],
};

const CLOSERS = [
  'ATLAS rates the site defensible. VESTA rates ATLAS an optimist.',
  'The Chorus has sung here before. It remembers the way.',
  'Survey complete; the lattice needs these cores alive.',
  'ROOK has already filed a complaint about the pad spacing.',
  'Keep the Embers home, Warden.',
  'No relief column is coming this cycle.',
];

const titleCase = (s: string): string => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** A place name for a procedural map, deterministic per seed and biome. */
export function generateMapName(seed: number, biome: BiomeId): string {
  const bank = BANKS[biome] ?? BANKS.verdant;
  const rng = new Rng((seed ^ hashString(`name:${biome}`)) >>> 0);
  const form = rng.next();
  if (form < 0.5) return `${rng.pick(bank.first)} ${rng.pick(bank.place)}`;
  if (form < 0.72) return `${rng.pick(bank.proper)}'s ${rng.pick(bank.place)}`;
  if (form < 0.88) return `The ${rng.pick(bank.first)} ${rng.pick(bank.place)}`;
  return `${rng.pick(bank.place)} ${rng.pick(['Kappa', 'Tau', 'Sigma', 'Delta', 'Omicron', 'Vega', 'Lyra'])}-${rng.int(2, 19)}`;
}

/** Two or three sentences of in-fiction survey lore. */
export function generateMapLore(seed: number, biome: BiomeId, archetype: Archetype): string {
  const bank = BANKS[biome] ?? BANKS.verdant;
  const rng = new Rng((seed ^ hashString(`lore:${biome}:${archetype}`)) >>> 0);
  const parts = [`${rng.pick(bank.ground)}.`, rng.pick(ARCHETYPE_LORE[archetype])];
  if (rng.chance(0.6)) parts.push(rng.pick(CLOSERS));
  return parts.join(' ');
}

/** Tidy a name coming from the LLM or the player; falls back to a generated one. */
export function sanitiseMapName(raw: unknown, seed: number, biome: BiomeId): string {
  if (typeof raw !== 'string') return generateMapName(seed, biome);
  const s = raw.replace(/["`*_#<>]/g, '').replace(/\s+/g, ' ').trim();
  if (s.length < 3 || s.length > 48 || !/[a-zA-Z]/.test(s)) return generateMapName(seed, biome);
  return s === s.toLowerCase() ? titleCase(s) : s;
}

/** In-character lines ATLAS says while charting without the LLM (loading-screen narration). */
export function surveyNarration(seed: number, biome: BiomeId, archetype: Archetype, name: string): string[] {
  const rng = new Rng((seed ^ hashString(`narr:${biome}`)) >>> 0);
  const openers = [
    'Survey drones away. Reading the ground.',
    'Sweeping the site on three bands.',
    'Old charts are useless here. Charting fresh.',
    'Plotting approaches the Chorus is likely to favour.',
  ];
  const middles: Record<Archetype, string> = {
    serpentine: 'One road in, folded like wire. Marking the switchbacks.',
    spiral: 'The approach coils around the housing. Marking each turn.',
    crossroads: 'Several roads, one junction. I do not love that junction.',
    twin_lanes: 'Two lanes merging ahead of the housing. Noting the spine between them.',
    open_field: 'Wide open deck in the middle. You will want to build on it, Warden.',
    islands: 'Islands and long bridges. No emplacements on the spans.',
    gauntlet_loop: 'The road forks around a strongpoint and rejoins. Valves on both sides.',
    ring: 'A ring road around the housing, one spoke in. Good sight lines from the inside.',
  };
  return [
    rng.pick(openers),
    middles[archetype],
    `Site designated ${name}. Pads surveyed, air corridors logged. Good hunting.`,
  ];
}
