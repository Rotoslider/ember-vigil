/**
 * A headless player. createBot(sim, { skill, seed }) and call act() once per sim tick (before or after
 * step(), but always at the same place). Deterministic: same sim options, skill and seed → same game.
 * It uses the public Sim API and sim.state only.
 */
import { ABILITY_KINDS, CELL, SIM_DT, cellAt } from '../../core/types';
import type { AbilityKind, TowerKind } from '../../core/types';
import { Rng } from '../../core/util';
import { ABILITIES, TOWERS, effectiveTowerCost } from '../../data';
import type { Sim } from '../sim';
import type { EnemyState, TowerState } from '../types';
import { DefenceModel } from './model';
import type { Offer } from './model';
import { PathSketch, currentRoutes, planMaze } from './routes';
import type { MazePlan } from './routes';
import { SKILLS } from './skills';
import type { BotSkill, SkillProfile } from './skills';

export interface BotOptions {
  skill: BotSkill;
  seed: number;
  /** Overrides on the skill's profile (experiments, attract-mode personalities). */
  tune?: Partial<SkillProfile>;
  /** Buys a random tower kind each time (at the best site for it, upgrading as often as building): unbiased tower statistics. */
  randomKinds?: boolean;
  /** Keeps `share` (0–1) of its spending in one tower kind once it owns a basic defence: what is that tower worth in a mix? */
  favour?: { kind: TowerKind; share: number };
}

export interface BotStats {
  builds: number;
  upgrades: number;
  sells: number;
  earlyCalls: number;
  abilities: Record<AbilityKind, number>;
  /** Cells of route added by mazing. */
  mazeGain: number;
}

export interface Bot {
  readonly skill: BotSkill;
  /** Call once per sim tick. */
  act(): void;
  readonly stats: Readonly<BotStats>;
  /** What it is saving for / about to do, for overlays and logs. */
  readonly intent: string;
}

const secs = (s: number): number => Math.max(1, Math.round(s / SIM_DT));

export function createBot(sim: Sim, opts: BotOptions): Bot {
  return new BotImpl(sim, opts);
}

class BotImpl implements Bot {
  readonly skill: BotSkill;
  readonly stats: BotStats = { builds: 0, upgrades: 0, sells: 0, earlyCalls: 0, abilities: { orbital_lance: 0, overclock: 0, recall_pulse: 0 }, mazeGain: 0 };
  intent = 'looking at the map';
  private readonly p: SkillProfile;
  private readonly rng: Rng;
  private readonly model: DefenceModel;
  private readonly cells: number[] = [];
  private readonly open: Uint8Array;
  private readonly w: number;
  private readonly sketch: PathSketch;

  private goal: Offer | null = null;
  private goalScore = 0;
  private nextAct = 0;
  private nextPlan = 0;
  private nextAbility = 0;
  private pathVersion = -1;
  private wave = -2;
  private onRoute = new Set<number>();
  private maze: MazePlan | null = null;
  private mazeLooked = false;
  /** Heads per [lane*K+kind] seen lately (decays every wave). */
  private memory: Float32Array | null = null;
  private lastSeenId = 0;
  /** Furthest anything got this wave (>1 = it reached the Hearth). */
  private worst = 0;
  private coresAtWave = 0;
  private earnedAt = 0;
  private income = 6;
  private sellCheck = 0;
  /** Placement cells it misjudged this mission (novices keep a few blind spots). */
  private readonly bias = new Map<number, number>();

  private readonly randomKinds: boolean;
  private readonly favour: BotOptions['favour'];
  private favourSpent = 0;

  constructor(private readonly sim: Sim, opts: BotOptions) {
    this.randomKinds = !!opts.randomKinds;
    this.favour = opts.favour;
    this.skill = opts.skill;
    this.p = { ...SKILLS[opts.skill], ...opts.tune };
    this.rng = new Rng((Math.imul(opts.seed | 0, 0x9e3779b1) ^ 0x5b07) >>> 0);
    this.model = new DefenceModel(sim, this.p);
    const map = sim.options.map;
    this.w = map.width;
    this.open = new Uint8Array(map.width * map.height);
    this.sketch = new PathSketch(map);
    for (let z = 0; z < map.height; z++) {
      for (let x = 0; x < map.width; x++) {
        const c = cellAt(map, x, z);
        if (c !== 'B' && c !== 'o') continue;
        this.cells.push(z * map.width + x);
        if (c === 'o') this.open[z * map.width + x] = 1;
      }
    }
    this.nextAct = secs(this.p.actInterval);
    this.coresAtWave = sim.state.coreCounts.total;
  }

