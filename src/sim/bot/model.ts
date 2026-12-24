/**
 * How the bot judges a defence. For every lane and enemy kind it estimates the hull the standing
 * towers can remove (rate of fire against that kind × time the kind spends under the guns) and
 * compares it with the hull that is coming. A purchase is worth the leak it removes. Counters, kill
 * zones, slows, marks and diminishing returns all fall out of that one number.
 */
import { CELL, ENEMY_KINDS, TOWER_KINDS } from '../../core/types';
import type { EnemyKind, TowerKind } from '../../core/types';
import {
  DIFFICULTY, ELITE, ENEMIES, TOWERS, availableEnemies, effectiveTowerDamageMult, isEndless, mutatorEffects, resolveEffects,
  techEffects, timeToKill, towerDps, towerNominalTargets, towerParam, waveBudget, waveHpScale,
} from '../../data';
import type { ResolvedEffects } from '../../data';
import type { Sim } from '../sim';
import type { TowerState } from '../types';
import type { Routes } from './routes';
import type { SkillProfile } from './skills';

const K = ENEMY_KINDS.length;
const kindIndex = new Map<EnemyKind, number>(ENEMY_KINDS.map((k, i) => [k, i]));

const ehp = (k: EnemyKind): number => {
  const e = ENEMIES[k];
  let v = e.hp + e.shield;
  for (const a of e.abilities) if (a.type === 'spawnOnDeath') v += a.count * ENEMIES[a.kind].hp;
  return v;
};
const EHP = ENEMY_KINDS.map(ehp);
const SPEED = ENEMY_KINDS.map((k) => ENEMIES[k].speed);
const FLYING = ENEMY_KINDS.map((k) => ENEMIES[k].flying);
const BOSS = ENEMY_KINDS.map((k) => ENEMIES[k].size === 'boss');
/** How tightly a kind packs: area weapons catch this share of their nominal target count. */
const CROWD = ENEMY_KINDS.map((k) => {
  const s = ENEMIES[k].size;
  return k === 'skitter' ? 1.5 : s === 'small' ? 1 : s === 'medium' ? 0.85 : s === 'large' ? 0.55 : 0.25;
});

/**
 * Paper rate → damage actually dealt in play, fitted on random-purchase games (tools/balance README,
 * "Calibrating the bot"). Reach and area beat the paper; short range and overkill fall short of it.
 */
const FIELD_FACTOR: Record<TowerKind, number> = {
  sentry: 0.95, scorch: 0.55, lance: 0.8, stasis: 1, rail: 1.8, quake: 0.95, mortar: 1.9, javelin: 1.55, arc: 0.6, beacon: 1, dronebay: 0.9,
};

/** Hull per second one tower removes from one kind while it streams past (Mk × kind), before effects. */
function buildRates(): Record<TowerKind, Float32Array[]> {
  const out = {} as Record<TowerKind, Float32Array[]>;
  for (const kind of TOWER_KINDS) {
    out[kind] = [0, 1, 2].map((level) => {
      const row = new Float32Array(K);
      const st = TOWERS[kind].levels[level];
      if (!TOWERS[kind].damageType) return row;
      ENEMY_KINDS.forEach((ek, i) => {
        const e = ENEMIES[ek];
        let ttk = timeToKill(kind, level, ek);
        if (!(ttk < Infinity)) {
          // bosses outlive the paper clock; what counts is that the tower can hurt them at all
          ttk = towerDps(kind, level) > 0 && (e.flying ? TOWERS[kind].targets.air : TOWERS[kind].targets.ground) ? 600 : Infinity;
        }
        if (!(ttk < Infinity)) return;
        let rate = (e.hp + e.shield) / Math.max(ttk, st.fireInterval, 0.35);
        if (kind === 'arc') rate = 0.5 * (rate + Math.min(rate, (towerDps(kind, level) * (e.resist.electric ?? 1)) * (e.shield > 0 ? 1.4 : 1)));
        rate *= 1 + (towerNominalTargets(kind, level) - 1) * CROWD[i];
        if (kind === 'mortar' && e.speed > 5) rate *= 0.5; // shells land where the runner was
        if (kind === 'rail' && e.speed > 5) rate *= 0.75;
        if (kind === 'quake' && ek === 'burrower') rate *= 1.5;
        row[i] = rate * FIELD_FACTOR[kind];
      });
      return row;
    });
  }
  return out;
}
let RATES: Record<TowerKind, Float32Array[]> | null = null;

