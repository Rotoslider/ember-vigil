/**
 * Keeps `services.ui.hud` in step with the sim (~10 Hz, plus immediately after player commands) and
 * implements the HudController helpers mission modules use. Sub-objects keep their identity while
 * their content is unchanged, so the UI can memoise on them.
 */
import type { AbilityKind, Speaker, TowerKind } from '../../core/types';
import { ABILITY_KINDS, TOWER_KINDS } from '../../core/types';
import type { CommsEntry, HudAbility, HudAlert, HudHover, HudSelection, HudStatRow, HudState, HudTowerOption, HudWave } from '../../core/ui';
import { ABILITIES, ENEMIES, TOWERS } from '../../data';
import type { Sim } from '../../sim';
import type { HudController, MissionLaunch, Services } from '../types';
import { mergePreview, statRows } from './stats';

export const TOWER_HOTKEYS: Record<TowerKind, string> = {
  sentry: '1', scorch: '2', lance: '3', stasis: '4', rail: '5', quake: '6', mortar: '7', javelin: '8', arc: '9', beacon: '0', dronebay: '-',
};
export const ABILITY_HOTKEYS: Record<AbilityKind, string> = { orbital_lance: 'Z', overclock: 'C', recall_pulse: 'B' };

const EMPTY_PREVIEW: HudWave['preview'] = [];
const HUD_INTERVAL = 0.1;
const MAX_ALERTS = 5;
const MAX_COMMS = 60;
const ALERT_LIFE: Record<HudAlert['level'], number> = { info: 4, good: 4.5, warn: 5, danger: 6.5 };
/** The HUD shows two alerts: when more are waiting, the older ones leave within this many seconds (danger stays longer). */
const ALERTS_SHOWN = 2;
const CROWDED_LIFE: Record<HudAlert['level'], number> = { info: 1.2, good: 1.5, warn: 1.8, danger: 3.5 };
/** With modules attached, wait this long for their intel before showing the sim's own preview. */
const INTEL_GRACE = 6;

/** What the session tells the HUD each sync. */
export interface HudInputs {
  speed: number;
  paused: boolean;
  placing: TowerKind | null;
  aiming: AbilityKind | null;
  selectedTowerId: number;
  checkpointAvailable: boolean;
  /** Enemy or tower under the pointer, 0 = none. */
  hoverEnemyId: number;
  hoverTowerId: number;
  /** Screen anchor of the selected tower (px), or null when off-screen. */
  anchor: { x: number; y: number } | null;
}

/**
 * HudController with alert targets. The contract in src/game/types.ts is frozen without the third argument,
 * so modules that have a target cast to this.
 */
export interface AlertHud extends HudController {
  /**
   * `seconds`: stay that long, whatever else arrives and through a rewind, and be one of the alerts on the screen all that time
   * (`HudAlert.held`). For what the game itself has to say about the computer (app/performance.ts): it is said once, so it must be
   * readable to the end. The seconds are counted by the page's clock: a computer that draws a frame in five seconds must not keep
   * the alert for ten minutes.
   */
  pushAlert(text: string, level: HudAlert['level'], focus?: HudAlert['focus'], seconds?: number): void;
}

export interface MissionHud extends AlertHud {
  /** Real-time tick: expires alerts, syncs at 10 Hz, moves the selection anchor every frame. */
  update(dt: number, input: HudInputs): void;
  /** Write the signal now (after a command). */
  sync(input: HudInputs): void;
  /** The wave everyone was waiting for has started: published intel is stale. */
  waveStarted(): void;
  resync(): void;
}

function same<T extends object>(a: T, b: T): boolean {
  for (const k in b) if (a[k] !== b[k]) return false;
  return true;
}
/** Reuse `prev` (or its elements) when nothing changed. */
function stableList<T extends object>(prev: T[], next: T[]): T[] {
  if (prev.length !== next.length) return next;
  let changed = false;
  for (let i = 0; i < next.length; i++) {
    if (same(prev[i], next[i])) next[i] = prev[i];
    else changed = true;
  }
  return changed ? next : prev;
}

