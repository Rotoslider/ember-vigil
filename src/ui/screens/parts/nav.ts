/** Keyboard / gamepad-style navigation for menu screens. */
import { useRef } from 'preact/hooks';
import { isTextTarget, useHotkey } from '../../lib';

type Dir = 'left' | 'right' | 'up' | 'down';
const FOCUSABLE = 'button:not(:disabled), [tabindex="0"], input, textarea';
/** Widgets that use the left/right arrows themselves. */
const OWN_X = new Set(['slider', 'radio', 'tab', 'radiogroup', 'tablist']);

const liveScreen = (): Element | null => document.querySelector('.ev-screen:not([data-phase="leave"])');
/**
 * Did the player put the focus where it is with the keyboard? `:focus-visible` cannot answer this: Chrome
 * turns it on for a mouse-focused button as soon as any key goes down.
 */
let byKeyboard = false;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { byKeyboard = false; }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Tab') byKeyboard = true; }, true);
}
const keyboardFocused = (): boolean => {
  const a = document.activeElement;
  return byKeyboard && a instanceof HTMLElement && a !== document.body && !!liveScreen()?.contains(a);
};

export function moveFocus(dir: Dir): boolean {
  const root = liveScreen();
  if (!root) return false;
  const all = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((e) => e.offsetParent !== null && e.getClientRects().length > 0);
  byKeyboard = true;
  const cur = root.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
  if (!cur || !all.includes(cur)) {
    const first = root.querySelector<HTMLElement>('[data-nav-first]') ?? all[0];
    first?.focus({ focusVisible: true } as FocusOptions);
    return !!first;
  }
  const a = cur.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best: HTMLElement | null = null;
  let bestD = Infinity;
  for (const e of all) {
    if (e === cur) continue;
    const r = e.getBoundingClientRect();
    const dx = r.left + r.width / 2 - ax;
    const dy = r.top + r.height / 2 - ay;
    const along = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
    if (along < 4) continue;
    // sideways distance between the boxes, zero when they overlap on the cross axis
    const across = dir === 'left' || dir === 'right'
      ? Math.max(0, Math.max(r.top, a.top) - Math.min(r.bottom, a.bottom)) : Math.max(0, Math.max(r.left, a.left) - Math.min(r.right, a.right));
    const d = along + across * 3 + Math.abs(dir === 'left' || dir === 'right' ? dy : dx) * 0.15;
    if (d < bestD) { bestD = d; best = e; }
  }
  if (!best) return false;
  best.focus({ focusVisible: true } as FocusOptions);
  best.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}

/** Arrow keys move the focus ring to the nearest control. Controls that use the arrows keep them. */
export function useSpatialNav(): void {
  const go = (dir: Dir) => (e: KeyboardEvent): boolean => {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (e.defaultPrevented || isTextTarget(t)) return false;
    const role = t?.getAttribute('role') ?? '';
    if ((dir === 'left' || dir === 'right') && OWN_X.has(role)) return false;
    return moveFocus(dir);
  };
  useHotkey('ArrowLeft', go('left'), { repeat: true });
  useHotkey('ArrowRight', go('right'), { repeat: true });
  useHotkey('ArrowUp', go('up'), { repeat: true });
  useHotkey('ArrowDown', go('down'), { repeat: true });
}

/** Enter does nothing on a screen this young (ms): it is the second tap of the press that led here. */
const PRIMARY_AFTER = 500;

/** Enter = primary action, unless the keyboard focus is on another control (then Enter activates that). */
export function usePrimaryKey(fn: () => void, enabled = true): void {
  const since = useRef(0);
  since.current ||= performance.now();
  useHotkey('Enter', () => {
    if (keyboardFocused()) return false;
    if (performance.now() - since.current > PRIMARY_AFTER) fn();
    return true;
  }, { enabled });
}
