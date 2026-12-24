/**
 * ScreenShell — standard frame for full menu screens: title block (top-left), optional header
 * extras (top-right), content, and a footer bar of key hints. Fills the screen; only its
 * panels/buttons capture the pointer.
 *
 *   <ScreenShell title="Settings" kicker="VIGIL OS // CONFIG" onBack={() => cmd.goto('title')}
 *                hints={<KeyHint k="Q" label="Prev tab" />} aside={<Badge>…</Badge>}>
 *     <Panel>…</Panel>
 *   </ScreenShell>
 */
import type { ComponentChildren, VNode } from 'preact';
import { cx } from '../lib/cx';
import { useUiSound } from '../lib/bridge';
import { useHotkey } from '../lib/hooks';
import type { Tone } from '../theme/tokens';
import { Icon } from '../icons/Icon';
import { Button } from './Button';
import { KeyHint } from './Keycap';
import './screen.css';

export interface ScreenShellProps {
  title: ComponentChildren;
  kicker?: ComponentChildren;
  /** Sub-line under the title. */
  subtitle?: ComponentChildren;
  /** Top-right header content. */
  aside?: ComponentChildren;
  /** Back action: renders a back button + Esc hint and binds Escape. */
  onBack?: () => void;
  backLabel?: string;
  /** Extra footer hints (KeyHint elements). */
  hints?: ComponentChildren;
  /** Right side of the footer (primary actions). */
  actions?: ComponentChildren;
  tone?: Tone;
  /** Darken the 3D world behind the screen: none | soft | heavy (default soft). */
  veil?: 'none' | 'soft' | 'heavy';
  /** Max content width in rem (default: full). */
  width?: number;
  class?: string;
  children?: ComponentChildren;
}

export function ScreenShell(p: ScreenShellProps): VNode {
  const play = useUiSound();
  const back = (): void => {
    if (!p.onBack) return;
    play('back');
    p.onBack();
  };
  useHotkey('Escape', back, { enabled: !!p.onBack });
  return (
    <div class={cx('ev-shell', `ev-tone-${p.tone ?? 'cyan'}`, `ev-shell--veil-${p.veil ?? 'soft'}`, p.class)}>
      <i class="ev-shell__veil" />
      <header class="ev-shell__head">
        <div class="ev-shell__titles">
          {p.kicker != null && <span class="ev-shell__kicker ev-reveal ev-reveal--left">{p.kicker}</span>}
          <h1 class="ev-shell__title ev-reveal ev-reveal--left" style={{ '--i': 1 }}>
            <i class="ev-shell__mark" />
            {p.title}
          </h1>
          {p.subtitle != null && <span class="ev-shell__subtitle ev-reveal ev-reveal--left" style={{ '--i': 2 }}>{p.subtitle}</span>}
        </div>
        {p.aside != null && <div class="ev-shell__aside ev-reveal ev-reveal--right">{p.aside}</div>}
      </header>
      <main class="ev-shell__main" style={p.width ? { maxWidth: `${p.width}rem` } : undefined}>{p.children}</main>
      <footer class="ev-shell__foot">
        <div class="ev-shell__hints">
          {p.onBack && <Button variant="ghost" size="sm" icon={<Icon name="back" />} keycap="Esc" sound={false} onClick={back}>{p.backLabel ?? 'Back'}</Button>}
          {p.hints}
        </div>
        <div class="ev-shell__actions">{p.actions}</div>
      </footer>
    </div>
  );
}

export { KeyHint };
