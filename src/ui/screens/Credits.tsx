/** Credits. */
import type { VNode } from 'preact';
import { ScreenShell } from '../components';
import { useBridge } from '../lib';
import { EmberField, Logo, useSpatialNav } from './parts';
import './credits.css';

const BUILT: [string, string][] = [
  ['three.js', 'The world you see'], ['Preact', 'The glass in front of it'], ['TypeScript and Vite', 'The wiring behind the wall'], ['Blender', 'Every tower and every claw'],
  ['Local language model', 'The Chorus, VESTA, ROOK and ATLAS'], ['Local speech models', 'Their voices, and their hearing'], ['Chakra Petch, Barlow, JetBrains Mono', 'The lettering (SIL Open Font Licence)'],
];

export function Credits(): VNode {
  const { commands: cmd } = useBridge();
  useSpatialNav();
  return (
    <ScreenShell class="ev-cred" title="Credits" veil="heavy" tone="amber" onBack={() => cmd.goto('title')}>
      <EmberField count={60} />
      <div class="ev-cred__in">
        <Logo width={30} ignite />
        <p class="ev-cred__lead">Thirteen lamps in a very long corridor, and somebody awake beside each of them.</p>
        <dl>{BUILT.map(([k, v], i) => <div key={k} class="ev-reveal" style={{ '--i': i + 6 }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        <p class="ev-cred__legal">All art, sound and story made for this game. Released under the MIT Licence. The minds run on your own machine.</p>
      </div>
    </ScreenShell>
  );
}
