import { signal } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { ABILITY_KINDS, TOWER_KINDS } from '../../core/types';
import type { CampaignDef, MissionDef, Profile } from '../../core/types';
import type { HudState } from '../../core/ui';
import { ENEMIES, TOWERS } from '../../data';
import { createSim } from '../../sim';
import type { MissionLaunch, Services } from '../types';
import { createAutoplay } from './autoplay';
import { gameplayFraming, platformBounds } from './camera';
import { createMissionHud, emptyHud } from './hud';
import type { HudInputs } from './hud';
import { buildOutcome } from './outcome';
import { nearestPathDir } from './paths';
import { coreAtPip, mergePreview, refusalText, statRows } from './stats';

const mission: MissionDef = {
  id: 'm1', chapter: 1, index: 0, name: 'Test', map: SAMPLE_MAP_A, waves: [], directorMode: 'script', startFlux: 900,
  allowedTowers: ['sentry', 'rail'], allowedAbilities: ['overclock'], allowedEnemies: [], briefing: [], debriefWin: [{ speaker: 'vesta', text: 'win' }],
  debriefLoss: [{ speaker: 'rook', text: 'loss' }], dialogue: [], interWaveTime: 20, insightReward: 4, unlocks: { towers: ['rail', 'arc'], abilities: ['overclock'] },
};
const launch: MissionLaunch = { mission, difficulty: 'warden', mode: 'campaign', campaignId: 'main', seed: 7, mutators: [], waveCount: 3 };
const mkSim = (over: Partial<Parameters<typeof createSim>[0]> = {}) => createSim({
  map: SAMPLE_MAP_A, difficulty: 'warden', seed: 7, startFlux: 900, waveCount: 3, interWaveTime: 20,
  allowedTowers: mission.allowedTowers, allowedAbilities: mission.allowedAbilities, mutators: [], tech: [], ...over,
});
const profile: Profile = {
  version: 1, name: 'W', best: {}, unlockedTowers: ['sentry', 'rail'], unlockedAbilities: [], completedMissions: [], insight: 0, tech: [], codex: [], stats: {}, skirmishHistory: [],
};
const idle: HudInputs = { speed: 1, paused: false, placing: null, aiming: null, selectedTowerId: 0, hoverEnemyId: 0, hoverTowerId: 0, checkpointAvailable: false, anchor: null };

function mkHud(hasModules = false) {
  const hud = signal<HudState>(emptyHud());
  const sim = mkSim();
  return { signal: hud, sim, hud: createMissionHud({ ui: { hud } } as unknown as Services, launch, sim, hasModules) };
}

