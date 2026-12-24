/**
 * Content-module types. Everything here is plain data built on the contracts in src/core.
 *
 * Wave numbers everywhere in this module (dialogue triggers, envEvents, bossWaves) are 0-BASED,
 * matching WavePlan.index. "Wave 1" on the HUD is wave 0 here.
 */
import type {
  DialogueBeat, DialogueLine, DialogueTrigger, EnemyKind, EnvSettings, MissionDef, Speaker, TowerKind,
} from '../core/types';

export interface MapBrief {
  size: 'small' | 'medium' | 'large';
  entrances: number;
  exits: number;
  airLanes: number;
  /** MapDef.coreCount. Dialogue on `coreLost { remaining }` assumes this number. */
  cores: number;
  /** Prefer a name from ARCHETYPES in src/mapgen/archetypes.ts so a procedural stand-in can be generated. */
  archetype: string;
  /** Free text for whoever draws the map: mazing field, plateaus, choke points, where the Hearth sits. */
  features: string;
}

export interface WaveBrief {
  count: number;
  pace: string;
  /** 0-based wave indices in which a boss walks (or flies). */
  bossWaves: number[];
  /** Kinds the campaign has never shown before this mission. */
  introduces: EnemyKind[];
  notes: string;
}

/** A campaign mission minus the parts authored later (map, waves). */
export type MissionScript = Omit<MissionDef, 'map' | 'waves'> & {
  /** Opening environment. MissionDef has no slot for it: missionFromScript() writes it to `map.env`,
   *  unless a hand-drawn map brings its own. */
  env: EnvSettings;
  mapBrief: MapBrief;
  waveBrief: WaveBrief;
};

/**
 * What the chapter files write by hand. campaign.ts derives the rest (chapter, index, allowed
 * lists, insight, codex unlocks) so that the unlock order has one source of truth.
 */
export type MissionDraft = Omit<
  MissionScript,
  'chapter' | 'index' | 'allowedTowers' | 'allowedAbilities' | 'allowedEnemies' | 'insightReward'
> & {
  /** Boss kinds permitted in this mission. */
  bosses?: EnemyKind[];
};

/** Delivery cues used by this module's lines. */
export type Cue = 'urgent' | 'dry' | 'warm' | 'amused' | 'grave' | 'quiet' | 'curious';

type Say = (text: string, cue?: Cue) => DialogueLine;
const say = (speaker: Speaker): Say => (text, cue) => (cue ? { speaker, text, cue } : { speaker, text });

export const vesta = say('vesta');
export const rook = say('rook');
export const atlas = say('atlas');
export const cantor = say('cantor');

/** One dialogue beat. All campaign beats play once per mission attempt. */
export const beat = (trigger: DialogueTrigger, ...lines: DialogueLine[]): DialogueBeat => ({ trigger, lines, once: true });

export type CodexCategory = 'tower' | 'enemy' | 'lore';

export interface CodexEntry {
  /** 'tower.sentry', 'enemy.skitter', 'lore.the_vigil': the strings stored in Profile.codex. */
  id: string;
  category: CodexCategory;
  title: string;
  subtitle: string;
  /** Who filed the entry, in-universe. */
  author: string;
  /** 2–4 paragraphs. */
  body: string[];
  tower?: TowerKind;
  enemy?: EnemyKind;
}

export type TipKind = 'mechanic' | 'flavour';

export interface Tip {
  text: string;
  kind: TipKind;
  /** Shown as attribution when present. */
  speaker?: Speaker;
}
