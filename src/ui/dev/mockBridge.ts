/**
 * createMockBridge() — a fully populated, self-animating UiBridge for building and screenshotting
 * the UI without the game. Every field of UiState has realistic data; timers tick flux, countdowns,
 * cooldowns, boss bars, voice level and incoming comms; every command mutates the state plausibly.
 *
 *   const mock = createMockBridge({ screen: 'mission', variant: 'boss' });
 *   mountUi(root, mock.bridge);   …   mock.dispose();
 *
 * Variants (dev page: ?state=…):
 *   mission  default | build | prewave | boss | danger | paused | early
 *   debrief  default (victory) | defeat          loading  default (ATLAS log) | mission
 *   expansions  failed | writing
 *   any      fresh (new profile) | offline (AI down) | unset (no service chosen)
 *   settings, mission   integrated | software (the graphics device; a separate card otherwise)
 *   services, settings   see mockServices.ts
 */
import { batch, signal } from '@preact/signals';
import type { AiStatus } from '../../core/ai';
import type {
  BriefingData, CommsEntry, DebriefData, ExpansionState, GraphicsDesk, HudAbility, HudAlert, HudSelection, HudState, HudTowerOption, CrewLearned, LoadingState, SavedBattleInfo, Screen, SkirmishForecast, UiBridge, UiCommands, UiState,
} from '../../core/ui';
import type {
  AbilityKind, CampaignDef, DifficultyId, GraphicsDevice, MapDef, MissionResult, MutatorDef, Profile, Settings, SkirmishConfig, Speaker, TargetingMode, TechDef, TowerKind,
} from '../../core/types';
import { ABILITY_KINDS, DEFAULT_SETTINGS, TOWER_KINDS } from '../../core/types';
import {
  MOCK_ABILITIES, MOCK_AI, MOCK_MISSION_EXTRA, MOCK_MUTATORS, MOCK_NEMESIS, MOCK_TECH, MOCK_TOWERS, buildCampaign, buildExpansion, buildProfile,
} from './mockData';

import { createMockServices, mockAi } from './mockServices';

export interface MockBridgeOptions {
  screen?: Screen;
  /** Named state variant (see file header). */
  variant?: string;
  /** Run the timers (default true). Pass false for fully static screenshots. */
  animate?: boolean;
  /** Log commands to the console (default false). */
  log?: boolean;
}

export interface MockBridge {
  bridge: UiBridge;
  /** Stop all timers. */
  dispose(): void;
  /** Every command call, newest last (for tests / debugging). */
  calls: { cmd: string; args: unknown[] }[];
  /** Force a line of dialogue (drives `speaking` and `voiceLevel`). */
  say(speaker: CommsEntry['speaker'], text: string, kind?: CommsEntry['kind']): void;
  /** Push a HUD alert. */
  alert(text: string, level?: HudAlert['level']): void;
}

const COMMS_SCRIPT: { speaker: Speaker; text: string; kind: CommsEntry['kind'] }[] = [
  { speaker: 'vesta', text: 'Carrier inbound on the south lane — a Dart has core three. Rail two has the angle.', kind: 'line' },
  { speaker: 'rook', text: 'Scorch on pad nine is running hot. I would call that a feature if it were not my coolant.', kind: 'line' },
  { speaker: 'cantor', text: 'You build such careful walls. We are already behind them.', kind: 'taunt' },
  { speaker: 'vesta', text: 'Intel: next wave reads armoured. Husks under a Warder dome, air escort likely.', kind: 'intel' },
  { speaker: 'system', text: 'Checkpoint saved · Wave 7', kind: 'system' },
  { speaker: 'rook', text: 'Interest tick. Forty-one flux for doing nothing. My favourite kind of income.', kind: 'line' },
  { speaker: 'vesta', text: 'Core two is loose by the east ramp. It will drift home in nine seconds if nothing touches it.', kind: 'line' },
  { speaker: 'cantor', text: 'Every Ember you keep is a voice we have not yet learned. Patience.', kind: 'taunt' },
];

const ADVISOR_REPLIES = [
  'Build a Stasis ring at the south bend — it buys the Rails two more volleys on every Husk.',
  'Upgrade Rail two before the next wave. Armour is coming and it is the only thing that pierces.',
  'You are banking more than you need. Spend two hundred now; interest will not save a lost core.',
  'Understood. Executing.',
];

function buildMenu(profile: Profile, flux: number): HudTowerOption[] {
  return TOWER_KINDS.map((kind) => {
    const t = MOCK_TOWERS[kind];
    const unlocked = profile.unlockedTowers.includes(kind);
    return { kind, name: t.name, role: t.role, cost: t.cost, color: t.color, hotkey: t.hotkey, affordable: flux >= t.cost, unlocked };
  });
}

