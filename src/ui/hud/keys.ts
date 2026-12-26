/**
 * In-mission keyboard: a pure key → action resolver plus the action runner shared by keys and buttons.
 *
 *   1–9 0 -   towers (from hud.buildMenu)      Z C B…   abilities (from hud.abilities)
 *   Esc       cancel aim/placement → deselect → pause menu
 *   Space     pause        + / =  or ]  faster        [  or Shift+-  or Numpad -  slower
 *   U upgrade · X or Del sell (twice for Mk III) · T targeting · N call wave · R rewind (twice) · H Hearth
 *   Enter     focus comms  · V (hold) push to talk · F3 performance readout
 *
 * `-` is the eleventh tower's hotkey, so the plain minus key only slows time when no tower claims it.
 */
import type { AbilityKind, TowerKind } from '../../core/types';
import type { HudSelection, HudState, UiBridge } from '../../core/ui';
import { fmtMark } from '../lib/format';
import { confirmStep, disarm, focusComms, nudge } from './local';

export const SPEEDS = [1, 2, 4] as const;

export type HudAction =
  | { do: 'build'; kind: TowerKind }
  | { do: 'ability'; kind: AbilityKind }
  | { do: 'speed'; dir: 1 | -1 }
  | { do: 'core'; index: number }
  | { do: 'point'; x: number; z: number }
  | { do: 'cancel' | 'pause' | 'upgrade' | 'sell' | 'targeting' | 'callWave' | 'rewind' | 'hearth' | 'comms' | 'talk' | 'fps' };

export interface KeyLike { code: string; key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean; metaKey: boolean }

/** Canonical key id: physical for letters/digits, so Shift and layouts do not change it. */
export function keyId(e: KeyLike): string {
  const c = e.code;
  if (/^Key[A-Z]$/.test(c)) return c[3].toLowerCase();
  if (/^(Digit|Numpad)\d$/.test(c)) return c[c.length - 1];
  switch (c) {
    case 'Space': return 'space';
    case 'Minus': return '-';
    case 'Equal': return '=';
    case 'NumpadAdd': return 'num+';
    case 'NumpadSubtract': return 'num-';
    case 'NumpadEnter': return 'enter';
    case 'BracketLeft': return '[';
    case 'BracketRight': return ']';
    default: return e.key === ' ' ? 'space' : e.key.toLowerCase();
  }
}

const FIXED: Record<string, HudAction> = {
  u: { do: 'upgrade' }, x: { do: 'sell' }, delete: { do: 'sell' }, t: { do: 'targeting' }, n: { do: 'callWave' }, r: { do: 'rewind' }, h: { do: 'hearth' },
  v: { do: 'talk' }, f3: { do: 'fps' },
  '=': { do: 'speed', dir: 1 }, '+': { do: 'speed', dir: 1 }, 'num+': { do: 'speed', dir: 1 }, ']': { do: 'speed', dir: 1 },
  '-': { do: 'speed', dir: -1 }, _: { do: 'speed', dir: -1 }, 'num-': { do: 'speed', dir: -1 }, '[': { do: 'speed', dir: -1 },
};

/** Which action a key press means right now; null = not ours, let it through (camera keys etc.). */
export function resolveKey(e: KeyLike, hud: Pick<HudState, 'buildMenu' | 'abilities'>): HudAction | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  const k = keyId(e);
  if (k === 'escape') return { do: 'cancel' };
  if (k === 'space') return { do: 'pause' };
  if (k === 'enter') return { do: 'comms' };
  if (!e.shiftKey) {
    const tower = hud.buildMenu.find((b) => b.hotkey.toLowerCase() === k);
    if (tower) return { do: 'build', kind: tower.kind };
    const ability = hud.abilities.find((a) => a.hotkey.toLowerCase() === k);
    if (ability) return { do: 'ability', kind: ability.kind };
  }
  return FIXED[k] ?? null;
}

export interface UpgradeState { ok: boolean; reason: string | null }
/** Why an upgrade is or is not possible, in player language. A jammed tower may be upgraded, as in the sim. */
export function upgradeState(s: Pick<HudSelection, 'upgradeCost' | 'canUpgrade' | 'busy'>, flux: number): UpgradeState {
  if (s.busy === 'upgrading') return { ok: false, reason: 'Upgrade in progress' };
  if (s.upgradeCost == null) return { ok: false, reason: 'Maximum mark reached' };
  if (s.busy === 'building') return { ok: false, reason: 'Still under construction' };
  if (flux < s.upgradeCost) return { ok: false, reason: `Need ${Math.ceil(s.upgradeCost - flux)} more flux` };
  if (!s.canUpgrade) return { ok: false, reason: 'Upgrade not available' };
  return { ok: true, reason: null };
}
/** What stands in the place of the upgrade button while there is no price (null: the button), and the line under it. No price below Mk III means that the next mark is being fitted. */
export function upgradeWords(s: Pick<HudSelection, 'level' | 'upgradeCost' | 'canUpgrade' | 'busy'>, flux: number): { plate: string | null; note: string } {
  const { reason } = upgradeState(s, flux), next = fmtMark(s.level + 1);
  if (s.upgradeCost != null) return { plate: null, note: reason ?? `Next: ${next}` };
  if (s.level < 2) return { plate: `Fitting ${next}`, note: reason ?? '' };
  return { plate: 'Maximum mark', note: 'No further upgrades' };
}