describe('hud', () => {
  it('reports unlocks, affordability and keeps unchanged lists identical', () => {
    const t = mkHud();
    t.hud.update(0.1, idle);
    const a = t.signal.value;
    expect(a.buildMenu).toHaveLength(TOWER_KINDS.length);
    expect(a.buildMenu.find((b) => b.kind === 'sentry')).toMatchObject({ unlocked: true, affordable: true, hotkey: '1', cost: TOWERS.sentry.levels[0].cost });
    expect(a.buildMenu.find((b) => b.kind === 'arc')?.unlocked).toBe(false);
    expect(a.abilities).toHaveLength(ABILITY_KINDS.length);
    expect(a.wave.preview.length).toBeGreaterThan(0);
    t.hud.update(0.1, idle);
    expect(t.signal.value).not.toBe(a);
    expect(t.signal.value.buildMenu).toBe(a.buildMenu);
    expect(t.signal.value.abilities).toBe(a.abilities);
  });

  it('expires alerts, merges repeats, and only moves the anchor between syncs', () => {
    const t = mkHud();
    t.hud.pushAlert('x', 'info');
    t.hud.pushAlert('x', 'info');
    t.hud.update(0.1, idle);
    expect(t.signal.value.alerts).toHaveLength(1);
    const id = t.sim.build('sentry', 8, 6) ?? t.sim.build('sentry', 7, 5);
    expect(id).not.toBeNull();
    const sel = { ...idle, selectedTowerId: id!, anchor: { x: 10, y: 10 } };
    t.hud.sync(sel);
    const flux = t.signal.value.flux;
    t.hud.update(0.016, { ...sel, anchor: { x: 40, y: 12 } });
    expect(t.signal.value.selection?.screen).toEqual({ x: 40, y: 12 });
    expect(t.signal.value.flux).toBe(flux);
    for (let i = 0; i < 50; i++) t.hud.update(0.1, idle);
    expect(t.signal.value.alerts).toHaveLength(0);
  });

  it('names what the pointer rests on, and forgets old alerts after a rewind', () => {
    const t = mkHud();
    t.sim.callNextWave();
    for (let i = 0; i < 300 && !t.sim.state.enemies.length; i++) t.sim.step();
    const e = t.sim.state.enemies[0];
    t.hud.pushAlert('Core lost, 3 left', 'danger');
    t.hud.sync({ ...idle, hoverEnemyId: e.id });
    expect(t.signal.value.hover).toMatchObject({ what: 'enemy', name: ENEMIES[e.kind].name, hp: 1 });
    t.hud.resync();
    t.hud.sync(idle);
    expect(t.signal.value.hover).toBeNull();
    expect(t.signal.value.alerts).toHaveLength(0);
  });

  it('build cards explain the tower, with tech and mutators in the numbers', () => {
    const cards = (tech: string[], mutators: string[]): HudState['buildMenu'] => {
      const hud = signal<HudState>(emptyHud());
      createMissionHud({ ui: { hud } } as unknown as Services, launch, mkSim({ tech, mutators }), false).sync(idle);
      return hud.value.buildMenu;
    };
    const plain = cards([], []);
    for (const c of plain) {
      expect(c.description, c.kind).toBe(TOWERS[c.kind].description);
      expect(c.stats!.length, c.kind).toBeGreaterThan(1);
      for (const r of c.stats!) expect(`${r.value}${r.next ?? ''}`, c.kind).not.toMatch(/NaN|undefined|Infinity/);
    }
    const value = (list: HudState['buildMenu'], kind: string, label: string): number => parseFloat(list.find((c) => c.kind === kind)!.stats!.find((r) => r.label === label)!.value);
    expect(value(plain, 'mortar', 'Damage')).toBe(TOWERS.mortar.levels[0].damage);
    const tuned = cards(['ord_shaped_charges', 'ord_plasma_tuning'], []);
    expect(value(tuned, 'mortar', 'Damage')).toBe(Math.round(TOWERS.mortar.levels[0].damage * 1.1));
    // a built tower shows the same Mk I numbers as its card
    const sim = mkSim({ allowedTowers: [...TOWER_KINDS], tech: ['ord_shaped_charges'] });
    const id = sim.build('mortar', 8, 6) ?? sim.build('mortar', 7, 5);
    expect(statRows(sim.towerPreview('mortar'))).toEqual(statRows(sim.towerStats(id!)!).map(({ label, value }) => ({ label, value })));
  });

  it('knows the size of the wave and the full countdown, also after a rewind', () => {
    const t = mkHud();
    t.hud.sync(idle);
    expect(t.signal.value.wave).toMatchObject({ waveSize: 0, countdownTotal: 20 });
    t.sim.callNextWave();
    const snap = t.sim.snapshot();
    const size = t.sim.state.wave.total_units;
    for (let i = 0; i < 300; i++) t.sim.step();
    t.hud.sync(idle);
    expect(t.signal.value.wave.waveSize).toBe(size);
    expect(size).toBeGreaterThanOrEqual(t.signal.value.wave.enemiesRemaining);
    t.sim.restore(snap);
    t.hud.resync();
    t.hud.sync(idle);
    expect(t.signal.value.wave).toMatchObject({ waveSize: size, enemiesRemaining: size, countdownTotal: 20 });
  });

  it('features the line on the air, not an answer that waits for its turn', () => {
    const t = mkHud();
    const push = (speaker: 'rook' | 'vesta', text: string): void => t.hud.pushComms({ speaker, text, kind: 'line' });
    const shown = (): string | undefined => { t.hud.sync(idle); const h = t.signal.value; return h.comms.find((c) => c.id === h.featured)?.text; };
    push('rook', 'Hold the ridge.');
    t.hud.setSpeaking('rook', 'Hold the ridge.');
    push('vesta', 'Two Lances would do.');
    expect(shown()).toBe('Hold the ridge.');
    t.hud.setSpeaking(null);
    expect(shown()).toBe('Hold the ridge.');
    t.hud.setSpeaking('vesta', 'Two Lances would do.');
    expect(shown()).toBe('Two Lances would do.');
    t.hud.setSpeaking(null);
    push('vesta', 'And a Beacon.'); // nobody speaks: read it while its voice is on the way
    expect(shown()).toBe('And a Beacon.');
  });

  it('shows the frame rate the clock gives, also below ten frames a second', () => {
    let t = 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => t);
    try {
      const h = mkHud();
      const frames = (n: number, ms: number): number => { for (let i = 0; i < n; i++) { t += ms; h.hud.update(Math.min(0.1, ms / 1000), idle); } return h.signal.value.fps; };
      expect(frames(300, 1000 / 60)).toBe(60);
      expect(frames(40, 250)).toBe(4); // the engine hands out 0.1 s for such a frame: that would read as 10
      expect(frames(12, 5000)).toBe(0.2); // software drawing on a busy computer
      expect(frames(300, 1000 / 144)).toBe(144);
    } finally {
      clock.mockRestore();
    }
  });

  it('keeps an alert that has a time of its own through a crowd and a rewind', () => {
    const t = mkHud();
    const note = 'The browser is drawing without a graphics card. Press Esc, then Settings: Graphics says what to do';
    t.hud.pushAlert(note, 'warn', undefined, 16);
    for (const text of ['one', 'two', 'three', 'four', 'five', 'six']) t.hud.pushAlert(text, 'info');
    t.hud.update(0.1, idle);
    expect(t.signal.value.alerts.map((a) => a.text)).toEqual([note, 'two', 'three', 'four', 'five', 'six']);
    // the mark by which the screen keeps it among the two alerts it shows (visibleAlerts in src/ui/hud/Overlays.tsx)
    expect(t.signal.value.alerts.map((a) => a.held)).toEqual([true, undefined, undefined, undefined, undefined, undefined]);
    t.hud.update(4.5, idle); // the crowd has gone, the note has not
    expect(t.signal.value.alerts.map((a) => a.text)).toEqual([note]);
    t.hud.pushAlert('Core lost, 9 left', 'danger', 'core');
    t.hud.resync();
    t.hud.update(0.1, idle);
    expect(t.signal.value.alerts.map((a) => a.text)).toEqual([note]);
    t.hud.update(12, idle);
    expect(t.signal.value.alerts).toHaveLength(0);
    // and after it, alerts are forgotten by a rewind as before
    t.hud.pushAlert('Core taken', 'warn', 'core');
    t.hud.resync();
    t.hud.update(0.1, idle);
    expect(t.signal.value.alerts).toHaveLength(0);
  });

  it('counts the time of such an alert by the clock, so that a computer which draws a frame in seconds does not keep it for minutes', () => {
    let now = 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    try {
      const t = mkHud();
      // every frame takes five seconds, and the engine hands out a tenth of a second for it
      const frame = (): void => { now += 5000; t.hud.update(0.1, idle); };
      frame();
      t.hud.pushAlert('The browser is drawing without a graphics card. Press Esc, then Settings: Graphics says what to do', 'warn', undefined, 16);
      t.hud.pushAlert('Sentry jammed', 'warn');
      for (let i = 0; i < 3; i++) frame(); // 15 s
      expect(t.signal.value.alerts.map((a) => a.text)).toEqual([expect.stringMatching(/^The browser is drawing/), 'Sentry jammed']);
      frame(); // 20 s by the clock, 0.4 s as the engine hands it out
      expect(t.signal.value.alerts.map((a) => a.text)).toEqual(['Sentry jammed']);
      // said again, it gets its time again
      t.hud.pushAlert('Hold on', 'info', undefined, 16);
      frame();
      t.hud.pushAlert('Hold on', 'info', undefined, 16);
      for (let i = 0; i < 3; i++) frame();
      expect(t.signal.value.alerts.map((a) => a.text)).toContain('Hold on');
      frame();
      expect(t.signal.value.alerts.map((a) => a.text)).not.toContain('Hold on');
    } finally {
      clock.mockRestore();
    }
  });

  it('alerts carry their target, and a repeated one looks at the latest', () => {
    const t = mkHud();
    t.hud.pushAlert('Sentry jammed', 'warn', { x: 1, z: 2 });
    t.hud.pushAlert('Sentry jammed', 'warn', { x: 8, z: 9 });
    t.hud.pushAlert('Core taken', 'warn', 'core');
    t.hud.pushAlert('Not enough flux', 'warn');
    t.hud.sync(idle);
    expect(t.signal.value.alerts.map((a) => a.focus)).toEqual([{ x: 8, z: 9 }, 'core', undefined]);
  });

  it('module intel wins until its wave starts; the sim preview waits for a grace period', () => {
    const t = mkHud(true);
    t.hud.update(0.1, idle);
    expect(t.signal.value.wave.preview).toEqual([]);
    t.hud.setPreview([{ kind: 'dart', count: 3 }]);
    t.hud.setIntent('intel');
    t.hud.update(0.1, idle);
    expect(t.signal.value.wave).toMatchObject({ preview: [{ kind: 'dart', count: 3 }], intent: 'intel' });
    t.hud.waveStarted();
    t.hud.update(0.1, idle);
    expect(t.signal.value.wave).toMatchObject({ preview: [], intent: '' });
    for (let i = 0; i < 70; i++) t.hud.update(0.1, idle);
    expect(t.signal.value.wave.preview.length).toBeGreaterThan(0);
  });
});