/** What the bot believes is coming: hull and heads per lane and kind. */
export interface Outlook {
  /** [lane * K + kind] */
  hull: Float32Array;
  heads: Float32Array;
  /** Seconds a lane's stream takes to pass a point. */
  stream: Float32Array;
}

export interface Offer {
  action: 'build' | 'upgrade';
  kind: TowerKind;
  /** build: cell index; upgrade: tower id. */
  at: number;
  cost: number;
  /** Leak removed, 0–1 scale. */
  gain: number;
}

export class DefenceModel {
  readonly fx: ResolvedEffects;
  private readonly rates: Record<TowerKind, Float32Array[]>;
  private readonly speed: Float32Array;
  private readonly rangeMult: number;
  private routes!: Routes;
  private L = 0;
  private slow = new Float32Array(0);
  private mark = new Float32Array(0);
  private seen = new Uint8Array(0);
  /** Rate of fire over each sample per kind (only what Stasis/Beacon valuations need). */
  private dens = new Float32Array(0);
  /** Damage capacity [lane*K+kind] of the standing towers. */
  private cap = new Float32Array(0);
  private readonly inRange = new Map<string, Int16Array>();
  private outlook: Outlook = { hull: new Float32Array(0), heads: new Float32Array(0), stream: new Float32Array(0) };
  private weight = new Float32Array(0);
  private load = new Float32Array(0);
  private readonly tmpA = new Float32Array(8);
  private readonly tmpW = new Float32Array(8);
  private readonly tmpO = new Float32Array(8);
  private hasBay = false;

  constructor(private readonly sim: Sim, private readonly skill: SkillProfile) {
    const o = sim.options;
    this.fx = resolveEffects([...mutatorEffects(o.mutators), ...techEffects(o.tech), o.effects ?? {}]);
    RATES ??= buildRates();
    const base = RATES;
    const m = skill.matchups;
    this.rates = {} as Record<TowerKind, Float32Array[]>;
    for (const kind of TOWER_KINDS) {
      const dmg = effectiveTowerDamageMult(kind, this.fx) * this.fx.towerFireRateMult;
      this.rates[kind] = base[kind].map((row, level) => {
        const plain = towerDps(kind, level) * (1 + (towerNominalTargets(kind, level) - 1) * 0.6);
        return row.map((v) => (v > 0 ? v * m + plain * (1 - m) : 0) * dmg);
      });
    }
    const d = DIFFICULTY[o.difficulty];
    this.speed = Float32Array.from(SPEED, (v) => v * d.enemySpeed * this.fx.enemySpeedMult);
    this.rangeMult = this.fx.towerRangeMult;
  }

  setRoutes(r: Routes): void {
    this.routes = r;
    this.L = r.lanes.length;
    this.slow = new Float32Array(r.n);
    this.mark = new Float32Array(r.n);
    this.seen = new Uint8Array(r.n);
    this.dens = new Float32Array(r.n * K);
    this.cap = new Float32Array(this.L * K);
    this.weight = new Float32Array(this.L * K);
    this.load = new Float32Array(this.L);
    this.inRange.clear();
  }