  act(): void {
    const s = this.sim.state;
    if (s.outcome !== 'playing') return;
    if (s.wave.index !== this.wave) this.onWave();
    if (s.tick % 10 === 0) this.watch();
    if (s.tick >= this.nextAbility) this.abilities();
    if (s.tick >= this.nextAct) {
      this.nextAct = s.tick + secs(this.p.actInterval * this.rng.range(0.8, 1.3));
      this.spend();
      if (this.p.callsEarly) this.maybeCall();
    }
  }

  // ─────────────────────────────────────────────────────────── observation
  private onWave(): void {
    const s = this.sim.state;
    this.wave = s.wave.index;
    this.worst = 0;
    this.coresAtWave = s.coreCounts.total - s.coreCounts.lost;
    if (this.memory) for (let i = 0; i < this.memory.length; i++) this.memory[i] *= 0.55;
    this.nextPlan = 0;
    if (this.p.setsTargeting) {
      for (const t of s.towers) {
        const mode = t.kind === 'lance' ? 'strong' : 'carrier';
        if (TOWERS[t.kind].damageType && t.targeting !== mode) this.sim.setTargeting(t.id, mode);
      }
    }
    this.sellCheck = s.tick + secs(2);
  }

  private watch(): void {
    const s = this.sim.state;
    const lanes = this.sim.options.map.entrances.length + (this.sim.options.map.airLanes?.length ?? 0);
    this.memory ??= new Float32Array(lanes * DefenceModel.kinds);
    let maxId = this.lastSeenId;
    for (const e of s.enemies) {
      if (e.mode !== 'advance') this.worst = Math.max(this.worst, 1.2);
      else if (e.progress > this.worst) this.worst = e.progress;
      if (e.id <= this.lastSeenId || !e.visible) continue;
      if (e.id > maxId) maxId = e.id;
      if (e.summoned) continue;
      const lane = this.laneOf(e.entrance);
      if (lane >= 0) this.memory[lane * DefenceModel.kinds + DefenceModel.kindIndex(e.kind)] += e.elite ? 2 : 1;
    }
    this.lastSeenId = maxId;
    if (s.tick % 300 === 0) {
      this.income = 0.5 * this.income + 0.5 * Math.max(1, (s.stats.fluxEarned - this.earnedAt) / 10);
      this.earnedAt = s.stats.fluxEarned;
    }
  }

  private laneOf(id: string): number {
    const map = this.sim.options.map;
    const g = map.entrances.findIndex((e) => e.id === id);
    if (g >= 0) return g;
    const a = (map.airLanes ?? []).findIndex((l) => l.id === id);
    return a >= 0 ? map.entrances.length + a : -1;
  }

  private look(): void {
    const s = this.sim.state;
    if (this.pathVersion !== s.pathVersion) {
      this.pathVersion = s.pathVersion;
      const routes = currentRoutes(this.sim);
      this.model.setRoutes(routes);
      this.onRoute.clear();
      for (let i = 0; i < routes.n; i++) {
        if (!routes.lanes[routes.lane[i]].air) this.onRoute.add(Math.floor(routes.z[i] / CELL) * this.w + Math.floor(routes.x[i] / CELL));
      }
    }
    const next = s.wave.inProgress && s.wave.time < 6 ? s.wave.index : s.wave.index + 1;
    const last = s.wave.total > 0 ? Math.min(next, s.wave.total - 1) : next;
    this.model.setOutlook(this.model.makeOutlook(last, this.memory));
    this.model.refresh();
  }

  // ─────────────────────────────────────────────────────────── spending
  private cost(kind: TowerKind, level: number): number {
    return effectiveTowerCost(kind, level, this.model.fx, this.sim.state.towers.length);
  }

