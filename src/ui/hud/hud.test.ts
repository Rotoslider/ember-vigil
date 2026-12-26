import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockBridge } from '../dev/mockBridge';
import type { MockBridge } from '../dev/mockBridge';
import type { HudState } from '../../core/ui';
import { featuredLine } from './Comms';
import { enemyIntel, towerIntel } from './intel';
import { canSell, coreIsOut, corePips, resolveKey, runAction, speedChoices, stepSpeed, upgradeState, upgradeWords, urgentCore } from './keys';
import type { HudAction, KeyLike } from './keys';
import { armed, disarm, sameData } from './local';
import { alertAction, isCoreAlert, quitText, visibleAlerts } from './Overlays';
import { overlapArea, placePanel } from './place';
import { waveWindow } from './Wave';

const key = (code: string, k: string, mods: Partial<KeyLike> = {}): KeyLike => ({ code, key: k, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, ...mods });

let mock: MockBridge;
const setup = (variant?: string, patch: Partial<HudState> = {}): MockBridge['bridge'] => {
  mock = createMockBridge({ screen: 'mission', animate: false, variant });
  mock.bridge.state.hud.value = { ...mock.bridge.state.hud.value, ...patch };
  return mock.bridge;
};
const sent = (): string[] => mock.calls.map((c) => c.cmd).filter((c) => c !== 'uiSound');
const act = (a: HudAction): void => runAction(mock.bridge, a);
afterEach(() => {
  mock?.dispose();
  disarm();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
/** Refusals shake a DOM node; there is no DOM here. */
const noDom = (): void => { vi.stubGlobal('document', { querySelector: () => null }); };

describe('resolveKey', () => {
  it('maps towers, abilities and fixed keys', () => {
    const hud = setup().state.hud.value;
    expect(resolveKey(key('Digit1', '1'), hud)).toEqual({ do: 'build', kind: 'sentry' });
    expect(resolveKey(key('Digit0', '0'), hud)).toEqual({ do: 'build', kind: 'beacon' });
    expect(resolveKey(key('Minus', '-'), hud)).toEqual({ do: 'build', kind: 'dronebay' });
    expect(resolveKey(key('KeyZ', 'z'), hud)).toEqual({ do: 'ability', kind: 'orbital_lance' });
    expect(resolveKey(key('KeyT', 't'), hud)).toEqual({ do: 'targeting' });
    expect(resolveKey(key('NumpadEnter', 'Enter'), hud)).toEqual({ do: 'comms' });
    expect(resolveKey(key('Delete', 'Delete'), hud)).toEqual({ do: 'sell' }); // asks twice for a Mk III, like X
  });
  it('slows down with shift+minus, numpad minus or [, and with plain minus when no tower uses it', () => {
    const hud = setup().state.hud.value;
    const slower = { do: 'speed', dir: -1 };
    expect(resolveKey(key('Minus', '_', { shiftKey: true }), hud)).toEqual(slower);
    expect(resolveKey(key('NumpadSubtract', '-'), hud)).toEqual(slower);
    expect(resolveKey(key('BracketLeft', '['), hud)).toEqual(slower);
    expect(resolveKey(key('Minus', '-'), { ...hud, buildMenu: hud.buildMenu.slice(0, 5) })).toEqual(slower);
    expect(resolveKey(key('Equal', '+', { shiftKey: true }), hud)).toEqual({ do: 'speed', dir: 1 });
  });
  it('leaves camera keys and browser shortcuts alone', () => {
    const hud = setup().state.hud.value;
    for (const c of ['W', 'A', 'S', 'D', 'Q', 'E']) expect(resolveKey(key(`Key${c}`, c.toLowerCase()), hud)).toBeNull();
    expect(resolveKey(key('KeyR', 'r', { ctrlKey: true }), hud)).toBeNull();
  });
});

describe('cores', () => {
  const c = { total: 6, home: 2, loose: 1, carried: 2, lost: 1 };
  it('shows home, loose, carried, lost and never fewer pips than the total', () => {
    expect(corePips(c)).toEqual(['home', 'home', 'loose', 'carried', 'carried', 'lost']);
    expect(corePips({ total: 3, home: 1, loose: 0, carried: 0, lost: 0 })).toEqual(['home', 'lost', 'lost']);
  });
  it('focuses only cores that are out, the carried ones first', () => {
    expect([0, 1, 2, 3, 4, 5, 6].filter((i) => coreIsOut(c, i))).toEqual([2, 3, 4]);
    expect(corePips(c)[urgentCore(c)]).toBe('carried');
    expect(urgentCore({ ...c, carried: 0 })).toBe(2);
    expect(urgentCore({ total: 6, home: 6, loose: 0, carried: 0, lost: 0 })).toBe(-1);
  });
  it('recognises alerts about cores', () => {
    for (const t of ['Core taken', 'Core lost, 3 left', 'The last core is lost']) expect(isCoreAlert(t)).toBe(true);
    for (const t of ['Wave 3 cleared', 'Recall Pulse recharging: 4 s']) expect(isCoreAlert(t)).toBe(false);
  });
  it('an alert leads where its focus says; the text only decides without one', () => {
    const none = { total: 6, home: 5, loose: 0, carried: 0, lost: 1 };
    expect(alertAction({ id: 1, text: 'The Seraph has entered the field', level: 'danger', focus: { x: 4, z: 9 } }, none)).toEqual({ do: 'point', x: 4, z: 9 });
    expect(alertAction({ id: 1, text: 'Taken', level: 'warn', focus: 'core' }, c)).toEqual({ do: 'core', index: 3 });
    expect(alertAction({ id: 1, text: 'Taken', level: 'warn', focus: 'core' }, none)).toBeNull();
    expect(alertAction({ id: 1, text: 'Core taken', level: 'warn' }, c)).toEqual({ do: 'core', index: 3 });
    expect(alertAction({ id: 1, text: 'Core returned', level: 'good' }, c)).toBeNull();
    expect(alertAction({ id: 1, text: 'Not enough flux', level: 'warn' }, c)).toBeNull();
  });
});

describe('alert stack', () => {
  const list = (...levels: ('info' | 'warn' | 'danger' | 'good')[]): { id: number; text: string; level: 'info' | 'warn' | 'danger' | 'good' }[] => levels.map((level, id) => ({ id, text: `${id}`, level }));
  it('shows the two newest and counts the rest', () => {
    const v = visibleAlerts(list('warn', 'info', 'warn', 'good'));
    expect(v.shown.map((a) => a.id)).toEqual([2, 3]);
    expect(v.more).toBe(2);
    expect(visibleAlerts([])).toEqual({ shown: [], more: 0 });
    expect(visibleAlerts(list('info')).more).toBe(0);
  });
  it('never lets lesser alerts push out the latest danger', () => {
    expect(visibleAlerts(list('danger', 'danger', 'warn', 'info')).shown.map((a) => a.id)).toEqual([1, 3]);
    expect(visibleAlerts(list('danger', 'warn', 'danger')).shown.map((a) => a.id)).toEqual([1, 2]);
  });
});

describe('abandoning', () => {
  it('says that an endless run keeps its score once a wave is cleared', () => {
    const kept = (index: number, total: number, inProgress: boolean): boolean => /kept/.test(quitText({ index, total, inProgress }));
    expect(kept(3, 0, true)).toBe(true);
    expect(kept(1, 0, false)).toBe(true); // between the first wave and the second
    expect(kept(1, 0, true)).toBe(false); // nothing cleared yet
    expect(kept(5, 12, true)).toBe(false);
  });
});

describe('intel', () => {
  it('prefers what the bridge says and falls back to base data', () => {
    const live = towerIntel({ kind: 'sentry', description: 'Tuned', stats: [{ label: 'Range', value: '18 m' }, { label: 'Type', value: 'Kinetic' }] });
    expect(live.description).toBe('Tuned');
    expect(live.stats).toEqual([{ icon: 'range', label: 'Range', value: '18 m' }]);
    expect(towerIntel({ kind: 'sentry' }).stats.length).toBeGreaterThan(1);
    expect(towerIntel({ kind: 'sentry', stats: [] }).stats.length).toBeGreaterThan(1);
    expect(enemyIntel({ kind: 'husk', name: 'Gilded Husk' }).name).toBe('Gilded Husk');
    expect(enemyIntel({ kind: 'husk' }).description).not.toBe('');
  });
});

describe('runAction', () => {
  it('Esc cancels placement, then deselects, then opens the pause menu', () => {
    const b = setup('build');
    act({ do: 'cancel' });
    expect(b.state.hud.value.placing).toBeNull();
    expect(b.state.pauseMenu.value).toBe(false);
    act({ do: 'cancel' });
    expect(b.state.pauseMenu.value).toBe(true);
    const c = setup();
    act({ do: 'cancel' });
    expect(c.state.hud.value.selection).toBeNull();
    expect(c.state.pauseMenu.value).toBe(false);
  });
  it('sells Mk II at once but asks twice for Mk III, and forgets the question after a while', () => {
    vi.useFakeTimers();
    setup();
    act({ do: 'sell' });
    expect(sent()).toEqual(['sellSelected']);
    const b = setup();
    b.state.hud.value = { ...b.state.hud.value, selection: { ...b.state.hud.value.selection!, level: 2 } };
    act({ do: 'sell' });
    vi.advanceTimersByTime(5000);
    act({ do: 'sell' });
    expect(sent()).toEqual([]);
    act({ do: 'sell' });
    expect(sent()).toEqual(['sellSelected']);
  });
  it('refuses what is locked, unaffordable or cooling down', () => {
    noDom();
    const b = setup('early');
    b.state.hud.value = { ...b.state.hud.value, buildMenu: b.state.hud.value.buildMenu.map((o) => ({ ...o, affordable: o.cost <= 60 })) };
    act({ do: 'build', kind: 'rail' });
    act({ do: 'build', kind: 'dronebay' });
    act({ do: 'ability', kind: 'orbital_lance' });
    expect(sent()).toEqual([]);
    act({ do: 'build', kind: 'sentry' });
    expect(b.state.hud.value.placing).toBe('sentry');
    act({ do: 'build', kind: 'sentry' });
    expect(b.state.hud.value.placing).toBeNull();
  });
  it('does not offer a sale where towers cannot be sold', () => {
    noDom();
    const sel = setup().state.hud.value.selection!;
    expect(canSell(sel)).toBe(true);
    setup(undefined, { selection: { ...sel, level: 2, sellValue: 0 } });
    act({ do: 'sell' });
    act({ do: 'sell' });
    expect(sent()).toEqual([]);
    expect(armed.value).toBeNull();
  });
  it('cycles targeting and wraps', () => {
    const b = setup();
    for (let i = 0; i < 6; i++) act({ do: 'targeting' });
    expect(b.state.hud.value.selection?.targeting).toBe('first');
  });
  it('rewinds only on the second press', () => {
    setup();
    act({ do: 'rewind' });
    expect(sent()).toEqual([]);
    act({ do: 'rewind' });
    expect(sent()).toEqual(['rewindCheckpoint']);
  });
});

describe('helpers', () => {
  it('explains why an upgrade is unavailable', () => {
    expect(upgradeState({ upgradeCost: 100, canUpgrade: false, busy: null }, 40).reason).toBe('Need 60 more flux');
    expect(upgradeState({ upgradeCost: null, canUpgrade: false, busy: null }, 40).ok).toBe(false);
    expect(upgradeState({ upgradeCost: 100, canUpgrade: true, busy: null }, 100)).toEqual({ ok: true, reason: null });
  });
  it('does not call a tower finished while its next mark is being fitted', () => {
    expect(upgradeState({ upgradeCost: null, canUpgrade: false, busy: 'upgrading' }, 400).reason).toBe('Upgrade in progress');
    expect(upgradeState({ upgradeCost: null, canUpgrade: false, busy: null }, 400).reason).toBe('Maximum mark reached');
    const words = (level: number, upgradeCost: number | null, busy: 'building' | 'upgrading' | null, flux = 400) => upgradeWords({ level, upgradeCost, canUpgrade: !busy && upgradeCost != null, busy }, flux);
    expect(words(0, null, 'upgrading')).toEqual({ plate: 'Fitting Mk II', note: 'Upgrade in progress' });
    expect(words(1, null, 'upgrading')).toEqual({ plate: 'Fitting Mk III', note: 'Upgrade in progress' });
    expect(words(2, null, null)).toEqual({ plate: 'Maximum mark', note: 'No further upgrades' });
    expect(words(0, 100, 'building')).toEqual({ plate: null, note: 'Still under construction' });
    expect(words(1, 100, null)).toEqual({ plate: null, note: 'Next: Mk III' });
    expect(words(1, 100, null, 40)).toEqual({ plate: null, note: 'Need 60 more flux' });
  });
  it('lets a jammed tower be upgraded, as the sim does', () => {
    expect(upgradeState({ upgradeCost: 100, canUpgrade: true, busy: 'jammed' }, 100)).toEqual({ ok: true, reason: null });
    expect(upgradeState({ upgradeCost: 100, canUpgrade: false, busy: 'jammed' }, 40).reason).toBe('Need 60 more flux');
  });
  it('steps speed within 1/2/4', () => {
    expect([stepSpeed(1, 1), stepSpeed(2, 1), stepSpeed(4, 1), stepSpeed(1, -1)]).toEqual([2, 4, 4, 1]);
    // started with speed=8: it is on offer while it is on, and only then
    expect([speedChoices(4), speedChoices(8)]).toEqual([[1, 2, 4], [1, 2, 4, 8]]);
    expect([stepSpeed(8, 1), stepSpeed(8, -1)]).toEqual([8, 4]);
  });
  it('compares slices structurally', () => {
    expect(sameData({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBe(true);
    expect(sameData({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });
  it('features the newest voiced line, never the player or system', () => {
    expect(featuredLine(setup().state.hud.value.comms)?.id).toBe(7);
    expect(featuredLine([])).toBeNull();
    const log = [{ id: 1, speaker: 'rook', text: 'a', kind: 'line', time: 0 }, { id: 2, speaker: 'vesta', text: 'b', kind: 'line', time: 0 }] as const;
    expect(featuredLine(log, 1)?.id).toBe(1); // on the air
    expect(featuredLine(log, 99)?.id).toBe(2); // gone from the log
  });
  it('windows long and endless wave strips around the current wave', () => {
    expect(waveWindow(3, 15)).toEqual({ from: 1, to: 15 });
    const w = waveWindow(34, 0);
    expect(w.from).toBeLessThanOrEqual(34);
    expect(w.to).toBeGreaterThan(34);
    expect(waveWindow(40, 40).to).toBe(40);
  });
});

describe('placePanel', () => {
  const bounds = { x: 24, y: 100, w: 1872, h: 960 };
  const comms = { x: 24, y: 736, w: 408, h: 320 };
  const bar = { x: 458, y: 958, w: 1028, h: 122 };
  it('stays on screen and clear of the tower and other blocks for any tower position', () => {
    for (let x = 0; x <= 1920; x += 60) for (let y = 100; y <= 940; y += 60) {
      const p = placePanel({ anchor: { x, y }, w: 344, h: 390, bounds, gap: 80, obstacles: [comms, bar] });
      const box = { x: p.x, y: p.y, w: 344, h: 390 };
      expect(p.x >= bounds.x && p.x + 344 <= bounds.x + bounds.w && p.y >= bounds.y && p.y + 390 <= bounds.y + bounds.h).toBe(true);
      expect(overlapArea(box, comms) + overlapArea(box, bar), `${x},${y}`).toBe(0);
      expect(x > p.x && x < p.x + 344 && y > p.y && y < p.y + 390, `${x},${y}`).toBe(false);
    }
  });
  it('opens away from the middle of the screen', () => {
    const at = (x: number) => placePanel({ anchor: { x, y: 500 }, w: 344, h: 390, bounds, gap: 80, obstacles: [comms, bar] }).side;
    expect([at(740), at(1250), at(200), at(1800)]).toEqual(['left', 'right', 'right', 'left']);
  });
  it('keeps its side when both would do', () => {
    const at = (side: 'left' | 'right') => placePanel({ anchor: { x: 960, y: 500 }, w: 344, h: 390, bounds, gap: 80, obstacles: [], side }).side;
    expect([at('left'), at('right')]).toEqual(['left', 'right']);
  });
});
