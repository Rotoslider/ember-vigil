/** Expansions: campaigns ATLAS has written, and a desk to commission another. */
import type { VNode } from 'preact';
import { modelReady } from '../../core/ai';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CampaignDef } from '../../core/types';
import { Badge, Button, Panel, Portrait, ProgressBar, ScreenShell, ScrollArea, TextInput, TypeText } from '../components';
import { Icon, MedalIcon } from '../icons';
import { cx, fmtPct, useBridge } from '../lib';
import { DIFF_LIST, Planet, bestMedal, biomeStyle, chooseDifficulty, currentDifficulty, missionBiome, missionStatus, nextMissionOf, usePrimaryKey, useSpatialNav, SavedBattle } from './parts';
import { isUnset } from './services/model';
import './expansions.css';

const IDEAS = ['A dead Hearth under the ice that starts answering', 'A supply convoy crossing the dunes, hunted', 'The forge runs out of time', 'A quiet orbital posting that is not quiet'];

function Log({ lines }: { lines: readonly string[] }): VNode {
  const from = Math.max(0, lines.length - 7);
  return <div class="ev-exp__log">{lines.slice(from).map((l, i) => <p key={from + i} class={from + i === lines.length - 1 ? 'is-new' : ''}>{from + i === lines.length - 1 ? <TypeText text={l} cps={80} /> : l}</p>)}</div>;
}

