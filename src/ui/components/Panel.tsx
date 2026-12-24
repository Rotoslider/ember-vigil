/**
 * Panel — the smoked-glass, cut-corner surface everything sits on.
 *
 *   <Panel title="Sentry" kicker="Mk II" tone="cyan" icon={<TowerIcon kind="sentry" />} actions={<IconButton …/>}>
 *     …
 *   </Panel>
 *   <Panel variant="thin" cut="sm" pad="sm" reveal={2}>…</Panel>
 */
import type { AriaRole, ComponentChildren, CSSProperties, Ref, VNode } from 'preact';
import { cx } from '../lib/cx';
import type { Tone } from '../theme/tokens';
import './panel.css';

export type CutSize = 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'xl';
/** Which corners are chamfered. `diag` = top-left + bottom-right (house default). */
export type CutCorners = 'diag' | 'diag-alt' | 'all' | 'top' | 'bottom' | 'left' | 'right' | 'tl' | 'tr' | 'br' | 'bl';

const CORNER_MAP: Record<CutCorners, [boolean, boolean, boolean, boolean]> = {
  diag: [true, false, true, false],
  'diag-alt': [false, true, false, true],
  all: [true, true, true, true],
  top: [true, true, false, false],
  bottom: [false, false, true, true],
  left: [true, false, false, true],
  right: [false, true, true, false],
  tl: [true, false, false, false],
  tr: [false, true, false, false],
  br: [false, false, true, false],
  bl: [false, false, false, true],
};

/** Inline style setting the four `--cut-*` properties. */
export function cutStyle(cut: CutSize = 'md', corners: CutCorners = 'diag'): Record<string, string> {
  if (cut === 'none') return {};
  const v = `var(--cut-${cut})`;
  const [tl, tr, br, bl] = CORNER_MAP[corners];
  const s: Record<string, string> = {};
  if (tl) s['--cut-tl'] = v;
  if (tr) s['--cut-tr'] = v;
  if (br) s['--cut-br'] = v;
  if (bl) s['--cut-bl'] = v;
  return s;
}

export interface PanelProps {
  /** Colour family of edges/accents. Default cyan (inherits nothing — set it explicitly). */
  tone?: Tone;
  /** glass = default smoked glass; thin = lighter HUD glass; solid = near-opaque (menus, modals);
   *  inset = recessed well inside another panel (no blur); bare = edge only. */
  variant?: 'glass' | 'thin' | 'solid' | 'inset' | 'bare';
  cut?: CutSize;
  corners?: CutCorners;
  /** Header title (display face). Header renders when title, kicker, icon or actions is set. */
  title?: ComponentChildren;
  /** Small tracked label before the title, e.g. "TACTICAL // 04". */
  kicker?: ComponentChildren;
  icon?: ComponentChildren;
  /** Right side of the header. */
  actions?: ComponentChildren;
  footer?: ComponentChildren;
  pad?: 'none' | 'sm' | 'md' | 'lg';
  /** Outer glow on the hairline (selected / important). */
  glow?: boolean;
  /** Accent bar + corner hatch trims (default true for glass/solid). */
  trim?: boolean;
  /** Dot-grid texture in the fill. */
  grid?: boolean;
  /** One-shot scan sweep when mounted. */
  scan?: boolean;
  /** Staggered entrance: `true` or a stagger index. Blur-safe (unlike fading a wrapper). */
  reveal?: boolean | number;
  revealFrom?: 'up' | 'down' | 'left' | 'right';
  /** Let pointer events through to the 3D view (purely informational panels). */
  passthrough?: boolean;
  class?: string;
  style?: CSSProperties;
  elRef?: Ref<HTMLElement>;
  children?: ComponentChildren;
  onClick?: (e: MouseEvent) => void;
  onPointerEnter?: (e: PointerEvent) => void;
  onPointerLeave?: (e: PointerEvent) => void;
  role?: AriaRole;
  /** -1 lets code put the focus on the panel (dialogs). */
  tabIndex?: number;
  'aria-label'?: string;
}

export function Panel(p: PanelProps): VNode {
  const variant = p.variant ?? 'glass';
  const trim = p.trim ?? (variant === 'glass' || variant === 'solid');
  const hasHead = p.title != null || p.kicker != null || p.icon != null || p.actions != null;
  const revealIndex = typeof p.reveal === 'number' ? p.reveal : 0;
  const style = {
    ...cutStyle(p.cut ?? 'md', p.corners ?? 'diag'),
    ...(p.reveal != null && p.reveal !== false ? { '--i': String(revealIndex) } : null),
    ...(p.style as Record<string, string | number> | undefined),
  } as CSSProperties;
  return (
    <section
      ref={p.elRef}
      role={p.role}
      tabIndex={p.tabIndex}
      aria-label={p['aria-label']}
      class={cx(
        'ev-panel', `ev-panel--${variant}`, `ev-tone-${p.tone ?? 'cyan'}`, `ev-panel--pad-${p.pad ?? 'md'}`,
        p.glow && 'ev-panel--glow', p.grid && 'ev-panel--grid', p.passthrough && 'ev-nohit',
        p.reveal != null && p.reveal !== false && `ev-panel--reveal ev-panel--from-${p.revealFrom ?? 'up'}`, p.class,
      )}
      style={style}
      onClick={p.onClick}
      onPointerEnter={p.onPointerEnter}
      onPointerLeave={p.onPointerLeave}
    >
      {variant !== 'inset' && variant !== 'bare' && <div class="ev-panel__shadow" />}
      <div class="ev-panel__bg ev-cut-fill" />
      {p.glow && <div class="ev-panel__halo"><i class="ev-cut-frame" /></div>}
      <div class="ev-panel__edge ev-cut-frame" />
      {trim && <div class="ev-panel__trim" />}
      {p.scan && <i class="ev-scan-sweep ev-cut-fill" />}
      {hasHead && (
        <header class="ev-panel__head">
          {p.icon != null && <span class="ev-panel__icon">{p.icon}</span>}
          <div class="ev-panel__titles">
            {p.kicker != null && <span class="ev-panel__kicker">{p.kicker}</span>}
            {p.title != null && <h3 class="ev-panel__title">{p.title}</h3>}
          </div>
          {p.actions != null && <div class="ev-panel__actions">{p.actions}</div>}
        </header>
      )}
      <div class="ev-panel__body">{p.children}</div>
      {p.footer != null && <footer class="ev-panel__foot">{p.footer}</footer>}
    </section>
  );
}