function buildAbilities(profile: Profile): HudAbility[] {
  const cd: Record<AbilityKind, number> = { orbital_lance: 31.4, overclock: 0, recall_pulse: 0 };
  return ABILITY_KINDS.map((kind) => {
    const a = MOCK_ABILITIES[kind];
    const unlocked = profile.unlockedAbilities.includes(kind);
    return { kind, name: a.name, description: a.description, hotkey: a.hotkey, unlocked, ready: unlocked && cd[kind] <= 0, cooldown: unlocked ? cd[kind] : 0, cooldownTotal: a.cooldown };
  });
}

function selectionFor(kind: TowerKind, level: number): HudSelection {
  const t = MOCK_TOWERS[kind];
  const mult = [1, 1.6, 2.5][level] ?? 1;
  const next = [1.6, 2.5][level];
  const stat = (base: number, digits = 0): string => (base * mult).toFixed(digits);
  const nxt = (base: number, digits = 0): string | undefined => (next ? (base * next).toFixed(digits) : undefined);
  return {
    towerId: 17, kind, name: t.name, level, kills: 46 + level * 31, damage: 18240 + level * 9400,
    targeting: 'first', targetingModes: ['first', 'last', 'strong', 'weak', 'carrier', 'near'],
    upgradeCost: level < 2 ? Math.round(t.cost * (level === 0 ? 1.4 : 2.2)) : null,
    canUpgrade: level < 2,
    sellValue: Math.round(t.cost * (1 + level * 1.2) * 0.75),
    stats: [
      { label: 'Damage', value: stat(84), next: nxt(84) },
      { label: 'Fire rate', value: `${(0.55 * (1 + level * 0.15)).toFixed(2)}/s`, next: next ? `${(0.55 * (1 + (level + 1) * 0.15)).toFixed(2)}/s` : undefined },
      { label: 'Range', value: `${stat(26)} m`, next: next ? `${nxt(26)} m` : undefined },
      { label: 'Pierce', value: String(3 + level), next: next ? String(4 + level) : undefined },
      { label: 'Type', value: t.damage ? t.damage[0].toUpperCase() + t.damage.slice(1) : '—' },
    ],
    busy: null, progress: 0, screen: { x: 1180, y: 540 },
  };
}

function buildHud(profile: Profile, variant: string): HudState {
  const flux = variant === 'early' ? 240 : 1385;
  const comms: CommsEntry[] = [
    { id: 1, speaker: 'system', text: 'Mission start · Mirage Run · Warden difficulty', kind: 'system', time: 0 },
    { id: 2, speaker: 'vesta', text: 'Hearth is live, Warden. Eight cores in the housing. Two gates, open floor between them — the route is yours to draw.', kind: 'line', time: 3 },
    { id: 3, speaker: 'rook', text: 'Mortar pattern is loaded. Minimum range is twelve metres, so do not park it on the doorstep.', kind: 'line', time: 9 },
    { id: 4, speaker: 'cantor', text: 'We remember your north wall, Warden. We remember where it ends.', kind: 'taunt', time: 148 },
    { id: 5, speaker: 'warden', text: 'What should I build next?', kind: 'player', time: 301 },
    { id: 6, speaker: 'vesta', text: 'A Stasis ring at the south bend. It buys the Rails two more volleys on every Husk.', kind: 'line', time: 304 },
    { id: 7, speaker: 'vesta', text: 'Intel: wave eight reads armoured — Husks under a Warder dome, Wisps overhead.', kind: 'intel', time: 388 },
  ];
  const hud: HudState = {
    flux,
    interestRate: 0.018,
    cores: { total: 8, home: 6, loose: 1, carried: 1, lost: 0 },
    wave: {
      index: 7, total: 15, inProgress: true, countdown: 0, enemiesAlive: 23, enemiesRemaining: 41,
      preview: [{ kind: 'husk', count: 8 }, { kind: 'warder', count: 2 }, { kind: 'wisp', count: 12 }, { kind: 'dart', count: 6, elite: true }, { kind: 'brood', count: 2 }],
      intent: 'Armoured push from the north under a shield escort; Darts held back for loose cores.',
      canCallEarly: false, earlyBonus: 0,
    },
    speed: 1, paused: false, score: 48210, timeSec: 412,
    buildMenu: buildMenu(profile, flux),
    placing: null,
    selection: selectionFor('rail', 1),
    abilities: buildAbilities(profile),
    aiming: null,
    comms,
    speaking: null,
    alerts: [{ id: 1, text: 'Core taken — south lane', level: 'warn' }],
    advisorBusy: false, listening: false,
    boss: null,
    checkpointAvailable: true,
    missionName: 'Mirage Run',
    fps: 144,
  };
  switch (variant) {
    case 'build':
      hud.selection = null;
      hud.placing = 'mortar';
      hud.alerts = [];
      break;
    case 'prewave':
      hud.wave = { ...hud.wave, inProgress: false, countdown: 17.4, enemiesAlive: 0, enemiesRemaining: 0, canCallEarly: true, earlyBonus: 64 };
      hud.cores = { total: 8, home: 8, loose: 0, carried: 0, lost: 0 };
      hud.alerts = [{ id: 1, text: 'Wave 7 cleared · +120 flux', level: 'good' }];
      hud.selection = null;
      break;
    case 'boss':
      hud.wave = { ...hud.wave, index: 15, total: 15, enemiesAlive: 31, enemiesRemaining: 31, intent: 'The Cantor walks. Everything else is escort.' };
      hud.boss = { name: 'THE CANTOR', hp: 0.62, shield: 0.4 };
      hud.alerts = [{ id: 1, text: 'The Cantor has entered the field', level: 'danger' }];
      hud.missionName = 'The Anvil';
      break;
    case 'danger':
      hud.cores = { total: 8, home: 1, loose: 2, carried: 3, lost: 2 };
      hud.alerts = [
        { id: 1, text: 'Core lost — 6 remain', level: 'danger' },
        { id: 2, text: 'Tower jammed — Rail Mk II', level: 'warn' },
        { id: 3, text: 'Three carriers on the exit lane', level: 'danger' },
      ];
      hud.selection = { ...selectionFor('rail', 1), busy: 'jammed', progress: 0.35 };
      break;
    case 'paused':
      hud.paused = true;
      break;
    case 'early':
      hud.wave = { ...hud.wave, index: 0, inProgress: false, countdown: 28, enemiesAlive: 0, enemiesRemaining: 0, canCallEarly: true, earlyBonus: 90, preview: [{ kind: 'skitter', count: 12 }, { kind: 'thrall', count: 4 }], intent: 'Probing swarm on both lanes.' };
      hud.cores = { total: 8, home: 8, loose: 0, carried: 0, lost: 0 };
      hud.selection = null;
      hud.alerts = [];
      hud.score = 0;
      hud.timeSec = 4;
      hud.comms = comms.slice(0, 3);
      break;
    default:
      break;
  }
  return hud;
}

