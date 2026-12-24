/** Settings: every field of the Settings contract, live AI status, and profile reset. Changes apply at once. */
import type { ComponentChildren, VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { Settings as SettingsData } from '../../core/types';
import { DEFAULT_SETTINGS } from '../../core/types';
import { Button, Field, Modal, Panel, Portrait, ScreenShell, ScrollArea, SegmentedControl, Slider, Toggle } from '../components';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { backTarget, cx, fmtPct, useBridge } from '../lib';
import type { SpeakerId } from '../theme';
import { useSpatialNav } from './parts';
import './settings.css';

type KeyOf<T> = { [K in keyof SettingsData]-?: SettingsData[K] extends T ? K : never }[keyof SettingsData];
const QUALITY = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']] as const;
const Q_NOTE = { low: 'Fastest. For older cards.', medium: 'Balanced.', high: 'Richer light, more detail.', ultra: 'Everything on. For a card with headroom.' } as const;
const VOLUMES: [KeyOf<number>, string][] = [['volumeMaster', 'Master'], ['volumeSfx', 'Effects'], ['volumeMusic', 'Music'], ['volumeVoice', 'Voices']];

export function Settings(): VNode {
  const { state, commands: cmd } = useBridge();
  const [confirm, setConfirm] = useState(false);
  const s = state.settings.value;
  const ai = state.ai.value;
  const set = (p: Partial<SettingsData>): void => cmd.updateSettings(p);
  useSpatialNav();
  const flag = (k: KeyOf<boolean>, label: string, hint?: string): VNode => (
    <Field label={label} hint={hint}><Toggle aria-label={label} checked={s[k]} onChange={(v) => set({ [k]: v })} /></Field>
  );
  const slide = (k: KeyOf<number>, label: string, min = 0, max = 1, step = 0.01, hint?: string): VNode => (
    <Field label={label} hint={hint}><Slider class="ev-set__slider" aria-label={label} value={s[k]} min={min} max={max} step={step} format={(v) => fmtPct(v)} onChange={(v) => set({ [k]: v })} /></Field>
  );
  const mind = (who: SpeakerId, k: KeyOf<boolean>, title: string, on: string, off: string, up: boolean, down: string): VNode => {
    const live = s[k] && up;
    return (
      <div class={cx('ev-mind', live && 'is-live', `ev-tone-${who === 'cantor' ? 'violet' : who === 'rook' ? 'amber' : 'cyan'}`)}>
        <Portrait who={who} size={5} level={live ? 0.12 : 0} speaking={live} />
        <div class="ev-grow">
          <b>{title}</b>
          <p>{!s[k] ? off : up ? on : down}</p>
        </div>
        <Toggle aria-label={title} checked={s[k]} onChange={(v) => set({ [k]: v })} />
      </div>
    );
  };
  const lamp = (label: string, ok: boolean, text: ComponentChildren): VNode => (
    <div class={cx('ev-set__lamp', ok ? 'ev-tone-green' : 'ev-tone-amber')}><i class={cx('ev-lamp', ok ? 'ev-lamp--pulse' : 'ev-lamp--open')} /><b>{label}</b><span>{text}</span></div>
  );
  const head = (icon: IconName, text: string): VNode => <h3 class="ev-set__head"><Icon name={icon} />{text}</h3>;
  return (
    <ScreenShell title="Settings" kicker="Vigil OS" veil="heavy" onBack={() => cmd.goto(backTarget())}
      actions={<><Button onClick={() => set({ ...DEFAULT_SETTINGS })} icon={<Icon name="restart" />}>Restore defaults</Button><Button variant="danger" icon={<Icon name="warning" />} onClick={() => setConfirm(true)}>Reset profile</Button></>}>
      <div class="ev-cols ev-set__grid">
        <Panel title="Picture and controls" icon={<Icon name="camera" />} reveal={0} pad="none">
          <ScrollArea><div class="ev-set__pad">
            <div class="ev-col ev-gap-3">
              <span class="ev-t-heading">Quality</span>
              <SegmentedControl block value={s.quality} onChange={(quality) => set({ quality })} aria-label="Quality" options={QUALITY.map(([value, label]) => ({ value, label }))} />
              <p class="ev-t-body-sm">{Q_NOTE[s.quality]}</p>
            </div>
            {slide('resolutionScale', 'Resolution scale', 0.5, 2, 0.05, 'Above 100% renders sharper than your screen')}
            {s.holdFrameRate !== undefined && (
              <Field label="Hold frame rate" hint="When the graphics card falls behind, the battlefield is drawn at a lower resolution, down to 70%, until it keeps up. If that does not help, full resolution returns. Interface and effects stay sharp">
                <Toggle aria-label="Hold frame rate" checked={s.holdFrameRate} onChange={(holdFrameRate) => set({ holdFrameRate })} />
              </Field>
            )}
            {flag('colorblind', 'Colour-blind mode', 'Danger shows in orange, safe in blue and white, in battle and menus')}
            {head('move', 'Camera')}
            {slide('cameraShake', 'Shake', 0, 1, 0.05)}
            {flag('cameraEdgePan', 'Pan at screen edges')}
            {flag('showDamageNumbers', 'Damage numbers')}
            {flag('showFps', 'Performance readout', 'Frames per second, shown during a battle')}
          </div></ScrollArea>
        </Panel>
        <Panel title="Sound" icon={<Icon name="volume" />} reveal={1} pad="none">
          <ScrollArea><div class="ev-set__pad">
            <div class="ev-set__mixer">
              {VOLUMES.map(([k, label]) => (
                <div key={k} class={cx('ev-set__chan', k === 'volumeMaster' && 'is-master', s[k] === 0 && 'is-mute')}>
                  <div class="ev-row ev-between"><span class="ev-t-heading">{label}</span><Icon name={s[k] === 0 ? 'mute' : k === 'volumeMusic' ? 'music' : k === 'volumeVoice' ? 'voice' : 'volume'} size={1.25} /></div>
                  <Slider aria-label={label} tone={k === 'volumeMaster' ? 'amber' : 'cyan'} value={s[k]} min={0} max={1} step={0.01} format={(v) => fmtPct(v)} onChange={(v) => set({ [k]: v })} onCommit={() => cmd.uiSound('click')} />
                </div>
              ))}
            </div>
            {flag('subtitles', 'Subtitles', 'Types out the line beside the speaker. The comms log keeps it either way')}
          </div></ScrollArea>
        </Panel>
        <Panel title="Minds" icon={<Icon name="ai" />} reveal={2} pad="none" tone={ai.llm ? 'green' : 'amber'}>
          <ScrollArea><div class="ev-set__pad">
            <div class="ev-set__lamps">
              {lamp('Language model', ai.llm, ai.llm ? ai.model ?? 'online' : ai.server ? 'not answering' : 'game server unreachable')}
              {lamp('Speech', ai.tts, ai.tts ? `${ai.voices?.length ?? 0} voices ready` : 'offline')}
              {lamp('Hearing', ai.stt, ai.stt ? 'listening for push to talk' : 'offline')}
            </div>
            {mind('cantor', 'aiDirector', 'The Chorus thinks', 'Plans its waves live and remembers you.', 'Attacks by instinct only.', ai.llm, 'Model offline. Instinct has taken over.')}
            {mind('vesta', 'aiAdvisor', 'VESTA and ROOK answer', 'Ask anything, give orders in your own words.', 'They keep to prepared lines.', ai.llm, 'Model offline. They keep to prepared lines.')}
            {mind('rook', 'aiVoices', 'Spoken voices', 'Lines are voiced on your own network.', 'Text only.', ai.tts, 'Speech offline. Text only for now.')}
            <p class="ev-t-body-sm ev-t-mute">These minds run on your own network.</p>
          </div></ScrollArea>
        </Panel>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} tone="red" title="Reset profile?" icon={<Icon name="warning" />}
        footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Keep my profile</Button><Button variant="danger" onClick={() => { cmd.resetProfile(); setConfirm(false); }}>Erase profile</Button></>}>
        <p class="ev-t-body">Medals, research, codex entries and everything the Chorus remembers about you will be erased. Settings stay. This cannot be undone.</p>
      </Modal>
    </ScreenShell>
  );
}
