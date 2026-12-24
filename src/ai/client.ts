/**
 * Browser side of the local game server (server/). Nothing here throws: every call resolves to a
 * value, or to null/false when the server or the service behind it is unavailable.
 */
import { API_BASE, type AiClient, type AiStatus, type ChatRequest, type ChatResult, type TtsRequest } from '../core/ai';

/** `think` lets the model reason before answering: better plans, several times the latency. */
export interface ThinkingChatRequest extends ChatRequest {
  think?: boolean;
}

/** `background` marks speech nobody is waiting for: the server does lines a player waits for first. */
export interface SpeechRequest extends TtsRequest {
  background?: boolean;
}

const OFFLINE: AiStatus = { server: false, llm: false, tts: false, stt: false };
const STATUS_TTL_MS = 10_000;
const STATUS_TIMEOUT_MS = 6_000;
const CHAT_TIMEOUT_MS = 20_000;
/** Covers a queue of earlier lines plus a slow expressive attempt followed by the plain engine. */
const TTS_TIMEOUT_MS = 60_000;
const STT_TIMEOUT_MS = 30_000;
const STORE_TIMEOUT_MS = 5_000;
/** Browsers refuse keepalive bodies over 64 KB. */
const KEEPALIVE_MAX = 60_000;
const LOCAL_PREFIX = 'ember-vigil:store:';

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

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

export function createAiClient(base: string = API_BASE): AiClient {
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
    return {
      server: true,
      llm: llm === true,
      tts: tts === true,
      stt: stt === true,
      ...(typeof model === 'string' ? { model } : {}),
      ...(Array.isArray(voices) ? { voices: voices.filter((v): v is string => typeof v === 'string') } : {}),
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

  async function sendEntry(key: string, entry: LocalEntry): Promise<boolean> {
    const init = entry.removed ? { method: 'DELETE' } : jsonInit('PUT', { value: entry.value });
    const small = typeof init.body !== 'string' || init.body.length * 3 < KEEPALIVE_MAX; // UTF-8 upper bound
    const reply = await call(storePath(key), { ...init, keepalive: small }, STORE_TIMEOUT_MS, readJson);
    return reply?.status === 200;
  }

  /** Save on the server and mirror locally; if the server is away, the local copy waits as dirty. */
  async function commit(key: string, entry: LocalEntry): Promise<boolean> {
    if (await sendEntry(key, entry)) {
      // Without room for a mirror, an old copy must not linger and resurface later.
      if (entry.removed || !local.write(key, { value: entry.value })) local.drop(key);
      return true;
    }
    return local.write(key, { ...entry, dirty: true });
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
          if (!local.write(key, { value })) local.drop(key);
          return value as T | null;
        }
        if (reply?.status === 404) {
          local.drop(key);
          return null;
        }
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

  return {
    status(refresh = false): Promise<AiStatus> {
      if (refresh || !cached || Date.now() - cached.at > STATUS_TTL_MS) cached = { at: Date.now(), value: fetchStatus(refresh) };
      return cached.value;
    },

    async chat(req: ThinkingChatRequest): Promise<ChatResult | null> {
      const start = performance.now();
      const timeoutMs = req.timeoutMs ?? CHAT_TIMEOUT_MS;
      const { messages, json, maxTokens, temperature, tag, think } = req;
      const init = jsonInit('POST', { messages, json, maxTokens, temperature, tag, think, timeoutMs });
      const reply = await call('/chat', init, timeoutMs, readJson, req.signal);
      if (reply?.status !== 200 || typeof reply.body.text !== 'string') return null;
      const result: ChatResult = { text: reply.body.text, ms: Math.round(performance.now() - start) };
      const parsed = json ? extractJson(result.text) : undefined;
      return parsed ? { ...result, json: parsed } : result;
    },

    tts(req: SpeechRequest): Promise<ArrayBuffer | null> {
      const init = jsonInit('POST', { text: req.text, speaker: req.speaker, cue: req.cue, background: req.background });
      return call('/tts', init, TTS_TIMEOUT_MS, async (res) =>
        res.ok && res.headers.get('content-type')?.startsWith('audio/') ? res.arrayBuffer() : null,
      );
    },

    async stt(audio: Blob): Promise<string | null> {
      const init = { method: 'POST', headers: { 'Content-Type': audio.type || 'audio/webm' }, body: audio };
      const reply = await call('/stt', init, STT_TIMEOUT_MS, readJson);
      return reply?.status === 200 && typeof reply.body.text === 'string' ? reply.body.text : null;
    },

    store,
  };
}
