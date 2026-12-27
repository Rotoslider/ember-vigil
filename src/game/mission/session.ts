/**
 * The mission session: world + sim + view + HUD + input + modules, driven from engine.onUpdate.
 * See README.md for the frame order and the ending sequence.
 */
import type * as THREE from 'three';
import { SIM_DT, cellAt, isBuildableChar } from '../../core/types';
import type { AbilityKind, EnvSettings, Settings, TowerKind, Vec3 } from '../../core/types';
import type { DebriefData } from '../../core/ui';
import { ABILITIES, ENEMIES, TOWERS } from '../../data';
import { createSim } from '../../sim';
import type { SimEvent, SimOptions, SimSnapshot } from '../../sim';
import { createMissionView } from '../../view';
import type { EnemyViewQuery } from '../../view/enemies';
import type { FrameInfo, MissionViewApi } from '../../view/types';
import { buildWorld, envForMap } from '../../world';
import type { World } from '../../world';
import type {
  MissionCommands, MissionHooks, MissionLaunch, MissionModule, MissionOutcome, MissionRuntime, MissionSession, Services,
} from '../types';
import { autoplayFor } from './autoplay';
import { gameplayFraming, platformBounds } from './camera';
import { createMissionHud, emptyHud } from './hud';
import type { HudInputs } from './hud';
import { createMissionInput } from './input';
import { buildOutcome } from './outcome';
import { coreAtPip, refusalText } from './stats';

/** Sim steps allowed per rendered frame; beyond that the game slows down instead of spiralling. */
const MAX_STEPS = 16;
const MAX_CHECKPOINTS = 3;
/** Rewinding again within this many mission seconds of a checkpoint goes to the one before it. */
const REWIND_AGAIN = 3;
/** Seconds of camera hold near the Hearth before the glide to the gameplay framing. */
const INTRO_HOLD = 1.3;
/** Real seconds the battlefield is held after the last event. */
const END_BEAT = 4.5;
const END_SLOWMO = 0.3;
const MODULE_BOOT_TIMEOUT = 15;
/** Longer than the comms module's farewell (20 s), which ends early when nobody is speaking. */
const MODULE_END_TIMEOUT = 22;

const wait = (sec: number): Promise<void> => new Promise((r) => setTimeout(r, sec * 1000));
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

interface Checkpoint { wave: number; time: number; snap: SimSnapshot }

declare global {
  interface Window {
    __game?: Record<string, unknown>;
  }
}

/** Night Raid: the map's look, after dark. Orbital maps stay in space and only lose exposure. */
function withNight(env: EnvSettings): EnvSettings {
  return env.sky === 'space' ? { ...env, exposure: env.exposure * 0.75 } : { ...env, sky: 'night', timeOfDay: 23 };
}

/** The battle that was to be gone on with is not one this simulation can take: a save of another version of the game. */
export class BattleDoesNotFit extends Error {
  constructor(cause: unknown) {
    super('the battle to go on with does not fit this version of the game', { cause });
    this.name = 'BattleDoesNotFit';
  }
}

