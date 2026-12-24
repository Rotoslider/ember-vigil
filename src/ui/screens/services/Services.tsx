/**
 * AI services: where the language model, the voices and the hearing come from, for people who have never heard of an endpoint. One
 * service at a time; every service keeps its own unsaved changes until the player saves or leaves. See ../README.md.
 */
import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { AI_ROLES } from '../../../core/ai';
import type { AiRole, ServiceId, ServiceOutcome, ServicePreset, ServicesConfig, ServiceSettings, ServiceTestResult } from '../../../core/ai';
import type { Speaker } from '../../../core/types';
import type { HearingTest } from '../../../core/ui';
import { Badge, Button, Field, KeyHint, Modal, Panel, ScreenShell, ScrollArea, Select, Spinner, Toggle, cycleTab } from '../../components';
import { Icon } from '../../icons';
import type { IconName } from '../../icons';
import { cx, useBridge, useHotkey } from '../../lib';
import { isAdrift } from '../../lib/nav';
import type { Tone } from '../../theme';
import { useSpatialNav } from '../parts';
import { Cast, SAMPLE } from './Cast';
import { Fixed, Outcome, ProviderFields, Said, signOf, useList } from './Fields';
import {
  CAST, ROLE_NAMES, TypedKeys, aheadOf, builtinHearingLine, builtinVoiceLine, changeOf, draftOf, isAddress, isDirty, isServer, keyState, lackOf, lackOfRole, lockOf, mayAsk, nameOf, originOf, pick, presetOf, sentLine, slotOf, sum, usageLine,
  whereOf,
} from './model';
import type { BrowserHas, Draft, Lack, SectionDraft } from './model';
import './services.css';

const IDS: readonly ServiceId[] = ['llm', 'tts', 'stt'];
const ABOUT: Record<ServiceId, { name: string; icon: IconName; tone: Tone; does: string; without: string }> = {
  llm: { name: 'Language model', icon: 'ai', tone: 'violet', does: 'Lets the Chorus plan against you, VESTA and ROOK answer you, and ATLAS write campaigns.',
    without: 'The Chorus follows its instinct, and VESTA and ROOK keep to their written lines. The whole campaign plays this way.' },
  tts: { name: 'Voices', icon: 'voice', tone: 'amber', does: 'What VESTA, ROOK, ATLAS and the Cantor speak with.', without: 'Everything they say appears as text.' },
  stt: { name: 'Hearing', icon: 'mic', tone: 'green', does: 'Hold V in a battle and talk to VESTA instead of typing.', without: 'You type to VESTA. Press Enter in a battle.' },
};
const GROUPS: [ServicePreset['group'], string][] = [
  ['off', 'Off'], ['browser', 'Built into your browser'], ['home', 'On this computer or your home network'], ['online', 'Online services'],
];
/** What one mission sends, as measured (docs/AI_SERVICES.md). */
const MISSION: Record<ServiceId, string> = {
  llm: 'One mission is about 50 requests: 60,000 tokens sent and 4,000 received. At 1 dollar per million tokens sent and 5 per million received, that is about 8 cents.', tts: 'The first time you play a mission it is about 4,300 letters, and twice that with lines prepared ahead.', stt: 'An order you speak is about five seconds.',
};
const ROLE_DOES: Record<AiRole, string> = {
  director: 'Plans the next wave. Quick answers matter most.',
  advisor: 'Answer you in battle. Quick answers matter.',
  atlas: 'Draws maps and writes campaigns. Has time to think.',
  memory: 'Sums up each battle in a few lines.',
};

/** Comes back to the service the player looked at last. */
let lastService: ServiceId = 'llm';

type Load = { config: ServicesConfig } | { problem: string } | null;
type Drafts = Record<ServiceId, SectionDraft>;
/** What the player typed for providers that are not picked at the moment, so that a look at another one loses nothing. Keys are in TypedKeys. */
type Shelf = Map<string, Partial<SectionDraft>>;
type Found = { at: string; cast: Partial<Record<Speaker, string>> };
/** Voices belong to a provider at an address. */
const placeOf = (d: Draft): string => `${d.provider} ${originOf(d.address)}`;
type Desk = NonNullable<ReturnType<typeof useBridge>['services']>;
/** What this browser can do by itself; null while it has not said. */
interface Builtin { voices: Awaited<ReturnType<Desk['builtinVoices']>> | null; hearing: Awaited<ReturnType<Desk['builtinHearing']>> | null }
const hasOf = (b: Builtin): BrowserHas => ({ ...(b.voices ? { voices: b.voices.voices.length } : {}), ...(b.hearing ? { hearing: b.hearing.available } : {}) });
const NO_VOICES = 'This browser has no voices of its own. Edge, Safari, and Chrome on Windows or a Mac have some: open the game there. Or pick Kokoro on the left, a small free program for your computer.';
const NO_HEARING = 'This browser cannot understand speech by itself. Chrome, Edge and Safari can: open the game there, or pick a program on the left.';
const draftsOf = (c: ServicesConfig): Drafts => ({ llm: draftOf('llm', c), tts: draftOf('tts', c), stt: draftOf('stt', c) });

