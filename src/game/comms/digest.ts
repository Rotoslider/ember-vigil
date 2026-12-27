/** Builds the GameDigest the Advisor thinks from: only what the player can see. */
import type { GameDigest } from '../../ai';
import type { EnemyKind } from '../../core/types';
import { ENEMIES } from '../../data';
import type { PreviewEntry } from '../../director';
import type { EnemyState, Sim, SimEvent } from '../../sim';
import type { MissionRuntime } from '../types';

/** The player can tell that it is there: the unit itself, or the furrow of one that travels underground. */
export const canNotice = (e: EnemyState): boolean => e.visible && (!e.cloaked || e.revealed);
/** The unit itself is in the open. */
export const canSee = (e: EnemyState): boolean => canNotice(e) && !e.burrowed;

export class DigestBuilder {
  private readonly builtAt = new Map<number, number>();
  private slow: Pick<GameDigest, 'lanePressure' | 'damageByType' | 'airLanes'> = { lanePressure: {}, damageByType: {}, airLanes: [] };
  private slowAt = -1e9;
  private readonly sim: Sim;

  constructor(private readonly rt: Pick<MissionRuntime, 'sim' | 'launch' | 'services' | 'selectedTowerId'>) {
    this.sim = rt.sim;
  }

  onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      if (e.type === 'towerReady' && !this.builtAt.has(e.id)) this.builtAt.set(e.id, this.sim.state.time);
      else if (e.type === 'waveClear' || e.type === 'waveStart') this.slowAt = -1e9;
    }
  }

  build(preview: PreviewEntry[]): GameDigest {
    const { sim } = this;
    const s = sim.state;
    const { mission, difficulty } = this.rt.launch;
    const next = s.wave.inProgress ? s.wave.index : s.wave.index + 1;
    // The wave context walks kill maps and clones scripts: a few times a minute is enough.
    if (Math.abs(s.time - this.slowAt) > 5) {
      this.slowAt = s.time;
      const c = sim.getWaveContext(next);
      const flyers = !mission.allowedEnemies.length || mission.allowedEnemies.some((k) => ENEMIES[k].flying);
      this.slow = { lanePressure: s.wave.index < 0 ? {} : c.lanePressure, damageByType: c.damageByType, airLanes: flyers ? c.airLanes : [] };
    }
    const enemies: Partial<Record<EnemyKind, number>> = {};
    let seen = 0;
    for (const e of s.enemies) if (canNotice(e)) { enemies[e.kind] = (enemies[e.kind] ?? 0) + 1; seen++; }
    const hud = this.rt.services.ui.hud.peek();
    return {
      missionId: mission.id, missionName: mission.name, biome: mission.map.biome, difficulty,
      timeSec: s.time, speed: hud.speed, paused: hud.paused,
      wave: { index: next, total: s.wave.total, inProgress: s.wave.inProgress, countdown: s.wave.countdown, enemiesAlive: seen },
      flux: s.flux, cores: { ...s.coreCounts },
      towers: s.towers.map((t) => {
        const info = sim.towerStats(t.id);
        return {
          id: t.id, kind: t.kind, level: t.level, x: t.cx, z: t.cz, kills: t.kills, damage: Math.round(t.damage),
          builtAt: this.builtAt.get(t.id) ?? s.time, upgradeCost: info?.upgradeCost ?? null, sellValue: info?.sellValue ?? 0,
          ...(t.state === 'building' || t.state === 'upgrading' ? { busy: t.state } : {}),
        };
      }),
      entrances: mission.map.entrances.map((e) => ({ id: e.id, x: e.x, z: e.z })),
      hearth: { ...mission.map.hearth }, ...this.slow,
      allowedTowers: mission.allowedTowers.map((kind) => ({ kind, cost: sim.canBuild(kind, -1, -1).cost })),
      abilities: s.abilities.filter((a) => a.unlocked).map((a) => ({ kind: a.kind, ready: a.ready, cooldown: a.cooldown })),
      enemies, preview, selectedTowerId: this.rt.selectedTowerId() || null,
    };
  }
}
