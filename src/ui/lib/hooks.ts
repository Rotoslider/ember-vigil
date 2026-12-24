/** Shared hooks: hotkeys with modal scoping, rAF, presence (exit animations), measuring. */
import { createContext } from 'preact';
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

// ───────────────────────────────────────────────────────────── hotkeys
/**
 * Hotkey scope depth. A <Modal> provides depth+1 and marks itself active while open, so hotkeys
 * registered underneath (HUD, screen) are muted while a modal is up.
 */
export const HotkeyScopeContext = createContext(0);
const activeScopes: number[] = [];
const currentScope = (): number => (activeScopes.length ? Math.max(...activeScopes) : 0);

/** Mark a scope depth as the active one while mounted (used by Modal). */
export function useHotkeyScope(depth: number, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    activeScopes.push(depth);
    return () => {
      const i = activeScopes.indexOf(depth);
      if (i >= 0) activeScopes.splice(i, 1);
    };
  }, [depth, active]);
}

export interface HotkeyOptions {
  enabled?: boolean;
  /** Fire even while a text field has focus (default false; Escape/Enter-style keys may want it). */
  allowInInput?: boolean;
  /** Fire on auto-repeat (default false). */
  repeat?: boolean;
  /** Listen on keyup instead of keydown. */
  up?: boolean;
  /** Fire regardless of the modal scope. */
  global?: boolean;
}

interface Combo { key: string; ctrl: boolean; shift: boolean; alt: boolean }

function parseCombo(s: string): Combo {
  const parts = s.toLowerCase().split('+').map((p) => p.trim());
  const key = parts[parts.length - 1] || '+';
  return { key: normKey(key), ctrl: parts.includes('ctrl') || parts.includes('cmd'), shift: parts.includes('shift'), alt: parts.includes('alt') };
}
function normKey(k: string): string {
  switch (k) {
    case ' ': case 'spacebar': return 'space';
    case 'esc': return 'escape';
    case 'return': return 'enter';
    case 'del': return 'delete';
    case 'up': return 'arrowup';
    case 'down': return 'arrowdown';
    case 'left': return 'arrowleft';
    case 'right': return 'arrowright';
    default: return k;
  }
}
/** Key name of an event, layout-tolerant for letters/digits (uses `code` so Shift+1 is still "1"). */
export function eventKey(e: KeyboardEvent): string {
  const c = e.code;
  if (c.startsWith('Key') && c.length === 4) return c.slice(3).toLowerCase();
  if (c.startsWith('Digit') && c.length === 6) return c.slice(5);
  if (c.startsWith('Numpad') && c.length === 7 && c[6] >= '0' && c[6] <= '9') return c.slice(6);
  return normKey(e.key.toLowerCase());
}
export function isTextTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT';
}

/**
 * Bind a keyboard shortcut for the lifetime of the component.
 *   useHotkey('Escape', close);  useHotkey(['q', 'ArrowLeft'], prevTab);  useHotkey('shift+r', restart);
 * The handler may return `false` to let the event continue; otherwise it is preventDefault()ed.
 */
export function useHotkey(combo: string | readonly string[], handler: (e: KeyboardEvent) => void | boolean, opts: HotkeyOptions = {}): void {
  const depth = useContext(HotkeyScopeContext);
  const ref = useRef(handler);
  ref.current = handler;
  const { enabled = true, allowInInput = false, repeat = false, up = false, global = false } = opts;
  const key = typeof combo === 'string' ? combo : combo.join('|');
  useEffect(() => {
    if (!enabled) return;
    const combos = key.split('|').map(parseCombo);
    const on = (e: KeyboardEvent): void => {
      if (e.repeat && !repeat) return;
      if (!global && depth < currentScope()) return;
      if (!allowInInput && isTextTarget(e.target)) return;
      const k = eventKey(e);
      for (const c of combos) {
        if (c.key === k && c.ctrl === (e.ctrlKey || e.metaKey) && c.shift === e.shiftKey && c.alt === e.altKey) {
          if (ref.current(e) !== false) e.preventDefault();
          return;
        }
      }
    };
    const type = up ? 'keyup' : 'keydown';
    window.addEventListener(type, on);
    return () => window.removeEventListener(type, on);
  }, [key, enabled, allowInInput, repeat, up, global, depth]);
}

// ───────────────────────────────────────────────────────────── shared rAF ticker
type Tick = (dt: number, t: number) => void;
const ticks = new Set<Tick>();
let rafId = 0;
let last = 0;
function loop(now: number): void {
  const dt = Math.min(0.1, last ? (now - last) / 1000 : 0.016);
  last = now;
  for (const fn of ticks) fn(dt, now / 1000);
  rafId = ticks.size ? requestAnimationFrame(loop) : 0;
}
/** Subscribe to the single shared animation-frame loop. Returns unsubscribe. */
export function onFrame(fn: Tick): () => void {
  ticks.add(fn);
  if (!rafId) {
    last = 0;
    rafId = requestAnimationFrame(loop);
  }
  return () => {
    ticks.delete(fn);
  };
}
/** Run `fn(dt, t)` every frame while `active`. */
export function useFrame(fn: Tick, active = true): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => (active ? onFrame((dt, t) => ref.current(dt, t)) : undefined), [active]);
}