  private spend(): void {
    const s = this.sim.state;
    if (s.tick >= this.nextPlan) this.replan();
    const g = this.goal;
    if (!g) return;
    if (g.action === 'upgrade') {
      const t = s.towers.find((v) => v.id === g.at);
      if (!t || t.level >= 2 || t.state === 'upgrading') { this.nextPlan = 0; this.goal = null; return; }
      if (s.flux < g.cost + this.p.reserve) return;
      // a tower under the knife does not shoot: wait for a lull
      if (!this.p.carelessUpgrades && t.targetId !== 0 && s.wave.inProgress) return;
      if (this.sim.upgrade(t.id)) {
        this.stats.upgrades++;
        if (g.kind === this.favour?.kind) this.favourSpent += g.cost;
      }
      this.goal = null;
      this.nextPlan = 0;
      return;
    }
    if (s.flux < g.cost + this.p.reserve) return;
    const cx = g.at % this.w;
    const cz = Math.floor(g.at / this.w);
    const id = this.sim.build(g.kind, cx, cz);
    if (id !== null) {
      this.stats.builds++;
      if (g.kind === this.favour?.kind) this.favourSpent += g.cost;
      if (this.p.setsTargeting && TOWERS[g.kind].damageType) this.sim.setTargeting(id, g.kind === 'lance' ? 'strong' : 'carrier');
    } else {
      const why = this.sim.canBuild(g.kind, cx, cz).reason;
      if (why === 'enemy in cell' || why === 'would trap enemies' || why === 'insufficient flux') return; // try again shortly
      this.bias.set(g.at, 0);
      if (this.maze?.cells.includes(g.at)) this.maze = null;
    }
    this.goal = null;
    this.nextPlan = 0;
  }

  /** Think: list every purchase, pick the best value for money given how long it would take to afford. */
  private replan(): void {
    const s = this.sim.state;
    this.nextPlan = s.tick + secs(this.p.replanInterval);
    this.look();
    if (this.p.mazes) this.lookForMaze();
    const mazeCells = new Set(this.maze?.cells ?? []);
    const free = this.cells.filter((c) => {
      if (this.bias.get(c) === 0) return false;
      if (this.sim.towerAt(c % this.w, Math.floor(c / this.w)) !== 0) return false;
      if (!this.open[c]) return true;
      return mazeCells.has(c) || (!this.maze && !this.onRoute.has(c));
    });
    if (s.towerLimit > 0 && s.towers.length >= s.towerLimit) free.length = 0;
    let offers = this.model.offers(free, (k, l) => this.cost(k, l), 6);
    if (this.randomKinds) {
      if (this.goal) return;
      const action = this.rng.chance(0.4) ? 'upgrade' : 'build';
      const kinds = [...new Set(offers.filter((o) => o.action === action).map((o) => o.kind))];
      if (kinds.length) {
        const kind = this.rng.pick(kinds);
        offers = offers.filter((o) => o.action === action && o.kind === kind);
      }
    }
    const fav = this.favour;
    if (fav && s.towers.length >= 4) {
      const wanted = this.favourSpent < fav.share * s.stats.fluxSpent;
      const pool = offers.filter((o) => (o.kind === fav.kind) === wanted);
      if (pool.length) offers = pool;
    }
    const danger = s.coreCounts.carried > 0 || (this.worst >= 1 && s.wave.inProgress);
    const patience = this.p.patience * (danger ? 0.25 : 1);
    const mazeBonus = this.maze ? this.mazeValue() : 0;
    let best: Offer | null = null;
    let bestScore = 0;
    for (const o of offers) {
      let gain = o.gain;
      if (o.action === 'upgrade') gain *= this.p.upgradeTaste;
      else if (mazeCells.has(o.at)) gain = Math.max(0, gain + mazeBonus);
      if (o.action === 'build') gain *= this.siteBias(o.at);
      const wait = Math.max(0, o.cost + this.p.reserve - s.flux) / this.income;
      const score = ((gain / o.cost) * (1 + this.p.noise * this.gauss())) / (1 + wait / patience);
      if (score > bestScore) { bestScore = score; best = o; }
    }
    // stick to the plan unless something is clearly better
    const g = this.goal;
    if (g && best && (g.at !== best.at || g.kind !== best.kind) && bestScore < this.goalScore * 1.15 && offers.some((o) => o.at === g.at && o.kind === g.kind)) return;
    this.goal = best;
    this.goalScore = bestScore;
    this.intent = best
      ? `${best.action} ${TOWERS[best.kind].name}${best.action === 'build' ? ` at ${best.at % this.w},${Math.floor(best.at / this.w)}` : ''} (${best.cost} flux)`
      : 'nothing left to buy';
  }

