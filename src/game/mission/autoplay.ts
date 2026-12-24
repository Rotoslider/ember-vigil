/** Automation: a simple bot that plays through the sim's public API (`?autoplay=1`, dev page, screenshots). */
import { CELL, SIM_DT, TOWER_KINDS, isBuildableChar, cellAt } from '../../core/types';
import type { TowerKind } from '../../core/types';
import { TOWERS } from '../../data';
import type { Sim } from '../../sim';

export interface Autoplay {
  /** Call after every sim step. */
  step(): void;
}

/** Builds along the route (best-covered cells first), upgrades, uses abilities and calls waves early. */
export function createAutoplay(sim: Sim, opts: { maxTowers?: number; callEarly?: boolean; pads?: boolean } = {}): Autoplay {
  const map = sim.options.map;
  const max = opts.maxTowers ?? 28;
  const kinds: TowerKind[] = TOWER_KINDS.filter((k) => sim.options.allowedTowers.includes(k));
  const pts = [...map.entrances.flatMap((e) => sim.pathPreview(e.id)), ...sim.exitPreview()];
  const cells: { cx: number; cz: number; score: number }[] = [];
  for (let cz = 0; cz < map.height; cz++) for (let cx = 0; cx < map.width; cx++) {
    const c = cellAt(map, cx, cz);
    if (opts.pads === false ? !isBuildableChar(c) : c !== 'B') continue;
    const x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL;
    let score = 0;
    for (const p of pts) if ((p.x - x) ** 2 + (p.z - z) ** 2 < 14 * 14) score++;
    cells.push({ cx, cz, score });
  }
  cells.sort((a, b) => b.score - a.score);
  let next = 0, kind = 0, t = 0;
  return {
    step() {
      t += SIM_DT;
      if (t < 0.8 || sim.state.outcome !== 'playing') return;
      t = 0;
      const s = sim.state;
      const k = kinds[kind % Math.max(1, kinds.length)];
      if (k && s.towers.length < max && next < cells.length) {
        if (s.flux >= sim.canBuild(k, -1, -1).cost) {
          const c = cells[next++];
          if (sim.build(k, c.cx, c.cz) !== null) kind++;
        } else if (s.flux < TOWERS[k].levels[0].cost * 0.4) kind++;
      } else {
        const up = s.towers.find((tw) => sim.towerStats(tw.id)?.canUpgrade);
        if (up) sim.upgrade(up.id);
      }
      if (s.coreCounts.loose > 0) sim.useAbility('recall_pulse', s.hearth.x, s.hearth.z);
      if (s.enemies.length > 8) {
        const e = s.enemies[s.enemies.length >> 1];
        sim.useAbility('orbital_lance', e.x, e.z, Math.sin(e.heading), Math.cos(e.heading));
      }
      if (opts.callEarly !== false && s.wave.canCallEarly && !s.wave.inProgress && s.towers.length >= 5) sim.callNextWave();
    },
  };
}
