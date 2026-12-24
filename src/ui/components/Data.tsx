/**
 * Data display: Badge, Meter / ProgressBar, RadialMeter, StatRow, NumberTicker, Divider, SectionTitle, TypeText.
 *
 *   <Badge tone="amber" icon={<Icon name="warning" />}>Elite</Badge>
 *   <Meter value={boss.hp} secondary={boss.shield} tone="violet" size="lg" ghost label="THE CANTOR" valueText="62%" />
 *   <ProgressBar value={loading.progress} />
 *   <RadialMeter value={1 - a.cooldown / a.cooldownTotal} size={3.5}><AbilityIcon kind={a.kind} /></RadialMeter>
 *   <StatRow label="Damage" value="48" next="64" />
 *   <NumberTicker value={hud.flux} flash />
 */
import type { ComponentChildren, CSSProperties, VNode } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { cx } from '../lib/cx';
import { onFrame } from '../lib/hooks';
import { fmtInt } from '../lib/format';
import type { Tone } from '../theme/tokens';
import './data.css';
import './controls.css';

// ───────────────────────────────────────────────────────────── Badge
export interface BadgeProps {
  tone?: Tone;
  /** soft (default) = tinted plate; solid = filled; outline = edge only. */
  variant?: 'soft' | 'solid' | 'outline';
  size?: 'md' | 'lg';
  icon?: ComponentChildren;
  /** Leading status diamond; `pulse` animates it. */
  dot?: boolean;
  pulse?: boolean;
  class?: string;
  children?: ComponentChildren;
}

export function Badge(p: BadgeProps): VNode {
  return (
    <span class={cx('ev-badge ev-cb', `ev-tone-${p.tone ?? 'cyan'}`, p.variant && p.variant !== 'soft' && `ev-badge--${p.variant}`, p.size === 'lg' && 'ev-badge--lg', p.pulse && 'ev-badge--pulse', p.class)}>
      {(p.dot || p.pulse) && <i class="ev-badge__dot" />}
      {p.icon}
      {p.children}
    </span>
  );
}

// ───────────────────────────────────────────────────────────── Meter
export interface MeterProps {
  /** 0–1. */
  value: number;
  /** Optional overlay value 0–1 drawn as a thin bar on top (e.g. shield over hull). */
  secondary?: number;
  secondaryTone?: Tone;
  tone?: Tone;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Split into N cells (cores, charges, waves). */
  segments?: number;
  label?: ComponentChildren;
  valueText?: ComponentChildren;
  /** White trailing "damage ghost" that lags behind a falling value. */
  ghost?: boolean;
  /** Animated diagonal stripes (work in progress). */
  striped?: boolean;
  /** Unknown duration: a band sweeps the track. */
  indeterminate?: boolean;
  /** Pulse the fill (critical). */
  pulse?: boolean;
  /** Ruler ticks under the bar. */
  ticks?: boolean;
  class?: string;
  style?: CSSProperties;
}

const c01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);

export function Meter(p: MeterProps): VNode {
  const v = c01(p.value);
  const style = { '--v': String(v), '--v2': String(c01(p.secondary ?? 0)), '--segs': String(p.segments ?? 0), ...(p.style as Record<string, string> | undefined) } as CSSProperties;
  return (
    <div
      class={cx('ev-meter', `ev-tone-${p.tone ?? 'cyan'}`, `ev-meter--${p.size ?? 'md'}`, p.segments && 'ev-meter--seg', p.striped && 'ev-meter--striped', p.indeterminate && 'ev-meter--indet', p.pulse && 'ev-meter--pulse', p.class)}
      style={style}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={p.indeterminate ? undefined : v}
    >
      {(p.label != null || p.valueText != null) && (
        <div class="ev-meter__head">
          <span class="ev-meter__label">{p.label}</span>
          <span class="ev-meter__value">{p.valueText}</span>
        </div>
      )}
      <div class="ev-meter__track">
        <div class="ev-meter__cells">
          {p.ghost && <i class="ev-meter__ghost" />}
          <i class="ev-meter__fill" />
          {p.secondary != null && <i class={cx('ev-meter__second', `ev-tone-${p.secondaryTone ?? 'cyan'}`)} />}
        </div>
        {!p.segments && !p.indeterminate && v > 0.005 && v < 0.995 && <i class="ev-meter__cap" />}
      </div>
      {p.ticks && <div class="ev-meter__ticks" />}
    </div>
  );
}

