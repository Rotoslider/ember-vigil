/**
 * Button / IconButton.
 *   <Button variant="primary" keycap="Space" onClick={cmd.callNextWave}>Call wave</Button>
 *   <Button variant="ghost" icon={<Icon name="back" />}>Back</Button>
 *   <Button variant="danger" size="sm">Sell</Button>
 *   <IconButton icon={<Icon name="pause" />} label="Pause" keycap="P" active={paused} onClick={cmd.togglePause} />
 * Hover/click sounds go through `commands.uiSound` automatically (override with `sound`).
 */
import type { ComponentChildren, CSSProperties, Ref, VNode } from 'preact';
import { cx } from '../lib/cx';
import { useUiSound } from '../lib/bridge';
import type { UiSoundId } from '../lib/bridge';
import type { Tone } from '../theme/tokens';
import { Keycap } from './Keycap';
import { Tooltip } from './Tooltip';
import type { Placement } from '../lib/overlay';
import './controls.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ControlSize = 'sm' | 'md' | 'lg';

export interface ButtonProps {
  /** primary = solid luminous call-to-action; secondary (default) = glass plate; ghost = text only; danger = red. */
  variant?: ButtonVariant;
  tone?: Tone;
  size?: ControlSize;
  icon?: ComponentChildren;
  iconRight?: ComponentChildren;
  /** Keyboard hint shown inside the button (display only — bind it with useHotkey). */
  keycap?: string;
  disabled?: boolean;
  /** Toggled-on look. */
  active?: boolean;
  /** Shows a spinner and blocks clicks. */
  busy?: boolean;
  /** Stretch to the container width. */
  block?: boolean;
  /** Click sound id, or false for silence. Default: 'confirm' for primary, 'click' otherwise. */
  sound?: UiSoundId | false;
  /** Rich tooltip content. */
  tooltip?: ComponentChildren;
  tooltipPlacement?: Placement;
  type?: 'button' | 'submit';
  onClick?: (e: MouseEvent) => void;
  class?: string;
  style?: CSSProperties;
  elRef?: Ref<HTMLButtonElement>;
  children?: ComponentChildren;
  'aria-label'?: string;
}

export function Button(p: ButtonProps): VNode {
  const play = useUiSound();
  const variant = p.variant ?? 'secondary';
  const blocked = p.disabled || p.busy;
  const btn = (
    <button
      ref={p.elRef}
      type={p.type ?? 'button'}
      class={cx(
        'ev-btn ev-cb', `ev-btn--${variant}`, `ev-btn--${p.size ?? 'md'}`,
        p.tone ? `ev-tone-${p.tone}` : variant === 'danger' && 'ev-tone-red',
        p.active && 'is-active', p.busy && 'is-busy', p.block && 'ev-btn--block', p.class,
      )}
      style={p.style}
      disabled={p.disabled}
      aria-disabled={blocked || undefined}
      aria-pressed={p.active}
      aria-label={p['aria-label']}
      onPointerEnter={() => !blocked && play('hover')}
      onClick={(e) => {
        if (blocked) {
          e.preventDefault();
          return;
        }
        if (p.sound !== false) play(p.sound ?? (variant === 'primary' ? 'confirm' : 'click'));
        p.onClick?.(e);
      }}
    >
      <span class="ev-btn__sheen" aria-hidden="true" />
      {p.busy ? <span class="ev-btn__icon"><span class="ev-spinner" /></span> : p.icon != null && <span class="ev-btn__icon">{p.icon}</span>}
      {p.children != null && <span class="ev-btn__label">{p.children}</span>}
      {p.iconRight != null && <span class="ev-btn__icon ev-btn__icon--right">{p.iconRight}</span>}
      {p.keycap && <Keycap k={p.keycap} size="sm" class="ev-btn__key" />}
    </button>
  );
  return p.tooltip != null ? <Tooltip content={p.tooltip} placement={p.tooltipPlacement}>{btn}</Tooltip> : btn;
}

export interface IconButtonProps {
  icon: ComponentChildren;
  /** Accessible name; also the tooltip unless `tooltip` is given (or `tooltip={false}`). */
  label: string;
  tooltip?: ComponentChildren | false;
  tooltipPlacement?: Placement;
  variant?: 'secondary' | 'ghost' | 'primary' | 'danger';
  tone?: Tone;
  size?: ControlSize;
  /** Small keycap pinned to the corner. */
  keycap?: string;
  /** Small counter/dot pinned to the top-right corner. */
  badge?: ComponentChildren;
  active?: boolean;
  disabled?: boolean;
  sound?: UiSoundId | false;
  onClick?: (e: MouseEvent) => void;
  class?: string;
  style?: CSSProperties;
  elRef?: Ref<HTMLButtonElement>;
}

export function IconButton(p: IconButtonProps): VNode {
  const play = useUiSound();
  const variant = p.variant ?? 'secondary';
  const btn = (
    <button
      ref={p.elRef}
      type="button"
      class={cx(
        'ev-btn ev-iconbtn ev-cb', `ev-btn--${variant}`, `ev-iconbtn--${p.size ?? 'md'}`,
        p.tone ? `ev-tone-${p.tone}` : variant === 'danger' && 'ev-tone-red', p.active && 'is-active', p.class,
      )}
      style={p.style}
      disabled={p.disabled}
      aria-label={p.label}
      aria-pressed={p.active}
      onPointerEnter={() => !p.disabled && play('hover')}
      onClick={(e) => {
        if (p.disabled) return;
        if (p.sound !== false) play(p.sound ?? 'click');
        p.onClick?.(e);
      }}
    >
      <span class="ev-btn__sheen" aria-hidden="true" />
      <span class="ev-btn__icon">{p.icon}</span>
      {p.keycap && <Keycap k={p.keycap} size="sm" class="ev-iconbtn__key" />}
      {p.badge != null && <span class="ev-iconbtn__badge">{p.badge}</span>}
    </button>
  );
  if (p.tooltip === false) return btn;
  const tip = p.tooltip ?? (p.keycap ? <span class="ev-row ev-gap-2">{p.label}<Keycap k={p.keycap} size="sm" /></span> : p.label);
  return <Tooltip content={tip} placement={p.tooltipPlacement}>{btn}</Tooltip>;
}
