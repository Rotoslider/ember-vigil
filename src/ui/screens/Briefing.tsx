/** STUB — mission briefing. */
import type { VNode } from 'preact';
import { Badge, Button, Panel, Portrait, ScreenShell, ScrollArea } from '../components';
import { EnemyIcon, Icon, TowerIcon } from '../icons';
import { useBridge, useHotkey } from '../lib';
import { SPEAKERS } from '../theme';

export function Briefing(): VNode {
  const { state, commands: cmd } = useBridge();
  const b = state.briefing.value;
  const launch = (): void => { if (b) cmd.startMission(b.mission.id, b.difficulty); };
  useHotkey('Enter', () => { cmd.uiSound('confirm'); launch(); });
  return (
    <ScreenShell title={b?.mission.name ?? 'Briefing'} kicker="Vigil OS // Briefing" subtitle={b?.mission.subtitle} onBack={() => cmd.goto('campaign')}
      aside={b && <Badge tone="amber" size="lg">{b.difficulty}</Badge>}
      actions={<Button variant="primary" size="lg" keycap="Enter" icon={<Icon name="play" />} disabled={!b} onClick={launch}>Launch</Button>}>
      {b && (
        <div class="ev-cols ev-cols--side">
          <Panel title="Transcript" icon={<Icon name="voice" />} reveal={0}>
            <ScrollArea>
              <div class="ev-col ev-gap-4">
                {b.mission.briefing.map((l, i) => (
                  <div key={i} class="ev-row ev-gap-4 ev-start">
                    <Portrait who={l.speaker} size={4} level={state.voiceLevel} speaking={i === 0} />
                    <div class={`ev-col ev-gap-1 ev-grow ev-tone-${SPEAKERS[l.speaker].tone}`}>
                      <span class="ev-t-label ev-t-tone">{SPEAKERS[l.speaker].name}</span>
                      <p class="ev-t-body">{l.text}</p>
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </Panel>
          <Panel title="New intel" tone="amber" reveal={1}>
            <div class="ev-col ev-gap-3">
              {b.newTowers.map((k) => <div key={k} class="ev-row ev-gap-3"><TowerIcon kind={k} size={2} /><span class="ev-t-heading">{k}</span></div>)}
              {b.newEnemies.map((k) => <div key={k} class="ev-row ev-gap-3 ev-tone-violet"><EnemyIcon kind={k} size={2} class="ev-t-tone" /><span class="ev-t-heading">{k}</span></div>)}
            </div>
          </Panel>
        </div>
      )}
    </ScreenShell>
  );
}
