/** Director module: the Chorus plans, VESTA reads it, the Cantor gloats, and the Chorus remembers. */
import { NemesisMemory, VOICE_PRIORITY, placeName, sidesWithWarden, type BattleSummary } from '../../ai';
import { crewMember } from '../../core/crew';
import { ENEMY_KINDS } from '../../core/types';
import type { DifficultyId, WaveContext, WavePlan } from '../../core/types';
import type { HudWave } from '../../core/ui';
import { Rng, clamp } from '../../core/util';
import { ENEMIES } from '../../data';
import { LineBag } from '../../content/barks';
import { pickTaunt, previewOf, type PreviewEntry } from '../../director';
import type { Sim, SimEvent, SimSummary } from '../../sim';
import type { MissionModule, MissionRuntime } from '../types';
import { acquireHub, nextTask, releaseHub } from './hub';
import { WavePlanner } from './planner';

const ACCURACY: Record<DifficultyId, number> = { recruit: 1, warden: 0.85, veteran: 0.7, nightmare: 0.55 };
/** Seconds after the horn before the Cantor speaks. */
const TAUNT_DELAY = 0.8;

/** How much of the coming wave the Warden can see: difficulty, working Beacons and command tech. */
export function intelAccuracy(difficulty: DifficultyId, beacons: readonly { level: number }[], tech: readonly string[]): number {
  const eyes = [...beacons].sort((a, b) => b.level - a.level).slice(0, 3).reduce((n, b) => n + 0.07 + 0.03 * b.level, 0);
  return clamp(ACCURACY[difficulty] + eyes + (tech.includes('cmd_signal_discipline') ? 0.05 : 0), 0, 1);
}

const nameOf = (e: PreviewEntry): string => {
  const n = ENEMIES[e.kind].name;
  return `${e.count} ${e.elite ? 'elite ' : ''}${e.count === 1 ? n : `${n}s`}`;
};

/** Shown until VESTA has found her words. */
export function intentText(preview: readonly PreviewEntry[], accuracy: number): string {
  if (!preview.length) return 'No clear reading of the next group.';
  const top = [...preview].sort((a, b) => b.count * ENEMIES[b.kind].threat - a.count * ENEMIES[a.kind].threat).slice(0, 3).map(nameOf);
  const list = top.length > 1 ? `${top.slice(0, -1).join(', ')} and ${top[top.length - 1]}` : top[0];
  return `${accuracy >= 0.85 ? 'Reading' : accuracy >= 0.6 ? 'Probably' : 'Faint echo of'} ${list}.`;
}

