/**
 * Static fake content for the mock bridge: tower/enemy tables, a 13-mission campaign, tech tree,
 * mutators, a mid-campaign profile. Stand-ins until src/data and src/content land — the UI must
 * only ever read these through the bridge.
 */
import type { AiStatus } from '../../core/ai';
import type {
  AbilityKind, BiomeId, CampaignDef, ChapterDef, DamageType, DialogueLine, DifficultyId, EnemyKind, MapDef, Medal, MissionDef, MissionResult,
  MutatorDef, Profile, TechDef, TowerKind, WavePlan,
} from '../../core/types';
import { ABILITY_KINDS, ENEMY_KINDS, TOWER_KINDS } from '../../core/types';

export interface MockTowerInfo { name: string; role: string; cost: number; color: string; hotkey: string; damage: DamageType | null; blurb: string }

export const MOCK_TOWERS: Record<TowerKind, MockTowerInfo> = {
  sentry: { name: 'Sentry', role: 'Rapid-fire all-rounder', cost: 60, color: '#52dcff', hotkey: '1', damage: 'kinetic', blurb: 'Twin autocannon on a swivel ring. Cheap, reliable, engages ground and air.' },
  scorch: { name: 'Scorch', role: 'Short-range crowd burner', cost: 90, color: '#ff8a3c', hotkey: '2', damage: 'thermal', blurb: 'Plasma flame cone that leaves swarms burning. Ground only.' },
  lance: { name: 'Lance', role: 'Ramping single-target beam', cost: 140, color: '#ff4f8b', hotkey: '3', damage: 'energy', blurb: 'Continuous beam whose damage climbs the longer it holds one target.' },
  stasis: { name: 'Stasis', role: 'Slows everything in radius', cost: 110, color: '#8f7bff', hotkey: '4', damage: null, blurb: 'A suspended ring that thickens time around it. Deals no damage.' },
  rail: { name: 'Rail', role: 'Long-range armour piercer', cost: 180, color: '#58a6ff', hotkey: '5', damage: 'kinetic', blurb: 'Hypervelocity slug that passes through everything in a line.' },
  quake: { name: 'Quake', role: 'Ground pulse, hits burrowed', cost: 160, color: '#ffb43c', hotkey: '6', damage: 'seismic', blurb: 'Pile-driver that staggers every ground unit around it — even tunnelling ones.' },
  mortar: { name: 'Mortar', role: 'Arcing long-range splash', cost: 150, color: '#3fe0b0', hotkey: '7', damage: 'explosive', blurb: 'Lobbed plasma shells with a wide blast and a minimum range.' },
  javelin: { name: 'Javelin', role: 'Anti-air missile battery', cost: 130, color: '#ffe14d', hotkey: '8', damage: 'explosive', blurb: 'Multi-lock homing missiles. Air only until Mk III.' },
  arc: { name: 'Arc', role: 'Chain lightning, shreds shields', cost: 170, color: '#bff4ff', hotkey: '9', damage: 'electric', blurb: 'Stores charges while idle, then releases them down a chain of targets.' },
  beacon: { name: 'Beacon', role: 'Reveals, marks, boosts bounty', cost: 120, color: '#ffd27a', hotkey: '0', damage: null, blurb: 'Comms mast: reveals cloaked units, marks targets and pays extra for kills in range.' },
  dronebay: { name: 'Drone Bay', role: 'Drones hunt carriers, tow cores', cost: 220, color: '#6dfc9a', hotkey: '-', damage: 'energy', blurb: 'Autonomous drones that chase core carriers and tow loose cores home.' },
};

export const MOCK_ENEMIES: Record<EnemyKind, { name: string; note: string }> = {
  skitter: { name: 'Skitter', note: 'Fast swarm unit' },
  thrall: { name: 'Thrall', note: 'Line infantry' },
  husk: { name: 'Husk', note: 'Heavy armour, shrugs off kinetic' },
  dart: { name: 'Dart', note: 'Core snatcher' },
  warder: { name: 'Warder', note: 'Projects a shield dome' },
  mender: { name: 'Mender', note: 'Heals nearby allies' },
  shade: { name: 'Shade', note: 'Cloaked until revealed' },
  brood: { name: 'Brood', note: 'Bursts into skitters' },
  wisp: { name: 'Wisp', note: 'Light flyer' },
  manta: { name: 'Manta', note: 'Armoured heavy flyer' },
  crusher: { name: 'Crusher', note: 'Enormous; carries two cores' },
  hexer: { name: 'Hexer', note: 'Jams nearby towers' },
  burrower: { name: 'Burrower', note: 'Tunnels under the maze' },
  cantor: { name: 'The Cantor', note: 'Boss — shield phases, summons' },
  seraph: { name: 'Seraph', note: 'Flying boss — bombards towers' },
};

