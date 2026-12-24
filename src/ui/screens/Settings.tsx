/** STUB — settings: every field is wired, layout is plain. */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { Settings as SettingsData } from '../../core/types';
import { Button, Field, Modal, Panel, ScreenShell, Select, Slider, Toggle } from '../components';
import { Icon } from '../icons';
import { backTarget, fmtPct, useBridge } from '../lib';

type Of<T> = { [K in keyof SettingsData]: SettingsData[K] extends T ? K : never }[keyof SettingsData];
const VOLUMES: [Of<number>, string][] = [['volumeMaster', 'Master'], ['volumeSfx', 'Effects'], ['volumeMusic', 'Music'], ['volumeVoice', 'Voices']];
const FLAGS: [Of<boolean>, string][] = [
  ['subtitles', 'Subtitles'], ['aiDirector', 'AI director (the Chorus)'], ['aiAdvisor', 'AI advisor (VESTA / ROOK)'], ['aiVoices', 'AI voices'],
  ['cameraEdgePan', 'Edge panning'], ['showDamageNumbers', 'Damage numbers'], ['colorblind', 'Colour-blind mode'],
];

export function Settings(): VNode {
  const { state, commands: cmd } = useBridge();
  const [confirm, setConfirm] = useState(false);
  const s = state.settings.value;
  return (
    <ScreenShell title="Settings" kicker="Vigil OS // Config" width={76} onBack={() => cmd.goto(backTarget())}
      actions={<Button variant="danger" onClick={() => setConfirm(true)}>Reset profile</Button>}>
      <div class="ev-cols ev-cols--2">
        <Panel title="Display & sound" icon={<Icon name="volume" />} reveal={0}>
          <div class="ev-col ev-gap-4">
            <Field label="Quality"><Select value={s.quality} onChange={(quality) => cmd.updateSettings({ quality })} options={(['low', 'medium', 'high', 'ultra'] as const).map((q) => ({ value: q, label: q }))} /></Field>
            <Field label="Resolution scale"><Slider value={s.resolutionScale} min={0.5} max={2} step={0.05} format={(v) => fmtPct(v)} onChange={(resolutionScale) => cmd.updateSettings({ resolutionScale })} /></Field>
            {VOLUMES.map(([k, label]) => <Field key={k} label={label}><Slider value={s[k]} min={0} max={1} step={0.01} format={(v) => fmtPct(v)} onChange={(v) => cmd.updateSettings({ [k]: v })} /></Field>)}
            <Field label="Camera shake"><Slider value={s.cameraShake} min={0} max={1} step={0.05} format={(v) => fmtPct(v)} onChange={(cameraShake) => cmd.updateSettings({ cameraShake })} /></Field>
          </div>
        </Panel>
        <Panel title="Systems" icon={<Icon name="ai" />} reveal={1}>
          <div class="ev-col ev-gap-4">
            {FLAGS.map(([k, label]) => <Field key={k} label={label}><Toggle aria-label={label} showState checked={s[k]} onChange={(v) => cmd.updateSettings({ [k]: v })} /></Field>)}
          </div>
        </Panel>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} tone="red" title="Reset profile?" icon={<Icon name="warning" />}
        footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Keep it</Button><Button variant="danger" onClick={() => { cmd.resetProfile(); setConfirm(false); }}>Erase everything</Button></>}>
        <p class="ev-t-body">Medals, tech, codex entries and the Chorus's memory of you are lost. This cannot be undone.</p>
      </Modal>
    </ScreenShell>
  );
}
