/** Credits. After the last mission of the campaign they are the ending: the thirteen lamps come on, one Hearth at a time. */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { ScreenShell } from '../components';
import { useBridge } from '../lib';
import { previousScreen } from '../lib/nav';
import { EmberField, Logo, biomeStyle, missionBiome, usePrimaryKey, useSpatialNav } from './parts';
import { whereSummary } from './services/model';
import './credits.css';

const BUILT: [string, string][] = [
  ['three.js', 'The world you see'], ['Preact', 'The glass in front of it'], ['TypeScript and Vite', 'The wiring behind the wall'], ['Blender', 'Every tower and every claw'],
  ['Language models', 'The Chorus, VESTA, ROOK and ATLAS'], ['Speech models', 'Their voices, and their hearing'], ['Chakra Petch, Barlow, JetBrains Mono', 'The lettering (SIL Open Font Licence)'],
];

export function Credits(): VNode {
  const { state, commands: cmd } = useBridge();
  // the only way here from a debrief is winning the last verse
  const [ending] = useState(() => (previousScreen.peek() === 'debrief' ? state.campaigns.peek().find((c) => c.origin === 'core') ?? null : null));
  usePrimaryKey(() => { cmd.uiSound('back'); cmd.goto('title'); }, !!ending);
  useSpatialNav();
  return (
    <ScreenShell class="ev-cred" title={ending ? 'The lights are on' : 'Credits'} kicker={ending ? 'An ordinary evening' : undefined} backLabel={ending ? 'Back to the watch' : undefined} veil="heavy" tone="amber" onBack={() => cmd.goto('title')}>
      <EmberField count={60} />
      <div class="ev-cred__in">
        {ending ? (
          <ol class="ev-cred__lamps" aria-label="All thirteen Hearths are lit">
            {ending.missions.map((m, i) => <li key={m.id} style={{ '--i': i, ...biomeStyle(missionBiome(ending, m)) }}><i /><span>{m.name}</span></li>)}
          </ol>
        ) : <Logo width={30} ignite />}
        {ending && <p class="ev-cred__song">The song has an end now, and somebody stayed to hear it.</p>}
        <p class="ev-cred__lead">Thirteen lamps in a very long corridor, and somebody awake beside each of them.</p>
        <dl>{BUILT.map(([k, v], i) => <div key={k} class="ev-reveal" style={{ '--i': i + (ending ? 40 : 6) }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <p class="ev-cred__legal">All art, sound and story made for this game. Released under the MIT Licence.{state.ai.value.services && Object.values(state.ai.value.services).some((s) => s.state !== 'off') ? ` ${whereSummary(state.ai.value)}` : ''}</p>
      </div>
    </ScreenShell>
  );
}