/** With No Refunds nothing can be sold; the HUD then gets a sell value of 0, which no sellable tower has. */
export const canSell = (s: Pick<HudSelection, 'sellValue'>): boolean => s.sellValue > 0;

/** What the speed selector offers. 8x exists only as a start parameter (`speed=8`); it shows while it is on and is gone once left. */
export const speedChoices = (speed: number): number[] => ((SPEEDS as readonly number[]).includes(speed) ? [...SPEEDS] : [...SPEEDS, speed]);

/** Next/previous game speed; clamps at the ends. */
export function stepSpeed(speed: number, dir: 1 | -1): number {
  const top = SPEEDS[SPEEDS.length - 1];
  if (speed > top) return dir > 0 ? speed : top; // started at 8x: faster stays, slower comes back to the range
  const i = SPEEDS.findIndex((s) => s >= speed);
  return SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + dir))];
}

type Cores = HudState['cores'];
export type CoreState = 'home' | 'loose' | 'carried' | 'lost';
/** The pips, in HUD order. */
export function corePips(c: Cores): CoreState[] {
  const out: CoreState[] = [];
  for (const s of ['home', 'loose', 'carried', 'lost'] as const) for (let i = 0; i < c[s]; i++) out.push(s);
  while (out.length < c.total) out.push('lost');
  return out;
}
/** Is the core behind pip `index` out in the field? `focusCore` takes the same index (HUD order). */
export function coreIsOut(c: Cores, index: number): boolean {
  const pip = corePips(c)[index];
  return pip === 'loose' || pip === 'carried';
}
/** The pip to look at when an alert about a core is clicked: a carried one first. -1 when none is out. */
export const urgentCore = (c: Cores): number => (c.carried > 0 ? c.home + c.loose : c.loose > 0 ? c.home : -1);

/**
 * Perform an action against the bridge, with sound and refusal feedback.
 * `quiet` = the caller already played a click (library Buttons do).
 */
export function runAction(bridge: UiBridge, a: HudAction, quiet = false): void {
  const { state, commands: cmd } = bridge;
  const hud = state.hud.peek();
  const sel = hud.selection;
  const ok = (id: 'click' | 'confirm' | 'back' = 'click'): void => { if (!quiet) cmd.uiSound(id); };
  const deny = (id: string): void => {
    cmd.uiSound('error');
    nudge(id);
  };
  switch (a.do) {
    case 'build': {
      const o = hud.buildMenu.find((b) => b.kind === a.kind);
      if (hud.placing === a.kind) {
        ok('back');
        cmd.selectBuild(null);
      } else if (!o || !o.unlocked || !o.affordable) deny(`tower:${a.kind}`);
      else {
        ok();
        cmd.selectBuild(a.kind);
      }
      return;
    }
    case 'ability': {
      const o = hud.abilities.find((b) => b.kind === a.kind);
      if (hud.aiming === a.kind) {
        ok('back');
        cmd.aimAbility(null);
      } else if (!o || !o.unlocked || !o.ready) deny(`ability:${a.kind}`);
      else {
        ok('confirm');
        cmd.aimAbility(a.kind);
      }
      return;
    }
    case 'cancel':
      disarm();
      if (hud.placing) {
        ok('back');
        cmd.selectBuild(null);
      } else if (hud.aiming) {
        ok('back');
        cmd.aimAbility(null);
      } else if (sel) {
        ok('back');
        cmd.deselect();
      } else {
        ok();
        cmd.setPauseMenu(true);
      }
      return;
    case 'pause':
      ok();
      cmd.togglePause();
      return;
    case 'speed': {
      const next = stepSpeed(hud.speed, a.dir);
      if (next === hud.speed) return;
      ok();
      cmd.setSpeed(next);
      return;
    }
    case 'upgrade':
      if (!sel) return;
      if (!upgradeState(sel, hud.flux).ok) deny('upgrade');
      else {
        ok('confirm');
        cmd.upgradeSelected();
      }
      return;
    case 'sell':
      if (!sel) return;
      if (!canSell(sel)) { deny('sell'); return; }
      ok();
      if (sel.level < 2 || confirmStep(`sell:${sel.towerId}`)) cmd.sellSelected();
      return;
    case 'targeting': {
      if (!sel || sel.targetingModes.length < 2) return;
      const i = sel.targetingModes.indexOf(sel.targeting);
      ok();
      cmd.setTargeting(sel.targetingModes[(i + 1) % sel.targetingModes.length]);
      return;
    }
    case 'callWave':
      if (!hud.wave.canCallEarly) {
        if (!hud.wave.inProgress) deny('call');
        return;
      }
      ok('confirm');
      cmd.callNextWave();
      return;
    case 'rewind':
      if (!hud.checkpointAvailable) return;
      ok();
      if (confirmStep('rewind')) cmd.rewindCheckpoint();
      return;
    case 'hearth':
      ok();
      cmd.focusHearth();
      return;
    case 'core': {
      if (!coreIsOut(hud.cores, a.index)) return;
      ok();
      cmd.focusCore(a.index);
      return;
    }
    case 'point':
      ok();
      cmd.focusPoint(a.x, a.z);
      return;
    case 'comms':
      focusComms();
      return;
    case 'talk':
      if (!hud.listening) cmd.talk(true);
      return;
    case 'fps':
      ok();
      cmd.updateSettings({ showFps: !state.settings.peek().showFps });
      return;
  }
}