export function Services(): VNode {
  const { services: desk, commands: cmd } = useBridge();
  const [load, setLoad] = useState<Load>(null);
  const [drafts, setDrafts] = useState<Drafts | null>(null);
  const [at, setAt] = useState<ServiceId>(lastService);
  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<{ service: ServiceId; message: string; field?: string } | null>(null);
  const [saved, setSaved] = useState<{ service: ServiceId; n: number } | null>(null);
  /** Voices found for the characters with the provider on the screen: they are saved with it, also from the dialog. */
  const found = useRef<Found | null>(null);
  const [builtin, setBuiltin] = useState<Builtin>({ voices: null, hearing: null });
  const keys = useRef(new TypedKeys()).current;
  const shelf = useRef<Shelf>(new Map()).current;
  /** Where the keyboard was last, for the dialog to give it back. */
  const last = useRef<HTMLElement | null>(null);
  useSpatialNav();
  const config = load && 'config' in load ? load.config : null;

  const read = async (): Promise<void> => {
    const r = await desk?.read();
    if (r?.ok) {
      setLoad({ config: r.config });
      setDrafts(draftsOf(r.config));
      return;
    }
    setLoad({
      problem: !r ? 'The game server does not answer. It has to run for this: start the game with "npm start" and open the address it shows.'
        : r.code ? r.message : 'The game server that is running is older than this screen. Stop it and start the game again.',
    });
  };
  useEffect(() => {
    void read();
    void desk?.builtinVoices().then((voices) => setBuiltin((b) => ({ ...b, voices })));
    void desk?.builtinHearing().then((hearing) => setBuiltin((b) => ({ ...b, hearing })));
    return () => { keys.forget(); shelf.clear(); desk?.silence(); };
  }, []);

  const go = (s: ServiceId): void => { lastService = s; desk?.silence(); setAt(s); };
  const turn = (d: 1 | -1) => (): void => { cmd.uiSound('click'); go(cycleTab(IDS.map((id) => ({ id, label: id })), at, d)); };
  useHotkey('q', turn(-1), { enabled: !!config });
  useHotkey('e', turn(1), { enabled: !!config });

  const dirty = config && drafts ? IDS.filter((s) => isDirty(s, config, drafts[s])) : [];
  const lacks = config && drafts ? dirty.flatMap((s) => { const lack = lackOf(s, config, drafts[s], hasOf(builtin)); return lack ? [{ service: s, text: lack.text }] : []; }) : [];
  /** What was typed for one service is of no more use. */
  const forget = (s: ServiceId): void => {
    keys.forget(`${s}/`);
    for (const slot of [...shelf.keys()]) if (slot.startsWith(`${s}/`)) shelf.delete(slot);
  };
  const patch = (s: ServiceId, p: Partial<SectionDraft>): void => {
    setDrafts((d) => d && { ...d, [s]: { ...d[s], ...p } });
    setFailed(null);
    setSaved(null);
  };
  /** Saves one service; what was typed stays when it fails. */
  const save = async (s: ServiceId): Promise<boolean> => {
    if (!config || !drafts || !desk) return false;
    const d = drafts[s];
    let castOf = s === 'tts' && found.current?.at === placeOf(d) ? found.current.cast : undefined;
    setSaving(true);
    setFailed(null);
    const preset = presetOf(config, s, d.provider);
    // The voices were not asked for yet, because the key had not been sent there. Saving is the word to do it; the characters need voices.
    if (s === 'tts' && !castOf && preset && isServer(preset) && !mayAsk(preset, d, keyState(preset, d, config.tts))) {
      const list = await desk.voices(changeOf(s, config, d, undefined, keys));
      if (list.ok) castOf = list.cast;
    }
    const r = await desk.save({ [s]: changeOf(s, config, d, castOf, keys) });
    setSaving(false);
    if (!r?.ok) {
      cmd.uiSound('error');
      setAt(s);
      setFailed({ service: s, message: r?.message ?? 'The game server does not answer. Nothing was saved.', ...(r?.field ? { field: r.field } : {}) });
      return false;
    }
    forget(s);
    setLoad({ config: r.config });
    setDrafts((d) => d && { ...d, [s]: draftOf(s, r.config) });
    setSaved((x) => ({ service: s, n: (x?.n ?? 0) + 1 }));
    return true;
  };
  /** The counters move with every test. */
  const recount = async (): Promise<void> => {
    const r = await desk?.read();
    if (r?.ok) setLoad((l) => (l && 'config' in l ? { config: { ...l.config, usage: r.config.usage } } : l));
  };
  const back = (): void => {
    if (!dirty.length) return cmd.goto('settings');
    if (isAdrift()) last.current?.focus({ preventScroll: true }); // the dialog gives the focus back to where it was
    setLeaving(true);
  };
  /** Back to the screen, to what is missing if something is. */
  const stay = (): void => {
    setLeaving(false);
    const [lack] = lacks;
    if (!lack) return;
    if (lack.service !== at) go(lack.service);
    // When the dialog has gone.
    setTimeout(() => {
      const box = document.querySelector('.ev-svc__set');
      ([...(box?.querySelectorAll<HTMLInputElement>('input:not(:disabled)') ?? [])].find((i) => !i.value) ?? document.querySelector<HTMLElement>('.ev-svc__row.is-on'))?.focus();
    }, 260);
  };
  const saveAll = async (): Promise<void> => {
    if (lacks.length) return stay();
    setLeaving(false);
    for (const s of dirty) if (!(await save(s))) return;
    cmd.goto('settings');
  };

  return (
    <ScreenShell title="AI services" kicker="Settings" veil="heavy" onBack={back} hints={config && <><KeyHint k="Q" label="" /><KeyHint k="E" label="Next service" /></>}
      aside={<p class="ev-svc__intro">The game plays fully without any of these. Nothing is contacted until you choose it here.</p>}>
      {!load && <div class="ev-svc__wait"><Spinner /> Reading what is set up</div>}
      {load && 'problem' in load && (
        <div class="ev-svc__wait"><Panel tone="amber" title="Not here" icon={<Icon name="warning" />} pad="lg" class="ev-svc__problem">
          <p class="ev-t-body">{load.problem}</p>
          <Button icon={<Icon name="restart" />} onClick={() => { setLoad(null); void read(); }}>Try again</Button>
        </Panel></div>
      )}
      {config && drafts && (
        <>
          <div class="ev-svc" onFocusIn={(e) => { last.current = e.target as HTMLElement; }}>
            <nav class="ev-svc__rail" aria-label="Services">
              {IDS.map((s, i) => <Tile key={s} service={s} on={s === at} index={i} config={config} dirty={dirty.includes(s)} onClick={() => { cmd.uiSound('click'); go(s); }} />)}
            </nav>
            <Section key={at} service={at} config={config} draft={drafts[at]} dirty={dirty.includes(at)} saving={saving} failed={failed?.service === at ? failed : null} saved={saved?.service === at} revision={saved?.n ?? 0} builtin={builtin} keys={keys} shelf={shelf}
              onChange={(p) => patch(at, p)} found={found} onSave={() => void save(at)} onUndo={() => { forget(at); setFailed(null); setDrafts({ ...drafts, [at]: draftOf(at, config) }); }} onUsed={() => void recount()} />
          </div>
          <Usage config={config} />
        </>
      )}
      <Modal open={leaving} onClose={stay} tone="amber" title="Leave without saving?" icon={<Icon name="warning" />} width={40}
        footer={<><Button variant={lacks.length ? 'primary' : 'ghost'} onClick={stay}>Stay here</Button><Button tone="red" onClick={() => { setLeaving(false); cmd.goto('settings'); }}>Leave without saving</Button>{!lacks.length && <Button variant="primary" onClick={() => void saveAll()}>Save and leave</Button>}</>}>
        <p class="ev-t-body">You changed something under {dirty.map((s) => ABOUT[s].name).join(' and ')} that is not saved yet.</p>
        {lacks.map((l) => <p key={l.service} class="ev-svc__lack ev-tone-amber"><Icon name="warning" /><span><b>{ABOUT[l.service].name}</b> cannot be saved like this. {l.text}</span></p>)}
      </Modal>
    </ScreenShell>
  );
}

