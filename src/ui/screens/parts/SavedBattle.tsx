/**
 * The battle that was saved and left (the pause menu's "Save and leave"): what it is, the way back into it and a way to discard
 * it. On the title it shows whatever is saved; a mission screen shows it only when it is a battle of its own kind.
 */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { SavedBattleInfo } from '../../../core/ui';
import { Button } from '../../components';
import { Icon } from '../../icons';
import { cx, useBridge } from '../../lib';
import { savedFacts } from './saved';

export function SavedBattle({ only, class: cls }: { only?: SavedBattleInfo['mode']; class?: string }): VNode | null {
  const { state, commands: cmd } = useBridge();
  const b = state.saved.value;
  const [ask, setAsk] = useState(false);
  if (!b || (only && b.mode !== only)) return null;
  return (
    <div class={cx('ev-saved', b.refused && 'is-refused', cls)} data-saved={b.refused ? 'refused' : 'ready'}>
      <div class="ev-saved__text">
        <span class="ev-saved__label">{b.refused ? 'A saved battle' : 'A battle is waiting'}</span>
        <b class="ev-saved__name">{b.mission}</b>
        <span class="ev-saved__facts">{b.refused ?? savedFacts(b)}</span>
      </div>
      {!b.refused && !ask && <Button variant="primary" tone="amber" icon={<Icon name="play" />} onClick={() => cmd.resumeSaved()}>Resume</Button>}
      {ask
        ? <><Button variant="danger" onClick={() => { setAsk(false); cmd.discardSaved(); }}>Discard it</Button><Button variant="ghost" sound="back" onClick={() => setAsk(false)}>Keep it</Button></>
        : <Button variant="ghost" icon={<Icon name="close" />} onClick={() => setAsk(true)}>Discard</Button>}
    </div>
  );
}
