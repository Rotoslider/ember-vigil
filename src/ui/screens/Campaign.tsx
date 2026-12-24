/** STUB — campaign: chapters and mission cards. */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { DIFFICULTIES } from '../../core/types';
import type { DifficultyId } from '../../core/types';
import { Badge, Button, Panel, ScreenShell, ScrollArea, SegmentedControl, SectionTitle } from '../components';
import { Icon, MedalIcon } from '../icons';
import { useBridge } from '../lib';

export function Campaign(): VNode {
  const { state, commands: cmd } = useBridge();
  const [diff, setDiff] = useState<DifficultyId>('warden');
  const c = state.campaigns.value.find((x) => x.origin === 'core');
  const prof = state.profile.value;
  const unlocked = (i: number): boolean => !c || i === 0 || prof.completedMissions.includes(c.missions[i - 1].id);
  return (
    <ScreenShell title={c?.name ?? 'Campaign'} kicker="Vigil OS // Campaign" subtitle={c?.blurb} onBack={() => cmd.goto('title')}
      aside={<SegmentedControl value={diff} onChange={setDiff} options={DIFFICULTIES.map((d) => ({ value: d, label: d }))} />}>
      <ScrollArea class="ev-grow">
        <div class="ev-col ev-gap-5">
          {c?.chapters.map((ch) => (
            <section key={ch.id} class="ev-col ev-gap-3">
              <SectionTitle kicker={`Chapter ${ch.id} · ${ch.biome}`}>{ch.name}</SectionTitle>
              <div class="ev-grid-auto">
                {ch.missions.map((id) => {
                  const i = c.missions.findIndex((m) => m.id === id);
                  const m = c.missions[i];
                  if (!m) return null;
                  const best = prof.best[`${id}:${diff}`];
                  const open = unlocked(i);
                  return (
                    <Panel key={id} pad="md" cut="sm" tone={open ? 'cyan' : 'steel'} kicker={`${i + 1}`.padStart(2, '0')} title={m.name} actions={<MedalIcon medal={best?.medal ?? 'none'} size={1.5} />}>
                      <div class="ev-row ev-between">
                        {open ? <Badge tone="cyan">{m.waves.length} waves</Badge> : <Badge tone="steel" icon={<Icon name="lock" />}>Locked</Badge>}
                        <Button size="sm" disabled={!open} onClick={() => cmd.openBriefing(id, diff)}>Brief</Button>
                      </div>
                    </Panel>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </ScrollArea>
    </ScreenShell>
  );
}