describe('presentation helpers', () => {
  it('stat rows carry the next value for every tower without NaN', () => {
    const sim = mkSim({ allowedTowers: [...TOWER_KINDS], startFlux: 100000 });
    const pads: [number, number][] = [];
    SAMPLE_MAP_A.cells.forEach((row, z) => [...row].forEach((c, x) => { if (c === 'B') pads.push([x, z]); }));
    TOWER_KINDS.forEach((k, i) => {
      const id = sim.build(k, ...pads[i]);
      const rows = statRows(sim.towerStats(id!)!);
      expect(rows.some((r) => r.next !== undefined), k).toBe(true);
      for (const r of rows) expect(`${r.value} ${r.next ?? ''}`, k).not.toMatch(/NaN|undefined|Infinity/);
    });
  });
  it('merges previews across entrances but keeps elites apart', () => {
    const named = { name: ENEMIES.skitter.name, description: ENEMIES.skitter.description };
    expect(mergePreview([
      { kind: 'skitter', count: 4, elite: false, entrance: 'A' }, { kind: 'skitter', count: 6, elite: false, entrance: 'B' }, { kind: 'skitter', count: 1, elite: true, entrance: 'A' },
    ])).toEqual([{ kind: 'skitter', count: 10, ...named }, { kind: 'skitter', count: 1, elite: true, ...named }]);
    expect(refusalText('would block the path')).toMatch(/seal/);
  });
  it('finds the core behind a HUD pip: home, loose, carried, lost', () => {
    const cores = structuredClone(mkSim().state.cores).slice(0, 6);
    (['carried', 'home', 'towed', 'lost', 'dropped', 'home'] as const).forEach((state, i) => { cores[i].state = state; });
    expect(cores.map((_, i) => coreAtPip(cores, i)?.state)).toEqual(['home', 'home', 'towed', 'dropped', 'carried', 'lost']);
    expect(coreAtPip(cores, 4)).toBe(cores[0]);
    expect(coreAtPip(cores, 6)).toBeUndefined();
    cores[1].state = 'carried'; // of two carried cores, the one closest to the exit comes first
    expect(coreAtPip(cores, 3, (c) => (c === cores[1] ? 5 : 60))).toBe(cores[1]);
    expect(coreAtPip(cores, 4, (c) => (c === cores[1] ? 5 : 60))).toBe(cores[0]);
  });
  it('finds the direction of the closest path segment', () => {
    const out = { x: 0, z: 0 };
    const path = [{ x: 0, z: 0 }, { x: 40, z: 0 }, { x: 40, z: 40 }, { x: 40, z: 80 }, { x: 40, z: 120 }];
    expect(nearestPathDir([path], 44, 90, out)).toEqual({ x: 0, z: 1 });
    expect(nearestPathDir([[]], 0, 0, out)).toBeNull();
  });
  it('frames the whole platform at any aspect', () => {
    const b = platformBounds(SAMPLE_MAP_A);
    for (const aspect of [16 / 9, 21 / 9, 4 / 3]) {
      const f = gameplayFraming(SAMPLE_MAP_A, 45, aspect);
      const cam = new THREE.PerspectiveCamera(45, aspect, 0.5, 5000);
      const y = THREE.MathUtils.degToRad(f.yawDeg), p = THREE.MathUtils.degToRad(f.pitchDeg);
      cam.position.set(f.pos.x + Math.sin(y) * Math.cos(p) * f.distance, f.pos.y + Math.sin(p) * f.distance, f.pos.z + Math.cos(y) * Math.cos(p) * f.distance);
      cam.lookAt(f.pos.x, f.pos.y, f.pos.z);
      cam.updateMatrixWorld();
      for (const x of [b.minX, b.maxX]) for (const z of [b.minZ, b.maxZ]) {
        const v = new THREE.Vector3(x, f.pos.y, z).project(cam);
        expect(Math.max(Math.abs(v.x), Math.abs(v.y))).toBeLessThan(1);
      }
      expect(f.distance).toBeLessThan(200);
    }
  });
});

