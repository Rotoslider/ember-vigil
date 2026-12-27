/**
 * The application shell: boots the services, owns the UiBridge and moves between menus, loading, missions and
 * debriefs. See README.md for the flow and the rules that keep a failure from ever leaving a dead screen.
 */
import { batch, signal } from '@preact/signals';
import type { AiClient } from '../../core/ai';
import { battleCrew, crewIsPlaying, crewPlays, setCrew } from '../../core/crew';
import type { AudioApi } from '../../core/engine';
import type { CampaignDef, DifficultyId, GraphicsDevice, MapDef, Profile, Settings, SkirmishConfig } from '../../core/types';
import { ABILITY_KINDS, DEFAULT_SETTINGS, TOWER_KINDS } from '../../core/types';
import type { GraphicsDesk, Screen, UiBridge, UiCommands, UiState } from '../../core/ui';
import { LESSONS_KEY, NEMESIS_KEY, NemesisMemory, createAiClient, learnedView, mergeMemories, readLessons } from '../../ai';
import { builtinEar, builtinSpeech, voicesChanged, withBuiltinSpeech } from '../../ai/voice';
import { createAssetStore } from '../../assets';
import { createAudio } from '../../audio';
import { createMaterialLibrary } from '../../materials';
import { createEngine, renderScaleNow } from '../../render';
import type { RenderEngine } from '../../render';
import { mountUi } from '../../ui';
import { createVfx } from '../../vfx';
import { groundEffects } from '../../mapgen';
import { BattleDoesNotFit, createMissionSession } from '../mission';
import type { AlertHud } from '../mission';
import type { MissionCommands, MissionLaunch, MissionModuleFactory, MissionOutcome, MissionSession, Services } from '../types';
import { GAME_DOF, createBackdrop, menuListener } from './backdrop';
import type { Backdrop } from './backdrop';
import { briefingFor, buildCoreCampaign, findMission, isUnlocked, loadAuthored, nextOpenMission } from './campaign';
import { createCurtain, showNotice } from './curtain';
import { createExpansion, loadExpansions, loadJob, saveExpansion, saveJob, withExpansion } from './expansions';
import { createLoadingFeed } from './loading';
import type { LoadingFeed } from './loading';
import { linesInOrder } from '../comms/beats';
import { createNarrator } from './narrator';
import type { Narrator } from './narrator';
import { randomSeed, readParams } from './params';
import { FrameWindow, NOTICE_SECONDS, beingFilmed, deviceNoted, noteDevice, performanceReport, slowNotice, soundNotice, startQuality } from './performance';
import type { FrameCost, SlowFacts } from './performance';
import { PROFILE_KEY, SETTINGS_KEY, createSaver, hasQuality, memoryStore, newProfile, sanitizeProfile, sanitizeSettings, settingsToSave, withTimeout } from './persist';
import type { SavedSettings } from './persist';
import { applyOutcome, buyTech, finalDebrief, mergeProfiles } from './progress';
import { calmEngine, menuMusic, silentAudio } from './quiet';
import { keepBattle, takeBattle } from './rescue';
import type { RescuedBattle } from './rescue';
import { REFUSED_OLD, SAVED_KEY, aboutSaved, makeSaved, readSaved } from './saved';
import type { SavedBattle } from './saved';
import { rehearse } from './rehearsal';
import { TALK_OVER, createDesk } from './services';
import { forecast, resolveSkirmish } from './skirmish';
import { IDLE_EXPANSION, createUiState } from './state';
import { collectGeometry, createWarmup } from './warmup';
import type { Warmup } from './warmup';

declare global {
  interface Window {
    __app?: Record<string, unknown>;
  }
}

/** Screens a player can open from the pause menu without giving up the mission. */
const OVER_MISSION: readonly Screen[] = ['settings', 'services', 'codex', 'credits'];
const UI_SFX: Record<string, string> = { hover: 'ui_hover', click: 'ui_click', back: 'ui_back', error: 'ui_error', confirm: 'ui_confirm' };
const POLL_ONLINE_MS = 20_000;
const POLL_OFFLINE_MS = 10_000;
/** A mission that is not up by then is given up on. */
const LAUNCH_TIMEOUT_MS = 150_000;
const MIN_LOADING_MS = 1600;
const NEMESIS_LINES = 8;

const COMMS = import.meta.glob<Record<string, unknown>>('../comms/index.ts');

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** What the loading screen says first, and how to get the launch. Resolving may take a while (ATLAS). */
interface LaunchRequest {
  title: string;
  subtitle: string;
  biome?: MapDef['biome'];
  /** Share of the progress bar for resolve(). */
  share: number;
  /** Where to go if it fails. */
  back: Screen;
  resolve(feed: LoadingFeed): Promise<MissionLaunch> | MissionLaunch;
  /** A battle to go on with, instead of starting it. */
  resume?: RescuedBattle;
  /** The save that it is taken up from (saved.ts): out of the store once the battle stands again. */
  saved?: SavedBattle;
  /** Known before resolve(): a crew of the player's own speaks in this battle (a skirmish picks its closing lines while it is made). */
  crew?: boolean;
}

/** The director and comms modules, or whichever of them exists. */
async function loadModules(): Promise<MissionModuleFactory[]> {
  try {
    const load = Object.values(COMMS)[0];
    if (!load) return [];
    const m = await withTimeout(load(), 15_000, {});
    // The lessons first: every later module then speaks with what the crew has learned at hand (comms/lessons.ts).
    return [m.createLessonsModule, m.createDirectorModule, m.createCommsModule, m.createCouncilModule, m.createNotesModule].filter((f): f is MissionModuleFactory => typeof f === 'function');
  } catch (e) {
    console.error('[app] comms modules failed to load; playing without them', e);
    return [];
  }
}

