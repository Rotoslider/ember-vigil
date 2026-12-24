/** The fields of one provider: address, key, model. For a whole service, and for one character's own model. */
import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AiRole, ModelList, ServiceChange, ServiceId, ServiceOutcome, ServicePreset, ServicesConfig, ServiceSettings, VoiceList } from '../../../core/ai';
import { Button, ComboBox, Field, Portrait, SecretInput, TextInput } from '../../components';
import { Icon } from '../../icons';
import { cx, useBridge } from '../../lib';
import { isAdrift } from '../../lib/nav';
import { forgets, isAddress, keyPageOf, keyState, lockOf, mayAsk, nameOf, originOf, slotOf } from './model';
import type { Draft, KeyState, TypedKeys } from './model';

/** Typing pauses this long before the provider is asked. */
const TYPING_MS = 900;

/**
 * A list from the provider, asked for again whenever `sign` changes; null `sign` = not now. The change with the key in it goes into the
 * request and is not kept: only `sign`, which has no key in it, decides when to ask.
 */
export function useList<T extends ModelList | VoiceList>(sign: string | null, ask: () => Promise<T>): { list: T | null; busy: boolean } {
  const [state, set] = useState<{ sign: string; list: T | null } | null>(null);
  const first = useRef(true);
  useEffect(() => {
    if (sign === null) return;
    let gone = false;
    const t = setTimeout(() => {
      void ask().then((list) => { if (!gone) set({ sign, list }); });
    }, first.current ? 0 : TYPING_MS);
    first.current = false;
    return () => { gone = true; clearTimeout(t); };
  }, [sign]);
  const here = state !== null && state.sign === sign;
  return { list: here ? state.list : null, busy: sign !== null && !here };
}

/** Changes when the list has to be fetched again; null while nobody may be asked. `length` is that of the typed key: a few letters are not one yet. */
export function signOf(p: ServicePreset | undefined, d: Draft, key: KeyState, revision: number, length: number, main?: { preset?: ServicePreset; draft: Draft }): string | null {
  if (!p || !mayAsk(p, d, key, main) || (d.typed && length < 8)) return null;
  return JSON.stringify([p.id, d.address.trim(), key, d.typed, key === 'shared' ? main?.draft.typed : 0, revision]);
}

export function Fixed({ env, children }: { env: string; children?: ComponentChildren }): VNode {
  return <div class="ev-svc__fixed"><Icon name="lock" /><span>{children && <b>{children}</b>}Fixed by the environment variable <code>{env}</code></span></div>;
}

