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
  /** Cached status; `refresh` re-probes. */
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

/** Server HTTP API (all under /api, JSON unless noted):
 *  GET  /api/status                       → AiStatus
 *  POST /api/chat    {messages,json?,maxTokens?,temperature?,tag?}  → {text, ms}
 *  POST /api/tts     {text,speaker,cue?}  → audio/wav bytes (X-Cache: hit|miss) | 503
 *  POST /api/stt     (raw audio body, Content-Type audio/*) → {text} | 503
 *  GET  /api/store/:key → {value} | 404     PUT /api/store/:key {value} → {ok}
 *  GET  /api/store?prefix=… → {keys:[]}     DELETE /api/store/:key → {ok}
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
