/** What the AI services screen holds before it is saved, and the sentences about where things go. No DOM, no network. */
import { AI_ROLES } from '../../../core/ai';
import { bareKey, isKeyLike, WRONG_FIELD } from '../../../core/keys';
import type { AiRole, AiStatus, LlmChange, ServiceChange, ServiceId, ServicePreset, ServicesConfig, ServiceSettings, ServiceWhere, TtsChange, UsageCount, UsageTable } from '../../../core/ai';
import type { Speaker } from '../../../core/types';

export const CAST: readonly Speaker[] = ['vesta', 'rook', 'atlas', 'cantor', 'system'];

/** One provider as it stands in the fields. A typed key is not in here: see TypedKeys. */
export interface Draft {
  provider: string;
  address: string;
  model: string;
  /** The provider listed this model itself, so it may be called anything. */
  listed: boolean;
  /** 0 = no key is typed. Any other number stands for the text in the field and changes with it. */
  typed: number;
  /** The player pressed Remove. */
  dropKey: boolean;
  /** The address is being typed: nobody is asked for a list yet. */
  typing: boolean;
  /** Where the player has sent the typed key by pressing a button. Lists are fetched there with it from then on. */
  agreed: string;
}
export interface SectionDraft extends Draft {
  /** Language model: null = the main model. */
  roles: Record<AiRole, Draft | null>;
  /** Voices: what the player picked here. */
  cast: Partial<Record<Speaker, string>>;
  /** Null: not touched here, see aheadOf(). */
  prepareAhead: boolean | null;
}

/**
 * The keys that are typed and not saved yet, each with the provider it was typed for. Drafts, props and closures of the screen stay in memory
 * for as long as Preact likes; this is the one place that has the text, so that it can be wiped.
 */
export class TypedKeys {
  private readonly held = new Map<string, string>();
  private count = 0;
  get(slot: string): string { return this.held.get(slot) ?? ''; }
  /** Gives the number for `Draft.typed`. */
  set(slot: string, text: string): number {
    const key = bareKey(text);
    if (!key) return this.held.delete(slot), 0;
    this.held.set(slot, key);
    return ++this.count;
  }
  /** Of one service, or all. */
  forget(service = ''): void {
    for (const slot of [...this.held.keys()]) if (slot.startsWith(service)) this.held.delete(slot);
  }
}
export const slotOf = (service: ServiceId, provider: string, role?: AiRole): string => `${service}/${role ?? ''}/${provider}`;

const NO_ROLES: Record<AiRole, null> = { advisor: null, director: null, atlas: null, memory: null };

const blank = (provider: string, address: string, model: string): Draft => ({ provider, address, model, listed: false, typed: 0, dropKey: false, typing: false, agreed: '' });
export const draftOne = (s: ServiceSettings): Draft => blank(s.provider, s.address, s.model);
export function draftOf(service: ServiceId, c: ServicesConfig): SectionDraft {
  const roles = service === 'llm' ? (Object.fromEntries(AI_ROLES.map((r) => { const own = c.llm.roles[r]; return [r, own && draftOne(own)]; })) as SectionDraft['roles']) : { ...NO_ROLES };
  return { ...draftOne(c[service]), roles, cast: {}, prepareAhead: null };
}

/** What the fields show after picking a provider: its usual values, or what is saved when it is the saved one. */
export const pick = (p: ServicePreset, saved: ServiceSettings | null): Draft =>
  saved?.provider === p.id ? draftOne(saved) : blank(p.id, p.address, p.defaultModel ?? '');

export const isServer = (p: ServicePreset | undefined): boolean => p !== undefined && p.kind !== 'off' && p.kind !== 'browser';

const parsed = (address: string): URL | null => {
  const text = address.trim();
  // "http//box": the browser would look for a computer called "http".
  if (!text || /\s/.test(text) || /^https?(?:\/|:(?!\/\/)(?!\d))/i.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    return /^https?:$/.test(url.protocol) && url.hostname && !url.hostname.includes('%') ? url : null;
  } catch {
    return null;
  }
};
/** Can something be reached under this? Half an address leads nowhere yet. */
export const isAddress = (address: string): boolean => parsed(address) !== null;
/** Same address for a key? The server decides by origin; this is only for what the screen says. */
export const originOf = (address: string): string => parsed(address)?.origin ?? address.trim();
/** What the player knows a provider by. A server of his own has only its address: "Another server answered" sounds like the wrong one. */
export const nameOf = (p: ServicePreset, d: Pick<Draft, 'address'>): string => (p.id !== 'custom' ? p.label : (parsed(d.address)?.host ?? 'this server'));

