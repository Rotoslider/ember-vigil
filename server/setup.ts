/**
 * What the player chose for the three services: the configuration files, under what the screen saved in <dataDir>/services.json,
 * under the environment. This module is the only one that reads or writes that file, and the only one that sees the keys in it.
 */
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { AI_ROLES, type AiRole, type LlmChange, type ServiceChange, type ServiceId, type ServicesChange, type ServicesConfig, type ServiceSettings, type ServiceWhere, type TtsChange } from '../src/core/ai';
import type { Speaker } from '../src/core/types';
import type { ServerConfig } from './config';
import { ServiceError } from './errors';
import { keepToOwner, removeFile, writeAtomic } from './files';
import { httpsMessage, isKeyLike, isKeyShaped, keyMayTravel, originOf, reachOf, tidyAddress, tidyKey, WRONG_FIELD } from './net';
import { presetOf, PRESETS, type Preset } from './presets';
import { hasUnseen, visible } from './text';

export const SPEAKERS: readonly Speaker[] = ['vesta', 'rook', 'atlas', 'cantor', 'system'];
const SERVICES: readonly ServiceId[] = ['llm', 'tts', 'stt'];

/** Where one kind of request goes. */
export interface Slot {
  provider: string;
  preset: Preset;
  address: string;
  model: string;
  key: string;
  keyOrigin: string;
  /** The key comes from the environment. */
  keyFixed?: boolean;
  /** A role that borrows the main key. */
  keyShared?: boolean;
}
export interface Setup {
  llm: Slot;
  roles: Partial<Record<AiRole, Slot>>;
  tts: Slot & { cast: Record<Speaker, string>; prepareAhead: boolean };
  stt: Slot;
}

/**
 * services.json, per service. A missing address or model is the one of the files, which may change later. A key without `keyOrigin`
 * is never used. An empty key says: none, not even the one of a file.
 */
interface Saved {
  provider: string;
  address?: string;
  model?: string;
  key?: string;
  keyOrigin?: string;
}
interface SavedLlm extends Partial<Saved> { roles?: Partial<Record<AiRole, Saved>> }
interface SavedTts extends Partial<Saved> {
  prepareAhead?: boolean;
  /** Per provider, so that trying another one does not lose the cast. */
  casts?: Record<string, Partial<Record<Speaker, string>>>;
}
export interface SavedServices {
  version: 1;
  llm?: SavedLlm;
  tts?: SavedTts;
  stt?: Saved;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const bad = (message: string): ServiceError => new ServiceError('rejected', message, { status: 400 });

// ---------------------------------------------------------------------------------------------- the file

export const servicesFile = (dataDir: string): string => path.join(dataDir, 'services.json');

function checkSaved(v: unknown): Saved | undefined {
  if (!isRecord(v) || typeof v.provider !== 'string') return undefined;
  const out: Saved = { provider: v.provider, ...(typeof v.address === 'string' ? { address: v.address } : {}), ...(typeof v.model === 'string' ? { model: v.model } : {}) };
  if (typeof v.key === 'string') Object.assign(out, { key: v.key, keyOrigin: str(v.keyOrigin) });
  return out;
}

/** Tolerant: what does not have the right shape is left out. Nothing of the file is ever printed. */
export function readSaved(dataDir: string): SavedServices {
  const file = servicesFile(dataDir);
  const none: SavedServices = { version: 1 };
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    if (code !== 'ENOENT') console.warn(`[services] data/services.json cannot be read (${code}): what was chosen on the AI services screen is not in use`);
    return none;
  }
  // Copied in by hand or restored from a backup: only the owner may read it.
  if (!keepToOwner(file)) console.warn('[services] data/services.json cannot be made private: other users of this computer may be able to read the keys in it');
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    console.warn('[services] data/services.json is damaged and is ignored; saving on the AI services screen replaces it');
    return none;
  }
  if (!isRecord(v)) return none;
  if (typeof v.version === 'number' && v.version > none.version) keepNewer(dataDir, v, v.version);
  let llm: SavedLlm | undefined = checkSaved(v.llm);
  if (isRecord(v.llm) && isRecord(v.llm.roles)) {
    llm = { ...llm, roles: {} };
    for (const role of AI_ROLES) {
      const r = checkSaved(v.llm.roles[role]);
      if (r) llm.roles![role] = r;
    }
  }
  let tts: SavedTts | undefined;
  if (isRecord(v.tts)) {
    tts = checkSaved(v.tts) ?? {};
    if (typeof v.tts.prepareAhead === 'boolean') tts.prepareAhead = v.tts.prepareAhead;
    if (isRecord(v.tts.casts)) {
      tts.casts = {};
      for (const [provider, cast] of Object.entries(v.tts.casts)) {
        if (!presetOf('tts', provider) || !isRecord(cast)) continue;
        tts.casts[provider] = Object.fromEntries(SPEAKERS.flatMap((s) => (typeof cast[s] === 'string' ? [[s, cast[s]]] : [])));
      }
    }
  }
  const stt = checkSaved(v.stt);
  return { version: 1, ...(llm ? { llm } : {}), ...(tts ? { tts } : {}), ...(stt ? { stt } : {}) };
}

