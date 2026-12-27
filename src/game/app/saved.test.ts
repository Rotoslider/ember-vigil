/** A battle saved and left: what is kept, what comes back out of a store, and what is refused. */
import { describe, expect, it } from 'vitest';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { TOWER_KINDS } from '../../core/types';
import type { MissionDef } from '../../core/types';
import { createSim } from '../../sim';
import type { MissionLaunch } from '../types';
import { REFUSED_BROKEN, REFUSED_OLD, SAVE_FORMAT, aboutSaved, makeSaved, readSaved } from './saved';

const mission: MissionDef = {
  id: 'm1', chapter: 1, index: 0, name: 'Glass Shelf', map: SAMPLE_MAP_A, waves: [], directorMode: 'script', startFlux: 5000,
  allowedTowers: [...TOWER_KINDS], allowedAbilities: [], allowedEnemies: [], briefing: [], debriefWin: [], debriefLoss: [], dialogue: [],
  interWaveTime: 20, insightReward: 4,
};
const launch: MissionLaunch = { mission, difficulty: 'warden', mode: 'skirmish', campaignId: null, seed: 7, mutators: [], waveCount: 15, crewPlays: true };

const newSim = (waveCount = launch.waveCount) => createSim({
  map: mission.map, difficulty: launch.difficulty, seed: launch.seed, startFlux: mission.startFlux, waveCount, interWaveTime: mission.interWaveTime,
  allowedTowers: mission.allowedTowers, allowedAbilities: mission.allowedAbilities, mutators: [], tech: [], missionId: mission.id,
});
function battle() {
  const sim = newSim();
  sim.callNextWave();
  for (let i = 0; i < 600; i++) sim.step();
  return sim;
}
/** What a store does to it. */
const stored = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

describe('a saved battle', () => {
  it('comes back out of the store as it went in, and says what it is', () => {
    const sim = battle();
    const at = new Date('2026-12-27T18:54:00.000Z');
    const saved = makeSaved({ ...launch, carried: { council: { decided: 9 } } }, sim.snapshot(), {
      chorusLog: [{ wave: 1, intent: 'Probe', reasoning: '', source: 'script' }],
      comms: [{ speaker: 'vesta', text: 'Hold the east.', kind: 'line' }], carried: { council: { decided: 4, alarms: 1, orders: 11, fallbacks: 0 } },
    }, at);
    // What was carried into this battle is not kept twice: the modules have said anew what is to be carried.
    expect(saved.launch.carried).toBeUndefined();
    const read = readSaved(stored(saved));
    expect(read?.battle).toEqual(saved);
    expect(read?.about).toEqual({
      mission: 'Glass Shelf', mode: 'skirmish', difficulty: 'warden', wave: 1, waves: 15,
      embersKept: sim.state.coreCounts.total - sim.state.coreCounts.lost, embersTotal: sim.state.coreCounts.total,
      timeSec: Math.round(sim.state.time), savedAt: '2026-12-27T18:54:00.000Z',
    });
    // The simulation takes it and is where it was.
    const again = newSim();
    again.restore(read!.battle!.snap);
    expect(again.hash()).toBe(sim.hash());
  });

  it('says "before the first wave" of a battle that had not begun, and keeps only the end of a long comms log', () => {
    const sim = newSim(0);
    const comms = Array.from({ length: 200 }, (_, i) => ({ speaker: 'rook' as const, text: `line ${i}`, kind: 'line' as const }));
    const saved = makeSaved({ ...launch, waveCount: 0 }, sim.snapshot(), { comms });
    expect(aboutSaved(saved)).toMatchObject({ wave: 0, waves: 0 });
    expect(saved.comms).toHaveLength(80);
    expect(saved.comms.at(-1)?.text).toBe('line 199');
  });

  it('is refused in plain words when it is of another version, and never breaks the reader', () => {
    const saved = stored(makeSaved(launch, battle().snapshot())) as Record<string, unknown>;
    expect(readSaved(null)).toBeNull();
    expect(readSaved('rubbish')).toBeNull();
    expect(readSaved([saved])).toBeNull();
    // An older format, and an older simulation: the menus can still say which battle it was.
    for (const old of [{ ...saved, format: SAVE_FORMAT - 1 }, { ...saved, snap: { ...(saved.snap as object), version: 0 } }]) {
      const read = readSaved(old);
      expect(read?.battle).toBeNull();
      expect(read?.about).toMatchObject({ mission: 'Glass Shelf', mode: 'skirmish', difficulty: 'warden', refused: REFUSED_OLD });
    }
    // Damaged: the map of another battle, a battle that is over, no simulation at all, nothing but the format.
    const snap = saved.snap as Record<string, unknown>;
    for (const broken of [
      { ...saved, snap: { ...snap, mapId: 'elsewhere' } }, { ...saved, snap: { ...snap, state: { ...(snap.state as object), outcome: 'defeat' } } },
      { ...saved, snap: 7 }, { ...saved, launch: { mission: {} } }, { format: SAVE_FORMAT },
    ]) {
      const read = readSaved(broken);
      expect(read?.battle).toBeNull();
      expect(read?.about.refused).toBe(REFUSED_BROKEN);
    }
    expect(readSaved({ format: SAVE_FORMAT })?.about.mission).toBe('A saved battle');
  });
});
