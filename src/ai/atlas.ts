/**
 * ATLAS writes expansions: a typed outline of a 3-5 mission mini-campaign.
 *
 * One call plans the arc: the story, and for every mission its ground, its attack and its twist, each
 * from a short list of words that the map and wave generators can carry out. Then one short call per
 * mission writes its dialogue, from the finished map and waves when `realise` is given. A failed call is
 * asked once more and then only costs its own part: the template fills it in. Unlock order, wave counts
 * and flux are ours, so any outline is playable. See README.md for how to finish a mission.
 */
import { modelReady, type AiClient } from '../core/ai';
import type { BiomeId, DialogueBeat, DialogueLine, EnemyKind, MissionDef, Speaker, TowerKind } from '../core/types';
import { BIOMES, ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import { Rng, clamp, hashString } from '../core/util';
import { ENEMIES, MUTATORS_BY_ID, TOWERS } from '../data';
import { RHYTHMS, THEME_NAMES } from '../director';
import type { Pace, Rhythm, Theme } from '../director';
import { ARCHETYPES, ARCHETYPE_INFO, ELEVATION_STYLES, looseJson } from '../mapgen';
import type { Archetype, ElevationStyle } from '../mapgen';
import { COUNTERS } from './advisor';
import { crewIsPlaying } from '../core/crew';
import { CUE_GUIDE, WORLD_PRIMER, calledAs, persona, personaPrompt, sidesWithWarden, speechRules } from './personas';
import { clampWords, finite, isObject, oneOf, plain, toLine, type JsonObject } from './text';

export const WEATHERS = ['calm', 'storm', 'dusk', 'night'] as const;
/** The ground as ATLAS ordered it; the map generator carries it out. */
export interface GroundPlan {
  /** 'own': ATLAS draws the road itself (one more call to the model). */
  shape: Archetype | 'own';
  gates: 1 | 2 | 3;
  airLanes: number;
  /** Open floor to maze on: 0 none, 0.6 some, 1 wide. */
  floor: number;
  road: number;
  elevation: ElevationStyle | 'auto';
  sky: (typeof WEATHERS)[number] | undefined;
  /** Name of the place on the map. */
  place: string;
}

export interface ExpansionMission {
  /** `${expansion.id}m1`... */
  id: string;
  name: string;
  subtitle: string;
  biome: BiomeId;
  /** SkirmishConfig.prompt for mapgen's atlasGenerateMap(). */
  mapWish: string;
  ground: GroundPlan;
  /** The attack this mission is known for, and how the pressure moves over it. */
  lead: Theme;
  rhythm: Rhythm;
  /** Mutator ids: the mission's twist, at most one. */
  mutators: string[];
  size: 'small' | 'medium' | 'large';
  waveCount: number;
  pace: Pace;
  /** What the waves should feel like, for the debrief, the codex or an LLM director. */
  waveNotes: string;
  directorMode: MissionDef['directorMode'];
  startFlux: number;
  allowedTowers: TowerKind[];
  allowedEnemies: EnemyKind[];
  newTowers: TowerKind[];
  newEnemies: EnemyKind[];
  /** 0-based indices for generateScriptedWaves(); the finale always has one. */
  bossWaves: number[];
  briefing: DialogueLine[];
  debriefWin: DialogueLine[];
  debriefLoss: DialogueLine[];
  dialogue: DialogueBeat[];
}

export interface ExpansionOutline {
  id: string;
  name: string;
  blurb: string;
  /** The Warden's wish. */
  prompt: string;
  missions: ExpansionMission[];
  /** 'mixed': some missions kept template dialogue. */
  source: 'llm' | 'mixed' | 'template';
  /** Calls that had to be repeated or whose reply had to be patched up. */
  repairs: number;
}

/** What the finished map and waves really hold, in words, so that the dialogue does not have to guess. */
export interface MissionFacts { ground: string; attack: string }

export interface ExpansionOptions {
  /** 3-5; default: the model decides. */
  missions?: number;
  seed?: number;
  /** Narration for the loading screen. */
  onLog?: (line: string) => void;
  /** Per LLM call. Default 90 s; the calls may queue behind each other. */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Called with the plan before any dialogue is written: make the maps and waves, and say what is in them. */
  realise?: (outline: ExpansionOutline) => Promise<MissionFacts[]>;
}

// ---------------------------------------------------------------------------------------------
// Progression
// ---------------------------------------------------------------------------------------------

/** Order in which kinds appear, from first to last mission. The fifth step is the finale. */
const TOWER_STEPS: readonly (readonly TowerKind[])[] = [
  ['sentry', 'scorch', 'stasis', 'lance'], ['arc', 'mortar', 'javelin'], ['rail', 'beacon'], ['quake'], ['dronebay'],
];
const ENEMY_STEPS: readonly (readonly EnemyKind[])[] = [
  ['skitter', 'thrall', 'dart', 'husk'], ['warder', 'wisp', 'mender'], ['shade', 'brood', 'manta'], ['hexer', 'crusher'], ['burrower'],
];
/** An enemy never arrives before the tower that answers it. */
const NEEDS: Partial<Record<EnemyKind, readonly TowerKind[]>> = { burrower: ['quake'], shade: ['beacon'], manta: ['javelin', 'lance', 'rail'] };

interface Step { towers: TowerKind[]; enemies: EnemyKind[]; newTowers: TowerKind[]; newEnemies: EnemyKind[] }

/**
 * Cumulative, always playable unlocks. The model's wishes move a kind up to two missions earlier or one
 * later; an enemy that needs a particular answer brings that tower with it.
 */
export function progression(count: number, wishes: readonly { towers: TowerKind[]; enemies: EnemyKind[] }[] = [], withheld: readonly TowerKind[] = []): Step[] {
  const place = <T extends string>(steps: readonly (readonly T[])[], wished: (i: number) => readonly T[]): Map<T, number> => {
    const at = new Map<T, number>();
    steps.forEach((kinds, step) => {
      for (const k of kinds) {
        // Five steps squeezed into `count` missions.
        const base = Math.min(count - 1, Math.floor((step * count) / steps.length));
        const want = Array.from({ length: count }, (_, i) => i).find((i) => wished(i).includes(k));
        at.set(k, step === 0 ? 0 : want === undefined ? base : clamp(want, Math.max(0, base - 2), Math.min(count - 1, base + 1)));
      }
    });
    return at;
  };
  const towerAt = place(TOWER_STEPS, (i) => wishes[i]?.towers ?? []);
  const enemyAt = place(ENEMY_STEPS, (i) => wishes[i]?.enemies ?? []);
  for (const k of withheld) towerAt.delete(k);
  for (const [k, all] of Object.entries(NEEDS) as [EnemyKind, readonly TowerKind[]][]) {
    const needs = all.filter((t) => !withheld.includes(t));
    if (!needs.length) { enemyAt.delete(k); continue; } // nothing left that answers it: it stays away
    const at = enemyAt.get(k) ?? 0;
    if (Math.min(...needs.map((t) => towerAt.get(t) ?? 0)) > at) towerAt.set(needs[0], at);
  }
  return Array.from({ length: count }, (_, i) => {
    const boss: EnemyKind[] = i === count - 1 ? ['cantor'] : [];
    return {
      towers: TOWER_KINDS.filter((k) => (towerAt.get(k) ?? 99) <= i),
      enemies: [...ENEMY_KINDS.filter((k) => (enemyAt.get(k) ?? 99) <= i), ...boss],
      newTowers: i === 0 ? [] : TOWER_KINDS.filter((k) => towerAt.get(k) === i),
      newEnemies: i === 0 ? [] : [...ENEMY_KINDS.filter((k) => enemyAt.get(k) === i), ...boss],
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Template
// ---------------------------------------------------------------------------------------------

interface Arc { name: string; subtitle: string; wish: string; notes: string; brief: string; ground: Omit<GroundPlan, 'place' | 'sky'>; lead: Theme; rhythm: Rhythm; twist?: string }
const ARC: readonly Arc[] = [
  { name: 'First Lamp', subtitle: 'A quiet posting', wish: 'one gate, a winding road with several bends, plenty of pads', notes: 'Small groups, one idea at a time.', brief: 'A small station on the edge of the survey. The Chorus has only just found it.', ground: { shape: 'serpentine', gates: 1, airLanes: 0, floor: 0, road: 1, elevation: 'auto' }, lead: 'swarm', rhythm: 'crescendo' },
  { name: 'Two Roads', subtitle: 'They have asked for directions', wish: 'two gates on different sides, roads meeting near the Hearth, one air lane', notes: 'Pressure moves from one gate to the other. The first flyers appear.', brief: 'There are two gates here. They will try both before they choose.', ground: { shape: 'crossroads', gates: 2, airLanes: 1, floor: 0, road: 1, elevation: 'auto' }, lead: 'raid', rhythm: 'surges' },
  { name: 'The Open Floor', subtitle: 'Draw your own map', wish: 'a wide open field for mazing, two gates, one air lane', notes: 'Heavier columns that punish a short maze.', brief: 'Most of this platform is bare floor. The road is wherever you decide to leave it.', ground: { shape: 'open_field', gates: 2, airLanes: 1, floor: 1, road: 1, elevation: 'auto' }, lead: 'column', rhythm: 'surges', twist: 'no_refunds' },
  { name: 'Deep Choir', subtitle: 'Nobody sings alone', wish: 'a long spiral road around a central Hearth, two gates', notes: 'Layered attacks with support units, and long lulls between them.', brief: 'The hum under this one is lower. I have no measurement that explains why.', ground: { shape: 'spiral', gates: 2, airLanes: 1, floor: 0, road: 1.2, elevation: 'basin' }, lead: 'siege', rhythm: 'twin_peaks', twist: 'night_raid' },
  { name: 'Last Verse', subtitle: 'Stay to the end', wish: 'two gates, islands joined by long bridges, one air lane', notes: 'Everything at once, and then the Cantor.', brief: 'They have sent the one that speaks. Everything we have learned goes into this.', ground: { shape: 'islands', gates: 2, airLanes: 1, floor: 0, road: 1, elevation: 'auto' }, lead: 'pincer', rhythm: 'surges' },
];
const FIRST_WORDS = ['Quiet', 'Hollow', 'Amber', 'Distant', 'Second', 'Buried', 'Pale', 'Patient'];
const LAST_WORDS = ['Lanterns', 'Choir', 'Meridian', 'Harbour', 'Orchard', 'Parallel', 'Refrain', 'Watch'];

/** Arc slots used for n missions; the first and the last always play. */
const slots = (n: number): number[] => Array.from({ length: n }, (_, i) => (i === n - 1 ? 4 : i));

const say = (speaker: Speaker, text: string, cue?: string): DialogueLine => (cue ? { speaker, text, cue } : { speaker, text });

function templateTalk(m: Pick<ExpansionMission, 'name' | 'newTowers' | 'newEnemies'>, slot: number, last: boolean): Pick<ExpansionMission, 'briefing' | 'debriefWin' | 'debriefLoss' | 'dialogue'> {
  const tower = m.newTowers[0];
  const enemy = m.newEnemies.find((k) => ENEMIES[k].size !== 'boss');
  const briefing = [say('atlas', ARC[slot].brief, 'curious'), say('vesta', `This is ${m.name}, Warden. The cores are home and the lights are on. Walk the road with your eyes before you build.`, 'warm')];
  if (tower) briefing.push(say('rook', `I have signed out the ${TOWERS[tower].name} to you. ${TOWERS[tower].role}. Bring it back with the same number of parts.`, 'dry'));
  return {
    briefing,
    debriefWin: [
      say('vesta', 'The road is empty and the Hearth is lit. That was well held, Warden.', 'warm'),
      say('rook', last ? 'That is the last crate. I am almost sorry. Do not write that down.' : 'Everything still works. I will find out why.', 'dry'),
    ],
    debriefLoss: [
      say('vesta', 'The cage is empty. The other Hearths are holding tonight. We can take this one back.', 'grave'),
      say('rook', 'The parts are still good. Most of them are even still here.', 'dry'),
    ],
    dialogue: [
      { trigger: { on: 'missionStart' }, once: true, lines: [say('atlas', 'I finished this map an hour ago. It is already out of date. I find that exciting.', 'curious')] },
      ...(enemy ? [{ trigger: { on: 'firstSeen' as const, kind: enemy }, once: true, lines: [say('vesta', `That is a ${ENEMIES[enemy].name}. Watch how it moves before you spend anything on it.`)] }] : []),
      { trigger: { on: 'firstCoreTaken' }, once: true, lines: [say('vesta', 'A core is on the road. Stop the carrier and it will find its own way home.', 'urgent')] },
      ...(last ? [{ trigger: { on: 'bossSpawn' as const }, once: true, lines: [say('cantor', 'We came ourselves this time, Warden. It seemed the polite thing to do.', 'quiet')] }] : []),
      { trigger: { on: 'victory' }, once: true, lines: [say('vesta', 'It is quiet. Listen to that, Warden.', 'warm')] },
    ],
  };
}

const LENGTHS = { short: 0.75, normal: 1, long: 1.25 } as const;
/** The Cantor needs a budget this many waves deep, or an elite stands in for it. */
const FINALE_WAVES = 16;

function frame(id: string, count: number, i: number, step: Step, length: keyof typeof LENGTHS = 'normal'): Pick<ExpansionMission,
  'id' | 'size' | 'waveCount' | 'pace' | 'directorMode' | 'startFlux' | 'allowedTowers' | 'allowedEnemies' | 'newTowers' | 'newEnemies' | 'bossWaves'> {
  const t = count > 1 ? i / (count - 1) : 1;
  const last = i === count - 1;
  const waveCount = Math.round(clamp((8 + 8 * t) * LENGTHS[length], last ? FINALE_WAVES : 7, 20));
  return {
    id: `${id}m${i + 1}`,
    size: t < 0.34 ? 'small' : t < 0.9 ? 'medium' : 'large',
    waveCount,
    pace: t < 0.3 ? 'gentle' : t < 0.95 ? 'standard' : 'brutal',
    directorMode: 'adaptive',
    startFlux: Math.round((500 + 250 * t) / 10) * 10,
    allowedTowers: step.towers, allowedEnemies: step.enemies, newTowers: step.newTowers, newEnemies: step.newEnemies,
    bossWaves: last ? [waveCount - 1] : [],
  };
}

/** Biome the wish names, if any. */
function wishedBiome(prompt: string): BiomeId | undefined {
  const t = prompt.toLowerCase();
  const words: [RegExp, BiomeId][] = [
    [/jungle|forest|verdant|green|swamp/, 'verdant'], [/\bice|icy|snow|glacier|frozen|winter|arctic/, 'glacier'], [/desert|dune|\bsand/, 'dunes'],
    [/lava|volcan|caldera|magma|fire/, 'caldera'], [/\bspace\b|orbit|station|asteroid|\bmoon/, 'orbital'],
  ];
  return words.find(([re]) => re.test(t))?.[1];
}

/** The deterministic expansion: same prompt and seed, same result. */
export function templateExpansion(prompt: string, opts: Pick<ExpansionOptions, 'missions' | 'seed'> = {}): ExpansionOutline {
  const wish = plain(prompt, 600);
  const seed = opts.seed ?? hashString(wish || 'ember');
  const rng = new Rng(seed);
  const count = Math.round(clamp(finite(opts.missions) ?? 4, 3, 5));
  const id = `x${(seed >>> 0).toString(36)}`;
  const home = wishedBiome(wish);
  const others = rng.shuffle(BIOMES.filter((b) => b !== home));
  const steps = progression(count);
  const missions = slots(count).map((slot, i): ExpansionMission => {
    const base = frame(id, count, i, steps[i]);
    const arc = ARC[slot];
    const named = { ...base, name: arc.name, subtitle: arc.subtitle };
    return {
      ...named,
      ground: { ...arc.ground, sky: undefined, place: '' }, lead: arc.lead, rhythm: arc.rhythm, mutators: arc.twist ? [arc.twist] : [],
      biome: home && (i !== count - 2 || count < 4) ? home : others[i % others.length],
      mapWish: arc.wish, waveNotes: arc.notes,
      ...templateTalk(named, slot, i === count - 1),
    };
  });
  return {
    id, prompt: wish, missions, source: 'template', repairs: 0,
    name: `The ${rng.pick(FIRST_WORDS)} ${rng.pick(LAST_WORDS)}`,
    blurb: `ATLAS has found ${['three', 'four', 'five'][count - 3]} more Hearths past the edge of the map. Somebody ought to see whether the lights are still on.`,
  };
}

// ---------------------------------------------------------------------------------------------
// LLM
// ---------------------------------------------------------------------------------------------

const KINDS = `Tower ids: ${TOWER_KINDS.map((k) => `${k} (${TOWERS[k].role.toLowerCase()})`).join('; ')}.
Enemy ids: ${ENEMY_KINDS.filter((k) => ENEMIES[k].size !== 'boss').map((k) => `${k} (${ENEMIES[k].description.split('.')[0].toLowerCase()})`).join('; ')}. Boss of the last mission: the Cantor.`;

/** Twists a mission may carry. Left out: the ones that decide a mission alone (Glass Embers, Tower Tax) or that nobody would notice. */
const TWISTS = ['fog_of_war', 'iron_chorus', 'rich_veins', 'no_refunds', 'swift_tide', 'night_raid', 'undying_chorus', 'paragons', 'skeleton_crew', 'heavy_embers'] as const;
const THEME_GUIDE: Record<Theme, string> = {
  swarm: 'many small ones', column: 'marching infantry with heavies', siege: 'few, armoured, slow', raid: 'fast thieves', flight: 'through the air', pincer: 'from two gates at once',
};
const RHYTHM_GUIDE: Record<Rhythm, string> = { surges: 'peaks and rests', crescendo: 'builds without a break', twin_peaks: 'a great wave in the middle and one at the end', ambush: 'heavy from the first minute' };
const guide = (g: Record<string, string>): string => Object.entries(g).map(([k, v]) => `${k} (${v})`).join(', ');

/**
 * Who is on this Hearth. With a crew of the player's own (src/core/crew.ts) the expansion is written for them: their names, and
 * the voice of the Chorus is theirs too. The boss on the field stays the Cantor, which is a kind of enemy.
 */
const crewLine = (): string => (crewIsPlaying()
  ? `The Warden's crew on this Hearth: ${persona('vesta').name} (the tactical lead), ${persona('rook').name} (engineering and stores), ${persona('atlas').name} (survey). ${calledAs('cantor') === 'the Cantor' ? 'The Chorus speaks through the Cantor, endlessly polite.' : `Here the Chorus speaks through ${calledAs('cantor')}. ${calledAs('cantor')} is the enemy in this story, in earnest, and not one of the crew: she wants the Embers, and never helps, warns or sides with the Warden.`} The story is theirs: write it for these people.`
  : "The Warden's crew: VESTA (tactics, warm and exact), ROOK (engineering, sardonic), ATLAS (survey, curious).");

/** Functions, not constants: who holds the seats is known when the expansion is written. */
const PLAN_SYSTEM = (): string => `${WORLD_PRIMER}

You are ${crewIsPlaying() ? `${persona('atlas').name}, the surveyor of the Hearth` : 'ATLAS, the survey AI'}. You design short expansions for this game: a mini-campaign with one story arc, told in few words.

SETTING: remote Hearth stations on hostile worlds keep a shield lattice up over the colonies. The Chorus is a hive that sings across subspace and learns from every battle; its mouthpiece is the Cantor, endlessly polite. ${crewLine()}

${KINDS}

WORDS YOU BUILD WITH. The game makes exactly what you choose, so choose with care and never twice the same mission.
shape: ${ARCHETYPES.map((a) => `${a} (${ARCHETYPE_INFO[a].blurb})`).join('; ')}; own (you draw the road yourself, for a place none of these fits; at most one mission).
attack: ${guide(THEME_GUIDE)}.
rhythm: ${guide(RHYTHM_GUIDE)}.
twist: none, ${TWISTS.map((t) => `${t} (${MUTATORS_BY_ID[t].description.split(/[.;—]/)[0].trim().toLowerCase()})`).join(', ')}.

The Warden's wish is an order. Whatever it says about worlds, gates, shapes, open floor, enemies, towers to leave out or a boss goes into the fields below, for the mission it speaks of. Where it is vague, be inventive.
Make the arc specific: one odd, concrete mystery or problem that grows from mission to mission and is answered in the last. Names are two to four words, plain and evocative, never "Operation", never "The Last Stand". Start simple: no twist in the first mission. The last boss is the Cantor.

Reply in English with one JSON object, compact, without line breaks between fields:
{"name": "expansion name", "blurb": "two sentences for the menu", "withhold": ["tower ids the wish rules out, usually none"], "missions": [
 {"name": "", "subtitle": "at most 6 words", "story": "what happens here and what is learned; at most 40 words",
  "biome": "verdant|glacier|dunes|caldera|orbital", "place": "name of the site on the map, 2 to 3 words", "sky": "${WEATHERS.join('|')}",
  "shape": "", "gates": 1, "airLanes": 0, "floor": "none|some|wide (open floor to maze on)", "road": "short|normal|long", "ground": "flat|citadel|basin|shelf|mesa",
  "size": "small|medium|large", "length": "short|normal|long", "attack": "", "rhythm": "", "twist": "none",
  "newTowers": ["tower ids first available here"], "newEnemies": ["enemy ids first met here"],
  "mapWish": "the ground in at most 15 words", "waveNotes": "how the attacks should feel; at most 20 words"}]}
British spelling. No emoji or markdown.`;

const TALK_SYSTEM = (): string => `${WORLD_PRIMER}

${personaPrompt('vesta', 'rook', 'atlas', 'cantor')}

You write the dialogue of one mission. Few words, subtext, concrete details; every line moves the story or helps the player. The characters talk to the Warden and to each other. No speeches, no exposition dumps, no cliches. At most 26 words per line.
Beats are written before the battle is fought. Never claim something happened in it (a core taken, who got through, what did the killing) beyond what the trigger itself guarantees.
Mention only the towers and enemies listed for this mission. What you say about gates, air lanes and waves must match THE GROUND and THE ATTACK exactly.
${speechRules('vesta', 'rook', 'atlas', 'cantor').replace('Only state facts and numbers that are in the report. Never invent units, places or events.', 'Do not invent game mechanics, towers or enemy types.')}
${CUE_GUIDE}

Every line is {"speaker": "vesta|rook|atlas|cantor", "cue": "", "text": ""}.${crewIsPlaying() ? ` These ids are the seats: ${(['vesta', 'rook', 'atlas', 'cantor'] as const).map((s) => `"${s}" is ${calledAs(s)}`).join(', ')}.` : ''} Reply with one JSON object, compact, without line breaks or indentation:
{"briefing": [3 to 5 lines: the situation, the ground, the new threat or tower],
 "beats": [3 or 4 of {"on": "waveStart|waveClear|firstSeen|firstCoreTaken|coreLost|bossSpawn|victory", "wave": 1, "kind": "enemy id", "lines": [1 to 3 lines]}],
 "debriefWin": [2 to 3 lines: what it meant, a thread to the next mission],
 "debriefLoss": [1 to 2 lines: no blame]}
"wave" (1-based) only with waveStart and waveClear, "kind" only with firstSeen. ${calledAs('cantor').replace(/^the /, 'The ')} speaks in at most one beat, never in the briefing${crewIsPlaying() && calledAs('cantor') !== 'the Cantor' ? `, and only as the enemy: "we" in her mouth is the Chorus, never the crew, and she tells the Warden nothing that helps` : ''}.`;

const TRIGGERS = ['missionStart', 'waveStart', 'waveClear', 'firstSeen', 'firstCoreTaken', 'coreLost', 'bossSpawn', 'victory'] as const;
const SPEAKERS: readonly Speaker[] = ['vesta', 'rook', 'atlas', 'cantor'];

const kindsIn = <T extends string>(v: unknown, all: readonly T[]): T[] =>
  Array.isArray(v) ? [...new Set(v.map((k) => oneOf(k, all)).filter((k): k is T => k !== undefined))] : [];

function readLines(v: unknown, max: number, ban: readonly Speaker[] = []): DialogueLine[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, 12)
    .map((l) => {
      const speaker = isObject(l) ? oneOf(l.speaker, SPEAKERS) : undefined;
      return speaker && isObject(l) && !ban.includes(speaker) ? toLine(l.text, speaker, 32, l.cue) : null;
    })
    // A crew member in the enemy's seat does not speak for the defenders, whatever the model wrote for her.
    .filter((l): l is DialogueLine => l !== null && !(l.speaker === 'cantor' && crewIsPlaying() && calledAs('cantor') !== 'the Cantor' && sidesWithWarden(l.text)))
    .slice(0, max);
}

function readBeats(v: unknown, m: ExpansionMission): DialogueBeat[] {
  if (!Array.isArray(v)) return [];
  const out: DialogueBeat[] = [];
  const used = new Set<string>();
  for (const b of v.slice(0, 12)) {
    if (!isObject(b)) continue;
    const on = oneOf(b.on ?? b.trigger, TRIGGERS.map((t) => t.toLowerCase()));
    const trigger = TRIGGERS.find((t) => t.toLowerCase() === on);
    const lines = readLines(b.lines, 3);
    if (!trigger || !lines.length) continue;
    let made: DialogueBeat['trigger'];
    if (trigger === 'waveStart' || trigger === 'waveClear') {
      const wave = clamp(Math.round(finite(b.wave) ?? 1), 1, m.waveCount) - 1;
      made = { on: trigger, wave };
    } else if (trigger === 'firstSeen') {
      const kind = oneOf(b.kind, ENEMY_KINDS);
      if (!kind || !m.allowedEnemies.includes(kind)) continue;
      made = { on: trigger, kind };
    } else if (trigger === 'bossSpawn') {
      if (!m.bossWaves.length) continue;
      made = { on: trigger };
    } else made = { on: trigger };
    const key = JSON.stringify(made);
    if (used.has(key)) continue;
    used.add(key);
    out.push({ trigger: made, lines, once: true });
    if (out.length >= 5) break;
  }
  return out;
}

const title = (v: unknown, words: number, fallback: string): string => {
  const s = clampWords(plain(v, 80), words).replace(/[.:,;]+$/, '');
  return s.length >= 3 ? s : fallback;
};

/** Without these an attack would be one in name only. */
const LEAD_KINDS: Record<Theme, readonly EnemyKind[]> = { swarm: ['skitter'], column: ['thrall', 'husk'], siege: ['husk'], raid: ['dart'], flight: ['wisp'], pincer: ['thrall'] };
const FLOORS: Record<string, number> = { none: 0, some: 0.6, wide: 1 };
const ROADS: Record<string, number> = { short: 0.8, normal: 1, long: 1.25 };

function readGround(g: JsonObject, t: GroundPlan): GroundPlan {
  const count = (v: unknown, lo: number, hi: number, or: number): number => { const n = finite(v); return n === undefined ? or : Math.round(clamp(n, lo, hi)); };
  const shape = oneOf(g.shape, [...ARCHETYPES, 'own'] as const) ?? t.shape;
  const gates = count(g.gates, 1, 3, t.gates) as 1 | 2 | 3;
  return {
    shape,
    gates: shape === 'crossroads' && gates === 1 ? 2 : gates,
    airLanes: count(g.airLanes, 0, 3, t.airLanes),
    floor: Math.max(FLOORS[oneOf(g.floor, Object.keys(FLOORS)) ?? ''] ?? t.floor, shape === 'open_field' ? 0.6 : 0),
    road: ROADS[oneOf(g.road, Object.keys(ROADS)) ?? ''] ?? t.road,
    elevation: oneOf(g.ground, ELEVATION_STYLES) ?? t.elevation,
    sky: oneOf(g.sky, WEATHERS),
    place: title(g.place, 4, ''),
  };
}

/** Repair an arc reply onto the template. Null when there is nothing usable in it. */
export function readArc(raw: unknown, base: (count: number) => ExpansionOutline, fixed?: number): { outline: ExpansionOutline; stories: string[] } | null {
  if (!isObject(raw) || !Array.isArray(raw.missions)) return null;
  const given = raw.missions.filter(isObject).filter((m) => plain(m.name).length >= 3 || plain(m.mapWish).length > 8);
  if (given.length < 2) return null;
  const count = Math.round(clamp(fixed ?? given.length, 3, 5));
  const start = base(count);
  const leads = given.map((m) => oneOf(m.attack, THEME_NAMES));
  const withheld = kindsIn(raw.withhold, TOWER_KINDS).filter((k) => k !== 'sentry').slice(0, 4);
  const steps = progression(count, given.map((m, i) => ({
    towers: kindsIn(m.newTowers, TOWER_KINDS), enemies: [...kindsIn(m.newEnemies, ENEMY_KINDS), ...LEAD_KINDS[leads[i] ?? 'swarm']],
  })), withheld);
  const twists = new Set<string>();
  const names = new Set<string>();
  const missions = start.missions.map((t, i): ExpansionMission => {
    const g: JsonObject = given[i] ?? {};
    let name = title(g.name, 6, t.name);
    if (names.has(name.toLowerCase())) name = t.name;
    names.add(name.toLowerCase());
    const lead = leads[i] ?? t.lead;
    const ground = readGround(g, t.ground);
    if (lead === 'flight') ground.airLanes = Math.max(1, ground.airLanes);
    if (lead === 'pincer') ground.gates = Math.max(2, ground.gates) as 2 | 3;
    const twist = i > 0 ? oneOf(g.twist, TWISTS) : undefined;
    const fresh = twist && !twists.has(twist);
    if (fresh) twists.add(twist);
    const m: ExpansionMission = {
      ...t,
      ...frame(start.id, count, i, steps[i], oneOf(g.length, ['short', 'normal', 'long'] as const)),
      ground, lead, rhythm: oneOf(g.rhythm, RHYTHMS) ?? t.rhythm, mutators: fresh ? [twist] : [],
      size: oneOf(g.size, ['small', 'medium', 'large'] as const) ?? frame(start.id, count, i, steps[i]).size,
      name,
      subtitle: title(g.subtitle, 8, t.subtitle),
      biome: oneOf(g.biome, BIOMES) ?? t.biome,
      mapWish: clampWords(plain(g.mapWish, 300), 40) || t.mapWish,
      waveNotes: clampWords(plain(g.waveNotes, 300), 40) || t.waveNotes,
    };
    return { ...m, ...templateTalk(m, slots(count)[i], i === count - 1) };
  });
  return {
    outline: { ...start, name: title(raw.name, 6, start.name), blurb: clampWords(plain(raw.blurb, 400), 50) || start.blurb, missions, source: 'llm' },
    stories: missions.map((_, i) => clampWords(plain(given[i]?.story, 400), 60)),
  };
}

/** Kinds whose plain name is also an ordinary word only count when capitalised. */
const ORDINARY = new Set(['shade', 'husk', 'brood', 'dart', 'wisp', 'cantor', 'crusher', 'mender']);

/** Does the line name a tower or enemy this mission does not have? */
function outOfPlace(l: DialogueLine, m: Pick<ExpansionMission, 'allowedTowers' | 'allowedEnemies'>): boolean {
  const names = [
    ...TOWER_KINDS.filter((k) => !m.allowedTowers.includes(k)).map((k) => TOWERS[k].name),
    ...ENEMY_KINDS.filter((k) => !m.allowedEnemies.includes(k) && k !== 'cantor').flatMap((k) => (ORDINARY.has(k) ? [ENEMIES[k].name] : [ENEMIES[k].name, k])),
  ];
  return names.length > 0 && new RegExp(`\\b(${names.join('|')})s?\\b`).test(l.text);
}

/** Models like to send Darts down the air lane. */
const AIRBORNE = /\bair lanes?\b|\bairborne\b|\bfl(?:y|ies|ying)\b|\bflyers?\b/i;

/** Put a mission's written dialogue in place; parts that are missing keep the template. False if nothing was usable. */
export function applyTalk(m: ExpansionMission, raw: unknown): boolean {
  if (!isObject(raw)) return false;
  const fits = (l: DialogueLine): boolean => !outOfPlace(l, m);
  const briefing = readLines(raw.briefing, 6, ['cantor']).filter(fits);
  const beats = readBeats(raw.beats, m)
    .map((b) => ({ ...b, lines: b.lines.filter((l) => fits(l) && !(b.trigger.on === 'firstSeen' && !ENEMIES[b.trigger.kind].flying && AIRBORNE.test(l.text))) }))
    .filter((b) => b.lines.length);
  const win = readLines(raw.debriefWin, 4);
  const loss = readLines(raw.debriefLoss, 3);
  if (briefing.length >= 2) m.briefing = briefing;
  if (win.length) m.debriefWin = win;
  if (loss.length) m.debriefLoss = loss;
  if (beats.length) {
    const have = new Set(beats.map((b) => JSON.stringify(b.trigger)));
    m.dialogue = [...beats, ...m.dialogue.filter((b) => b.trigger.on !== 'missionStart' && !have.has(JSON.stringify(b.trigger)))].slice(0, 5);
  }
  return briefing.length >= 2 && beats.length > 0;
}

/** The JSON of a reply, also when the token limit cut it off. */
const objectOf = (res: { json?: unknown; text: string } | null): unknown => (res ? res.json ?? looseJson(res.text) : null);

/** Write an expansion from the Warden's wish. Always resolves to a complete, playable outline. */
export async function writeExpansion(client: AiClient, prompt: string, opts: ExpansionOptions = {}): Promise<ExpansionOutline> {
  const wish = plain(prompt, 600);
  const seed = opts.seed ?? hashString(`${wish}:${Date.now()}`);
  const log = (s: string): void => opts.onLog?.(s);
  const base = (count: number): ExpansionOutline => templateExpansion(prompt, { seed, missions: count });
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const want = opts.missions === undefined ? undefined : Math.round(clamp(finite(opts.missions) ?? 4, 3, 5));
  /** The template, when the model has nothing to say. */
  const fallBack = async (): Promise<ExpansionOutline> => {
    const o = base(want ?? 4);
    await opts.realise?.(o);
    return o;
  };
  let outline: ExpansionOutline | undefined;
  try {
    if (!modelReady(await client.status(), 'atlas')) return await fallBack();
    log(`${crewIsPlaying() ? persona('atlas').name : 'ATLAS'} is looking past the edge of the map.`);
    const chat = (system: string, user: string, maxTokens: number, temperature = 0.85): ReturnType<AiClient['chat']> =>
      client.chat({ messages: [{ role: 'system', content: system }, { role: 'user', content: user }], json: true, maxTokens, temperature, timeoutMs, tag: 'atlas', signal: opts.signal });
    let repairs = 0;
    let arc: ReturnType<typeof readArc> = null;
    for (let go = 0; go < 2 && !arc; go++) {
      if (go) { repairs++; log('That did not hold together. Drawing it again.'); }
      const plan = await chat(PLAN_SYSTEM(), `The Warden's wish: "${wish || 'surprise me'}".\nWrite ${want ?? 'three to five'} missions.`, 2600, go ? 0.5 : 0.85);
      arc = readArc(objectOf(plan), base, want);
    }
    if (!arc) return await fallBack();
    outline = arc.outline;
    const o = outline;
    const { stories } = arc;
    log(`Found it. I am calling this one "${o.name}".`);
    const facts = await opts.realise?.(o);
    let written = 0;
    const summary = o.missions.map((x, j) => `${j + 1}. ${x.name} (${x.biome}): ${stories[j] || x.waveNotes}`).join('\n');
    // Every mission sees the whole arc, so they can be written side by side: two at a time, because the player may be in
    // a mission meanwhile and the browser has only six connections to the game server.
    const write = async (m: ExpansionMission, i: number): Promise<void> => {
      const fresh = [
        m.newTowers.length ? `New towers: ${m.newTowers.map((k) => `${TOWERS[k].name} (${TOWERS[k].role.toLowerCase()})`).join(', ')}.` : '',
        m.newEnemies.length ? `New enemies: ${m.newEnemies.map((k) => `${k} = ${ENEMIES[k].name} (${ENEMIES[k].description.split('.')[0]})`).join(', ')}.` : '',
        `Enemies here: ${m.allowedEnemies.map((k) => `${k}${ENEMIES[k].flying ? ' (flies)' : ' (ground)'}`).join(', ')}. Towers here: ${m.allowedTowers.map((k) => `${TOWERS[k].name}${TOWERS[k].damageType && !TOWERS[k].targets.air ? ' (cannot hit flyers)' : ''}`).join(', ')}.`,
        `What beats them: ${m.allowedEnemies.map((k) => `${ENEMIES[k].name}: ${COUNTERS[k].tip}`).join('. ')}.`,
        ...m.mutators.map((id) => `The twist, which the briefing must mention: ${MUTATORS_BY_ID[id]?.name}. ${MUTATORS_BY_ID[id]?.description}`),
      ].filter(Boolean).join('\n');
      const last = i === o.missions.length - 1;
      const user = `EXPANSION: ${o.name}. ${o.blurb}\n${summary}\n\nWRITE MISSION ${i + 1}: ${m.name}, ${m.subtitle}. ${m.waveCount} waves.\nTHE GROUND: ${facts?.[i]?.ground ?? m.mapWish}\nTHE ATTACK: ${m.waveNotes} ${facts?.[i]?.attack ?? ''}\n${fresh}${last ? '\nThis is the finale: the Cantor itself comes in the last wave (use one bossSpawn beat). End the story.' : ''}`;
      for (let go = 0; go < 2; go++) {
        const talk = await chat(TALK_SYSTEM(), user, 1900, go ? 0.6 : 0.85);
        if (applyTalk(m, objectOf(talk))) { written++; break; }
        if (!talk) break; // no answer at all: asking again would only make the player wait twice
        if (!go) repairs++;
      }
      log(`${m.name}: ${stories[i] || m.waveNotes}`);
    };
    const waiting = o.missions.entries();
    const writer = async (): Promise<void> => { for (const [i, m] of waiting) await write(m, i); };
    await Promise.all([writer(), writer()]);
    o.repairs = repairs;
    if (written < o.missions.length) o.source = 'mixed';
    return o;
  } catch (e) {
    console.warn('[atlas] the expansion fell back to the template', e);
    if (outline) return { ...outline, source: 'mixed' };
    return base(want ?? 4);
  }
}
