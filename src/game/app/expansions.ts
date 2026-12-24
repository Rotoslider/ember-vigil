/** ATLAS expansions: outline → maps → waves → CampaignDef, saved as 'expansions/<id>' and listed on boot. */
import type { AiClient } from '../../core/ai';
import type { CampaignDef, ChapterDef, EnemyKind, MapDef, MissionDef, WavePlan } from '../../core/types';
import type { ExpansionState } from '../../core/ui';
import { clamp01, hashString } from '../../core/util';
import { gateName, writeExpansion } from '../../ai';
import type { ExpansionMission, ExpansionOutline, MissionFacts } from '../../ai';
import { ENEMIES, missionInsightBase } from '../../data';
import { generateScriptedWaves } from '../../director';
import { atlasGenerateMap, generateMap, moodFor, validateMap } from '../../mapgen';
import { withoutCalderaFog } from './fog';

const PREFIX = 'expansions/';
const DOC_VERSION = 1;
/** The commission being written or last failed; not under PREFIX, which lists finished campaigns. */
const JOB_KEY = 'expansion-job';
const JOB_LOG = 20;
/** The model reports no progress: the bar approaches its end with this time constant. */
const WRITING_SECONDS = 60;

export interface ExpansionHooks {
  onLog(line: string): void;
  onProgress(fraction: number): void;
}

function wavesFor(m: ExpansionMission, map: MapDef): WavePlan[] {
  return generateScriptedWaves({
    waveCount: m.waveCount, difficulty: 'warden', allowedEnemies: m.allowedEnemies, // the sim scales by difficulty
    entrances: map.entrances.map((e) => e.id), airLanes: (map.airLanes ?? []).map((l) => l.id),
    seed: hashString(`${m.id}:waves`), bossWaves: m.bossWaves, pace: m.pace, lead: m.lead, rhythm: m.rhythm,
  });
}

function toMission(m: ExpansionMission, map: MapDef, waves: WavePlan[], chapter: number, index: number): MissionDef {
  return {
    id: m.id, chapter, index, name: m.name, subtitle: m.subtitle,
    map: { ...map, name: map.name || m.name }, waves,
    directorMode: m.directorMode, startFlux: m.startFlux, mutators: m.mutators,
    allowedTowers: m.allowedTowers, allowedAbilities: ['orbital_lance', 'overclock', 'recall_pulse'], allowedEnemies: m.allowedEnemies,
    briefing: m.briefing, debriefWin: m.debriefWin, debriefLoss: m.debriefLoss, dialogue: m.dialogue,
    interWaveTime: 25, insightReward: missionInsightBase(index),
  };
}

/** The ground as ordered, carried out by the generator; only a road ATLAS draws itself needs the model again. */
async function mapFor(ai: AiClient, m: ExpansionMission, seed: number): Promise<MapDef> {
  const g = m.ground;
  const params = { openField: g.floor, pathLength: g.road, elevation: g.elevation };
  if (g.shape === 'own') {
    try {
      const wish = `${g.gates} gates, ${g.airLanes || 'no'} air lanes. ${m.mapWish}`;
      const map = await atlasGenerateMap(ai, {
        mapSource: 'atlas', seed, biome: m.biome, size: m.size, waves: m.waveCount, difficulty: 'warden', mutators: [], directorMode: 'adaptive', prompt: wish,
      });
      return g.place ? { ...map, name: g.place } : map;
    } catch (e) { console.warn('[app] expansion map failed, generating one', e); }
  }
  return generateMap({
    seed, biome: m.biome, size: m.size, archetype: g.shape === 'own' ? undefined : g.shape, entrances: g.gates, airLanes: g.airLanes, params,
    mood: moodFor(m.biome, g.sky), name: g.place || undefined, lore: m.mapWish, author: 'atlas',
  });
}

const listed = (items: readonly string[]): string => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0] ?? '');

