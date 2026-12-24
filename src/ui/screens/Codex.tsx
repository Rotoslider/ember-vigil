/** STUB — codex: towers and Chorus entries. */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { ENEMY_KINDS, TOWER_KINDS } from '../../core/types';
import { Panel, ScreenShell, ScrollArea, Tabs, cycleTab } from '../components';
import type { TabDef } from '../components';
import { EnemyIcon, Icon, TowerIcon } from '../icons';
import { useBridge, useHotkey } from '../lib';

type TabId = 'tower' | 'enemy';
const TABS: TabDef<TabId>[] = [
  { id: 'tower', label: 'Towers', icon: <Icon name="build" /> },
  { id: 'enemy', label: 'Chorus', icon: <Icon name="chorus" /> },
];

export function Codex(): VNode {
  const { state, commands: cmd } = useBridge();
  const [tab, setTab] = useState<TabId>('tower');
  useHotkey('q', () => setTab(cycleTab(TABS, tab, -1)));
  useHotkey('e', () => setTab(cycleTab(TABS, tab, 1)));
  const known = new Set(state.profile.value.codex);
  const kinds: readonly string[] = tab === 'tower' ? TOWER_KINDS : ENEMY_KINDS;
  return (
    <ScreenShell title="Codex" kicker="Vigil OS // Archive" onBack={() => cmd.goto('title')} aside={<Tabs tabs={TABS} active={tab} onChange={setTab} keys={['Q', 'E']} />}>
      <ScrollArea class="ev-grow">
        <div class="ev-grid-auto">
          {kinds.map((k) => {
            const open = known.has(`${tab}:${k}`);
            return (
              <Panel key={k} cut="sm" tone={!open ? 'steel' : tab === 'tower' ? 'cyan' : 'violet'}>
                <div class="ev-row ev-gap-4">
                  {!open ? <Icon name="lock" size={2.5} class="ev-t-mute" />
                    : tab === 'tower' ? <TowerIcon kind={k as (typeof TOWER_KINDS)[number]} size={2.5} class="ev-t-tone" />
                      : <EnemyIcon kind={k as (typeof ENEMY_KINDS)[number]} size={2.5} class="ev-t-tone" />}
                  <span class="ev-t-heading">{open ? k : 'Unrecorded'}</span>
                </div>
              </Panel>
            );
          })}
        </div>
      </ScrollArea>
    </ScreenShell>
  );
}