/** The file of a newer game: the next save writes what this one understands. The rest is kept beside it, but never a key. */
function keepNewer(dataDir: string, v: unknown, version: number): void {
  const name = `services.v${Math.floor(version)}.json`;
  console.warn(`[services] data/services.json was written by a newer version of the game; a copy without the keys is in data/${name}`);
  try {
    writeFileSync(path.join(dataDir, name), JSON.stringify(v, (k, x: unknown) => (/key|token|secret|password/i.test(k) ? undefined : x), 2), { mode: 0o600 });
  } catch {
    // a copy is a courtesy
  }
}

export async function writeSaved(dataDir: string, saved: SavedServices): Promise<void> {
  await writeAtomic(servicesFile(dataDir), `${JSON.stringify(saved, null, 2)}\n`, 0o600);
}

/**
 * A crash in the middle of a save leaves a temporary file, which may hold a key; so does a save that Windows refused while another
 * program held that file. One that cannot be removed now is tried for a while longer, and named if it stays; the others go all the same.
 */
export function sweep(dataDir: string): void {
  let names: string[];
  try {
    names = readdirSync(dataDir);
  } catch {
    return; // no data directory yet
  }
  for (const name of names) {
    if (!/^services\.json\..*\.tmp$/.test(name)) continue;
    const file = path.join(dataDir, name);
    try {
      rmSync(file, { force: true });
    } catch {
      void removeFile(file).catch(() => console.warn(`[services] data/${visible(name)} is left over from a save and cannot be removed: it may hold a key, delete it`));
    }
  }
}

// ---------------------------------------------------------------------------------------------- layers

const warned = new Set<string>();
/** Once per run: the files are looked at again on every change. */
function warn(text: string): void {
  if (!warned.has(text)) console.warn(`[config] ${text}`);
  warned.add(text);
}

const offSlot = (service: ServiceId): Slot => ({ provider: 'off', preset: presetOf(service, 'off')!, address: '', model: '', key: '', keyOrigin: '' });

