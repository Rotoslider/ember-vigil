/** STUB — after-action report. */
import type { VNode } from 'preact';
import { Button, NumberTicker, Panel, ScreenShell, ScrollArea, StatRow } from '../components';
import { Icon, MedalIcon, TowerIcon } from '../icons';
import { fmtCompact, fmtInt, fmtTime, useBridge } from '../lib';

export function Debrief(): VNode {
  const { state, commands: cmd } = useBridge();
  const d = state.debrief.value;
  if (!d) return <ScreenShell title="Debrief" onBack={cmd.quitToMenu} />;
  const r = d.result;
  return (
    <ScreenShell title={r.victory ? 'The Ember holds' : 'The Hearth is dark'} kicker={`After action // ${d.mission.name}`} tone={r.victory ? 'amber' : 'red'} onBack={cmd.quitToMenu} backLabel="Menu"
      actions={<><Button icon={<Icon name="restart" />} onClick={cmd.restartMission}>Retry</Button>{r.victory && d.nextMissionId && <Button variant="primary" size="lg" onClick={cmd.nextMission}>Next mission</Button>}</>}>
      <div class="ev-cols" style={{ gridTemplateColumns: '20rem 1fr 1fr' }}>
        <Panel title="Result" tone={r.victory ? 'amber' : 'red'} reveal={0}>
          <div class="ev-col ev-gap-3">
            <div class="ev-center ev-row"><MedalIcon medal={r.medal} size={7} /></div>
            <div class="ev-t-display ev-t-center"><NumberTicker value={r.score} from={0} duration={1600} /></div>
            <div>
              <StatRow label="Cores kept" value={`${r.coresKept}/${r.coresTotal}`} />
              <StatRow label="Kills" value={fmtInt(r.kills)} />
              <StatRow label="Waves" value={r.wavesCleared} />
              <StatRow label="Time" value={fmtTime(r.timeSec)} />
              <StatRow label="Insight" value={`+${d.unlocked.insight}`} tone="amber" />
            </div>
          </div>
        </Panel>
        <Panel title="Towers" reveal={1}>
          {d.towerStats.map((t) => <StatRow key={t.kind} icon={<TowerIcon kind={t.kind} />} label={`${t.kind} ×${t.built}`} value={`${fmtInt(t.kills)} kills · ${fmtCompact(t.damage)}`} />)}
        </Panel>
        <Panel title="What the Chorus was thinking" tone="violet" icon={<Icon name="chorus" />} reveal={2}>
          <ScrollArea>
            <div class="ev-col ev-gap-4">
              {d.nemesisNote && <p class="ev-t-body ev-t-hi">“{d.nemesisNote}”</p>}
              {d.chorusLog.map((c) => (
                <div key={c.wave} class="ev-col ev-gap-1">
                  <span class="ev-t-label ev-t-tone">Wave {c.wave} · {c.source}</span>
                  <span class="ev-t-body">{c.intent}</span>
                  <span class="ev-t-body-sm ev-t-dim">{c.reasoning}</span>
                </div>
              ))}
            </div>
          </ScrollArea>
        </Panel>
      </div>
    </ScreenShell>
  );
}
