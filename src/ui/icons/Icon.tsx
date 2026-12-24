/**
 * VIGIL OS icon set — base <Svg> wrapper and the general-purpose glyphs.
 * All icons draw on a 24×24 grid in `currentColor` and size to `1em` by default, so the parent's
 * font-size and colour drive them:  <Icon name="flux" />   <Icon name="pause" size={1.5} />  (size = rem)
 */
import type { ComponentChildren, CSSProperties, VNode } from 'preact';
import { cx } from '../lib/cx';
import './icons.css';

export interface IconProps {
  /** Number = rem, string = any CSS length. Default `1em` (follows font-size). */
  size?: number | string;
  class?: string;
  style?: CSSProperties;
  /** Accessible title; omitted → decorative (aria-hidden). */
  title?: string;
}

export function Svg(p: IconProps & { children: ComponentChildren; viewBox?: string }): VNode {
  const s = p.size == null ? '1em' : typeof p.size === 'number' ? `${p.size}rem` : p.size;
  return (
    <svg
      class={cx('ev-icon', p.class)}
      viewBox={p.viewBox ?? '0 0 24 24'}
      width={s}
      height={s}
      fill="currentColor"
      style={p.style}
      role={p.title ? 'img' : undefined}
      aria-hidden={p.title ? undefined : 'true'}
    >
      {p.title && <title>{p.title}</title>}
      {p.children}
    </svg>
  );
}

/** Stroke presets: L = crisp technical line, R = round (organic), T = thin detail. */
export const L = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6, 'stroke-linecap': 'square', 'stroke-linejoin': 'miter' } as const;
export const R = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } as const;
export const T = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.1, 'stroke-linecap': 'square', 'stroke-linejoin': 'miter' } as const;
/** Mirror children across the vertical centre line. */
export const MIRROR = 'matrix(-1 0 0 1 24 0)';

