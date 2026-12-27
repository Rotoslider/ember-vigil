/**
 * Browser side of the local game server (server/). Nothing here throws: every call resolves to a
 * value, or to null/false when the server or the service behind it is unavailable.
 */
import { SEATS, crewMember, readCrew, type Crew, type Seat } from '../core/crew';
import { cleanPlaybook } from './lessons';
import {
  API_BASE, type AiClient, type AiStatus, type ChatRequest, type ChatResult, type ModelList, type SampleResult, type ServiceId, type ServiceOutcome, type ServiceProblem,
  type ServicesClient, type ServicesConfig, type ServiceStatus, type ServiceTestResult, type TtsRequest, type VoiceList,
} from '../core/ai';

/** `think` lets the model reason before answering: better plans, several times the latency. */
export interface ThinkingChatRequest extends ChatRequest {
  think?: boolean;
}

/** `background` marks speech nobody is waiting for: the server does lines a player waits for first. */
export interface SpeechRequest extends TtsRequest {
  background?: boolean;
  /** Abort when the line is not wanted any more: frees the connection and the server's place in the queue. */
  signal?: AbortSignal;
}

export interface AiClientOptions {
  /**
   * Per store key: one document out of the server's and one that was written without ever having seen it (the
   * server was away and this browser had no copy). Has to give the same result when repeated. Without it the
   * new document wins and the server's is kept under `backup:<key>`.
   */
  reconcile?: Record<string, (server: unknown, mine: unknown) => unknown>;
  /**
   * Keys that are never just removed: when the server has lost one, this browser's copy goes back there. For other
   * keys a missing document means that another browser removed it.
   */
  restore?: readonly string[];
}

/** What createAiClient gives: the game's client, and the methods behind the AI services screen. */
export interface GameAiClient extends AiClient {
  services: ServicesClient;
  /** The player's own crew, as the game server seats it (src/core/crew.ts). Empty without a server or a crew file. */
  crew(): Promise<Crew>;
  /** After a battle: each member's note, by seat, for the server to pass on if the crew file says so. Never fails, says nothing. */
  leaveNotes(notes: Partial<Record<string, string>>): Promise<void>;
  /**
   * Before a battle: what each seated member keeps at home for this game, by seat, where the crew file has the server read it
   * (server/playbook.ts). Empty where it does not, or when nothing answers. Cleaned again here: nothing from outside is trusted.
   */
  playbooks(): Promise<Partial<Record<Seat, string>>>;
}

const OFFLINE: AiStatus = { server: false, llm: false, tts: false, stt: false };
const STATUS_TTL_MS = 10_000;
const STATUS_TIMEOUT_MS = 6_000;
/** The server gives every member's home three seconds; a little more than that for all of them together. */
const PLAYBOOK_TIMEOUT_MS = 5_000;
const CHAT_TIMEOUT_MS = 20_000;
/** Covers a queue of earlier lines plus a slow expressive attempt followed by the plain engine. */
const TTS_TIMEOUT_MS = 60_000;
const STT_TIMEOUT_MS = 30_000;
const STORE_TIMEOUT_MS = 5_000;
/** The server gives up first, with a sentence. A test may have to wait for a model to be loaded. */
const SERVICES_TIMEOUT_MS = 20_000;
const SERVICES_TEST_MS = 90_000;
/** Browsers refuse keepalive bodies over 64 KB. */
const KEEPALIVE_MAX = 60_000;
const LOCAL_PREFIX = 'ember-vigil:store:';
/** The server's answer for a document it cannot read any more (server/store.ts). */
const DAMAGED = 422;

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The server's word is taken for the contents; the shape is checked, since an older server may answer. */
function readServices(v: unknown): AiStatus['services'] | undefined {
  if (!isObject(v)) return undefined;
  const ids: ServiceId[] = ['llm', 'tts', 'stt'];
  return ids.every((id) => isObject(v[id]) && typeof (v[id] as JsonObject).label === 'string') ? (v as Record<ServiceId, ServiceStatus>) : undefined;
}

const toBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = (text: string): ArrayBuffer => {
  const raw = atob(text);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.buffer;
};

// ---------------------------------------------------------------------------------------------
// JSON extraction
// ---------------------------------------------------------------------------------------------