/** The provider that the files or the environment mean. An address says more than nothing, a name more than an address. */
function fileSlot(cfg: ServerConfig, service: ServiceId): Slot {
  const own = service === 'stt' ? { ...cfg.stt, baseUrl: cfg.stt.url } : cfg[service];
  if (own.provider === 'browser' && presetOf(service, 'browser')) return { ...offSlot(service), provider: 'browser', preset: presetOf(service, 'browser')! };
  let address = own.baseUrl.trim();
  if (!address && own.apiKey && !own.provider) warn(`${service}: a key is configured${service === 'llm' ? ' (EV_LLM_KEY or a file)' : ''} but no address to use it for. It is not used; name the provider in config/ai.local.json, or enter the key on the AI services screen.`);
  if (!address || own.provider === 'off') return offSlot(service);
  const bridge = service === 'stt' ? cfg.stt.format === 'choom' || own.provider === 'choom' : service === 'tts' && (!own.provider || own.provider === 'choom');
  try {
    const tidy = tidyAddress(address, { whole: bridge || own.provider === 'whispercpp', ...(service === 'llm' ? { version: '/v1' } : {}) });
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(address)) address = tidy; // "localhost:1234/v1"; an address that is whole stays as it is written
  } catch (err) {
    warn(`${service}: the configured address is ignored. ${(err as Error).message}`);
    return offSlot(service);
  }
  let preset = own.provider ? presetOf(service, own.provider) : undefined;
  if (own.provider && !preset) warn(`${service}: there is no provider "${own.provider}"`);
  preset ??= PRESETS[service].find((p) => p.group === 'online' && originOf(p.address) === originOf(address));
  preset ??= presetOf(service, service === 'tts' || (service === 'stt' && cfg.stt.format === 'choom') ? 'choom' : 'custom')!;
  // An old file has the whole endpoint for hearing. The base is what the model list hangs on.
  if (service === 'stt' && !bridge) {
    const base = address.replace(/\/audio\/transcriptions\/?$/, '');
    if (/^\/?$|\/v\d+$/.test(new URL(base).pathname)) address = base;
  }
  let key = own.apiKey;
  if (key) {
    try {
      key = tidyKey(key);
    } catch {
      warn(`${service}: the configured key has characters that no key has, and is ignored`);
      key = '';
    }
  }
  const keyFixed = key !== '' && cfg.locked.some((l) => l.field === `${service}.key`);
  return named({ provider: preset.id, preset, address, model: own.model || (service === 'stt' && preset.id === 'custom' ? 'whisper-1' : (preset.defaultModel ?? '')), key, keyOrigin: key ? originOf(address) : '', ...(keyFixed ? { keyFixed } : {}) });
}

/** A server that the player entered has no name but its address: "Another server answered" would sound like the wrong one. */
const named = (slot: Slot): Slot => (slot.preset.id === 'custom' ? { ...slot, preset: { ...slot.preset, label: new URL(slot.address).host } } : slot);

const isLocked = (cfg: ServerConfig, field: string): boolean => cfg.locked.some((l) => l.field === field);

function savedSlot(cfg: ServerConfig, service: ServiceId, saved: Partial<Saved> | undefined, base: Slot): Slot {
  if (!saved?.provider) return base;
  const held = isLocked(cfg, `${service}.provider`);
  const preset = held ? base.preset : presetOf(service, saved.provider);
  if (!preset) {
    warn(`${service}: data/services.json names a provider that this version does not have; the configuration files are used instead`);
    return base;
  }
  if (preset.kind === 'off' || preset.kind === 'browser') return { ...offSlot(service), provider: preset.id, preset };
  const files = base.provider === preset.id ? base : undefined;
  const address = held ? base.address : preset.addressEditable ? (saved.address ?? files?.address ?? preset.address) : preset.address;
  if (!address) return offSlot(service);
  const origin = originOf(address);
  const slot = named({ provider: preset.id, preset, address, model: isLocked(cfg, `${service}.model`) ? base.model : (saved.model ?? files?.model ?? ''), key: '', keyOrigin: '' });
  // For a language model, empty means the first of the list. Voices and hearing have no such rule.
  if (!slot.model && service !== 'llm') slot.model = preset.defaultModel ?? '';
  if (base.keyFixed && base.keyOrigin === origin) return { ...slot, key: base.key, keyOrigin: origin, keyFixed: true };
  if (saved.key !== undefined) return saved.key && saved.keyOrigin === origin ? { ...slot, key: saved.key, keyOrigin: origin } : slot;
  return base.key && base.keyOrigin === origin ? { ...slot, key: base.key, keyOrigin: origin } : slot;
}