const GLYPHS = {
  // ── resources & world ──
  /** Flux: a faceted energy crystal. */
  flux: () => (
    <>
      <path d="M12 1.5 9.2 8.6h5.6z" />
      <path d="M12 1.5 5.6 8.6h3.6z" opacity="0.55" />
      <path d="M12 1.5l6.4 7.1h-3.6z" opacity="0.75" />
      <path d="M9.2 9.4h5.6L12 22.5z" opacity="0.9" />
      <path d="M5.6 9.4h3.6l2.8 13.1z" opacity="0.7" />
      <path d="M18.4 9.4h-3.6L12 22.5z" opacity="0.45" />
    </>
  ),
  /** Ember core: a small sun in a cage of rings. */
  ember: () => (
    <>
      <circle cx="12" cy="12" r="3.6" />
      <circle cx="12" cy="12" r="5.4" opacity="0.28" />
      <ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(-32 12 12)" {...T} stroke-width="1.3" />
      <ellipse cx="12" cy="12" rx="10" ry="3.9" transform="rotate(32 12 12)" {...T} stroke-width="1.3" />
      <path d="M12 1v2.2M12 20.8V23" {...T} stroke-width="1.3" />
    </>
  ),
  /** Loose/dropped core. */
  emberLoose: () => (
    <>
      <circle cx="12" cy="10.5" r="3.4" />
      <path d="M12 2.5v2M5.5 10.5h-2M20.5 10.5h-2M6.8 5.3 8.2 6.7M17.2 5.3l-1.4 1.4" {...T} stroke-width="1.3" />
      <path d="M6 18.5h12M8.5 21.5h7" {...L} stroke-width="1.4" opacity="0.6" />
      <path d="M12 15v2" {...L} stroke-dasharray="1 1.4" opacity="0.7" />
    </>
  ),
  /** Hearth: the core housing. */
  hearth: () => (
    <>
      <path d="M12 2 3.5 7v10l8.5 5 8.5-5V7z" {...L} />
      <path d="M12 7.2c.5 2.2 3.3 3.3 3.3 6.2a3.3 3.3 0 0 1-6.6 0c0-1.3.6-2 1.2-2.8.3 1 .8 1.5 1.3 1.6-.4-1.7-.2-3.4.8-5z" />
    </>
  ),
  /** Incoming wave: advancing chevrons. */
  wave: () => (
    <>
      <path d="M4.5 4.5 12 10l7.5-5.5" {...L} stroke-width="2" opacity="0.4" />
      <path d="M4.5 10 12 15.5 19.5 10" {...L} stroke-width="2" opacity="0.7" />
      <path d="M4.5 15.5 12 21l7.5-5.5" {...L} stroke-width="2" />
    </>
  ),
  /** Insight points (meta currency): an eye in a lozenge. */
  insight: () => (
    <>
      <path d="M12 2.5 22 12l-10 9.5L2 12z" {...L} />
      <path d="M6.5 12c1.6-2.4 3.4-3.6 5.5-3.6s3.9 1.2 5.5 3.6c-1.6 2.4-3.4 3.6-5.5 3.6S8.1 14.4 6.5 12z" opacity="0.35" />
      <circle cx="12" cy="12" r="2.1" />
    </>
  ),
  score: () => (
    <>
      <path d="m12 2.5 2.6 6.1 6.6.6-5 4.4 1.5 6.5L12 16.7 6.3 20.1l1.5-6.5-5-4.4 6.6-.6z" />
    </>
  ),
  skull: () => (
    <path fill-rule="evenodd" d="M12 2.5c4.7 0 8 3.2 8 7.5 0 2.6-1.2 4.5-3 5.8V19.5h-2.2v-2h-1.6v2h-2.4v-2H9.2v2H7v-3.7C5.2 14.5 4 12.6 4 10c0-4.3 3.3-7.5 8-7.5zM8.6 8.3a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2zm6.8 0a2.1 2.1 0 1 0 0 4.2 2.1 2.1 0 0 0 0-4.2zM12 12.5l-1.2 2.3h2.4z" />
  ),
  clock: () => (
    <>
      <circle cx="12" cy="12" r="9" {...L} />
      <path d="M12 6.5V12l3.6 2.4" {...L} />
    </>
  ),
  // ── transport / speed ──
  play: () => <path d="M7 4v16l13-8z" />,
  fast: () => <path d="M3 5v14l9-7zM12.5 5v14l9-7z" />,
  faster: () => <path d="M1.5 6v12l6.8-6zM8.6 6v12l6.8-6zM15.7 6v12l6.8-6z" />,
  pause: () => <path d="M6 4h4.3v16H6zM13.7 4H18v16h-4.3z" />,
  rewind: () => (
    <>
      <path d="M5.2 8.5A8 8 0 1 1 4 12.8" {...L} />
      <path d="M3 3.5v6h6z" />
      <path d="M12 8v4.5l3 1.8" {...T} stroke-width="1.4" />
    </>
  ),
  restart: () => (
    <>
      <path d="M18.8 8.5A8 8 0 1 0 20 12.8" {...L} />
      <path d="M21 3.5v6h-6z" />
    </>
  ),
  skip: () => <path d="M4 5v14l10-7zM16 5h3.5v14H16z" />,
  // ── chrome ──
  close: () => <path d="M5.5 5.5 18.5 18.5M18.5 5.5 5.5 18.5" {...L} stroke-width="2" />,
  check: () => <path d="M4 12.5 9.5 18 20 6.5" {...L} stroke-width="2.2" />,
  plus: () => <path d="M12 4.5v15M4.5 12h15" {...L} stroke-width="2" />,
  minus: () => <path d="M4.5 12h15" {...L} stroke-width="2" />,
  back: () => <path d="M10 5 3.5 12 10 19M4.5 12H21" {...L} stroke-width="1.9" />,
  forward: () => <path d="M14 5l6.5 7-6.5 7M19.5 12H3" {...L} stroke-width="1.9" />,
  chevronLeft: () => <path d="M15 4.5 7.5 12l7.5 7.5" {...L} stroke-width="2" />,
  chevronRight: () => <path d="M9 4.5 16.5 12 9 19.5" {...L} stroke-width="2" />,
  chevronUp: () => <path d="M4.5 15 12 7.5l7.5 7.5" {...L} stroke-width="2" />,
  chevronDown: () => <path d="M4.5 9l7.5 7.5L19.5 9" {...L} stroke-width="2" />,
  menu: () => <path d="M4 6.5h16M4 12h11M4 17.5h16" {...L} stroke-width="1.9" />,
  info: () => (
    <>
      <path d="M12 2.5 21.5 12 12 21.5 2.5 12z" {...L} />
      <path d="M11 10.5h2V17h-2zM11 7h2v2h-2z" />
    </>
  ),
  warning: () => (
    <>
      <path d="M12 3 22 20.5H2z" {...L} />
      <path d="M11 9.5h2v5.5h-2zM11 16.5h2v2h-2z" />
    </>
  ),
  danger: () => (
    <>
      <path d="M8 2.5h8l5.5 5.5v8L16 21.5H8L2.5 16V8z" {...L} />
      <path d="M11 6.5h2v7.5h-2zM11 15.5h2v2.2h-2z" />
    </>
  ),
  lock: () => (
    <>
      <path d="M5 10.5h14V21H5z" />
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" {...L} />
    </>
  ),
  unlock: () => (
    <>
      <path d="M5 10.5h14V21H5z" />
      <path d="M8 10V7.5a4 4 0 0 1 7.6-1.7" {...L} />
    </>
  ),
  settings: () => (
    <path fill-rule="evenodd" d="M10.3 2h3.4l.5 2.7 1.7.7 2.3-1.6 2.4 2.4L19 8.5l.7 1.7 2.7.5v3.4l-2.7.5-.7 1.7 1.6 2.3-2.4 2.4-2.3-1.6-1.7.7-.5 2.7h-3.4l-.5-2.7-1.7-.7-2.3 1.6-2.4-2.4L5 16.3l-.7-1.7-2.7-.5v-3.4l2.7-.5.7-1.7-1.6-2.3 2.4-2.4L8.1 5.4l1.7-.7zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" />
  ),
  search: () => (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" {...L} />
      <path d="M15.5 15.5 21 21" {...L} stroke-width="2" />
    </>
  ),
  exit: () => (
    <>
      <path d="M10 3.5H4v17h6" {...L} />
      <path d="M9.5 12H21M16.5 7l5 5-5 5" {...L} />
    </>
  ),
  expand: () => <path d="M4 9.5V4h5.5M14.5 4H20v5.5M20 14.5V20h-5.5M9.5 20H4v-5.5" {...L} />,
  link: () => (
    <>
      <circle cx="12" cy="12" r="2.5" />
      <path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.5 4.5a10.6 10.6 0 0 0 0 15M19.5 4.5a10.6 10.6 0 0 1 0 15" {...L} stroke-width="1.4" />
    </>
  ),
  offline: () => (
    <>
      <circle cx="12" cy="12" r="2.5" opacity="0.5" />
      <path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9" {...L} stroke-width="1.4" opacity="0.5" />
      <path d="M4 4l16 16" {...L} stroke-width="1.9" />
    </>
  ),
  // ── actions ──
  /** Upgrade: stacked chevrons up. */
  upgrade: () => (
    <>
      <path d="M5 13.5 12 6.5l7 7" {...L} stroke-width="2.2" />
      <path d="M5 19.5l7-7 7 7" {...L} stroke-width="2.2" opacity="0.55" />
      <path d="M9 3h6" {...L} stroke-width="1.4" opacity="0.7" />
    </>
  ),
  /** Sell / refund: crystal with a return arrow. */
  sell: () => (
    <>
      <path d="M9 3.5 4.5 9 9 20.5 13.5 9z" opacity="0.85" />
      <path d="M14.5 15.5h6M17.5 12.5l3 3-3 3" {...L} />
      <path d="M14 6.5h5.5" {...L} opacity="0.5" />
    </>
  ),
  build: () => (
    <>
      <path d="M3.5 20.5h17" {...L} />
      <path d="M6 20V11l6-4.5L18 11v9" {...L} />
      <path d="M12 10.5v6M9 13.5h6" {...L} />
    </>
  ),
  crosshair: () => (
    <>
      <circle cx="12" cy="12" r="6.5" {...L} />
      <path d="M12 1.5v6M12 16.5v6M1.5 12h6M16.5 12h6" {...L} />
      <circle cx="12" cy="12" r="1.3" />
    </>
  ),
  mic: () => (
    <>
      <path d="M9 3.5h6V12a3 3 0 0 1-6 0z" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7" {...L} />
    </>
  ),
  micOff: () => (
    <>
      <path d="M9 3.5h6V12a3 3 0 0 1-6 0z" opacity="0.55" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7M3 2.5l18 18" {...L} />
    </>
  ),
  send: () => <path d="M2.5 4 22 12 2.5 20l3-8zm3.8 7.1L5 14.5 13 12z" fill-rule="evenodd" />,
  focus: () => (
    <>
      <path d="M3.5 8.5v-5h5M15.5 3.5h5v5M20.5 15.5v5h-5M8.5 20.5h-5v-5" {...L} />
      <path d="M12 8.5 15.5 12 12 15.5 8.5 12z" />
    </>
  ),
  camera: () => (
    <>
      <path d="M2.5 7h4l1.5-2.5h8L17.5 7h4v12.5h-19z" {...L} />
      <circle cx="12" cy="13" r="3.5" {...L} />
    </>
  ),
  // ── stats ──
  damage: () => (
    <>
      <path d="M12 2.5 14 10l7.5 2-7.5 2-2 7.5-2-7.5L2.5 12 10 10z" />
    </>
  ),
  range: () => (
    <>
      <circle cx="12" cy="12" r="9.5" {...T} stroke-dasharray="2.5 2" stroke-width="1.3" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 12 19 5M19 5v3.5M19 5h-3.5" {...L} stroke-width="1.4" />
    </>
  ),
  rate: () => (
    <>
      <path d="M2.5 7.5h6l2.5 2-2.5 2h-6zM2.5 13h9l2.5 2-2.5 2h-9z" opacity="0.6" />
      <path d="M13 4.5h6l2.5 2-2.5 2h-6z" />
      <path d="M16 11.5h5.5M17.5 17h4" {...T} stroke-width="1.3" opacity="0.7" />
    </>
  ),
  splash: () => (
    <>
      <circle cx="12" cy="12" r="3" />
      <circle cx="12" cy="12" r="6.2" {...T} stroke-width="1.3" opacity="0.8" />
      <circle cx="12" cy="12" r="9.7" {...T} stroke-width="1.1" opacity="0.45" />
    </>
  ),
  shield: () => (
    <>
      <path d="M12 2.5 20 5.5v6c0 4.8-3.2 8.2-8 10-4.8-1.8-8-5.2-8-10v-6z" {...L} />
      <path d="M12 6 16.5 7.7v3.8c0 2.9-1.8 5-4.5 6.3z" />
    </>
  ),
  armor: () => (
    <>
      <path d="M4 4h16v6.5L12 21 4 10.5z" {...L} />
      <path d="M8 8h8M9.5 11.5h5" {...L} stroke-width="1.4" opacity="0.7" />
    </>
  ),
  health: () => <path d="M9.5 3.5h5v6h6v5h-6v6h-5v-6h-6v-5h6z" />,
  move: () => (
    <>
      <path d="M3 7.5h8M2 12h6M4 16.5h7" {...L} stroke-width="1.5" opacity="0.65" />
      <path d="M13 5l8.5 7-8.5 7 2.5-7z" />
    </>
  ),
  ground: () => (
    <>
      <path d="M2.5 18.5h19" {...L} stroke-width="2" />
      <path d="M7 15.5v-6l5-3.5 5 3.5v6z" />
    </>
  ),
  air: () => (
    <>
      <path d="M12 3.5 14 10l8 4.5v2L14 14.5 13 19l2.5 1.5v1.5L12 21l-3.5 1v-1.5L11 19l-1-4.5-8 2v-2L10 10z" />
    </>
  ),
  eye: () => (
    <>
      <path d="M2 12c2.8-4.3 6.1-6.5 10-6.5s7.2 2.2 10 6.5c-2.8 4.3-6.1 6.5-10 6.5S4.8 16.3 2 12z" {...L} />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  cloak: () => (
    <>
      <path d="M2 12c2.8-4.3 6.1-6.5 10-6.5s7.2 2.2 10 6.5c-2.8 4.3-6.1 6.5-10 6.5S4.8 16.3 2 12z" {...L} stroke-dasharray="2.4 2" opacity="0.7" />
      <path d="M4 4l16 16" {...L} stroke-width="1.9" />
    </>
  ),
  elite: () => (
    <>
      <path d="M3 18.5 4.5 7l4.5 4.5L12 4l3 7.5L19.5 7 21 18.5z" />
      <path d="M4 21h16" {...L} />
    </>
  ),
  carry: () => (
    <>
      <circle cx="12" cy="8.5" r="3.2" />
      <path d="M4.5 14.5 7 20.5h10l2.5-6" {...L} />
      <path d="M8.5 15h7" {...L} opacity="0.6" />
    </>
  ),
  bounty: () => (
    <>
      <path d="M12 3 7.5 9.5 12 21l4.5-11.5z" opacity="0.85" />
      <path d="M18 5v5M15.5 7.5h5M4 14v4M2 16h4" {...L} stroke-width="1.4" />
    </>
  ),
  // ── menus ──
  campaign: () => (
    <>
      <path d="M4.5 21.5v-19" {...L} stroke-width="1.9" />
      <path d="M6.5 3.5h13l-3 4.5 3 4.5h-13z" />
    </>
  ),
  skirmish: () => (
    <>
      <path d="M4 3.5 15.5 15l-2 2L3 5.5zM20 3.5 8.5 15l2 2L21 5.5z" />
      <path d="M5 16.5l3.5 3.5M19 16.5 15.5 20M3.5 21l2-2M20.5 21l-2-2" {...L} />
    </>
  ),
  expansion: () => (
    <>
      <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" {...L} />
      <path d="M12 8v8M8 12h8" {...L} stroke-width="2" />
    </>
  ),
  tech: () => (
    <>
      <path d="M12 6.5v4M12 10.5 6 14v2.5M12 10.5l6 3.5v2.5" {...L} stroke-width="1.4" />
      <path d="M9.5 2h5v5h-5zM3.5 16.5h5v5h-5zM15.5 16.5h5v5h-5z" />
    </>
  ),
  codex: () => (
    <>
      <path d="M4 3.5h13.5L20 6v14.5H4z" {...L} />
      <path d="M8 8.5h8M8 12h8M8 15.5h5" {...L} stroke-width="1.4" opacity="0.75" />
    </>
  ),
  map: () => (
    <>
      <path d="M3 5.5 9 3l6 2.5L21 3v15.5L15 21l-6-2.5L3 21z" {...L} />
      <path d="M9 3v15.5M15 5.5V21" {...L} stroke-width="1.3" opacity="0.6" />
    </>
  ),
  dice: () => (
    <>
      <path d="M4 4h16v16H4z" {...L} />
      <path d="M7 7h2.5v2.5H7zM14.5 7H17v2.5h-2.5zM10.75 10.75h2.5v2.5h-2.5zM7 14.5h2.5V17H7zM14.5 14.5H17V17h-2.5z" />
    </>
  ),
  trophy: () => (
    <>
      <path d="M7 3h10v6a5 5 0 0 1-10 0z" />
      <path d="M7 5H3.5v2A3.5 3.5 0 0 0 7 10.5M17 5h3.5v2A3.5 3.5 0 0 1 17 10.5M12 14v4M8 21h8M9.5 18h5" {...L} stroke-width="1.5" />
    </>
  ),
  mutator: () => (
    <>
      <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" {...L} />
      <path d="M8 9.5c2.7 0 5.3 5 8 5M8 14.5c2.7 0 5.3-5 8-5" {...R} stroke-width="1.6" />
    </>
  ),
  profile: () => (
    <>
      <path d="M12 3 16 6.5v4L12 14l-4-3.5v-4z" />
      <path d="M4 21c.5-3.5 3.5-5.5 8-5.5s7.5 2 8 5.5" {...L} />
    </>
  ),
  // ── AI / audio ──
  /** LLM / neural core. */
  ai: () => (
    <>
      <path d="M7 7h10v10H7z" {...L} />
      <path d="M10 10h4v4h-4z" />
      <path d="M9.5 3v3M14.5 3v3M9.5 18v3M14.5 18v3M3 9.5h3M3 14.5h3M18 9.5h3M18 14.5h3" {...L} stroke-width="1.4" />
    </>
  ),
  /** Voice / TTS waveform. */
  voice: () => <path d="M3 10.5v3M6.5 7.5v9M10 4v16M13.5 8.5v7M17 6v12M20.5 10v4" {...L} stroke-width="1.8" />,
  volume: () => (
    <>
      <path d="M3 9h4l5-4.5v15L7 15H3z" />
      <path d="M15 8.5a5 5 0 0 1 0 7M17.8 5.5a9 9 0 0 1 0 13" {...L} />
    </>
  ),
  mute: () => (
    <>
      <path d="M3 9h4l5-4.5v15L7 15H3z" />
      <path d="M15.5 9l5.5 6M21 9l-5.5 6" {...L} />
    </>
  ),
  music: () => (
    <>
      <path d="M9 17.5V4.5l11-2v13" {...L} />
      <path d="M3.5 15.5h5.5v5H3.5zM14.5 13.5H20v5h-5.5z" />
    </>
  ),
  subtitles: () => (
    <>
      <path d="M2.5 4.5h19v15h-19z" {...L} />
      <path d="M6 15.5h5M13 15.5h5M6 12h8" {...L} stroke-width="1.5" />
    </>
  ),
  /** The Chorus sigil: a many-pointed shard star. */
  chorus: () => (
    <>
      <path d="M12 1 13.3 9.2 19.5 3.5 14.3 10.5 23 12l-8.7 1.5 5.2 7-6.2-5.7L12 23l-1.3-8.2-6.2 5.7 5.2-7L1 12l8.7-1.5-5.2-7 6.2 5.7z" />
    </>
  ),
  /** Nemesis memory. */
  memory: () => (
    <>
      <path d="M12 2.5 20 7v10l-8 4.5L4 17V7z" {...L} />
      <path d="M12 7.5a4.5 4.5 0 1 0 4.5 4.5" {...L} stroke-width="1.4" />
      <circle cx="12" cy="12" r="1.6" />
    </>
  ),
  star: () => <path d="m12 2.5 2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.7l-6.1 3.4 1.4-6.8-5.1-4.7 6.9-.8z" />,
  dot: () => <path d="M12 7.5 16.5 12 12 16.5 7.5 12z" />,
} satisfies Record<string, () => VNode>;

export type IconName = keyof typeof GLYPHS;
export const ICON_NAMES = Object.keys(GLYPHS) as IconName[];

/** General-purpose glyph by name. */
export function Icon({ name, ...rest }: IconProps & { name: IconName }): VNode {
  return <Svg {...rest}>{GLYPHS[name]()}</Svg>;
}