/** Meter preset for loading / build progress. */
export function ProgressBar(p: MeterProps): VNode {
  return <Meter striped {...p} />;
}

// ───────────────────────────────────────────────────────────── RadialMeter
export interface RadialMeterProps {
  /** 0–1 filled fraction (clockwise from 12 o'clock). */
  value: number;
  /** Diameter in rem. */
  size?: number;
  /** Stroke thickness in rem. */
  thickness?: number;
  tone?: Tone;
  /** Dark pie that shrinks as value → 1 (ability cooldown look) instead of a ring. */
  pie?: boolean;
  class?: string;
  children?: ComponentChildren;
}

export function RadialMeter({ value, size = 3, thickness = 0.1875, tone, pie, class: cls, children }: RadialMeterProps): VNode {
  const v = c01(value);
  const r = 50 - (thickness / size) * 50;
  const circ = 2 * Math.PI * r;
  const sw = (thickness / size) * 100;
  return (
    <div class={cx('ev-radial', `ev-tone-${tone ?? 'cyan'}`, v >= 1 && 'is-full', cls)} style={{ width: `${size}rem`, height: `${size}rem`, '--v': String(v) } as CSSProperties}>
      {pie && <i class="ev-radial__pie" />}
      <svg viewBox="0 0 100 100" class="ev-radial__svg" aria-hidden="true">
        <circle cx="50" cy="50" r={r} class="ev-radial__track" stroke-width={sw} />
        <circle cx="50" cy="50" r={r} class="ev-radial__arc" stroke-width={sw} stroke-dasharray={`${circ * v} ${circ}`} transform="rotate(-90 50 50)" />
      </svg>
      <div class="ev-radial__content">{children}</div>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── StatRow
export interface StatRowProps {
  label: ComponentChildren;
  value: ComponentChildren;
  /** Value after the next upgrade (shown as "→ next" in green). */
  next?: ComponentChildren;
  icon?: ComponentChildren;
  unit?: ComponentChildren;
  tone?: Tone;
  /** Tighter row. */
  dense?: boolean;
  class?: string;
}

export function StatRow(p: StatRowProps): VNode {
  return (
    <div class={cx('ev-stat', p.tone && `ev-tone-${p.tone}`, p.dense && 'ev-stat--dense', p.class)}>
      {p.icon != null && <span class="ev-stat__icon">{p.icon}</span>}
      <span class="ev-stat__label">{p.label}</span>
      <i class="ev-stat__lead" />
      <span class="ev-stat__value">
        {p.value}
        {p.unit != null && <span class="ev-stat__unit">{p.unit}</span>}
      </span>
      {p.next != null && (
        <span class="ev-stat__next">
          <svg viewBox="0 0 12 8" width="0.75em" height="0.5em" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M0 4h10M7 1l3 3-3 3" /></svg>
          {p.next}
        </span>
      )}
    </div>
  );
}

// ───────────────────────────────────────────────────────────── NumberTicker
export interface NumberTickerProps {
  value: number;
  /** Tween duration in ms (default 480). */
  duration?: number;
  format?: (v: number) => string;
  /** Briefly tint green/red when the value rises/falls. */
  flash?: boolean;
  /** Count up from this on first mount (default: show the value immediately). */
  from?: number;
  class?: string;
}

const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

/** Animated counting number. Tweens in the DOM (no re-renders); tabular figures recommended. */
export function NumberTicker({ value, duration = 480, format = fmtInt, flash, from, class: cls }: NumberTickerProps): VNode {
  const el = useRef<HTMLSpanElement>(null);
  const shown = useRef(from ?? value);
  const fmt = useRef(format);
  fmt.current = format;
  const stop = useRef<(() => void) | null>(null);
  const flashT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => {
    if (el.current) el.current.textContent = fmt.current(shown.current);
  }, []);
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const start = shown.current;
    const delta = value - start;
    if (delta === 0) {
      node.textContent = fmt.current(value);
      return;
    }
    if (flash) {
      node.classList.remove('is-up', 'is-down');
      void node.offsetWidth;
      node.classList.add(delta > 0 ? 'is-up' : 'is-down');
      clearTimeout(flashT.current);
      flashT.current = setTimeout(() => node.classList.remove('is-up', 'is-down'), 620);
    }
    let t = 0;
    stop.current?.();
    const off = onFrame((dt) => {
      t += (dt * 1000) / Math.max(1, duration);
      shown.current = t >= 1 ? value : start + delta * easeOutExpo(t);
      node.textContent = fmt.current(shown.current);
      if (t >= 1) {
        off();
        stop.current = null;
      }
    });
    stop.current = off;
    return off;
  }, [value, duration, flash]);
  useEffect(() => () => clearTimeout(flashT.current), []);
  return <span ref={el} class={cx('ev-ticker', cls)} />;
}