/** What the dialogue may say about the ground and the attack: read from the finished map and script. */
export function factsOf(m: Pick<ExpansionMission, 'lead' | 'rhythm'>, map: MapDef, waves: readonly WavePlan[]): MissionFacts {
  const at = { entrances: map.entrances.map((e) => ({ id: e.id, x: e.x, z: e.z, pathLength: 0 })), hearth: map.hearth };
  const gates = map.entrances.map((e) => gateName(at, e.id));
  const floor = map.cells.reduce((n, row) => n + row.split('o').length - 1, 0);
  const lanes = map.airLanes?.length ?? 0;
  const seen = new Set<EnemyKind>();
  const debuts: string[] = [];
  for (const w of waves) for (const g of w.groups) if (!seen.has(g.kind)) { seen.add(g.kind); debuts.push(`${ENEMIES[g.kind].name} in wave ${w.index + 1}`); }
  const first = waves[0]?.groups[0];
  return {
    ground: `${map.name}. ${map.entrances.length === 1 ? 'One gate' : `${map.entrances.length} gates: ${listed(gates)}`}. ${lanes ? `${lanes} air lane${lanes > 1 ? 's' : ''}` : 'No air lane'}. ${floor > 20 ? 'A wide open floor where the Warden may build walls of towers to lengthen the road.' : 'The road is fixed; towers stand beside it.'} ${(map.meta?.description ?? '').split(' · ').filter((x) => floor > 20 || !/open floor/.test(x)).join(', ')}`,
    attack: `Style: ${m.lead}, ${m.rhythm.replace('_', ' ')}. Wave 1 is ${first ? `a few ${ENEMIES[first.kind].name}s from ${gateName(at, first.entrance)}` : 'small'}; numbers change with the difficulty, so never count them. First seen: ${debuts.join(', ')}.`,
  };
}

/** One chapter per run of missions on the same world. */
function chaptersOf(outline: ExpansionOutline): { chapters: ChapterDef[]; chapterOf: number[] } {
  const chapters: ChapterDef[] = [];
  const chapterOf = outline.missions.map((m) => {
    let last = chapters[chapters.length - 1];
    if (!last || last.biome !== m.biome) {
      last = { id: chapters.length + 1, name: m.name, biome: m.biome, blurb: m.subtitle, missions: [] };
      chapters.push(last);
    }
    last.missions.push(m.id);
    return last.id;
  });
  return { chapters, chapterOf };
}

const COUNT_WORDS = ['one', 'two', 'three', 'four', 'five', 'six'];
/** "Four missions on a frozen moon": how many the wish asks for, if it says so (the writer keeps to 3–5). */
export function askedMissions(prompt: string): number | undefined {
  const m = /\b(\d{1,2}|one|two|three|four|five|six)\s+(?:[a-z-]+\s+){0,2}missions?\b/i.exec(prompt);
  if (!m) return undefined;
  const word = COUNT_WORDS.indexOf(m[1].toLowerCase());
  return word >= 0 ? word + 1 : Number(m[1]);
}

export async function createExpansion(ai: AiClient, prompt: string, hooks: ExpansionHooks): Promise<CampaignDef> {
  const seed = (hashString(prompt) ^ Date.now()) >>> 0; // asking twice gives two different campaigns
  const started = performance.now();
  const creep = setInterval(() => {
    const t = (performance.now() - started) / 1000;
    hooks.onProgress(0.95 * (1 - Math.exp(-t / WRITING_SECONDS)));
  }, 500);
  const mapSeed = (i: number): number => (seed + (i + 1) * 104729) >>> 0;
  let made: { map: MapDef; waves: WavePlan[] }[] = [];
  /** Maps and waves as soon as the plan stands: the dialogue is written about what is really there. */
  const realise = async (outline: ExpansionOutline): Promise<MissionFacts[]> => {
    made = [];
    for (const [i, m] of outline.missions.entries()) {
      hooks.onLog(`Surveying the ground for ${m.name}.`);
      const map = await mapFor(ai, m, mapSeed(i));
      made.push({ map, waves: wavesFor(m, map) });
    }
    return outline.missions.map((m, i) => factsOf(m, made[i].map, made[i].waves));
  };
  let outline: ExpansionOutline;
  try {
    outline = await writeExpansion(ai, prompt, { seed, missions: askedMissions(prompt), onLog: hooks.onLog, realise });
    if (made.length !== outline.missions.length) await realise(outline);
    if (outline.source === 'template') hooks.onLog('The deep model did not answer. I have drawn this one from the old charts instead.');
  } finally {
    clearInterval(creep);
  }
  const { chapters, chapterOf } = chaptersOf(outline);
  const missions = outline.missions.map((m, i) => toMission(m, made[i].map, made[i].waves, chapterOf[i], i));
  hooks.onProgress(1);
  return { id: outline.id, name: outline.name, blurb: outline.blurb, chapters, missions, origin: 'atlas' };
}

