/**
 * The shipped campaign: chapter list, 13 mission scripts and the unlock progression.
 *
 * allowedTowers / allowedAbilities / allowedEnemies / insightReward / codex unlocks are DERIVED here
 * from each draft's `unlocks`, `waveBrief.introduces` and `bosses`, so they can never disagree.
 */
import type {
  AbilityKind, CampaignDef, ChapterDef, EnemyKind, MapDef, MissionDef, TowerKind, WavePlan,
} from '../core/types';
import { missionInsightBase } from '../data';
import { CHAPTER_1 } from './missions/chapter1';
import { CHAPTER_2 } from './missions/chapter2';
import { CHAPTER_3 } from './missions/chapter3';
import { CHAPTER_4 } from './missions/chapter4';
import { CHAPTER_5 } from './missions/chapter5';
import type { MissionDraft, MissionScript } from './types';

/** Available from the first mission. */
export const STARTING_TOWERS: readonly TowerKind[] = ['sentry', 'scorch'];
export const STARTING_ABILITIES: readonly AbilityKind[] = [];
/** Profile.codex of a new player. Everything else arrives through MissionDef.unlocks.codex. */
export const STARTING_CODEX: readonly string[] = [
  'tower.sentry', 'tower.scorch', 'lore.the_vigil', 'lore.the_warden', 'lore.the_chorus',
];
/** Bosses are only legal in missions that name them. */
export const BOSS_KINDS: readonly EnemyKind[] = ['cantor', 'seraph'];

const DRAFTS: readonly (readonly MissionDraft[])[] = [CHAPTER_1, CHAPTER_2, CHAPTER_3, CHAPTER_4, CHAPTER_5];

function buildScripts(): MissionScript[] {
  const towers: TowerKind[] = [...STARTING_TOWERS];
  const abilities: AbilityKind[] = [...STARTING_ABILITIES];
  const enemies: EnemyKind[] = [];
  const out: MissionScript[] = [];
  DRAFTS.forEach((drafts, ch) => {
    for (const draft of drafts) {
      const { bosses = [], ...rest } = draft;
      const introduces = draft.waveBrief.introduces;
      enemies.push(...introduces.filter((k) => !BOSS_KINDS.includes(k)));
      const gained = draft.unlocks ?? {};
      out.push({
        ...rest,
        chapter: ch + 1,
        index: out.length,
        allowedTowers: [...towers],
        allowedAbilities: [...abilities],
        allowedEnemies: [...enemies, ...bosses],
        insightReward: missionInsightBase(out.length),
        unlocks: {
          ...gained,
          codex: [
            ...(gained.codex ?? []),
            ...(gained.towers ?? []).map((k) => `tower.${k}`),
            ...introduces.map((k) => `enemy.${k}`),
          ],
        },
      });
      towers.push(...(gained.towers ?? []));
      abilities.push(...(gained.abilities ?? []));
    }
  });
  return out;
}

export const MISSION_SCRIPTS: readonly MissionScript[] = buildScripts();

export const MISSION_SCRIPTS_BY_ID: Readonly<Record<string, MissionScript>> = Object.fromEntries(
  MISSION_SCRIPTS.map((m) => [m.id, m]),
);

const idsOf = (chapter: number): string[] => DRAFTS[chapter - 1].map((m) => m.id);

export const CHAPTERS: readonly ChapterDef[] = [
  {
    id: 1, name: 'Verdant Reach', biome: 'verdant', missions: idsOf(1),
    blurb: 'Green hills, long grass, a quiet first posting. The raids at the gate are small and regular. ATLAS thinks they are too regular.',
  },
  {
    id: 2, name: 'Glacier Line', biome: 'glacier', missions: idsOf(2),
    blurb: 'Three Hearths strung across the ice. The Chorus has begun to choose its attacks, and to introduce itself.',
  },
  {
    id: 3, name: 'Dune Sea', biome: 'dunes', missions: idsOf(3),
    blurb: 'Two Hearths in the sand, and beyond them a third that has been dark for nine years. ROOK knows where the breaker is.',
  },
  {
    id: 4, name: 'Caldera Forge', biome: 'caldera', missions: idsOf(4),
    blurb: 'Embers are made here, one every two years. The Chorus takes them and they go out. It would like to know why.',
  },
  {
    id: 5, name: 'Orbital Hearth', biome: 'orbital', missions: idsOf(5),
    blurb: 'Thirteen Hearths lit, one song to hear. Stay to the end.',
  },
];

export const CAMPAIGN_META: Pick<CampaignDef, 'id' | 'name' | 'blurb' | 'origin'> = {
  id: 'main',
  name: 'Ember Vigil',
  blurb: 'Thirteen Hearths guard the light of nineteen colonies. Something in the dark keeps coming for it, and it always says please.',
  origin: 'core',
};

/**
 * Before this mission index the Chorus has not spoken to anyone, apart from the scripted line that
 * ends c1m3. Runners should mute Cantor barks and director taunts in earlier campaign missions.
 */
export const CANTOR_SPEAKS_FROM_INDEX = 3;

/**
 * Combine a script with a map and waves into the contract type. A hand-drawn map (`authored`) that has an env was
 * looked at with it, so that env stands and what it leaves out comes from the biome preset; the script's env is for
 * generated maps and for authored ones without their own.
 */
export function missionFromScript(script: MissionScript, map: MapDef, waves: WavePlan[], authored = false): MissionDef {
  const { mapBrief: _map, waveBrief: _waves, env, ...rest } = script;
  return { ...rest, map: { ...map, env: authored && map.env ? { ...map.env } : { ...map.env, ...env } }, waves };
}
