/**
 * Settings: every field of the Settings contract, the graphics device with the performance report, live AI status with the way to the
 * AI services screen, and profile reset. Changes apply at once.
 */
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ServiceId } from '../../core/ai';
import type { Settings as SettingsData } from '../../core/types';
import { DEFAULT_SETTINGS } from '../../core/types';
import { Button, Field, Modal, Panel, Portrait, ScreenShell, ScrollArea, SegmentedControl, Slider, Toggle, toast } from '../components';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { hasCrew } from '../../core/crew';
import { backTarget, cx, fmtPct, useBridge } from '../lib';
import { CREW_CHOICES } from '../lib/crew';
import { cameFrom, isAdrift } from '../lib/nav';
import type { SpeakerId } from '../theme';
import { useSpatialNav } from './parts';
import { ADVICE_MORE, copyText, deviceAdvice, deviceLine, qualityAdvice, whereAmI } from './parts/graphics';
import { isUnset, lampOf, voicedBy, whereSummary } from './services/model';
import './settings.css';

type KeyOf<T> = { [K in keyof SettingsData]-?: SettingsData[K] extends T ? K : never }[keyof SettingsData];
const QUALITY = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']] as const;
const Q_NOTE = { low: 'Fastest. For older cards.', medium: 'Balanced.', high: 'Richer light, more detail.', ultra: 'Everything on. For a card with headroom.' } as const;
const VOLUMES: [KeyOf<number>, string][] = [['volumeMaster', 'Master'], ['volumeSfx', 'Effects'], ['volumeMusic', 'Music'], ['volumeVoice', 'Voices']];