  /** Persistent misjudgement of a site: a novice thinks some mediocre corners are great. */
  private siteBias(cell: number): number {
    let b = this.bias.get(cell);
    if (b === undefined) {
      b = Math.max(0.15, 1 + this.p.noise * this.gauss());
      this.bias.set(cell, b);
    }
    return b;
  }

  private gauss(): number {
    return (this.rng.next() + this.rng.next() + this.rng.next() - 1.5) * 1.6;
  }

  // ─────────────────────────────────────────────────────────── mazing (expert)
  private blockedNow(): Uint8Array {
    const b = new Uint8Array(this.open.length);
    for (const t of this.sim.state.towers) b[t.cz * this.w + t.cx] = 1;
    return b;
  }

  private lookForMaze(): void {
    const s = this.sim.state;
    const standing = (c: number): boolean => this.sim.towerAt(c % this.w, Math.floor(c / this.w)) !== 0;
    if (this.maze) {
      this.maze.cells = this.maze.cells.filter((c) => !standing(c));
      if (!this.maze.cells.length) { this.stats.mazeGain += this.maze.after - this.maze.before; this.maze = null; }
      return;
    }
    // one look at the start, another once there is money for walls again
    if (this.mazeLooked && (s.wave.inProgress || s.wave.index % 3 !== 0)) return;
    this.mazeLooked = true;
    if (s.towerLimit > 0) return;
    this.maze = planMaze(this.sim.options.map, this.sketch, this.blockedNow(), 18);
  }

  /** Leak removed per wall: the standing guns judged on today's route against the route once every wall is up. */
  private mazeValue(): number {
    const m = this.maze!;
    const blocked = this.blockedNow();
    for (const c of m.cells) blocked[c] = 1;
    const today = this.model.readiness();
    const now = currentRoutes(this.sim);
    this.model.setRoutes(this.sketch.routes(blocked));
    this.model.look();
    const then = this.model.readiness();
    this.model.setRoutes(now);
    this.model.look();
    return (then - today) / m.cells.length;
  }

  // ─────────────────────────────────────────────────────────── waves, selling
  private maybeCall(): void {
    const s = this.sim.state;
    const w = s.wave;
    if (w.inProgress || !w.canCallEarly || s.enemies.length || s.coreCounts.loose > 0) return;
    if (s.tick === this.sellCheck || (this.p.sells && s.tick > this.sellCheck)) { this.sellCheck = Infinity; this.maybeSell(); }
    if (s.towers.some((t) => t.state !== 'active')) return;
    if (this.goal && s.flux >= this.goal.cost) return; // still shopping
    if (w.index < 0) { if (s.towers.length >= 3) this.call(); return; }
    if (this.worst > 0.62 || s.coreCounts.total - s.coreCounts.lost < this.coresAtWave) return;
    const preview = this.sim.wavePreview(w.index + 1);
    if (!preview || preview.some((p) => p.kind === 'cantor' || p.kind === 'seraph')) return;
    if (this.model.readiness() < 0.62) return;
    this.call();
  }

  private call(): void {
    if (this.sim.callNextWave()) this.stats.earlyCalls++;
  }

  /** Rarely: get rid of a tower that sees nothing any more (the route moved away). */
  private maybeSell(): void {
    const s = this.sim.state;
    if (s.towers.length < 8 || s.wave.index < 4) return;
    this.look();
    let worst: TowerState | null = null;
    let low = 5;
    for (const t of s.towers) {
      if (this.open[t.cz * this.w + t.cx]) continue; // could be a wall
      const r = this.model.reach(t.x, t.z, t.range);
      if (r < low) { low = r; worst = t; }
    }
    if (worst && this.sim.sell(worst.id)) { this.stats.sells++; this.nextPlan = 0; }
  }

  // ─────────────────────────────────────────────────────────── abilities
  private ready(kind: AbilityKind): boolean {
    for (const a of this.sim.state.abilities) if (a.kind === kind) return a.unlocked && a.ready;
    return false;
  }

