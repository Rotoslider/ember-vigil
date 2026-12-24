/**
 * HUD-local state and helpers: fine-grained subscriptions to `state.hud`, two-step confirmations
 * (sell a Mk III, rewind), view preferences, and the "denied" nudge.
 */
import { signal, useComputed } from '@preact/signals';
import { useRef } from 'preact/hooks';
import type { HudState } from '../../core/ui';
import { useBridge } from '../lib';

/** Structural equality for the small plain-data slices of HudState. */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (!sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  return true;
}

/**
 * Subscribe to a derived slice of the HUD. The game replaces `hud` as a whole many times a second;
 * the component only re-renders when the slice's *content* changes.
 */
export function useHud<T>(select: (h: HudState) => T): T {
  const { state } = useBridge();
  const last = useRef<{ v: T } | null>(null);
  const c = useComputed(() => {
    const n = select(state.hud.value);
    if (last.current && sameData(last.current.v, n)) return last.current.v;
    last.current = { v: n };
    return n;
  });
  return c.value;
}

// ───────────────────────────────────────────────────────────── two-step confirmations
const CONFIRM_MS = 3200;
export type ArmedAction = `sell:${number}` | 'rewind';
/** The destructive action waiting for its second press, if any. */
export const armed = signal<ArmedAction | null>(null);
let armTimer: ReturnType<typeof setTimeout> | undefined;

export function disarm(): void {
  clearTimeout(armTimer);
  armed.value = null;
}
/** First call arms and returns false; a second call within the window returns true and disarms. */
export function confirmStep(id: ArmedAction): boolean {
  if (armed.peek() === id) {
    disarm();
    return true;
  }
  clearTimeout(armTimer);
  armed.value = id;
  armTimer = setTimeout(() => { armed.value = null; }, CONFIRM_MS);
  return false;
}

// ───────────────────────────────────────────────────────────── talking without a hearing service
const HINT_MS = 6000;
/** The player wants to talk and nobody can hear: the comms panel says why for a moment. */
export const talkHint = signal(false);
let hintTimer: ReturnType<typeof setTimeout> | undefined;
export function showTalkHint(): void {
  clearTimeout(hintTimer);
  talkHint.value = true;
  hintTimer = setTimeout(() => { talkHint.value = false; }, HINT_MS);
}

// ───────────────────────────────────────────────────────────── view preferences
/** Comms log expanded to its tall form. */
export const logOpen = signal(false);

// ───────────────────────────────────────────────────────────── DOM hooks
/** Shake the control tagged `data-hud="<id>"`: the visual half of a refused action. */
export function nudge(id: string): void {
  const el = document.querySelector<HTMLElement>(`[data-hud="${id}"]`);
  el?.animate(
    [{ translate: '0' }, { translate: '-0.25rem' }, { translate: '0.25rem' }, { translate: '-0.125rem' }, { translate: '0.0625rem' }, { translate: '0' }],
    { duration: 280, easing: 'ease-out' },
  );
}
export function focusComms(): void {
  document.querySelector<HTMLInputElement>('[data-hud="ask"] input')?.focus();
}
