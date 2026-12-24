/** STUB — credits. */
import type { VNode } from 'preact';
import { Panel, ScreenShell } from '../components';
import { useBridge } from '../lib';

export function Credits(): VNode {
  const { commands: cmd } = useBridge();
  return (
    <ScreenShell title="Credits" kicker="Vigil OS // About" width={48} onBack={() => cmd.goto('title')}>
      <Panel title="Ember Vigil" tone="amber" reveal>
        <p class="ev-t-body">MIT licensed. Built with three.js, Preact, Blender, and local AI models.</p>
      </Panel>
    </ScreenShell>
  );
}