function buildBriefing(campaign: CampaignDef, profile: Profile, missionId: string, difficulty: DifficultyId): BriefingData | null {
  const mission = campaign.missions.find((m) => m.id === missionId);
  if (!mission) return null;
  const extra = MOCK_MISSION_EXTRA[mission.id] ?? { newTowers: [], newEnemies: [] };
  return { mission, difficulty, best: profile.best[`${mission.id}:${difficulty}`] ?? null, newTowers: extra.newTowers, newEnemies: extra.newEnemies };
}

function buildDebrief(victory: boolean): DebriefData {
  const result: MissionResult = {
    missionId: 'c3m1', difficulty: 'warden', victory, coresKept: victory ? 6 : 0, coresTotal: 8, score: victory ? 61840 : 22410,
    medal: victory ? 'silver' : 'none', timeSec: 1124, kills: victory ? 642 : 388, fluxEarned: 7315, towersBuilt: 23, wavesCleared: victory ? 15 : 11,
    date: '2026-12-23T22:41:00.000Z',
  };
  return {
    result,
    mission: { id: 'c3m1', name: 'Mirage Run' },
    lines: victory
      ? [
        { speaker: 'vesta', text: 'Hearth secure. Six of eight cores in the housing; the lattice is holding at seventy-five percent draw.', cue: 'warm' },
        { speaker: 'rook', text: 'Twenty-three towers and you sold four of them back to me at a loss. We will talk about that.', cue: 'dry' },
        { speaker: 'cantor', text: 'Two voices richer. We thank you for the lesson, Warden — we were listening very closely.', cue: 'patient' },
      ]
      : [
        { speaker: 'vesta', text: 'The housing is dark, Warden. I am sorry. The last checkpoint is intact if you want the field back.', cue: 'quiet' },
        { speaker: 'cantor', text: 'Hush now. They sing so beautifully once they stop burning.', cue: 'tender' },
      ],
    chorusLog: [
      { wave: 3, intent: 'Probe both gates evenly', reasoning: 'No history on this map. Sent equal skitter groups to measure which lane the Warden walls first.', source: 'heuristic' },
      { wave: 6, intent: 'Feint north, commit south', reasoning: 'North lane killed 91% of units inside 20 m of the gate — a kill zone of Rails. South lane leaked two units. Cheap decoys north, Husks south.', source: 'llm' },
      { wave: 8, intent: 'Armour under a dome', reasoning: '68% of damage taken was kinetic. Husks shrug it off and a Warder dome absorbs the rest. Wisps overhead to pull the Sentries off target.', source: 'llm' },
      { wave: 11, intent: 'Relay runners for loose cores', reasoning: 'Three cores dropped at the east ramp last wave and floated home untouched. Darts timed to arrive as the next carrier dies.', source: 'llm' },
      { wave: 13, intent: 'Burrow strike on the Hearth', reasoning: 'The maze is long and the Warden has no Quake towers. Burrowers surface two cells from the housing.', source: 'llm' },
      { wave: 15, intent: 'Everything, at once', reasoning: 'Remaining budget spent on a Crusher with shield escort while an EMP storm silences the south battery.', source: 'heuristic' },
    ],
    nemesisNote: victory ? 'The Warden answers armour with Rails and never builds Quake. Next time we come from below.' : 'The Warden lets the south lane starve to feed the north. We will always come from the south.',
    unlocked: victory ? { towers: ['mortar'], abilities: [], insight: 4 } : { towers: [], abilities: [], insight: 1 },
    nextMissionId: victory ? 'c3m2' : null,
    towerStats: [
      { kind: 'rail', built: 5, kills: 188, damage: 96420 },
      { kind: 'sentry', built: 8, kills: 214, damage: 71880 },
      { kind: 'scorch', built: 3, kills: 131, damage: 48210 },
      { kind: 'lance', built: 2, kills: 37, damage: 39900 },
      { kind: 'quake', built: 0, kills: 0, damage: 0 },
      { kind: 'stasis', built: 3, kills: 0, damage: 0 },
      { kind: 'beacon', built: 2, kills: 0, damage: 0 },
    ],
  };
}

