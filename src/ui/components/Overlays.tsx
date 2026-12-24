/**
 * Overlays: Modal, ToastStack / AlertStack (+ global `toast()` store and <Toaster/>), ScreenFx.
 *
 *   <Modal open={confirm} onClose={() => setConfirm(false)} title="Abandon mission?" tone="red"
 *          footer={<><Button variant="ghost" keycap="Esc" onClick={close}>Cancel</Button><Button variant="danger" onClick={quit}>Abandon</Button></>}>
 *     Progress since the last checkpoint will be lost.
 *   </Modal>
 *   <AlertStack items={hud.alerts} />                       // HudAlert[] straight from the bridge
 *   toast('Insufficient Insight', { level: 'warn' });       // anywhere; rendered by <Toaster/> in App
 */
import { signal } from '@preact/signals';
import type { ComponentChildren, VNode } from 'preact';
import { useContext, useEffect, useRef } from 'preact/hooks';
import { cx } from '../lib/cx';
import { useUiSound } from '../lib/bridge';
import { HotkeyScopeContext, useHotkey, useHotkeyScope, usePresence, usePresenceList } from '../lib/hooks';
import { Portal } from '../lib/overlay';
import { LEVEL_TONE } from '../theme/tokens';
import type { Tone } from '../theme/tokens';
import { Icon } from '../icons/Icon';
import type { IconName } from '../icons/Icon';
import { IconButton } from './Button';
import { Panel } from './Panel';
import './overlay.css';

// ───────────────────────────────────────────────────────────── Modal
export interface ModalProps {
  open: boolean;
  /** Called on Esc / scrim click / close button. Omit for a modal that must be answered. */
  onClose?: () => void;
  title?: ComponentChildren;
  kicker?: ComponentChildren;
  icon?: ComponentChildren;
  tone?: Tone;
  /** Width in rem (default 34). */
  width?: number;
  footer?: ComponentChildren;
  /** Scrim style: blur (default) dims + blurs the world, dim only darkens, none leaves it clear. */
  scrim?: 'blur' | 'dim' | 'none';
  /** Hide the header close button. */
  noClose?: boolean;
  class?: string;
  children?: ComponentChildren;
}

const TABBABLE = 'button:not(:disabled), [tabindex="0"], input, textarea';
/** The next stop for Tab among `n` controls, round and round; `at` is -1 while the dialog itself has the focus. */
export const nextStop = (n: number, at: number, back: boolean): number => (back ? (at <= 0 ? n - 1 : at - 1) : (at + 1) % n);

function ModalBody(p: ModalProps & { state: string }): VNode {
  const play = useUiSound();
  const depth = useContext(HotkeyScopeContext);
  const box = useRef<HTMLElement>(null);
  useHotkeyScope(depth, p.open);
  useHotkey('Escape', () => {
    if (!p.onClose) return false;
    play('back');
    p.onClose();
    return true;
  }, { allowInInput: true, enabled: p.open });
  // the screen behind the scrim must not hear the keyboard: take the focus and keep Tab inside
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = box.current;
    el?.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if (now && now !== document.body && !el?.contains(now)) return; // it has moved on
      if (prev?.isConnected && !prev.closest('[data-phase="leave"]')) prev.focus({ preventScroll: true });
    };
  }, []);
  useHotkey(['Tab', 'shift+Tab'], (e) => {
    const all = Array.from(box.current?.querySelectorAll<HTMLElement>(TABBABLE) ?? []).filter((x) => x.getClientRects().length > 0);
    all[nextStop(all.length, all.indexOf(document.activeElement as HTMLElement), e.shiftKey)]?.focus({ focusVisible: true } as FocusOptions);
  }, { allowInInput: true, repeat: true, enabled: p.open });
  return (
    <div class={cx('ev-modal-layer', `ev-modal-layer--${p.scrim ?? 'blur'}`)} data-state={p.state}>
      <div class="ev-modal__scrim ev-hit" onClick={() => { if (p.open && p.onClose) { play('back'); p.onClose(); } }} />
      <Panel
        elRef={box}
        variant="solid"
        cut="lg"
        tone={p.tone ?? 'cyan'}
        pad="lg"
        scan
        role="dialog"
        tabIndex={-1}
        class={cx('ev-modal', p.class)}
        style={{ width: `${p.width ?? 34}rem` }}
        title={p.title}
        kicker={p.kicker}
        icon={p.icon}
        actions={p.onClose && !p.noClose ? <IconButton variant="ghost" size="sm" icon={<Icon name="close" />} label="Close" tooltip={false} sound="back" onClick={p.onClose} /> : undefined}
        footer={p.footer}
      >
        {p.children}
      </Panel>
    </div>
  );
}

export function Modal(p: ModalProps): VNode | null {
  const pres = usePresence(p.open, 200);
  const depth = useContext(HotkeyScopeContext);
  if (!pres.mounted) return null;
  return (
    <Portal>
      <HotkeyScopeContext.Provider value={depth + 1}>
        <ModalBody {...p} state={pres.state} />
      </HotkeyScopeContext.Provider>
    </Portal>
  );
}

