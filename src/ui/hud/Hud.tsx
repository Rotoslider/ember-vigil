/**
 * In-mission HUD. Reads `bridge.state.hud`, calls `bridge.commands`; no other coupling.
 *
 *   ┌ wave tracker ──────── flux · cores · score ─────────── time controls ┐
 *   │ next wave             boss bar / alerts                 rewind       │
 *   │                                                                      │
 *   │                (the battlefield; clicks pass through)   tower panel  │
 *   │                                                         by its tower │
 *   └ comms + VESTA ──────── towers · abilities ───────────────────────────┘
 */
import type { VNode } from 'preact';
import { useEffect } from 'preact/hooks';
import { eventKey, focusByKeyboard, isTextTarget, useBridge } from '../lib';
import { BuildBar } from './BuildBar';
import { Comms } from './Comms';
import { HoverCard } from './Hover';
import { resolveKey, runAction } from './keys';
import { disarm, useHud, showTalkHint } from './local';
import { Alerts, DangerGlow, PauseMenu } from './Overlays';
import { Selection } from './Selection';
import { Controls, Resources } from './TopBar';
import { BossBar, NextWave, WaveTracker } from './Wave';
import './hud.css';

const onHudButton = (t: EventTarget | null): boolean => focusByKeyboard() && t instanceof HTMLElement && t.closest('.ev-hud button') !== null;

/**
 * One capture-phase listener owns every in-mission key. A handled key is stopped, so another window
 * listener (the canvas input layer) can never act on the same press.
 */
function useHudKeys(): void {
  const bridge = useBridge();
  useEffect(() => {
    let talking = false;
    const blocked = (): boolean => bridge.state.screen.peek() !== 'mission' || bridge.state.pauseMenu.peek() || document.querySelector('.ev-modal-layer:not([data-state="exit"])') != null;
    const down = (e: KeyboardEvent): void => {
      if (blocked() || isTextTarget(e.target)) return;
      const a = resolveKey(e, bridge.state.hud.peek());
      if (!a) return;
      if ((a.do === 'comms' || a.do === 'pause') && onHudButton(e.target)) {
        e.stopPropagation(); // Enter and Space press the button the player tabbed to
        if (e.repeat) e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (a.do === 'talk') {
        if (!bridge.state.ai.peek().stt) {
          bridge.commands.uiSound('error');
          showTalkHint();
          return;
        }
        talking = true;
      }
      runAction(bridge, a);
    };
    const release = (): void => {
      if (!talking) return;
      talking = false;
      bridge.commands.talk(false);
    };
    const up = (e: KeyboardEvent): void => {
      if (talking && eventKey(e) === 'v') release();
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', release);
    return () => {
      release();
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', release);
    };
  }, [bridge]);
}

/** A clicked button keeps focus, and would then swallow Space / Enter. Give the keyboard back to the game. */
function releaseFocus(e: MouseEvent): void {
  if (e.detail === 0) return; // activated from the keyboard
  const el = document.activeElement;
  if (el instanceof HTMLElement && !isTextTarget(el)) el.blur();
}

export function Hud(): VNode {
  useHudKeys();
  const selected = useHud((h) => h.selection?.towerId ?? null);
  useEffect(() => disarm, [selected]);
  return (
    <div class="ev-hud" onClick={releaseFocus}>
      <DangerGlow />
      <div class="ev-hud__top">
        <div class="ev-hud__tl" data-hud-block=""><WaveTracker /><NextWave /></div>
        <div class="ev-hud__tc" data-hud-block=""><Resources /><BossBar /><Alerts /></div>
        <div class="ev-hud__tr" data-hud-block=""><Controls /></div>
      </div>
      <div class="ev-hud__bottom">
        <Comms />
        <BuildBar />
      </div>
      <Selection />
      <HoverCard />
      <PauseMenu />
    </div>
  );
}
