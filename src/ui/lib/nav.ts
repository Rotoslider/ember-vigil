/** Navigation memory: which screen was showing before the current one (maintained by the router), and what put the focus and the pointer where they are. */
import { signal } from '@preact/signals';
import type { Screen } from '../../core/ui';

export const previousScreen = signal<Screen | null>(null);

/** Where "back" should lead from a screen that is reachable from both the title and a running mission. */
export const backTarget = (): Screen => (previousScreen.peek() === 'mission' ? 'mission' : 'title');

/**
 * Did the player put the focus where it is with the keyboard? `:focus-visible` cannot answer this: Chrome
 * turns it on for a mouse-focused button as soon as any key goes down.
 */
let byKeyboard = false;
export const markKeyboardFocus = (): void => { byKeyboard = true; };
export const focusByKeyboard = (): boolean => byKeyboard;
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => { byKeyboard = false; }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Tab') byKeyboard = true; }, true);
}

export interface Press { x: number; y: number; t: number }
/** Clicks closer together than this (ms) are one double click. */
const DOUBLE_MS = 500;
/** ... if they are also this close on the page (px). */
const DOUBLE_PX = 24;
/**
 * Is `now` the second half of a double click whose first half opened the screen it lands on? The new screen's main
 * button often sits under the same pixels, so that click would act on something the player has not seen yet.
 */
export const isStrayPress = (first: Press | null, openedAt: number, now: Press): boolean =>
  first !== null && openedAt >= first.t && now.t - first.t < DOUBLE_MS && Math.hypot(now.x - first.x, now.y - first.y) < DOUBLE_PX;