export const MOCK_ABILITIES: Record<AbilityKind, { name: string; description: string; hotkey: string; cooldown: number }> = {
  orbital_lance: { name: 'Orbital Lance', description: 'Call a line strike from orbit that burns everything along its path.', hotkey: 'Z', cooldown: 75 },
  overclock: { name: 'Overclock', description: 'Towers in the area fire 60% faster for 10 seconds.', hotkey: 'X', cooldown: 50 },
  recall_pulse: { name: 'Recall Pulse', description: 'Every loose Ember core rushes home to the Hearth.', hotkey: 'C', cooldown: 90 },
};

export const MOCK_AI: AiStatus = {
  server: true, llm: true, tts: true, stt: true, model: 'vigil-local-32b · q6', voices: ['vesta', 'rook', 'atlas', 'cantor'],
};

// ───────────────────────────────────────────────────────────── maps / missions
function mockMap(id: string, name: string, biome: BiomeId, cores: number): MapDef {
  const cells = [
    '....................',
    '.BBBBBBBB...BBBBBB..',
    '.E======B...B====E..',
    '.BBBBBB=BBBBB=BBBB..',
    '......B=ooooo=B.....',
    '......B=ooooo=B.....',
    '......B==oHo==B.....',
    '......BBBo=oBBB.....',
    '........B===B.......',
    '........BB=BB.......',
    '.........BXB........',
    '....................',
  ];
  return {
    id, name, biome, width: 20, height: 12, cells,
    entrances: [{ id: 'A', x: 1, z: 2, dir: { x: 1, z: 0 } }, { id: 'B', x: 17, z: 2, dir: { x: -1, z: 0 } }],
    exits: [{ id: 'X', x: 10, z: 10, dir: { x: 0, z: -1 } }],
    hearth: { x: 10, z: 6 }, coreCount: cores,
    meta: { author: 'campaign', description: `${name} — fixture layout for UI development.` },
  };
}

function mockWaves(n: number, enemies: EnemyKind[]): WavePlan[] {
  return Array.from({ length: n }, (_, i) => ({
    index: i,
    source: 'script' as const,
    stratagems: [],
    groups: enemies.slice(0, 1 + (i % enemies.length)).map((kind, g) => ({ kind, count: 6 + i * 2 - g, interval: 0.8, delay: g * 4, entrance: g % 2 ? 'B' : 'A' })),
    intent: i % 3 === 2 ? 'Armoured push with shield escort' : 'Probing swarm on both lanes',
  }));
}

interface MissionSeed { name: string; subtitle: string; waves: number; cores: number; newTowers?: TowerKind[]; newEnemies?: EnemyKind[]; ability?: AbilityKind }
const CHAPTERS: { name: string; biome: BiomeId; blurb: string; missions: MissionSeed[] }[] = [
  {
    name: 'Verdant Reach', biome: 'verdant', blurb: 'A rain-fed Hearth in the canopy. The Chorus tests the fence.',
    missions: [
      { name: 'First Light', subtitle: 'Hold the Hearth through the night.', waves: 8, cores: 6, newTowers: ['sentry', 'scorch'], newEnemies: ['skitter', 'thrall'] },
      { name: 'The Long Watch', subtitle: 'Two gates. One of them is a lie.', waves: 10, cores: 6, newTowers: ['stasis'], newEnemies: ['dart', 'husk'], ability: 'orbital_lance' },
      { name: 'Root and Branch', subtitle: 'They have learned to shield each other.', waves: 12, cores: 7, newTowers: ['lance'], newEnemies: ['warder'] },
    ],
  },
  {
    name: 'Glacier Line', biome: 'glacier', blurb: 'Blue ice, long sightlines, nowhere to hide a maze.',
    missions: [
      { name: 'Whiteout', subtitle: 'The storm front arrives with wave four.', waves: 12, cores: 7, newTowers: ['rail'], newEnemies: ['mender', 'wisp'] },
      { name: 'Meltwater Gate', subtitle: 'Something moves under the shelf.', waves: 14, cores: 8, newTowers: ['quake'], newEnemies: ['burrower'], ability: 'overclock' },
      { name: 'The Silent Shelf', subtitle: 'You will not see them until they are close.', waves: 14, cores: 8, newTowers: ['beacon'], newEnemies: ['shade'] },
    ],
  },
  {
    name: 'Dune Sea', biome: 'dunes', blurb: 'Glass storms and open floor. Build the labyrinth yourself.',
    missions: [
      { name: 'Mirage Run', subtitle: 'Open ground. The route is yours to draw.', waves: 15, cores: 8, newTowers: ['mortar'], newEnemies: ['brood'] },
      { name: 'Glass Storm', subtitle: 'Air raid. Look up.', waves: 16, cores: 8, newTowers: ['javelin'], newEnemies: ['manta'] },
      { name: 'Caravan of Embers', subtitle: 'Ten cores. They want all of them.', waves: 18, cores: 10, newTowers: ['arc'], newEnemies: ['hexer'], ability: 'recall_pulse' },
    ],
  },
  {
    name: 'Caldera Forge', biome: 'caldera', blurb: 'Ashfall over the foundry Hearth. The big ones come here.',
    missions: [
      { name: 'Slag Tide', subtitle: 'The floor is not the only thing that burns.', waves: 18, cores: 9, newTowers: ['dronebay'], newEnemies: ['crusher'] },
      { name: 'The Anvil', subtitle: 'The Cantor walks.', waves: 20, cores: 9, newEnemies: ['cantor'] },
    ],
  },
  {
    name: 'Orbital Hearth', biome: 'orbital', blurb: 'The lattice anchor. If it falls, the song has no end.',
    missions: [
      { name: 'Last Orbit', subtitle: 'Vacuum on every side.', waves: 20, cores: 10, newEnemies: ['seraph'] },
      { name: "Vigil's End", subtitle: 'Everything it has learned about you, at once.', waves: 24, cores: 12 },
    ],
  },
];