export async function createDirectorModule(rt: MissionRuntime): Promise<MissionModule> {
  const { sim, hud, launch, services } = rt;
  const { mission } = launch;
  const hub = acquireHub(rt);
  const track = new BattleTracker(sim);
  const nemesis = new NemesisMemory(services.ai, { useLlm: () => services.settings().aiDirector, timeoutMs: 7000 });
  // Old memories shape the first plan; a slow disk must not hold up the mission.
  let bootTimer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([nemesis.load().catch(() => undefined), new Promise((r) => { bootTimer = setTimeout(r, 1500); })]);
  clearTimeout(bootTimer);

  let over = false;
  let intelRun = 0;
  /** Waves planned before the Warden had built anything. */
  const plannedEmpty = new Set<number>();
  let taunt: { text: string; wait: number } | null = null;

  const publish = (plan: WavePlan, ctx: WaveContext): void => {
    const run = ++intelRun;
    if (ctx.towers.length) plannedEmpty.delete(plan.index);
    else plannedEmpty.add(plan.index);
    if (sim.state.fogOfWar) {
      hub.preview = [];
      hub.intel = null;
      hud.setPreview([]);
      hud.setIntent('No reading. The fog hides them.');
      return;
    }
    const beacons = sim.state.towers.filter((t) => t.kind === 'beacon' && t.state === 'active');
    const accuracy = intelAccuracy(launch.difficulty, beacons, services.profile().tech);
    // Same seed as Advisor.intel(), so VESTA talks about the numbers on screen.
    const preview = previewOf(plan, accuracy, new Rng(ctx.seed ^ 0x1e7e1), ctx);
    hub.preview = preview;
    hud.setPreview(preview.map((e): HudWave['preview'][number] => ({ ...e, name: ENEMIES[e.kind].name, description: ENEMIES[e.kind].description })));
    hud.setIntent(intentText(preview, accuracy));
    void hub.advisor.intel(ctx, plan, accuracy).then((line) => {
      if (over || run !== intelRun) return;
      hub.intel = { wave: plan.index, line };
      hud.setIntent(line.text);
      // Read out between waves; at high speed there is no time for it.
      if (services.ui.hud.peek().speed <= 2) void hub.voice.prewarm([line]);
    });
    // Fetched now, spoken when the wave starts.
    if (plan.taunt && tauntOf(plan.taunt, plan.source) === plan.taunt) void hub.voice.prewarm([{ speaker: 'cantor', text: plan.taunt }]);
  };

  /**
   * What is said for this taunt. A crew member in the Cantor's seat (src/core/crew.ts) says what the model wrote as them, or else
   * a line they brought under "taunt", or nothing: the prepared taunts are the Cantor's own words.
   */
  const ownTaunts = new LineBag();
  const tauntOf = (text: string, source: WavePlan['source'], stale = false): string | null => {
    const member = crewMember('cantor');
    if (!member) return stale ? pickTaunt('generic', mission.id, sim.state.wave.index) : text;
    if (source === 'llm' && !stale && !sidesWithWarden(text)) return text;
    // Her own taunts in turn: none again before the others have been said, across the battle (content/barks.ts, LineBag).
    const own = member.lines.taunt ?? [];
    return own.length ? own[ownTaunts.next('taunt', own, { next: Math.random }, 'cantor')] : null;
  };

  const blank = (text: string): void => {
    intelRun++;
    hub.preview = [];
    hub.intel = null;
    hud.setPreview([]);
    hud.setIntent(text);
  };

  const planner = new WavePlanner({
    sim, ai: services.ai, mission, mute: hub.cantorMuted,
    useLlm: () => services.settings().aiDirector,
    recall: (c) => nemesis.recall(5, { missionId: c.missionId, biome: c.biome, difficulty: c.difficulty, towers: [...new Set(c.towers.map((t) => t.kind))] }),
    onThinking: () => blank('The Chorus is composing. VESTA is listening.'),
    onPlan: publish,
    onLast: () => blank(sim.state.wave.inProgress ? 'This is the last of them.' : ''),
  });
  planner.next();

  /** Does the script give the Cantor a line of its own in this wave? Then the director's taunt would talk over it. */
  const scriptedCantor = (wave: number): boolean =>
    mission.dialogue.some((b) => {
      if (!b.lines.some((l) => l.speaker === 'cantor')) return false;
      const t = b.trigger;
      if (t.on === 'waveStart') return t.wave === wave;
      // A line for the first sight of a kind plays in the wave the author first sends it.
      if (t.on === 'firstSeen') return mission.waves.findIndex((w) => w.groups.some((g) => g.kind === t.kind)) === wave;
      if (t.on === 'bossSpawn') return mission.waves[wave]?.groups.some((g) => ENEMIES[g.kind].size === 'boss') ?? false;
      return false;
    });

  return {
    onEvents(events) {
      track.onEvents(events);
      for (const e of events) {
        if (e.type === 'gameOver') {
          over = true;
          taunt = null;
          planner.cancel();
        } else if (e.type === 'waveStart' && !over) {
          const ran = sim.getWavePlan(e.wave);
          rt.chorusLog.push({ wave: e.wave + 1, intent: ran?.intent ?? e.intent ?? 'Unrecorded', reasoning: ran?.reasoning ?? '', source: e.source });
          track.intents.set(e.wave, ran?.intent ?? '');
          if (e.taunt && !hub.cantorMuted && !scriptedCantor(e.wave)) {
            // Written while the platform was still empty: by now it would be wrong.
            const stale = plannedEmpty.has(e.wave) && sim.state.towers.length > 0 && !mission.waves.some((w) => w.taunt === e.taunt);
            const text = crewMember('cantor') ? tauntOf(e.taunt, e.source, stale) : stale ? pickTaunt('generic', mission.id, e.wave) : e.taunt;
            if (text) taunt = { text, wait: TAUNT_DELAY };
          }
          planner.next();
        }
      }
    },
    update(dt) {
      if (over) return;
      track.update(dt);
      planner.update(services.ui.hud.peek().speed);
      if (taunt && (taunt.wait -= dt) <= 0) {
        // A taunt that is ten seconds late is still a taunt. While the crew plays, its council may still be speaking when the wave starts.
        const { text } = taunt;
        void hub.say({ speaker: 'cantor', text }, { kind: 'taunt', priority: VOICE_PRIORITY.taunt, maxWaitMs: launch.crewPlays ? 45_000 : 9000, ttsWaitMs: 12_000, always: true })
          // One of the crew may answer the one across the table, now and then (Advisor.retort keeps the bounds).
          .then((outcome) => { if (!over && (outcome === 'voiced' || outcome === 'subtitled') && crewMember('cantor')) hub.advisor.retort(text); });
        taunt = null;
      }
    },
    resync() {
      const { index } = sim.state.wave;
      for (let i = rt.chorusLog.length - 1; i >= 0; i--) if (rt.chorusLog[i].wave > index + 1) rt.chorusLog.splice(i, 1);
      track.rewind(index);
      taunt = null;
      planner.next();
    },
    async onEnd({ victory, summary }) {
      over = true;
      planner.cancel();
      await nextTask(); // the session calls this before it hands us the final events
      const entry = await nemesis.record(track.summary(rt, victory, summary));
      rt.nemesisNote = entry.text;
    },
    dispose() {
      over = true;
      intelRun++;
      planner.dispose();
      releaseHub(rt);
    },
  };
}

