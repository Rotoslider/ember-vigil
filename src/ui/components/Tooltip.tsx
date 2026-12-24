/**
 * Tooltip — rich hover card, portaled to the overlay layer.
 *   <Tooltip content="Sell for 75% refund"><Button>Sell</Button></Tooltip>
 *   <Tooltip placement="right" content={<TooltipCard title="Rail" kicker="Kinetic" keycap="5" tone="cyan">Long-range…</TooltipCard>}>…</Tooltip>
 * The wrapper is `display: contents`, so it never affects layout.
 */
import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cx } from '../lib/cx';
import { Portal, placeFloating, useOverlayHost } from '../lib/overlay';
import type { Placement } from '../lib/overlay';
import type { Tone } from '../theme/tokens';
import { Keycap } from './Keycap';
import './overlay.css';

export interface TooltipProps {
  content: ComponentChildren;
  placement?: Placement;
  /** Hover delay in ms (default 280). */
  delay?: number;
  tone?: Tone;
  disabled?: boolean;
  /** Force open (dev/gallery). */
  open?: boolean;
  children: ComponentChildren;
}

export function Tooltip({ content, placement = 'top', delay = 280, tone, disabled, open, children }: TooltipProps): VNode {
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const host = useOverlayHost();
  const [hover, setHover] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number; side: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const show = !disabled && (open ?? hover);

  const enter = (): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHover(true), delay);
  };
  const leave = (): void => {
    clearTimeout(timer.current);
    setHover(false);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    if (!show) {
      setPos(null);
      return;
    }
    const el = anchor.current?.firstElementChild ?? anchor.current;
    const t = tip.current;
    if (!el || !t) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const p = placeFloating(el.getBoundingClientRect(), t.offsetWidth, t.offsetHeight, placement, rem * 0.625, host.getBoundingClientRect(), rem * 0.5);
    setPos({ x: p.x, y: p.y, side: p.placement.split('-')[0] });
  }, [show, placement, content, host]);

  return (
    <>
      <span
        ref={anchor}
        class="ev-tip-anchor"
        onPointerOver={(e) => {
          const rt = e.relatedTarget as Node | null;
          if (!rt || !anchor.current?.contains(rt)) enter();
        }}
        onPointerOut={(e) => {
          const rt = e.relatedTarget as Node | null;
          if (!rt || !anchor.current?.contains(rt)) leave();
        }}
        onPointerDown={leave}
        onFocusIn={enter}
        onFocusOut={leave}
      >
        {children}
      </span>
      {show && (
        <Portal>
          <div
            ref={tip}
            role="tooltip"
            class={cx('ev-tooltip ev-cb', `ev-tone-${tone ?? 'cyan'}`, pos && 'is-placed', pos && `ev-tooltip--${pos.side}`)}
            style={{ transform: `translate3d(${pos?.x ?? -9999}px, ${pos?.y ?? -9999}px, 0)` }}
          >
            <div class="ev-tooltip__inner">{content}</div>
          </div>
        </Portal>
      )}
    </>
  );
}

export interface TooltipCardProps {
  title: ComponentChildren;
  /** Small tracked line above the title (role, type). */
  kicker?: ComponentChildren;
  icon?: ComponentChildren;
  keycap?: string;
  /** Right-aligned value in the header (cost…). */
  aside?: ComponentChildren;
  tone?: Tone;
  /** Footer line (hints). */
  footer?: ComponentChildren;
  children?: ComponentChildren;
}

/** Structured tooltip body: header (icon, kicker, title, keycap/aside) + description + footer. */
export function TooltipCard(p: TooltipCardProps): VNode {
  return (
    <div class={cx('ev-tipcard', p.tone && `ev-tone-${p.tone}`)}>
      <div class="ev-tipcard__head">
        {p.icon != null && <span class="ev-tipcard__icon">{p.icon}</span>}
        <div class="ev-tipcard__titles">
          {p.kicker != null && <span class="ev-tipcard__kicker">{p.kicker}</span>}
          <span class="ev-tipcard__title">{p.title}</span>
        </div>
        {p.aside != null && <span class="ev-tipcard__aside">{p.aside}</span>}
        {p.keycap && <Keycap k={p.keycap} size="sm" />}
      </div>
      {p.children != null && <div class="ev-tipcard__body">{p.children}</div>}
      {p.footer != null && <div class="ev-tipcard__foot">{p.footer}</div>}
    </div>
  );
}
