/**
 * AI contracts. The browser never talks to the LLM/TTS/STT directly; it goes through the local
 * game server (server/) which proxies, caches and persists. Implementation: src/ai/client.ts.
 */
import type { Speaker } from './types';

export interface AiStatus {
  server: boolean; // game server reachable
  llm: boolean;
  tts: boolean;
  stt: boolean;
  model?: string;
  voices?: string[];
  /**
   * Where each service comes from. Missing with an older server. `llm`, `tts` and `stt` above say whether the game server can
   * do the job; for the browser's own voices or recognition they are false and `where` is 'browser'. The client that the game itself uses
   * (withBuiltinSpeech in src/ai/voice.ts) sets them where this browser really has them.
   */
  services?: Record<ServiceId, ServiceStatus>;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  /** Ask for a JSON object reply; the client parses it (tolerant: strips fences, finds the first {...}). */
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  /** Hard deadline; on timeout the promise resolves null. Default 20 s. */
  timeoutMs?: number;
  /** Label for logs/metrics ('director', 'advisor', 'atlas', 'memory'). */
  tag?: string;
  /**
   * Whose model answers, where that is not the tag's own: a line of the council is counted as 'council' and answered by the
   * model of the seat that says it (the surveyor's by ATLAS's, the lead's and the engineer's by the adviser's).
   */
  as?: AiRole;
  signal?: AbortSignal;
}

export interface ChatResult {
  text: string;
  /** Parsed JSON when `json` was requested and parsing succeeded. */
  json?: unknown;
  ms: number;
}

export interface TtsRequest {
  text: string;
  speaker: Speaker;
  /** Delivery cue for the expressive engine (e.g. "urgent", "amused"). */
  cue?: string;
}

export interface AiClient {
  /** Cached status; `refresh` asks home servers again. Online providers are asked every few minutes, whatever is said here. */
  status(refresh?: boolean): Promise<AiStatus>;
  /** Never throws; null on any failure/timeout. */
  chat(req: ChatRequest): Promise<ChatResult | null>;
  /** WAV bytes (cached on disk by the server), or null if TTS is unavailable. */
  tts(req: TtsRequest): Promise<ArrayBuffer | null>;
  /** Transcribe recorded audio; null if STT is unavailable. */
  stt(audio: Blob): Promise<string | null>;
  /** Small JSON document store persisted on disk by the server (profile, nemesis memory, generated maps). */
  store: {
    get<T>(key: string): Promise<T | null>;
    set<T>(key: string, value: T): Promise<boolean>;
    list(prefix: string): Promise<string[]>;
    remove(key: string): Promise<boolean>;
  };
}

// ------------------------------------------------------------------------------------ choosing the services

/** Language model, voices, hearing. */
export type ServiceId = 'llm' | 'tts' | 'stt';
/** This computer, another one at home, somebody else's on the internet, or the player's browser. */
export type ServiceWhere = 'computer' | 'network' | 'internet' | 'browser';
/** Callers of the language model that can have a model of their own: VESTA and ROOK, the Chorus, ATLAS, what the Chorus remembers. */
export type AiRole = 'advisor' | 'director' | 'atlas' | 'memory';
export const AI_ROLES: readonly AiRole[] = ['advisor', 'director', 'atlas', 'memory'];

export interface ServiceStatus {
  /** Preset id: 'off', 'lmstudio', 'anthropic', 'browser', 'custom'... */
  provider: string;
  label: string;
  /** Null when the service is off. */
  where: ServiceWhere | null;
  /** 'ready' also for the browser's own: whether this browser has it, only the browser knows. */
  state: 'off' | 'ready' | 'down';
  /** Why it is down, as a sentence for the player. */
  problem?: string;
  /** Language model only: callers with a model of their own. */
  roles?: Partial<Record<AiRole, { provider: string; label: string; where: ServiceWhere | null; /** As above, for this caller. Missing with an older server. */ state?: ServiceStatus['state']; problem?: string }>>;
}

/** Is there a model for this caller? `AiStatus.llm` only says that somebody has one: the main model may be down while the Chorus has its own. */
export function modelReady(status: AiStatus, role: AiRole): boolean {
  const main = status.services?.llm;
  if (!status.llm || !main) return status.llm;
  const own = main.roles?.[role];
  if (own) return own.state ? own.state === 'ready' : own.where !== null;
  // With the main model off, its state is that of the callers that have their own.
  return main.where !== null && main.state === 'ready';
}

/**
 * What went wrong. Every failure also has a sentence to show; the code is for deciding what to highlight.
 * key: refused or missing. plan: the account may not do this. credit: nothing left, or nothing for today. limit: too many requests. model, voice: unknown or
 * not picked. address: something else answers there. silent: nothing answers. secure: no TLS there. https: a key would travel unprotected.
 * redirect: not followed with a key. busy: the provider's own fault. empty, refused: no text came back. rejected: anything else.
 * locked: fixed by an environment variable. not-here: only on the computer that runs the server. off: not set up. browser: the browser's
 * job. not-ahead: speech prepared ahead is switched off and this line is not cached.
 */
