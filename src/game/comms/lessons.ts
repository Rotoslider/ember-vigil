/**
 * The crew learns from its battles (src/ai/lessons.ts): this module is the game's side of it.
 *
 * Before a battle it reads what the members have written down so far (`crewLessons2` in the game's store) and hands each seat
 * the list of the member who holds it, so that her persona carries it (core/crew.ts `setLearned`). During the battle it keeps
 * what the facts need and the simulation does not keep by itself: in which wave Embers left, where, and with which kind of
 * enemy, and what sat in the bank when a wave began. After the battle, won, lost, or ended by the Warden once its first wave was over, each member
 * writes one or two lessons on the model of her seat, one after the other, and the store is written. The debrief does not
 * wait for that, and without a language model nothing is written.
 *
 * It also asks for what each member keeps at home for this game, where the crew file has that read (server/playbook.ts), and
 * holds it for this battle only.
 *
 * It is the first module of a battle, so that every later one already speaks with the lessons at hand.
 */
import { SEATS, crewIsPlaying, crewMember, setLearned, setPlaybooks, type Seat } from '../../core/crew';
import { ENEMY_KINDS } from '../../core/types';
import type { EnemyKind, TowerKind } from '../../core/types';
import { LESSONS_KEY, askLessons, learnedView, lessonsOf, lessonsRequest, placeName, readLessons, withLessons, type CrewLessons, type LessonFacts } from '../../ai';
import type { SimEvent, SimSummary } from '../../sim';
import type { MissionModule, MissionRuntime } from '../types';

const IDLE: MissionModule = { onEvents() {}, update() {}, resync() {}, dispose() {} };
/** How long a battle waits for the members' own playbooks from home. */
const PLAYBOOK_WAIT_MS = 6000;
/** How long a new battle waits for the lessons of the one before, which may still be being written. */
const WAIT_FOR_LAST_MS = 8000;

/** The writing after the last battle, for the next one to wait on. One page, one crew: a single slot is enough. */
let writing: Promise<void> = Promise.resolve();
/** For tests: the writing that is under way. */
export const lessonsWritten = (): Promise<void> => writing;

interface Tally { losses: { wave: number; embers: number; where: string; kind?: EnemyKind }[]; banks: { wave: number; flux: number }[] }
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** The tally that a saved battle brought along (MissionModule.carry); nothing of it is trusted. */
function carriedTally(raw: unknown): Tally {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as { losses?: unknown; banks?: unknown };
  const rows = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null) : []);
  return {
    losses: rows(r.losses).map((l) => {
      const kind = ENEMY_KINDS.find((k) => k === l.kind);
      return { wave: Math.max(1, Math.round(num(l.wave))), embers: Math.max(1, Math.round(num(l.embers))), where: typeof l.where === 'string' ? l.where.slice(0, 60) : 'on the field', ...(kind ? { kind } : {}) };
    }).slice(0, 60),
    banks: rows(r.banks).map((b) => ({ wave: Math.max(1, Math.round(num(b.wave))), flux: Math.max(0, num(b.flux)) })).slice(0, 200),
  };
}