  /** Expected enemies: the preview (if the skill reads it), what was seen lately, and a hunch about later. */
  makeOutlook(wave: number, memory: Float32Array | null): Outlook {
    const { sim, L } = this;
    const o = sim.options;
    const hull = new Float32Array(L * K);
    const heads = new Float32Array(L * K);
    const stream = new Float32Array(L);
    const diff = DIFFICULTY[o.difficulty];
    const laneOf = new Map(this.routes.lanes.map((l, i) => [l.id, i]));
    const scale = (w: number): number => waveHpScale(w) * diff.enemyHp * this.fx.enemyHpMult;
    const add = (lane: number, k: number, count: number, mult: number): void => {
      hull[lane * K + k] += count * EHP[k] * mult;
      heads[lane * K + k] += count;
    };
    const preview = this.skill.readsPreview ? sim.wavePreview(wave) : null;
    if (preview) {
      for (const p of preview) {
        const lane = laneOf.get(p.entrance);
        if (lane !== undefined) add(lane, kindIndex.get(p.kind)!, p.count, scale(wave) * (p.elite ? ELITE.hpMult : 1));
      }
    }
    let sum = 0;
    for (const v of hull) sum += v;
    if (memory && memory.length === hull.length) {
      let ms = 0;
      for (let i = 0; i < K * L; i++) ms += memory[i] * EHP[i % K];
      const share = preview ? 0.35 : 1;
      const mult = ms > 0 ? (sum > 0 ? (sum * share) / ms : scale(wave)) : 0;
      if (mult > 0) for (let i = 0; i < K * L; i++) if (memory[i] > 0) add((i / K) | 0, i % K, memory[i], mult);
    }
    sum = 0;
    for (const v of hull) sum += v;
    const guess = waveBudget(wave, o.waveCount, diff) * 22 * waveHpScale(wave) * diff.enemyHp;
    const foresight = sum > 0 ? this.skill.foresight : 1;
    if (foresight > 0) {
      const later = isEndless(o.waveCount) ? wave + 3 : Math.min(wave + 4, Math.floor(o.waveCount) - 1);
      const kinds = availableEnemies(later, o.waveCount, o.allowedEnemies);
      // everyone knows how the mission ends once a boss is on the roster
      for (const kind of kinds) {
        const k = kindIndex.get(kind)!;
        if (!BOSS[k] || hull.some((v, i) => i % K === k && v > 0)) continue;
        const lanes = this.routes.lanes.map((l, i) => (l.air === FLYING[k] ? i : -1)).filter((i) => i >= 0);
        for (const lane of lanes) add(lane, k, this.skill.foresight / lanes.length, scale(later));
      }
      const pot = (foresight * (sum > 0 ? sum : guess)) / Math.max(1, kinds.length);
      for (const kind of kinds) {
        const k = kindIndex.get(kind)!;
        if (BOSS[k]) continue;
        const lanes = this.routes.lanes.map((l, i) => (l.air === FLYING[k] ? i : -1)).filter((i) => i >= 0);
        for (const lane of lanes) {
          hull[lane * K + k] += pot / lanes.length;
          heads[lane * K + k] += pot / lanes.length / EHP[k];
        }
      }
    }
    for (let l = 0; l < L; l++) {
      let n = 0;
      for (let k = 0; k < K; k++) n += heads[l * K + k];
      stream[l] = Math.min(35, 3 + n * 0.55);
    }
    return { hull, heads, stream };
  }

  setOutlook(o: Outlook): void {
    this.outlook = o;
    const { L } = this;
    let totalHull = 0;
    let totalHeads = 0;
    for (let i = 0; i < L * K; i++) { totalHull += o.hull[i]; totalHeads += o.heads[i]; }
    for (let l = 0; l < L; l++) {
      let own = 0;
      for (let k = 0; k < K; k++) {
        const i = l * K + k;
        own += o.hull[i];
        this.weight[i] = o.hull[i] <= 0 ? 0 : 0.5 * (o.hull[i] / (totalHull || 1)) + 0.5 * (o.heads[i] / (totalHeads || 1));
      }
      this.load[l] = Math.max(60, 0.8 * own + 0.2 * totalHull);
    }
  }

  /** Re-evaluate the standing towers for the current outlook (after setRoutes with the same lanes). */
  look(): void {
    this.setOutlook(this.outlook);
    this.refresh();
  }

  private range(kind: TowerKind, level: number): number {
    return TOWERS[kind].levels[level].range * this.rangeMult;
  }

  private samples(x: number, z: number, range: number, minRange: number): Int16Array {
    const key = `${x},${z},${range.toFixed(1)}`;
    let hit = this.inRange.get(key);
    if (!hit) {
      const r = this.routes;
      const out: number[] = [];
      const r2 = range * range;
      const m2 = minRange * minRange;
      for (let i = 0; i < r.n; i++) {
        const d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2;
        if (d <= r2 && d >= m2) out.push(i);
      }
      this.inRange.set(key, (hit = Int16Array.from(out)));
    }
    return hit;
  }

  /** Metres of route a position sees (used for "worst corner" picks and sanity checks). */
  reach(x: number, z: number, range: number): number {
    let s = 0;
    for (const i of this.samples(x, z, range, 0)) s += this.routes.w[i];
    return s;
  }

