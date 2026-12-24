/**
 * App shell: provides the bridge + overlay host, routes `bridge.state.screen` to a screen component
 * with a cross-fade, and mounts the global layers (toasts, display FX).
 *
 * Layering inside `.ev-root` (all pointer-transparent unless a component opts in):
 *   .ev-screen (router)  →  .ev-overlay-root (portals: modals, popovers, tooltips)  →  .ev-screenfx
 */
import { effect } from '@preact/signals';
import type { ComponentType, VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Screen, UiBridge } from '../core/ui';
import { BridgeContext } from './lib/bridge';
import { HotkeyScopeContext } from './lib/hooks';
import { cameFrom, isStrayPress, previousScreen, rememberScreen } from './lib/nav';
import type { Press } from './lib/nav';
import { OverlayContext } from './lib/overlay';
import { ScreenFx, Toaster, toast } from './components/Overlays';
import { Hud } from './hud/Hud';
import { SCREENS } from './screens';
import { setColorblind } from './theme';
import './app.css';

/** Keep in sync with `--t-screen` in theme/tokens.css. */
const T_SCREEN = 420;
/** Extra time the entering screen keeps its `enter` phase so glass can frost over. */
const T_FROST = 480;

const ROUTES: Record<Screen, ComponentType> = { ...SCREENS, mission: Hud };

interface Layer { id: number; screen: Screen; phase: 'enter' | 'idle' | 'leave' }

function ScreenRouter({ screen }: { screen: Screen }): VNode {
  const seq = useRef(1);
  const shown = useRef(screen);
  const [layers, setLayers] = useState<Layer[]>(() => [{ id: 0, screen, phase: 'enter' }]);
  const openedAt = useRef(-Infinity);
  // the second half of a double click belongs to the screen before
  useEffect(() => {
    let first: Press | null = null;
    let dropped = false;
    const on = (e: MouseEvent): void => {
      if (e.type === 'click') {
        if (e.detail === 0) return; // pressed with the keyboard
        const now = { x: e.clientX, y: e.clientY, t: performance.now() };
        dropped = isStrayPress(first, openedAt.current, now);
        if (!dropped) first = now;
      }
      if (!dropped) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('click', on, true);
    window.addEventListener('dblclick', on, true);
    return () => {
      window.removeEventListener('click', on, true);
      window.removeEventListener('dblclick', on, true);
    };
  }, []);
  useEffect(() => {
    if (shown.current !== screen) {
      previousScreen.value = rememberScreen(shown.current, screen);
      cameFrom.screen = shown.current;
      shown.current = screen;
      openedAt.current = performance.now();
    }
    setLayers((prev) => {
      const cur = prev[prev.length - 1];
      if (cur && cur.screen === screen && cur.phase !== 'leave') return prev;
      const id = seq.current++;
      // keep only the most recent screen as the leaving layer
      return [...(cur ? [{ ...cur, phase: 'leave' as const }] : []), { id, screen, phase: 'enter' as const }];
    });
    const t1 = setTimeout(() => setLayers((prev) => prev.filter((l) => l.phase !== 'leave')), T_SCREEN);
    const t2 = setTimeout(() => setLayers((prev) => prev.map((l) => (l.phase === 'enter' ? { ...l, phase: 'idle' as const } : l))), T_SCREEN + T_FROST);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [screen]);
  return (
    <>
      {layers.map((l) => {
        const C = ROUTES[l.screen];
        return (
          <div key={l.id} class="ev-screen" data-screen={l.screen} data-phase={l.phase} aria-hidden={l.phase === 'leave' || undefined}>
            {/* below every scope: a screen that is fading out no longer hears keys */}
            <HotkeyScopeContext.Provider value={l.phase === 'leave' ? -1 : 0}><C /></HotkeyScopeContext.Provider>
          </div>
        );
      })}
    </>
  );
}

/** An expansion takes minutes: tell the player when it is done, wherever in the menus they are. */
function useExpansionNotice({ state }: UiBridge): void {
  const status = state.expansion.value.status;
  const was = useRef(status);
  useEffect(() => {
    const before = was.current;
    was.current = status;
    if (before !== 'writing' || status === 'writing') return;
    if (state.screen.peek() === 'expansions') return; // the desk shows it
    if (status === 'failed') {
      toast('ATLAS could not finish the expansion', { level: 'warn', ms: 6000 });
      return;
    }
    const made = state.campaigns.peek().find((c) => c.origin === 'atlas'); // newest first
    toast(made ? `${made.name} is ready` : 'The expansion is ready', { level: 'good', title: 'ATLAS', ms: 6000 });
  }, [status]);
}

export interface AppProps {
  bridge: UiBridge;
  /** Display dressing (scanlines, grain, vignette). Default true. */
  fx?: boolean;
}

export function App({ bridge, fx = true }: AppProps): VNode {
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const screen = bridge.state.screen.value;
  useExpansionNotice(bridge);
  useLayoutEffect(() => {
    const stop = effect(() => setColorblind(bridge.state.settings.value.colorblind));
    return () => {
      stop();
      setColorblind(false);
    };
  }, [bridge]);
  return (
    <BridgeContext.Provider value={bridge}>
      <div class="ev-root ev-tone-cyan" data-screen={screen}>
        {overlay && (
          <OverlayContext.Provider value={overlay}>
            <ScreenRouter screen={screen} />
            <Toaster />
          </OverlayContext.Provider>
        )}
        <div class="ev-overlay-root" ref={setOverlay} />
        {fx && <ScreenFx />}
      </div>
    </BridgeContext.Provider>
  );
}