export async function createLessonsModule(rt: MissionRuntime): Promise<MissionModule> {
  // Only where a crew of the player's own speaks: the cast learns nothing, and brings nothing along.
  if (!crewIsPlaying()) { setLearned(null); setPlaybooks(null); return IDLE; }
  const { sim, launch } = rt;
  const { ai, ui } = rt.services;
  const map = launch.mission.map;
  const ground = { entrances: map.entrances.map((e) => ({ id: e.id, x: e.x, z: e.z })), hearth: { ...map.hearth } };

  // The lessons so far. A battle that has just ended may still be writing its own: wait a little for them.
  await Promise.race([writing, new Promise<void>((r) => setTimeout(r, WAIT_FOR_LAST_MS))]);
  let all: CrewLessons = {};
  try { all = readLessons(await ai.store.get(LESSONS_KEY)); } catch { /* none, then */ }
  /** Where the player can read them (Settings). */
  const show = (): void => { const shown = ui.crewLearned as typeof ui.crewLearned | undefined; if (shown) shown.value = learnedView(all); };
  const hand = (): void => {
    const by: Partial<Record<Seat, string[]>> = {};
    for (const seat of SEATS) {
      const m = crewMember(seat);
      if (m) by[seat] = lessonsOf(all, m.name, seat);
    }
    setLearned(by);
    show();
  };
  hand();

  // What each of them keeps at home for this game, where the crew file has it read (server/playbook.ts): for this battle only,
  // beside her lessons. No answer in time: the battle goes on with the lessons alone.
  setPlaybooks(null);
  const ask = (ai as { playbooks?: () => Promise<Partial<Record<Seat, string>>> }).playbooks;
  if (ask) {
    try {
      const books = await Promise.race([ask.call(ai), new Promise<null>((r) => setTimeout(() => r(null), PLAYBOOK_WAIT_MS))]);
      if (books) setPlaybooks(Object.fromEntries(SEATS.flatMap((seat) => (crewMember(seat) && books[seat] ? [[seat, books[seat]]] : []))));
    } catch { /* none, then */ }
  }

  const tally = carriedTally(launch.carried?.lessons);
  /** Counted from 1. */
  const waveNow = (): number => Math.max(1, sim.state.wave.index + 1);

  function facts(summary: SimSummary, abandonedInWave?: number): LessonFacts {
    const stats = sim.state.stats;
    const standing = new Map<TowerKind, number>();
    for (const t of sim.state.towers) standing.set(t.kind, (standing.get(t.kind) ?? 0) + 1);
    const losses = new Map<string, { wave: number; embers: number; where: string; kind?: EnemyKind }>();
    for (const l of tally.losses) {
      const key = `${l.wave}|${l.where}|${l.kind ?? ''}`;
      const row = losses.get(key) ?? { wave: l.wave, embers: 0, where: l.where, ...(l.kind ? { kind: l.kind } : {}) };
      row.embers += l.embers;
      losses.set(key, row);
    }
    const prices = launch.mission.allowedTowers.map((kind) => sim.canBuild(kind, -1, -1).cost).filter((c) => c > 0);
    return {
      mission: launch.mission.name, kind: launch.mode === 'skirmish' ? 'a skirmish' : 'a mission of an expansion', difficulty: launch.difficulty,
      crewPlayed: launch.crewPlays === true,
      outcome: abandonedInWave ? 'abandoned' : summary.victory ? 'won' : 'lost', ...(abandonedInWave ? { abandonedInWave } : {}),
      wavesCleared: summary.wavesCleared, waveCount: launch.waveCount, embersKept: summary.coresKept, embersTotal: summary.coresTotal,
      minutes: Math.max(1, Math.round(summary.timeSec / 60)),
      losses: [...losses.values()].sort((a, b) => a.wave - b.wave),
      thieves: (Object.keys(stats.byEnemy) as (keyof typeof stats.byEnemy)[]).filter((k) => stats.byEnemy[k].coresTaken > 0).map((kind) => ({ kind, embers: stats.byEnemy[kind].coresTaken })),
      faced: ENEMY_KINDS.filter((k) => stats.byEnemy[k].spawned > 0),
      towers: [...standing].map(([kind, count]) => ({ kind, count })),
      bankAverage: tally.banks.length ? tally.banks.reduce((n, b) => n + b.flux, 0) / tally.banks.length : sim.state.flux,
      bankAtLastWave: tally.banks.at(-1)?.flux ?? sim.state.flux,
      cheapestTower: prices.length ? Math.min(...prices) : 0,
    };
  }

  /** Every seated member writes, one after the other: a local model answers one at a time anyway. */
  function learn(summary: SimSummary, abandonedInWave?: number): void {
    const f = facts(summary, abandonedInWave);
    // The requests are written now, while the crew holds its seats: by the time the last is asked the player may be in a menu.
    const asks = SEATS.flatMap((seat) => { const m = crewMember(seat); const known = m ? lessonsOf(all, m.name, seat) : []; return m ? [{ seat, name: m.name, known, messages: lessonsRequest(seat, f, known) }] : []; });
    writing = (async () => {
      let changed = false;
      for (const { seat, name, known, messages } of asks) {
        // What is new, and what she struck of what she had: only a battle that cost Embers lets her strike (ai/lessons.ts).
        const { lessons: fresh, struck } = await askLessons(ai, seat, messages, f, undefined, known);
        if (!fresh.length && !struck.length) continue;
        all = withLessons(all, name, seat, fresh, struck);
        changed = true;
      }
      if (!changed) return;
      try { await ai.store.set(LESSONS_KEY, all); } catch { /* kept for this page at least */ }
      show();
    })().catch(() => undefined);
  }

  return {
    onEvents(events: readonly SimEvent[]) {
      for (const e of events) {
        if (e.type === 'waveStart') tally.banks.push({ wave: e.wave + 1, flux: Math.round(sim.state.flux) });
        else if (e.type === 'enemyExit' && e.carrying > 0) {
          // A carrier left the map: how many Embers went with it, where, and what kind it was.
          const exit = map.exits.find((x) => x.id === e.exitId);
          tally.losses.push({ wave: waveNow(), embers: e.carrying, where: exit ? `went out ${placeName(ground, { x: exit.x, z: exit.z })}` : 'went out', kind: e.kind });
        }
      }
    },
    update() {},
    // What happened since the checkpoint did not happen.
    resync() {
      const from = waveNow();
      const running = sim.state.wave.inProgress;
      tally.losses = tally.losses.filter((l) => l.wave < from);
      tally.banks = tally.banks.filter((b) => (running ? b.wave <= from : b.wave < from));
    },
    onEnd: ({ summary }) => learn(summary),
    // The Warden ended it. A battle that was left before its first wave was over has nothing to teach.
    onAbandon({ summary }) {
      if (summary.wavesCleared >= 1) learn(summary, waveNow());
    },
    carry: () => ({ lessons: { losses: tally.losses, banks: tally.banks } }),
    dispose() {},
  };
}
