/** STUB — title menu. */
import type { VNode } from 'preact';
import type { Screen } from '../../core/ui';
import { Badge, Button, Panel } from '../components';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { useBridge } from '../lib';

const MENU: [Screen, string, IconName][] = [
  ['skirmish', 'Skirmish', 'skirmish'], ['expansions', 'Expansions', 'expansion'], ['tech', 'Tech', 'tech'],
  ['codex', 'Codex', 'codex'], ['settings', 'Settings', 'settings'], ['credits', 'Credits', 'info'],
];

export function Title(): VNode {
  const { state, commands: cmd } = useBridge();
  const ai = state.ai.value;
  const lines = state.nemesis.value;
  return (
    <div class="ev-title">
      <h1 class="ev-t-hero ev-logo ev-reveal ev-reveal--left"><em>Ember</em><br />Vigil</h1>
      <nav class="ev-title__menu ev-col ev-gap-2">
        <Button block size="lg" variant="primary" icon={<Icon name="campaign" />} onClick={() => cmd.goto('campaign')}>Campaign</Button>
        {MENU.map(([s, label, icon]) => <Button key={s} block icon={<Icon name={icon} />} onClick={() => cmd.goto(s)}>{label}</Button>)}
      </nav>
      <div class="ev-title__status ev-row ev-gap-2">
        <Badge tone={ai.llm ? 'green' : 'amber'} dot>{ai.llm ? ai.model ?? 'LLM online' : 'LLM offline'}</Badge>
        <Badge tone="amber" icon={<Icon name="insight" />}>{state.profile.value.insight} insight</Badge>
      </div>
      {lines.length > 0 && (
        <Panel class="ev-title__memory" tone="violet" kicker="Nemesis" title="The Chorus remembers" icon={<Icon name="memory" />} reveal={4}>
          <div class="ev-col ev-gap-2">{lines.slice(0, 3).map((l) => <p key={l} class="ev-t-body-sm ev-t-dim">{l}</p>)}</div>
        </Panel>
      )}
    </div>
  );
}
