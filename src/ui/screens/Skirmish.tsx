/** Skirmish: describe a world, set the rules, stack mutators, launch. */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { BIOMES } from '../../core/types';
import type { BiomeId, SkirmishConfig } from '../../core/types';
import { DIFFICULTY_SCORE_MULT } from '../../data';
import { Badge, Button, Field, IconButton, NumberTicker, Panel, Portrait, ScreenShell, ScrollArea, SegmentedControl, Slider, TextInput, Toggle } from '../components';
import { Icon, MedalIcon } from '../icons';
import { cx, fmtInt, useBridge, useHotkey } from '../lib';
import { BIOME, DIFF_LIST, DIFF_TONE, Planet, biomeStyle, diffName, usePrimaryKey, useSpatialNav } from './parts';
import './skirmish.css';

const newSeed = (): number => 100000 + Math.floor(Math.random() * 9899999);
/** Kept across navigation so tweaking a run is quick. */
let memory: SkirmishConfig = { mapSource: 'atlas', seed: newSeed(), biome: 'random', size: 'medium', waves: 20, difficulty: 'warden', mutators: [], directorMode: 'adaptive', prompt: '' };

const IDEAS = ['A long spiral into the centre', 'Three gates, very little floor', 'Wide open ground to maze', 'High terraces over one road', 'Air lanes from every side'];
const SIZE_NOTE = { small: 'Tight and quick.', medium: 'Room for a real maze.', large: 'Long lanes, many fronts.' } as const;