export function resolveSetup(cfg: ServerConfig, saved: SavedServices): Setup {
  const llm = savedSlot(cfg, 'llm', saved.llm, fileSlot(cfg, 'llm'));
  const roles: Setup['roles'] = {};
  for (const role of AI_ROLES) {
    const own = saved.llm?.roles?.[role];
    if (!own) continue;
    if (!presetOf('llm', own.provider)) {
      warn(`llm: data/services.json names a provider for "${role}" that this version does not have; it uses the main model`);
      continue;
    }
    // The environment fixes the main model only.
    const slot = savedSlot({ ...cfg, locked: [] }, 'llm', own, offSlot('llm'));
    const borrow = !slot.key && own.key === undefined && llm.key !== '' && llm.keyOrigin === originOf(slot.address);
    roles[role] = borrow ? { ...slot, key: llm.key, keyOrigin: llm.keyOrigin, keyShared: true } : slot;
  }
  const tts = savedSlot(cfg, 'tts', saved.tts, fileSlot(cfg, 'tts'));
  const stt = savedSlot(cfg, 'stt', saved.stt, fileSlot(cfg, 'stt'));
  const online = tts.address !== '' && reachOf(tts.address) === 'internet';
  const files = fileSlot(cfg, 'tts');
  const cast = Object.fromEntries(SPEAKERS.map((s) => {
    const fromFile = files.provider === tts.provider && Object.hasOwn(cfg.tts.voices, s) ? cfg.tts.voices[s].voice : '';
    return [s, saved.tts?.casts?.[tts.provider]?.[s] || fromFile || tts.preset.cast?.[s] || ''];
  })) as Record<Speaker, string>;
  return { llm, roles, tts: { ...tts, cast, prepareAhead: saved.tts?.prepareAhead ?? cfg.tts.prepareAhead ?? !online }, stt };
}

/** Where the words go in the end. Ollama passes models with a cloud name on to its own servers. */
export function whereRuns(slot: Pick<Slot, 'preset' | 'provider' | 'address' | 'model'>): ServiceWhere | null {
  if (slot.preset.kind === 'off') return null;
  if (slot.preset.kind === 'browser') return 'browser';
  if (slot.provider === 'ollama' && /[:-]cloud$/i.test(slot.model)) return 'internet';
  return reachOf(slot.address);
}

// ---------------------------------------------------------------------------------------------- what the screen sees

function view(slot: Slot): ServiceSettings {
  return {
    provider: slot.provider, label: slot.preset.label, where: whereRuns(slot), address: slot.address, model: slot.model,
    keySet: slot.key !== '', ...(slot.key.length >= 20 ? { keyEnd: slot.key.slice(-4) } : {}), ...(slot.keyShared ? { keyShared: true } : {}),
  };
}

/** A private bridge is on offer where a configuration file names it, also after the player has chosen something else. */
function publicPresets(cfg: ServerConfig, setup: Setup): ServicesConfig['presets'] {
  return SERVICES.flatMap((service) => {
    const known = [setup[service], fileSlot(cfg, service)];
    return PRESETS[service].flatMap(({ id, kind, group, label, description, note, address, addressEditable, key, keyPage, model, defaultModel, rare }) => {
      const used = known.find((s) => s.provider === id);
      if (rare && !used) return [];
      return [{
        id, service, kind, group, label, description, address: rare ? used!.address : address, addressEditable, key, model,
        ...(note ? { note } : {}), ...(keyPage ? { keyPage } : {}), ...(defaultModel ? { defaultModel } : {}),
      }];
    });
  });
}