export type ServiceProblem =
  | 'key' | 'plan' | 'credit' | 'limit' | 'model' | 'voice' | 'address' | 'silent' | 'secure' | 'https' | 'redirect' | 'busy' | 'timeout'
  | 'empty' | 'refused' | 'rejected' | 'locked' | 'not-here' | 'off' | 'browser' | 'not-ahead';

/** One entry of the list to choose from. */
export interface ServicePreset {
  id: string;
  service: ServiceId;
  kind: 'off' | 'browser' | 'openai' | 'anthropic' | 'elevenlabs' | 'gemini' | 'choom';
  /** 'home' = this computer or the home network. */
  group: 'home' | 'online' | 'browser' | 'off';
  label: string;
  description: string;
  /** Something the player should know before choosing it. */
  note?: string;
  /** Usual address; empty when the player has to enter one. */
  address: string;
  /** False: do not show the address, it is fixed. */
  addressEditable: boolean;
  key: 'none' | 'optional' | 'required';
  /** Page where a player gets a key. */
  keyPage?: string;
  /** 'list': fetch the models (typing allowed as well). 'none': the server has one model and does not ask. */
  model: 'list' | 'none';
  /** Used when the player picks this and no model yet. */
  defaultModel?: string;
}

/** What is set for one service. Never contains a key. */
export interface ServiceSettings {
  provider: string;
  label: string;
  where: ServiceWhere | null;
  address: string;
  /** Empty for a home server: the first model it lists. */
  model: string;
  keySet: boolean;
  /** Last four characters, for keys of twenty or more. */
  keyEnd?: string;
  /** A role without a key of its own that uses the main one, because it talks to the same provider. */
  keyShared?: boolean;
}

export interface LlmSettings extends ServiceSettings {
  /** Null: uses the main model. */
  roles: Record<AiRole, ServiceSettings | null>;
}

export interface TtsSettings extends ServiceSettings {
  /** Voice id per speaker; empty = none picked yet. */
  cast: Record<Speaker, string>;
  /** Fetch the lines of a mission before they are needed. */
  prepareAhead: boolean;
}

export interface UsageCount {
  calls: number;
  failures: number;
  /** Language model, as reported by the provider. */
  tokensIn: number;
  tokensOut: number;
  /** Letters sent to be spoken. Lines from the cache cost nothing and are not counted. */
  characters: number;
  /** Speech sent to be understood. */
  seconds: number;
}

/** Per service, then per provider id. */
export type UsageTable = Record<ServiceId, Record<string, UsageCount>>;

export interface ServicesConfig {
  llm: LlmSettings;
  tts: TtsSettings;
  stt: ServiceSettings;
  presets: ServicePreset[];
  /** Fields that an environment variable fixes, like { field: 'llm.address', env: 'EV_LLM_URL' }. */
  locked: { field: `${ServiceId}.${'provider' | 'address' | 'model' | 'key'}`; env: string }[];
  usage: { run: UsageTable; total: UsageTable };
}

/** Absent fields stay as they are. */
export interface ServiceChange {
  /**
   * Another provider starts from its usual address and its default model, and without a key. 'off' and 'browser' forget address and key.
   */
  provider?: string;
  address?: string;
  model?: string;
  /** Text = set, null = remove, absent or empty = keep. A new address on another origin drops the kept key. */
  key?: string | null;
}
export interface LlmChange extends ServiceChange {
  /** Null = use the main model again. { provider: 'off' } = no model for this one. */
  roles?: Partial<Record<AiRole, ServiceChange | null>>;
}
export interface TtsChange extends ServiceChange {
  /** Voice ids; an empty one goes back to the provider's default. Kept per provider. */
  cast?: Partial<Record<Speaker, string>>;
  /** Null = the default: on for home servers, off for online ones. */
  prepareAhead?: boolean | null;
}
export interface ServicesChange {
  llm?: LlmChange;
  tts?: TtsChange;
  stt?: ServiceChange;
}

/** `message` is a sentence for the player in every case; `detail` has the provider's own words, without the key. */
export interface ServiceOutcome {
  ok: boolean;
  message: string;
  code?: ServiceProblem;
  detail?: string;
  ms: number;
}

/**
 * `draft` is what the screen holds and has not saved: the same change that `save` would take. Nothing is stored. With a `role`, that
 * caller's own model is meant, and its draft is in `draft.roles`.
 */
export type ServiceTest =
  | { service: 'llm'; draft?: LlmChange; role?: AiRole }
  | { service: 'tts'; draft?: TtsChange; speaker?: Speaker }
  | { service: 'stt'; draft?: ServiceChange; audio?: Blob };

