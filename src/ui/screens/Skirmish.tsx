/** STUB — skirmish setup. */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { BIOMES, DIFFICULTIES } from '../../core/types';
import type { SkirmishConfig } from '../../core/types';
import { Button, Field, Panel, ScreenShell, SegmentedControl, Select, Slider, TextInput, Toggle } from '../components';
import { Icon } from '../icons';
import { useBridge } from '../lib';

export function Skirmish(): VNode {
  const { state, commands: cmd } = useBridge();
  const [cfg, setCfg] = useState<SkirmishConfig>({ mapSource: 'atlas', seed: 8842117, biome: 'random', size: 'medium', waves: 20, difficulty: 'warden', mutators: [], directorMode: 'adaptive', prompt: '' });
  const set = (p: Partial<SkirmishConfig>): void => setCfg((c) => ({ ...c, ...p }));
  return (
    <ScreenShell title="Skirmish" kicker="Vigil OS // Simulation" onBack={() => cmd.goto('title')}
      actions={<Button variant="primary" size="lg" icon={<Icon name="play" />} onClick={() => cmd.startSkirmish(cfg)}>Launch</Button>}>
      <div class="ev-cols ev-cols--2">
        <Panel title="Battlefield" icon={<Icon name="map" />} reveal={0}>
          <div class="ev-col ev-gap-4">
            <Field label="Map source"><SegmentedControl value={cfg.mapSource} onChange={(mapSource) => set({ mapSource })} options={[{ value: 'atlas', label: 'ATLAS' }, { value: 'procedural', label: 'Procedural' }]} /></Field>
            <Field label="Wish for ATLAS" stack><TextInput block rows={3} value={cfg.prompt ?? ''} onInput={(prompt) => set({ prompt })} placeholder="Two entrances, a long spiral, lots of open floor…" /></Field>
            <Field label="Biome"><Select value={cfg.biome} onChange={(biome) => set({ biome })} options={(['random', ...BIOMES] as const).map((b) => ({ value: b, label: b }))} /></Field>
            <Field label="Size"><SegmentedControl value={cfg.size} onChange={(size) => set({ size })} options={(['small', 'medium', 'large'] as const).map((v) => ({ value: v, label: v }))} /></Field>
            <Field label="Waves" hint="0 = endless"><Slider value={cfg.waves} min={0} max={50} step={5} onChange={(waves) => set({ waves })} format={(v) => (v ? String(v) : '∞')} /></Field>
            <Field label="Difficulty"><SegmentedControl value={cfg.difficulty} onChange={(difficulty) => set({ difficulty })} options={DIFFICULTIES.map((d) => ({ value: d, label: d }))} /></Field>
          </div>
        </Panel>
        <Panel title="Mutators" tone="violet" icon={<Icon name="mutator" />} reveal={1}>
          <div class="ev-col ev-gap-3">
            {state.mutators.value.map((m) => (
              <Field key={m.id} label={m.name} hint={m.description}>
                <Toggle tone="violet" aria-label={m.name} checked={cfg.mutators.includes(m.id)} onChange={(on) => set({ mutators: on ? [...cfg.mutators, m.id] : cfg.mutators.filter((x) => x !== m.id) })} />
              </Field>
            ))}
          </div>
        </Panel>
      </div>
    </ScreenShell>
  );
}