export function publicConfig(cfg: ServerConfig, setup: Setup, usage: ServicesConfig['usage']): ServicesConfig {
  return {
    llm: { ...view(setup.llm), roles: Object.fromEntries(AI_ROLES.map((r) => [r, setup.roles[r] ? view(setup.roles[r]) : null])) as Record<AiRole, ServiceSettings | null> },
    tts: { ...view(setup.tts), cast: setup.tts.cast, prepareAhead: setup.tts.prepareAhead },
    stt: view(setup.stt),
    presets: publicPresets(cfg, setup),
    // A key in the environment that belongs to another address is not in use, so nothing is locked.
    locked: cfg.locked.filter((l) => l.field !== 'llm.key' || setup.llm.keyFixed),
    usage,
  };
}

// ---------------------------------------------------------------------------------------------- changes

/** The request body, checked by hand: it comes from a page. Messages never repeat what was sent. */
function checkChange(v: unknown, name: string): ServiceChange {
  if (!isRecord(v)) throw bad(`"${name}" has to be an object.`);
  for (const k of ['provider', 'address', 'model'] as const) if (v[k] !== undefined && (typeof v[k] !== 'string' || v[k].length > 500 || hasUnseen(v[k].trim()))) throw bad(`"${name}.${k}" has to be a short text.`);
  if (v.key !== undefined && v.key !== null && typeof v.key !== 'string') throw bad(`"${name}.key" has to be a text or null.`);
  return v as ServiceChange;
}

/**
 * `files`: what the configuration files say. What is the same there is not stored, so that the files can change it later.
 * `listed`: models that a provider has named itself, which may look like anything.
 */
async function applyOne(service: ServiceId, change: ServiceChange, saved: Partial<Saved> | undefined, now: Slot, files: Slot, listed: ReadonlySet<string>): Promise<Saved> {
  for (const field of ['address', 'model'] as const) {
    const typed = change[field] ?? '';
    const keys = [change.key, saved?.key, now.key];
    if (field === 'model' && listed.has(typed.trim()) ? isKeyShaped(typed, keys) : isKeyLike(typed, field, keys)) throw Object.assign(new ServiceError(field, WRONG_FIELD, { status: 400 }), { field: `${service}.${field}` });
  }
  const provider = change.provider ?? now.provider;
  const preset = presetOf(service, provider);
  if (!preset) throw bad('There is no such provider.');
  if (preset.kind === 'off' || preset.kind === 'browser') return { provider, address: '', model: '' };
  const same = provider === now.provider;
  const known = files.provider === provider;
  // A private bridge has no usual address but the one a file names, and that is what the screen shows for it (publicPresets): a change that
  // picks the bridge and leaves the address alone does not repeat it. Without this the player was told to enter the address that the field already showed.
  const usual = preset.rare && known ? files.address : preset.address;
  const typed = preset.addressEditable && change.address !== undefined ? change.address : same ? now.address : usual;
  const whole = preset.kind === 'choom' || preset.id === 'whispercpp';
  // An address that did not change is left alone: one from a file may have a path of its own.
  const untouched = typed !== '' && (same ? typed === now.address : preset.rare && known && typed === files.address);
  const address = untouched ? typed : tidyAddress(typed, { version: preset.version, whole });
  const model = (change.model ?? (same ? now.model : (preset.defaultModel ?? ''))).trim();
  const out: Saved = { provider, ...(known && files.address === address ? {} : { address }), ...(known && files.model === model ? {} : { model }) };
  const origin = originOf(address);
  if (change.key === null) return { ...out, key: '', keyOrigin: '' };
  if (change.key?.trim()) {
    const key = tidyKey(change.key);
    if (!(await keyMayTravel(address))) throw new ServiceError('https', httpsMessage(address), { status: 400 });
    return { ...out, key, keyOrigin: origin };
  }
  // Kept only for the origin it was entered for.
  if (saved?.key !== undefined && (saved.keyOrigin === origin || (saved.key === '' && originOf(now.address) === origin))) return { ...out, key: saved.key, keyOrigin: saved.keyOrigin };
  return out;
}