export function Skirmish(): VNode {
  const { state, commands: cmd } = useBridge();
  const [cfg, setCfg] = useState<SkirmishConfig>(memory);
  const [roll, setRoll] = useState(0);
  const set = (p: Partial<SkirmishConfig>): void => setCfg((c) => (memory = { ...c, ...p }));
  const ai = state.ai.value;
  const atlas = cfg.mapSource === 'atlas';
  const muts = state.mutators.value;
  const mult = muts.filter((m) => cfg.mutators.includes(m.id)).reduce((s, m) => s * m.scoreMult, DIFFICULTY_SCORE_MULT[cfg.difficulty]);
  const hist = state.profile.value.skirmishHistory;
  const pick = (biome: BiomeId | 'random') => (): void => { cmd.uiSound('click'); set({ biome }); };
  const dice = (): void => { setRoll((r) => r + 1); set({ seed: newSeed() }); };
  const launch = (): void => cmd.startSkirmish({ ...cfg, prompt: atlas ? cfg.prompt?.trim() || undefined : undefined });
  const toggle = (id: string): void => { cmd.uiSound('click'); set({ mutators: cfg.mutators.includes(id) ? cfg.mutators.filter((x) => x !== id) : [...cfg.mutators, id] }); };
  const diff = DIFF_LIST.find((d) => d.id === cfg.difficulty) ?? DIFF_LIST[1];
  useSpatialNav();
  usePrimaryKey(() => { cmd.uiSound('confirm'); launch(); });
  useHotkey('r', () => { cmd.uiSound('click'); dice(); });
  return (
    <ScreenShell title="Skirmish" kicker="A new world every time" veil="heavy" onBack={() => cmd.goto('title')}
      actions={<>
        <div class="ev-skir__sum">
          <span>{atlas ? 'ATLAS survey' : `Seed ${cfg.seed}`}, {cfg.biome === 'random' ? 'any biome' : BIOME[cfg.biome].name}, {cfg.waves ? `${cfg.waves} waves` : 'endless'}</span>
          <b class={cx('ev-t-num', mult >= 1 ? 'ev-tone-amber' : 'ev-tone-steel')}>×<NumberTicker value={mult} format={(v) => v.toFixed(2)} /></b><small>score</small>
        </div>
        <Button variant="primary" tone="amber" size="lg" keycap="Enter" icon={<Icon name="play" />} onClick={launch}>Launch</Button>
      </>}>
      <div class="ev-cols ev-skir__grid">
        <Panel title="World" icon={<Icon name="map" />} reveal={0} tone="green" pad="none">
          <ScrollArea>
            <div class="ev-skir__pad">
              <div class="ev-skir__source">
                <button type="button" class={cx('ev-choice ev-hit ev-tone-green', atlas && 'is-on')} aria-pressed={atlas} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); set({ mapSource: 'atlas' }); }}>
                  <Portrait who="atlas" size={3.5} frame={false} level={state.voiceLevel} /><span><b>Ask ATLAS</b><small>{ai.llm ? 'Designs a map around your wish' : 'Offline. The surveyor will stand in.'}</small></span>
                </button>
                <button type="button" class={cx('ev-choice ev-hit ev-tone-cyan', !atlas && 'is-on')} aria-pressed={!atlas} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); set({ mapSource: 'procedural' }); }}>
                  <Icon name="dice" size={2.5} /><span><b>Roll a seed</b><small>Same number, same world</small></span>
                </button>
              </div>
              {atlas && (
                <div class="ev-col ev-gap-3">
                  <TextInput block rows={3} maxLength={400} tone="green" value={cfg.prompt ?? ''} onInput={(prompt) => set({ prompt })} aria-label="Wish for ATLAS" placeholder="Tell ATLAS what you want to defend. Leave it empty and it will surprise you." />
                  <div class="ev-row ev-gap-2 ev-wrap">
                    {IDEAS.map((t) => <button key={t} type="button" class="ev-chip ev-hit" onClick={() => { cmd.uiSound('click'); set({ prompt: cfg.prompt?.trim() ? `${cfg.prompt.trim().replace(/[.,]$/, '')}, ${t[0].toLowerCase()}${t.slice(1)}` : t }); }}>{t}</button>)}
                  </div>
                </div>
              )}
              <div class="ev-skir__biomes" role="group" aria-label="Biome">
                {BIOMES.map((b) => (
                  <button key={b} type="button" class={cx('ev-biome ev-hit', cfg.biome === b && 'is-on')} style={biomeStyle(b)} aria-pressed={cfg.biome === b} onPointerEnter={() => cmd.uiSound('hover')} onClick={pick(b)}>
                    <Planet biome={b} size={9.75} /><b>{BIOME[b].name}</b>
                  </button>
                ))}
                <button type="button" class={cx('ev-biome ev-biome--any ev-hit', cfg.biome === 'random' && 'is-on')} aria-pressed={cfg.biome === 'random'} onPointerEnter={() => cmd.uiSound('hover')} onClick={pick('random')}>
                  <span>?</span><b>Any</b>
                </button>
              </div>
              <p class="ev-t-body-sm ev-skir__mood">{cfg.biome === 'random' ? 'Wherever the survey lands.' : `${BIOME[cfg.biome].mood}.`}</p>
              <div class="ev-skir__two">
                <Field stack label="Size" hint={SIZE_NOTE[cfg.size]}><SegmentedControl block value={cfg.size} onChange={(size) => set({ size })} options={[{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }]} /></Field>
                <Field stack label="Seed" hint="Press R to roll again">
                  <div class="ev-row ev-gap-2">
                    <TextInput class="ev-grow" block mono value={String(cfg.seed)} maxLength={9} aria-label="Seed" onInput={(v) => set({ seed: Number(v.replace(/\D/g, '')) || 0 })} />
                    <IconButton icon={<span key={roll} class={roll ? 'ev-skir__dice' : ''}><Icon name="dice" /></span>} label="New seed" onClick={dice} />
                  </div>
                </Field>
              </div>
            </div>
          </ScrollArea>
        </Panel>

        <Panel title="Rules" icon={<Icon name="skirmish" />} reveal={1} pad="none">
          <ScrollArea>
            <div class="ev-skir__pad">
              <Field label="Endless" hint="There is no last wave"><Toggle checked={cfg.waves === 0} onChange={(on) => set({ waves: on ? 0 : 20 })} aria-label="Endless" /></Field>
              {cfg.waves > 0 && <Field stack label="Waves"><Slider value={cfg.waves} min={5} max={50} step={5} ticks={9} onChange={(waves) => set({ waves })} format={(v) => `${v}`} aria-label="Waves" /></Field>}
              <div class="ev-col ev-gap-3">
                <span class="ev-t-heading">Difficulty</span>
                <div class="ev-skir__diffs">
                  {DIFF_LIST.map((d) => (
                    <button key={d.id} type="button" class={cx('ev-choice ev-choice--sm ev-hit', `ev-tone-${d.tone}`, d.id === cfg.difficulty && 'is-on')} aria-pressed={d.id === cfg.difficulty} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); set({ difficulty: d.id }); }}>
                      <span><b>{d.name}</b><small>×{DIFFICULTY_SCORE_MULT[d.id].toFixed(2)} score</small></span>
                    </button>
                  ))}
                </div>
                <p class="ev-t-body-sm ev-skir__desc">{diff.description}</p>
              </div>
              <div class="ev-col ev-gap-3">
                <span class="ev-t-heading">Who leads the Chorus</span>
                <button type="button" class={cx('ev-choice ev-hit ev-tone-violet', cfg.directorMode === 'adaptive' && 'is-on')} aria-pressed={cfg.directorMode === 'adaptive'} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); set({ directorMode: 'adaptive' }); }}>
                  <Icon name="chorus" size={2} /><span><b>Adaptive</b><small>Planned waves that bend to counter what you build.</small></span>
                </button>
                <button type="button" class={cx('ev-choice ev-hit ev-tone-violet', cfg.directorMode === 'unbound' && 'is-on')} aria-pressed={cfg.directorMode === 'unbound'} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); set({ directorMode: 'unbound' }); }}>
                  <Icon name="ai" size={2} /><span><b>Chorus Unbound</b><small>{ai.llm ? 'Every wave is written live by the mind on the other side.' : 'The live mind is offline. Instinct will lead instead.'}</small></span>
                </button>
              </div>
              {hist.length > 0 && (
                <div class="ev-col ev-gap-2">
                  <span class="ev-t-heading">Recent runs</span>
                  {hist.slice(0, 4).map((r) => (
                    <div key={r.missionId + r.date} class="ev-skir__run">
                      <MedalIcon medal={r.medal} size={1.5} /><span class={`ev-tone-${DIFF_TONE[r.difficulty]}`}>{diffName(r.difficulty)}</span>
                      <small>{r.victory ? `${r.wavesCleared} waves` : `Fell on wave ${r.wavesCleared + 1}`}</small><b class="ev-t-num">{fmtInt(r.score)}</b>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </ScrollArea>
        </Panel>

        <Panel title="Mutators" tone="violet" icon={<Icon name="mutator" />} reveal={2} pad="none"
          actions={cfg.mutators.length > 0 ? <Button size="sm" variant="ghost" onClick={() => set({ mutators: [] })}>Clear {cfg.mutators.length}</Button> : undefined}>
          <ScrollArea>
            <div class="ev-skir__muts">
              {muts.map((m) => {
                const on = cfg.mutators.includes(m.id);
                return (
                  <button key={m.id} type="button" class={cx('ev-mut ev-hit', on && 'is-on')} aria-pressed={on} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => toggle(m.id)}>
                    <i class="ev-mut__box">{on && <Icon name="check" />}</i>
                    <span class="ev-grow"><b>{m.name}</b><small>{m.description}</small></span>
                    <Badge tone={m.scoreMult >= 1 ? 'amber' : 'steel'} size="lg">×{m.scoreMult.toFixed(2)}</Badge>
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        </Panel>
      </div>
    </ScreenShell>
  );
}
