/**
 * Player input on the canvas: hover, placement, selection, ability aiming — written into the view's
 * InteractionState — plus a fallback keyboard layer. The camera rig owns WASD/QE/RMB-drag/MMB/wheel.
 *
 * Keys: the HUD binds the in-mission hotkeys. This layer handles a key only when nobody consumed it
 * (checked after dispatch via defaultPrevented), except Escape, which it takes first while there is
 * something to cancel, so one press never both cancels and opens the pause menu.
 */
import * as THREE from 'three';
import type { EngineApi } from '../../core/engine';
import type { AbilityKind, TowerKind } from '../../core/types';
import type { InteractionState } from '../../view/types';
import type { MissionViewApi } from '../../view/types';
import type { World } from '../../world';
import type { Sim } from '../../sim';
import type { MissionCommands } from '../types';
import { ABILITY_HOTKEYS, TOWER_HOTKEYS } from './hud';
import { createPathCache, nearestPathDir } from './paths';

/** Pointer travel (px) that turns a right click into a camera drag. */
const CLICK_SLOP = 6;
/** World metres of drag before the player's direction replaces the path direction. */
const AIM_DRAG_MIN = 1.5;
/** Bit of the right button in `PointerEvent.buttons`. */
const RIGHT = 2;

export interface InputActions {
  /** Try to build; `keep` = stay in placement mode afterwards. Returns success. */
  place(kind: TowerKind, cx: number, cz: number, keep: boolean): boolean;
  fire(kind: AbilityKind, point: THREE.Vector3 | null, dir: { x: number; z: number } | null): void;
  select(towerId: number): void;
  /** Cancel placing / aiming / selection, whichever is active. Returns false when nothing was. */
  cancel(): boolean;
  commands: MissionCommands;
  /** False while menus cover the battle or it has ended. */
  active(): boolean;
}

export interface MissionInput {
  /** Refresh hover state from the last pointer position (the camera may have moved). */
  update(dt: number): void;
  /** Enemy under the pointer (0 = none): nothing is being placed or aimed, and the player can see it. */
  hoverEnemyId(): number;
  /** Forget cached checks (after build/sell/rewind). */
  invalidate(): void;
  dispose(): void;
}

const isTextTarget = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');