/** none: needs none. typed: in the field. saved, shared: at the server. missing: has to be entered. optional: may be entered. */
export type KeyState = 'none' | 'typed' | 'saved' | 'shared' | 'missing' | 'optional';
export function keyState(p: ServicePreset, d: Draft, saved: ServiceSettings | null, main?: { draft: Draft; saved: ServiceSettings }): KeyState {
  if (p.key === 'none') return 'none';
  if (d.typed) return 'typed';
  const kept = saved?.keySet && !saved.keyShared && !d.dropKey && saved.provider === d.provider && originOf(saved.address) === originOf(d.address);
  if (kept) return 'saved';
  if (main && !d.dropKey && originOf(main.draft.address) === originOf(d.address)) {
    const own = main.draft.typed > 0 || (main.saved.keySet && !main.draft.dropKey && originOf(main.saved.address) === originOf(main.draft.address));
    if (own) return 'shared';
  }
  return p.key === 'required' ? 'missing' : 'optional';
}

/** Will the saved key be deleted by a save? It belongs to the provider and the address it was entered for. */
export const forgets = (d: Draft, saved: ServiceSettings | null): boolean =>
  saved?.keySet === true && !saved.keyShared && !d.dropKey && (d.provider !== saved.provider || (isAddress(d.address) && originOf(d.address) !== originOf(saved.address)));

/** May this provider be asked for its lists without a press of a button? Not with a typed key that would go to an address nobody has confirmed. */
export function mayAsk(p: ServicePreset, d: Draft, key: KeyState, main?: { preset?: ServicePreset; draft: Draft }): boolean {
  if (!isServer(p) || d.typing || key === 'missing' || !isAddress(d.address) || isKeyLike(d.address, 'address')) return false;
  const sent = key === 'shared' && main ? main : { preset: p, draft: d };
  return !sent.draft.typed || sent.preset?.addressEditable === false || sent.draft.agreed === originOf(d.address);
}

/** Only what differs from what is saved. `key`: the typed one; left out where only the difference counts. */
export function changeOne(p: ServicePreset | undefined, d: Draft, saved: ServiceSettings | null, key = ''): ServiceChange {
  const out: ServiceChange = {};
  const fresh = saved?.provider !== d.provider;
  if (fresh) out.provider = d.provider;
  if (!isServer(p)) return out;
  const base = fresh ? { address: p!.address, model: p!.defaultModel ?? '' } : saved!;
  if (p!.addressEditable && (d.address.trim() !== base.address || (fresh && !base.address))) out.address = d.address.trim();
  if (p!.model === 'list' && d.model.trim() !== base.model) out.model = d.model.trim();
  if (d.typed) out.key = key;
  else if (d.dropKey) out.key = null;
  return out;
}

/**
 * `castOf`: voices found for characters that have none with this provider. They go along with the first save. `keys`: for a request; without
 * them a typed key is an empty text, which the server takes for nothing.
 */
export function changeOf(service: ServiceId, c: ServicesConfig, d: SectionDraft, castOf?: Partial<Record<Speaker, string>>, keys?: TypedKeys): LlmChange & TtsChange {
  const preset = presetOf(c, service, d.provider);
  const out: LlmChange & TtsChange = changeOne(preset, d, c[service], keys?.get(slotOf(service, d.provider)));
  if (service === 'llm') {
    const roles: NonNullable<LlmChange['roles']> = {};
    for (const r of AI_ROLES) {
      const own = d.roles[r];
      const saved = c.llm.roles[r];
      if (!own) {
        if (saved) roles[r] = null;
        continue;
      }
      const p = presetOf(c, 'llm', own.provider);
      const change = changeOne(p, own, saved, keys?.get(slotOf('llm', own.provider, r)));
      // A new one would start from the main model's values: say all of it.
      if (!saved) Object.assign(change, { provider: own.provider, ...(isServer(p) ? { model: own.model, ...(p!.addressEditable ? { address: own.address } : {}) } : {}) });
      if (Object.keys(change).length) roles[r] = change;
    }
    if (Object.keys(roles).length) out.roles = roles;
  }
  if (service === 'tts') {
    const same = c.tts.provider === d.provider;
    const cast = Object.fromEntries(CAST.flatMap((s) => (d.cast[s] !== undefined && !(same && d.cast[s] === c.tts.cast[s]) ? [[s, d.cast[s]]] : []))) as Partial<Record<Speaker, string>>;
    const ahead = aheadOf(c, d);
    if (ahead !== c.tts.prepareAhead && isServer(preset)) out.prepareAhead = ahead;
    if (Object.keys(cast).length || (Object.keys(out).length && castOf)) {
      for (const s of CAST) if (castOf?.[s] && cast[s] === undefined && !(same && c.tts.cast[s] === castOf[s])) cast[s] = castOf[s];
    }
    if (Object.keys(cast).length) out.cast = cast;
  }
  return out;
}
export const isDirty = (service: ServiceId, c: ServicesConfig, d: SectionDraft): boolean => Object.keys(changeOf(service, c, d)).length > 0;

