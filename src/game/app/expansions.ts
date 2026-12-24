/** ATLAS expansions: outline → maps → waves → CampaignDef, saved as 'expansions/<id>' and listed on boot. */
import type { AiClient } from '../../core/ai';
import type { CampaignDef, ChapterDef, MapDef, MissionDef } from '../../core/types';
import type { ExpansionState } from '../../core/ui';
import { clamp01, hashString } from '../../core/util';
import { writeExpansion } from '../../ai';
import type { ExpansionMission, ExpansionOutline } from '../../ai';
import { missionInsightBase } from '../../data';
import { generateScriptedWaves } from '../../director';
import { atlasGenerateMap, generateMap, validateMap } from '../../mapgen';
import { withoutCalderaFog } from './campaign';

const PREFIX = 'expansions/';
const DOC_VERSION = 1;
/** The commission being written or last failed; not under PREFIX, which lists finished campaigns. */
const JOB_KEY = 'expansion-job';
const JOB_LOG = 20;
/** Share of the progress bar spent on the outline (about a minute) before the maps begin. */
const OUTLINE_SHARE = 0.55;
/** The outline has no progress of its own: the bar approaches its share with this time constant. */
const OUTLINE_SECONDS = 40;

export interface ExpansionHooks {
  onLog(line: string): void;
  onProgress(fraction: number): void;
}

function toMission(m: ExpansionMission, map: MapDef, chapter: number, index: number): MissionDef {
  return {
    id: m.id, chapter, index, name: m.name, subtitle: m.subtitle,
    map: { ...map, name: map.name || m.name },
    waves: generateScriptedWaves({
      waveCount: m.waveCount, difficulty: 'warden', allowedEnemies: m.allowedEnemies, // the sim scales by difficulty
      entrances: map.entrances.map((e) => e.id), airLanes: (map.airLanes ?? []).map((l) => l.id),
      seed: hashString(`${m.id}:waves`), bossWaves: m.bossWaves, pace: m.pace,
    }),
    directorMode: m.directorMode, startFlux: m.startFlux,
    allowedTowers: m.allowedTowers, allowedAbilities: ['orbital_lance', 'overclock', 'recall_pulse'], allowedEnemies: m.allowedEnemies,
    briefing: m.briefing, debriefWin: m.debriefWin, debriefLoss: m.debriefLoss, dialogue: m.dialogue,
    interWaveTime: 25, insightReward: missionInsightBase(index),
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
    hooks.onProgress(OUTLINE_SHARE * 0.95 * (1 - Math.exp(-t / OUTLINE_SECONDS)));
  }, 500);
  let outline: ExpansionOutline;
  try {
    outline = await writeExpansion(ai, prompt, { seed, missions: askedMissions(prompt), onLog: hooks.onLog });
  } finally {
    clearInterval(creep);
  }
  hooks.onProgress(OUTLINE_SHARE);

  const { chapters, chapterOf } = chaptersOf(outline);
  const missions: MissionDef[] = [];
  for (const [i, m] of outline.missions.entries()) {
    const mapSeed = (seed + (i + 1) * 104729) >>> 0;
    hooks.onLog(`Surveying the ground for ${m.name}.`);
    let map: MapDef;
    try {
      map = await atlasGenerateMap(ai, {
        mapSource: 'atlas', seed: mapSeed, biome: m.biome, size: m.size, waves: m.waveCount, difficulty: 'warden',
        mutators: [], directorMode: 'adaptive', prompt: m.mapWish,
      });
    } catch (e) {
      console.warn('[app] expansion map failed, generating one', e);
      map = generateMap({ seed: mapSeed, biome: m.biome, size: m.size });
    }
    missions.push(toMission(m, map, chapterOf[i], i));
    hooks.onProgress(OUTLINE_SHARE + ((1 - OUTLINE_SHARE) * (i + 1)) / outline.missions.length);
  }
  return { id: outline.id, name: outline.name, blurb: outline.blurb, chapters, missions, origin: 'atlas' };
}

export async function saveExpansion(ai: AiClient, campaign: CampaignDef): Promise<boolean> {
  return ai.store.set(`${PREFIX}${campaign.id}`, { version: DOC_VERSION, created: new Date().toISOString(), campaign });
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