export async function startApp(): Promise<void> {
  const params = readParams(location.search);
  const rescued = takeBattle();
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const uiRoot = document.getElementById('ui') as HTMLElement;
  const curtain = createCurtain(uiRoot);

  // ─────────────────────────────────────────────── AI, storage, UI: the boot screen is up before anything heavy
  // Progress made in a browser that could not reach the saved profile joins it later instead of replacing it.
  const realAi = createAiClient(undefined, { reconcile: { [PROFILE_KEY]: mergeProfiles, [NEMESIS_KEY]: mergeMemories }, restore: [PROFILE_KEY] });
  const ai: AiClient = withBuiltinSpeech(params.save && !params.unlockAll ? realAi : { ...realAi, store: memoryStore() });
  // A crew of the player's own (docs/CREW.md). It speaks wherever the lines are made as the battle goes: skirmishes and
  // expansions. The published campaign keeps its cast, whose lines are written and recorded for them.
  void realAi.crew().then(setCrew);
  const whoSpeaks = (crew: boolean): void => {
    const before = crewIsPlaying();
    crewPlays(crew);
    if (crewIsPlaying() !== before) voicesChanged(); // lines in memory were spoken by whoever held the seat before
  };
  const state: UiState = createUiState(newProfile(), { ...DEFAULT_SETTINGS });
  const profileSaver = createSaver<Profile>(ai.store, PROFILE_KEY);
  const settingsSaver = createSaver<SavedSettings>(ai.store, SETTINGS_KEY);
  const nemesis = new NemesisMemory(ai);

  let markReady: () => void = () => undefined;
  /** Services, campaigns and profile are in place. */
  const ready = new Promise<void>((r) => { markReady = r; });
  let isReady = false;

  let engine!: RenderEngine;
  let audio!: AudioApi;
  let services!: Services;
  let narrator!: Narrator;
  let warmup!: Warmup;

  let session: MissionSession | null = null;
  let sessionOver = false;
  let backdrop: Backdrop | null = null;
  let lastLaunch: MissionLaunch | null = null;
  /** Bumped whenever the player leaves for somewhere else; slow work started before it is thrown away. */
  let flow = 0;
  let launching = false;
  let vistaMap: MapDef | null = null;

  const live = (): boolean => session !== null && !sessionOver;
  const uiSound = (id: string): void => audio?.sfx(UI_SFX[id] ?? 'ui_click');
  const core = (): CampaignDef | undefined => state.campaigns.peek().find((c) => c.origin === 'core');
  const setProfile = (p: Profile): void => { state.profile.value = p; profileSaver.save(p); };

  // ─────────────────────────────────────────────── the stage: one world at a time
  let stage: Promise<void> = Promise.resolve();
  /** Scene work runs strictly one after the other, so two worlds never exist at once. */
  function onStage(work: () => Promise<void>): Promise<void> {
    stage = stage.then(work).catch((e) => console.error('[app] scene change failed', e)).then(() => engine.start());
    return stage;
  }

  /** Take the current world down. Rendering stops until the stage work is over: half-built worlds are not worth drawing. */
  function clearStage(): void {
    engine.stop();
    // Some view systems leave geometry behind. Freeing it here is always safe: shared geometry is uploaded again when used.
    const free = [session?.runtime.view.ctx.root, backdrop?.viewRoot].map(collectGeometry);
    for (const thing of [session, backdrop]) {
      try { thing?.dispose(); } catch (e) { console.error('[app] dispose failed', e); }
    }
    for (const release of free) release();
    session = null;
    backdrop = null;
  }

  /** Let the renderer draw n frames (shaders compile behind the cover); gives up after `ms`, e.g. in a hidden tab. */
  const frames = (n: number, ms: number): Promise<void> => withTimeout(new Promise<void>((resolve) => {
    let left = n;
    const off = engine.onUpdate(() => { if (--left <= 0) { off(); resolve(); } });
    setTimeout(off, ms + 50);
  }), ms, undefined);

  /** Bring up the vista for the current chapter, unless it is already there. */
  function showVista(): Promise<void> {
    const map = nextOpenMission(core(), state.profile.peek())?.map ?? null;
    if (!isReady || (!session && map === vistaMap)) return stage;
    vistaMap = map;
    const my = flow;
    return onStage(async () => {
      if (my !== flow || map !== vistaMap) return;
      await curtain.close();
      if (my !== flow) return;
      clearStage();
      if (!map || params.vista === 'none') return;
      const q = state.settings.peek().quality;
      const made = await createBackdrop(services, map, { battle: params.vista === 'battle' && (q === 'high' || q === 'ultra') });
      if (my !== flow) { made.dispose(); return; }
      made.update(0, 0); // puts the camera in place, so the right things are compiled
      await warmup.prepare();
      if (my !== flow) { made.dispose(); return; }
      backdrop = made;
      made.setOffset(state.screen.peek() === 'title' ? 1 : 0);
      audio.music.setBiome(map.biome);
      engine.start();
      await frames(5, 5000);
      if (my === flow) curtain.open();
    });
  }

  // ─────────────────────────────────────────────── navigation
  function setScreen(screen: Screen): void {
    if (screen !== state.screen.peek()) narrator?.stop();
    state.screen.value = screen;
    backdrop?.setOffset(screen === 'title' || screen === 'boot' ? 1 : 0);
    if (engine) engine.cameraRig.setEnabled(screen === 'mission');
  }

  /** Go to a menu screen. Ends a mission or a launch in progress. */
  function goMenu(screen: Screen): void {
    if (live()) session?.quit();
    if (session || launching) {
      flow++;
      launching = false;
      sessionOver = true;
      vistaMap = null;
    }
    state.pauseMenu.value = false;
    setScreen(screen);
    if (!isReady) return;
    menuMusic(audio.music, screen === 'briefing' ? 'briefing' : 'menu');
    if (screen !== 'briefing') narrator.stopPrewarm();
    void showVista();
  }

  function goto(screen: Screen): void {
    void audio?.resume().catch(() => undefined); // usually called from a click or key: the moment audio may start
    if (screen === 'mission') {
      if (live()) setScreen('mission');
      else goMenu('title');
      return;
    }
    if (live() && OVER_MISSION.includes(screen)) { setScreen(screen); return; }
    if (screen === 'loading' || (screen === 'briefing' && !state.briefing.peek()) || (screen === 'debrief' && !state.debrief.peek())) {
      goMenu('title');
      return;
    }
    goMenu(screen);
  }

  function openBriefing(missionId: string, difficulty: DifficultyId): void {
    const ref = findMission(state.campaigns.peek(), missionId);
    if (!ref || !isUnlocked(ref, state.profile.peek())) { uiSound('error'); return; }
    whoSpeaks(battleCrew(state.settings.peek().crewMode, { campaign: ref.campaign.origin === 'core' }).speaks);
    state.briefing.value = briefingFor(ref, difficulty, state.profile.peek());
    goMenu('briefing');
    // then the opening of the mission itself, so that launching does not wait for it
    narrator?.prewarm([...ref.mission.briefing, ...linesInOrder(ref.mission.dialogue).slice(0, 8)]);
  }

  // ─────────────────────────────────────────────── launching
  async function launch(req: LaunchRequest): Promise<void> {
    const my = ++flow;
    if (live()) session?.quit();
    sessionOver = true;
    launching = true;
    vistaMap = null;
    const feed = createLoadingFeed(state.loading, { title: req.title, subtitle: req.subtitle, biome: req.biome });
    batch(() => {
      state.pauseMenu.value = false;
      setScreen('loading');
    });
    const started = performance.now();
    let settled = false;
    const fail = async (e: unknown): Promise<void> => {
      if (settled) return;
      settled = true;
      console.error('[app] launch failed', e);
      if (my !== flow) { feed.stop(); return; }
      flow++; // whatever is still being built is no longer wanted
      const now = flow;
      uiSound('error');
      if (req.saved && e instanceof BattleDoesNotFit) {
        // Refused in plain words, and from now on in the menus too: it can only be discarded.
        state.saved.value = { ...aboutSaved(req.saved), refused: REFUSED_OLD };
        feed.set({ title: 'The battle cannot be continued', subtitle: 'It was saved by another version of the game. Returning to command.' });
      } else if (req.saved) feed.set({ title: 'Deployment aborted', subtitle: 'The battle could not be taken up. It is still saved. Returning to command.' });
      else feed.set({ title: 'Deployment aborted', subtitle: 'The station could not be reached. Returning to command.' });
      await wait(3000);
      feed.stop();
      if (now === flow) goMenu(req.back);
    };
    const timer = setTimeout(() => void fail(new Error('timed out')), LAUNCH_TIMEOUT_MS);
    try {
      await ready;
      void audio.resume().catch(() => undefined);
      menuMusic(audio.music, 'briefing');
      narrator.stopPrewarm();
      if (req.crew !== undefined) whoSpeaks(req.crew);
      const resolving = Promise.resolve(req.resolve(feed));
      resolving.catch(() => undefined); // reported when awaited below
      const modules = await loadModules();
      const def = await resolving;
      if (my !== flow) return;
      // Who holds the seats and who plays is the player's setting (Settings, Minds), outside the campaign only. A battle that
      // the crew plays is recorded like any other, so that the missions of an expansion open one after the other.
      const who = battleCrew(state.settings.peek().crewMode, { campaign: def.mode === 'campaign', flag: params.crewPlays });
      whoSpeaks(who.speaks);
      // A battle that is gone on with follows the setting as it is now, like one that starts: whoever played it before.
      if (req.resume) delete def.crewPlays;
      if (who.plays) def.crewPlays = true;
      if (params.speed !== 1) def.startSpeed = params.speed;
      feed.set({ title: def.mission.name, biome: def.mission.map.biome });
      feed.progress(req.share);

      let broken: unknown = null;
      let recorded = false;
      await onStage(async () => {
        if (my !== flow) return;
        await curtain.close();
        clearStage();
        engine.postfx.setDof(GAME_DOF);
        try {
          const made = await createMissionSession(services, def, {
            modules, resume: req.resume?.snap, resumeLog: req.resume?.chorusLog,
            // Saved while the ending still plays: the page may be closed before the debrief.
            onVerdict: (o) => { recorded = true; record(def, o); profileSaver.flush(); },
            onProgress: (text, f) => {
              if (my !== flow) return;
              feed.set({ subtitle: text });
              feed.progress(req.share + (0.98 - req.share) * f);
            },
          });
          if (my !== flow) { made.dispose(); return; }
          feed.set({ subtitle: 'Lighting the lamps' });
          await warmup.prepare();
          if (my !== flow) { made.dispose(); return; }
          session = made;
          sessionOver = false;
          // What was said before the save is in the comms log again (and in the notes for the crew at the end).
          for (const line of req.saved?.comms ?? []) made.runtime.hud.pushComms(line);
          void made.finished.then((o) => onFinished(made, def, o, recorded));
        } catch (e) {
          broken = e;
        }
      });
      if (my !== flow) return;
      if (broken || !session) throw broken ?? new Error('no session');
      lastLaunch = def;
      engine.cameraRig.setEnabled(false);
      await Promise.all([
        frames(8, 12_000),
        withTimeout(audio.whenReady(), 4000, undefined),
        feed.drained(6000),
        wait(MIN_LOADING_MS - (performance.now() - started)),
      ]);
      if (my !== flow) return;
      settled = true;
      feed.progress(1);
      launching = false;
      // The save is in play again. "Save and leave" keeps it anew; one that is lost or abandoned is over like any other.
      if (req.saved) {
        state.saved.value = null;
        void ai.store.remove(SAVED_KEY).catch(() => undefined);
      }
      batch(() => setScreen('mission'));
      curtain.open(1100);
    } catch (e) {
      await fail(e);
    } finally {
      clearTimeout(timer);
      if (settled || my !== flow) feed.stop();
    }
  }

  function startMission(missionId: string, difficulty: DifficultyId): void {
    const ref = findMission(state.campaigns.peek(), missionId);
    if (!ref || !isUnlocked(ref, state.profile.peek())) { uiSound('error'); return; }
    void launch(missionRequest(ref, difficulty));
  }

  function missionLaunch(ref: NonNullable<ReturnType<typeof findMission>>, difficulty: DifficultyId): MissionLaunch {
    const { campaign, mission } = ref;
    return {
      mission, difficulty, mode: campaign.origin === 'core' ? 'campaign' : 'expansion', campaignId: campaign.id,
      seed: params.seed ?? randomSeed(), mutators: [...(mission.mutators ?? [])], waveCount: mission.waves.length,
      effects: campaign.origin === 'atlas' ? groundEffects(mission.map) : undefined,
    };
  }

  function missionRequest(ref: NonNullable<ReturnType<typeof findMission>>, difficulty: DifficultyId): LaunchRequest {
    const { campaign, mission } = ref;
    return {
      title: mission.name, subtitle: mission.subtitle ?? campaign.name, biome: mission.map.biome, share: 0.03,
      back: campaign.origin === 'core' ? 'campaign' : 'expansions',
      resolve: () => missionLaunch(ref, difficulty),
    };
  }

  function surveySkirmish(cfg: SkirmishConfig): void {
    try { state.forecast.value = forecast(cfg, state.profile.peek()); } catch (e) { console.warn('[app] no forecast for this skirmish', e); state.forecast.value = null; }
  }

  function startSkirmish(cfg: SkirmishConfig): void {
    const atlas = cfg.mapSource === 'atlas';
    void launch({
      title: atlas ? 'Uncharted' : 'Skirmish', subtitle: atlas ? 'ATLAS is charting a new world' : 'Reading the survey',
      biome: cfg.biome === 'random' ? undefined : cfg.biome, share: atlas ? 0.35 : 0.03, back: 'skirmish', crew: state.settings.peek().crewMode !== 'cast',
      async resolve(feed) {
        const t0 = performance.now();
        const creep = atlas ? setInterval(() => feed.progress(0.33 * (1 - Math.exp(-(performance.now() - t0) / 7000))), 400) : undefined;
        try {
          return await resolveSkirmish(cfg, state.profile.peek(), ai, atlas ? feed.say : undefined);
        } finally {
          clearInterval(creep);
        }
      },
    });
  }

  function resumeBattle(battle: RescuedBattle): Promise<void> {
    const def = battle.launch;
    return launch({
      title: def.mission.name, subtitle: 'Finding the battle again', biome: def.mission.map.biome, share: 0.03, back: 'title',
      resolve: () => def, resume: battle,
    });
  }

  function restartMission(): void {
    const def = lastLaunch;
    if (!def) { goMenu('title'); return; }
    void launch({
      title: def.mission.name, subtitle: 'Resetting the field', biome: def.mission.map.biome, share: 0.03, back: 'title',
      resolve: () => { const { carried: _saved, ...fresh } = def; return { ...fresh, seed: params.seed ?? randomSeed() }; }, // same ground, new dice
    });
  }

  // ─────────────────────────────────────────────── a battle saved and left (saved.ts)
  /** The session that was saved and left: its end is no result, and nothing of it is recorded until it has really ended. */
  let setAside: MissionSession | null = null;
  let saving = false;
  async function saveAndLeave(): Promise<void> {
    const s = session;
    const def = lastLaunch;
    if (!s || !def || !live() || saving || s.runtime.sim.state.outcome !== 'playing') { uiSound('error'); return; }
    saving = true;
    try {
      const battle = makeSaved(def, s.runtime.sim.snapshot(), { chorusLog: s.runtime.chorusLog, comms: state.hud.peek().comms, carried: s.carried() });
      const kept = await ai.store.set(SAVED_KEY, battle).catch(() => false);
      if (session !== s || !live()) return; // it ended or was left while the store answered
      if (!kept) {
        uiSound('error');
        (s.runtime.hud as AlertHud).pushAlert('The battle could not be saved. It goes on.', 'warn');
        return;
      }
      state.saved.value = aboutSaved(battle);
      setAside = s;
      s.quit({ saved: true });
      goMenu('title');
    } finally {
      saving = false;
    }
  }

  async function resumeSaved(): Promise<void> {
    if (launching || live()) { uiSound('error'); return; }
    const read = readSaved(await ai.store.get(SAVED_KEY).catch(() => null));
    state.saved.value = read?.about ?? null;
    if (!read?.battle || launching || live()) { uiSound('error'); return; }
    const b = read.battle;
    const def: MissionLaunch = { ...b.launch, carried: b.carried };
    void launch({
      title: def.mission.name, subtitle: 'Finding the battle again', biome: def.mission.map.biome, share: 0.03, back: 'title',
      resolve: () => def, resume: { launch: def, snap: b.snap, chorusLog: b.chorusLog }, saved: b,
    });
  }

  function discardSaved(): void {
    state.saved.value = null;
    void ai.store.remove(SAVED_KEY).catch(() => undefined);
  }

  function record(def: MissionLaunch, outcome: MissionOutcome): void {
    try {
      setProfile(applyOutcome(state.profile.peek(), def, outcome));
    } catch (e) {
      console.error('[app] the result could not be recorded', e);
    }
  }

  function onFinished(s: MissionSession, def: MissionLaunch, outcome: MissionOutcome, recorded: boolean): void {
    if (s !== session) return;
    sessionOver = true;
    if (!recorded && s !== setAside) record(def, outcome);
    void refreshNemesis();
    if (outcome.reason === 'quit') {
      if (state.screen.peek() === 'mission') goMenu('title');
      return;
    }
    showDebrief(outcome);
  }

  function showDebrief(outcome: MissionOutcome): void {
    batch(() => {
      state.debrief.value = finalDebrief(outcome.debrief, state.profile.peek());
      state.pauseMenu.value = false;
      setScreen('debrief');
    });
    narrator.prewarm(outcome.debrief.lines);
  }

  function nextMission(): void {
    const d = state.debrief.peek();
    if (d?.nextMissionId) openBriefing(d.nextMissionId, d.result.difficulty);
    else if (d?.result.victory && core()?.missions.at(-1)?.id === d.mission.id) goMenu('credits'); // the last verse: they know what to show
    else goMenu(lastLaunch?.mode === 'expansion' ? 'expansions' : 'campaign');
  }

  // ─────────────────────────────────────────────── meta
  async function refreshNemesis(): Promise<void> {
    // a fresh reader: missions write through their own instance
    const memory = new NemesisMemory(ai);
    await memory.load();
    state.nemesis.value = memory.all().slice(0, NEMESIS_LINES).map((m) => m.text);
  }

  /** The browser is speaking with a voice of its own. */
  let talkOver = false;
  function applyVolumes(s: Settings): void {
    const { music, sfx } = talkOver ? TALK_OVER : { music: 1, sfx: 1 };
    audio.setVolumes({ master: document.hidden ? 0 : s.volumeMaster, sfx: s.volumeSfx * sfx, music: s.volumeMusic * music, voice: s.volumeVoice });
    builtinSpeech.volume = document.hidden ? 0 : s.volumeMaster * s.volumeVoice;
  }
  builtinSpeech.onTalking = (on) => {
    talkOver = on;
    if (audio) applyVolumes(state.settings.peek());
  };

  let qualityTimer: ReturnType<typeof setTimeout> | undefined;
  function applySettings(s: Settings, prev: Settings | null): void {
    applyVolumes(s);
    engine.rig.shakeScale = s.cameraShake;
    engine.cameraRig.setEdgePan(s.cameraEdgePan);
    engine.setFrameRateHold(s.holdFrameRate !== false);
    narrator.setVoices(s.aiVoices);
    if (prev && (prev.quality !== s.quality || prev.resolutionScale !== s.resolutionScale || prev.holdFrameRate !== s.holdFrameRate)) {
      // what was measured belongs to the old settings
      battleFrames.clear();
      fought = false;
    }
    if (prev && (prev.quality !== s.quality || prev.resolutionScale !== s.resolutionScale)) {
      // sliders report every step, and each change rebuilds the render targets
      clearTimeout(qualityTimer);
      qualityTimer = setTimeout(() => void onStage(async () => {
        const now = state.settings.peek();
        const tier = engine.quality !== now.quality;
        engine.setQuality(now.quality, now.resolutionScale);
        if (!tier) return;
        engine.stop(); // another tier means other shaders: hold the picture while they compile, the menu stays responsive
        await warmup.prepare();
      }), 200);
    }
  }

  function updateSettings(patch: Partial<Settings>): void {
    const prev = state.settings.peek();
    const next = sanitizeSettings({ ...prev, ...patch });
    state.settings.value = next;
    ownQuality = next.quality !== graphics.startQuality();
    settingsSaver.save(settingsToSave(next, graphics.startQuality()));
    if (isReady) applySettings(next, prev);
  }

  function resetProfile(): void {
    setProfile(newProfile());
    void ai.store.remove(PROFILE_KEY).catch(() => undefined); // erased on purpose: never merged back
    state.nemesis.value = [];
    void nemesis.clear().catch(() => undefined);
    if (!live()) void showVista();
  }

  async function generateExpansion(prompt: string): Promise<void> {
    const wish = prompt.trim();
    if (!wish || state.expansion.peek().status === 'writing') return;
    state.expansion.value = { status: 'writing', progress: 0, log: [], error: null, prompt: wish };
    void saveJob(ai, state.expansion.peek());
    // The Expansions screen may also follow `loading`; leave that alone while a mission is using it.
    const mirror = (): void => {
      if (launching || state.screen.peek() === 'loading') return;
      const e = state.expansion.peek();
      state.loading.value = { ...state.loading.peek(), title: 'New expansion', subtitle: 'ATLAS is writing', progress: e.status === 'writing' ? Math.min(e.progress, 0.99) : 1, log: e.log };
    };
    const patch = (p: Partial<ReturnType<typeof state.expansion.peek>>): void => {
      state.expansion.value = { ...state.expansion.peek(), ...p };
      mirror();
    };
    mirror();
    try {
      await ready;
      whoSpeaks(state.settings.peek().crewMode !== 'cast'); // an expansion is the crew's ground: it is written for whoever holds the seats
      const made = await createExpansion(ai, wish, {
        onLog: (line) => patch({ log: [...state.expansion.peek().log, line] }),
        onProgress: (f) => { if (f > state.expansion.peek().progress) patch({ progress: f }); },
      });
      state.campaigns.value = withExpansion(state.campaigns.peek(), made);
      if (!(await saveExpansion(ai, made))) console.warn('[app] the expansion could not be saved; it is available until the page closes');
      state.expansion.value = { ...IDLE_EXPANSION, progress: 1 };
      mirror();
      void saveJob(ai, null);
    } catch (e) {
      console.error('[app] expansion failed', e);
      patch({ status: 'failed', error: 'ATLAS lost the thread. Try again, or ask for something else.' });
      void saveJob(ai, state.expansion.peek());
    }
  }

  // ─────────────────────────────────────────────── the bridge
  /** In-mission commands go to the running session; modules may replace its methods, so look them up on every call. */
  function toSession<K extends keyof MissionCommands>(name: K): MissionCommands[K] {
    return ((...args: unknown[]) => {
      if (live()) (session?.commands[name] as ((...a: unknown[]) => void) | undefined)?.(...args);
    }) as MissionCommands[K];
  }
  const focusPoint: UiCommands['focusPoint'] = (x, z) => {
    if (!live() || !session) return;
    const { world, focusCamera } = session.runtime;
    focusCamera({ x, y: world.heightAt(x, z), z });
  };
  const sessionTalk = toSession('talk');
  const talk = (on: boolean): void => {
    // The browser's own recognition has to listen while the key is held; the session records beside it and asks for the text afterwards.
    if (on && live() && state.ai.peek().services?.stt.where === 'browser') builtinEar.start();
    else if (!on) builtinEar.release();
    sessionTalk(on);
  };
  const commands: UiCommands = {
    goto, openBriefing, startMission, startSkirmish, surveySkirmish, restartMission, nextMission, updateSettings, resetProfile, uiSound,
    generateExpansion: (prompt) => void generateExpansion(prompt),
    quitToMenu: () => goMenu('title'),
    saveAndLeave: () => void saveAndLeave(), resumeSaved: () => void resumeSaved(), discardSaved,
    buyTech(id) {
      const p = buyTech(state.profile.peek(), id);
      if (p) setProfile(p);
      else uiSound('error');
    },
    speakLine: (line, index) => narrator?.speak(line, index),
    stopVoice: () => narrator?.stop(),
    selectBuild: toSession('selectBuild'), upgradeSelected: toSession('upgradeSelected'), sellSelected: toSession('sellSelected'),
    setTargeting: toSession('setTargeting'), deselect: toSession('deselect'), aimAbility: toSession('aimAbility'),
    setSpeed: toSession('setSpeed'), togglePause: toSession('togglePause'), setPauseMenu: toSession('setPauseMenu'),
    callNextWave: toSession('callNextWave'), rewindCheckpoint: toSession('rewindCheckpoint'), askAdvisor: toSession('askAdvisor'),
    talk, focusHearth: toSession('focusHearth'), focusCore: toSession('focusCore'), focusPoint,
  };
  const desk = createDesk({ client: realAi, ai, state, audio: () => audio ?? null });

  // ─────────────────────────────────────────────── the graphics device and the frame rate (performance.ts)
  const device = signal<GraphicsDevice | null>(null);
  /** Frame times of the last ten seconds of battle. */
  const battleFrames = new FrameWindow();
  /** What a frame cost in them. `fought`: it is of a battle drawn with the settings of now; `battleSeen`: there has been a battle. */
  const battleCost: FrameCost = { cpuMs: 0, gpuMs: -1, drawCalls: 0, triangles: 0, width: 0, height: 0, scale: 1 };
  /** Where in the battle they were: the wave, how many there are (0 = endless) and the game speed. */
  const battleAt = { wave: 0, waves: 0, speed: 1 };
  let fought = false;
  let battleSeen = false;
  /** The player has a Quality of their own: a saved one, or one chosen since. Otherwise it is the one the game chose for the device. */
  let ownQuality = false;
  /** The player has seen what Settings says about this device (kept in the browser, never sent). */
  let seen = false;
  const kept = (): Storage | null => {
    try {
      return window.localStorage;
    } catch {
      return null; // the browser keeps nothing for this page
    }
  };
  const readCost = (into: FrameCost): FrameCost => {
    const st = engine.stats;
    into.cpuMs = st.cpuMs; into.gpuMs = st.gpuMs; into.drawCalls = st.drawCalls; into.triangles = st.triangles;
    into.width = st.width; into.height = st.height; into.scale = renderScaleNow();
    return into;
  };
  const graphics: GraphicsDesk = {
    device,
    startQuality: () => startQuality(device.peek()?.kind ?? 'unknown'),
    noted() {
      if (!engine || seen) return;
      seen = true;
      noteDevice(kept(), engine.device);
    },
    report() {
      if (!engine) return '';
      return performanceReport({
        device: engine.device, userAgent: navigator.userAgent, settings: state.settings.peek(), qualityByGame: !ownQuality,
        window: { width: window.innerWidth, height: window.innerHeight, pixelRatio: window.devicePixelRatio || 1 },
        frames: fought ? { fps: battleFrames.fps, slowestMs: battleFrames.slowestMs, seconds: battleFrames.seconds, ...battleAt } : battleSeen ? 'changed' : 'none',
        cost: fought ? battleCost : readCost({ ...battleCost }),
      });
    },
  };
  const bridge: UiBridge = { state, commands, services: desk, graphics };
  if (rescued || params.noIntro || params.screen || params.mission || params.skirmish) state.screen.value = rescued || params.mission || params.skirmish ? 'loading' : 'title';
  mountUi(uiRoot, bridge);

  // ─────────────────────────────────────────────── services
  const loadingProfile = ai.store.get<unknown>(PROFILE_KEY).catch(() => null);
  const loadingSettings = ai.store.get<unknown>(SETTINGS_KEY).catch(() => null);
  const authored = loadAuthored();
  const saved = await withTimeout(loadingSettings, 2500, null);
  state.settings.value = sanitizeSettings(saved);

  let s0 = state.settings.peek();
  try {
    // Without a saved Quality the game starts on the one that suits the graphics device, which is known only now.
    engine = createEngine(canvas, { quality: (d) => (hasQuality(saved) ? s0.quality : startQuality(d.kind)), resolutionScale: s0.resolutionScale });
  } catch (e) {
    console.error('[app] no renderer', e);
    showNotice('No display link', 'Ember Vigil needs WebGL 2 with hardware acceleration. Turn it on in the browser settings, then reload.');
    window.__ready = true;
    return;
  }
  device.value = engine.device;
  if (engine.quality !== s0.quality) state.settings.value = s0 = { ...s0, quality: engine.quality };
  ownQuality = hasQuality(saved);
  seen = deviceNoted(kept(), engine.device);
  if (startQuality(engine.device.kind) !== 'low') noteDevice(kept(), engine.device); // a device that needs no word: forget what was seen about another
  // Reading the link log of every program stalls the page; `?shaderlog=1` brings the messages back.
  engine.renderer.debug.checkShaderErrors = new URLSearchParams(location.search).get('shaderlog') === '1';
  warmup = createWarmup(engine);
  const inMenus = (): boolean => session === null;
  const materials = createMaterialLibrary();
  const assets = createAssetStore(materials);
  const vfx = createVfx(calmEngine(engine, inMenus));
  try {
    audio = createAudio();
  } catch (e) {
    console.warn('[app] no audio', e);
    audio = silentAudio();
  }
  const heard = audio.voice.level;
  audio.voice.level = () => Math.max(heard(), builtinSpeech.level());
  narrator = createNarrator(ai, audio, state, s0.aiVoices);
  services = {
    engine, materials, assets, vfx, audio, ai, ui: state,
    settings: () => state.settings.peek(), profile: () => state.profile.peek(), uiSound,
  };
  applySettings(s0, null);

  const hear = menuListener(engine, audio);
  engine.onUpdate((dt, elapsed) => {
    materials.update(dt);
    engine.freezeFrameRateHold(session !== null && state.hud.peek()?.paused === true);
    if (session) return; // the session drives vfx, the listener and the voice level
    backdrop?.update(dt, elapsed); // without a world there is nothing to animate, and vfx must rest while one is being built
    hear();
    const level = audio.voice.level();
    if (Math.abs(level - state.voiceLevel.peek()) > 0.002) state.voiceLevel.value = level;
  });
  engine.start();

  const fightOn = (): boolean => live() && session?.runtime.sim.state.outcome === 'playing';

  // What a battle tells about this computer: one notice per page load, in a battle that runs. Never while the recorder films: its frame
  // times are not this computer's. The listener runs every frame, so it makes no objects: `facts` is filled in again each time.
  const filmed = beingFilmed(window);
  let noticed = false;
  const facts: SlowFacts = { fps: 0, steady: true, device: engine.device, quality: engine.quality, resolutionScale: 1, hold: engine.frameRateHold, gpuMs: -1, byGame: false, seen: false };
  // The same for the sound: what the browser counted as lost in one stretch of battle that ran (audio/output.ts, soundNotice).
  // A stretch ends with a pause or a hidden page, where lost sound is nobody's loss; one notice in a battle.
  let soundOf: MissionSession | null = null;
  let soundToldTo: MissionSession | null = null;
  let soundBase = 0;
  let soundAt = 0;
  function watchSound(ms: number): void {
    soundAt += ms;
    if (soundAt < 1000 || !session) return;
    soundAt = 0;
    const out = audio.outputGaps?.();
    if (!out) return;
    if (soundOf !== session) { soundOf = session; soundBase = out.lostSec; return; }
    const lost = out.lostSec - soundBase;
    const text = soundToldTo === session || filmed ? null : soundNotice(lost);
    if (!text) return;
    soundToldTo = session;
    console.warn(`[audio] the output was not fed in time: ${lost.toFixed(2)} s of sound lost in this stretch of the battle`);
    (session.runtime.hud as AlertHud).pushAlert(text, 'warn', undefined, NOTICE_SECONDS);
  }
  engine.onFrameTime((ms) => {
    const hud = state.hud.peek();
    if (!fightOn() || state.screen.peek() !== 'mission' || hud.paused || document.hidden) {
      battleFrames.stop();
      soundOf = null;
      return;
    }
    watchSound(ms);
    battleFrames.add(ms);
    if (battleFrames.frames === 0) return;
    readCost(battleCost);
    battleAt.wave = hud.wave.index; battleAt.waves = hud.wave.total; battleAt.speed = hud.speed;
    fought = battleSeen = true;
    if (noticed || filmed || !battleFrames.steady) return;
    facts.fps = battleFrames.fps; facts.quality = engine.quality; facts.resolutionScale = state.settings.peek().resolutionScale;
    facts.hold = engine.frameRateHold; facts.gpuMs = engine.stats.gpuMs; facts.byGame = !ownQuality; facts.seen = seen;
    const text = slowNotice(facts);
    if (!text) return;
    noticed = true;
    (session?.runtime.hud as AlertHud | undefined)?.pushAlert(text, 'warn', undefined, NOTICE_SECONDS);
  });
  /** The picture is gone and the page has to be loaded again. */
  let displayLost = false;
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    displayLost = true;
    const fighting = fightOn() && lastLaunch;
    const kept = fighting && lastLaunch && session ? keepBattle({ launch: lastLaunch, snap: session.runtime.sim.snapshot(), chorusLog: session.runtime.chorusLog }) : false;
    if (live()) session?.commands.setPauseMenu(true);
    engine.stop();
    profileSaver.flush();
    settingsSaver.flush();
    showNotice('Display link lost', kept ? 'The graphics driver dropped the connection. Your profile and this battle are safe. Reload to go on where you were.'
      : `The graphics driver dropped the connection. Your profile is safe${fighting ? '; the battle in progress is not' : ''}. Reload to continue.`);
  });
  // The driver is back, but what was on the card is gone: loading the page again is the only way to have all of it.
  canvas.addEventListener('webglcontextrestored', () => setTimeout(() => location.reload(), 1200));
  document.addEventListener('visibilitychange', () => {
    const hidden = document.hidden;
    if (hidden && !params.background && live() && state.screen.peek() === 'mission') session?.commands.setPauseMenu(true);
    if (hidden) { profileSaver.flush(); settingsSaver.flush(); }
    applySettings(state.settings.peek(), state.settings.peek());
  });
  // The browser's Back (a side button of the mouse) or a reload would throw away a battle, or a campaign ATLAS is writing: ask first.
  window.addEventListener('beforeunload', (e) => {
    if (!displayLost && (fightOn() || state.expansion.peek().status === 'writing')) e.preventDefault();
  });
  window.addEventListener('pagehide', () => { profileSaver.flush(); settingsSaver.flush(); });

  // ─────────────────────────────────────────────── data
  state.campaigns.value = [buildCoreCampaign(await authored)];
  let profile = sanitizeProfile(await loadingProfile);
  if (params.unlockAll) {
    const ids = core()?.missions.map((m) => m.id) ?? [];
    profile = sanitizeProfile({ ...profile, completedMissions: ids.slice(0, -1), unlockedTowers: [...TOWER_KINDS], unlockedAbilities: [...ABILITY_KINDS], insight: 60 });
  }
  state.profile.value = profile;
  void refreshNemesis().catch(() => undefined);
  void ai.store.get(SAVED_KEY).then((raw) => { state.saved.value = readSaved(raw)?.about ?? null; }, () => undefined);
  // What the player's own crew has written down after its battles, for Settings; a battle brings it up to date (comms/lessons.ts).
  void ai.store.get(LESSONS_KEY).then((raw) => { state.crewLearned.value = learnedView(readLessons(raw)); }, () => undefined);
  void loadExpansions(ai).then((list) => {
    if (list.length) state.campaigns.value = [...state.campaigns.peek(), ...list.filter((c) => !findCampaign(c.id))];
  }, (e) => console.warn('[app] expansions could not be listed', e));
  void loadJob(ai).then((job) => {
    if (job && state.expansion.peek() === IDLE_EXPANSION) state.expansion.value = job;
  }, (e) => console.warn('[app] the last commission could not be read', e));
  const findCampaign = (id: string): boolean => state.campaigns.peek().some((c) => c.id === id);

  void (async () => {
    for (let first = true; ; first = false) {
      if (!document.hidden || first) {
        try { state.ai.value = await ai.status(!first); } catch { /* never throws; keep polling regardless */ }
      }
      if (first && state.ai.peek().services?.tts.where === 'browser') void desk.refresh();
      await wait(state.ai.peek().llm ? POLL_ONLINE_MS : POLL_OFFLINE_MS);
    }
  })();

  isReady = true;
  markReady();
  window.__app = {
    services, bridge, state, params, commands,
    /** For tests: what the watch on slow frames has seen. */
    get battleFrames() { return { fps: battleFrames.fps, seconds: battleFrames.seconds, steady: battleFrames.steady, noticed, filmed, seen, byGame: !ownQuality }; },
    get session() { return session; },
    get backdrop() { return backdrop; },
    /** Show the debrief of a mission as if it had just been played; the profile is not touched. */
    rehearse(missionId: string, won = true) {
      const ref = findMission(state.campaigns.peek(), missionId);
      if (!ref) return false;
      lastLaunch = missionLaunch(ref, params.difficulty);
      const outcome = rehearse(lastLaunch, won, state.profile.peek(), state.campaigns.peek());
      goMenu('title');
      showDebrief(outcome);
      return true;
    },
  };

  // ─────────────────────────────────────────────── first screen
  const quick = params.mission ? findMission(state.campaigns.peek(), params.mission) : null;
  if (rescued) {
    await resumeBattle(rescued);
  } else if (quick) {
    await launch(missionRequest(quick, params.difficulty)); // a direct link skips the unlock rules
  } else if (params.skirmish) {
    startSkirmish(params.skirmish);
    await untilMission();
  } else {
    if (params.mission) console.warn(`[app] unknown mission ${params.mission}`);
    const want = params.screen;
    if (want === 'briefing') openBriefing(nextOpenMission(core(), profile)?.id ?? 'c1m1', params.difficulty);
    else if (want === 'debrief') (window.__app.rehearse as (id: string, won: boolean) => void)(nextOpenMission(core(), profile)?.id ?? 'c1m1', params.won);
    else if (state.screen.peek() !== 'boot') goMenu(want ?? 'title');
    await showVista();
  }
  window.__ready = true;

  async function untilMission(): Promise<void> {
    while (launching) await wait(100);
  }
}