export const presetOf = (c: ServicesConfig, service: ServiceId, id: string): ServicePreset | undefined => c.presets.find((p) => p.service === service && p.id === id);
export const lockOf = (c: ServicesConfig, service: ServiceId, field: 'provider' | 'address' | 'model' | 'key'): string | undefined => c.locked.find((l) => l.field === `${service}.${field}`)?.env;

/** The page where a key is made, if it is one that can be shown as a link: the address comes from the game server. */
export const keyPageOf = (p: ServicePreset): string | null => (p.keyPage?.startsWith('https://') ? p.keyPage : null);

/** The names of the characters that can have a model of their own. */
export const ROLE_NAMES: Record<AiRole, string> = { director: 'The Chorus', advisor: 'VESTA and ROOK', atlas: 'ATLAS', memory: 'Memory of the Chorus' };

/** What this browser has; missing while it has not been asked. */
export interface BrowserHas { voices?: number; hearing?: boolean }
/** Why something cannot be saved yet. `test`: it cannot be tried either. */
export interface Lack { text: string; test: boolean }

function lackOne(c: ServicesConfig, service: ServiceId, p: ServicePreset, d: Draft, saved: ServiceSettings | null, main?: { draft: Draft; saved: ServiceSettings }): Lack | null {
  if (!isServer(p)) return null;
  const no = (text: string, test = true): Lack => ({ text, test });
  const held = main ? undefined : lockOf(c, service, 'address');
  if (p.addressEditable && !held) {
    if (!d.address.trim()) return no('Enter the address of the server.');
    if (isKeyLike(d.address, 'address')) return no(`Address: ${WRONG_FIELD}`);
    if (!isAddress(d.address)) return no('This is not an address yet. It looks like 192.168.1.20:1234.');
  }
  if (keyState(p, d, saved, main) === 'missing') return no(`${p.label} needs a key.`);
  if (p.model !== 'list' || (!main && lockOf(c, service, 'model'))) return null;
  if (!d.listed && !(d.provider === saved?.provider && d.model === saved.model) && isKeyLike(d.model, 'model')) return no(`Model: ${WRONG_FIELD}`);
  // Voices and hearing have a usual model, which the game server fills in.
  return p.group === 'online' && !d.model.trim() && !p.defaultModel ? no('Pick a model from the list.', false) : null;
}

/** What is missing before one service can be saved: a thing that would only fail later must not be called "saved". */
export function lackOf(service: ServiceId, c: ServicesConfig, d: SectionDraft, has: BrowserHas = {}): Lack | null {
  const p = presetOf(c, service, d.provider);
  if (!p) return null;
  if (p.kind === 'browser' && ((service === 'tts' && has.voices === 0) || (service === 'stt' && has.hearing === false))) {
    return { text: service === 'tts' ? 'This browser has no voices.' : 'This browser cannot understand speech.', test: true };
  }
  const own = lackOne(c, service, p, d, c[service]);
  if (own || service !== 'llm') return own;
  for (const r of AI_ROLES) {
    const role = d.roles[r];
    const preset = role && presetOf(c, 'llm', role.provider);
    const lack = role && preset && lackOne(c, 'llm', preset, role, c.llm.roles[r], { draft: d, saved: c.llm });
    if (lack) return { text: `${ROLE_NAMES[r]}: ${lack.text}`, test: false };
  }
  return null;
}

/** For a character's own model. */
export const lackOfRole = (c: ServicesConfig, d: SectionDraft, r: AiRole): Lack | null => {
  const role = d.roles[r];
  const p = role && presetOf(c, 'llm', role.provider);
  return role && p ? lackOne(c, 'llm', p, role, c.llm.roles[r], { draft: d, saved: c.llm }) : null;
};