  private abilities(): void {
    const s = this.sim.state;
    this.nextAbility = s.tick + secs(0.4);
    if (!s.enemies.length && s.coreCounts.loose === 0) return;
    for (const kind of ABILITY_KINDS) {
      if (!this.ready(kind)) continue;
      const cast = kind === 'recall_pulse' ? this.planRecall() : kind === 'orbital_lance' ? this.planLance() : this.planOverclock();
      if (!cast) continue;
      if (this.pending !== kind) {
        // noticed; the hand needs a moment
        this.pending = kind;
        this.nextAbility = s.tick + secs(this.p.abilityDelay * this.rng.range(0.7, 1.4));
        if (this.rng.chance(this.p.abilityMiss)) this.nextAbility += secs(6);
        return;
      }
      this.pending = null;
      if (this.sim.useAbility(kind, cast.x, cast.z, cast.dx, cast.dz)) this.stats.abilities[kind]++;
      return;
    }
    this.pending = null;
  }
  private pending: AbilityKind | null = null;

  private planRecall(): Cast | null {
    const s = this.sim.state;
    if (s.coreCounts.loose === 0) return null;
    let atRisk = 0;
    for (const c of s.cores) {
      if (c.state !== 'dropped' && c.state !== 'returning' && c.state !== 'towed') continue;
      if (Math.hypot(c.x - s.hearth.x, c.z - s.hearth.z) < 8) continue;
      for (const e of s.enemies) {
        if (!e.flying && Math.hypot(e.x - c.x, e.z - c.z) < 26) { atRisk++; break; }
      }
    }
    return atRisk >= 1 ? { x: s.hearth.x, z: s.hearth.z, dx: 0, dz: 1 } : null;
  }

  private planLance(): Cast | null {
    const s = this.sim.state;
    const P = ABILITIES.orbital_lance.params;
    const dmg = P.damage + P.damagePerWave * Math.max(0, s.wave.index);
    let best: Cast | null = null;
    let bestValue = 0;
    let tried = 0;
    for (const e of s.enemies) {
      const interesting = e.carrying > 0 || (e.progress > 0.35 && tried < 14);
      if (!interesting || e.burrowed || !e.visible) continue;
      tried++;
      const dx = Math.sin(e.heading);
      const dz = Math.cos(e.heading);
      const lead = this.speedOf(e) * (P.delay + (this.p.noise > 0.3 ? -0.6 : 0));
      const x = e.x + dx * lead;
      const z = e.z + dz * lead;
      let v = 0;
      for (const o of s.enemies) {
        if (o.burrowed) continue;
        const l = this.speedOf(o) * P.delay;
        const rx = o.x + Math.sin(o.heading) * l - x;
        const rz = o.z + Math.cos(o.heading) * l - z;
        if (Math.abs(rx * dx + rz * dz) > P.length / 2 || Math.abs(rx * dz - rz * dx) > P.width / 2 + o.radius) continue;
        v += (Math.min(o.hp + o.shield, dmg) / dmg) * (0.6 + 0.4 * o.progress) + (o.carrying > 0 ? 1.2 : 0);
      }
      if (v > bestValue) { bestValue = v; best = { x, z, dx, dz }; }
    }
    return bestValue >= 1.1 ? best : null;
  }

  private speedOf(e: EnemyState): number {
    return Math.hypot(e.x - e.px, e.z - e.pz) / SIM_DT;
  }

  private planOverclock(): Cast | null {
    const s = this.sim.state;
    let deep = 0;
    for (const e of s.enemies) if (e.progress > 0.55 || e.carrying > 0) deep += e.radius > 1.2 ? 4 : 1;
    if (deep < 6) return null;
    const r = ABILITIES.overclock.params.radius;
    let best: TowerState | null = null;
    let value = 0;
    for (const t of s.towers) {
      let v = 0;
      for (const o of s.towers) {
        if (Math.hypot(o.x - t.x, o.z - t.z) > r) continue;
        if (o.state === 'jammed') v += 1.5 * (o.level + 1);
        else if (o.state === 'active' && o.targetId !== 0) v += o.level + 1;
      }
      if (v > value) { value = v; best = t; }
    }
    return best && value >= 3 ? { x: best.x, z: best.z, dx: 0, dz: 1 } : null;
  }
}

interface Cast { x: number; z: number; dx: number; dz: number }
