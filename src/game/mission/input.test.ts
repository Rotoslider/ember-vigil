import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { EngineApi } from '../../core/engine';
import type { Sim } from '../../sim';
import type { MissionViewApi } from '../../view/types';
import type { World } from '../../world';
import type { MissionCommands } from '../types';
import { createMissionInput } from './input';
import type { InputActions, MissionInput } from './input';

const LEFT = 1, RIGHT = 2;

/** The canvas input on a flat field: pixel = metre = cell. */
function setup() {
  const canvas = Object.assign(new EventTarget(), { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }), setPointerCapture() {} });
  const at = { x: 0, y: 0 };
  const ix = { placing: null, aiming: null, hoverCell: null, hoverPoint: null, aimDir: null, placeOk: false, placeReason: null, hoverTowerId: 0, selectedTowerId: 0 } as unknown as MissionViewApi['interaction'];
  const fired: unknown[] = [];
  const sold = vi.fn();
  const act: InputActions = {
    place: () => true, fire: (kind) => { fired.push(kind); ix.aiming = null; }, select() {},
    cancel() { const was = !!(ix.placing || ix.aiming); ix.placing = ix.aiming = null; return was; },
    commands: { sellSelected: sold } as unknown as MissionCommands, active: () => true,
  };
  const input: MissionInput = createMissionInput(
    { canvas, rayFromNdc: () => new THREE.Ray() } as unknown as EngineApi,
    { pickCell: () => ({ cx: at.x, cz: at.y, point: new THREE.Vector3(at.x, 0, at.y) }) } as unknown as World,
    { state: { towers: [], enemies: [] }, canBuild: () => ({ ok: true, reason: null }), towerAt: () => 0, previewPath: () => [], grid: {} } as unknown as Sim,
    { interaction: ix, pickTower: () => 0, ctx: { query: { enemies: { pick: () => 0 } } } } as unknown as MissionViewApi, act,
  );
  /** As browsers send it: only the first button down and the last one up are pointerdown and pointerup, the rest are moves. */
  const pointer = (type: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number, button: number, buttons: number): void => {
    at.x = x; at.y = y;
    (type === 'pointerup' ? window : canvas).dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, button, buttons, pointerId: 1, shiftKey: false }));
  };
  return { ix, fired, sold, input, pointer };
}

beforeEach(() => {
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('HTMLElement', class {});
  vi.stubGlobal('document', { activeElement: null });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

vi.mock('./paths', () => ({ createPathCache: () => () => [], nearestPathDir: () => ({ x: 1, z: 0 }) }));

describe('mouse buttons pressed together', () => {
  it('a right click calls off an Orbital Lance that is being dragged out', () => {
    const { ix, fired, pointer } = setup();
    ix.aiming = 'orbital_lance';
    pointer('pointerdown', 10, 10, 0, LEFT);
    pointer('pointermove', 20, 10, -1, LEFT);
    expect(ix.aiming).toBe('orbital_lance');
    pointer('pointermove', 20, 10, 2, LEFT | RIGHT);
    expect(ix.aiming).toBeNull();
    pointer('pointermove', 20, 10, 2, LEFT);
    pointer('pointerup', 20, 10, 0, 0);
    expect(fired).toEqual([]);
  });
  it('a plain drag still fires', () => {
    const { ix, fired, pointer } = setup();
    ix.aiming = 'orbital_lance';
    pointer('pointerdown', 10, 10, 0, LEFT);
    pointer('pointermove', 20, 10, -1, LEFT);
    pointer('pointerup', 20, 10, 0, 0);
    expect(fired).toEqual(['orbital_lance']);
  });
  it('hovering goes on after a right drag that ended with the left button', () => {
    for (const between of [true, false]) {
      const { ix, input, pointer } = setup();
      ix.placing = 'sentry';
      pointer('pointerdown', 10, 10, 2, RIGHT);
      pointer('pointermove', 30, 10, -1, RIGHT);
      input.update(0.016);
      expect(ix.hoverCell).toBeNull(); // the camera is turning
      pointer('pointermove', 30, 10, 0, LEFT | RIGHT);
      if (between) pointer('pointermove', 30, 10, 2, LEFT);
      pointer('pointerup', 30, 10, 0, 0);
      input.update(0.016);
      expect(ix.hoverCell).toEqual({ cx: 30, cz: 10 });
      expect(ix.placing).toBe('sentry');
      input.dispose();
    }
  });
  it('a right click cancels, a right drag does not', () => {
    const { ix, pointer } = setup();
    ix.placing = 'sentry';
    pointer('pointerdown', 10, 10, 2, RIGHT);
    pointer('pointermove', 60, 10, -1, RIGHT);
    pointer('pointerup', 60, 10, 2, 0);
    expect(ix.placing).toBe('sentry');
    pointer('pointerdown', 10, 10, 2, RIGHT);
    pointer('pointerup', 11, 10, 2, 0);
    expect(ix.placing).toBeNull();
  });
});

describe('fallback keys', () => {
  it('leave selling with Delete to the HUD, which asks twice for a Mk III', () => {
    vi.useFakeTimers();
    const { sold } = setup();
    window.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Delete', code: 'Delete' }));
    vi.runAllTimers();
    expect(sold).not.toHaveBeenCalled();
  });
});