export function createMissionHud(services: Services, launch: MissionLaunch, sim: Sim, hasModules: boolean): MissionHud {
  const signal = services.ui.hud;
  const s = sim.state;
  let alerts: HudAlert[] = [];
  const alertExpiry = new Map<number, number>();
  /** Alerts with a time of their own (see AlertHud). */
  const held = new Set<number>();
  let comms: CommsEntry[] = [];
  let nextId = 1;
  let speaking: Speaker | null = null;
  let featured: number | null = null;
  let advisorBusy = false;
  let listening = false;
  let intent: string | null = null;
  let preview: HudWave['preview'] | null = null;
  let simPreview: HudWave['preview'] = [];
  let simIntent = '';
  let sinceWave = 0;
  let previewAge = Infinity;
  let clock = 0;
  /** As `clock`, but by the page's clock: `clock` gets a tenth of a second for a frame at most, however long the frame took. */
  let wall = 0;
  let sinceSync = Infinity;
  let fps = 60;
  /** When the frame before this one was drawn, by the page's clock. */
  let frameAt = 0;
  let dirty = true;

  function refreshSimPreview(): void {
    previewAge = 0;
    const next = s.wave.index + 1;
    const list = sim.wavePreview(next);
    simPreview = stableList(simPreview, list ? mergePreview(list) : []);
    const hasNext = s.wave.total === 0 || next < s.wave.total;
    if (!hasNext) simIntent = '';
    else if (!list) simIntent = 'No reading. The fog hides them.';
    else simIntent = sim.getWavePlan(next)?.intent ?? '';
  }

  /** Tech and mutators are fixed for the mission, so a card's text never changes. */
  const cards = new Map<TowerKind, { description: string; stats: HudStatRow[] }>(
    TOWER_KINDS.map((kind) => [kind, { description: TOWERS[kind].description, stats: statRows(sim.towerPreview(kind)) }]),
  );

  function buildMenu(prev: HudTowerOption[]): HudTowerOption[] {
    return stableList(prev, TOWER_KINDS.map((kind) => {
      const def = TOWERS[kind];
      const cost = sim.canBuild(kind, -1, -1).cost;
      return {
        kind, name: def.name, role: def.role, cost, color: def.color, hotkey: TOWER_HOTKEYS[kind],
        affordable: s.flux >= cost, unlocked: sim.options.allowedTowers.includes(kind), ...cards.get(kind),
      };
    }));
  }

  function abilities(prev: HudAbility[]): HudAbility[] {
    return stableList(prev, ABILITY_KINDS.map((kind) => {
      const def = ABILITIES[kind];
      const a = s.abilities.find((k) => k.kind === kind);
      return {
        kind, name: def.name, description: def.description, hotkey: ABILITY_HOTKEYS[kind],
        unlocked: a?.unlocked ?? false, ready: (a?.unlocked && a.ready) ?? false,
        cooldown: Math.round((a?.cooldown ?? 0) * 10) / 10, cooldownTotal: a?.cooldownTotal || def.cooldown,
      };
    }));
  }

  function selection(input: HudInputs): HudSelection | null {
    if (!input.selectedTowerId) return null;
    const info = sim.towerStats(input.selectedTowerId);
    if (!info) return null;
    return {
      towerId: info.id, kind: info.kind, name: info.name, level: info.level, kills: info.kills, damage: Math.round(info.damage),
      targeting: info.targeting, targetingModes: info.targetingModes,
      upgradeCost: info.level < 2 ? info.upgradeCost : null, canUpgrade: info.canUpgrade, sellValue: info.canSell ? info.sellValue : 0,
      stats: statRows(info), busy: info.state === 'active' ? null : info.state, progress: info.progress, screen: input.anchor,
    };
  }

  function boss(): HudState['boss'] {
    let best = null as (typeof s.enemies)[number] | null;
    for (const e of s.enemies) if (ENEMIES[e.kind].size === 'boss' && (!best || e.maxHp > best.maxHp)) best = e;
    if (!best) return null;
    // Every core slows a boss (bossCarrySlow in src/sim/rules.ts): say so while there is still time to use it.
    const load = best.carrying > 0 ? `, slowed by ${best.carrying} core${best.carrying === 1 ? '' : 's'}` : '';
    return { name: `${ENEMIES[best.kind].name}${load}`, hp: Math.max(0, best.hp / best.maxHp), shield: best.maxShield > 0 ? Math.max(0, best.shield / best.maxShield) : 0 };
  }

  /** Rounded to whole percents, and the old object is kept while nothing changed. */
  function hover(prev: HudHover | null, input: HudInputs): HudHover | null {
    const frac = (v: number, max: number): number | null => (max > 0 ? Math.ceil(Math.max(0, v / max) * 100) / 100 : null);
    let next: HudHover | null = null;
    const e = input.hoverEnemyId ? s.enemies.find((k) => k.id === input.hoverEnemyId) : undefined;
    const t = !e && input.hoverTowerId && input.hoverTowerId !== input.selectedTowerId ? sim.towerStats(input.hoverTowerId) : null;
    if (e) {
      const def = ENEMIES[e.kind];
      next = {
        what: 'enemy', kind: e.kind, id: e.id, name: def.name, note: def.description, elite: e.elite,
        hp: frac(e.hp, e.maxHp), shield: frac(e.shield, e.maxShield), carrying: e.carrying,
      };
    } else if (t) {
      const doing = t.state === 'active' ? '' : t.state === 'building' ? ', under construction' : t.state === 'upgrading' ? ', upgrading' : ', jammed';
      next = { what: 'tower', kind: t.kind, id: t.id, name: t.name, note: `Mk ${'I'.repeat(t.level + 1)}${doing}`, elite: false, hp: null, shield: null, carrying: 0 };
    }
    return prev && next && same(prev, next) ? prev : next;
  }

  function wave(prev: HudWave): HudWave {
    const w = s.wave;
    const useSim = !hasModules || sinceWave > INTEL_GRACE;
    const next: HudWave = {
      index: w.index + 1, total: w.total, inProgress: w.inProgress, countdown: Math.round(w.countdown * 10) / 10,
      enemiesAlive: w.alive, enemiesRemaining: w.remaining, preview: preview ?? (useSim ? simPreview : EMPTY_PREVIEW),
      intent: intent ?? (useSim ? simIntent : ''), canCallEarly: w.canCallEarly && !w.inProgress && s.outcome === 'playing', earlyBonus: Math.round(w.earlyBonus),
      waveSize: w.total_units, countdownTotal: w.countdownTotal,
    };
    return same(prev, next) ? prev : next;
  }

  function write(input: HudInputs): void {
    sinceSync = 0;
    dirty = false;
    const prev = signal.peek();
    const cores = { ...s.coreCounts };
    signal.value = {
      flux: Math.floor(s.flux), interestRate: s.interestRate, cores: same(prev.cores, cores) ? prev.cores : cores,
      wave: wave(prev.wave), speed: input.speed, paused: input.paused, score: s.score, timeSec: s.time,
      buildMenu: buildMenu(prev.buildMenu), placing: input.placing, selection: selection(input), abilities: abilities(prev.abilities),
      aiming: input.aiming, hover: hover(prev.hover ?? null, input), comms, speaking, featured, alerts, advisorBusy, listening, boss: boss(), checkpointAvailable: input.checkpointAvailable,
      missionName: launch.mission.name, fps: fps < 9.95 ? Math.round(fps * 10) / 10 : Math.round(fps),
    };
  }

  const hud: MissionHud = {
    pushAlert(text, level, focus, seconds) {
      const last = alerts[alerts.length - 1];
      if (last && last.text === text) {
        alertExpiry.set(last.id, held.has(last.id) ? wall + (seconds ?? ALERT_LIFE[level]) : clock + ALERT_LIFE[level]);
        if (focus && focus !== last.focus) { alerts = [...alerts.slice(0, -1), { ...last, focus }]; dirty = true; } // look at the latest one
        return;
      }
      const a: HudAlert = { id: nextId++, text, level, ...(focus ? { focus } : null), ...(seconds ? { held: true as const } : null) };
      alertExpiry.set(a.id, seconds ? wall + seconds : clock + ALERT_LIFE[level]);
      if (seconds) held.add(a.id);
      const all = [...alerts, a], newest = all.slice(-MAX_ALERTS);
      alerts = [...all.filter((k) => held.has(k.id) && !newest.includes(k)), ...newest];
      if (alerts.length > ALERTS_SHOWN) for (const old of alerts.slice(0, -1)) if (!held.has(old.id)) alertExpiry.set(old.id, Math.min(alertExpiry.get(old.id) ?? 0, clock + CROWDED_LIFE[old.level]));
      dirty = true;
    },
    pushComms(entry) {
      comms = [...comms, { id: nextId++, speaker: entry.speaker, text: entry.text, kind: entry.kind, time: s.time }].slice(-MAX_COMMS);
      // An answer is written down at once, but its turn to be heard may come later.
      if (speaking === null && entry.speaker !== 'warden' && entry.speaker !== 'system') featured = nextId - 1;
      dirty = true;
    },
    setIntent(text) { intent = text; dirty = true; },
    setPreview(entries) { preview = entries; dirty = true; },
    setSpeaking(speaker, text) {
      const said = text === undefined ? undefined : comms.findLast((c) => c.speaker === speaker && c.text === text);
      if (speaking === speaker && (!said || said.id === featured)) return;
      speaking = speaker;
      if (said) featured = said.id;
      dirty = true;
    },
    setAdvisorBusy(busy) { if (advisorBusy !== busy) { advisorBusy = busy; dirty = true; } },
    setListening(on) { if (listening !== on) { listening = on; dirty = true; } },
    waveStarted() {
      intent = null;
      preview = null;
      sinceWave = 0;
      previewAge = Infinity;
      dirty = true;
    },
    resync() {
      alerts = alerts.filter((a) => held.has(a.id)); // the others are about a battle that has not happened
      for (const id of [...alertExpiry.keys()]) if (!held.has(id)) alertExpiry.delete(id);
      hud.waveStarted();
    },
    update(dt, input) {
      clock += dt;
      sinceSync += dt;
      sinceWave += dt;
      previewAge += dt;
      // By the clock, not by `dt`: the engine never hands out more than 0.1 s, so three frames a second would read as ten.
      const now = performance.now();
      const took = frameAt > 0 ? Math.min(10, (now - frameAt) / 1000) : dt;
      frameAt = now;
      if (took > 0) fps += (1 / took - fps) * Math.min(1, took * 3);
      wall += Math.max(dt, took);
      if (previewAge > 1) refreshSimPreview();
      const due = (a: HudAlert): boolean => (alertExpiry.get(a.id) ?? 0) <= (held.has(a.id) ? wall : clock);
      if (alerts.length && alerts.some(due)) {
        alerts = alerts.filter((a) => !due(a));
        for (const id of [...alertExpiry.keys()]) if (!alerts.some((a) => a.id === id)) { alertExpiry.delete(id); held.delete(id); }
        dirty = true;
      }
      if (sinceSync >= HUD_INTERVAL || (dirty && sinceSync > 0.03)) { write(input); return; }
      // between syncs only the selection anchor follows the camera
      const cur = signal.peek();
      const a = cur.selection?.screen ?? null;
      const b = input.anchor;
      if (cur.selection && (!a !== !b || (a && b && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 0.75))) {
        signal.value = { ...cur, selection: { ...cur.selection, screen: b } };
      }
    },
    sync(input) { write(input); },
  };
  return hud;
}

/** Neutral HUD state for the moment between two missions. */
export function emptyHud(missionName = ''): HudState {
  return {
    flux: 0, interestRate: 0, cores: { total: 0, home: 0, loose: 0, carried: 0, lost: 0 },
    wave: { index: 0, total: 0, inProgress: false, countdown: 0, enemiesAlive: 0, enemiesRemaining: 0, preview: [], intent: '', canCallEarly: false, earlyBonus: 0 },
    speed: 1, paused: false, score: 0, timeSec: 0, buildMenu: [], placing: null, selection: null, abilities: [], aiming: null, comms: [], speaking: null,
    alerts: [], advisorBusy: false, listening: false, boss: null, checkpointAvailable: false, missionName, fps: 0,
  };
}