export interface MockMissionExtra { newTowers: TowerKind[]; newEnemies: EnemyKind[] }
export const MOCK_MISSION_EXTRA: Record<string, MockMissionExtra> = {};

export function buildCampaign(): CampaignDef {
  const missions: MissionDef[] = [];
  const chapters: ChapterDef[] = [];
  const towers: TowerKind[] = [];
  const enemies: EnemyKind[] = [];
  const abilities: AbilityKind[] = [];
  let index = 0;
  CHAPTERS.forEach((ch, ci) => {
    const ids: string[] = [];
    ch.missions.forEach((m, mi) => {
      const id = `c${ci + 1}m${mi + 1}`;
      towers.push(...(m.newTowers ?? []));
      enemies.push(...(m.newEnemies ?? []));
      if (m.ability) abilities.push(m.ability);
      MOCK_MISSION_EXTRA[id] = { newTowers: m.newTowers ?? [], newEnemies: m.newEnemies ?? [] };
      const briefing: DialogueLine[] = [
        { speaker: 'vesta', text: `Warden, ${ch.name} station is awake. ${m.subtitle} I count ${m.cores} Ember cores in the housing and ${m.waves} waves on the long-range scope.`, cue: 'calm' },
        { speaker: 'rook', text: m.newTowers?.length ? `Fabricators finished the ${m.newTowers.map((t) => MOCK_TOWERS[t].name).join(' and ')} pattern overnight. Try not to scratch it.` : 'No new hardware this drop. Make the old iron earn its keep.', cue: 'dry' },
        { speaker: 'cantor', text: 'We have listened to you build, little Warden. We know the shape of your walls. Sing with us.', cue: 'layered, patient' },
      ];
      missions.push({
        id, chapter: ci + 1, index: index++, name: m.name, subtitle: m.subtitle,
        map: mockMap(`${id}_map`, m.name, ch.biome, m.cores),
        waves: mockWaves(m.waves, enemies.length ? [...enemies] : ['skitter']),
        directorMode: ci === 0 ? 'script' : 'adaptive',
        startFlux: 220 + ci * 60,
        allowedTowers: [...towers], allowedAbilities: [...abilities], allowedEnemies: [...enemies],
        unlocks: { towers: m.newTowers, abilities: m.ability ? [m.ability] : undefined },
        briefing,
        debriefWin: [{ speaker: 'vesta', text: 'Hearth secure. The lattice is holding at full draw.' }],
        debriefLoss: [{ speaker: 'vesta', text: 'The housing is dark, Warden. We can try again from the last checkpoint.' }],
        dialogue: [],
        interWaveTime: 20,
        insightReward: 2 + ci,
      });
      ids.push(id);
    });
    chapters.push({ id: ci + 1, name: ch.name, biome: ch.biome, blurb: ch.blurb, missions: ids });
  });
  return { id: 'main', name: 'The Vigil', blurb: 'Thirteen Hearths between the Chorus and the colony lattice.', chapters, missions, origin: 'core' };
}