const ATLAS_LOG = [
  'Opening survey channel · seed 8842117',
  'Biome fix: Dune Sea, late afternoon, wind 14 kn from the south-west.',
  'Laying a medium platform: 26 by 18 cells, two gates on the western rim.',
  'I am leaving a wide apron of open floor east of the Hearth. You will want to maze it.',
  'Path check… both gates reach the housing. Shortest route 31 cells.',
  'Placing 22 build pads along the outer run; four overlook both lanes.',
  'Air lane plotted over the northern dunes. It crosses your blind side. Sorry.',
  'Validating: no sealed routes, no orphan pads. One ramp repaired.',
  'Naming it "Saltglass Reach". Writing the survey notes now.',
];

function buildLoading(variant: string): LoadingState {
  if (variant === 'mission') {
    return { title: 'Mirage Run', subtitle: 'Dune Sea · Chapter III', progress: 0.42, tip: 'Towers on open floor block movement. You can maze — but never fully seal a route.', log: [] };
  }
  return {
    title: 'Saltglass Reach', subtitle: 'ATLAS is charting a new world', progress: 0.58,
    tip: 'A dropped core hangs for a moment, then floats home along the path. Any enemy that touches it takes it.',
    log: ATLAS_LOG.slice(0, 6),
  };
}

const mockForecast = (map: MapDef | null): SkirmishForecast => ({
  key: '', map, ground: { label: 'Harsh', score: 0.71, reason: 'A short way out for thieves', hull: 0.88 }, arsenal: 1,
  kinds: ['skitter', 'thrall', 'dart', 'husk', 'warder', 'wisp', 'shade', 'crusher', 'cantor'], attack: 'Raids for loose cores', rhythm: 'A great wave halfway, another at the end',
});

const MOCK_DEVICES: Record<string, GraphicsDevice> = {
  integrated: { name: 'Intel UHD Graphics 770', api: 'Direct3D 11', kind: 'integrated' },
  software: { name: 'SwiftShader (software)', api: 'Vulkan', kind: 'software' },
  default: { name: 'NVIDIA RTX 4000 Ada Generation', api: 'Direct3D 11', kind: 'separate' },
};

function mockGraphics(variant: string): GraphicsDesk {
  const device = MOCK_DEVICES[variant] ?? MOCK_DEVICES.default;
  return {
    device: signal<GraphicsDevice | null>(device),
    startQuality: () => (device.kind === 'separate' ? DEFAULT_SETTINGS.quality : 'low'),
    noted: () => undefined,
    report: () => `EMBER VIGIL performance report\nGraphics device: ${device.name}\nFrames a second: no battle yet`,
  };
}