export async function createMissionSession(services: Services, launch: MissionLaunch, hooks: MissionHooks = {}): Promise<MissionSession> {
  const { engine, vfx, audio, assets, materials, ui, uiSound } = services;
  const { mission } = launch;
  const progress = (stage: string, f: number): void => {
    try { hooks.onProgress?.(stage, f); } catch (e) { console.warn('[mission] onProgress threw', e); }
  };
  const rig = engine.cameraRig;
  ui.hud.value = emptyHud(mission.name);
  ui.pauseMenu.value = false;

  // ─────────────────────────────────────────────── boot
  progress('Synchronising the lattice', 0.02);
  const simOptions: SimOptions = {
    map: mission.map, difficulty: launch.difficulty, seed: launch.seed, startFlux: mission.startFlux, waveCount: launch.waveCount,
    interWaveTime: mission.interWaveTime, allowedTowers: mission.allowedTowers, allowedAbilities: mission.allowedAbilities,
    allowedEnemies: mission.allowedEnemies.length ? mission.allowedEnemies : undefined, mutators: launch.mutators,
    tech: services.profile().tech, effects: launch.effects, scriptedWaves: mission.waves.length ? mission.waves : undefined, missionId: mission.id,
  };
  // A battle to go on with has to fit this simulation, and that is found out before anything is built for it: on a simulation
  // of its own, which is restored and moved one step. One that does not fit is refused here and nothing is left half made.
  if (hooks.resume) {
    try {
      const trial = createSim(simOptions);
      trial.restore(hooks.resume);
      trial.step();
      trial.summary();
    } catch (e) {
      throw new BattleDoesNotFit(e);
    }
  }
  const sim = createSim(simOptions);
  const s = sim.state;
  const mapEnv: EnvSettings = envForMap(mission.map);
  const baseEnv = s.night ? withNight(mapEnv) : mapEnv;
  engine.setEnvironment(baseEnv);

  let world: World | null = null;
  let view: MissionViewApi | null = null;
  // The view keeps this object: refreshed in place so settings changes apply mid-mission.
  const liveSettings: Settings = { ...services.settings() };
  try {
    world = await buildWorld(mission.map, { engine, assets, materials, vfx, quality: liveSettings.quality }, {
      applyEnv: false,
      onProgress: (stage, f) => progress(stage === 'terrain' ? 'Surveying terrain' : stage === 'platform' ? 'Raising the platform' : 'Station online', 0.05 + f * 0.55),
    });
    vfx.setWeather(baseEnv.weather, baseEnv.weatherIntensity); // direction and strength of the wind come from the engine's environment
    // vfx gets its ground sampler from the feedback system (view/feedback/worldFx.ts), which knows where the deck ends.
    view = await createMissionView({ engine, world, assets, materials, vfx, audio, sim, settings: liveSettings });
    progress('Arming the batteries', 0.65);
    await view.init((done, total) => progress('Arming the batteries', 0.65 + (0.25 * done) / Math.max(1, total)));
  } catch (e) {
    view?.dispose();
    world?.dispose();
    vfx.clear();
    throw e;
  }
  const builtWorld: World = world;
  const builtView: MissionViewApi = view;
  const ix = view.interaction;

  // ─────────────────────────────────────────────── state
  let disposed = false;
  let ended = false;
  /** The Warden has left: the battle stands still and is silent until dispose(), which has to wait for the curtain. */
  let left = false;
  let userPaused = false;
  let speed = [1, 2, 4, 8].includes(launch.startSpeed ?? 1) ? launch.startSpeed ?? 1 : 1;
  let audioRate = -1;
  let audioStandStill = false;
  let acc = 0;
  let clock = 0;
  let introAt = -1;
  let introDone = false;
  let stopOrbit: (() => void) | null = null;
  let settingsAge = 0;
  let lastWave = s.wave.index;
  const checkpoints: Checkpoint[] = [];
  const modules: MissionModule[] = [];
  const chorusLog: DebriefData['chorusLog'] = hooks.resume ? [...(hooks.resumeLog ?? [])] : [];
  const hasModules = !!hooks.modules?.length;
  const hud = createMissionHud(services, launch, sim, hasModules);
  /** The bot: from the start with `?autoplay=1` (simple) or `?autoplay=novice|competent|expert` (the balance
   *  harness's bot), or handed the controls later through `__game.autoplay`. */
  let auto = autoplayFor(sim, new URLSearchParams(location.search).get('autoplay'));

  // menus, settings and the loading screen all freeze the battle
  const uncovered = (): boolean => ui.screen.peek() === 'mission' && !ui.pauseMenu.peek();
  /** A module is deciding something (the council): the battle waits, and the player's own pause is left as it is. */
  let held = false;
  const isPaused = (): boolean => userPaused || held || !uncovered();

  const hudInputs: HudInputs = { speed, paused: false, placing: null, aiming: null, selectedTowerId: 0, hoverEnemyId: 0, hoverTowerId: 0, checkpointAvailable: false, anchor: null };
  function fillHud(): HudInputs {
    hudInputs.speed = speed;
    hudInputs.paused = userPaused || ui.pauseMenu.peek();
    hudInputs.placing = ix.placing;
    hudInputs.aiming = ix.aiming;
    hudInputs.selectedTowerId = ix.selectedTowerId;
    hudInputs.hoverEnemyId = input.hoverEnemyId();
    hudInputs.hoverTowerId = ix.hoverTowerId;
    hudInputs.checkpointAvailable = checkpoints.length > 0 && !ended;
    hudInputs.anchor = ix.selectedTowerId ? builtView.towerScreenPos(ix.selectedTowerId) : null;
    return hudInputs;
  }
  const syncHud = (): void => hud.sync(fillHud());
  const refuse = (text: string): void => {
    uiSound('error');
    hud.pushAlert(text, 'warn');
    syncHud();
  };

  // ─────────────────────────────────────────────── player actions
  function select(id: number): void {
    ix.selectedTowerId = id && sim.towerStats(id) ? id : 0;
    syncHud();
  }
  function setMode(placing: TowerKind | null, aiming: AbilityKind | null): void {
    ix.placing = placing;
    ix.aiming = aiming;
    ix.aimDir = null;
    ix.placeOk = false;
    ix.placeReason = null;
    if (placing || aiming) ix.selectedTowerId = 0;
    input.invalidate();
    syncHud();
  }
  function fire(kind: AbilityKind, point: { x: number; z: number } | null, dir: { x: number; z: number } | null): void {
    if (!point) { refuse('Aim at the station'); return; }
    if (!sim.useAbility(kind, point.x, point.z, dir?.x, dir?.z)) { refuse(`${ABILITIES[kind].name} is not ready`); return; }
    setMode(null, null);
  }

  const commands: MissionCommands = {
    selectBuild(kind) {
      if (ended) return;
      if (!kind) { setMode(null, null); return; }
      if (!sim.options.allowedTowers.includes(kind)) { refuse(`${TOWERS[kind].name} is not available here`); return; }
      setMode(kind, null);
    },
    upgradeSelected() {
      const info = sim.towerStats(ix.selectedTowerId);
      if (!info || ended) return;
      if (sim.upgrade(info.id)) { syncHud(); return; }
      if (info.level >= 2) refuse(`${info.name} is already at Mk III`);
      else if (info.state === 'building' || info.state === 'upgrading') refuse('Construction in progress');
      else refuse(refusalText('insufficient flux'));
    },
    sellSelected() {
      const id = ix.selectedTowerId;
      if (!id || ended) return;
      if (!sim.sell(id)) { refuse('This tower cannot be sold'); return; }
      input.invalidate();
      select(0);
    },
    setTargeting(mode) {
      if (!ix.selectedTowerId) return;
      sim.setTargeting(ix.selectedTowerId, mode);
      syncHud();
    },
    deselect: () => select(0),
    aimAbility(kind) {
      if (ended) return;
      if (!kind || ix.aiming === kind) { setMode(null, null); return; }
      const a = s.abilities.find((k) => k.kind === kind);
      if (!a?.unlocked) { refuse(`${ABILITIES[kind].name} is not available here`); return; }
      if (!a.ready) { refuse(`${ABILITIES[kind].name} recharging: ${Math.ceil(a.cooldown)} s`); return; }
      if (kind === 'recall_pulse') {
        // map-wide: nothing to aim, and never spent on nothing
        if (sim.useAbility(kind, s.hearth.x, s.hearth.z)) setMode(null, null);
        else refuse('No loose cores to recall');
        return;
      }
      setMode(null, kind);
    },
    setSpeed(v) {
      if (v <= 0) userPaused = true;
      else {
        speed = v >= 8 ? 8 : v >= 4 ? 4 : v >= 2 ? 2 : 1;
        userPaused = false;
      }
      syncHud();
    },
    togglePause() {
      userPaused = !userPaused;
      syncHud();
    },
    setPauseMenu(open) {
      if (open && ended) return;
      ui.pauseMenu.value = open;
      syncHud();
    },
    callNextWave() {
      if (sim.callNextWave()) { captureCheckpoint(); syncHud(); return; }
      refuse(s.wave.inProgress ? 'The wave is still in progress' : 'No more waves');
    },
    rewindCheckpoint: rewind,
    askAdvisor(text) {
      if (!text.trim()) return;
      hud.pushComms({ speaker: 'warden', text: text.trim(), kind: 'player' });
      hud.pushComms({ speaker: 'system', text: 'Advisor channel is offline.', kind: 'system' });
    },
    talk(start) { if (start) refuse('Voice channel is offline'); },
    focusHearth() { cancelIntro(); rig.focus(builtWorld.anchors.hearth, { distance: 44 }); },
    focusCore(index) {
      const c = coreAtPip(s.cores, index, (k) => s.enemies.find((e) => e.id === k.carrierId)?.goalDist ?? 0);
      if (!c || c.state === 'home' || c.state === 'lost') return;
      cancelIntro();
      rig.focus({ x: c.x, y: c.y, z: c.z }, { distance: 38 });
    },
  };

  // ─────────────────────────────────────────────── checkpoints
  /** The sim emits `checkpoint` in the tick that starts a wave; called right after that tick so no step is lost. */
  function captureCheckpoint(): void {
    if (s.wave.index === lastWave) return;
    lastWave = s.wave.index;
    checkpoints.push({ wave: lastWave, time: s.time, snap: sim.snapshot() });
    if (checkpoints.length > MAX_CHECKPOINTS) checkpoints.shift();
  }

  /** Continue a battle from another page (see app/rescue.ts). */
  function resumeFrom(snap: SimSnapshot): void {
    checkpoints.push({ wave: snap.state.wave.index, time: snap.state.time, snap });
    restoreTo(checkpoints[0], 'The battle is back. Paused: resume when ready');
    if (s.wave.index < 0) checkpoints.length = 0; // the first wave has not started: there is nothing to rewind to yet
  }

  function rewind(): void {
    if (ended || disposed) return;
    let cp = checkpoints[checkpoints.length - 1];
    if (!cp) { refuse('No checkpoint yet'); return; }
    if (checkpoints.length > 1 && s.time - cp.time < REWIND_AGAIN) {
      checkpoints.pop();
      cp = checkpoints[checkpoints.length - 1];
    }
    // The wave is already coming in at the checkpoint: it is held so that the player can rebuild first.
    restoreTo(cp, `Rewound to wave ${cp.wave + 1}. Paused: resume when ready`);
  }

  function restoreTo(cp: Checkpoint, message: string): void {
    try { sim.restore(cp.snap); } catch (e) { console.error('[mission] rewind failed', e); refuse('Checkpoint damaged'); return; }
    acc = 0;
    lastWave = s.wave.index;
    ix.selectedTowerId = 0;
    ix.hoverTowerId = 0;
    ix.placing = null;
    ix.aiming = null;
    syncOccupancy();
    applyWaveEnv(s.wave.index, 1.5);
    builtView.resync();
    // Fire and smoke of the abandoned timeline would hang frozen in the pause that follows: let them burn out now.
    for (let i = 0; i < 16; i++) vfx.update(0.25);
    hud.resync();
    for (const m of modules) guard('resync', () => m.resync());
    input.invalidate();
    userPaused = true;
    hud.pushAlert(message, 'info');
    syncHud();
  }

  function syncOccupancy(): void {
    const map = mission.map;
    for (let cz = 0; cz < map.height; cz++) for (let cx = 0; cx < map.width; cx++) {
      if (isBuildableChar(cellAt(map, cx, cz))) builtWorld.setCellOccupied(cx, cz, sim.towerAt(cx, cz) !== 0);
    }
  }

  // ─────────────────────────────────────────────── mid-mission environment
  let envStage = 0;
  /** Number of envEvents due once `wave` has started (they are applied in wave order). */
  const envEvents = [...(mission.envEvents ?? [])].sort((a, b) => a.wave - b.wave);
  function applyWaveEnv(wave: number, transition?: number): void {
    let stage = 0;
    while (stage < envEvents.length && envEvents[stage].wave <= wave) stage++;
    if (stage === envStage) return;
    envStage = stage;
    let env: EnvSettings = mapEnv;
    for (let i = 0; i < stage; i++) env = { ...env, ...envEvents[i].env };
    if (s.night) env = withNight(env);
    engine.setEnvironment(env, transition ?? envEvents[stage - 1]?.transition ?? 4);
    vfx.setWeather(env.weather, env.weatherIntensity);
  }

  // ─────────────────────────────────────────────── camera
  const b = platformBounds(mission.map);
  rig.setBounds(b.minX - 8, b.minZ - 8, b.maxX + 8, b.maxZ + 8);
  rig.setEnabled(true);
  const cam = engine.camera;
  const framing = gameplayFraming(mission.map, cam.fov, cam.aspect);
  const hearth = world.anchors.hearth;
  rig.focus({ x: hearth.x, y: hearth.y + 2, z: hearth.z }, { distance: 30, yawDeg: framing.yawDeg - 38, pitchDeg: 20, immediate: true });
  function cancelIntro(): void { introDone = true; }

  // ─────────────────────────────────────────────── runtime for modules
  const runtime: MissionRuntime = {
    services, launch, sim, world, view, hud, commands, chorusLog,
    // Replaces the methods on the shared `commands` object, so a module can keep the previous one and wrap it.
    registerCommands: (partial) => { Object.assign(commands, partial); },
    nemesisNote: null,
    selectedTowerId: () => ix.selectedTowerId,
    selectTower: select,
    focusCamera(pos: Vec3) {
      cancelIntro();
      const d = cam.position.distanceTo(rig.target);
      rig.focus(pos, d > 75 ? { distance: 60 } : undefined);
    },
    time: () => s.time,
    hold: (on) => { held = on; },
    autoplay: (mode) => { auto = autoplayFor(sim, mode); },
  };

  const input = createMissionInput(engine, world, sim, view, {
    commands,
    active: () => !ended && !disposed && uncovered(),
    place(kind, cx, cz, keep) {
      if (sim.build(kind, cx, cz) === null) {
        refuse(refusalText(sim.canBuild(kind, cx, cz).reason));
        return false;
      }
      if (keep) syncHud();
      else setMode(null, null);
      return true;
    },
    fire: (kind, point: THREE.Vector3 | null, dir) => fire(kind, point, dir),
    select,
    cancel() {
      if (ix.placing || ix.aiming) { setMode(null, null); return true; }
      if (ix.selectedTowerId) { select(0); return true; }
      return false;
    },
  });

  const warned = new Set<string>();
  function guard(what: string, fn: () => void): void {
    try { fn(); } catch (e) {
      const key = `${what}:${messageOf(e)}`;
      if (!warned.has(key)) { warned.add(key); console.error(`[mission] module ${what} threw`, e); }
    }
  }

  // ─────────────────────────────────────────────── sim events the session itself reacts to
  function onEvents(events: readonly SimEvent[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'waveStart':
          hud.waveStarted();
          applyWaveEnv(e.wave);
          break;
        case 'waveClear':
          hud.pushAlert(`Wave ${e.wave + 1} cleared${e.flawless ? ', flawless' : ''} · +${Math.round(e.bonus)} flux`, 'good');
          break;
        case 'towerSold':
          if (e.id === ix.selectedTowerId) ix.selectedTowerId = 0;
          break;
        case 'gameOver':
          void finish(e.outcome);
          break;
        // The comms module raises these alerts when it is attached.
        case 'coreGrabbed':
          if (!hasModules) hud.pushAlert('Core taken', 'warn', 'core');
          break;
        case 'coreDropped':
          if (!hasModules) hud.pushAlert('Core dropped', 'info', 'core');
          break;
        case 'coreLost':
          lostAt = { x: e.x, y: e.y, z: e.z };
          if (!hasModules) hud.pushAlert(`Core lost, ${e.remaining} left`, 'danger', 'core');
          break;
        case 'enemySpawn':
          if (!hasModules && ENEMIES[e.kind].size === 'boss') hud.pushAlert(`${ENEMIES[e.kind].name} has entered the field`, 'danger', { x: e.x, z: e.z });
          break;
        default:
          break;
      }
    }
  }

  // ─────────────────────────────────────────────── ending
  let resolveFinished: (o: MissionOutcome) => void = () => undefined;
  let settled = false;
  const finished = new Promise<MissionOutcome>((r) => { resolveFinished = r; });
  const outcomeNow = (reason: MissionOutcome['reason']): MissionOutcome => buildOutcome({
    reason, launch, sim, profile: services.profile(), campaigns: ui.campaigns.peek(), chorusLog, nemesisNote: runtime.nemesisNote,
  });
  /** What onVerdict got. By the time of the debrief the profile contains it, so what is new cannot be worked out again. */
  let verdict: MissionOutcome | null = null;
  function settle(reason: MissionOutcome['reason']): void {
    if (settled) return;
    settled = true;
    resolveFinished(verdict?.reason === reason
      ? { ...verdict, debrief: { ...verdict.debrief, chorusLog: [...chorusLog], nemesisNote: runtime.nemesisNote } }
      : outcomeNow(reason));
  }

  /** Where the latest core left the map: a defeat is watched there, a victory at the Hearth. */
  let lostAt: Vec3 | null = null;

  async function finish(outcome: 'victory' | 'defeat'): Promise<void> {
    if (ended) return;
    ended = true;
    verdict = outcomeNow(outcome);
    try { hooks.onVerdict?.(verdict); } catch (e) { console.error('[mission] onVerdict threw', e); }
    cancelIntro();
    ix.selectedTowerId = 0;
    ix.placing = null;
    ix.aiming = null;
    ui.pauseMenu.value = false;
    rig.setEnabled(false);
    stopOrbit = outcome === 'defeat' && lostAt
      ? rig.orbit({ x: lostAt.x, y: lostAt.y + 1.5, z: lostAt.z }, { distance: 34, pitchDeg: 32, speedDegPerSec: 3 })
      : rig.orbit({ x: hearth.x, y: hearth.y + 2, z: hearth.z }, { distance: 40, pitchDeg: 24, speedDegPerSec: 5 });
    const summary = sim.summary();
    const ends = modules.map(async (m) => {
      try { await m.onEnd?.({ victory: outcome === 'victory', summary }); } catch (e) { console.error('[mission] module onEnd failed', e); }
    });
    await Promise.all([wait(END_BEAT), Promise.race([Promise.all(ends), wait(MODULE_END_TIMEOUT)])]);
    settle(outcome);
  }

  // ─────────────────────────────────────────────── frame loop
  const frame: FrameInfo = { dt: 0, gameDt: 0, alpha: 0, time: 0, speed, paused: false };
  function onFrame(dt: number, elapsed: number): void {
    if (disposed || left) return;
    clock += dt;
    if ((settingsAge += dt) > 0.25) {
      settingsAge = 0;
      Object.assign(liveSettings, services.settings());
    }
    if (!introDone && ui.screen.peek() === 'mission') {
      if (introAt < 0) introAt = clock + INTRO_HOLD;
      else if (clock >= introAt) {
        introDone = true;
        rig.focus(framing.pos, framing);
      }
    }

    const paused = !ended && isPaused();
    const rate = ended ? END_SLOWMO : paused ? 0 : speed;
    // A module holds the battle (the council at an alarm) and the player has not paused it: the music stays open.
    const standStill = paused && held && !userPaused && uncovered();
    if (rate !== audioRate || standStill !== audioStandStill) {
      audioStandStill = standStill;
      audio.setGameSpeed((audioRate = rate) === END_SLOWMO ? 1 : rate, standStill);
    }
    if (!ended && !paused) {
      acc += dt * speed;
      let steps = 0;
      while (acc >= SIM_DT && steps++ < MAX_STEPS && s.outcome === 'playing') {
        acc -= SIM_DT;
        sim.step();
        auto?.step();
        captureCheckpoint();
      }
      if (acc >= SIM_DT) acc = 0; // could not keep up: drop the backlog
    }
    const over = s.outcome !== 'playing';
    frame.dt = dt;
    frame.gameDt = dt * rate;
    frame.alpha = over ? 1 : acc / SIM_DT;
    frame.time = s.time + (frame.alpha - 1) * SIM_DT;
    frame.speed = speed;
    frame.paused = paused;

    const events = sim.drainEvents();
    input.update(dt);
    (builtView.ctx.query.enemies as Partial<EnemyViewQuery>).setFocus?.(ended ? 0 : input.hoverEnemyId());
    if (events.length) onEvents(events);
    builtView.frame(events, frame);
    builtWorld.update(dt, elapsed);
    vfx.update(frame.gameDt);
    for (const m of modules) {
      if (events.length) guard('onEvents', () => m.onEvents(events));
      guard('update', () => m.update(dt));
    }
    const level = audio.voice.level();
    if (Math.abs(level - ui.voiceLevel.peek()) > 0.002) ui.voiceLevel.value = level;
    hud.update(dt, fillHud());
  }

  // ─────────────────────────────────────────────── modules
  progress('Opening comms', 0.92);
  for (const factory of hooks.modules ?? []) {
    try {
      const pending = Promise.resolve(factory(runtime));
      const m = await Promise.race([pending, wait(MODULE_BOOT_TIMEOUT).then(() => null)]);
      if (m) modules.push(m);
      else {
        console.warn('[mission] a module took too long to start; attaching it when ready');
        void pending.then((late) => { if (disposed || left) late.dispose(); else modules.push(late); }, (e) => console.error('[mission] module failed to start', e));
      }
    } catch (e) {
      console.error('[mission] module failed to start', e);
    }
  }
  if (hooks.resume) resumeFrom(hooks.resume);
  syncHud();
  const off = engine.onUpdate(onFrame);

  function closeModules(): void {
    for (const m of modules) guard('dispose', () => m.dispose());
    modules.length = 0;
  }

  const session: MissionSession = {
    runtime,
    commands,
    finished,
    carried() {
      const out: Record<string, unknown> = {};
      for (const m of modules) guard('carry', () => Object.assign(out, m.carry?.()));
      return out;
    },
    quit(opts) {
      if (settled) return;
      // Still being fought: the modules are told that it was abandoned, and how far it got (a note for the crew, comms/notes.ts).
      // Not when it was saved: then it is only left, and the note is written when it has really ended.
      if (!ended && s.outcome === 'playing' && !opts?.saved) {
        const summary = sim.summary();
        for (const m of modules) guard('onAbandon', () => m.onAbandon?.({ summary }));
      }
      ended = true;
      left = true;
      settle('quit');
      closeModules(); // nobody goes on talking over the title
      audio.stopAllSfx(0.25);
      audio.setGameSpeed(1); // opens the pause filter: what plays from here on is the menu's music
    },
    dispose() {
      if (disposed) return;
      settle('quit');
      disposed = true;
      ended = true;
      off();
      input.dispose();
      closeModules();
      stopOrbit?.();
      rig.setEnabled(true);
      builtView.dispose();
      builtWorld.dispose();
      vfx.clear();
      audio.stopAllSfx(0.3);
      audio.setGameSpeed(1);
      engine.postfx.setDanger(0);
      engine.postfx.setPowerLoss(0);
      materials.uniforms.powerLevel.value = 1;
      ui.pauseMenu.value = false;
      ui.voiceLevel.value = 0;
      if (window.__game?.session === session) delete window.__game;
    },
  };
  window.__game = { session, sim, view, world, autoplay: (on: boolean | string) => { auto = autoplayFor(sim, on); } };
  progress('Ready', 1);
  return session;
}
