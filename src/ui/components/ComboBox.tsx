/**
 * ComboBox: a text field with a list under it. Typing filters the list; what is not in the list may be typed as well, unless `strict`.
 *   <ComboBox value={model} options={models} onChange={setModel} placeholder="Pick or type a model" />
 */
import type { VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cx } from '../lib/cx';
import { useUiSound } from '../lib/bridge';
import { useOutsidePointer, useUid } from '../lib/hooks';
import { Portal, placeFloating, useOverlayHost } from '../lib/overlay';
import type { Tone } from '../theme/tokens';
import { Spinner } from './Data';
import './controls.css';

export interface ComboOption {
  value: string;
  label: string;
  hint?: string;
}
export interface ComboBoxProps {
  value: string;
  options: readonly ComboOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  /** Only what is in the list. */
  strict?: boolean;
  /** The list is on its way. */
  busy?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  block?: boolean;
  tone?: Tone;
  class?: string;
  'aria-label'?: string;
}

/** Some providers list several hundred models. */
const MAX_SHOWN = 200;

export function ComboBox(p: ComboBoxProps): VNode {
  const play = useUiSound();
  const host = useOverlayHost();
  const id = useUid('ev-combo');
  const box = useRef<HTMLLabelElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  /** What is being typed; null = the value is shown. */
  const [text, setText] = useState<string | null>(null);
  const [at, setAt] = useState(-1);
  const [pos, setPos] = useState<{ x: number; y: number; w: number; up: boolean } | null>(null);
  const current = p.options.find((o) => o.value === p.value);
  const words = (text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const hits = p.options.filter((o) => words.every((w) => `${o.label} ${o.value} ${o.hint ?? ''}`.toLowerCase().includes(w)));
  const shown = hits.slice(0, MAX_SHOWN);

  const show = (): void => {
    if (p.disabled || open) return;
    setOpen(true);
    setAt(p.options.findIndex((o) => o.value === p.value));
  };
  const close = (): void => {
    setOpen(false);
    setText(null);
  };
  const choose = (o: ComboOption): void => {
    play('confirm');
    close();
    if (o.value !== p.value) p.onChange(o.value);
  };
  const type = (v: string): void => {
    setText(v);
    setOpen(true);
    setAt(p.strict ? 0 : -1);
    if (!p.strict) p.onChange(v);
  };
  const move = (d: number): void => {
    if (shown.length) setAt((i) => (i < 0 ? (d > 0 ? 0 : shown.length - 1) : (i + d + shown.length) % shown.length));
  };

  useOutsidePointer(() => [box.current, menu.current], close, open);
  useLayoutEffect(() => {
    const b = box.current;
    const m = menu.current;
    if (!open || !b || !m) { setPos(null); return; }
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const r = b.getBoundingClientRect();
    const f = placeFloating(r, Math.max(r.width, m.offsetWidth), m.offsetHeight, 'bottom-start', rem * 0.25, host.getBoundingClientRect(), rem * 0.5);
    setPos({ x: f.x, y: f.y, w: r.width, up: f.placement.startsWith('top') });
  }, [open, host, shown.length]);
  useEffect(() => { menu.current?.querySelector('.is-focus')?.scrollIntoView({ block: 'nearest' }); }, [at, open]);

  return (
    <>
      <label ref={box} class={cx('ev-input ev-combo ev-cb', `ev-tone-${p.tone ?? 'cyan'}`, open && 'is-open', p.block && 'ev-input--block', p.invalid && 'is-invalid', p.disabled && 'is-disabled', p.class)}>
        <input
          class="ev-input__field" type="text" role="combobox" spellcheck={false} autocomplete="off"
          aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-label={p['aria-label']}
          value={text ?? current?.label ?? p.value} placeholder={p.placeholder} disabled={p.disabled}
          onInput={(e) => type((e.currentTarget as HTMLInputElement).value)}
          onClick={show}
          onFocus={(e) => (e.currentTarget as HTMLInputElement).select()}
          onBlur={close}
          onKeyDown={(e) => {
            e.stopPropagation(); // typing must never trigger game hotkeys
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (open) move(e.key === 'ArrowDown' ? 1 : -1);
              else show();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (open && shown[at]) choose(shown[at]);
              else close();
            } else if (e.key === 'Escape') {
              if (open) close();
              else (e.currentTarget as HTMLElement).blur();
            }
          }}
        />
        {p.busy ? <Spinner /> : (
          <svg class="ev-select__chev" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M1.5 3.2 5 6.8l3.5-3.6" /></svg>
        )}
      </label>
      {open && (shown.length > 0 || p.strict) && (
        <Portal>
          <div
            ref={menu} id={id} role="listbox" class={cx('ev-menu ev-combo__menu ev-cb', `ev-tone-${p.tone ?? 'cyan'}`, pos?.up && 'ev-menu--up')}
            onPointerDown={(e) => e.preventDefault()} // the field keeps the focus until the click has landed
            onMouseDown={(e) => e.preventDefault()}
            style={{ transform: `translate3d(${pos?.x ?? -9999}px, ${pos?.y ?? -9999}px, 0)`, width: pos ? `${pos.w}px` : undefined, visibility: pos ? 'visible' : 'hidden' }}
          >
            <div class="ev-menu__list">
              {shown.map((o, i) => (
                <div key={o.value} role="option" aria-selected={o.value === p.value} class={cx('ev-menu__item', i === at && 'is-focus', o.value === p.value && 'is-selected')} onPointerEnter={() => setAt(i)} onClick={() => choose(o)}>
                  <span class="ev-combo__label">{o.label}</span>
                  {o.hint && <span class="ev-combo__hint">{o.hint}</span>}
                </div>
              ))}
              {!shown.length && <div class="ev-combo__none">Nothing in the list has that name.</div>}
              {hits.length > shown.length && <div class="ev-combo__none">{hits.length - shown.length} more. Type a part of the name.</div>}
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
