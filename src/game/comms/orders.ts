/**
 * Executes AdvisorCommands against the sim. The Advisor has checked them against a digest that is a
 * second old, so everything is checked again here, and the report says only what really happened.
 */
import { gateName, locate, many, namesSeveral, placeName, resolveNear, type DigestTower, type GameDigest } from '../../ai';
import type { AdvisorCommand } from '../../core/ai';
import { ABILITY_KINDS, CELL, TOWER_KINDS, type AbilityKind, type TowerKind, type Vec2, type Vec3 } from '../../core/types';
import { ABILITIES, ENEMIES, TOWERS } from '../../data';
import type { EnemyState, Sim, TowerState } from '../../sim';
import type { MissionCommands } from '../types';
import { canSee } from './digest';
import { NO_GROUND, chooseSite } from './sites';

export interface ExecutorDeps {
  sim: Sim;
  digest: GameDigest;
  /** What the Warden said; decides between "the Sentry" and "the Sentries". */
  request: string;
  commands: Pick<MissionCommands, 'setSpeed' | 'callNextWave' | 'focusHearth'>;
  selectedTowerId(): number;
  selectTower(id: number): void;
  focusCamera(pos: Vec3): void;
}

export interface OrderReport {
  done: string[];
  failed: string[];
  /** The commands behind `done`. */
  carried: AdvisorCommand[];
}

const COUNT_WORD = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
/** Letters of a line that the announcer still says whole. */
const SAID_WHOLE = 90;

/**
 * What the station's announcer says after an order that the Warden gave by voice: what the log says, where that is one
 * short line ("Order carried out: Sentry placed by the Hearth for 100 flux."), and the count of it where it is not ("Three
 * orders carried out. One not done."). The log keeps the full lines.
 */
export function announcement(done: readonly string[], failed: readonly string[] = []): string {
  const orders = (n: number): string => `${COUNT_WORD[n] ?? n} ${n === 1 ? 'order' : 'orders'}`;
  const whole = `Order carried out: ${done.join('. ')}.`;
  if (!failed.length) return done.length === 1 && whole.length <= SAID_WHOLE ? whole : `${orders(done.length)} carried out.`;
  return `${orders(done.length)} carried out. ${COUNT_WORD[failed.length] ?? failed.length} not done.`;
}

const MARK = ['Mk I', 'Mk II', 'Mk III'];
/** Cells: how far from the tower named a new one may stand ("a Rail beside the Scorch"). */
const NEAR_A_TOWER = 6;
const isOneOf = <T extends string>(list: readonly T[], v: string): v is T => (list as readonly string[]).includes(v);
type Which = { which: 'selected' | 'all' | 'kind' | 'id'; tower?: string; id?: number };

export function executeCommands(list: readonly AdvisorCommand[], d: ExecutorDeps): OrderReport {
  const out: OrderReport = { done: [], failed: [], carried: [] };
  if (d.sim.state.outcome !== 'playing') return { ...out, failed: list.length ? ['the battle is over'] : [] };
  /** Towers that this order has built, so that the next one can stand beside them: "a Quake by the gate and a Stasis next to it". */
  const fresh: DigestTower[] = [];
  for (const c of list.slice(0, 6)) {
    const n = d.sim.state.towers.length;
    const [ok, text] = execute(c, fresh.length ? { ...d, digest: { ...d.digest, towers: [...fresh, ...d.digest.towers] } } : d);
    (ok ? out.done : out.failed).push(text);
    if (ok) out.carried.push(c);
    const built = ok && c.cmd === 'build' && d.sim.state.towers.length > n ? d.sim.state.towers[d.sim.state.towers.length - 1] : null;
    if (built) fresh.unshift({ id: built.id, kind: built.kind, level: 0, x: built.cx, z: built.cz, kills: 0, damage: 0 });
  }
  return out;
}