export function buildExpansion(): CampaignDef {
  const base = buildCampaign();
  const pick = base.missions.slice(3, 6).map((m, i) => ({
    ...m, id: `x1m${i + 1}`, chapter: 1, index: i,
    name: ['Echo Under Ice', 'The Listening Post', 'What the Shelf Remembers'][i],
    subtitle: ['ATLAS found a dead Hearth. It is not empty.', 'Signal relay, deep in the white.', 'The Chorus was here first.'][i],
  }));
  return {
    id: 'x_echo', name: 'Echoes of the Shelf', blurb: 'An ATLAS-authored survey of a Hearth that went silent forty years ago.',
    chapters: [{ id: 1, name: 'The Silent Shelf', biome: 'glacier', blurb: 'Three missions · written by ATLAS', missions: pick.map((m) => m.id) }],
    missions: pick, origin: 'atlas',
  };
}

// ───────────────────────────────────────────────────────────── meta
export const MOCK_TECH: TechDef[] = [
  { id: 'ord_1', name: 'Tungsten Cores', description: 'Kinetic towers deal +6% damage.', cost: 2, branch: 'ordnance', effects: { kineticDmg: 0.06 } },
  { id: 'ord_2', name: 'Hot Loads', description: 'Explosive splash radius +10%.', cost: 3, requires: ['ord_1'], branch: 'ordnance', effects: { splash: 0.1 } },
  { id: 'ord_3', name: 'Capacitor Banks', description: 'Arc towers hold one extra charge.', cost: 4, requires: ['ord_2'], branch: 'ordnance', effects: { arcCharges: 1 } },
  { id: 'ord_4', name: 'Lance Collimators', description: 'Beam damage ramps 20% faster.', cost: 5, requires: ['ord_3'], branch: 'ordnance', effects: { beamRamp: 0.2 } },
  { id: 'eng_1', name: 'Rapid Fabrication', description: 'Towers build 15% faster.', cost: 2, branch: 'engineering', effects: { buildTime: -0.15 } },
  { id: 'eng_2', name: 'Salvage Protocol', description: 'Sell refund raised to 80%.', cost: 3, requires: ['eng_1'], branch: 'engineering', effects: { refund: 0.05 } },
  { id: 'eng_3', name: 'Field Refit', description: 'Upgrades cost 8% less.', cost: 4, requires: ['eng_2'], branch: 'engineering', effects: { upgradeCost: -0.08 } },
  { id: 'eng_4', name: 'Hardened Bus', description: 'Jam and hex effects on towers end 30% sooner.', cost: 5, requires: ['eng_3'], branch: 'engineering', effects: { jamResist: 0.3 } },
  { id: 'hea_1', name: 'Tether Coils', description: 'Loose cores float home 12% faster.', cost: 2, branch: 'hearth', effects: { coreReturn: 0.12 } },
  { id: 'hea_2', name: 'Lattice Dividend', description: 'Interest on banked flux +0.3% per tick.', cost: 3, requires: ['hea_1'], branch: 'hearth', effects: { interest: 0.003 } },
  { id: 'hea_3', name: 'Spare Seed', description: 'Start every mission with one extra core.', cost: 6, requires: ['hea_2'], branch: 'hearth', effects: { coreDelta: 1 } },
  { id: 'hea_4', name: 'Hearthfire', description: 'The Hearth scorches enemies standing on it.', cost: 5, requires: ['hea_2'], branch: 'hearth', effects: { hearthDps: 12 } },
  { id: 'cmd_1', name: 'Forward Scopes', description: 'Wave previews reveal elite units.', cost: 2, branch: 'command', effects: { intel: 1 } },
  { id: 'cmd_2', name: 'Orbital Priority', description: 'Orbital Lance cooldown −15%.', cost: 3, requires: ['cmd_1'], branch: 'command', effects: { lanceCd: -0.15 } },
  { id: 'cmd_3', name: 'Early Call Bonus', description: 'Calling a wave early pays +25% more flux.', cost: 3, requires: ['cmd_1'], branch: 'command', effects: { earlyBonus: 0.25 } },
  { id: 'cmd_4', name: 'Second Wind', description: 'One extra checkpoint rewind per mission.', cost: 6, requires: ['cmd_2', 'cmd_3'], branch: 'command', effects: { rewinds: 1 } },
];

