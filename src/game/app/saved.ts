/**
 * A battle that was saved and left, to be taken up again later: on another day, after the browser or the server was closed.
 * It is kept in the game's store (one document, so one battle at a time) and holds everything the battle is: the launch with its
 * map and waves, the simulation as it stood, what the Chorus had answered, the comms log, and what the modules gave to be carried
 * over. rescue.ts does the same for a page that has to be loaded again, through sessionStorage and for half an hour.
 *
 * Nothing read from the store is trusted. A save of another format, or one whose simulation is of another version, is refused in
 * plain words and can only be discarded; whether the simulation really takes it is tried by the session before anything is built
 * (mission/session.ts).
 */
import type { CommsEntry, DebriefData, SavedBattleInfo } from '../../core/ui';
import { DIFFICULTIES } from '../../core/types';
import type { SimSnapshot } from '../../sim';
import type { MissionLaunch } from '../types';

export const SAVED_KEY = 'savedBattle';
/** Counted up when a save of before can no longer be read. */
export const SAVE_FORMAT = 1;
/** The version of the simulation's snapshots that this game restores (sim/types.ts). */
const SNAPSHOT_VERSION = 1;
/** Lines of the comms log that come back with the battle. */
const COMMS_KEPT = 80;

export const REFUSED_OLD = 'It was saved by another version of the game and cannot be continued.';
export const REFUSED_BROKEN = 'It cannot be read any more.';

export type SavedLine = Pick<CommsEntry, 'speaker' | 'text' | 'kind'>;

export interface SavedBattle {
  format: number;
  /** When it was saved. */
  at: string;
  launch: MissionLaunch;
  snap: SimSnapshot;
  chorusLog: DebriefData['chorusLog'];
  comms: SavedLine[];
  /** What the mission's modules gave to be carried over (MissionModule.carry). */
  carried: Record<string, unknown>;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);

export function makeSaved(launch: MissionLaunch, snap: SimSnapshot, more: { chorusLog?: DebriefData['chorusLog']; comms?: readonly SavedLine[]; carried?: Record<string, unknown> } = {}, now = new Date()): SavedBattle {
  // What was carried into this battle belongs to the save it came from: the modules say again what is to be carried now.
  const { carried: _before, ...plain } = launch;
  return {
    format: SAVE_FORMAT, at: now.toISOString(), launch: plain, snap,
    chorusLog: [...(more.chorusLog ?? [])],
    comms: (more.comms ?? []).slice(-COMMS_KEPT).map(({ speaker, text, kind }) => ({ speaker, text, kind })),
    carried: { ...(more.carried ?? {}) },
  };
}

/** What the menus say of a saved battle. Worked out from the battle itself, never from a description beside it. */
export function aboutSaved(b: Pick<SavedBattle, 'launch' | 'snap' | 'at'>): SavedBattleInfo {
  const st = b.snap.state;
  const cores = st.coreCounts;
  return {
    mission: b.launch.mission.name, mode: b.launch.mode, difficulty: b.launch.difficulty,
    wave: count(st.wave.index + 1), waves: count(b.launch.waveCount),
    embersKept: count(cores.total - cores.lost), embersTotal: count(cores.total),
    timeSec: count(st.time), savedAt: b.at,
  };
}

/** Of a save that is refused: as much as can still be said of it. */
function aboutRefused(raw: Obj, refused: string): SavedBattleInfo {
  const launch = isObj(raw.launch) ? raw.launch : {};
  const mission = isObj(launch.mission) && typeof launch.mission.name === 'string' ? launch.mission.name : 'A saved battle';
  const mode = launch.mode === 'campaign' || launch.mode === 'expansion' ? launch.mode : 'skirmish';
  const difficulty = DIFFICULTIES.find((d) => d === launch.difficulty) ?? 'warden';
  return { mission, mode, difficulty, wave: 0, waves: 0, embersKept: 0, embersTotal: 0, timeSec: 0, savedAt: typeof raw.at === 'string' ? raw.at : '', refused };
}

export type ReadSaved = { battle: SavedBattle; about: SavedBattleInfo } | { battle: null; about: SavedBattleInfo };

/** The saved battle in what the store returned: one that can be taken up, one that is refused (and why), or none. */
export function readSaved(raw: unknown): ReadSaved | null {
  if (!isObj(raw)) return null;
  if (raw.format !== SAVE_FORMAT) return { battle: null, about: aboutRefused(raw, REFUSED_OLD) };
  const { launch, snap } = raw;
  if (!isObj(snap) || !isObj(launch)) return { battle: null, about: aboutRefused(raw, REFUSED_BROKEN) };
  if (snap.version !== SNAPSHOT_VERSION) return { battle: null, about: aboutRefused(raw, REFUSED_OLD) };
  const mission = launch.mission;
  const map = isObj(mission) ? mission.map : null;
  const st = snap.state;
  const whole = isObj(mission) && typeof mission.name === 'string' && isObj(map) && typeof map.id === 'string' && snap.mapId === map.id
    && isObj(st) && isObj(st.wave) && typeof st.wave.index === 'number' && typeof st.time === 'number' && isObj(st.coreCounts) && st.outcome === 'playing'
    && (launch.mode === 'campaign' || launch.mode === 'skirmish' || launch.mode === 'expansion') && DIFFICULTIES.some((d) => d === launch.difficulty);
  if (!whole) return { battle: null, about: aboutRefused(raw, REFUSED_BROKEN) };
  const line = (c: unknown): c is SavedLine => isObj(c) && typeof c.speaker === 'string' && typeof c.text === 'string' && typeof c.kind === 'string';
  const battle: SavedBattle = {
    format: SAVE_FORMAT, at: typeof raw.at === 'string' ? raw.at : '',
    launch: launch as unknown as MissionLaunch, snap: snap as unknown as SimSnapshot,
    chorusLog: Array.isArray(raw.chorusLog) ? (raw.chorusLog as DebriefData['chorusLog']) : [],
    comms: Array.isArray(raw.comms) ? raw.comms.filter(line).slice(-COMMS_KEPT) : [],
    carried: isObj(raw.carried) ? raw.carried : {},
  };
  return { battle, about: aboutSaved(battle) };
}
