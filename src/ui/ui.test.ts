import { afterEach, describe, expect, it } from 'vitest';
import { SCREENS } from './screens';
import { createMockBridge } from './dev/mockBridge';
import type { MockBridge } from './dev/mockBridge';
import { fmtCompact, fmtInt, fmtMark, fmtTime } from './lib/format';
import { placeFloating } from './lib/overlay';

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

describe('mock bridge', () => {
  let mock: MockBridge;
  const make = (o: Parameters<typeof createMockBridge>[0]): MockBridge['bridge'] => (mock = createMockBridge({ animate: false, ...o })).bridge;
  afterEach(() => mock.dispose());

  it('has data for every screen', () => {
    const { state } = make({ screen: 'mission' });
    for (const [k, s] of Object.entries(state)) if (k !== 'menuSpeaking') expect(s.value, k).not.toBeNull();
    expect(state.hud.value.buildMenu).toHaveLength(11);
    expect(Object.keys(SCREENS)).toHaveLength(12);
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