// ───────────────────────────────────────────────────────────── Toasts
export type ToastLevel = 'info' | 'warn' | 'danger' | 'good';

export interface ToastItem {
  id: number | string;
  text: ComponentChildren;
  title?: ComponentChildren;
  level?: ToastLevel;
  icon?: ComponentChildren;
}

const LEVEL_ICON: Record<ToastLevel, IconName> = { info: 'info', warn: 'warning', danger: 'danger', good: 'check' };

export interface ToastStackProps {
  items: readonly ToastItem[];
  /** Makes toasts clickable to dismiss. */
  onDismiss?: (id: number | string) => void;
  /** Items that lead somewhere: clicking one that `canPick` accepts calls `onPick`. */
  canPick?: (item: ToastItem) => boolean;
  onPick?: (item: ToastItem) => void;
  /** Hint shown on a pickable item. */
  pickLabel?: string;
  /** Alignment of the items inside the stack. */
  align?: 'start' | 'center' | 'end';
  /** Newest at the top (default) or bottom. */
  newest?: 'top' | 'bottom';
  /** Show at most this many (oldest dropped). */
  max?: number;
  class?: string;
}

/** A column of alert plates that slide in and collapse out. Position it with your own layout/class. */
export function ToastStack({ items, onDismiss, canPick, onPick, pickLabel, align = 'center', newest = 'top', max = 5, class: cls }: ToastStackProps): VNode {
  const visible = items.length > max ? items.slice(items.length - max) : items;
  const ordered = newest === 'top' ? [...visible].reverse() : visible;
  const present = usePresenceList(ordered, (t) => t.id, 320);
  return (
    <div class={cx('ev-toasts', `ev-toasts--${align}`, cls)} role="status" aria-live="polite">
      {present.map(({ item, key, leaving }) => {
        const level = item.level ?? 'info';
        const pick = !leaving && onPick != null && canPick?.(item) === true;
        return (
          <div key={key} class={cx('ev-toast-slot', leaving && 'is-leaving')}>
            <div
              class={cx('ev-toast ev-cb', `ev-tone-${LEVEL_TONE[level]}`, `ev-toast--${level}`, (onDismiss || pick) && 'ev-toast--click')}
              role={pick ? 'button' : undefined}
              onClick={pick ? () => onPick?.(item) : onDismiss ? () => onDismiss(item.id) : undefined}
            >
              <i class="ev-toast__flash" />
              <span class="ev-toast__icon">{item.icon ?? <Icon name={LEVEL_ICON[level]} />}</span>
              <div class="ev-toast__text">
                {item.title != null && <span class="ev-toast__title">{item.title}</span>}
                <span class="ev-toast__msg">{item.text}</span>
              </div>
              {pick && <span class="ev-toast__pick">{pickLabel}<Icon name="crosshair" /></span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Same component, named for HUD alerts (`HudAlert[]` is structurally a `ToastItem[]`). */
export const AlertStack = ToastStack;

// global store for menu-level notifications
export const toasts = signal<ToastItem[]>([]);
let toastSeq = 0;
/** Push a transient notification (rendered by <Toaster/>). Returns its id. */
export function toast(text: ComponentChildren, opts: { title?: ComponentChildren; level?: ToastLevel; icon?: ComponentChildren; ms?: number } = {}): number {
  const id = ++toastSeq;
  toasts.value = [...toasts.value, { id, text, title: opts.title, level: opts.level ?? 'info', icon: opts.icon }];
  setTimeout(() => dismissToast(id), opts.ms ?? 3800);
  return id;
}
export function dismissToast(id: number | string): void {
  toasts.value = toasts.value.filter((t) => t.id !== id);
}
/** Renders the global `toasts` store; mounted once by <App>. */
export function Toaster(): VNode {
  return (
    <div class="ev-toaster">
      <ToastStack items={toasts.value} onDismiss={dismissToast} align="center" newest="bottom" />
    </div>
  );
}

// ───────────────────────────────────────────────────────────── ScreenFx
export interface ScreenFxProps {
  scanlines?: boolean;
  noise?: boolean;
  vignette?: boolean;
  /** Slow refresh band rolling down the display. */
  roll?: boolean;
}

/** Full-UI display dressing (scanlines, grain, vignette). Pointer-transparent; mounted by <App>. */
export function ScreenFx({ scanlines = true, noise = true, vignette = true, roll = true }: ScreenFxProps): VNode {
  return (
    <div class="ev-screenfx" aria-hidden="true">
      {vignette && <i class="ev-screenfx__vignette" />}
      {roll && <i class="ev-screenfx__roll" />}
      {scanlines && <i class="ev-screenfx__scan" />}
      {noise && <i class="ev-screenfx__noise" />}
    </div>
  );
}
