/** The session's own logic on a real sim; the world, the view and the engine are stand-ins. */
import { signal } from '@preact/signals';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { DEFAULT_SETTINGS, TOWER_KINDS } from '../../core/types';
import type { MissionDef, Profile } from '../../core/types';
import type { MissionHooks, MissionLaunch, MissionModule, MissionOutcome, MissionRuntime, Services } from '../types';
import { BattleDoesNotFit, createMissionSession } from './session';

vi.mock('../../world', () => ({
  envForMap: () => ({ sky: 'clear', exposure: 1, weather: 'none', weatherIntensity: 0, windDir: { x: 1, z: 0 } }),
  buildWorld: async () => ({ anchors: { hearth: { x: 0, y: 0, z: 0 } }, setCellOccupied() {}, update() {}, dispose() {}, pickCell: () => null }),
}));
vi.mock('../../view', () => ({
  createMissionView: async () => ({
    interaction: { placing: null, aiming: null, selectedTowerId: 0, hoverTowerId: 0 }, ctx: { query: { enemies: { pick: () => 0 } } },
    init: async () => undefined, frame() {}, resync() {}, pickTower: () => 0, towerScreenPos: () => null, dispose() {},
  }),
}));

const mission: MissionDef = {
  id: 'm1', chapter: 1, index: 0, name: 'Test', map: SAMPLE_MAP_A, waves: [], directorMode: 'script', startFlux: 5000,
  allowedTowers: [...TOWER_KINDS], allowedAbilities: [], allowedEnemies: [], briefing: [], debriefWin: [], debriefLoss: [], dialogue: [],
  interWaveTime: 20, insightReward: 4, unlocks: { towers: ['arc'] },
};
const launch: MissionLaunch = { mission, difficulty: 'recruit', mode: 'campaign', campaignId: 'main', seed: 7, mutators: [], waveCount: 2, startSpeed: 8 };
const newProfile = (): Profile => ({
  version: 1, name: 'W', best: {}, unlockedTowers: ['sentry'], unlockedAbilities: [], completedMissions: [], insight: 0, tech: [], codex: [], stats: {}, skirmishHistory: [],
});

async function boot(hooks: MissionHooks = {}) {
  const frames = new Set<(dt: number, elapsed: number) => void>();
  const store = { profile: newProfile() };
  const audio: (number | 'silence')[] = [];
  /** Speeds that the audio was given as a stand-still: stopped by a module, not paused by the player. */
  const stood: number[] = [];
  const setWeather = vi.fn();
  const rig = { target: new THREE.Vector3(), setBounds() {}, setEnabled() {}, focus() {}, orbit: () => () => undefined };
  const canvas = Object.assign(new EventTarget(), { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }) });
  const services = {
    engine: { canvas, camera: new THREE.PerspectiveCamera(), cameraRig: rig, postfx: { setDanger() {}, setPowerLoss() {} }, setEnvironment() {}, onUpdate: (f: (dt: number, elapsed: number) => void) => { frames.add(f); return () => frames.delete(f); } },
    vfx: { setWeather, update() {}, clear() {} }, audio: { setGameSpeed: (v: number, standStill?: boolean) => { audio.push(v); if (standStill) stood.push(v); }, stopAllSfx: () => { audio.push('silence'); }, voice: { level: () => 0 } }, assets: {}, materials: { uniforms: { powerLevel: { value: 1 } } },
    ai: {}, ui: { hud: signal({}), screen: signal('mission'), pauseMenu: signal(false), campaigns: signal([]), voiceLevel: signal(0) },
    settings: () => DEFAULT_SETTINGS, profile: () => store.profile, uiSound() {},
  } as unknown as Services;
  const session = await createMissionSession(services, launch, hooks);
  const frame = (n = 1): void => { for (let i = 0; i < n; i++) for (const f of [...frames]) f(0.05, 0); };
  return { session, sim: session.runtime.sim, frame, store, audio, stood, setWeather, ui: services.ui };
}

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('location', { search: '?autoplay=1' });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const quietModule = (over: Partial<MissionModule> = {}): MissionModule => ({ onEvents() {}, update() {}, resync() {}, dispose() {}, ...over });

