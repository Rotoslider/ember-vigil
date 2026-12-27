/** Where an ordered tower goes: the best covered legal cell, near what the Warden named. */
import { CELL, cellAt, isBuildableChar, type TowerKind, type Vec2 } from '../../core/types';
import { TOWERS } from '../../data';
import type { Sim } from '../../sim';

export interface SiteQuery {
  /** Cell to stay close to. */
  anchor?: Vec2 | null;
  /** Exactly this cell if it is legal, else as close as possible. */
  exact?: Vec2;
  /** 0-1 per entrance: lanes that leak deserve more. */
  lanePressure?: Record<string, number>;
  /** Only cells for which this holds: the ground the Warden named. */
  on?: (cell: Vec2) => boolean;
}

/** The reason when no cell of the named ground will do. */
export const NO_GROUND = 'there is no good ground for it there';

export type Site = { ok: true; cx: number; cz: number; cost: number } | { ok: false; reason: string };

const REASON: Record<string, string> = {
  'game over': 'the battle is over', 'tower locked': 'it is not available here', 'tower limit reached': 'the tower limit is reached', 'insufficient flux': 'there is not enough flux',
};

interface Point { x: number; z: number; w: number }

/** Route samples a tower of this kind could shoot at, in metres. */
function targets(sim: Sim, kind: TowerKind, pressure: Record<string, number>): Point[] {
  const { map } = sim.options;
  const out: Point[] = [];
  if (TOWERS[kind].targets.ground || TOWERS[kind].damageType === null) {
    for (const e of map.entrances) for (const p of sim.pathPreview(e.id)) out.push({ x: p.x, z: p.z, w: 1 + (pressure[e.id] ?? 0) });
    for (const p of sim.exitPreview()) out.push({ x: p.x, z: p.z, w: 0.7 });
  }
  if (TOWERS[kind].targets.air) {
    const weight = TOWERS[kind].targets.ground ? 0.35 : 1;
    for (const lane of map.airLanes ?? []) for (let i = 1; i < lane.points.length; i++) {
      const a = lane.points[i - 1], b = lane.points[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z)));
      for (let k = 0; k < n; k++) out.push({ x: (a.x + ((b.x - a.x) * k) / n + 0.5) * CELL, z: (a.z + ((b.z - a.z) * k) / n + 0.5) * CELL, w: weight });
    }
    if (!out.length) for (const e of map.entrances) for (const p of sim.pathPreview(e.id)) out.push({ x: p.x, z: p.z, w: weight });
  }
  return out;
}

export function chooseSite(sim: Sim, kind: TowerKind, q: SiteQuery = {}): Site {
  const { map } = sim.options;
  const def = TOWERS[kind];
  const lv = def.levels[0];
  const points = targets(sim, kind, q.lanePressure ?? {});
  const support = def.damageType === null;
  const r2 = lv.range ** 2, min2 = (lv.minRange ?? 0) ** 2;
  const buff2 = (lv.params?.buffRadius ?? lv.range) ** 2;
  const anchor = q.exact ?? q.anchor;
  const cells: { cx: number; cz: number; score: number }[] = [];
  for (let cz = 0; cz < map.height; cz++) for (let cx = 0; cx < map.width; cx++) {
    const c = cellAt(map, cx, cz);
    if (!isBuildableChar(c) || sim.towerAt(cx, cz) || (q.on && !q.on({ x: cx, z: cz }))) continue;
    const x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL;
    let score = 0;
    for (const p of points) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d <= r2 && d >= min2) score += p.w;
    }
    if (support) for (const t of sim.state.towers) {
      const d = (t.x - x) ** 2 + (t.z - z) ** 2;
      if (t.kind === kind ? d <= r2 : false) score *= 0.3; // auras do not stack
      else if (kind === 'beacon' && d <= buff2) score += 4;
    }
    if (score <= 0 && !q.exact) continue;
    if (c === 'o') score *= 0.85; // leave the maze to the Warden when a pad is as good
    if (anchor) {
      const d2 = (cx - anchor.x) ** 2 + (cz - anchor.z) ** 2;
      score = q.exact ? -d2 : score / (1 + d2 / 16);
    }
    cells.push({ cx, cz, score });
  }
  cells.sort((a, b) => b.score - a.score);
  for (const c of cells.slice(0, 250)) {
    const check = sim.canBuild(kind, c.cx, c.cz);
    if (check.ok) return { ok: true, cx: c.cx, cz: c.cz, cost: check.cost };
    if (check.reason && REASON[check.reason]) return { ok: false, reason: REASON[check.reason] };
  }
  return { ok: false, reason: q.on ? NO_GROUND : 'there is no legal cell for it' };
}
