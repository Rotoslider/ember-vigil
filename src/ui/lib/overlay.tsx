/** Overlay layer: portals for tooltips, popovers, modals and toasts + floating placement maths. */
import { createContext, createPortal } from 'preact';
import type { ComponentChildren, VNode } from 'preact';
import { useContext } from 'preact/hooks';

/** DOM node inside `.ev-root` that hosts portaled UI. Provided by <App>. */
export const OverlayContext = createContext<HTMLElement | null>(null);

let fallbackHost: HTMLElement | null = null;
/** The overlay host; outside <App> a detached `.ev-root` is appended to <body>. */
export function useOverlayHost(): HTMLElement {
  const host = useContext(OverlayContext);
  if (host) return host;
  if (!fallbackHost || !fallbackHost.isConnected) {
    fallbackHost = document.createElement('div');
    fallbackHost.className = 'ev-root ev-overlay-host';
    fallbackHost.style.cssText = 'position:fixed;inset:0;z-index:1000';
    document.body.appendChild(fallbackHost);
  }
  return fallbackHost;
}

export function Portal(props: { children: ComponentChildren }): VNode {
  return createPortal(<>{props.children}</>, useOverlayHost());
}

export type Placement = 'top' | 'bottom' | 'left' | 'right' | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end';

export interface FloatingPos { x: number; y: number; placement: Placement }

/**
 * Position a floating box of `w`×`h` next to `anchor` (viewport rects), flipping when it would
 * leave `bounds` and clamping inside with `margin`. Coordinates are relative to `bounds`' origin.
 */
export function placeFloating(anchor: DOMRect, w: number, h: number, placement: Placement, gap: number, bounds: DOMRect, margin = 8): FloatingPos {
  const [side, align = 'center'] = placement.split('-') as [string, string?];
  const fits = (s: string): boolean =>
    s === 'top' ? anchor.top - gap - h >= bounds.top + margin
      : s === 'bottom' ? anchor.bottom + gap + h <= bounds.bottom - margin
        : s === 'left' ? anchor.left - gap - w >= bounds.left + margin
          : anchor.right + gap + w <= bounds.right - margin;
  const opposite: Record<string, string> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };
  let s = side;
  if (!fits(s) && fits(opposite[s])) s = opposite[s];
  let x: number;
  let y: number;
  if (s === 'top' || s === 'bottom') {
    y = s === 'top' ? anchor.top - gap - h : anchor.bottom + gap;
    x = align === 'start' ? anchor.left : align === 'end' ? anchor.right - w : anchor.left + anchor.width / 2 - w / 2;
  } else {
    x = s === 'left' ? anchor.left - gap - w : anchor.right + gap;
    y = align === 'start' ? anchor.top : align === 'end' ? anchor.bottom - h : anchor.top + anchor.height / 2 - h / 2;
  }
  x = Math.min(Math.max(x, bounds.left + margin), bounds.right - margin - w);
  y = Math.min(Math.max(y, bounds.top + margin), bounds.bottom - margin - h);
  return { x: Math.round(x - bounds.left), y: Math.round(y - bounds.top), placement: (align === 'center' ? s : `${s}-${align}`) as Placement };
}