describe('the end of a battle', () => {
  it('reports the verdict at once, and the same result again when the last words are spoken', async () => {
    vi.useFakeTimers();
    const verdicts: MissionOutcome[] = [];
    const module = (rt: MissionRuntime): MissionModule => quietModule({ onEnd: async () => { rt.nemesisNote = 'We remember.'; } });
    const { session, sim, frame, store } = await boot({ modules: [module], onVerdict: (o) => { verdicts.push(o); store.profile = { ...store.profile, best: { 'm1:recruit': o.result }, unlockedTowers: ['sentry', 'arc'] }; } });
    let final: MissionOutcome | null = null;
    void session.finished.then((o) => { final = o; });
    for (let i = 0; i < 3000 && sim.state.outcome === 'playing'; i++) frame();
    expect(sim.state.outcome).toBe('victory');
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0]).toMatchObject({ reason: 'victory', result: { missionId: 'm1', victory: true } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(final).toBeNull(); // the ending is still playing
    await vi.advanceTimersByTimeAsync(10_000);
    // The profile holds the result by now; the debrief still shows what was new about it.
    expect(final).toMatchObject({ reason: 'victory', result: verdicts[0].result, debrief: { nemesisNote: 'We remember.', unlocked: verdicts[0].debrief.unlocked } });
    expect(verdicts[0].debrief.unlocked).toMatchObject({ towers: ['arc'] });
    expect(verdicts).toHaveLength(1);
    session.dispose();
  });
  it('tells the modules of a battle that the Warden ends while it is fought, before they are closed, and not that it is over', async () => {
    const calls: string[] = [];
    const module = (): MissionModule => quietModule({ onEnd: () => { calls.push('end'); }, onAbandon: ({ summary }) => { calls.push(`abandoned after ${summary.wavesCleared} waves`); }, dispose: () => { calls.push('closed'); } });
    const { session, frame } = await boot({ modules: [module] });
    frame(20);
    session.quit();
    session.quit();
    expect(calls).toEqual(['abandoned after 0 waves', 'closed']);
    session.dispose();
    // A battle that is decided has been told of as over: leaving its ending is no abandoning.
    vi.useFakeTimers();
    const later: string[] = [];
    const second = await boot({ modules: [(): MissionModule => quietModule({ onEnd: () => { later.push('end'); }, onAbandon: () => { later.push('abandoned'); } })] });
    for (let i = 0; i < 3000 && second.sim.state.outcome === 'playing'; i++) second.frame();
    await vi.advanceTimersByTimeAsync(500);
    second.session.quit();
    expect(later).toEqual(['end']);
    second.session.dispose();
  });
  it('leaves the music open when a module stands the battle still, and muffles it when the Warden pauses', async () => {
    let rt!: MissionRuntime;
    const { session, frame, audio, stood } = await boot({ modules: [(r: MissionRuntime): MissionModule => { rt = r; return quietModule(); }] });
    frame(5);
    rt.hold(true);
    frame(2);
    expect(audio.at(-1)).toBe(0); // the battle stands
    expect(stood).toEqual([0]); // and the sound is told that nobody paused it
    session.commands.togglePause();
    frame(2);
    expect([audio.at(-1), stood.length]).toEqual([0, 1]); // the Warden's own pause on top of it is a pause
    session.commands.togglePause();
    rt.hold(false);
    frame(2);
    expect(audio.at(-1)).toBeGreaterThan(0);
    session.dispose();
  });
  it('has no verdict when the Warden leaves', async () => {
    const onVerdict = vi.fn();
    const { session, frame } = await boot({ onVerdict });
    frame(20);
    session.quit();
    expect((await session.finished).reason).toBe('quit');
    expect(onVerdict).not.toHaveBeenCalled();
    session.dispose();
  });
  it('is silent and still from the moment the Warden leaves, long before the curtain has closed', async () => {
    const dispose = vi.fn(), update = vi.fn();
    const { session, frame, sim, audio, ui } = await boot({ modules: [() => quietModule({ dispose, update })] });
    frame(20);
    ui.pauseMenu.value = true;
    frame();
    expect(audio.at(-1)).toBe(0);
    const { time } = sim.state;
    audio.length = 0;
    session.quit();
    expect(audio).toEqual(['silence', 1]);
    expect(dispose).toHaveBeenCalledTimes(1); // whoever was speaking stops
    update.mockClear();
    ui.pauseMenu.value = false; // as the app does
    frame(20);
    expect(audio).toEqual(['silence', 1]);
    expect(update).not.toHaveBeenCalled();
    expect(sim.state.time).toBe(time);
    session.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});

describe('the weather', () => {
  it('gets its wind from the environment of the engine: a direction alone would blow at full strength on every map', async () => {
    const { session, setWeather } = await boot();
    expect(setWeather).toHaveBeenCalled();
    for (const call of setWeather.mock.calls) expect(call[2]).toBeUndefined();
    session.dispose();
  });
});

describe('a battle from another page', () => {
  it('goes on with the sim and with what the Chorus was thinking', async () => {
    const a = await boot();
    for (let i = 0; i < 3000 && a.sim.state.wave.index < 1; i++) a.frame();
    const snap = a.sim.snapshot();
    a.session.dispose();
    const log = [{ wave: 1, intent: 'Probe', reasoning: '', source: 'script' as const }];
    const resync = vi.fn();
    const b = await boot({ modules: [() => quietModule({ resync })], resume: snap, resumeLog: log });
    expect(b.sim.state.wave.index).toBe(1);
    expect(resync).toHaveBeenCalledTimes(1);
    expect(b.session.runtime.chorusLog).toEqual(log);
    b.session.dispose();
  });
});

describe('a battle that is saved and left', () => {
  it('is only left: nobody is told that it was abandoned, and what the modules carry over is handed out', async () => {
    const calls: string[] = [];
    const first = (): MissionModule => quietModule({ onAbandon: () => { calls.push('abandoned'); }, carry: () => ({ council: { decided: 3 } }), dispose: () => { calls.push('closed'); } });
    const second = (): MissionModule => quietModule({ carry: () => ({ other: 'kept' }) });
    const { session, frame } = await boot({ modules: [first, second, () => quietModule()] });
    frame(20);
    expect(session.carried()).toEqual({ council: { decided: 3 }, other: 'kept' });
    session.quit({ saved: true });
    expect(calls).toEqual(['closed']);
    expect((await session.finished).reason).toBe('quit');
    session.dispose();
  });

  it('goes on from what the store gave back, paused, and with the rewind at the moment it was saved', async () => {
    const a = await boot();
    for (let i = 0; i < 3000 && a.sim.state.wave.index < 1; i++) a.frame();
    a.frame(40);
    const before = { time: a.sim.state.time, flux: a.sim.state.flux, hash: a.sim.hash() };
    // What a store keeps: text.
    const snap = JSON.parse(JSON.stringify(a.sim.snapshot())) as ReturnType<typeof a.sim.snapshot>;
    a.session.dispose();
    const b = await boot({ resume: snap });
    expect({ time: b.sim.state.time, flux: b.sim.state.flux, hash: b.sim.hash() }).toEqual(before);
    b.frame(30);
    expect(b.sim.state.time).toBe(before.time); // paused until the Warden resumes
    b.session.commands.togglePause();
    b.frame(30);
    expect(b.sim.state.time).toBeGreaterThan(before.time);
    b.session.commands.rewindCheckpoint();
    expect(b.sim.state.time).toBe(before.time);
    b.session.dispose();
  });

  it('refuses a battle that this simulation cannot take, before anything is built for it', async () => {
    const a = await boot();
    for (let i = 0; i < 3000 && a.sim.state.wave.index < 1; i++) a.frame();
    const snap = a.sim.snapshot();
    a.session.dispose();
    const started = vi.fn();
    // Of another version, of another map, and one whose state has lost what a step needs.
    for (const bad of [{ ...snap, version: 0 }, { ...snap, mapId: 'elsewhere' }, { ...snap, state: { ...snap.state, towers: null } }]) {
      await expect(boot({ modules: [() => { started(); return quietModule(); }], resume: bad as unknown as typeof snap })).rejects.toBeInstanceOf(BattleDoesNotFit);
    }
    expect(started).not.toHaveBeenCalled();
  });
});