export function Settings(): VNode {
  const { state, commands: cmd, graphics } = useBridge();
  const [confirm, setConfirm] = useState(false);
  /** The performance report, shown when the browser would not copy it. */
  const [report, setReport] = useState<string | null>(null);
  const s = state.settings.value;
  const learned = state.crewLearned.value;
  const device = graphics?.device.value ?? null;
  const advice = device ? deviceAdvice(device.kind, whereAmI(navigator.userAgent)) : null;
  const tooMuch = device ? qualityAdvice(device.kind, s.quality) : null;
  // What a battle would say about this device stands here at length: once it has been on the screen, the battle need not repeat it.
  useEffect(() => {
    if (advice) graphics?.noted();
  }, [advice]);
  const copyReport = (): void => {
    const text = graphics?.report() ?? '';
    if (!text) return;
    void copyText(text).then((done) => {
      if (done) toast('Performance report copied', { level: 'good' });
      else setReport(text);
    });
  };
  const ai = state.ai.value;
  const set = (p: Partial<SettingsData>): void => cmd.updateSettings(p);
  useSpatialNav();
  // Back from there: the keyboard goes on where it left.
  const toServices = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (cameFrom.screen === 'services' && isAdrift()) toServices.current?.focus({ preventScroll: true }); }, []);
  const flag = (k: KeyOf<boolean>, label: string, hint?: string): VNode => (
    <Field label={label} hint={hint}><Toggle aria-label={label} checked={s[k]} onChange={(v) => set({ [k]: v })} /></Field>
  );
  const slide = (k: KeyOf<number>, label: string, min = 0, max = 1, step = 0.01, hint?: string): VNode => (
    <Field label={label} hint={hint}><Slider class="ev-set__slider" aria-label={label} value={s[k]} min={min} max={max} step={step} format={(v) => fmtPct(v)} onChange={(v) => set({ [k]: v })} /></Field>
  );
  const mind = (who: SpeakerId, k: KeyOf<boolean>, title: string, on: string, off: string, up: boolean, down: string, unset?: string): VNode => {
    const live = s[k] && up;
    return (
      <div class={cx('ev-mind', live && 'is-live', `ev-tone-${who === 'cantor' ? 'violet' : who === 'rook' ? 'amber' : 'cyan'}`)}>
        <Portrait who={who} size={5} level={live ? 0.12 : 0} speaking={live} />
        <div class="ev-grow">
          <b>{title}</b>
          <p>{!s[k] ? off : up ? on : unset ?? down}</p>
        </div>
        <Toggle aria-label={title} checked={s[k]} onChange={(v) => set({ [k]: v })} />
      </div>
    );
  };
  const lamp = (label: string, id: ServiceId): VNode => {
    const l = lampOf(ai, id);
    return (
      <div class={cx('ev-set__lamp', l.state === 'ready' ? 'ev-tone-green' : l.state === 'down' ? 'ev-tone-amber' : 'ev-tone-steel')}>
        <i class={cx('ev-lamp', l.state === 'ready' ? 'ev-lamp--pulse' : l.state === 'down' ? 'ev-lamp--open' : 'ev-lamp--off')} /><b>{label}</b><span>{l.text}</span>
        {l.why && <small>{l.why}</small>}
      </div>
    );
  };
  const states = (['llm', 'tts', 'stt'] as const).map((id) => lampOf(ai, id).state);
  const nothing = states.every((x) => x === 'off');
  const noModel = isUnset(ai, 'llm') ? 'Needs a language model. Until then' : null;
  const head = (icon: IconName, text: string): VNode => <h3 class="ev-set__head"><Icon name={icon} />{text}</h3>;
  return (
    <ScreenShell title="Settings" kicker="Vigil OS" veil="heavy" onBack={() => cmd.goto(backTarget())}
      actions={<><Button onClick={() => set({ ...DEFAULT_SETTINGS, quality: graphics?.startQuality() ?? DEFAULT_SETTINGS.quality })} icon={<Icon name="restart" />}>Restore defaults</Button><Button variant="danger" icon={<Icon name="warning" />} onClick={() => setConfirm(true)}>Reset profile</Button></>}>
      <div class="ev-cols ev-set__grid">
        <Panel title="Graphics and controls" icon={<Icon name="camera" />} reveal={0} pad="none">
          <ScrollArea><div class="ev-set__pad">
            {graphics && (
              <div class={cx('ev-set__device', advice && 'is-slow ev-tone-amber')}>
                <div class="ev-set__device-name"><span>Graphics device</span><b title={device?.name}>{deviceLine(device)}</b></div>
                {advice && <p class="ev-t-body-sm">{advice}</p>}
                {tooMuch && <p class="ev-t-body-sm"><b>{tooMuch}</b></p>}
                {advice && <p class="ev-t-body-sm ev-set__device-more">{ADVICE_MORE}</p>}
              </div>
            )}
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
            {flag('showFps', 'Performance readout', 'Frames per second and the graphics device, shown during a battle')}
            {graphics && (
              <Field label="Performance report" hint="The graphics device, these settings and the frame rate as a short text, to paste where you ask for help. Nothing is sent anywhere">
                <Button size="sm" onClick={copyReport}>Copy performance report</Button>
              </Field>
            )}
            {flag('colorblind', 'Colour-blind mode', 'Danger shows in orange, safe in blue and white, in battle and menus')}
            {head('move', 'Camera')}
            {slide('cameraShake', 'Shake', 0, 1, 0.05)}
            {flag('cameraEdgePan', 'Pan at screen edges')}
            {flag('showDamageNumbers', 'Damage numbers')}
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
        <Panel title="Minds" icon={<Icon name="ai" />} reveal={2} pad="none" tone={states.includes('down') ? 'amber' : states.includes('ready') ? 'green' : 'steel'}>
          <ScrollArea><div class="ev-set__pad">
            <div class="ev-set__lamps">
              {lamp('Language model', 'llm')}
              {lamp('Voices', 'tts')}
              {lamp('Hearing', 'stt')}
              <p class="ev-t-body-sm">{whereSummary(ai)}</p>
              <Button block elRef={toServices} tone="cyan" variant={nothing ? 'primary' : 'secondary'} class="ev-btn--center" icon={<Icon name="ai" />} onClick={() => cmd.goto('services')}>{nothing ? 'Set up AI services' : 'AI services'}</Button>
            </div>
            {hasCrew() && (
              <Field label="Who holds the seats" hint="In skirmishes and expansions. The campaign keeps its own cast and is yours to play.">
                <SegmentedControl block value={s.crewMode} onChange={(crewMode) => set({ crewMode })} aria-label="Who holds the seats" options={CREW_CHOICES.map((c) => ({ ...c }))} />
              </Field>
            )}
            {hasCrew() && (
              <Field label="What they have learned" hint="After a battle each of them writes down a lesson or two, and reads them before the next. Newest first; it needs a language model.">
                <div class="ev-set__learned" data-crew-learned>
                  {learned.length === 0 && <p>Nothing yet. It begins with the first battle they are in.</p>}
                  {learned.map((m) => (
                    <div key={m.name}>
                      <b>{m.name}</b>
                      <ul>
                        {m.hearth.map((t) => <li key={t}>{t}</li>)}
                        {m.chorus.map((t) => <li key={t}><i>In the chair opposite:</i> {t}</li>)}
                      </ul>
                    </div>
                  ))}
                </div>
              </Field>
            )}
            {mind('cantor', 'aiDirector', 'The Chorus thinks', 'Plans its waves live and remembers you.', 'Attacks by instinct only.', ai.llm, 'Model offline. Instinct has taken over.', noModel ? `${noModel} it attacks by instinct.` : undefined)}
            {mind('vesta', 'aiAdvisor', 'VESTA and ROOK answer', 'Ask anything, give orders in your own words.', 'They keep to prepared lines.', ai.llm, 'Model offline. They keep to prepared lines.', noModel ? `${noModel} they keep to prepared lines.` : undefined)}
            {mind('rook', 'aiVoices', 'Spoken voices', `Lines are voiced${voicedBy(ai)}.`, 'Text only.', ai.tts, 'Voices offline. Text only for now.', isUnset(ai, 'tts') ? 'Needs voices. Until then, text only.' : undefined)}
          </div></ScrollArea>
        </Panel>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} tone="red" title="Reset profile?" icon={<Icon name="warning" />}
        footer={<><Button variant="ghost" onClick={() => setConfirm(false)}>Keep my profile</Button><Button variant="danger" onClick={() => { cmd.resetProfile(); setConfirm(false); }}>Erase profile</Button></>}>
        <p class="ev-t-body">Medals, research, codex entries and everything the Chorus remembers about you will be erased. Settings stay. This cannot be undone.</p>
      </Modal>
      <Modal open={report !== null} onClose={() => setReport(null)} title="Performance report" icon={<Icon name="info" />} width={40}
        footer={<><span class="ev-grow" /><Button onClick={() => setReport(null)}>Close</Button></>}>
        <p class="ev-t-body">The browser would not copy it. Select the text and copy it yourself. Nothing is sent anywhere.</p>
        <textarea class="ev-set__report ev-hit" readOnly rows={15} value={report ?? ''} onFocus={(e) => e.currentTarget.select()} aria-label="Performance report" />
      </Modal>
    </ScreenShell>
  );
}