// ───────────────────────────────────────────────────────────── presence
export type PresenceState = 'enter' | 'open' | 'exit';
/**
 * Keeps something mounted while its exit animation plays.
 *   const p = usePresence(open, 220);  if (!p.mounted) return null;  <div data-state={p.state}>
 */
export function usePresence(open: boolean, exitMs = 220, enterMs = 0): { mounted: boolean; state: PresenceState } {
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<PresenceState>(open ? 'open' : 'exit');
  useEffect(() => {
    if (open) {
      setMounted(true);
      setState('enter');
      const t = setTimeout(() => setState('open'), Math.max(16, enterMs));
      return () => clearTimeout(t);
    }
    setState('exit');
    const t = setTimeout(() => setMounted(false), exitMs);
    return () => clearTimeout(t);
  }, [open, exitMs, enterMs]);
  return { mounted: mounted || open, state: open && state === 'exit' ? 'enter' : state };
}

export interface PresentItem<T> { item: T; key: string | number; leaving: boolean }
/**
 * List version: items removed from `items` stay for `exitMs` flagged `leaving` so they can animate out.
 * Order follows `items`, with leaving entries kept at their old position.
 */
export function usePresenceList<T>(items: readonly T[], keyOf: (item: T) => string | number, exitMs = 260): PresentItem<T>[] {
  const [, bump] = useState(0);
  const store = useRef<PresentItem<T>[]>([]);
  const timers = useRef(new Map<string | number, ReturnType<typeof setTimeout>>());
  const keys = new Set(items.map(keyOf));
  const next: PresentItem<T>[] = [];
  const prev = store.current;
  let pi = 0;
  const seen = new Set<string | number>();
  for (const item of items) {
    const k = keyOf(item);
    // carry over leaving entries that sat before this item
    while (pi < prev.length && prev[pi].key !== k) {
      const p = prev[pi++];
      if (!keys.has(p.key) && !seen.has(p.key)) {
        next.push({ ...p, leaving: true });
        seen.add(p.key);
      }
    }
    if (pi < prev.length && prev[pi].key === k) pi++;
    next.push({ item, key: k, leaving: false });
    seen.add(k);
  }
  for (; pi < prev.length; pi++) {
    const p = prev[pi];
    if (!keys.has(p.key) && !seen.has(p.key)) {
      next.push({ ...p, leaving: true });
      seen.add(p.key);
    }
  }
  store.current = next;
  useEffect(() => {
    for (const p of store.current) {
      if (p.leaving && !timers.current.has(p.key)) {
        timers.current.set(p.key, setTimeout(() => {
          timers.current.delete(p.key);
          store.current = store.current.filter((q) => q.key !== p.key || !q.leaving);
          bump((n) => n + 1);
        }, exitMs));
      } else if (!p.leaving && timers.current.has(p.key)) {
        clearTimeout(timers.current.get(p.key));
        timers.current.delete(p.key);
      }
    }
  });
  useEffect(() => () => {
    for (const t of timers.current.values()) clearTimeout(t);
    timers.current.clear();
  }, []);
  return next;
}

// ───────────────────────────────────────────────────────────── misc
let uid = 0;
/** Stable unique id for aria wiring. */
export function useUid(prefix = 'ev'): string {
  const ref = useRef<string>('');
  if (!ref.current) ref.current = `${prefix}-${++uid}`;
  return ref.current;
}

/** Calls `fn` when a pointerdown lands outside every given element. */
export function useOutsidePointer(els: () => (Element | null | undefined)[], fn: (e: PointerEvent) => void, active = true): void {
  const ref = useRef(fn);
  ref.current = fn;
  const elsRef = useRef(els);
  elsRef.current = els;
  useEffect(() => {
    if (!active) return;
    const on = (e: PointerEvent): void => {
      const t = e.target as Node | null;
      if (t && elsRef.current().some((el) => el && el.contains(t))) return;
      ref.current(e);
    };
    window.addEventListener('pointerdown', on, true);
    return () => window.removeEventListener('pointerdown', on, true);
  }, [active]);
}

/** Root font size in px (1rem) — the UI scale. Re-renders on resize. */
export function useRem(): number {
  const read = (): number => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const [rem, setRem] = useState(read);
  useLayoutEffect(() => {
    const on = (): void => setRem(read());
    on();
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return rem;
}
