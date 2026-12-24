/** Matches MissionDef.dialogue against what happens in the sim. Pure. */
import type { DialogueBeat, DialogueTrigger, EnemyKind } from '../../core/types';
import { ENEMY_KINDS } from '../../core/types';
import { ENEMIES } from '../../data';
import type { SimEvent, SimState } from '../../sim';

/** Triggers that may play again when the beat does not say `once`. The rest happen once by nature. */
const REPEATABLE: ReadonlySet<DialogueTrigger['on']> = new Set(['coreLost', 'towerBuilt', 'bossSpawn']);

export class BeatRunner {
  private readonly played = new Set<number>();
  private readonly seenKinds = new Set<EnemyKind>();
  private readonly killedKinds = new Set<EnemyKind>();
  private taken = false;

  constructor(private readonly beats: readonly DialogueBeat[]) {}

  start(): DialogueBeat[] {
    return this.take((t) => t.on === 'missionStart');
  }

  /** The battle began on another page: what has happened in it so far has been talked about there. */
  resume({ wave, stats, coreCounts }: Pick<SimState, 'wave' | 'stats' | 'coreCounts'>): void {
    for (const k of ENEMY_KINDS) {
      const e = stats.byEnemy[k];
      if (e.spawned > 0) this.seenKinds.add(k);
      if (e.killed > 0) this.killedKinds.add(k);
      if (e.reachedHearth > 0) this.taken = true;
    }
    this.take((t) => {
      switch (t.on) {
        case 'missionStart': return true;
        case 'waveStart': return t.wave <= wave.index;
        case 'waveClear': return t.wave < wave.index || (t.wave === wave.index && !wave.inProgress);
        case 'firstSeen': return this.seenKinds.has(t.kind);
        case 'firstKill': return this.killedKinds.has(t.kind);
        case 'firstCoreTaken': return this.taken;
        case 'coreLost': return coreCounts.lost > 0 && (t.remaining ?? Infinity) >= coreCounts.total - coreCounts.lost;
        case 'towerBuilt': return stats.byTower[t.kind].built > 0;
        case 'bossSpawn': return [...this.seenKinds].some((k) => ENEMIES[k].size === 'boss');
        default: return false;
      }
    });
  }

  /** An enemy kind the player can see (call as often as you like). */
  seen(kind: EnemyKind): DialogueBeat[] {
    if (this.seenKinds.has(kind)) return [];
    this.seenKinds.add(kind);
    return this.take((t) => t.on === 'firstSeen' && t.kind === kind);
  }

  match(e: SimEvent): DialogueBeat[] {
    switch (e.type) {
      case 'waveStart': return this.take((t) => t.on === 'waveStart' && t.wave === e.wave);
      case 'waveClear': return this.take((t) => t.on === 'waveClear' && t.wave === e.wave);
      case 'coreGrabbed':
        if (this.taken) return [];
        this.taken = true;
        return this.take((t) => t.on === 'firstCoreTaken');
      case 'coreLost': {
        // The beat written for this exact count wins over the general one.
        const exact = this.take((t) => t.on === 'coreLost' && t.remaining === e.remaining);
        return exact.length ? exact : this.take((t) => t.on === 'coreLost' && t.remaining === undefined);
      }
      case 'enemyDeath':
        if (this.killedKinds.has(e.kind)) return [];
        this.killedKinds.add(e.kind);
        return this.take((t) => t.on === 'firstKill' && t.kind === e.kind);
      case 'enemySpawn': return ENEMIES[e.kind].size === 'boss' ? this.take((t) => t.on === 'bossSpawn') : [];
      case 'towerBuilt': return this.take((t) => t.on === 'towerBuilt' && t.kind === e.kind);
      case 'gameOver': return this.take((t) => t.on === e.outcome);
      default: return [];
    }
  }

  private take(hit: (t: DialogueTrigger) => boolean): DialogueBeat[] {
    const out: DialogueBeat[] = [];
    this.beats.forEach((b, i) => {
      if (this.played.has(i) || !hit(b.trigger)) return;
      if (b.once !== false && (b.once || !REPEATABLE.has(b.trigger.on))) this.played.add(i);
      out.push(b);
    });
    return out;
  }
}

/** Every line in the order it is likely to be needed, for prewarming speech. */
export function linesInOrder(beats: readonly DialogueBeat[]): DialogueBeat['lines'] {
  const rank = (t: DialogueTrigger): number => {
    switch (t.on) {
      case 'missionStart': return -1;
      case 'waveStart': return t.wave;
      case 'waveClear': return t.wave + 0.5;
      case 'towerBuilt': return 0.2;
      case 'firstSeen': case 'firstKill': return Math.max(0.3, ENEMIES[t.kind].tier * 0.6);
      case 'firstCoreTaken': return 1.2;
      case 'coreLost': return 3.2;
      case 'bossSpawn': return 6.2;
      default: return 7.2;
    }
  };
  return [...beats].sort((a, b) => rank(a.trigger) - rank(b.trigger)).flatMap((b) => b.lines);
}