/** Are lines prepared ahead, as the switch shows it? Until the player decides: as it was, or for a new place yes at home and no where each line may cost money. */
export function aheadOf(c: ServicesConfig, d: SectionDraft): boolean {
  if (d.prepareAhead !== null) return d.prepareAhead;
  const p = presetOf(c, 'tts', d.provider);
  if (!p || !isServer(p)) return c.tts.prepareAhead;
  const online = whereOf(p, d) === 'internet';
  return c.tts.provider === d.provider && (c.tts.where === 'internet') === online ? c.tts.prepareAhead : !online;
}

// ------------------------------------------------------------------------------------ where it goes

/** Where an address leads, from its name alone. The rules of server/net.ts, for an address that is not saved yet. */
export function whereIs(address: string): ServiceWhere {
  let host: string;
  try {
    host = new URL(originOf(address)).hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  } catch {
    return 'internet';
  }
  if (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '::1') return 'computer';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ? 'network' : 'internet';
  if (host.includes(':')) return /^(f[cd]|fe[89ab])/.test(host) ? 'network' : 'internet';
  return !host.includes('.') || /\.(local|lan|home|internal|home\.arpa)$/.test(host) ? 'network' : 'internet';
}

/** Null: nowhere, also while the address is not one yet. */
export function whereOf(p: ServicePreset, d: Pick<Draft, 'address' | 'model'>): ServiceWhere | null {
  if (p.kind === 'off') return null;
  if (p.kind === 'browser') return 'browser';
  if (p.group === 'online') return 'internet';
  // Ollama passes models with a cloud name on to its own servers.
  if (p.id === 'ollama' && /[:-]cloud$/i.test(d.model)) return 'internet';
  return isAddress(d.address) ? whereIs(d.address) : null;
}

const SENT: Record<ServiceId, string> = {
  llm: 'the state of the battle, what you type or say to VESTA, a short record of your earlier battles, and your wishes for ATLAS',
  tts: 'the lines the characters speak, with a hint such as "dry" or "urgent"',
  stt: 'the recording made while you hold the talk key. The microphone is closed at all other times',
};

export function sentLine(service: ServiceId, p: ServicePreset, d: Draft): string {
  const where = whereOf(p, d);
  if (!where) return 'Enter an address to see where it goes.';
  const host = parsed(d.address)?.host ?? '';
  if (where === 'computer') return `Stays on this computer: ${SENT[service]}.`;
  if (where === 'network') return `Stays on your own network and goes to ${host}: ${SENT[service]}.`;
  const to = p.group === 'online' ? p.label : p.id === 'ollama' && whereIs(d.address) !== 'internet' ? 'Ollama, because this model runs on its servers,' : host;
  return `Goes over the internet to ${to}: ${SENT[service]}.`;
}