  private levelOf(t: TowerState): number {
    return t.state === 'upgrading' ? Math.min(2, t.level + 1) : t.level;
  }

  /** Recompute everything the standing towers contribute. */
  refresh(): void {
    const { routes: r, L } = this;
    const towers = this.sim.state.towers;
    this.slow.fill(0);
    this.mark.fill(0);
    this.seen.fill(0);
    this.dens.fill(0);
    this.cap.fill(0);
    this.hasBay = false;
    for (const t of towers) {
      const lv = this.levelOf(t);
      if (t.kind === 'stasis') {
        const s = towerParam('stasis', lv, 'slowPct');
        for (const i of this.samples(t.x, t.z, this.range('stasis', lv), 0)) this.slow[i] = Math.max(this.slow[i], s);
      } else if (t.kind === 'beacon') {
        const m = towerParam('beacon', lv, 'markPct');
        for (const i of this.samples(t.x, t.z, this.range('beacon', lv), 0)) { this.mark[i] = Math.max(this.mark[i], m); this.seen[i] = 1; }
      } else if (t.kind === 'dronebay') this.hasBay = true;
      for (const i of this.samples(t.x, t.z, 6, 0)) this.seen[i] = 1;
    }
    for (const t of towers) {
      if (!TOWERS[t.kind].damageType) continue;
      const lv = this.levelOf(t);
      const rate = this.rates[t.kind][lv];
      this.exposure(t.x, t.z, t.kind, lv);
      for (let l = 0; l < L; l++) for (let k = 0; k < K; k++) if (this.weight[l * K + k] > 0) this.cap[l * K + k] += this.capacity(rate, l, k);
      for (const i of this.samples(t.x, t.z, this.range(t.kind, lv), TOWERS[t.kind].levels[lv].minRange ?? 0)) {
        for (let k = 0; k < K; k++) this.dens[i * K + k] += rate[k];
      }
    }
  }

  /** Fills tmpA (metres under fire, slows and marks included) and tmpW (same, revealed part only), tmpO (same, where burrowers are exposed) per lane. */
  private exposure(x: number, z: number, kind: TowerKind, level: number): void {
    const r = this.routes;
    this.tmpA.fill(0);
    this.tmpW.fill(0);
    this.tmpO.fill(0);
    for (const i of this.samples(x, z, this.range(kind, level), TOWERS[kind].levels[level].minRange ?? 0)) {
      const v = (r.w[i] / (1 - this.slow[i])) * (1 + this.mark[i]);
      this.tmpA[r.lane[i]] += v;
      if (this.seen[i]) this.tmpW[r.lane[i]] += v;
      if (r.open[i] || kind === 'quake') this.tmpO[r.lane[i]] += v;
    }
  }

  private capacity(rate: Float32Array, lane: number, k: number): number {
    if (rate[k] <= 0) return 0;
    let a = this.tmpA[lane];
    if (a <= 0) return 0;
    if (ENEMY_KINDS[k] === 'shade') a = 0.35 * a + 0.65 * this.tmpW[lane];
    if (ENEMY_KINDS[k] === 'burrower') { a = this.tmpO[lane]; if (a <= 0) return 0; }
    // a tower works for as long as the stream passes it, plus the walk of a single unit through its range
    return rate[k] * (a / this.speed[k] + (BOSS[k] ? 0 : this.outlook.stream[lane] * Math.min(1, a / 24)));
  }

  /**
   * Saturating satisfaction of one lane/kind demand: the first guns that can hurt a kind at all count most, and
   * there is a long tail because a good defence also covers the next waves.
   */
  private sat(cap: number, lane: number): number {
    const x = cap / this.load[lane];
    const g = this.skill.plugsGaps;
    return 1 - g * Math.exp(-x / 0.8) - (1 - g) * Math.exp(-x / 2.6);
  }

  /** 0–1: how ready the standing defence is for the outlook. */
  readiness(): number {
    let u = 0;
    for (let l = 0; l < this.L; l++) for (let k = 0; k < K; k++) {
      const i = l * K + k;
      if (this.weight[i] > 0) u += this.weight[i] * this.sat(this.cap[i], l);
    }
    return u;
  }

