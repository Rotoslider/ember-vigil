/** STUB — ATLAS-written campaigns. */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { Button, Panel, Portrait, ScreenShell, TextInput } from '../components';
import { Icon } from '../icons';
import { useBridge } from '../lib';

export function Expansions(): VNode {
  const { state, commands: cmd } = useBridge();
  const [prompt, setPrompt] = useState('');
  return (
    <ScreenShell title="Expansions" kicker="Vigil OS // ATLAS" tone="green" onBack={() => cmd.goto('title')}>
      <div class="ev-col ev-gap-4">
        <Panel tone="green" title="Commission a campaign" icon={<Portrait who="atlas" size={2.5} level={state.voiceLevel} />} reveal={0}>
          <div class="ev-row ev-gap-3">
            <TextInput class="ev-grow" block value={prompt} onInput={setPrompt} placeholder="A glacier siege told in four missions…" />
            <Button variant="primary" tone="green" icon={<Icon name="send" />} disabled={!prompt.trim()} onClick={() => cmd.generateExpansion(prompt)}>Commission</Button>
          </div>
        </Panel>
        <div class="ev-grid-auto">
          {state.campaigns.value.filter((c) => c.origin === 'atlas').map((c) => (
            <Panel key={c.id} tone="green" title={c.name} reveal={1} actions={<Button size="sm" disabled={!c.missions[0]} onClick={() => cmd.openBriefing(c.missions[0].id, 'warden')}>Play</Button>}>
              <p class="ev-t-body-sm ev-t-dim">{c.blurb}</p>
            </Panel>
          ))}
        </div>
      </div>
    </ScreenShell>
  );
}
