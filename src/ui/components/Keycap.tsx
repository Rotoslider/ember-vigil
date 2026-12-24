/**
 * Keycap — a keyboard / mouse hint.
 *   <Keycap k="Space" />  <Keycap k="LMB" />  <Keycap k="shift+R" />  <KeyHint k="Esc" label="Back" />
 */
import type { ComponentChildren, VNode } from 'preact';
import { cx } from '../lib/cx';
import './controls.css';

const LABELS: Record<string, string> = {
  escape: 'ESC', esc: 'ESC', enter: 'ENTER', return: 'ENTER', space: 'SPACE', ' ': 'SPACE', tab: 'TAB', shift: 'SHIFT', ctrl: 'CTRL',
  control: 'CTRL', alt: 'ALT', meta: 'CMD', cmd: 'CMD', backspace: 'BKSP', delete: 'DEL', arrowup: '↑', arrowdown: '↓', arrowleft: '←',
  arrowright: '→', up: '↑', down: '↓', left: '←', right: '→', pageup: 'PGUP', pagedown: 'PGDN', home: 'HOME', end: 'END',
};
const MOUSE = new Set(['lmb', 'rmb', 'mmb', 'wheel', 'mouse']);

function MouseGlyph({ which }: { which: string }): VNode {
  const hi = 'currentColor';
  return (
    <svg viewBox="0 0 12 16" width="0.75em" height="1em" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true">
      <path d="M1.2 6.2a4.8 4.8 0 0 1 9.6 0v3.6a4.8 4.8 0 0 1-9.6 0z" />
      <path d="M1.2 7h9.6M6 1.4V7" opacity="0.55" />
      {which === 'lmb' && <path d="M5.4 1.5A4.7 4.7 0 0 0 1.3 6.4h4.1z" fill={hi} stroke="none" />}
      {which === 'rmb' && <path d="M6.6 1.5a4.7 4.7 0 0 1 4.1 4.9H6.6z" fill={hi} stroke="none" />}
      {(which === 'mmb' || which === 'wheel') && <rect x="5" y="2.6" width="2" height="3.4" rx="1" fill={hi} stroke="none" />}
    </svg>
  );
}

export interface KeycapProps {
  /** Key name: "Q", "1", "Space", "Esc", "LMB", "RMB", "Wheel", or a combo "shift+R". */
  k: string;
  size?: 'sm' | 'md' | 'lg';
  /** Held / active look. */
  pressed?: boolean;
  class?: string;
}

export function Keycap({ k, size = 'md', pressed, class: cls }: KeycapProps): VNode {
  const parts = k.split('+').map((s) => s.trim()).filter(Boolean);
  if (parts.length > 1) {
    return (
      <span class={cx('ev-keycombo', cls)}>
        {parts.map((p, i) => (
          <>
            {i > 0 && <span class="ev-keycombo__plus">+</span>}
            <Keycap k={p} size={size} pressed={pressed} />
          </>
        ))}
      </span>
    );
  }
  const id = k.toLowerCase();
  const mouse = MOUSE.has(id);
  const label = LABELS[id] ?? k.toUpperCase();
  return (
    <kbd class={cx('ev-keycap', `ev-keycap--${size}`, label.length > 1 && !mouse && 'ev-keycap--wide', pressed && 'is-pressed', cls)}>
      {mouse ? <MouseGlyph which={id} /> : label}
    </kbd>
  );
}

/** Keycap + caption, for footer hint bars: `<KeyHint k="Esc" label="Back" />`. */
export function KeyHint({ k, label, onClick }: { k: string; label: ComponentChildren; onClick?: () => void }): VNode {
  return (
    <span class={cx('ev-keyhint', onClick && 'ev-keyhint--action ev-hit')} onClick={onClick}>
      <Keycap k={k} size="sm" />
      <span class="ev-keyhint__label">{label}</span>
    </span>
  );
}
