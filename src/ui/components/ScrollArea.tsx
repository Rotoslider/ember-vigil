/**
 * ScrollArea — native scrolling with a custom hairline thumb and edge fades (no browser scrollbar).
 *   <ScrollArea style={{ maxHeight: '20rem' }}>…</ScrollArea>
 *   <ScrollArea stickBottom class="ev-grow">…comms log…</ScrollArea>
 * Note: the fade uses a CSS mask, which disables backdrop blur for glass Panels INSIDE the area
 * (use variant="inset" panels in scrolling lists, or pass fade={false}).
 */
import type { ComponentChildren, CSSProperties, Ref, VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { cx } from '../lib/cx';
import type { Tone } from '../theme/tokens';
import './data.css';

export interface ScrollAreaProps {
  /** Keep the view pinned to the bottom as content grows (logs), unless the user scrolled up. */
  stickBottom?: boolean;
  /** Fade content at the scrollable edges (default true). */
  fade?: boolean;
  /** Reserve room for the thumb on the right (default true). */
  pad?: boolean;
  tone?: Tone;
  class?: string;
  style?: CSSProperties;
  /** Class for the inner scrolling viewport. */
  viewClass?: string;
  viewRef?: Ref<HTMLDivElement>;
  children?: ComponentChildren;
}

export function ScrollArea(p: ScrollAreaProps): VNode {
  const root = useRef<HTMLDivElement>(null);
  const view = useRef<HTMLDivElement | null>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const stick = p.stickBottom;

  const sync = (): void => {
    const v = view.current;
    const r = root.current;
    const t = thumb.current;
    const b = bar.current;
    if (!v || !r || !t || !b) return;
    const max = v.scrollHeight - v.clientHeight;
    const scrollable = max > 1;
    r.dataset.scrollable = scrollable ? '1' : '0';
    r.dataset.top = scrollable && v.scrollTop > 1 ? '1' : '0';
    r.dataset.bottom = scrollable && v.scrollTop < max - 1 ? '1' : '0';
    pinned.current = !scrollable || v.scrollTop >= max - 4;
    if (!scrollable) return;
    const trackH = b.clientHeight;
    const h = Math.max(24, (v.clientHeight / v.scrollHeight) * trackH);
    t.style.height = `${h}px`;
    t.style.transform = `translateY(${(v.scrollTop / max) * (trackH - h)}px)`;
  };

  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return;
    sync();
    const ro = new ResizeObserver(() => {
      if (stick && pinned.current) v.scrollTop = v.scrollHeight;
      sync();
    });
    ro.observe(v);
    for (const c of Array.from(v.children)) ro.observe(c);
    const mo = new MutationObserver(() => {
      for (const c of Array.from(v.children)) ro.observe(c);
      if (stick && pinned.current) v.scrollTop = v.scrollHeight;
      sync();
    });
    mo.observe(v, { childList: true, subtree: true, characterData: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stick]);

  useEffect(() => {
    const v = view.current;
    if (stick && v) v.scrollTop = v.scrollHeight;
    sync();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drag = useRef<{ y: number; top: number } | null>(null);
  const onBarDown = (e: PointerEvent): void => {
    const v = view.current;
    const t = thumb.current;
    const b = bar.current;
    if (!v || !t || !b) return;
    e.preventDefault();
    const tr = t.getBoundingClientRect();
    if (e.clientY < tr.top || e.clientY > tr.bottom) {
      // click on the rail: jump so the thumb centres on the pointer
      const br = b.getBoundingClientRect();
      const f = (e.clientY - br.top - tr.height / 2) / Math.max(1, br.height - tr.height);
      v.scrollTop = f * (v.scrollHeight - v.clientHeight);
    }
    drag.current = { y: e.clientY, top: v.scrollTop };
    b.setPointerCapture(e.pointerId);
    root.current?.classList.add('is-drag');
  };
  const onBarMove = (e: PointerEvent): void => {
    const v = view.current;
    const t = thumb.current;
    const b = bar.current;
    if (!drag.current || !v || !t || !b) return;
    const range = Math.max(1, b.clientHeight - t.offsetHeight);
    v.scrollTop = drag.current.top + ((e.clientY - drag.current.y) / range) * (v.scrollHeight - v.clientHeight);
  };
  const onBarUp = (e: PointerEvent): void => {
    drag.current = null;
    bar.current?.releasePointerCapture(e.pointerId);
    root.current?.classList.remove('is-drag');
  };

  return (
    <div ref={root} class={cx('ev-scroll', p.fade !== false && 'ev-scroll--fade', p.pad !== false && 'ev-scroll--pad', p.tone && `ev-tone-${p.tone}`, p.class)} style={p.style}>
      <div
        ref={(el) => {
          view.current = el;
          const r = p.viewRef;
          if (typeof r === 'function') r(el);
          else if (r) (r as { current: HTMLDivElement | null }).current = el;
        }}
        class={cx('ev-scroll__view', p.viewClass)}
        onScroll={sync}
        tabIndex={-1}
      >
        {p.children}
      </div>
      <div ref={bar} class="ev-scroll__bar" onPointerDown={onBarDown} onPointerMove={onBarMove} onPointerUp={onBarUp} onPointerCancel={onBarUp}>
        <div ref={thumb} class="ev-scroll__thumb" />
      </div>
    </div>
  );
}