function execute(c: AdvisorCommand, d: ExecutorDeps): [ok: boolean, text: string] {
  const { sim } = d;
  const s = sim.state;
  switch (c.cmd) {
    case 'build': {
      if (!isOneOf(TOWER_KINDS, c.tower)) return [false, 'I do not know that tower'];
      // A tower goes on the ground that was named: a cell the report puts at that gate or at the Hearth, or close to the tower
      // named. The best covered cell elsewhere is not taken in its place.
      const named = c.near && !c.cell ? locate(c.near, d.digest) : null;
      const landmark = c.near ? locate(c.near, { ...d.digest, towers: [] }) : null;
      const on = !named ? undefined
        : landmark ? (cell: Vec2): boolean => placeName(d.digest, cell).endsWith(landmark.name)
          : (cell: Vec2): boolean => Math.hypot(cell.x - named.at.x, cell.z - named.at.z) <= NEAR_A_TOWER;
      const site = chooseSite(sim, c.tower, {
        anchor: c.near ? resolveNear(c.near, d.digest) : null, ...(c.cell ? { exact: c.cell } : {}), lanePressure: d.digest.lanePressure, ...(on ? { on } : {}),
      });
      const name = TOWERS[c.tower].name;
      // The tower it was to stand beside was not built, or is gone: it is not put somewhere else.
      if (c.near && !c.cell && !named) return [false, `no ${name}: what it was to stand beside is not there`];
      if (!site.ok) return [false, `no ${name}: ${named && site.reason === NO_GROUND ? `there is no good ground for it ${landmark ? 'by' : 'near'} ${named.name}` : site.reason}`];
      if (sim.build(c.tower, site.cx, site.cz) === null) return [false, `the ${name} could not be placed`];
      return [true, `${name} placed ${placeName(d.digest, { x: site.cx, z: site.cz })} for ${Math.round(site.cost)} flux`];
    }
    case 'upgrade': {
      const hits = pick(c, d).filter((t) => t.level < 2 && t.state !== 'building' && t.state !== 'upgrading').sort((a, b) => b.damage - a.damage);
      if (!hits.length) return [false, 'there is nothing to upgrade there'];
      // "Upgrade the Sentry" means one, the hardest working that we can pay for; the others keep their flux. "Upgrade them" means all.
      if (c.which === 'kind' && c.tower && !namesSeveral(d.request, c.tower, true)) {
        const one = hits.find((t) => sim.upgrade(t.id));
        return one ? [true, `${TOWERS[one.kind].name} to ${MARK[one.level + 1]} upgrading`] : [false, 'there is not enough flux for the upgrade'];
      }
      const did = hits.filter((t) => sim.upgrade(t.id));
      if (!did.length) return [false, 'there is not enough flux for the upgrade'];
      const left = hits.length - did.length;
      return [true, `${summary(did, (t) => ` to ${MARK[t.level + 1]}`)} upgrading${left ? `, not enough flux for ${left} more` : ''}`];
    }
    case 'sell': {
      let hits = pick(c, d).filter((t) => sim.towerStats(t.id)?.canSell);
      // "Sell the Sentry" with five of them means one: selling cannot be taken back.
      if (c.which === 'kind' && c.tower && !namesSeveral(d.request, c.tower)) hits = hits.sort((a, b) => a.damage - b.damage).slice(0, 1);
      const names = summary(hits, () => '');
      let refund = 0;
      let n = 0;
      for (const t of hits) {
        const value = sim.towerStats(t.id)?.sellValue ?? 0;
        if (sim.sell(t.id)) { refund += value; n++; }
      }
      return n ? [true, `${names} sold for ${Math.round(refund)} flux`] : [false, 'there is nothing to sell there'];
    }
    case 'ability': return ability(c.ability, c.cell, sim);
    case 'speed':
      d.commands.setSpeed(c.value);
      return [true, `Speed ${c.value}×`];
    case 'pause':
      d.commands.setSpeed(0);
      return [true, 'Paused'];
    case 'nextWave': {
      if (s.wave.inProgress) return [false, 'this wave is still running'];
      const before = s.wave.index;
      d.commands.callNextWave();
      return s.wave.index > before ? [true, `Wave ${s.wave.index + 1} called in`] : [false, 'there is no wave left to call'];
    }
    case 'focus': {
      if (c.what === 'hearth') { d.commands.focusHearth(); return [true, 'Camera on the Hearth']; }
      if (c.what === 'entrance') {
        const e = d.digest.entrances.find((x) => x.id === String(c.id)) ?? d.digest.entrances[0];
        if (!e) return [false, 'there is no such gate'];
        const x = (e.x + 0.5) * CELL, z = (e.z + 0.5) * CELL;
        d.focusCamera({ x, y: sim.heightAt(x, z), z });
        return [true, `Camera on ${gateName(d.digest, e.id)}`];
      }
      if (c.what === 'tower') {
        const t = s.towers.find((x) => x.id === Number(c.id));
        if (!t) return [false, 'there is no such tower'];
        d.focusCamera({ x: t.x, y: t.y, z: t.z });
        d.selectTower(t.id);
        return [true, `Camera on the ${TOWERS[t.kind].name}`];
      }
      const e = threat(s.enemies);
      if (!e) return [false, 'there is no threat in sight'];
      d.focusCamera({ x: e.x, y: e.y, z: e.z });
      return [true, `Camera on ${e.carrying ? 'the thief' : `the ${ENEMIES[e.kind].name}`}`];
    }
  }
}

function pick(c: Which, d: ExecutorDeps): TowerState[] {
  const all = d.sim.state.towers;
  switch (c.which) {
    case 'all': return [...all];
    case 'id': return all.filter((t) => t.id === c.id);
    case 'kind': return all.filter((t) => t.kind === c.tower);
    case 'selected': return all.filter((t) => t.id === d.selectedTowerId());
  }
}

function summary(list: readonly TowerState[], each: (t: TowerState) => string): string {
  if (list.length === 1) return `${TOWERS[list[0].kind].name}${each(list[0])}`;
  const n = new Map<TowerKind, number>();
  for (const t of list) n.set(t.kind, (n.get(t.kind) ?? 0) + 1);
  return [...n].map(([k, c]) => `${c} ${c > 1 ? many(k) : TOWERS[k].name}`).join(', ');
}

