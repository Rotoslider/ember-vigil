/**
 * Baseline wave scripts for skirmishes and missions without authored waves.
 *
 * Pacing: the first waves teach one kind at a time through one entrance; every fifth wave is a
 * surge and the next one a breather (budgets come from waveBudget()); boss waves are built around
 * a boss, or an elite champion when the budget or roster has no room for one.
 */
import { ENEMY_KINDS } from '../core/types';
import type { DifficultyId, EnemyKind, SpawnGroup, WavePlan } from '../core/types';
import { Rng, hashString } from '../core/util';
import { ELITE, ENEMIES, availableEnemies, tierForWave, unitThreat, waveBudget } from '../data';
import { plural } from './analysis';
import { fillBudget, isSupport, makeElite, makeGroup, startNow } from './compose';
import { isBoss, isFlyer, maxWaveDuration } from './limits';
import { legalizeGroups } from './sanitize';

export type Pace = 'gentle' | 'standard' | 'brutal';

/** How the pressure of a script moves over its length. */
export const RHYTHMS = ['surges', 'crescendo', 'twin_peaks', 'ambush'] as const;
export type Rhythm = (typeof RHYTHMS)[number];

/** Multiplier on a wave's budget. Each averages about 1 over a script, so a rhythm changes the shape and not the sum. */
function rhythmOf(rhythm: Rhythm, w: number, waveCount: number): number {
  const t = waveCount > 1 ? w / (waveCount - 1) : 1;
  if (w === waveCount - 1) return 1.1;
  switch (rhythm) {
    case 'surges': return w % 5 === 4 ? 1.1 : w > 0 && w % 5 === 0 ? 0.62 : 1;
    case 'crescendo': return 0.78 + 0.4 * t;
    case 'twin_peaks': { const d = Math.abs(t - 0.5) * (waveCount - 1); return d < 1 ? 1.3 : d < 3 && t > 0.5 ? 0.65 : 1; }
    case 'ambush': return t < 0.3 ? 1.2 : t < 0.45 ? 0.7 : 0.97;
  }
}

export interface GenerateOptions {
  waveCount: number;
  /**
   * Budgets already include this difficulty. To write a script that scaleScriptedPlan() will scale
   * at run time, pass 'warden'.
   */
  difficulty: DifficultyId;
  allowedEnemies: EnemyKind[];
  entrances: string[];
  airLanes: string[];
  seed: number;
  /** 0-based wave indices. Default: the last wave when a boss is allowed. */
  bossWaves?: number[];
  pace?: Pace;
  /** Shape of the pressure. Without it the budget curve is used as it is (a surge every fifth wave, hardly any rest). */
  rhythm?: Rhythm;
  /** The kind of attack this Chorus prefers: its units come early and its theme comes back again and again. */
  lead?: Theme;
  /** Debuts in an order of their own instead of always the same one. Nothing comes earlier than its tier. */
  shuffle?: boolean;
}

/** Share of the wave budget a script spends; the budget itself is never exceeded. */
const PACE: Record<Pace, number> = { gentle: 0.75, standard: 0.9, brutal: 1 };

export const THEME_NAMES = ['swarm', 'column', 'siege', 'raid', 'flight', 'pincer'] as const;
export type Theme = (typeof THEME_NAMES)[number];
const THEMES: Record<Theme, { kinds: readonly EnemyKind[]; label: string }> = {
  swarm: { kinds: ['skitter', 'brood', 'thrall'], label: 'A swarm' },
  column: { kinds: ['thrall', 'husk', 'shade'], label: 'A marching column' },
  siege: { kinds: ['husk', 'crusher', 'burrower', 'brood'], label: 'A siege line' },
  raid: { kinds: ['dart', 'shade', 'skitter', 'burrower'], label: 'A raid' },
  flight: { kinds: ['wisp', 'manta', 'thrall'], label: 'A flight over ground troops' },
  pincer: { kinds: ['thrall', 'skitter', 'husk', 'dart'], label: 'A pincer' },
};