/** End index (exclusive) of the balanced {...} starting at `start`, or -1 if it never closes. */
function balancedEnd(s: string, start: number): number {
  let depth = 0;
  let quoted = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

/** Fix what models get wrong most: trailing commas, comments, raw line breaks inside strings. */
function repairJson(s: string): string {
  let out = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '\\') out += c + (s[++i] ?? '');
      else if (c === '\n') out += '\\n';
      else if (c === '\t') out += '\\t';
      else if (c !== '\r') out += c;
      if (c === '"') quoted = false;
    } else if (c === '"') {
      quoted = true;
      out += c;
    } else if (c === '/' && s[i + 1] === '/') {
      while (i + 1 < s.length && s[i + 1] !== '\n') i++;
    } else if (c === '/' && s[i + 1] === '*') {
      const end = s.indexOf('*/', i + 2);
      i = end < 0 ? s.length : end + 1;
    } else {
      if (c === '}' || c === ']') out = out.replace(/,\s*$/, '');
      out += c;
    }
  }
  return out;
}

function parseObject(s: string): JsonObject | undefined {
  for (const text of [s, repairJson(s)]) {
    try {
      const value: unknown = JSON.parse(text);
      if (isObject(value)) return value;
    } catch {
      // try the repaired text
    }
  }
  return undefined;
}

/**
 * First JSON object in an LLM reply; code fences and surrounding prose are ignored. A block that
 * does not parse is skipped whole, so a fragment nested in a broken reply is never returned as if
 * it were the reply. Undefined when there is none.
 */
export function extractJson(text: string): JsonObject | undefined {
  const s = text.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '');
  for (let at = s.indexOf('{'); at >= 0; ) {
    const end = balancedEnd(s, at);
    if (end < 0) return undefined; // cut off
    const value = parseObject(s.slice(at, end));
    if (value) return value;
    at = s.indexOf('{', end);
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Local copy of the store
// ---------------------------------------------------------------------------------------------

interface LocalEntry {
  value?: unknown;
  removed?: boolean;
  /** Changed while the server was away; still has to be sent. */
  dirty?: boolean;
  /** Written without knowing what the server has. */
  blind?: boolean;
}

/** localStorage, which may be missing (tests), blocked by the browser, or full. */
const local = {
  read(key: string): LocalEntry | null {
    try {
      const raw = localStorage.getItem(LOCAL_PREFIX + key);
      const entry: unknown = raw === null ? null : JSON.parse(raw);
      return isObject(entry) ? entry : null;
    } catch {
      return null;
    }
  },
  write(key: string, entry: LocalEntry): boolean {
    try {
      localStorage.setItem(LOCAL_PREFIX + key, JSON.stringify(entry));
      return true;
    } catch {
      return false;
    }
  },
  drop(key: string): void {
    try {
      localStorage.removeItem(LOCAL_PREFIX + key);
    } catch {
      // nothing stored
    }
  },
  keys(): string[] {
    try {
      const out: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k?.startsWith(LOCAL_PREFIX)) out.push(k.slice(LOCAL_PREFIX.length));
      }
      return out;
    } catch {
      return [];
    }
  },
};

// ---------------------------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------------------------

interface JsonReply {
  status: number;
  body: JsonObject;
}