export function createMissionInput(engine: EngineApi, world: World, sim: Sim, view: MissionViewApi, act: InputActions): MissionInput {
  const canvas = engine.canvas;
  const ix: InteractionState = view.interaction;
  const paths = createPathCache(sim);
  const hoverCell = { cx: 0, cz: 0 };
  const hoverPoint = new THREE.Vector3();
  const pathDir = { x: 1, z: 0 };
  const dragDir = { x: 1, z: 0 };
  const pointer = { x: 0, y: 0, inside: false, moved: false };
  let rmb: { x: number; y: number; id: number } | null = null;
  /** Orbital-lance press: anchored strike point. */
  let aimDrag: { id: number; origin: THREE.Vector3 } | null = null;
  let painting = false;
  let checkKey = '';
  let checkAge = 0;
  let pickAge = 0;
  let cursor = '';
  let enemyId = 0;

  function setCursor(c: string): void {
    if (c !== cursor) canvas.style.cursor = cursor = c;
  }

  function ray(): THREE.Ray {
    const r = canvas.getBoundingClientRect();
    return engine.rayFromNdc(((pointer.x - r.left) / Math.max(1, r.width)) * 2 - 1, -(((pointer.y - r.top) / Math.max(1, r.height)) * 2 - 1));
  }

  function clearHover(): void {
    enemyId = 0;
    ix.hoverCell = null;
    ix.hoverPoint = null;
    ix.hoverTowerId = 0;
    ix.placeOk = false;
    ix.placeReason = null;
    if (!aimDrag) ix.aimDir = null;
  }

  function hover(dt: number): void {
    if (!pointer.inside || !act.active() || rmb) {
      if (!aimDrag) clearHover();
      setCursor('');
      return;
    }
    const r = ray();
    const hit = world.pickCell(r);
    if (aimDrag) {
      if (hit) {
        const dx = hit.point.x - aimDrag.origin.x, dz = hit.point.z - aimDrag.origin.z;
        const l = Math.hypot(dx, dz);
        if (l > AIM_DRAG_MIN) {
          dragDir.x = dx / l;
          dragDir.z = dz / l;
          ix.aimDir = dragDir;
        }
      }
      return;
    }
    if (hit) {
      hoverCell.cx = hit.cx;
      hoverCell.cz = hit.cz;
      hoverPoint.copy(hit.point);
      ix.hoverCell = hoverCell;
      ix.hoverPoint = hoverPoint;
    } else {
      ix.hoverCell = null;
      ix.hoverPoint = null;
    }
    ix.aimDir = ix.aiming === 'orbital_lance' && hit ? nearestPathDir(paths(), hit.point.x, hit.point.z, pathDir) : null;

    if (ix.placing) {
      ix.hoverTowerId = enemyId = 0;
      checkAge += dt;
      const key = hit ? `${ix.placing}:${hit.cx}:${hit.cz}:${sim.state.towers.length}` : '';
      // the check walks the flow field: redo it on change, otherwise a few times a second (flux, enemies move)
      if (key !== checkKey || checkAge > 0.15) {
        checkKey = key;
        checkAge = 0;
        const c = hit ? sim.canBuild(ix.placing, hit.cx, hit.cz) : null;
        ix.placeOk = c?.ok ?? false;
        ix.placeReason = c?.reason ?? null;
      }
      setCursor('crosshair');
    } else {
      ix.placeOk = false;
      ix.placeReason = null;
      if (ix.aiming) {
        ix.hoverTowerId = enemyId = 0;
        setCursor('crosshair');
      } else {
        pickAge += dt;
        if (pointer.moved || pickAge > 0.12) {
          pointer.moved = false;
          pickAge = 0;
          enemyId = view.ctx.query.enemies.pick(r);
          const e = enemyId ? sim.state.enemies.find((k) => k.id === enemyId) : undefined;
          if (!e || e.cloaked || e.burrowed || !e.visible) enemyId = 0; // no card for what the player cannot see
          ix.hoverTowerId = view.pickTower(r) || (hit ? sim.towerAt(hit.cx, hit.cz) : 0);
        }
        setCursor(ix.hoverTowerId ? 'pointer' : '');
      }
    }
  }

  function track(e: PointerEvent): void {
    if (e.clientX !== pointer.x || e.clientY !== pointer.y) pointer.moved = true;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.inside = true;
  }

  function onDown(e: PointerEvent): void {
    track(e);
    // clicking the battlefield takes focus away from the comms input
    if (document.activeElement instanceof HTMLElement && isTextTarget(document.activeElement)) document.activeElement.blur();
    if (e.button === 2) {
      rmb = { x: e.clientX, y: e.clientY, id: e.pointerId };
      return;
    }
    if (e.button !== 0 || !act.active()) return;
    rmb = null;
    hover(1);
    if (ix.placing) {
      if (!ix.hoverCell) return;
      painting = act.place(ix.placing, ix.hoverCell.cx, ix.hoverCell.cz, e.shiftKey) && e.shiftKey;
      invalidate();
    } else if (ix.aiming === 'orbital_lance' && ix.hoverPoint) {
      aimDrag = { id: e.pointerId, origin: ix.hoverPoint.clone() };
      try { canvas.setPointerCapture(e.pointerId); } catch { /* synthetic events */ }
    } else if (ix.aiming) {
      act.fire(ix.aiming, ix.hoverPoint, null);
    } else {
      act.select(ix.hoverTowerId);
    }
  }

  // With several buttons down, only the first press and the last release are pointerdown and pointerup: the rest arrive as moves.
  function onMove(e: PointerEvent): void {
    track(e);
    if (rmb && !(e.buttons & RIGHT)) rmb = null;
    if (aimDrag && e.buttons & RIGHT) {
      aimDrag = null;
      if (act.active()) act.cancel();
      return;
    }
    if (!painting) return;
    if (!(e.buttons & 1) || !e.shiftKey || !ix.placing) { painting = false; return; }
    // Shift-drag paints a wall: silently skip cells that refuse
    const hit = world.pickCell(ray());
    if (hit && sim.canBuild(ix.placing, hit.cx, hit.cz).ok) {
      act.place(ix.placing, hit.cx, hit.cz, true);
      invalidate();
    }
  }

  function onUp(e: PointerEvent): void {
    if (e.button === 2 && rmb && rmb.id === e.pointerId) {
      const click = Math.hypot(e.clientX - rmb.x, e.clientY - rmb.y) < CLICK_SLOP;
      rmb = null;
      if (click && act.active()) {
        aimDrag = null;
        act.cancel();
      }
      return;
    }
    if (!(e.buttons & RIGHT)) rmb = null;
    if (e.button !== 0) return;
    painting = false;
    if (aimDrag && aimDrag.id === e.pointerId) {
      track(e);
      hover(0); // the release point counts even if no frame ran since the last move
      const { origin } = aimDrag;
      const dir = ix.aimDir ? { x: ix.aimDir.x, z: ix.aimDir.z } : null;
      aimDrag = null;
      if (ix.aiming && act.active()) act.fire(ix.aiming, origin, dir);
    }
  }

  function onLeave(): void {
    if (aimDrag) return;
    pointer.inside = false;
    clearHover();
  }
  function onCancel(): void {
    aimDrag = null;
    rmb = null;
    painting = false;
  }

  function onEscape(e: KeyboardEvent): void {
    if (e.key !== 'Escape' || e.repeat || isTextTarget(e.target) || !act.active()) return;
    aimDrag = null;
    if (act.cancel()) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  function onKey(e: KeyboardEvent): void {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTextTarget(e.target)) return;
    // decide after every other listener ran: whatever the HUD handled is already defaultPrevented
    setTimeout(() => {
      if (!e.defaultPrevented) fallbackKey(e);
    }, 0);
  }

  function fallbackKey(e: KeyboardEvent): void {
    const c = act.commands;
    if (!act.active()) return;
    const key = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : e.code === 'Minus' ? '-' : e.code;
    for (const k in TOWER_HOTKEYS) if (TOWER_HOTKEYS[k as TowerKind] === key) { c.selectBuild(ix.placing === k ? null : (k as TowerKind)); return; }
    for (const k in ABILITY_HOTKEYS) if (ABILITY_HOTKEYS[k as AbilityKind] === key) { c.aimAbility(k as AbilityKind); return; }
    switch (key) {
      case 'Escape': c.setPauseMenu(true); break;
      case 'Space': c.togglePause(); break;
      case 'U': c.upgradeSelected(); break;
      case 'X': c.sellSelected(); break;
      case 'N': c.callNextWave(); break;
      case 'H': c.focusHearth(); break;
      case 'T': {
        const info = ix.selectedTowerId ? sim.towerStats(ix.selectedTowerId) : null;
        if (info) c.setTargeting(info.targetingModes[(info.targetingModes.indexOf(info.targeting) + 1) % info.targetingModes.length]);
        break;
      }
      default: break;
    }
  }

  function invalidate(): void {
    checkKey = '\0';
    pickAge = 1;
  }

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  window.addEventListener('blur', onCancel);
  window.addEventListener('keydown', onEscape, true);
  window.addEventListener('keydown', onKey);

  return {
    update: (dt) => {
      if (aimDrag && ix.aiming !== 'orbital_lance') aimDrag = null;
      hover(dt);
    },
    hoverEnemyId: () => enemyId,
    invalidate,
    dispose() {
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      window.removeEventListener('keydown', onEscape, true);
      window.removeEventListener('keydown', onKey);
      clearHover();
      setCursor('');
    },
  };
}