export const MOCK_MUTATORS: MutatorDef[] = [
  { id: 'fog', name: 'Fog of War', description: 'Wave previews are hidden and the map beyond tower range is dark.', scoreMult: 1.25, effects: { fog: 1 } },
  { id: 'iron', name: 'Iron Chorus', description: 'Every enemy gains +4 armour.', scoreMult: 1.3, effects: { enemyArmorAdd: 4 } },
  { id: 'glass', name: 'Glass Embers', description: 'A single core. Lose it and the Hearth goes dark.', scoreMult: 1.6, effects: { cores: 1 } },
  { id: 'rich', name: 'Rich Veins', description: 'Kills pay +30% flux.', scoreMult: 0.8, effects: { bountyMult: 1.3 } },
  { id: 'norefund', name: 'No Refunds', description: 'Towers cannot be sold.', scoreMult: 1.2, effects: { refund: 0 } },
  { id: 'swift', name: 'Swift Tide', description: 'Enemies move 20% faster; waves arrive 5 s sooner.', scoreMult: 1.35, effects: { enemySpeed: 1.2 } },
  { id: 'night', name: 'Night Raid', description: 'Darkness. Tower range −10%, Beacons +50% range.', scoreMult: 1.2, effects: { range: -0.1 } },
  { id: 'tax', name: 'Tower Tax', description: 'Each tower of a kind costs 6% more than the last.', scoreMult: 1.25, effects: { tax: 0.06 } },
];

export const MOCK_NEMESIS: string[] = [
  'The Warden walls the north gate first and trusts it too long. We go south.',
  'It hoards flux for interest past wave six. Strike before the dividend.',
  'Rails in a line, always in a line. We will not stand in a line.',
  'When cores are loose it panics and sells. Let them be loose.',
];

const MEDALS: Medal[] = ['gold', 'gold', 'silver', 'gold', 'bronze', 'silver'];

function result(missionId: string, difficulty: DifficultyId, medal: Medal, i: number, total: number): MissionResult {
  const kept = medal === 'gold' ? total : medal === 'silver' ? total - 2 : Math.ceil(total / 2);
  return {
    missionId, difficulty, victory: true, coresKept: kept, coresTotal: total, medal,
    score: 18400 + i * 5230 + (medal === 'gold' ? 9000 : 0), timeSec: 760 + i * 95, kills: 310 + i * 84,
    fluxEarned: 4200 + i * 880, towersBuilt: 14 + i * 2, wavesCleared: 8 + i * 2, date: `2026-12-${String(8 + i).padStart(2, '0')}T21:14:00.000Z`,
  };
}

export function buildProfile(campaign: CampaignDef, fresh = false): Profile {
  if (fresh) {
    return {
      version: 1, name: 'Warden', best: {}, unlockedTowers: ['sentry', 'scorch'], unlockedAbilities: [], completedMissions: [],
      insight: 0, tech: [], codex: ['tower:sentry', 'tower:scorch'], stats: {}, skirmishHistory: [],
    };
  }
  const done = campaign.missions.slice(0, 6);
  const best: Record<string, MissionResult> = {};
  done.forEach((m, i) => {
    best[`${m.id}:warden`] = result(m.id, 'warden', MEDALS[i], i, m.map.coreCount);
  });
  best['c1m1:veteran'] = result('c1m1', 'veteran', 'silver', 1, 6);
  const towers = TOWER_KINDS.slice(0, 8);
  const enemies = ENEMY_KINDS.slice(0, 9);
  return {
    version: 1,
    name: 'Warden Okafor',
    best,
    unlockedTowers: [...towers],
    unlockedAbilities: [ABILITY_KINDS[0], ABILITY_KINDS[1]],
    completedMissions: done.map((m) => m.id),
    insight: 14,
    tech: ['ord_1', 'ord_2', 'eng_1', 'hea_1', 'cmd_1'],
    codex: [...towers.map((t) => `tower:${t}`), ...enemies.map((e) => `enemy:${e}`), 'lore:vigil', 'lore:chorus', 'lore:ember'],
    stats: { kills: 4812, fluxEarned: 61240, towersBuilt: 173, coresLost: 9, wavesCleared: 71, playSeconds: 5 * 3600 + 1460, questionsAsked: 38, ordersGiven: 22 },
    skirmishHistory: [
      { ...result('skirmish', 'veteran', 'silver', 3, 8), missionId: 'sk_8842117' },
      { ...result('skirmish', 'warden', 'gold', 2, 8), missionId: 'sk_1190034' },
    ],
  };
}