  /** Value of a tower of `kind`/`level` standing at x,z, optionally replacing its lower mark. */
  gain(kind: TowerKind, level: number, x: number, z: number, replaces = -1): number {
    const { routes: r, L, weight, cap } = this;
    if (TOWERS[kind].damageType) {
      let g = 0;
      const rate = this.rates[kind][level];
      const old = replaces >= 0 ? this.rates[kind][replaces] : null;
      const oldCap = this.oldCap;
      if (old) {
        this.exposure(x, z, kind, replaces);
        for (let l = 0; l < L; l++) for (let k = 0; k < K; k++) oldCap[l * K + k] = weight[l * K + k] > 0 ? this.capacity(old, l, k) : 0;
      }
      this.exposure(x, z, kind, level);
      for (let l = 0; l < L; l++) {
        for (let k = 0; k < K; k++) {
          const i = l * K + k;
          if (weight[i] <= 0) continue;
          const add = this.capacity(rate, l, k) - (old ? oldCap[i] : 0);
          if (add !== 0) g += weight[i] * (this.sat(cap[i] + add, l) - this.sat(cap[i], l));
        }
      }
      if (kind === 'dronebay' && level === 0 && !this.hasBay) g += (this.sim.state.stats.coresLost > 0 ? 0.03 : 0.012) * this.skill.synergy;
      return kind === 'dronebay' ? g * this.skill.synergy : g;
    }
    // Stasis / Beacon: what they add to the guns already covering the same stretch
    const s = kind === 'stasis' ? towerParam('stasis', level, 'slowPct') : 0;
    const m = kind === 'beacon' ? towerParam('beacon', level, 'markPct') : 0;
    const add = this.oldCap;
    add.fill(0, 0, L * K);
    let revealed = 0;
    for (const i of this.samples(x, z, this.range(kind, level), 0)) {
      const tm = 1 / (1 - this.slow[i]);
      const mk = 1 + this.mark[i];
      const d = s > this.slow[i] ? (1 / (1 - s) - tm) * mk : m > this.mark[i] ? (m - this.mark[i]) * tm * 2 : 0;
      const l = r.lane[i];
      for (let k = 0; k < K; k++) {
        if (weight[l * K + k] <= 0) continue;
        const dens = this.dens[i * K + k];
        if (dens <= 0) continue;
        add[l * K + k] += ((r.w[i] * d) / this.speed[k]) * dens * (BOSS[k] && s > 0 ? 0.4 : 1);
        if (m > 0 && !this.seen[i] && ENEMY_KINDS[k] === 'shade') { add[l * K + k] += (r.w[i] / this.speed[k]) * dens * 0.65; revealed++; }
      }
    }
    let g = 0;
    for (let i = 0; i < L * K; i++) if (add[i] > 0) g += weight[i] * (this.sat(cap[i] + add[i], (i / K) | 0) - this.sat(cap[i], (i / K) | 0));
    if (s > 0) g *= 0.6;
    if (m > 0) g *= revealed > 0 ? 1 : 1.1; // the bounty bonus
    return g * this.skill.synergy;
  }
  private readonly oldCap = new Float32Array(8 * K);

  /** Every purchase on the table. `cells` are candidate build cells. */
  offers(cells: readonly number[], cost: (kind: TowerKind, level: number) => number, minReach: number): Offer[] {
    const { sim } = this;
    const w = sim.options.map.width;
    const out: Offer[] = [];
    for (const c of cells) {
      const x = ((c % w) + 0.5) * CELL;
      const z = (Math.floor(c / w) + 0.5) * CELL;
      for (const kind of sim.options.allowedTowers) {
        const range = this.range(kind, 0);
        if (this.reach(x, z, range) < minReach) continue;
        const gain = this.gain(kind, 0, x, z);
        if (gain > 0) out.push({ action: 'build', kind, at: c, cost: cost(kind, 0), gain });
      }
    }
    for (const t of sim.state.towers) {
      if (t.level >= 2 || t.state === 'upgrading' || t.state === 'building') continue;
      const gain = this.gain(t.kind, t.level + 1, t.x, t.z, t.level);
      if (gain > 0) out.push({ action: 'upgrade', kind: t.kind, at: t.id, cost: cost(t.kind, t.level + 1), gain });
    }
    return out;
  }

  static readonly kinds = K;
  static kindIndex(k: EnemyKind): number { return kindIndex.get(k)!; }
}