export function createMockBridge(opts: MockBridgeOptions = {}): MockBridge {
  const variant = opts.variant ?? 'default';
  const campaign = buildCampaign();
  const expansion = buildExpansion();
  const profile0 = buildProfile(campaign, variant === 'fresh');
  const ai0: AiStatus = variant === 'offline' ? { server: false, llm: false, tts: false, stt: false } : { ...MOCK_AI, ...mockAi(variant) };

  const state: UiState = {
    screen: signal<Screen>(opts.screen ?? 'title'),
    pauseMenu: signal(variant === 'paused'),
    hud: signal<HudState>(buildHud(profile0, variant)),
    profile: signal<Profile>(profile0),
    settings: signal<Settings>({ ...DEFAULT_SETTINGS }),
    ai: signal<AiStatus>(ai0),
    campaigns: signal<CampaignDef[]>([campaign, expansion]),
    briefing: signal<BriefingData | null>(buildBriefing(campaign, profile0, variant === 'fresh' ? 'c1m1' : 'c3m1', 'warden')),
    debrief: signal<DebriefData | null>(buildDebrief(variant !== 'defeat')),
    loading: signal<LoadingState>(buildLoading(variant)),
    tech: signal<TechDef[]>(MOCK_TECH),
    mutators: signal<MutatorDef[]>(MOCK_MUTATORS),
    nemesis: signal<string[]>(variant === 'fresh' ? [] : MOCK_NEMESIS),
    voiceLevel: signal(0),
    menuSpeaking: signal<{ speaker: Speaker; line: number } | null>(null),
    expansion: signal<ExpansionState>(
      variant === 'failed' ? { status: 'failed', progress: 0.4, prompt: 'A frozen moon the Chorus reached first', log: ATLAS_LOG.slice(0, 3), error: 'ATLAS lost the thread. Try again, or ask for something else.' }
        : variant === 'writing' ? { status: 'writing', progress: 0.42, log: ATLAS_LOG.slice(0, 4), error: null, prompt: 'A frozen moon the Chorus reached first' } : { status: 'idle', progress: 0, log: [], error: null }),
    forecast: signal<SkirmishForecast | null>(mockForecast(campaign.missions[4]?.map ?? null)),
    crewLearned: signal<CrewLearned[]>([]),
    // A battle that was saved and left, so that the strip can be looked at on the title and on the Skirmish screen.
    saved: signal<SavedBattleInfo | null>({ mission: campaign.missions[4]?.name ?? 'Glass Shelf', mode: 'skirmish', difficulty: 'warden', wave: 12, waves: 15, embersKept: 6, embersTotal: 8, timeSec: 1085, savedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() }),
  };

  const calls: MockBridge['calls'] = [];
  const timeouts = new Set<ReturnType<typeof setTimeout>>();
  const later = (ms: number, fn: () => void): void => {
    const t = setTimeout(() => {
      timeouts.delete(t);
      fn();
    }, ms);
    timeouts.add(t);
  };
  const patchHud = (p: Partial<HudState> | ((h: HudState) => Partial<HudState>)): void => {
    const h = state.hud.value;
    state.hud.value = { ...h, ...(typeof p === 'function' ? p(h) : p) };
  };
  let seq = 100;
  let speakUntil = 0;
  let voiceToken = 0;
  let clock = 0;

  const say: MockBridge['say'] = (speaker, text, kind = 'line') => {
    const h = state.hud.value;
    const entry: CommsEntry = { id: ++seq, speaker, text, kind, time: h.timeSec };
    const voiced = speaker !== 'system' && speaker !== 'warden' && kind !== 'system';
    if (voiced) speakUntil = clock + Math.min(9, 1.2 + text.length * 0.055);
    patchHud({ comms: [...h.comms, entry].slice(-40), speaking: voiced ? speaker : h.speaking });
  };
  const alert: MockBridge['alert'] = (text, level = 'info') => {
    const id = ++seq;
    patchHud((h) => ({ alerts: [...h.alerts, { id, text, level }].slice(-4) }));
    later(4200, () => patchHud((h) => ({ alerts: h.alerts.filter((a) => a.id !== id) })));
  };
  const spend = (amount: number): boolean => {
    const h = state.hud.value;
    if (h.flux < amount) {
      alert('Insufficient flux', 'warn');
      return false;
    }
    patchHud({ flux: h.flux - amount });
    return true;
  };

  const startLoading = (title: string, subtitle: string, atlas: boolean, then: () => void): void => {
    state.loading.value = { title, subtitle, progress: 0, tip: buildLoading('mission').tip, log: [] };
    state.screen.value = 'loading';
    let p = 0;
    let line = 0;
    const step = (): void => {
      p = Math.min(1, p + 0.06 + Math.random() * 0.08);
      const l = state.loading.value;
      const log = atlas && line < ATLAS_LOG.length && p > line / ATLAS_LOG.length ? [...l.log, ATLAS_LOG[line++]] : l.log;
      state.loading.value = { ...l, progress: p, log };
      if (p >= 1) later(500, then);
      else later(atlas ? 420 : 160, step);
    };
    later(200, step);
  };
  const enterMission = (name: string): void => {
    batch(() => {
      state.hud.value = { ...buildHud(state.profile.value, 'early'), missionName: name };
      state.pauseMenu.value = false;
      state.screen.value = 'mission';
    });
  };

  const raw: UiCommands = {
    goto: (screen) => { state.screen.value = screen; },
    openBriefing: (missionId, difficulty) => {
      const all = state.campaigns.value;
      const c = all.find((x) => x.missions.some((m) => m.id === missionId)) ?? campaign;
      state.briefing.value = buildBriefing(c, state.profile.value, missionId, difficulty);
      state.screen.value = 'briefing';
    },
    startMission: (missionId) => {
      const m = state.campaigns.value.flatMap((c) => c.missions).find((x) => x.id === missionId);
      startLoading(m?.name ?? 'Mission', m ? `Chapter ${m.chapter}` : '', false, () => enterMission(m?.name ?? 'Mission'));
    },
    startSkirmish: (cfg: SkirmishConfig) => {
      startLoading(cfg.mapSource === 'atlas' ? 'Saltglass Reach' : `Survey ${cfg.seed}`, cfg.mapSource === 'atlas' ? 'ATLAS is charting a new world' : 'Procedural survey', cfg.mapSource === 'atlas', () => enterMission('Saltglass Reach'));
    },
    surveySkirmish: () => { state.forecast.value = mockForecast(campaign.missions[4]?.map ?? null); },
    generateExpansion: (prompt) => {
      const fails = /fail/i.test(prompt); // ask for a failure to see one
      state.expansion.value = { status: 'writing', progress: 0, log: [], error: null, prompt };
      const step = (): void => {
        const e = state.expansion.value;
        const progress = Math.min(1, e.progress + 0.05);
        const log = ATLAS_LOG.slice(0, Math.ceil(progress * ATLAS_LOG.length));
        if (fails && progress > 0.5) state.expansion.value = { ...e, status: 'failed', error: 'ATLAS lost the thread. Try again, or ask for something else.' };
        else if (progress < 1) { state.expansion.value = { ...e, progress, log }; later(300, step); }
        else {
          const made = buildExpansion();
          const all = state.campaigns.value;
          state.campaigns.value = [...all.filter((c) => c.origin !== 'atlas'), { ...made, id: `${made.id}-${++seq}`, name: 'Commissioned Ground' }, ...all.filter((c) => c.origin === 'atlas')];
          state.expansion.value = { status: 'idle', progress: 1, log: [], error: null };
        }
      };
      later(300, step);
    },
    restartMission: () => enterMission(state.hud.value.missionName),
    quitToMenu: () => { state.pauseMenu.value = false; state.screen.value = 'title'; },
    saveAndLeave: () => {
      const h = state.hud.value;
      state.saved.value = { mission: h.missionName, mode: 'skirmish', difficulty: 'warden', wave: h.wave.index, waves: h.wave.total, embersKept: h.cores.total - h.cores.lost, embersTotal: h.cores.total, timeSec: Math.floor(h.timeSec), savedAt: new Date().toISOString() };
      state.pauseMenu.value = false;
      state.screen.value = 'title';
    },
    resumeSaved: () => { const b = state.saved.value; if (b && !b.refused) { state.saved.value = null; enterMission(b.mission); } },
    discardSaved: () => { state.saved.value = null; },
    nextMission: () => {
      const next = state.debrief.value?.nextMissionId;
      if (next) raw.openBriefing(next, state.debrief.value?.result.difficulty ?? 'warden');
      else state.screen.value = 'campaign';
    },
    selectBuild: (kind) => patchHud({ placing: kind, selection: kind ? null : state.hud.value.selection, aiming: null }),
    upgradeSelected: () => {
      const s = state.hud.value.selection;
      if (!s || !s.canUpgrade || s.upgradeCost == null || s.busy) return;
      if (!spend(s.upgradeCost)) return;
      patchHud((h) => ({ selection: h.selection && { ...h.selection, busy: 'upgrading', progress: 0, canUpgrade: false } }));
    },
    sellSelected: () => {
      const s = state.hud.value.selection;
      if (!s) return;
      patchHud((h) => ({ flux: h.flux + s.sellValue, selection: null }));
      alert(`${s.name} sold · +${s.sellValue} flux`, 'info');
    },
    setTargeting: (mode: TargetingMode) => patchHud((h) => ({ selection: h.selection && { ...h.selection, targeting: mode } })),
    deselect: () => patchHud({ selection: null, placing: null, aiming: null }),
    aimAbility: (kind) => {
      const h = state.hud.value;
      if (kind && h.aiming === kind) {
        // second press = fire (stand-in for clicking the ground)
        patchHud({ aiming: null, abilities: h.abilities.map((a) => (a.kind === kind ? { ...a, ready: false, cooldown: a.cooldownTotal } : a)) });
        alert(`${MOCK_ABILITIES[kind].name} fired`, 'info');
        return;
      }
      const a = h.abilities.find((x) => x.kind === kind);
      if (kind && (!a || !a.ready)) return;
      patchHud({ aiming: kind, placing: null });
    },
    setSpeed: (speed) => patchHud({ speed, paused: false }),
    togglePause: () => patchHud((h) => ({ paused: !h.paused })),
    setPauseMenu: (open) => { state.pauseMenu.value = open; patchHud({ paused: open }); },
    callNextWave: () => {
      const h = state.hud.value;
      if (!h.wave.canCallEarly) return;
      patchHud({
        flux: h.flux + h.wave.earlyBonus,
        wave: { ...h.wave, index: h.wave.index + 1, inProgress: true, countdown: 0, canCallEarly: false, enemiesAlive: 6, enemiesRemaining: 38 },
      });
      alert(`Wave ${h.wave.index + 1} called early · +${h.wave.earlyBonus} flux`, 'good');
      say('cantor', 'Eager. Good. So are we.', 'taunt');
    },
    rewindCheckpoint: () => {
      if (!state.hud.value.checkpointAvailable) return;
      patchHud({ checkpointAvailable: false });
      alert('Rewound to wave start', 'info');
    },
    askAdvisor: (text) => {
      if (!text.trim()) return;
      say('warden', text.trim(), 'player');
      patchHud({ advisorBusy: true });
      later(1500, () => {
        patchHud({ advisorBusy: false });
        if (state.ai.value.llm) say('vesta', ADVISOR_REPLIES[seq % ADVISOR_REPLIES.length]);
        else say('system', 'Advisor offline — AI server unreachable.', 'system');
      });
    },
    talk: (start) => {
      patchHud({ listening: start });
      if (!start) later(600, () => raw.askAdvisor('Upgrade the rail towers.'));
    },
    focusHearth: () => alert('Camera · Hearth', 'info'),
    buyTech: (id) => {
      const p = state.profile.value;
      const t = state.tech.value.find((x) => x.id === id);
      if (!t || p.tech.includes(id) || p.insight < t.cost || (t.requires ?? []).some((r) => !p.tech.includes(r))) return;
      state.profile.value = { ...p, insight: p.insight - t.cost, tech: [...p.tech, id] };
    },
    updateSettings: (patch) => { state.settings.value = { ...state.settings.value, ...patch }; },
    resetProfile: () => { state.profile.value = buildProfile(campaign, true); state.nemesis.value = []; },
    uiSound: () => {},
    speakLine: (line, index) => {
      const token = ++voiceToken;
      state.menuSpeaking.value = null;
      if (!state.ai.value.tts || !state.settings.value.aiVoices) return;
      later(500, () => { // fetching speech takes a moment
        if (token !== voiceToken) return;
        state.menuSpeaking.value = { speaker: line.speaker, line: index };
        later(600 + line.text.length * 62, () => { if (token === voiceToken) state.menuSpeaking.value = null; });
      });
    },
    stopVoice: () => { voiceToken++; state.menuSpeaking.value = null; },
    focusCore: () => {},
    focusPoint: (x, z) => alert(`Camera · ${Math.round(x)}, ${Math.round(z)}`, 'info'),
  };

  // wrap every command to record (and optionally log) the call
  const commands = {} as UiCommands;
  for (const k of Object.keys(raw) as (keyof UiCommands)[]) {
    const fn = raw[k] as (...a: unknown[]) => void;
    (commands as unknown as Record<string, (...a: unknown[]) => void>)[k] = (...args: unknown[]) => {
      calls.push({ cmd: k, args });
      if (calls.length > 200) calls.shift();
      if (opts.log && k !== 'uiSound') console.debug('[mock bridge]', k, ...args);
      fn(...args);
    };
  }

  // ── timers ──────────────────────────────────────────────────────────────────────────────────
  let raf = 0;
  let interval: ReturnType<typeof setInterval> | undefined;
  let last = performance.now();
  let commsIn = 4;
  let scriptAt = 0;
  let interestIn = 6;
  let loadLogIn = 1.6;

  const tick = (): void => {
    const now = performance.now();
    const dt = Math.min(0.5, (now - last) / 1000);
    last = now;
    clock += dt;
    const screen = state.screen.value;
    if (screen === 'mission') {
      const h = state.hud.value;
      const g = h.paused ? 0 : dt * h.speed;
      const next: Partial<HudState> = { fps: Math.round(141 + Math.sin(clock * 1.7) * 3) };
      if (h.speaking && clock > speakUntil) next.speaking = null;
      if (g > 0) {
        next.timeSec = h.timeSec + g;
        next.abilities = h.abilities.map((a) => {
          if (!a.unlocked || a.cooldown <= 0) return a;
          const cd = Math.max(0, a.cooldown - g);
          return { ...a, cooldown: cd, ready: cd <= 0 };
        });
        let flux = h.flux;
        let score = h.score;
        let wave = h.wave;
        if (wave.inProgress) {
          if (Math.random() < g * 0.9) {
            const bounty = 4 + Math.floor(Math.random() * 14);
            flux += bounty;
            score += bounty * 12;
            const alive = Math.max(0, wave.enemiesAlive + (Math.random() < 0.55 ? -1 : 1));
            wave = { ...wave, enemiesAlive: alive, enemiesRemaining: Math.max(alive, wave.enemiesRemaining - 1) };
          }
          if (wave.enemiesRemaining <= 0 && !h.boss) {
            wave = { ...wave, inProgress: false, countdown: 20, canCallEarly: true, earlyBonus: 80, enemiesAlive: 0 };
            flux += 120;
          }
        } else {
          const c = Math.max(0, wave.countdown - g);
          wave = { ...wave, countdown: c, earlyBonus: Math.round(c * 4) };
          if (c <= 0) wave = { ...wave, index: wave.index + 1, inProgress: true, canCallEarly: false, enemiesAlive: 8, enemiesRemaining: 36 + wave.index * 3 };
        }
        interestIn -= g;
        if (interestIn <= 0) {
          interestIn = 10;
          flux += Math.round(flux * h.interestRate * (h.cores.home / Math.max(1, h.cores.total)));
        }
        next.flux = flux;
        next.score = score;
        next.wave = wave;
        next.buildMenu = h.buildMenu.map((b) => (b.affordable === flux >= b.cost ? b : { ...b, affordable: flux >= b.cost }));
        if (h.boss) {
          const hp = h.boss.hp - g * 0.012;
          next.boss = hp <= 0.02 ? { ...h.boss, hp: 1, shield: 1 } : { ...h.boss, hp, shield: Math.max(0, h.boss.shield - g * 0.03 + (Math.random() < g * 0.1 ? 0.25 : 0)) };
        }
        const s = h.selection;
        if (s && (s.busy === 'upgrading' || s.busy === 'building')) {
          const p = s.progress + g / 3.5;
          next.selection = p >= 1 ? { ...selectionFor(s.kind, Math.min(2, s.level + 1)), targeting: s.targeting } : { ...s, progress: p };
        } else if (s && s.busy === 'jammed') {
          const p = s.progress + g / 5;
          next.selection = p >= 1 ? { ...s, busy: null, progress: 0 } : { ...s, progress: p };
        }
        commsIn -= g;
        if (commsIn <= 0) {
          commsIn = 9 + Math.random() * 5;
          const line = COMMS_SCRIPT[scriptAt++ % COMMS_SCRIPT.length];
          patchHud(next);
          say(line.speaker, line.text, line.kind);
          return;
        }
      }
      patchHud(next);
    } else if (screen === 'loading') {
      const l = state.loading.value;
      if (l.progress < 1 && timeouts.size === 0) {
        // idle creep when not driven by startLoading (static dev variant)
        loadLogIn -= dt;
        const log = l.log.length && loadLogIn <= 0 && l.log.length < ATLAS_LOG.length ? [...l.log, ATLAS_LOG[l.log.length]] : l.log;
        if (loadLogIn <= 0) loadLogIn = 1.8;
        state.loading.value = { ...l, progress: Math.min(0.97, l.progress + dt * 0.012), log };
      }
    }
  };

  // voice level: syllable-ish envelope while someone is speaking (HUD comms, or a demo loop on menu screens)
  let voice = 0;
  const frame = (): void => {
    raf = requestAnimationFrame(frame);
    const t = performance.now() / 1000;
    const screen = state.screen.peek();
    const speaking = screen === 'mission' ? state.hud.peek().speaking != null : screen === 'briefing' || screen === 'debrief' ? state.menuSpeaking.peek() != null : screen === 'loading' || screen === 'title';
    let target = 0;
    if (speaking) {
      const syll = Math.max(0, Math.sin(t * 13.1) * 0.5 + Math.sin(t * 7.3 + 1.3) * 0.35 + Math.sin(t * 23.7) * 0.2);
      const phrase = Math.sin(t * 0.9) > -0.55 ? 1 : 0; // short pauses between phrases
      target = Math.min(1, syll * 1.15) * phrase;
      if (screen === 'loading' || screen === 'title') target *= Math.sin(t * 0.35) > 0 ? 1 : 0; // menus: speak in bursts
    }
    voice += (target - voice) * (target > voice ? 0.45 : 0.14);
    const v = voice < 0.004 ? 0 : voice;
    if (v !== state.voiceLevel.peek()) state.voiceLevel.value = v;
  };

  if (opts.animate !== false) {
    interval = setInterval(tick, 100);
    raf = requestAnimationFrame(frame);
  }

  return {
    bridge: { state, commands, graphics: mockGraphics(variant), services: createMockServices(variant, (c) => { state.ai.value = { ...state.ai.value, services: { llm: { ...c.llm, state: c.llm.where ? 'ready' : 'off' }, tts: { ...c.tts, state: c.tts.where ? 'ready' : 'off' }, stt: { ...c.stt, state: c.stt.where ? 'ready' : 'off' } } } as AiStatus; }) },
    calls,
    say,
    alert,
    dispose() {
      if (interval) clearInterval(interval);
      if (raf) cancelAnimationFrame(raf);
      for (const t of timeouts) clearTimeout(t);
      timeouts.clear();
    },
  };
}