export interface ServiceTestResult extends ServiceOutcome {
  /** Language model: its one-sentence answer. */
  reply?: string;
  /** Language model: the one that answered. */
  model?: string;
  /** Voices: a WAV file. */
  audio?: ArrayBuffer;
  /** Hearing: what was understood. */
  transcript?: string;
}

export interface SampleRequest {
  speaker: Speaker;
  text: string;
  cue?: string;
  /** Not saved yet; without it the saved (or drafted) voice speaks. */
  voice?: string;
  draft?: TtsChange;
}
export interface SampleResult extends ServiceOutcome {
  audio?: ArrayBuffer;
}

export interface ModelList extends ServiceOutcome {
  models: { id: string; label: string }[];
  /** A quick and cheap one out of the list, to preselect. */
  suggested?: string;
}

export interface VoiceList extends ServiceOutcome {
  voices: { id: string; label: string; note?: string }[];
  /** A cast out of this list: the provider's defaults where they exist, otherwise one voice after the other. */
  cast: Record<Speaker, string>;
}

/** Player-chosen services. Refused (code 'not-here') anywhere but in a browser on the computer that runs the server. Never throws. */
export interface ServicesClient {
  /** Null when there is no game server. */
  read(): Promise<{ ok: true; config: ServicesConfig } | { ok: false; message: string; code?: ServiceProblem } | null>;
  /** Applies at once. All or nothing: on a refusal nothing has changed. */
  save(change: ServicesChange): Promise<{ ok: true; config: ServicesConfig } | { ok: false; message: string; code?: ServiceProblem; field?: string } | null>;
  test(what: ServiceTest, signal?: AbortSignal): Promise<ServiceTestResult>;
  sample(what: SampleRequest, signal?: AbortSignal): Promise<SampleResult>;
  models(service: ServiceId, draft?: LlmChange, role?: AiRole): Promise<ModelList>;
  voices(draft?: TtsChange): Promise<VoiceList>;
}

/** Server HTTP API (all under /api, JSON unless noted):
 *  GET  /api/status                       → AiStatus
 *  POST /api/chat    {messages,json?,maxTokens?,temperature?,tag?}  → {text, ms}
 *  POST /api/tts     {text,speaker,cue?,background?}  → audio/wav bytes (X-Cache: hit|miss) | 503
 *  POST /api/stt     (raw audio body, Content-Type audio/*) → {text} | 503
 *  GET  /api/store/:key → {value} | 404     PUT /api/store/:key {value} → {ok}
 *  GET  /api/store?prefix=… → {keys:[]}     DELETE /api/store/:key → {ok}
 *
 *  Choosing the services. Only for a browser on the computer that runs the server, opened as localhost or 127.0.0.1; anybody else
 *  gets 403 {error, code: 'not-here'}. No answer ever contains a key.
 *  GET  /api/services                     → ServicesConfig
 *  PUT  /api/services         ServicesChange → ServicesConfig | 400/409 {error, code, field}   (applies at once, no restart)
 *  POST /api/services/test    {service, draft?, role?, speaker?, audio?: base64, audioType?} → ServiceTestResult, its audio as base64
 *  POST /api/services/sample  SampleRequest → SampleResult, its audio as base64
 *  POST /api/services/models  {service, draft?, role?} → ModelList
 *  POST /api/services/voices  {draft?}      → VoiceList
 *  The four POSTs answer 200 with ok: false when the provider fails.
 *
 *  Errors everywhere are {error, code?, detail?}: `error` is a sentence; `detail` is only sent to a browser at the machine. A save that
 *  cannot be written answers 507. /api/tts answers 503 with code 'browser' when speech is the
 *  browser's job and 'not-ahead' for a background request that is not cached while preparing ahead is off.
 */
export const API_BASE = '/api';

/** A command the advisor may issue on the player's behalf (LLM tool call → validated → executed). */
export type AdvisorCommand =
  | { cmd: 'build'; tower: string; near?: string; cell?: { x: number; z: number } }
  | { cmd: 'upgrade'; which: 'selected' | 'all' | 'kind' | 'id'; tower?: string; id?: number }
  | { cmd: 'sell'; which: 'selected' | 'kind' | 'id'; tower?: string; id?: number }
  | { cmd: 'ability'; ability: string; cell?: { x: number; z: number } }
  | { cmd: 'speed'; value: number }
  | { cmd: 'pause' }
  | { cmd: 'nextWave' }
  | { cmd: 'focus'; what: 'hearth' | 'entrance' | 'tower' | 'threat'; id?: string | number };

export interface AdvisorReply {
  speaker: Speaker;
  text: string;
  cue?: string;
  commands: AdvisorCommand[];
}
