/**
 * Form controls: Toggle, Slider, Select, SegmentedControl, TextInput, SecretInput, Field. No native browser
 * chrome anywhere — every control is custom drawn and keyboard operable.
 *
 *   <Toggle checked={s.subtitles} onChange={(v) => cmd.updateSettings({ subtitles: v })} label="Subtitles" />
 *   <Slider value={s.volumeMusic} onChange={(v) => cmd.updateSettings({ volumeMusic: v })} format={(v) => `${Math.round(v * 100)}%`} />
 *   <Select value={s.quality} options={[{ value: 'ultra', label: 'Ultra' }, …]} onChange={…} />
 *   <SegmentedControl value={speed} options={[{ value: 1, label: '1×' }, …]} onChange={cmd.setSpeed} />
 *   <TextInput value={text} onInput={setText} onSubmit={cmd.askAdvisor} placeholder="Ask VESTA…" />
 *   <Field label="Music" hint="Adaptive score volume"><Slider …/></Field>
 */
import type { ComponentChildren, CSSProperties, VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cx } from '../lib/cx';
import { useUiSound } from '../lib/bridge';
import { useOutsidePointer, useUid } from '../lib/hooks';
import { focusByKeyboard } from '../lib/nav';
import { Portal, placeFloating, useOverlayHost } from '../lib/overlay';
import type { Tone } from '../theme/tokens';
import './controls.css';

// ───────────────────────────────────────────────────────────── Toggle
export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ComponentChildren;
  /** Show an ON/OFF readout next to the switch. */
  showState?: boolean;
  tone?: Tone;
  disabled?: boolean;
  class?: string;
  'aria-label'?: string;
}

export function Toggle(p: ToggleProps): VNode {
  const play = useUiSound();
  const flip = (): void => {
    if (p.disabled) return;
    play('click');
    p.onChange(!p.checked);
  };
  return (
    <span
      role="switch"
      tabIndex={p.disabled ? -1 : 0}
      aria-checked={p.checked}
      aria-disabled={p.disabled}
      aria-label={p['aria-label']}
      class={cx('ev-toggle', p.tone && `ev-tone-${p.tone}`, p.checked && 'is-on', p.disabled && 'is-disabled', p.class)}
      onClick={flip}
      onPointerEnter={() => !p.disabled && play('hover')}
      onKeyDown={(e) => {
        // after a mouse click, Enter still means the screen's main action
        if (e.key === ' ' || (e.key === 'Enter' && focusByKeyboard())) {
          e.preventDefault();
          flip();
        }
      }}
    >
      <span class="ev-toggle__track ev-cb">
        <i class="ev-toggle__lit" />
        <i class="ev-toggle__mark" />
        <i class="ev-toggle__thumb" />
      </span>
      {p.showState && <span class="ev-toggle__state">{p.checked ? 'ON' : 'OFF'}</span>}
      {p.label != null && <span class="ev-toggle__label">{p.label}</span>}
    </span>
  );
}

// ───────────────────────────────────────────────────────────── Slider
export interface SliderProps {
  value: number;
  onChange: (value: number) => void;
  /** Called once when a drag / key change finishes (persist here if onChange is too chatty). */
  onCommit?: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  /** Value readout formatter; pass `false` to hide the readout. */
  format?: ((value: number) => string) | false;
  /** Number of tick divisions under the track (0 = none). */
  ticks?: number;
  tone?: Tone;
  disabled?: boolean;
  class?: string;
  'aria-label'?: string;
}

