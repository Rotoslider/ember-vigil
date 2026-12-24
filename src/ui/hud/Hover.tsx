/** The small card beside the pointer that names the enemy or tower it rests on. */
import type { VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import type { EnemyKind, TowerKind } from '../../core/types';
import { Meter } from '../components';
import { EnemyIcon, Icon, TowerIcon } from '../icons';
import { cx } from '../lib';
import { enemyIntel } from './intel';
import { useHud } from './local';

/** Last pointer position; tracked from the start, so the first card already appears in the right place. */
const at = { x: 0, y: 0 };

export function HoverCard(): VNode | null {
  const h = useHud((s) => s.hover ?? null);
  const box = useRef<HTMLDivElement>(null);
  const place = (): void => {
    const el = box.current;
    if (!el) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    // to the right of the pointer and above it; on the other side when that would leave the window
    const x = at.x + rem * 1.5 + el.offsetWidth > window.innerWidth ? at.x - rem * 1.5 - el.offsetWidth : at.x + rem * 1.5;
    const y = Math.max(rem, at.y - el.offsetHeight - rem * 0.75);
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  };
  useEffect(() => {
    const move = (e: PointerEvent): void => { at.x = e.clientX; at.y = e.clientY; place(); };
    window.addEventListener('pointermove', move, true);
    return () => window.removeEventListener('pointermove', move, true);
  }, []);
  useEffect(place, [h?.id, h?.what]);
  if (!h) return null;
  const foe = h.what === 'enemy';
  const traits = foe ? enemyIntel({ kind: h.kind as EnemyKind }).traits : [];
  return (
    <div ref={box} class={cx('ev-h-foe ev-cb', foe ? 'ev-tone-violet' : 'ev-tone-cyan')} key={`${h.what}${h.id}`} aria-hidden="true">
      <span class="ev-h-foe__icon">{foe ? <EnemyIcon kind={h.kind as EnemyKind} /> : <TowerIcon kind={h.kind as TowerKind} />}</span>
      <div class="ev-h-foe__text">
        <b>{h.elite && <Icon name="elite" />}{h.name}{h.carrying > 0 && <em><Icon name="ember" />Has a core</em>}</b>
        <small>{h.note}</small>
        {traits.length > 0 && <small class="ev-h-foe__traits">{traits.join(' · ')}</small>}
        {h.hp != null && <Meter value={h.hp} tone="violet" size="xs" />}
        {h.shield != null && <Meter value={h.shield} tone="cyan" size="xs" />}
      </div>
    </div>
  );
}