describe('outcome', () => {
  const campaigns = [{ id: 'main', name: '', blurb: '', chapters: [], origin: 'core', missions: [mission, { ...mission, id: 'm2' }] }] as CampaignDef[];
  it('plays a mission to the end with the bot and builds the debrief', () => {
    const sim = mkSim({ allowedTowers: [...TOWER_KINDS], startFlux: 5000, difficulty: 'recruit' });
    const bot = createAutoplay(sim);
    for (let i = 0; i < 30 * 900 && sim.state.outcome === 'playing'; i++) { sim.step(); bot.step(); }
    expect(sim.state.outcome).toBe('victory');
    const o = buildOutcome({ reason: 'victory', launch, sim, profile, campaigns, chorusLog: [], nemesisNote: 'n' });
    expect(o.result).toMatchObject({ victory: true, missionId: 'm1', wavesCleared: 3 });
    expect(o.result.medal).not.toBe('none');
    expect(o.debrief.unlocked).toMatchObject({ towers: ['arc'], abilities: ['overclock'] });
    expect(o.debrief.unlocked.insight).toBeGreaterThan(0);
    expect(o.debrief.nextMissionId).toBe('m2');
    expect(o.debrief.towerStats.length).toBeGreaterThan(0);
    expect(o.debrief.lines).toEqual(mission.debriefWin);
  });
  it('quitting unlocks nothing', () => {
    const o = buildOutcome({ reason: 'quit', launch, sim: mkSim(), profile, campaigns, chorusLog: [], nemesisNote: null });
    expect(o.result).toMatchObject({ victory: false, medal: 'none' });
    expect(o.debrief.unlocked).toEqual({ towers: [], abilities: [], insight: 0 });
    expect(o.debrief.lines).toEqual([]);
  });
});

describe('a battle kept across a reload', () => {
  it('goes on exactly as it was after a trip through JSON', () => {
    const a = mkSim();
    const bot = createAutoplay(a);
    for (let i = 0; i < 2400; i++) { a.step(); bot.step(); a.drainEvents(); }
    const b = mkSim();
    b.restore(JSON.parse(JSON.stringify(a.snapshot())));
    expect(a.state.towers.length).toBeGreaterThan(0);
    for (let i = 0; i < 300; i++) { a.step(); b.step(); }
    expect(b.hash()).toBe(a.hash());
  });
});