export function Slider(p: SliderProps): VNode {
  const { min = 0, max = 1, step = 0.01 } = p;
  const rail = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState(false);
  const play = useUiSound();
  const lastTick = useRef(p.value);
  const frac = max > min ? Math.min(1, Math.max(0, (p.value - min) / (max - min))) : 0;
  const snap = (v: number): number => {
    const s = Math.round((v - min) / step) * step + min;
    return Math.min(max, Math.max(min, Number(s.toFixed(6))));
  };
  const set = (v: number): void => {
    const n = snap(v);
    if (n === p.value) return;
    if (Math.abs(n - lastTick.current) >= (max - min) / 20) {
      lastTick.current = n;
      play('hover');
    }
    p.onChange(n);
  };
  const fromPointer = (e: PointerEvent): void => {
    const r = rail.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return;
    set(min + ((e.clientX - r.left) / r.width) * (max - min));
  };
  const text = p.format === false ? null : p.format ? p.format(p.value) : String(Math.round(p.value * 100) / 100);
  return (
    <div class={cx('ev-slider', p.tone && `ev-tone-${p.tone}`, drag && 'is-drag', p.disabled && 'is-disabled', p.class)} style={{ '--v': String(frac) } as CSSProperties}>
      <div
        ref={rail}
        class="ev-slider__rail"
        role="slider"
        tabIndex={p.disabled ? -1 : 0}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={p.value}
        aria-valuetext={text ?? undefined}
        aria-label={p['aria-label']}
        onPointerDown={(e) => {
          if (p.disabled || e.button !== 0) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          setDrag(true);
          fromPointer(e);
        }}
        onPointerMove={(e) => drag && fromPointer(e)}
        onPointerUp={(e) => {
          if (!drag) return;
          setDrag(false);
          (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
          play('click');
          p.onCommit?.(p.value);
        }}
        onPointerCancel={() => setDrag(false)}
        onKeyDown={(e) => {
          const big = (max - min) / 10;
          const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step
            : e.key === 'PageUp' ? big : e.key === 'PageDown' ? -big : 0;
          if (e.key === 'Home') set(min);
          else if (e.key === 'End') set(max);
          else if (d) set(p.value + d * (e.shiftKey ? 5 : 1));
          else return;
          e.preventDefault();
        }}
      >
        <div class="ev-slider__track"><div class="ev-slider__fill" /></div>
        {!!p.ticks && <div class="ev-slider__ticks" style={{ '--ticks': String(p.ticks) } as CSSProperties} />}
        <div class="ev-slider__glow" />
        <div class="ev-slider__thumb" />
      </div>
      {text != null && <span class="ev-slider__value">{text}</span>}
    </div>
  );
}

// ───────────────────────────────────────────────────────────── Select
export interface SelectOption<T extends string | number> {
  value: T;
  label: ComponentChildren;
  /** Leading icon. */
  icon?: ComponentChildren;
  /** Right-aligned secondary text. */
  hint?: ComponentChildren;
  disabled?: boolean;
}

export interface SelectProps<T extends string | number> {
  value: T | null;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  size?: 'sm' | 'md';
  block?: boolean;
  tone?: Tone;
  disabled?: boolean;
  class?: string;
  style?: CSSProperties;
  'aria-label'?: string;
}

export function Select<T extends string | number>(p: SelectProps<T>): VNode {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(0);
  const [pos, setPos] = useState<{ x: number; y: number; w: number; up: boolean } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const host = useOverlayHost();
  const play = useUiSound();
  const id = useUid('ev-select');
  const current = p.options.find((o) => o.value === p.value) ?? null;

  const openMenu = (): void => {
    if (p.disabled) return;
    setFocus(Math.max(0, p.options.findIndex((o) => o.value === p.value)));
    setOpen(true);
    play('click');
  };
  const close = (refocus = true): void => {
    setOpen(false);
    if (refocus) btn.current?.focus();
  };
  const choose = (o: SelectOption<T>): void => {
    if (o.disabled) {
      play('error');
      return;
    }
    play('confirm');
    close();
    if (o.value !== p.value) p.onChange(o.value);
  };
  const move = (d: number): void => {
    const n = p.options.length;
    if (!n) return;
    let i = focus;
    for (let k = 0; k < n; k++) {
      i = (i + d + n) % n;
      if (!p.options[i].disabled) break;
    }
    setFocus(i);
    play('hover');
  };

  useOutsidePointer(() => [btn.current, menu.current], () => close(false), open);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const b = btn.current;
    const m = menu.current;
    if (!b || !m) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const r = b.getBoundingClientRect();
    const w = Math.max(r.width, m.offsetWidth);
    const f = placeFloating(r, w, m.offsetHeight, 'bottom-start', rem * 0.25, host.getBoundingClientRect(), rem * 0.5);
    setPos({ x: f.x, y: f.y, w: r.width, up: f.placement.startsWith('top') });
  }, [open, host, p.options.length]);

  useEffect(() => {
    if (!open) return;
    const on = (): void => close(false);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, [open]);

  return (
    <>
      <button
        ref={btn}
        type="button"
        class={cx('ev-select ev-cb', `ev-tone-${p.tone ?? 'cyan'}`, open && 'is-open', p.size === 'sm' && 'ev-select--sm', p.block && 'ev-select--block', p.class)}
        style={p.style}
        disabled={p.disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        aria-label={p['aria-label']}
        onPointerEnter={() => !p.disabled && play('hover')}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={(e) => {
          if (!open) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              openMenu();
            }
            return;
          }
          if (e.key === 'ArrowDown') move(1);
          else if (e.key === 'ArrowUp') move(-1);
          else if (e.key === 'Enter' || e.key === ' ') {
            const o = p.options[focus];
            if (o) choose(o);
          } else if (e.key === 'Escape' || e.key === 'Tab') close();
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <span class="ev-select__value">
          {current ? <>{current.icon}{current.label}</> : <span class="ev-select__placeholder">{p.placeholder ?? 'Select…'}</span>}
        </span>
        <svg class="ev-select__chev" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M1.5 3.2 5 6.8l3.5-3.6" /></svg>
      </button>
      {open && (
        <Portal>
          <div
            ref={menu}
            id={id}
            role="listbox"
            class={cx('ev-menu ev-cb', `ev-tone-${p.tone ?? 'cyan'}`, pos?.up && 'ev-menu--up')}
            style={{ transform: `translate3d(${pos?.x ?? -9999}px, ${pos?.y ?? -9999}px, 0)`, minWidth: pos ? `${pos.w}px` : undefined, visibility: pos ? 'visible' : 'hidden' }}
          >
            <div class="ev-menu__list">
              {p.options.map((o, i) => (
                <div
                  key={String(o.value)}
                  role="option"
                  aria-selected={o.value === p.value}
                  class={cx('ev-menu__item', i === focus && 'is-focus', o.value === p.value && 'is-selected', o.disabled && 'is-disabled')}
                  onPointerEnter={() => setFocus(i)}
                  onClick={() => choose(o)}
                >
                  {o.icon}
                  <span>{o.label}</span>
                  {o.hint != null && <span class="ev-menu__hint">{o.hint}</span>}
                  <svg class="ev-menu__check" viewBox="0 0 12 12" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 6.4 4.8 9 10 3" /></svg>
                </div>
              ))}
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}

// ───────────────────────────────────────────────────────────── SegmentedControl
export interface SegmentOption<T extends string | number> {
  value: T;
  label?: ComponentChildren;
  icon?: ComponentChildren;
  disabled?: boolean;
  'aria-label'?: string;
}

export interface SegmentedControlProps<T extends string | number> {
  value: T;
  options: readonly SegmentOption<T>[];
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  block?: boolean;
  tone?: Tone;
  class?: string;
  'aria-label'?: string;
}

/** Tracks the offset/size of the active child so a thumb can slide under it. */
function useActiveRect(index: number, deps: unknown[]): { ref: { current: HTMLDivElement | null }; rect: { x: number; w: number } | null } {
  const ref = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const measure = (): void => {
      const el = host.querySelectorAll<HTMLElement>('[data-seg]')[index];
      setRect(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, ...deps]);
  return { ref, rect };
}

export function SegmentedControl<T extends string | number>(p: SegmentedControlProps<T>): VNode {
  const play = useUiSound();
  const index = p.options.findIndex((o) => o.value === p.value);
  const { ref, rect } = useActiveRect(index, [p.options.length, p.size]);
  const thumb: CSSProperties | undefined = rect ? { transform: `translateX(${rect.x}px)`, width: `${rect.w}px` } : undefined;
  return (
    <div ref={ref} role="radiogroup" aria-label={p['aria-label']} class={cx('ev-seg ev-cb', `ev-tone-${p.tone ?? 'cyan'}`, p.size === 'sm' && 'ev-seg--sm', p.block && 'ev-seg--block', p.class)}>
      {rect && <i class="ev-seg__glow" style={thumb} />}
      {rect && <i class="ev-seg__thumb" style={thumb} />}
      {p.options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          data-seg=""
          role="radio"
          aria-checked={o.value === p.value}
          aria-label={o['aria-label']}
          disabled={o.disabled}
          class={cx('ev-seg__opt', o.value === p.value && 'is-active')}
          onPointerEnter={() => !o.disabled && o.value !== p.value && play('hover')}
          onClick={() => {
            if (o.value === p.value) return;
            play('click');
            p.onChange(o.value);
          }}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────────────────────────────────────────── Tabs
export interface TabDef<T extends string> {
  id: T;
  label: ComponentChildren;
  icon?: ComponentChildren;
  badge?: ComponentChildren;
  disabled?: boolean;
}

export interface TabsProps<T extends string> {
  tabs: readonly TabDef<T>[];
  active: T;
  onChange: (id: T) => void;
  /** Show prev/next keycaps at the ends, e.g. ['Q', 'E'] (display only; bind with useHotkey + `cycleTab`). */
  keys?: [string, string];
  size?: 'sm' | 'md';
  tone?: Tone;
  class?: string;
}

/** Next/previous enabled tab id (wraps) — pair with useHotkey for Q/E tab switching. */
export function cycleTab<T extends string>(tabs: readonly TabDef<T>[], active: T, dir: 1 | -1): T {
  const n = tabs.length;
  let i = Math.max(0, tabs.findIndex((t) => t.id === active));
  for (let k = 0; k < n; k++) {
    i = (i + dir + n) % n;
    if (!tabs[i].disabled) return tabs[i].id;
  }
  return active;
}

export function Tabs<T extends string>(p: TabsProps<T>): VNode {
  const play = useUiSound();
  const index = p.tabs.findIndex((t) => t.id === p.active);
  const { ref, rect } = useActiveRect(index, [p.tabs.length, p.size]);
  const go = (id: T): void => {
    if (id === p.active) return;
    play('click');
    p.onChange(id);
  };
  return (
    <div class={cx('ev-tabs', `ev-tone-${p.tone ?? 'cyan'}`, p.size === 'sm' && 'ev-tabs--sm', p.class)} role="tablist">
      {p.keys && <span class="ev-tabs__key ev-hit" onClick={() => go(cycleTab(p.tabs, p.active, -1))}><kbd class="ev-keycap ev-keycap--sm">{p.keys[0]}</kbd></span>}
      <div class="ev-tabs__list" ref={ref}>
        {p.tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            data-seg=""
            role="tab"
            aria-selected={t.id === p.active}
            disabled={t.disabled}
            class={cx('ev-tab', t.id === p.active && 'is-active')}
            onPointerEnter={() => !t.disabled && t.id !== p.active && play('hover')}
            onClick={() => go(t.id)}
          >
            {t.icon != null && <span class="ev-tab__icon">{t.icon}</span>}
            <span>{t.label}</span>
            {t.badge != null && <span class="ev-tab__badge">{t.badge}</span>}
          </button>
        ))}
        {rect && <i class="ev-tabs__ink" style={{ transform: `translateX(${rect.x}px)`, width: `${rect.w}px` }} />}
      </div>
      {p.keys && <span class="ev-tabs__key ev-hit" onClick={() => go(cycleTab(p.tabs, p.active, 1))}><kbd class="ev-keycap ev-keycap--sm">{p.keys[1]}</kbd></span>}
    </div>
  );
}

// ───────────────────────────────────────────────────────────── TextInput
export interface TextInputProps {
  value: string;
  onInput: (value: string) => void;
  /** Enter pressed (single-line) or Ctrl+Enter (multiline). */
  onSubmit?: (value: string) => void;
  placeholder?: string;
  icon?: ComponentChildren;
  /** Content after the field (send button, keycap…). */
  trailing?: ComponentChildren;
  /** Number of rows → renders a textarea. */
  rows?: number;
  maxLength?: number;
  mono?: boolean;
  size?: 'sm' | 'md';
  block?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  tone?: Tone;
  class?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  'aria-label'?: string;
}

export function TextInput(p: TextInputProps): VNode {
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (p.autoFocus) ref.current?.focus();
  }, [p.autoFocus]);
  const common = {
    ref,
    class: 'ev-input__field',
    value: p.value,
    placeholder: p.placeholder,
    maxLength: p.maxLength,
    disabled: p.disabled,
    spellcheck: false,
    autocomplete: 'off',
    'aria-label': p['aria-label'] ?? p.placeholder,
    onInput: (e: Event) => p.onInput((e.currentTarget as HTMLInputElement).value),
    onFocus: p.onFocus,
    onBlur: p.onBlur,
    onKeyDown: (e: KeyboardEvent) => {
      // typing must never trigger game hotkeys
      e.stopPropagation();
      if (e.key === 'Enter' && (!p.rows || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        p.onSubmit?.(p.value);
      } else if (e.key === 'Escape') {
        (e.currentTarget as HTMLElement).blur();
      }
    },
    // keyup goes through: the camera has to hear that a key pressed before the focus came here was let go
  };
  return (
    <label class={cx('ev-input ev-cb', `ev-tone-${p.tone ?? 'cyan'}`, p.rows && 'ev-input--area', p.mono && 'ev-input--mono', p.size === 'sm' && 'ev-input--sm', p.block && 'ev-input--block', p.invalid && 'is-invalid', p.disabled && 'is-disabled', p.class)}>
      {p.icon != null && <span class="ev-input__icon">{p.icon}</span>}
      {p.rows ? <textarea {...common} rows={p.rows} /> : <input {...common} type="text" />}
      {p.trailing}
    </label>
  );
}

// ───────────────────────────────────────────────────────────── SecretInput
export interface SecretInputProps {
  /** Is anything in it? 0 or false empties the field. */
  filled: number | boolean;
  /** What is in it when it appears. */
  initial: () => string;
  onInput: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
  maxLength?: number;
  block?: boolean;
  invalid?: boolean;
  'aria-label'?: string;
}

/**
 * Dots instead of letters, for an API key. The text is only in the field itself: never in a prop, which Preact would keep. It is a text field
 * with dots drawn over it, because Chrome offers to store whatever stands in a password field, whatever `autocomplete` says.
 */
export function SecretInput(p: SecretInputProps): VNode {
  const ref = useRef<HTMLInputElement>(null);
  const dots = typeof CSS === 'undefined' || CSS.supports('-webkit-text-security', 'disc');
  useLayoutEffect(() => {
    const el = ref.current!;
    el.value = p.initial();
    return () => { el.value = ''; };
  }, []);
  useLayoutEffect(() => { if (!p.filled && ref.current) ref.current.value = ''; }, [p.filled]);
  return (
    <label class={cx('ev-input ev-cb ev-input--mono ev-tone-cyan', p.block && 'ev-input--block', p.invalid && 'is-invalid')}>
      <input ref={ref} class="ev-input__field ev-input__field--secret" {...({ type: dots ? 'text' : 'password' } as { type: 'text' })} style={{ '-webkit-text-security': 'disc' }} placeholder={p.placeholder} maxLength={p.maxLength}
        spellcheck={false} autocomplete="off" autocapitalize="off" data-1p-ignore="" data-lpignore="true" data-bwignore="" data-form-type="other" aria-label={p['aria-label']}
        onInput={(e) => p.onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          e.stopPropagation(); // typing must never trigger game hotkeys
          if (e.key === 'Enter') { e.preventDefault(); p.onSubmit?.(); } else if (e.key === 'Escape') e.currentTarget.blur();
        }} />
    </label>
  );
}

// ───────────────────────────────────────────────────────────── Field
export interface FieldProps {
  label: ComponentChildren;
  hint?: ComponentChildren;
  /** Label above the control instead of beside it. */
  stack?: boolean;
  children: ComponentChildren;
  class?: string;
}

/** Label + control row for settings-style forms. */
export function Field(p: FieldProps): VNode {
  return (
    <div class={cx('ev-field', p.stack && 'ev-field--stack', p.class)}>
      <div class="ev-field__text">
        <span class="ev-field__label">{p.label}</span>
        {p.hint != null && <span class="ev-field__hint">{p.hint}</span>}
      </div>
      <div class="ev-field__control">{p.children}</div>
    </div>
  );
}
