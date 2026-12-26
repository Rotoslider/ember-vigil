import { describe, expect, it } from 'vitest';
import type { HudAlert } from '../../core/ui';
import { MAX_ALERTS_SHOWN, visibleAlerts } from './Overlays';

/** Alerts oldest first, as the HUD state holds them; `*` marks one with a time of its own (`held`). */
const list = (...levels: string[]): HudAlert[] => levels.map((l, id) => {
  const level = l.replace('*', '') as HudAlert['level'];
  return l.endsWith('*') ? { id, text: `alert ${id}`, level, held: true as const } : { id, text: `alert ${id}`, level };
});
const ids = (items: HudAlert[]): number[] => visibleAlerts(items).shown.map((a) => a.id);

describe('an alert with a time of its own on the screen', () => {
  it('is one of the two that are shown, however many newer ones arrive', () => {
    // the mission keeps it at the front of the list (game/mission/hud.ts), and the screen shows the newest two
    expect(MAX_ALERTS_SHOWN).toBe(2);
    expect(ids(list('warn*'))).toEqual([0]);
    expect(ids(list('warn*', 'info'))).toEqual([0, 1]);
    expect(ids(list('warn*', 'info', 'warn'))).toEqual([0, 2]);
    expect(ids(list('warn*', 'info', 'warn', 'good', 'info', 'info'))).toEqual([0, 5]);
    expect(visibleAlerts(list('warn*', 'info', 'warn', 'good')).more).toBe(2);
  });

  it('leaves the latest danger alert its place beside it', () => {
    expect(ids(list('warn*', 'danger', 'info'))).toEqual([0, 1]);
    expect(ids(list('warn*', 'danger', 'info', 'info'))).toEqual([0, 1]);
    expect(ids(list('warn*', 'danger', 'danger'))).toEqual([0, 2]);
    expect(ids(list('warn*', 'info', 'danger'))).toEqual([0, 2]);
  });

  it('changes nothing where there is none', () => {
    expect(ids(list('warn', 'info', 'warn', 'good'))).toEqual([2, 3]);
    expect(ids(list('danger', 'danger', 'warn', 'info'))).toEqual([1, 3]);
    expect(ids(list('danger', 'warn', 'danger'))).toEqual([1, 2]);
    expect(visibleAlerts([])).toEqual({ shown: [], more: 0 });
  });
});