export async function applyChange(cfg: ServerConfig, saved: SavedServices, input: unknown, listed: ReadonlySet<string> = new Set()): Promise<SavedServices> {
  if (!isRecord(input)) throw bad('The change has to be an object.');
  const out = structuredClone(saved);
  const setup = resolveSetup(cfg, saved);
  for (const service of SERVICES) {
    if (input[service] === undefined) continue;
    const change = checkChange(input[service], service);
    const now = setup[service];
    const files = fileSlot(cfg, service);
    const touches = ['provider', 'address', 'model', 'key'].some((k) => (change as Record<string, unknown>)[k] !== undefined);
    for (const [field, to, from] of [['provider', change.provider, now.provider], ['address', change.address, now.address], ['model', change.model, now.model], ['key', change.key || (change.key === null ? 'gone' : undefined), undefined]] as const) {
      const lock = publicLock(cfg, now, `${service}.${field}`);
      if (lock && to !== undefined && to !== from) throw Object.assign(new ServiceError('locked', `This is fixed by the environment variable ${lock}. Start the game without it to choose here.`, { status: 409 }), { field: `${service}.${field}` });
    }
    try {
      if (service === 'tts') {
        const tts = change as TtsChange;
        const next: SavedTts = touches ? { ...out.tts, address: undefined, model: undefined, key: undefined, keyOrigin: undefined, ...(await applyOne(service, change, saved.tts, now, files, listed)) } : { ...out.tts };
        if (tts.prepareAhead === null) delete next.prepareAhead;
        else if (tts.prepareAhead !== undefined) {
          if (typeof tts.prepareAhead !== 'boolean') throw bad('"tts.prepareAhead" has to be true, false or null.');
          next.prepareAhead = tts.prepareAhead;
        }
        if (tts.cast !== undefined) {
          if (!isRecord(tts.cast)) throw bad('"tts.cast" has to be an object.');
          const provider = next.provider ?? now.provider;
          const cast = { ...next.casts?.[provider] };
          for (const s of SPEAKERS) {
            const voice: unknown = tts.cast[s];
            if (voice === undefined) continue;
            if (typeof voice !== 'string' || voice.length > 200 || hasUnseen(voice)) throw bad('A voice has to be a short text.');
            if (isKeyShaped(voice, [change.key, saved.tts?.key, now.key])) throw Object.assign(new ServiceError('voice', WRONG_FIELD, { status: 400 }), { field: 'tts.cast' });
            if (voice.trim()) cast[s] = voice.trim();
            else delete cast[s];
          }
          next.casts = { ...next.casts, [provider]: cast };
        }
        out.tts = next;
      } else if (service === 'stt') {
        if (touches) out.stt = await applyOne(service, change, saved.stt, now, files, listed);
      } else {
        const next: SavedLlm = touches ? { ...(await applyOne(service, change, saved.llm, now, files, listed)), ...(out.llm?.roles ? { roles: out.llm.roles } : {}) } : { ...out.llm };
        const { roles } = change as LlmChange;
        if (roles !== undefined) {
          if (!isRecord(roles)) throw bad('"llm.roles" has to be an object.');
          next.roles = { ...next.roles };
          const main = savedSlot(cfg, 'llm', next, files);
          for (const role of AI_ROLES) {
            if (roles[role] === undefined) continue;
            if (roles[role] === null) delete next.roles[role];
            // A role that had nothing of its own starts from the main one, but not from its key: that is shared, not copied.
            else next.roles[role] = await applyOne('llm', checkChange(roles[role], role), saved.llm?.roles?.[role], setup.roles[role] ?? main, offSlot('llm'), listed);
          }
        }
        out.llm = next;
      }
    } catch (err) {
      if (err instanceof ServiceError && !('field' in err)) Object.assign(err, { field: `${service}${err.code === 'address' ? '.address' : err.code === 'key' || err.code === 'https' ? '.key' : ''}` });
      throw err;
    }
  }
  return out;
}

const publicLock = (cfg: ServerConfig, now: Slot, field: string): string | undefined =>
  field.endsWith('.key') && !now.keyFixed ? undefined : cfg.locked.find((l) => l.field === field)?.env;