export async function saveExpansion(ai: AiClient, campaign: CampaignDef): Promise<boolean> {
  return ai.store.set(`${PREFIX}${campaign.id}`, { version: DOC_VERSION, created: new Date().toISOString(), campaign });
}

/** The campaigns with a new expansion among them: newest first, as `loadExpansions` lists them. The menus open the first. */
export function withExpansion(list: readonly CampaignDef[], made: CampaignDef): CampaignDef[] {
  const rest = list.filter((c) => c.id !== made.id);
  return [...rest.filter((c) => c.origin !== 'atlas'), made, ...rest.filter((c) => c.origin === 'atlas')];
}

/** Saved expansions, newest first. Documents that no longer make sense are skipped, never deleted. */
export async function loadExpansions(ai: AiClient): Promise<CampaignDef[]> {
  const keys = await ai.store.list(PREFIX);
  const docs = await Promise.all(keys.map(async (key) => {
    try {
      const doc = await ai.store.get<{ created?: string; campaign?: CampaignDef }>(key);
      if (!doc?.campaign || !isPlayable(doc.campaign)) throw new Error('unreadable document');
      return { created: doc.created ?? '', campaign: doc.campaign };
    } catch (e) {
      console.warn(`[app] skipping ${key}`, e);
      return null;
    }
  }));
  return docs.filter((d) => d !== null).sort((a, b) => b.created.localeCompare(a.created)).map((d) => ({ ...d.campaign, missions: d.campaign.missions.map(withoutCalderaFog), origin: 'atlas' as const }));
}

/** Remember the commission across a reload (at the start and when it fails); null once it is written. */
export async function saveJob(ai: AiClient, job: ExpansionState | null): Promise<void> {
  try {
    if (job) await ai.store.set(JOB_KEY, { ...job, log: job.log.slice(-JOB_LOG) });
    else await ai.store.remove(JOB_KEY);
  } catch (e) { console.warn('[app] the commission could not be remembered', e); }
}

/** A commission that failed, or that a reload cut short: always 'failed', so the screen offers to try again. */
export async function loadJob(ai: AiClient): Promise<ExpansionState | null> {
  const raw = await ai.store.get<Partial<Record<keyof ExpansionState, unknown>>>(JOB_KEY);
  if (!raw || typeof raw !== 'object' || typeof raw.prompt !== 'string' || !raw.prompt.trim()) return null;
  return {
    status: 'failed', prompt: raw.prompt.trim(),
    progress: typeof raw.progress === 'number' && Number.isFinite(raw.progress) ? clamp01(raw.progress) : 0,
    log: Array.isArray(raw.log) ? raw.log.filter((l): l is string => typeof l === 'string').slice(-JOB_LOG) : [],
    error: raw.status === 'failed' && typeof raw.error === 'string' ? raw.error : 'The page closed while ATLAS was writing. Try again to start over.',
  };
}

function isPlayable(c: CampaignDef): boolean {
  return typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.chapters) && Array.isArray(c.missions) && c.missions.length > 0 &&
    c.missions.every((m) => typeof m.id === 'string' && Array.isArray(m.waves) && Array.isArray(m.briefing) && Array.isArray(m.allowedTowers) && validateMap(m.map).ok);
}