function Tile({ service, on, index, config, dirty, onClick }: { service: ServiceId; on: boolean; index: number; config: ServicesConfig; dirty: boolean; onClick: () => void }): VNode {
  const { state, commands: cmd } = useBridge();
  const a = ABOUT[service];
  const s = config[service];
  const live = state.ai.value.services?.[service];
  const roles = service === 'llm' ? Object.values(config.llm.roles).filter((r) => r?.where).length : 0;
  const set = s.where !== null || roles > 0;
  const down = set && live?.provider === s.provider && live.state === 'down';
  return (
    <button type="button" class={cx('ev-svc__tile ev-hit ev-reveal ev-reveal--left', `ev-tone-${a.tone}`, on && 'is-on')} style={{ '--i': index }} aria-pressed={on} onPointerEnter={() => cmd.uiSound('hover')} onClick={onClick}>
      <Icon name={a.icon} size={2} />
      <span>
        <b>{a.name}</b>
        <small>{a.does}</small>
        <em class={down ? 'ev-tone-amber' : set ? 'ev-tone-green' : 'ev-tone-steel'}>
          <i class={cx('ev-lamp', !set ? 'ev-lamp--off' : down && 'ev-lamp--open')} />
          {!set ? 'Not set up' : down ? `${s.label}: not answering` : s.where === null ? 'Only for some characters' : s.label}
        </em>
        {dirty && <Badge tone="amber">Not saved</Badge>}
      </span>
    </button>
  );
}