/** The enemy that matters most: a thief close to the exit, a boss, or whoever is furthest along. */
export function threat(enemies: readonly EnemyState[]): EnemyState | null {
  let best: EnemyState | null = null;
  let top = -1;
  for (const e of enemies) {
    if (!canSee(e)) continue;
    const v = (e.carrying ? 3 : 0) + (ENEMIES[e.kind].size === 'boss' ? 2 : 0) + e.progress;
    if (v > top) { top = v; best = e; }
  }
  return best;
}

function ability(kind: string, cell: Vec2 | undefined, sim: Sim): [boolean, string] {
  if (!isOneOf(ABILITY_KINDS, kind)) return [false, 'I do not know that ability'];
  const s = sim.state;
  const name = ABILITIES[kind].name;
  const a = s.abilities.find((x) => x.kind === kind);
  if (!a?.unlocked) return [false, `${name} is not available here`];
  if (!a.ready) return [false, `${name} needs another ${Math.ceil(a.cooldown)} seconds`];
  const at = cell ? { x: (cell.x + 0.5) * CELL, z: (cell.z + 0.5) * CELL } : null;
  const aim = AIM[kind](sim, at);
  if (typeof aim === 'string') return [false, aim];
  if (!sim.useAbility(kind, aim.x, aim.z, aim.dx, aim.dz)) return [false, kind === 'recall_pulse' ? 'there are no loose cores to recall' : `${name} did not fire`];
  return [true, `${name} ${aim.note}`];
}

interface Aim { x: number; z: number; dx?: number; dz?: number; note: string }
const AIM: Record<AbilityKind, (sim: Sim, at: Vec2 | null) => Aim | string> = {
  recall_pulse: (sim) => ({ x: sim.state.hearth.x, z: sim.state.hearth.z, note: 'fired' }),
  orbital_lance: (sim, at) => aimLance(sim, at),
  overclock: (sim, at) => {
    const { towers, enemies } = sim.state;
    const r2 = ABILITIES.overclock.params.radius ** 2;
    const value = (t: TowerState): number => {
      if (TOWERS[t.kind].damageType === null || t.state === 'building' || t.state === 'upgrading') return 0;
      const busy = enemies.some((e) => canSee(e) && (e.x - t.x) ** 2 + (e.z - t.z) ** 2 <= (t.range * 1.3) ** 2);
      return (sim.towerStats(t.id)?.dps ?? 1) * (busy ? 1 : 0.15);
    };
    const v = towers.map(value);
    const total = (x: number, z: number): number => towers.reduce((n, t, i) => n + ((t.x - x) ** 2 + (t.z - z) ** 2 <= r2 ? v[i] : 0), 0);
    const best = at ? { ...at, n: total(at.x, at.z) } : towers.map((t) => ({ x: t.x, z: t.z, n: total(t.x, t.z) })).sort((a, b) => b.n - a.n)[0];
    if (!best || best.n <= 0) return 'there are no working towers to overclock';
    const count = towers.filter((t, i) => v[i] > 0 && (t.x - best.x) ** 2 + (t.z - best.z) ** 2 <= r2).length;
    return { x: best.x, z: best.z, note: `on ${count} tower${count === 1 ? '' : 's'}` };
  },
};

/** The strip through one of the enemies that destroys the most, allowing for the delay before impact. */
function aimLance(sim: Sim, at: Vec2 | null): Aim | string {
  const p = ABILITIES.orbital_lance.params;
  const dmg = p.damage + p.damagePerWave * Math.max(0, sim.state.wave.index);
  const pts = sim.state.enemies.filter(canSee).map((e) => {
    const v = ENEMIES[e.kind].speed * e.speedFactor * p.delay;
    const x = e.x + Math.sin(e.heading) * v, z = e.z + Math.cos(e.heading) * v;
    return { x, z, h: e.heading, w: Math.min(dmg, e.hp + e.shield) * (e.carrying ? 2 : 1) };
  });
  if (!pts.length) return 'there is nothing in sight to strike';
  let best = { n: 0, hits: 0, x: 0, z: 0, dx: 1, dz: 0 };
  const spots = at ? [{ ...at, h: 0, w: 0 }] : [...pts].sort((a, b) => b.w - a.w).slice(0, 60);
  for (const o of spots) for (let k = 0; k < 8; k++) {
    const dx = Math.sin(o.h + (k * Math.PI) / 8), dz = Math.cos(o.h + (k * Math.PI) / 8);
    let n = 0, hits = 0;
    for (const e of pts) {
      const ex = e.x - o.x, ez = e.z - o.z;
      if (Math.abs(ex * dx + ez * dz) > p.length / 2 || Math.abs(ex * dz - ez * dx) > p.width / 2) continue;
      n += e.w;
      hits++;
    }
    if (n > best.n) best = { n, hits, x: o.x, z: o.z, dx, dz };
  }
  if (!best.hits) return 'there is nothing to strike there';
  return { x: best.x, z: best.z, dx: best.dx, dz: best.dz, note: `on ${best.hits} target${best.hits === 1 ? '' : 's'}` };
}