export function createAiClient(base: string = API_BASE, opts: AiClientOptions = {}): GameAiClient {
  /** `read` runs under the same deadline as the request. Null on any failure. */
  async function call<T>(
    path: string,
    init: RequestInit,
    timeoutMs: number,
    read: (res: Response) => Promise<T | null>,
    signal?: AbortSignal,
  ): Promise<T | null> {
    const ctrl = new AbortController();
    const abort = (): void => ctrl.abort();
    const timer = setTimeout(abort, timeoutMs);
    signal?.addEventListener('abort', abort);
    try {
      if (signal?.aborted) return null;
      return await read(await fetch(base + path, { ...init, signal: ctrl.signal }));
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  /**
   * Null means "no game server": a refused connection, but also a non-JSON answer, which is what
   * the Vite proxy (500, text) or a plain static host (index.html) gives when it is not running.
   */
  const readJson = async (res: Response): Promise<JsonReply | null> => {
    if (!res.headers.get('content-type')?.includes('application/json')) return null;
    const body: unknown = await res.json();
    return isObject(body) ? { status: res.status, body } : null;
  };

  const jsonInit = (method: string, value: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(value),
  });

  // --- status ---
  let cached: { at: number; value: Promise<AiStatus> } | null = null;

  async function fetchStatus(refresh: boolean): Promise<AiStatus> {
    const reply = await call(`/status${refresh ? '?refresh=1' : ''}`, {}, STATUS_TIMEOUT_MS, readJson);
    if (reply?.status !== 200) return { ...OFFLINE };
    const { llm, tts, stt, model, voices } = reply.body;
    const services = readServices(reply.body.services);
    return {
      server: true,
      llm: llm === true,
      tts: tts === true,
      stt: stt === true,
      ...(typeof model === 'string' ? { model } : {}),
      ...(Array.isArray(voices) ? { voices: voices.filter((v): v is string => typeof v === 'string') } : {}),
      ...(services ? { services } : {}),
    };
  }

  // --- store ---
  const storePath = (key: string): string => `/store/${encodeURIComponent(key)}`;
  /** Operations on one key run in order, so a late resend cannot overwrite a newer value. */
  const tails = new Map<string, Promise<unknown>>();
  function inOrder<T>(key: string, work: () => Promise<T>): Promise<T> {
    const run = (tails.get(key) ?? Promise.resolve()).then(work);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    tails.set(key, tail);
    void tail.then(() => {
      if (tails.get(key) === tail) tails.delete(key);
    });
    return run;
  }

  /** Keys whose reader was told "nothing" only because the server did not answer. */
  const unseen = new Set<string>();

  async function sendEntry(key: string, entry: LocalEntry): Promise<boolean> {
    const init = entry.removed ? { method: 'DELETE' } : jsonInit('PUT', { value: entry.value });
    const small = typeof init.body !== 'string' || init.body.length * 3 < KEEPALIVE_MAX; // UTF-8 upper bound
    const reply = await call(storePath(key), { ...init, keepalive: small }, STORE_TIMEOUT_MS, readJson);
    return reply?.status === 200;
  }

  /**
   * What to send for a document whose writer never saw the server's copy; null while the server is away.
   * The key stays `unseen` as long as the writer has not read it, so later saves are merged as well.
   */
  async function settle(key: string, entry: LocalEntry): Promise<LocalEntry | null> {
    const reply = await call(storePath(key), {}, STORE_TIMEOUT_MS, readJson);
    if (reply?.status === 404 || reply?.status === DAMAGED) {
      unseen.delete(key); // nothing to lose: from here on it is ours
      return entry;
    }
    if (reply?.status !== 200) return null;
    const theirs = reply.body.value ?? null;
    if (JSON.stringify(theirs) === JSON.stringify(entry.value)) return entry;
    const merge = opts.reconcile?.[key];
    if (merge) return { value: merge(theirs, entry.value) };
    if (!(await sendEntry(`backup:${key}`, { value: theirs }))) return null;
    unseen.delete(key);
    return entry;
  }

  /** Save on the server and mirror locally; if the server is away, the local copy waits as dirty. */
  async function commit(key: string, entry: LocalEntry): Promise<boolean> {
    // Removing is a decision about whatever is there.
    if (entry.removed) unseen.delete(key);
    const before = local.read(key);
    const blind = !entry.removed && (unseen.has(key) || !!before?.blind);
    if (blind) {
      unseen.add(key);
      local.write(key, { value: entry.value, dirty: true, blind: true }); // the page may close before settle() is done
    }
    const out = blind ? await settle(key, entry) : entry;
    if (out && (await sendEntry(key, out))) {
      // Without room for a mirror, an old copy must not linger and resurface later.
      if (out.removed || !local.write(key, { value: out.value })) local.drop(key);
      return true;
    }
    return local.write(key, { value: entry.value, ...(entry.removed ? { removed: true } : {}), dirty: true, ...(blind || (!before && !entry.removed) ? { blind: true } : {}) });
  }

  /** Send one key's offline changes. Runs inside inOrder. */
  async function flush(key: string): Promise<void> {
    const entry = local.read(key);
    if (entry?.dirty) await commit(key, entry);
  }

  const store: AiClient['store'] = {
    get: <T>(key: string): Promise<T | null> =>
      inOrder(key, async () => {
        await flush(key);
        const mine = local.read(key);
        if (mine?.dirty) return mine.removed ? null : ((mine.value ?? null) as T | null);
        const reply = await call(storePath(key), {}, STORE_TIMEOUT_MS, readJson);
        if (reply?.status === 200) {
          const value = reply.body.value ?? null;
          unseen.delete(key);
          if (!local.write(key, { value })) local.drop(key);
          return value as T | null;
        }
        if (reply?.status === 404) {
          unseen.delete(key);
          if (mine && opts.restore?.includes(key)) {
            await commit(key, { value: mine.value });
            return (mine.value ?? null) as T | null;
          }
          local.drop(key);
          return null;
        }
        if (!mine) unseen.add(key);
        return (mine?.value ?? null) as T | null;
      }),
    set: <T>(key: string, value: T): Promise<boolean> => {
      let snapshot: unknown;
      try {
        // The caller may go on mutating the object while earlier writes finish.
        snapshot = JSON.parse(JSON.stringify(value ?? null));
      } catch {
        return Promise.resolve(false); // cyclic
      }
      return inOrder(key, () => commit(key, { value: snapshot }));
    },
    list: async (prefix: string): Promise<string[]> => {
      const mine = local.keys().filter((k) => k.startsWith(prefix));
      await Promise.all(mine.map((k) => inOrder(k, () => flush(k))));
      const reply = await call(`/store?prefix=${encodeURIComponent(prefix)}`, {}, STORE_TIMEOUT_MS, readJson);
      const remote = reply?.status === 200 && Array.isArray(reply.body.keys) ? reply.body.keys : null;
      const keys = new Set((remote ?? []).filter((k): k is string => typeof k === 'string'));
      for (const k of mine) {
        const entry = local.read(k);
        if (entry?.removed) keys.delete(k);
        else if (entry && (entry.dirty || !remote)) keys.add(k);
      }
      return [...keys].sort();
    },
    remove: (key: string): Promise<boolean> => inOrder(key, () => commit(key, { removed: true })),
  };

  // --- choosing the services ---
  const NO_SERVER = 'The game server does not answer. Is it still running?';
  /** One of the POSTs that report how it went. The body may hold a key: it goes nowhere but into this request. */
  async function report<T extends ServiceOutcome>(path: string, body: unknown, empty: Omit<T, keyof ServiceOutcome>, timeoutMs: number, signal?: AbortSignal): Promise<T> {
    const start = performance.now();
    const reply = await call(`/services${path}`, jsonInit('POST', body), timeoutMs, readJson, signal);
    if (reply?.status === 200 && typeof reply.body.message === 'string') return { ...empty, ...reply.body } as unknown as T;
    return { ...empty, ok: false, ...refusal(reply), ms: Math.round(performance.now() - start) } as unknown as T;
  }
  const refusal = (reply: JsonReply | null): { message: string; code?: ServiceProblem; field?: string } => ({
    message: typeof reply?.body.error === 'string' ? reply.body.error : NO_SERVER,
    ...(typeof reply?.body.code === 'string' ? { code: reply.body.code as ServiceProblem } : {}),
    ...(typeof reply?.body.field === 'string' ? { field: reply.body.field } : {}),
  });
  /** Sound comes as base64 inside the JSON, beside the sentence about it. */
  const withSound = <T extends ServiceOutcome & { audio?: ArrayBuffer }>(r: T): T => {
    if (typeof r.audio !== 'string') return r;
    try {
      return { ...r, audio: fromBase64(r.audio as string) };
    } catch {
      const { audio: _, ...rest } = r;
      return { ...rest, ok: false, message: 'The sound arrived damaged. Try again.' } as T;
    }
  };

  const services: ServicesClient = {
    async read() {
      const reply = await call('/services', {}, STORE_TIMEOUT_MS, readJson);
      if (!reply) return null;
      return reply.status === 200 ? { ok: true, config: reply.body as unknown as ServicesConfig } : { ok: false, ...refusal(reply) };
    },
    async save(change) {
      const reply = await call('/services', jsonInit('PUT', change), SERVICES_TIMEOUT_MS, readJson);
      if (!reply) return null;
      if (reply.status !== 200) return { ok: false, ...refusal(reply) };
      cached = null; // the next status() is about the new services
      return { ok: true, config: reply.body as unknown as ServicesConfig };
    },
    async test(what, signal) {
      const body = what.service === 'stt' && what.audio ? { ...what, audio: await toBase64(what.audio), audioType: what.audio.type } : what;
      return withSound(await report<ServiceTestResult>('/test', body, {}, SERVICES_TEST_MS, signal));
    },
    async sample(what, signal) {
      return withSound(await report<SampleResult>('/sample', what, {}, SERVICES_TEST_MS, signal));
    },
    models: (service, draft, role) => report<ModelList>('/models', { service, draft, role }, { models: [] }, SERVICES_TIMEOUT_MS),
    voices: (draft) => report<VoiceList>('/voices', { draft }, { voices: [], cast: { vesta: '', rook: '', atlas: '', cantor: '', system: '' } }, SERVICES_TIMEOUT_MS),
  };

  return {
    status(refresh = false): Promise<AiStatus> {
      if (refresh || !cached || Date.now() - cached.at > STATUS_TTL_MS) cached = { at: Date.now(), value: fetchStatus(refresh) };
      return cached.value;
    },

    async chat(req: ThinkingChatRequest): Promise<ChatResult | null> {
      const start = performance.now();
      const timeoutMs = req.timeoutMs ?? CHAT_TIMEOUT_MS;
      const { messages, json, maxTokens, temperature, tag, think, as } = req;
      const init = jsonInit('POST', { messages, json, maxTokens, temperature, tag, think, timeoutMs, ...(as ? { as } : {}) });
      const reply = await call('/chat', init, timeoutMs, readJson, req.signal);
      if (reply?.status !== 200 || typeof reply.body.text !== 'string') return null;
      const result: ChatResult = { text: reply.body.text, ms: Math.round(performance.now() - start) };
      const parsed = json ? extractJson(result.text) : undefined;
      return parsed ? { ...result, json: parsed } : result;
    },

    tts(req: SpeechRequest): Promise<ArrayBuffer | null> {
      // A crew member in the speaker's seat says it in their own voice; the server knows which.
      const init = jsonInit('POST', { text: req.text, speaker: req.speaker, cue: req.cue, background: req.background, ...(crewMember(req.speaker) ? { crew: true } : {}) });
      const read = async (res: Response): Promise<ArrayBuffer | null> => (res.ok && res.headers.get('content-type')?.startsWith('audio/') ? res.arrayBuffer() : null);
      return call('/tts', init, TTS_TIMEOUT_MS, read, req.signal);
    },

    async stt(audio: Blob): Promise<string | null> {
      const init = { method: 'POST', headers: { 'Content-Type': audio.type || 'audio/webm' }, body: audio };
      const reply = await call('/stt', init, STT_TIMEOUT_MS, readJson);
      return reply?.status === 200 && typeof reply.body.text === 'string' ? reply.body.text : null;
    },

    async crew(): Promise<Crew> {
      const reply = await call('/crew', { method: 'GET' }, STATUS_TIMEOUT_MS, readJson);
      return reply?.status === 200 ? readCrew(reply.body.crew) : {};
    },

    async leaveNotes(notes): Promise<void> {
      await call('/crew/notes', jsonInit('POST', { notes }), STATUS_TIMEOUT_MS * 2, readJson);
    },

    async playbooks(): Promise<Partial<Record<Seat, string>>> {
      const reply = await call('/crew/playbooks', { method: 'GET' }, PLAYBOOK_TIMEOUT_MS, readJson);
      const given = reply?.status === 200 && typeof reply.body.playbooks === 'object' && reply.body.playbooks !== null ? (reply.body.playbooks as Record<string, unknown>) : {};
      const out: Partial<Record<Seat, string>> = {};
      for (const seat of SEATS) {
        const text = cleanPlaybook(given[seat]);
        if (text) out[seat] = text;
      }
      return out;
    },

    store,
    services,
  };
}
