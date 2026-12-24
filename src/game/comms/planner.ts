/**
 * Plans one wave ahead. A deterministic plan goes into the sim at once, so the game never waits; the
 * LLM's plan replaces it if it arrives before the wave is close. Plans survive a rewind.
 */
import { LlmDirector } from '../../ai';
import type { AiClient } from '../../core/ai';
import type { Director, MissionDef, WaveContext, WavePlan } from '../../core/types';
import { ENEMIES } from '../../data';
import { AdaptiveDirector, HeuristicDirector, ScriptedDirector } from '../../director';
import type { Sim } from '../../sim';

export interface PlannerOptions {
  sim: Sim;
  ai: AiClient;
  mission: Pick<MissionDef, 'directorMode' | 'map'>;
  /** Settings.aiDirector, read for every wave. */
  useLlm(): boolean;
  /** Nemesis lines for this context. */
  recall?(ctx: WaveContext): string[];
  /** Remove taunts (the Cantor may not speak yet). */
  mute?: boolean;
  onThinking?(wave: number): void;
  /** The plan for the next wave is final (or restored after a rewind). */
  onPlan(plan: WavePlan, ctx: WaveContext): void;
  /** No wave after this one. */
  onLast?(): void;
  /** Hard limit on the LLM, ms. Default 16 s; the request itself gives up after 15 s. */
  deadlineMs?: number;
}

/** Real seconds before a wave at which the plan must stand. */
export const CUTOFF_SEC = 1.5;

interface Job { wave: number; ctx: WaveContext; baseline: WavePlan; abort: AbortController; timer: ReturnType<typeof setTimeout> }

const bossGroups = (p: WavePlan): WavePlan['groups'] => p.groups.filter((g) => ENEMIES[g.kind].size === 'boss');

export class WavePlanner {
  private job: Job | null = null;
  private readonly plans = new Map<number, { plan: WavePlan; ctx: WaveContext }>();
  private baseline: WavePlan | null = null;
  private readonly llm: LlmDirector;
  private readonly script = new ScriptedDirector();
  private readonly adaptive = new AdaptiveDirector();
  private readonly heuristic = new HeuristicDirector();
  private disposed = false;

  constructor(private readonly o: PlannerOptions) {
    const fallback: Director = { id: 'baseline', plan: (ctx) => this.baseline ?? this.heuristic.plan(ctx) };
    this.llm = new LlmDirector(o.ai, { fallback, timeoutMs: 15_000 });
  }

  /** Diagnostics of the last LLM call. */
  get trace(): LlmDirector['lastTrace'] {
    return this.llm.lastTrace;
  }

  /** Wave being thought about, or -1. */
  get thinking(): number {
    return this.job?.wave ?? -1;
  }

  /** Make sure the wave after the current one is planned. Call at mission start and on every waveStart. */
  next(): void {
    if (this.disposed) return;
    const { sim, mission } = this.o;
    const w = sim.state.wave;
    const wave = w.index + 1;
    if (this.job?.wave === wave) { this.o.onThinking?.(wave); return; }
    this.cancel();
    if (w.total > 0 && wave >= w.total) { this.o.onLast?.(); return; }
    const known = this.plans.get(wave);
    if (known) { this.accept(wave, known.plan, known.ctx); return; }

    const full: WaveContext = { ...sim.getWaveContext(wave), mapSize: { width: mission.map.width, height: mission.map.height } };
    try { full.memory = this.o.recall?.(full) ?? []; } catch { full.memory = []; }
    const ctx = this.contextFor(full);
    const base = this.clean(this.baselineFor(full));
    sim.setWavePlan(base);
    if (mission.directorMode === 'script' || !this.o.useLlm()) { this.accept(wave, base, full); return; }

    this.o.onThinking?.(wave);
    const abort = new AbortController();
    const job: Job = { wave, ctx: full, baseline: base, abort, timer: setTimeout(() => this.settle(job), this.o.deadlineMs ?? 16_000) };
    this.job = job;
    this.baseline = base;
    this.llm.plan(ctx, abort.signal).then(
      (plan) => {
        if (this.job !== job) return; // late, or a different timeline
        this.finish(job);
        this.accept(wave, this.clean({ ...plan, index: wave }), full);
      },
      () => this.settle(job),
    );
  }

  /** Per frame: stop waiting when the wave is about to start. */
  update(speed: number): void {
    const w = this.o.sim.state.wave;
    if (!this.job) return;
    if (w.index >= this.job.wave) this.next();
    else if (!w.inProgress && this.job.wave === w.index + 1 && w.countdown / Math.max(1, speed) < CUTOFF_SEC) this.settle(this.job);
  }

  cancel(): void {
    if (this.job) this.finish(this.job);
  }

  dispose(): void {
    this.disposed = true;
    this.cancel();
  }

  private settle(job: Job): void {
    if (this.job !== job) return;
    this.finish(job);
    this.accept(job.wave, job.baseline, job.ctx);
  }

  private finish(job: Job): void {
    this.job = null;
    clearTimeout(job.timer);
    job.abort.abort();
  }

  private accept(wave: number, plan: WavePlan, ctx: WaveContext): void {
    if (this.disposed || this.o.sim.state.wave.index >= wave) return;
    this.o.sim.setWavePlan(plan);
    this.plans.set(wave, { plan, ctx });
    this.o.onPlan(plan, ctx);
  }

  private baselineFor(ctx: WaveContext): WavePlan {
    const mode = this.o.mission.directorMode;
    const director = mode === 'script' ? this.script : mode === 'unbound' && !(ctx.scripted && bossGroups(ctx.scripted).length) ? this.heuristic : this.adaptive;
    try {
      return director.plan(ctx);
    } catch (e) {
      console.warn('[director] baseline failed, using the simulation\'s own plan', e);
      return this.o.sim.getWavePlan(ctx.waveIndex) ?? ctx.scripted ?? { index: ctx.waveIndex, groups: [], stratagems: [], source: 'heuristic' };
    }
  }

  /** 'unbound' hides the authored wave from the model, except for its bosses. */
  private contextFor(ctx: WaveContext): WaveContext {
    if (this.o.mission.directorMode !== 'unbound' || !ctx.scripted) return ctx;
    const groups = bossGroups(ctx.scripted);
    return { ...ctx, scripted: groups.length ? { ...ctx.scripted, groups, stratagems: [] } : undefined };
  }

  private clean(plan: WavePlan): WavePlan {
    return this.o.mute && plan.taunt ? { ...plan, taunt: undefined } : plan;
  }
}