// ───────────────────────────────────────────────────────────── Divider / SectionTitle
export function Divider({ label, tone, class: cls }: { label?: ComponentChildren; tone?: Tone; class?: string }): VNode {
  if (label == null) return <hr class={cx('ev-rule', tone && `ev-tone-${tone}`, cls)} />;
  return (
    <div class={cx('ev-divider', tone && `ev-tone-${tone}`, cls)}>
      <span class="ev-divider__label">{label}</span>
      <i class="ev-rule ev-grow" />
    </div>
  );
}

export interface SectionTitleProps {
  children: ComponentChildren;
  /** Small tracked line above. */
  kicker?: ComponentChildren;
  /** Right-aligned content on the title line. */
  aside?: ComponentChildren;
  size?: 'sm' | 'md' | 'lg';
  tone?: Tone;
  class?: string;
}

/** Heading block with tone marker and trailing rule. */
export function SectionTitle(p: SectionTitleProps): VNode {
  return (
    <div class={cx('ev-section', `ev-section--${p.size ?? 'md'}`, p.tone && `ev-tone-${p.tone}`, p.class)}>
      {p.kicker != null && <span class="ev-section__kicker">{p.kicker}</span>}
      <div class="ev-section__line">
        <i class="ev-section__mark" />
        <h2 class="ev-section__title">{p.children}</h2>
        <i class="ev-rule ev-grow" />
        {p.aside != null && <span class="ev-section__aside">{p.aside}</span>}
      </div>
    </div>
  );
}

// ───────────────────────────────────────────────────────────── TypeText
export interface TypeTextProps {
  text: string;
  /** Characters per second (default 60). */
  cps?: number;
  /** Start delay ms. */
  delay?: number;
  /** Show a block caret while typing. */
  caret?: boolean;
  onDone?: () => void;
  class?: string;
}

/** Typewriter reveal for comms lines and logs. Layout is reserved up-front (no reflow while typing). */
export function TypeText({ text, cps = 60, delay = 0, caret = true, onDone, class: cls }: TypeTextProps): VNode {
  const [n, setN] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    setN(0);
    let acc = -delay / 1000;
    let shown = 0;
    const off = onFrame((dt) => {
      acc += dt;
      const want = Math.min(text.length, Math.floor(Math.max(0, acc) * cps));
      if (want !== shown) {
        shown = want;
        setN(want);
      }
      if (want >= text.length) {
        off();
        done.current?.();
      }
    });
    return off;
  }, [text, cps, delay]);
  return (
    <span class={cx('ev-type', cls)} aria-label={text}>
      <span aria-hidden="true">{text.slice(0, n)}</span>
      {caret && n < text.length && <i class="ev-type__caret" />}
      <span class="ev-type__rest" aria-hidden="true">{text.slice(n)}</span>
    </span>
  );
}

/** Three pulsing blocks: "thinking…". */
export function ThinkingDots({ class: cls }: { class?: string }): VNode {
  return <span class={cx('ev-dots', cls)} aria-label="working"><i /><i /><i /></span>;
}
export function Spinner({ class: cls }: { class?: string }): VNode {
  return <span class={cx('ev-spinner', cls)} aria-label="loading" />;
}
