/** STUB — tech list by branch. */
import type { VNode } from 'preact';
import type { TechDef } from '../../core/types';
import { Badge, Button, Panel, ScreenShell } from '../components';
import { Icon } from '../icons';
import { useBridge } from '../lib';

const BRANCHES: TechDef['branch'][] = ['ordnance', 'engineering', 'hearth', 'command'];

export function Tech(): VNode {
  const { state, commands: cmd } = useBridge();
  const prof = state.profile.value;
  return (
    <ScreenShell title="Tech" kicker="Vigil OS // Research" onBack={() => cmd.goto('title')} aside={<Badge tone="amber" size="lg" icon={<Icon name="insight" />}>{prof.insight} insight</Badge>}>
      <div class="ev-cols" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        {BRANCHES.map((br, bi) => (
          <Panel key={br} title={br} reveal={bi}>
            <div class="ev-col ev-gap-4">
              {state.tech.value.filter((t) => t.branch === br).map((t) => {
                const owned = prof.tech.includes(t.id);
                const ready = (t.requires ?? []).every((r) => prof.tech.includes(r));
                return (
                  <div key={t.id} class="ev-col ev-gap-2">
                    <span class={`ev-t-heading ${owned ? 'ev-t-hi' : 'ev-t-dim'}`}>{t.name}</span>
                    <p class="ev-t-body-sm ev-t-dim">{t.description}</p>
                    {owned ? <div><Badge tone="green" icon={<Icon name="check" />}>Owned</Badge></div>
                      : <Button size="sm" icon={<Icon name={ready ? 'insight' : 'lock'} />} disabled={!ready || prof.insight < t.cost} onClick={() => cmd.buyTech(t.id)}>{t.cost}</Button>}
                  </div>
                );
              })}
            </div>
          </Panel>
        ))}
      </div>
    </ScreenShell>
  );
}