/** What happened, in a sentence, with the time it took. */
export function Outcome({ r, reply, model }: { r: ServiceOutcome; reply?: string; model?: string }): VNode {
  const box = useRef<HTMLDivElement>(null);
  // It may appear below the edge of the panel.
  useEffect(() => { (box.current?.nextElementSibling ?? box.current)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [r]);
  return (
    <div ref={box} class={cx('ev-svc__outcome', r.ok ? 'ev-tone-green' : 'ev-tone-amber')} role="status">
      <Icon name={r.ok ? 'check' : 'warning'} size={1.375} />
      <div class="ev-grow">
        <p>{r.message}</p>
        {r.detail && <small>It said: {r.detail}</small>}
        {model && <small>Model: {model}</small>}
        {reply && <q>{reply}</q>}
      </div>
      {r.ms >= 50 && !/\d seconds?/.test(r.message) && <time>{(r.ms / 1000).toFixed(1)} s</time>}
    </div>
  );
}

export interface ProviderFieldsProps {
  config: ServicesConfig;
  service: ServiceId;
  role?: AiRole;
  preset: ServicePreset;
  draft: Draft;
  saved: ServiceSettings | null;
  /** For a role: the main model, whose key it may use. */
  main?: { preset?: ServicePreset; draft: Draft; saved: ServiceSettings };
  keys: TypedKeys;
  onChange: (patch: Partial<Draft>) => void;
  /** The change as it would be saved, for asking the provider. */
  change: () => ServiceChange;
  /** Goes up when something was saved. */
  revision: number;
  /** The field that the server complained about. */
  wrong?: string;
}

export function ProviderFields(p: ProviderFieldsProps): VNode {
  const desk = useBridge().services!;
  const { preset, draft: d, saved, keys, onChange: set } = p;
  const slot = slotOf(p.service, preset.id, p.role);
  const key = keyState(preset, d, saved, p.main);
  const lock = (f: 'address' | 'model' | 'key'): string | undefined => (p.role ? undefined : lockOf(p.config, p.service, f));
  const sign = signOf(preset.model === 'list' ? preset : undefined, d, key, p.revision, keys.get(slot).length, p.main);
  const { list, busy } = useList(sign, () => desk.models(p.service, p.change(), p.role));
  // A provider that was just picked: propose a quick and cheap one.
  useEffect(() => {
    if (list?.suggested && !d.model && d.provider !== saved?.provider) set({ model: list.suggested, listed: true });
  }, [list]);
  // Remove and Keep it take each other's place: the focus would be lost with the button.
  const keyBox = useRef<HTMLDivElement>(null);
  const before = useRef(d.dropKey);
  useEffect(() => {
    if (before.current !== d.dropKey && isAdrift()) keyBox.current?.querySelector('input')?.focus();
    before.current = d.dropKey;
  }, [d.dropKey]);
  const online = preset.group === 'online';
  const wrong = (f: string): boolean => p.wrong === `${p.service}.${f}`;
  const name = nameOf(preset, d);
  const page = keyPageOf(preset);
  const lists = p.service === 'tts' ? 'voices' : 'models';
  const waits = d.typed > 0 && preset.addressEditable && isAddress(d.address) && d.agreed !== originOf(d.address);
  return (
    <>
      {preset.addressEditable && (
        <Field stack label="Address" hint={lock('address') ? undefined : preset.address ? 'The usual one is filled in. Change it if the program runs on another computer, like 192.168.1.20:1234' : 'Where the server answers, like 192.168.1.20:1234 or https://example.com/v1'}>
          {lock('address') ? <Fixed env={lock('address')!}>{d.address}</Fixed>
            : <TextInput block mono value={d.address} maxLength={400} invalid={wrong('address')} aria-label="Address" placeholder={preset.address || 'http://'} onInput={(address) => set({ address, typing: true })} onBlur={() => { if (d.typing) set({ typing: false }); }} onSubmit={() => set({ typing: false })} />}
        </Field>
      )}
      {preset.key !== 'none' && (
        <Field stack label={preset.key === 'required' ? 'API key' : 'API key, if the server wants one'}
          hint={<>A long password that lets the game use {online ? `your account with ${name}` : 'this server'}. It is kept on this computer only and sent only to {online ? `${name}, also to ask for the list of ${lists}` : 'this address'}.</>}>
          {lock('key') ? <Fixed env={lock('key')!}>{saved?.keyEnd ? `Key ends in ${saved.keyEnd}` : undefined}</Fixed> : (
            <div class="ev-svc__key" ref={keyBox}>
              <SecretInput block filled={d.typed} initial={() => keys.get(slot)} maxLength={512} invalid={wrong('key')} aria-label="API key" onInput={(text) => set({ typed: keys.set(slot, text), dropKey: false })}
                placeholder={key === 'saved' ? 'Paste another key to replace it' : 'Paste the key here'} />
              {waits && (preset.model === 'list' || p.service === 'tts') && (
                <div class="ev-svc__ask"><Button size="sm" tone="cyan" onClick={() => set({ typing: false, agreed: originOf(d.address) })}>Ask this server for its {lists}</Button><span>The key goes to {name} when you press this, Test or Save.</span></div>
              )}
              {key === 'saved' && (
                <div class="ev-svc__keyrow ev-tone-green"><Icon name="lock" /><span>Key saved{saved?.keyEnd ? ` (ends in ${saved.keyEnd})` : ''}</span><Button size="sm" variant="ghost" tone="red" onClick={() => set({ dropKey: true })}>Remove</Button></div>
              )}
              {key === 'shared' && <div class="ev-svc__keyrow ev-tone-green"><Icon name="lock" /><span>Uses the same key as the main model</span></div>}
              {d.dropKey && !d.typed && saved?.keySet && (
                <div class="ev-svc__keyrow ev-tone-amber"><Icon name="warning" /><span>The saved key is deleted when you save</span><Button size="sm" variant="ghost" onClick={() => set({ dropKey: false })}>Keep it</Button></div>
              )}
              {(key === 'missing' || key === 'typed') && page && (
                <p class="ev-svc__page">Get a key at <a class="ev-hit" tabIndex={0} href={page} target="_blank" rel="noopener noreferrer">{page.replace(/^https:\/\//, '')}</a></p>
              )}
              {forgets(d, saved) && <p class="ev-svc__page ev-svc__page--bad"><Icon name="warning" /><span>The key saved for {saved!.label} is deleted when you save this.</span></p>}
            </div>
          )}
        </Field>
      )}
      {preset.model === 'list' && (
        <Field stack label="Model" hint={p.service === 'llm' ? online ? 'A small, quick one is best: the game sends many short requests' : 'Empty = the first one the program offers' : undefined}>
          {lock('model') ? <Fixed env={lock('model')!}>{d.model}</Fixed> : (
            <div class="ev-svc__key">
              <ComboBox block busy={busy} value={d.model} invalid={wrong('model')} aria-label="Model" onChange={(model) => set({ model, listed: list?.models.some((m) => m.id === model) ?? false })}
                placeholder={key === 'missing' ? 'Enter the key first' : busy ? 'Asking for the list…' : online ? 'Pick a model' : 'The first one it offers'}
                options={(list?.models ?? []).map((m) => ({ value: m.id, label: m.label, ...(m.label !== m.id ? { hint: m.id } : {}) }))} />
              {list && !list.ok && p.service !== 'tts' && <p class="ev-svc__page ev-svc__page--bad"><Icon name="warning" /><span>{list.message}{list.code === 'key' ? '' : ' You can type the name of a model as well.'}</span></p>}
            </div>
          )}
        </Field>
      )}
    </>
  );
}

/** VESTA's own words. */
export function Said({ children }: { children: ComponentChildren }): VNode {
  return <div class="ev-svc__said"><Portrait who="vesta" size={3.5} /><q>{children}</q></div>;
}