export function Expansions(): VNode {
  const { state, commands: cmd } = useBridge();
  const [prompt, setPrompt] = useState('');
  const list = state.campaigns.value.filter((c) => c.origin === 'atlas');
  const [openId, setOpenId] = useState<string | null>(null);
  const prof = state.profile.value;
  const ai = state.ai.value;
  /** ATLAS may have a model of its own, or none while the others have one. */
  const atlasUp = modelReady(ai, 'atlas');
  const unset = isUnset(ai, 'llm');
  const job = state.expansion.value;
  const writing = job.status === 'writing';
  const wish = job.prompt ?? '';
  // open what has just been written: the newest is first
  const was = useRef(job.status);
  useEffect(() => {
    if (was.current === 'writing' && job.status === 'idle') setOpenId(list[0]?.id ?? null);
    was.current = job.status;
  }, [job.status]);
  const cur = list.find((c) => c.id === openId) ?? list[0];
  const send = (text = prompt): void => {
    const p = text.trim();
    if (!p || writing || !atlasUp) return;
    cmd.generateExpansion(p);
    setPrompt('');
  };
  const [diff, setDiff] = useState(() => currentDifficulty(prof));
  const play = (c: CampaignDef | undefined, id?: string): void => { const m = id ?? nextMissionOf(c, prof)?.id; if (m) cmd.openBriefing(m, diff); };
  useSpatialNav();
  usePrimaryKey(() => { cmd.uiSound('confirm'); play(cur); }, !!cur?.missions.length);
  return (
    <ScreenShell title="Expansions" kicker="Written by ATLAS" tone="green" veil="heavy" onBack={() => cmd.goto('title')} aside={<SavedBattle only="expansion" />}
      actions={cur && cur.missions.length > 0 && <Button variant="primary" tone="amber" size="lg" keycap="Enter" icon={<Icon name="play" />} onClick={() => play(cur)}>Play {cur.name}</Button>}>
      <div class="ev-cols ev-exp__grid">
        <Panel tone="green" title="Commission a campaign" icon={<Icon name="expansion" />} reveal={0} pad="none">
          <ScrollArea><div class="ev-exp__desk">
            <div class="ev-row ev-gap-5">
              <Portrait who="atlas" size={9} level={state.voiceLevel} />
              <p class="ev-exp__say">{writing ? 'Writing. I have found somewhere interesting. You may leave the desk if you like.' : !atlasUp ? list.length ? 'I cannot write without the language model. What I have already written still plays. ' + (unset ? 'Set one up under Settings, AI services, and I will be here.' : 'Start the model, and I will be here.') : `I cannot write without a language model. ${unset ? 'Set one up under Settings, AI services' : 'Start it'}, and I will be here. Until then a skirmish needs nobody but you: a new world for every seed, and one vigil a day.` : job.status === 'failed' ? 'I lost the thread. The idea was good. Give it to me again, or a different one.' : 'Tell me where, and what goes wrong there. I will find the world, draw the ground and write the rest.'}</p>
            </div>
            {writing ? (
              <div class="ev-col ev-gap-4">
                {wish && <p class="ev-t-body ev-t-bright">“{wish}”</p>}
                <ProgressBar tone="green" value={job.progress} indeterminate={job.progress <= 0} label="Writing" valueText={fmtPct(job.progress)} />
                <Log lines={job.log} />
              </div>
            ) : (
              <>
                {job.status === 'failed' && (
                  <div class="ev-exp__fail ev-tone-red" role="alert">
                    <Icon name="warning" size={1.75} />
                    <div class="ev-col ev-gap-2 ev-grow">
                      <b>The commission failed</b><p>{job.error ?? 'ATLAS stopped before the campaign was finished.'}</p>
                      {wish && <p class="ev-t-bright">“{wish}”</p>}
                      {job.log.length > 0 && <small>Last heard: {job.log[job.log.length - 1]}</small>}
                    </div>
                    {wish && <Button size="sm" tone="red" icon={<Icon name="restart" />} disabled={!atlasUp} onClick={() => send(wish)}>Try again</Button>}
                  </div>
                )}
                <TextInput block rows={5} maxLength={600} tone="green" value={prompt} disabled={!atlasUp} onInput={setPrompt} onSubmit={() => send()} aria-label="Campaign idea" placeholder="Four missions on a frozen moon. The Chorus got there first." />
                <div class="ev-row ev-gap-2 ev-wrap">{IDEAS.map((t) => <button key={t} type="button" class="ev-chip ev-hit" disabled={!atlasUp} onClick={() => { cmd.uiSound('click'); setPrompt(t); }}>{t}</button>)}</div>
                <div><Button variant="primary" tone="green" size="lg" icon={<Icon name="send" />} disabled={!prompt.trim() || !atlasUp} onClick={() => send()}>Commission</Button></div>
              </>
            )}
          </div></ScrollArea>
        </Panel>

        <div class="ev-col ev-gap-4">
          {list.length === 0 && <div class="ev-exp__none"><Icon name="map" size={4} /><b>No expansions yet</b><p>Describe one, and ATLAS will add it here.</p></div>}
          <ScrollArea class="ev-grow">
            <div class="ev-exp__list">
              {list.map((c, ci) => {
                const on = c.id === cur?.id;
                const biome = c.missions[0] ? missionBiome(c, c.missions[0]) : c.chapters[0]?.biome ?? 'verdant';
                const done = c.missions.filter((m) => prof.completedMissions.includes(m.id)).length;
                return (
                  <Panel key={c.id} tone={on ? 'green' : 'steel'} pad="none" reveal={ci + 1} class={cx('ev-exp__card', on && 'is-on')} style={biomeStyle(biome)}>
                    <div class="ev-exp__art"><Planet biome={biome} size={27} /></div>
                    <div class="ev-exp__body">
                      <button type="button" class="ev-exp__title ev-hit" aria-expanded={on} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); setOpenId(c.id); }}>
                        <h2>{c.name}</h2>
                      </button>
                      <p>{c.blurb}</p>
                      <div class="ev-row ev-gap-2"><Badge size="lg" tone="green">{c.missions.length} {c.missions.length === 1 ? 'mission' : 'missions'}</Badge><Badge size="lg" tone={done === c.missions.length && done > 0 ? 'amber' : 'steel'}>{done} held</Badge></div>
                      {on && (
                        <>
                          <ol class="ev-exp__missions">
                            {c.missions.map((m, i) => {
                              const st = missionStatus(c, prof, i);
                              return (
                                <li key={m.id}>
                                  <button type="button" class={cx('ev-exp__mission ev-hit', `is-${st}`)} disabled={st === 'locked'} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('confirm'); play(c, m.id); }}>
                                    <i>{st === 'locked' ? <Icon name="lock" /> : i + 1}</i><span><b>{m.name}</b>{m.subtitle && <small>{m.subtitle}</small>}</span>
                                    {bestMedal(prof, m.id) !== 'none' ? <MedalIcon medal={bestMedal(prof, m.id)} size={1.75} /> : st !== 'locked' && <Icon name="forward" size={1.25} />}
                                  </button>
                                </li>
                              );
                            })}
                          </ol>
                          <div class="ev-row ev-gap-2">
                            {DIFF_LIST.map((d) => <Button key={d.id} size="sm" tone={d.tone} active={d.id === diff} onClick={() => { chooseDifficulty(d.id); setDiff(d.id); }}>{d.name}</Button>)}
                          </div>
                        </>
                      )}
                    </div>
                  </Panel>
                );
              })}
            </div>
          </ScrollArea>
        </div>
      </div>
    </ScreenShell>
  );
}
