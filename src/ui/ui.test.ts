import { afterEach, describe, expect, it } from 'vitest';
import { SCREENS } from './screens';
import { createMockBridge } from './dev/mockBridge';
import type { MockBridge } from './dev/mockBridge';
import { fmtCompact, fmtInt, fmtMark, fmtTime } from './lib/format';
import { backTarget, isStrayPress, previousScreen, rememberScreen } from './lib/nav';
import { placeFloating } from './lib/overlay';
import { nextStop } from './components/Overlays';

const rect = (x: number, y: number, width: number, height: number): DOMRect =>
  ({ x, y, width, height, left: x, top: y, right: x + width, bottom: y + height, toJSON: () => ({}) });
const VIEW = rect(0, 0, 1000, 600);

describe('format', () => {
  it('formats numbers and times', () => {
    expect(fmtInt(1234567)).toBe('1,234,567');
    expect(fmtCompact(12480)).toBe('12.5K');
    expect(fmtTime(3872)).toBe('1:04:32');
    expect(fmtMark(2)).toBe('Mk III');
  });
});

describe('placeFloating', () => {
  it('centres above, flips at the edge and clamps inside the bounds', () => {
    expect(placeFloating(rect(400, 300, 100, 40), 200, 80, 'top', 10, VIEW)).toEqual({ x: 350, y: 210, placement: 'top' });
    expect(placeFloating(rect(400, 20, 100, 40), 200, 80, 'top', 10, VIEW).placement).toBe('bottom');
    expect(placeFloating(rect(980, 300, 20, 20), 200, 80, 'top', 10, VIEW).x).toBe(792);
  });
});

describe('a double click that changes the screen', () => {
  const first = { x: 1700, y: 1020, t: 1000 };
  it('is dropped on the new screen', () => {
    for (const gap of [90, 150, 250]) expect(isStrayPress(first, 1002, { ...first, x: 1702, t: 1000 + gap })).toBe(true);
  });
  it('leaves every other click alone', () => {
    expect(isStrayPress(null, 1002, first)).toBe(false);
    expect(isStrayPress(first, 1002, { ...first, t: 1600 })).toBe(false); // on purpose
    expect(isStrayPress(first, 1002, { ...first, x: 400, t: 1200 })).toBe(false); // on something else
    expect(isStrayPress(first, 500, { ...first, t: 1200 })).toBe(false); // the first click did not change the screen
  });
});

describe('the way back', () => {
  it('leads out of Settings to where it was opened from, also after a visit to AI services', () => {
    const go = (from: Parameters<typeof rememberScreen>[0], to: Parameters<typeof rememberScreen>[1]): void => { previousScreen.value = rememberScreen(from, to); };
    go('mission', 'settings');
    go('settings', 'services');
    go('services', 'settings');
    expect(backTarget()).toBe('mission');
    go('settings', 'title');
    go('title', 'settings');
    expect(backTarget()).toBe('title');
  });
});

describe('Tab in a dialog', () => {
  it('goes round its controls, from the dialog itself too', () => {
    expect([nextStop(3, -1, false), nextStop(3, 0, false), nextStop(3, 2, false)]).toEqual([0, 1, 0]);
    expect([nextStop(3, -1, true), nextStop(3, 0, true), nextStop(3, 2, true)]).toEqual([2, 2, 1]);
  });
});

describe('mock bridge', () => {
  let mock: MockBridge;
  const make = (o: Parameters<typeof createMockBridge>[0]): MockBridge['bridge'] => (mock = createMockBridge({ animate: false, ...o })).bridge;
  afterEach(() => mock.dispose());

  it('has data for every screen', () => {
    const { state } = make({ screen: 'mission' });
    for (const [k, s] of Object.entries(state)) if (k !== 'menuSpeaking') expect(s.value, k).not.toBeNull();
    expect(state.hud.value.buildMenu).toHaveLength(11);
    expect(Object.keys(SCREENS)).toHaveLength(13);
  });
  it('spends flux on upgrades and refuses when poor', () => {
    const { state, commands } = make({ screen: 'mission' });
    const before = state.hud.value.flux;
    const cost = state.hud.value.selection?.upgradeCost ?? 0;
    commands.upgradeSelected();
    expect(state.hud.value.flux).toBe(before - cost);
    expect(state.hud.value.selection?.busy).toBe('upgrading');
    state.hud.value = { ...state.hud.value, flux: 0, selection: { ...state.hud.value.selection!, busy: null, progress: 0 } };
    commands.upgradeSelected();
    expect(state.hud.value.flux).toBe(0);
  });
  it('navigates and patches settings', () => {
    const { state, commands } = make({ screen: 'title' });
    commands.openBriefing('c1m1', 'veteran');
    expect(state.screen.value).toBe('briefing');
    expect(state.briefing.value?.mission.id).toBe('c1m1');
    commands.updateSettings({ volumeMusic: 0.1 });
    expect(state.settings.value.volumeMusic).toBe(0.1);
  });
  it('the Warden never becomes the speaking character', () => {
    const { state } = make({ screen: 'mission' });
    mock.say('warden', 'Hold the north.', 'player');
    expect(state.hud.value.speaking).not.toBe('warden');
  });
});