/** Collects the habits the Chorus may remember. */
class BattleTracker {
  readonly intents = new Map<number, string>();
  private readonly lost = new Map<number, number>();
  private readonly early = new Set<number>();
  private sold = 0;
  private bank = 0;
  private samples = 0;
  private age = 0;

  constructor(private readonly sim: Sim) {}

  onEvents(events: readonly SimEvent[]): void {
    const wave = this.sim.state.wave.index;
    for (const e of events) {
      if (e.type === 'towerSold') this.sold++;
      else if (e.type === 'coreLost') this.lost.set(wave, (this.lost.get(wave) ?? 0) + 1);
      else if (e.type === 'waveStart' && e.early) this.early.add(e.wave);
    }
  }

  update(dt: number): void {
    if ((this.age += dt) < 1 || this.sim.state.wave.index < 0) return;
    this.age = 0;
    this.bank += this.sim.state.flux;
    this.samples++;
  }

  rewind(wave: number): void {
    for (const m of [this.lost, this.early, this.intents]) for (const k of [...m.keys()]) if (k > wave || (m === this.lost && k === wave)) m.delete(k);
  }

  summary(rt: MissionRuntime, victory: boolean, end: SimSummary): BattleSummary {
    const { mission, difficulty, waveCount } = rt.launch;
    const { stats, towers } = this.sim.state;
    const total = Object.values(stats.damageByType).reduce((a, b) => a + b, 0);
    const damageByType: BattleSummary['damageByType'] = {};
    if (total > 0) for (const [k, v] of Object.entries(stats.damageByType)) if (v > 0) damageByType[k as keyof typeof damageByType] = v / total;
    const areas = new Map<string, number>();
    for (const t of towers) {
      const p = placeName({ entrances: mission.map.entrances, hearth: mission.map.hearth }, { x: t.cx, z: t.cz });
      areas.set(p, (areas.get(p) ?? 0) + 1);
    }
    const area = [...areas].sort((a, b) => b[1] - a[1])[0];
    return {
      missionId: mission.id, mapName: mission.map.name, biome: mission.map.biome, difficulty, victory,
      coresKept: end.coresKept, coresTotal: end.coresTotal, wavesCleared: end.wavesCleared, waveCount,
      towers: Object.entries(stats.byTower).filter(([, t]) => t.built > 0).map(([kind, t]) => ({ kind: kind as BattleSummary['towers'][number]['kind'], ...t })),
      damageByType,
      ...(area && towers.length >= 3 && area[1] / towers.length >= 0.4 ? { favouredArea: area[0] } : {}),
      leakers: Object.entries(stats.byEnemy).filter(([, e]) => e.escapedWithCore > 0 || e.reachedHearth > 0)
        .map(([kind, e]) => ({ kind: kind as NonNullable<BattleSummary['leakers']>[number]['kind'], escapedWithCore: e.escapedWithCore, reachedHearth: e.reachedHearth, coresTaken: e.coresTaken }))
        .sort((a, b) => b.coresTaken - a.coresTaken || b.escapedWithCore - a.escapedWithCore || b.reachedHearth - a.reachedHearth).slice(0, 4),
      averageBank: this.samples ? Math.round(this.bank / this.samples) : 0,
      towersSold: this.sold, wavesCalledEarly: this.early.size,
      bestIntents: [...this.lost].sort((a, b) => b[1] - a[1]).map(([w]) => this.intents.get(w) ?? '').filter(Boolean).slice(0, 3),
      available: [...mission.allowedTowers],
      sent: ENEMY_KINDS.filter((k) => (stats.byEnemy[k]?.spawned ?? 0) > 0),
    };
  }
}