interface SectionProps {
  service: ServiceId;
  config: ServicesConfig;
  draft: SectionDraft;
  dirty: boolean;
  saving: boolean;
  saved: boolean;
  revision: number;
  failed: { message: string; field?: string } | null;
  onChange: (p: Partial<SectionDraft>) => void;
  onSave: () => void;
  found: { current: Found | null };
  builtin: Builtin;
  keys: TypedKeys;
  shelf: Shelf;
  onUndo: () => void;
  /** Something was sent. */
  onUsed: () => void;
}

function Section(p: SectionProps): VNode {
  const { service, config, draft: d, keys, shelf } = p;
  const { services, commands: cmd } = useBridge();
  const desk = services!;
  const a = ABOUT[service];
  const preset = presetOf(config, service, d.provider) ?? presetOf(config, service, 'off')!;
  const savedOne = config[service];
  const main = { draft: d, saved: savedOne };
  const key = keyState(preset, d, savedOne);
  const held = lockOf(config, service, 'provider');
  const lack = lackOf(service, config, d, hasOf(p.builtin));
  const wants = lack?.text ?? '';
  const name = nameOf(preset, d);

  // ── voices
  const { voices: builtin, hearing: hears } = p.builtin;
  const sign = signOf(service === 'tts' ? preset : undefined, d, key, p.revision, keys.get(slotOf(service, d.provider)).length);
  const voices = useList(sign, () => desk.voices(changeOf('tts', config, d, undefined, keys)));
  const own = preset.kind === 'browser';
  const found = own ? builtin?.cast : voices.list?.voices.length ? voices.list.cast : undefined;
  const same = savedOne.provider === d.provider;
  const cast = Object.fromEntries(CAST.map((s) => {
    const kept = same ? config.tts.cast[s] : '';
    const known = own ? builtin?.voices.some((v) => v.id === kept) : true;
    return [s, d.cast[s] ?? ((known && !own && found?.[s]) || (known && kept) || found?.[s] || '')];
  })) as Record<Speaker, string>;
  const castOf = own ? undefined : found;
  if (castOf) p.found.current = { at: placeOf(d), cast: castOf };
  /** With the typed key in it: for a request, and for nothing else. */
  const change = (more = castOf): ReturnType<typeof changeOf> => changeOf(service, config, d, more, keys);
  /** Test and Hear send the typed key to this address: from now on the lists may be fetched there as well. */
  const agree = (): void => { if (d.typed && isAddress(d.address)) p.onChange({ typing: false, agreed: originOf(d.address) }); };

  // ── trying it
  const [test, setTest] = useState<{ busy: boolean; r: (ServiceTestResult & ServiceOutcome) | null }>({ busy: false, r: null });
  const [hearing, setHearing] = useState<Speaker | null>(null);
  const rows = useRef<HTMLDivElement>(null);
  const chosen = (): HTMLElement | null | undefined => rows.current?.querySelector<HTMLElement>('.is-on');
  useEffect(() => {
    chosen()?.scrollIntoView({ block: 'nearest' });
    if (isAdrift()) chosen()?.focus({ preventScroll: true });
  }, []);
  // Save and Undo go dark once they are pressed, and a dark button cannot keep the focus.
  const status = useRef<HTMLDivElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (pressed.current && !p.saving && isAdrift()) (p.saved ? status.current : p.dirty && !lack ? saveButton.current : chosen())?.focus({ preventScroll: true });
    pressed.current = p.saving || p.dirty;
  }, [p.saving, p.dirty]);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const settle = (r: ServiceTestResult): void => {
    if (!alive.current) return;
    setTest({ busy: false, r });
    if (!r.ok) cmd.uiSound('error');
    if (!own) p.onUsed();
  };
  const update = (x: Partial<SectionDraft>): void => { setTest((t) => ({ ...t, r: null })); p.onChange(x); };
  const speak = async (who: Speaker): Promise<void> => {
    if (hearing === who) { setHearing(null); desk.silence(); return; }
    setHearing(who);
    const { text, cue } = SAMPLE[who];
    if (own) {
      const r = await desk.sayBuiltin(text, who, cast[who]);
      settle(r);
      setTimeout(() => setHearing((h) => (h === who ? null : h)), r.ok ? 1200 + text.length * 65 : 0);
      return;
    }
    setTest({ busy: true, r: null });
    agree();
    const r = await desk.sample({ speaker: who, text, ...(cue ? { cue } : {}), voice: cast[who], draft: change() });
    settle(r);
    if (r.audio && alive.current) await desk.play(r.audio, who);
    setHearing((h) => (h === who ? null : h));
  };
  const run = async (): Promise<void> => {
    if (service === 'tts') return own ? speak('vesta') : runVoice();
    setTest({ busy: true, r: null });
    agree();
    settle(await desk.test({ service: 'llm', draft: change() }));
  };
  const runVoice = async (): Promise<void> => {
    // Without a voice there is nothing to try; the reason is why there is no list.
    if (!cast.vesta && voices.list && !voices.list.ok) return settle(voices.list);
    setTest({ busy: true, r: null });
    agree();
    let now = castOf;
    if (!cast.vesta && !voices.list && preset.addressEditable) {
      const list = await desk.voices(change()); // nobody has asked for them yet
      if (!list.ok) return settle(list);
      now = list.cast;
    }
    if (!alive.current) return;
    setHearing('vesta');
    const r = await desk.test({ service: 'tts', draft: change(now), speaker: 'vesta' });
    settle(r);
    if (r.audio && alive.current) await desk.play(r.audio, 'vesta');
    setHearing((h) => (h === 'vesta' ? null : h));
  };

  const where = whereOf(preset, d);
  const online = builtin?.voices.filter((v) => v.online).length ?? 0;
  const leaves = where === 'internet' || (where === 'browser' && (service === 'stt' ? hears?.staysHere === false : online > 0));
  const sent = preset.kind === 'off' ? 'Nothing is sent to anybody.'
    : own && service === 'tts' ? builtin && builtinVoiceLine(online, builtin.voices.length)
      : own ? hears && builtinHearingLine(navigator.userAgent, hears.staysHere)
        : sentLine(service, preset, d);
  const mute = builtin?.voices.length === 0;
  const deaf = hears?.available === false;
  const lacking = own && service === 'tts' && mute ? NO_VOICES : own && service === 'stt' && deaf ? NO_HEARING : '';
  const ahead = aheadOf(config, d);
  const choose = (x: ServicePreset): void => {
    if (x.id === d.provider) return;
    cmd.uiSound('click');
    desk.silence();
    const { roles: _, ...mine } = d;
    shelf.set(slotOf(service, d.provider), { ...mine, typing: false });
    update(shelf.get(slotOf(service, x.id)) ?? { ...pick(x, savedOne), cast: {}, prepareAhead: null });
  };

  return (
    <>
      <Panel tone={a.tone} title="Where it comes from" icon={<Icon name={a.icon} />} reveal={1} pad="none" class="ev-svc__from">
        <ScrollArea>
          {held && <div class="ev-svc__held"><Fixed env={held}>{savedOne.label}</Fixed></div>}
          <div ref={rows} role="radiogroup" aria-label={`Where ${a.name.toLowerCase()} comes from`}>
            {GROUPS.map(([group, title]) => {
              const list = config.presets.filter((x) => x.service === service && x.group === group);
              return list.length > 0 && (
                <div key={group} class="ev-svc__group">
                  <h4>{title}</h4>
                  {list.map((x) => (
                    <button key={x.id} type="button" role="radio" aria-checked={x.id === d.provider} tabIndex={x.id === d.provider ? 0 : -1} disabled={!!held && x.id !== d.provider} class={cx('ev-svc__row ev-hit', x.id === d.provider && 'is-on')}
                      onPointerEnter={() => cmd.uiSound('hover')} onClick={() => choose(x)}>
                      <i class="ev-svc__dot" />
                      <span><b>{x.id === 'off' ? 'No service' : x.label}</b><small>{x.kind !== 'browser' ? x.description : service === 'tts' && mute ? 'This browser has none.' : service === 'stt' && deaf ? 'This browser has none.' : x.description}</small></span>
                      {x.id === savedOne.provider && x.id !== 'off' && <Badge tone="green">In use</Badge>}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </ScrollArea>
      </Panel>

      <Panel tone={a.tone} title={preset.id === 'custom' && isAddress(d.address) ? name : preset.id !== 'off' ? preset.label : `${a.name}: ${savedOne.provider === 'off' ? 'not set up' : 'off'}`} reveal={2} pad="none" class="ev-svc__set"
        footer={<div class="ev-svc__foot">
          <div class="ev-grow ev-svc__status" role="status" ref={status} tabIndex={p.saved && !p.dirty ? 0 : undefined}>
            {p.failed ? <span class="ev-svc__state ev-tone-red"><Icon name="warning" />Not saved. {p.failed.message}</span>
              : p.dirty ? <span class="ev-svc__state ev-tone-amber"><Icon name="info" />{wants || 'Not saved yet. The game still uses what was set before.'}</span>
                : p.saved ? <span class="ev-svc__state ev-tone-green"><Icon name="check" />Saved. The game uses it from now on.</span> : null}
          </div>
          <Button variant="ghost" disabled={!p.dirty || p.saving} onClick={() => { setTest({ busy: false, r: null }); p.onUndo(); }}>Undo changes</Button>
          <Button variant="primary" busy={p.saving} disabled={!p.dirty || !!wants} elRef={saveButton} icon={<Icon name="check" />} onClick={p.onSave}>Save</Button>
        </div>}>
        <ScrollArea>
          <div class="ev-svc__cols">
            {preset.kind === 'off' ? (
              <Off service={service} config={config} held={!!held} hears={hears} voices={builtin ? builtin.voices.length : null} onPick={(id) => choose(presetOf(config, service, id)!)} />
            ) : (
              <div class="ev-svc__col">
                {!lacking && <p class="ev-t-body">{preset.description}</p>}
                {preset.note && !own && <Note icon="info" tone="amber">{preset.note}</Note>}
                {lacking && <Note icon="warning" tone="amber">{lacking}</Note>}
                {isServer(preset) && (
                  <ProviderFields key={preset.id} config={config} service={service} preset={preset} draft={d} saved={savedOne} keys={keys} revision={p.revision} onChange={update} change={() => change()} wrong={p.failed?.field} />
                )}
                {own && service === 'tts' && !lacking && <Note icon="voice" tone="steel">Your browser speaks by itself, past the game's sound. These voices have no radio crackle and no echo, and the portraits only pretend to follow them. Subtitles, volume and who speaks first work as usual.</Note>}
                {!lacking && <Try service={service} preset={preset} name={name} disabled={lack?.test === true} why={lack?.test ? wants : ''} busy={test.busy} builtin={own} hear={(on) => { agree(); return desk.hear({ builtin: own, draft: change(), onListening: on }); }} onResult={settle} onRun={() => void run()} onStart={() => setTest({ busy: false, r: null })} />}
                {test.r && <Outcome r={test.r} model={test.r.model} />}
                {test.r?.reply && <Said>{test.r.reply}</Said>}
                {test.r?.transcript && <div class="ev-svc__heard"><span>It understood</span><q>{test.r.transcript}</q></div>}
              </div>
            )}
            <div class="ev-svc__col">
              {!isServer(preset) && savedOne.keySet && <Note icon="lock" tone="amber">The key saved for {savedOne.label} is deleted when you save this.</Note>}
              {!lacking && (
                <>
                  <h4 class="ev-t-heading">What is sent</h4>
                  <Note icon={leaves ? 'send' : 'lock'} tone={leaves ? 'amber' : 'steel'}>{sent || 'Asking your browser'}</Note>
                </>
              )}
              {where === 'internet' && (
                <Note icon="flux" tone="amber">{preset.group === 'online' ? `What it costs goes to your own account with ${name}, and tests count too. Set a spending limit there first.`
                  : `If ${preset.id === 'custom' ? name : `${name}'s online service`} costs money, it goes to your own account there, and tests count too. Set a spending limit there first.`} {MISSION[service]}{service === 'tts' ? ' A line that was spoken once is kept on this computer and is not paid for again.' : ''}</Note>
              )}
              {service === 'tts' && preset.kind !== 'off' && !lacking && (
                <>
                  <h4 class="ev-t-heading">The cast</h4>
                  <Cast preset={preset} cast={cast} hearing={hearing} busy={voices.busy || (own && !builtin)} list={own ? null : voices.list}
                    options={own ? (builtin?.voices ?? []).map((v) => ({ value: v.id, label: v.label, hint: v.online ? 'online' : 'on this computer' })) : (voices.list?.voices ?? []).map((v) => ({ value: v.id, label: v.label, ...(v.note ? { hint: v.note } : {}) }))}
                    onPick={(who, voice) => update({ cast: { ...d.cast, [who]: voice } })} onHear={(who) => void speak(who)} />
                  {isServer(preset) && where && (
                    <Field class="ev-svc__ahead" label="Prepare lines ahead" hint={where === 'internet' ? 'On: no waiting, but every line of a mission is paid for, also those you never hear. Off: a line is fetched when it is needed and may start a moment late'
                      : 'Speaks the lines of a mission before they are needed, so that nobody waits. It costs nothing here'}>
                      <Toggle aria-label="Prepare lines ahead" checked={ahead} onChange={(prepareAhead) => p.onChange({ prepareAhead })} />
                    </Field>
                  )}
                </>
              )}
              {service === 'llm' && <Roles config={config} draft={d} main={{ preset, ...main }} keys={keys} shelf={shelf} revision={p.revision} wrong={p.failed?.field} onChange={(r, own_) => update({ roles: { ...d.roles, [r]: own_ } })} change={() => change()} onUsed={p.onUsed} />}
            </div>
          </div>
        </ScrollArea>
      </Panel>
    </>
  );
}

function Note({ icon, tone, children }: { icon: IconName; tone: Tone; children: ComponentChildren }): VNode {
  return <div class={`ev-svc__note ev-tone-${tone}`}><Icon name={icon} size={1.25} /><p>{children}</p></div>;
}

/** Nothing chosen: that is fine, and the quickest way to more. */
function Off({ service, config, held, hears, voices, onPick }: { service: ServiceId; config: ServicesConfig; held: boolean; hears: { available: boolean; staysHere: boolean } | null; voices: number | null; onPick: (id: string) => void }): VNode {
  const a = ABOUT[service];
  const builtin = (service === 'tts' && voices !== null && voices > 0) || (service === 'stt' && hears?.available === true);
  const none = service === 'tts' ? voices === 0 : hears?.available === false;
  const has = config.presets.some((x) => x.service === service && x.id === 'browser');
  return (
    <div class="ev-svc__col">
      <p class="ev-t-body">{a.does}</p>
      <p class="ev-t-body">Without it: {a.without}</p>
      {!held && (builtin && has ? (
        <div class="ev-svc__quick">
          <b>{service === 'tts' ? 'Hear VESTA now' : 'Talk to VESTA now'}</b>
          <p>{service === 'tts' ? 'Your browser has voices of its own: free, nothing to install, no key.' : `Your browser can understand speech: free, nothing to install, no key. ${builtinHearingLine(navigator.userAgent, hears!.staysHere)}`}</p>
          <Button variant="primary" icon={<Icon name={a.icon} />} onClick={() => onPick('browser')}>{service === 'tts' ? "Use this browser's voices" : "Use this browser's hearing"}</Button>
        </div>
      ) : (
        <div class="ev-svc__quick">
          <b>How to begin</b>
          <p>{service === 'llm' ? 'Free, with a good graphics card: install LM Studio, download a model in it, start its server, then pick it on the left. On any other computer: pick an online service, which needs a key and usually costs a little.'
            : `${none ? `${service === 'tts' ? 'This browser has no voices of its own' : 'This browser cannot understand speech by itself'}; another one may. ` : ''}Pick a program on your computer or an online service on the left.${service === 'tts' ? ' Kokoro is free and runs on most computers.' : ''}`}</p>
        </div>
      ))}
      <p class="ev-t-body-sm ev-t-mute">Step by step: docs/AI_SERVICES.md in the game's folder.</p>
    </div>
  );
}

/** One button per service. For hearing it is held down while speaking. */
function Try({ service, preset, name, disabled, why, busy, builtin, hear, onRun, onStart, onResult }: {
  service: ServiceId; preset: ServicePreset; name: string; disabled: boolean; why: string; busy: boolean; builtin: boolean;
  hear: (onListening: () => void) => HearingTest; onRun: () => void; onStart: () => void; onResult: (r: ServiceTestResult) => void;
}): VNode {
  const [talk, setTalk] = useState<'idle' | 'opening' | 'open' | 'thinking'>('idle');
  const now = useRef<HearingTest | null>(null);
  useEffect(() => () => { void now.current?.stop(); }, []);
  if (service !== 'stt') {
    return (
      <div class="ev-svc__try">
        <Button variant="secondary" tone="cyan" size="lg" busy={busy} disabled={disabled} icon={<Icon name={service === 'tts' ? 'voice' : 'ai'} />} onClick={onRun}>Test</Button>
        <p>{busy ? preset.group === 'home' ? 'Waiting. The first answer can take a minute, while the model is loaded.' : `Waiting for ${name}.` : why || (service === 'tts' ? 'VESTA says one line.' : 'VESTA greets you in one sentence.')}</p>
      </div>
    );
  }
  const down = (): void => {
    if (disabled || now.current || talk === 'thinking') return;
    onStart();
    setTalk('opening');
    now.current = hear(() => setTalk((t) => (t === 'opening' ? 'open' : t)));
  };
  const up = (): void => {
    const { current } = now;
    if (!current) return;
    now.current = null;
    setTalk('thinking');
    void current.stop().then((r) => { setTalk('idle'); onResult(r); });
  };
  const isPress = (e: KeyboardEvent): boolean => e.key === ' ' || e.key === 'Enter';
  return (
    <div class="ev-svc__try">
      <span class="ev-svc__hold"
        onPointerDown={(e) => { if (e.button !== 0) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); down(); }} onPointerUp={up} onPointerCancel={up}
        onKeyDown={(e) => { if (!isPress(e)) return; e.preventDefault(); e.stopPropagation(); if (!e.repeat) down(); }} onKeyUp={(e) => { if (isPress(e)) { e.preventDefault(); up(); } }} onFocusOut={up}>
        <Button size="lg" sound={false} tone={talk === 'open' ? 'red' : 'cyan'} active={talk === 'open'} busy={talk === 'thinking'} disabled={disabled} icon={<Icon name="mic" />}>{talk === 'open' ? 'Listening' : 'Hold to test'}</Button>
      </span>
      <p>{why || (talk === 'open' ? 'Speak now, then let go.' : talk === 'opening' ? 'Opening the microphone.' : talk === 'thinking' ? 'Working out what you said.' : `Hold the button, say a few words, let go.${builtin ? '' : ' The recording is sent as soon as you let go.'}`)}</p>
    </div>
  );
}

/** Single characters may have a model of their own. */
function Roles({ config, draft, main, keys, shelf, revision, wrong, onChange, change, onUsed }: {
  config: ServicesConfig; draft: SectionDraft; main: { preset: ServicePreset; draft: Draft; saved: ServiceSettings }; keys: TypedKeys; shelf: Shelf; revision: number; wrong?: string;
  onChange: (role: AiRole, own: Draft | null) => void; change: () => ReturnType<typeof changeOf>; onUsed: () => void;
}): VNode {
  const { services: desk, commands: cmd } = useBridge();
  const [open, setOpen] = useState(() => AI_ROLES.some((r) => draft.roles[r]));
  const [test, setTest] = useState<{ role: AiRole; r: ServiceTestResult | null } | null>(null);
  const list = config.presets.filter((x) => x.service === 'llm');
  const count = AI_ROLES.filter((r) => draft.roles[r]).length;
  const run = async (role: AiRole): Promise<void> => {
    setTest({ role, r: null });
    const own = draft.roles[role];
    if (own?.typed) onChange(role, { ...own, typing: false, agreed: originOf(own.address) });
    const r = await desk!.test({ service: 'llm', draft: change(), role });
    setTest({ role, r });
    if (!r.ok) cmd.uiSound('error');
    onUsed();
  };
  return (
    <div class="ev-svc__roles">
      <button type="button" class="ev-svc__fold ev-hit" aria-expanded={open} onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); setOpen(!open); }}>
        <Icon name={open ? 'minus' : 'plus'} /><span><b>A different model for…</b><small>{count ? `${count} of 4 ${count === 1 ? 'has its' : 'have their'} own` : 'Optional. Everybody uses the main model'}</small></span>
      </button>
      {open && (['director', 'advisor', 'atlas', 'memory'] as const).map((r) => {
        const own = draft.roles[r];
        const saved = config.llm.roles[r];
        const preset = own && presetOf(config, 'llm', own.provider);
        const name = ROLE_NAMES[r];
        const lack: Lack | null = lackOfRole(config, draft, r);
        return (
          <div key={r} class={cx('ev-svc__role', own && 'is-own')}>
            <Field label={name} hint={ROLE_DOES[r]}>
              <Select block value={own ? own.provider : ''} aria-label={`Model for ${name}`} onChange={(id) => {
                setTest(null);
                const p = list.find((x) => x.id === id);
                if (own) shelf.set(slotOf('llm', own.provider, r), { ...own, typing: false });
                const kept = shelf.get(slotOf('llm', id, r)) as Draft | undefined;
                if (kept) return onChange(r, kept);
                const base = p && pick(p, saved);
                // The same program as the main one: start from its address.
                onChange(r, base ? (base.provider === main.draft.provider && saved?.provider !== id ? { ...base, address: main.draft.address } : base) : null);
              }} options={[{ value: '', label: 'The main model' }, ...list.map((x) => ({ value: x.id, label: x.id === 'off' ? 'None: written lines only' : x.label }))]} />
            </Field>
            {own && preset && isServer(preset) && (
              <div class="ev-svc__own">
                <ProviderFields key={preset.id} config={config} service="llm" role={r} preset={preset} draft={own} saved={saved} main={main} keys={keys} revision={revision} change={change} wrong={wrong} onChange={(x) => { setTest(null); onChange(r, { ...own, ...x }); }} />
                {whereOf(preset, own) === 'internet' && preset.id !== main.draft.provider && <Note icon="send" tone="amber">{sentLine('llm', preset, own)}</Note>}
                <div class="ev-svc__try"><Button tone="cyan" busy={test?.role === r && !test.r} disabled={lack?.test === true} onClick={() => void run(r)}>Test</Button>{lack && <p>{lack.text}</p>}</div>
                {test?.role === r && test.r && <Outcome r={test.r} reply={test.r.reply} model={test.r.model} />}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Usage({ config }: { config: ServicesConfig }): VNode {
  const { run, total } = config.usage;
  return (
    <Panel variant="thin" tone="steel" pad="none" cut="sm" class="ev-svc__usage" reveal={3} aria-label="What the game has sent">
      <div class="ev-svc__usagein">
        <div><b>Used so far</b><small>A token is a short word or a piece of a longer one</small></div>
        {IDS.map((s) => (
          <dl key={s} class={`ev-tone-${ABOUT[s].tone}`}>
            <dt><Icon name={ABOUT[s].icon} />{ABOUT[s].name}</dt>
            <dd><span>This session</span>{usageLine(s, sum(run, s))}</dd>
            <dd><span>In total</span>{usageLine(s, sum(total, s))}</dd>
          </dl>
        ))}
      </div>
    </Panel>
  );
}