/** The browser and who makes it, for the sentence about its speech recognition. */
export function browserOf(agent: string): { name: string; maker: string | null } {
  if (/Edg\//.test(agent)) return { name: 'Edge', maker: 'Microsoft' };
  if (/Firefox\//.test(agent)) return { name: 'Firefox', maker: 'Mozilla' };
  if (/OPR\/|Vivaldi|SamsungBrowser/.test(agent)) return { name: 'Your browser', maker: null };
  if (/Chrome\//.test(agent)) return { name: 'Chrome', maker: 'Google' };
  if (/Safari\//.test(agent)) return { name: 'Safari', maker: 'Apple' };
  return { name: 'Your browser', maker: null };
}

export function builtinHearingLine(agent: string, staysHere: boolean): string {
  const { name, maker } = browserOf(agent);
  if (staysHere) return `${name} understands you on this computer. Nothing you say is sent anywhere.${name === 'Firefox' ? ' It may have to download a language file the first time.' : ''}`;
  if (name === 'Safari') return 'Safari uses the speech engine of Siri, which may send what you say while you hold the talk key to Apple.';
  return `${name} sends what you say while you hold the talk key to ${maker ? `${maker}'s servers` : 'the servers of its maker'}, which turn it into text. The game itself keeps no recording.`;
}

export function builtinVoiceLine(online: number, total: number): string {
  if (!online) return 'Nothing is sent: these voices are part of this computer.';
  const { maker } = browserOf(typeof navigator === 'undefined' ? '' : navigator.userAgent);
  const to = maker ?? 'the maker of your browser';
  if (online === total) return `Your browser sends the lines the characters speak to ${to}, whose servers do the talking.`;
  return `A voice marked "online" sends the lines it speaks to ${to}. The others are part of this computer and send nothing.`;
}

// ------------------------------------------------------------------------------------ what the rest of the interface says

/** The player has not chosen anything for this: no fault, nothing to repair. */
export const isUnset = (ai: AiStatus, id: ServiceId): boolean => ai.services?.[id].state === 'off';

const NAMES: Record<ServiceId, string> = { llm: 'the language model', tts: 'the voices', stt: 'the hearing' };
const PLACE = (where: ServiceWhere, label: string): string =>
  where === 'computer' ? 'on this computer' : where === 'network' ? 'on your own network' : where === 'browser' ? 'in your browser' : `online at ${label}`;
const listed = (x: string[]): string => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`);
const upper = (t: string): string => t[0].toUpperCase() + t.slice(1);

/** One line for the Minds panel, true to what is set up. */
export function whereSummary(ai: AiStatus): string {
  const s = ai.services;
  if (!s) return ai.server ? '' : 'The game server is not running. The game goes on with written lines.';
  const places = new Map<string, string[]>();
  const add = (place: string, what: string): void => { places.set(place, [...(places.get(place) ?? []), what]); };
  for (const id of ['llm', 'tts', 'stt'] as const) {
    const { where, label } = s[id];
    if (where) add(PLACE(where, label), NAMES[id]);
  }
  const own = new Set(Object.values(s.llm.roles ?? {}).flatMap((r) => (r.where ? [PLACE(r.where, r.label)] : [])));
  if (s.llm.where) own.delete(PLACE(s.llm.where, s.llm.label));
  for (const place of own) add(place, 'the model of some characters');
  if (!places.size) return 'Nothing is set up, and nothing is contacted. The game is complete this way.';
  return [...places].map(([place, what]) => `${upper(listed(what))} ${what.length > 1 || what[0] === NAMES.tts ? 'run' : 'runs'} ${place}.`).join(' ');
}

/** "on your own network", "by ElevenLabs"... after "Lines are voiced". */
export const voicedBy = (ai: AiStatus): string => {
  const t = ai.services?.tts;
  return !t ? '' : t.where === 'computer' ? ' on this computer' : t.where === 'network' ? ' on your own network' : t.where === 'browser' ? ' by your browser' : ` online by ${t.label}`;
};

/** What a lamp says beside the name of the service. */
export function lampOf(ai: AiStatus, id: ServiceId): { state: 'ready' | 'off' | 'down'; text: string; why?: string } {
  const ok = ai[id];
  const s = ai.services?.[id];
  if (!s) return ok ? { state: 'ready', text: id === 'llm' ? ai.model ?? 'ready' : 'ready' } : { state: 'down', text: ai.server ? 'Not answering' : 'No game server' };
  if (s.state === 'off') return { state: 'off', text: 'Not set up' };
  // Off for the main model, but some characters have their own.
  const label = s.where ? s.label : [...new Set(Object.values(s.roles ?? {}).filter((r) => r.where).map((r) => r.label))].join(', ') || s.label;
  return s.state === 'ready' ? { state: 'ready', text: label } : { state: 'down', text: `${label}: not answering`, ...(s.problem ? { why: s.problem } : {}) };
}

// ------------------------------------------------------------------------------------ usage

export function sum(table: UsageTable, service: ServiceId): UsageCount {
  const out: UsageCount = { calls: 0, failures: 0, tokensIn: 0, tokensOut: 0, characters: 0, seconds: 0 };
  for (const row of Object.values(table[service] ?? {})) for (const k of Object.keys(out) as (keyof UsageCount)[]) out[k] += row[k] ?? 0;
  return out;
}

const n = (v: number): string => Math.round(v).toLocaleString('en-US');
const many = (v: number, one: string, more: string): string => `${n(v)} ${Math.round(v) === 1 ? one : more}`;
/** One row of the usage strip in plain words. */
export function usageLine(service: ServiceId, u: UsageCount): string {
  if (!u.calls) return 'nothing';
  const failed = u.failures ? `, ${n(u.failures)} failed` : '';
  if (service === 'llm') return `${many(u.calls, 'request', 'requests')}${failed}, ${n(u.tokensIn)} tokens sent, ${n(u.tokensOut)} received`;
  if (service === 'tts') return `${many(u.calls, 'line', 'lines')}${failed}, ${many(u.characters, 'letter', 'letters')}`;
  return `${many(u.calls, 'recording', 'recordings')}${failed}, ${many(u.seconds, 'second', 'seconds')}`;
}