export function generateScriptedWaves(opts: GenerateOptions): WavePlan[] {
  const waveCount = Number.isFinite(opts.waveCount) ? Math.min(500, Math.max(1, Math.floor(opts.waveCount))) : 100;
  const rng = new Rng((opts.seed ^ hashString('ember-script')) >>> 0);
  const pace = PACE[opts.pace ?? 'standard'];
  const placeable = (k: EnemyKind): boolean => (isFlyer(k) ? opts.airLanes : opts.entrances).length > 0;
  const allowed = ENEMY_KINDS.filter((k) => opts.allowedEnemies.includes(k) && placeable(k));
  const fighters = allowed.filter((k) => !isBoss(k));
  const bosses = allowed.filter(isBoss);
  // A roster of only bosses or only unplaceable kinds still has to produce waves.
  if (!fighters.length) fighters.push(opts.entrances.length || !opts.airLanes.length ? 'skitter' : 'wisp');
  const portals = opts.entrances.length ? opts.entrances : ['A'];
  const bossWaves = new Set(opts.bossWaves ?? (bosses.length ? [waveCount - 1] : []));

  const order = new Map(fighters.map((k) => [k, ENEMIES[k].tier + (opts.shuffle ? rng.next() * 5 : 0) - (opts.lead && THEMES[opts.lead].kinds.includes(k) ? 4 : 0)]));
  const queue = [...fighters].sort((a, b) => (opts.shuffle || opts.lead ? (order.get(a) ?? 0) - (order.get(b) ?? 0) : ENEMIES[a].tier - ENEMIES[b].tier) || unitThreat(a) - unitThreat(b));
  const known: EnemyKind[] = [];
  let lastTheme: Theme | undefined;
  const plans: WavePlan[] = [];

  for (let w = 0; w < waveCount; w++) {
    const budget = Math.floor(waveBudget(w, waveCount, opts.difficulty) * pace * (opts.rhythm ? rhythmOf(opts.rhythm, w, waveCount) : 1));
    const tier = tierForWave(w, waveCount);
    const breather = w > 0 && w % 5 === 0 && w < waveCount - 1 && (!opts.rhythm || opts.rhythm === 'surges');
    const surge = w % 5 === 4;
    const bossWave = bossWaves.has(w);
    const span = 0.75 * maxWaveDuration(w);
    const groups: SpawnGroup[] = [];
    let intent: string;

    // One new kind per wave at most, never on a boss wave, and only once a few can be afforded.
    let fresh: EnemyKind | undefined;
    const ready = (k: EnemyKind): boolean => ENEMIES[k].tier <= tier + 1e-6 && unitThreat(k) <= 0.6 * budget;
    // In its own order the first kind may still be out of reach; then the next that is ready goes ahead of it.
    const at = opts.shuffle || opts.lead ? Math.max(0, queue.findIndex(ready)) : 0;
    const next = queue[at];
    // With an order of its own a script also leaves waves without a debut, so that its themes can play.
    const pause = !!(opts.shuffle || opts.lead) && known.length > 2 && (breather || (w % 5 !== 4 && queue.length < waveCount - w && rng.chance(0.3)));
    if (next && !pause && (known.length === 0 || (!bossWave && ready(next)))) {
      fresh = queue.splice(at, 1)[0];
    }

    // Lanes: one at first, then the others join.
    const open = Math.min(portals.length, w < 2 ? 1 : w < 4 ? 2 : portals.length);
    const turn = (w + (opts.seed >>> 0)) % portals.length;
    const lane = (i: number, k: EnemyKind): string =>
      isFlyer(k) ? opts.airLanes[i % opts.airLanes.length] : portals[(w < 2 ? 0 : turn + (i % open)) % portals.length];
    const put = (k: EnemyKind, threat: number, delay: number, i: number, window = 14): void => {
      const n = Math.min(40, Math.floor(threat / unitThreat(k)));
      if (n > 0) groups.push(makeGroup(k, n, delay, lane(i, k), window));
    };
    const pool = known.filter((k) => !isSupport(k) && unitThreat(k) <= 0.6 * budget);
    const familiar = (n: number): EnemyKind[] => rng.shuffle([...pool]).slice(0, n);

    if (bossWave) {
      const fit = bosses.filter((b) => availableEnemies(w, waveCount, [b]).length && unitThreat(b) <= 0.9 * budget);
      const boss = fit.includes('cantor') ? 'cantor' : fit[0];
      if (boss) {
        groups.push(makeGroup(boss, 1, span * 0.35, lane(0, boss)));
        intent = `The ${ENEMIES[boss].name} and its escort`;
      } else {
        // No boss fits: the heaviest known unit stands in, as an elite once elites are in play.
        const champ = pool.reduce<EnemyKind | undefined>((a, b) => (!a || unitThreat(b) > unitThreat(a) ? b : a), undefined) ?? fighters[0];
        const n = Math.max(1, Math.floor((0.4 * budget) / unitThreat(champ)));
        const g = makeGroup(champ, Math.min(n, 12), span * 0.35, lane(0, champ));
        const elite = w >= ELITE.firstWave && unitThreat(champ, true) <= 0.6 * budget;
        groups.push(elite ? makeElite(g) : g);
        intent = `${elite ? 'Elite champions' : 'Champions'}: ${plural(champ)}`;
      }
      const left = budget - groups.reduce((s, g) => s + unitThreat(g.kind, g.elite) * g.count, 0);
      const escort = familiar(3);
      escort.forEach((k, i) => put(k, left / (escort.length + 0.5), i === 0 ? 0 : span * (0.3 + 0.3 * i), i));
    } else if (fresh) {
      const old = familiar(w < 3 ? 1 : 2);
      const share = old.length ? (isSupport(fresh) ? 0.25 : w < 3 ? 0.55 : 0.4) : 1;
      // Familiar faces first, then the newcomer alone enough to be noticed.
      old.forEach((k, i) => put(k, (budget * (1 - share)) / old.length, i * 2, i));
      const n = Math.max(1, Math.min(isSupport(fresh) ? 3 : 40, Math.floor((budget * share) / unitThreat(fresh))));
      const half = w > 0 && !isSupport(fresh) && n >= 6 ? Math.floor(n / 2) : 0;
      const at = old.length ? span * 0.3 : 0;
      groups.push(makeGroup(fresh, n - half, at, lane(0, fresh)));
      if (half) groups.push(makeGroup(fresh, half, at + span * 0.35, lane(1, fresh)));
      intent = `First appearance: ${plural(fresh)}`;
    } else {
      const fits = (Object.keys(THEMES) as Theme[]).filter(
        (t) => t !== lastTheme && pool.includes(THEMES[t].kinds[0]) && (t !== 'pincer' || open > 1),
      );
      const favourite = opts.lead && pool.includes(THEMES[opts.lead].kinds[0]) && (opts.lead !== 'pincer' || open > 1) && rng.chance(0.55) ? opts.lead : undefined;
      const theme: Theme | undefined = favourite ?? (fits.length ? rng.pick(fits) : undefined);
      lastTheme = theme;
      const cast = theme ? THEMES[theme].kinds.filter((k) => pool.includes(k)) : familiar(2);
      if (!cast.length) cast.push(fighters[0]);
      const kinds = breather ? cast.slice(0, 1) : cast.slice(0, 3);
      // Late in a long game one kind cannot fill a wave any more (40 to a group): a rest, not a walk-over.
      for (const k of cast.slice(1)) if (breather && kinds.reduce((s, q) => s + 80 * unitThreat(q), 0) < 0.55 * budget) kinds.push(k);
      const support = !breather && known.filter(isSupport).length ? rng.pick(known.filter(isSupport)) : undefined;
      let purse = budget;
      if (support && kinds.some((k) => !isFlyer(k)) && unitThreat(support) <= 0.25 * budget && (surge || rng.chance(0.55))) {
        const n = Math.min(3, Math.floor((0.2 * budget) / unitThreat(support)) || 1);
        groups.push(makeGroup(support, n, span * 0.36, lane(0, support), 8));
        purse -= n * unitThreat(support);
      }
      const shareOf = [0.5, 0.3, 0.2].slice(0, kinds.length);
      const sum = shareOf.reduce((a, b) => a + b, 0);
      kinds.forEach((k, i) => {
        const threat = (purse * shareOf[i]) / sum;
        const start = i === 0 ? span * 0.34 : i === 1 ? 0 : span * 0.7;
        if (theme === 'pincer' || threat / unitThreat(k) > 12) {
          put(k, threat / 2, start, 0);
          put(k, threat / 2, theme === 'pincer' ? start : start + span * 0.25, 1);
        } else put(k, threat, start, 0);
      });
      const name = theme ? THEMES[theme].label : 'A mixed line';
      intent = `${breather ? 'Breather: ' : surge ? 'Surge: ' : ''}${breather || surge ? name.toLowerCase() : name}`;
    }

    if (!groups.length) groups.push(makeGroup(fighters[0], 1, 0, lane(0, fighters[0])));
    fillBudget(groups, budget, { elites: w >= 10, groupCap: w < 3 ? 16 : 28 });
    startNow(groups);
    const legal = legalizeGroups(groups, budget, w);
    plans.push({
      index: w,
      groups: legal.length ? legal : [{ ...groups[0], count: 1 }],
      stratagems: [],
      source: 'script',
      intent,
    });
    if (fresh) known.push(fresh);
  }
  return plans;
}
