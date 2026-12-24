/** Server configuration: config/ai.config.json ← config/ai.local.json ← environment variables. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export type TtsEngine = 'expressive' | 'plain';
export type SttFormat = 'choom' | 'openai';

export interface VoiceConfig {
  voice: string;
  engine: TtsEngine;
}

export interface ServerConfig {
  server: { port: number; host: string };
  /** An empty baseUrl/url disables that service. */
  llm: { baseUrl: string; model: string; apiKey: string; timeoutMs: number };
  tts: {
    baseUrl: string;
    expressivePath: string;
    plainPath: string;
    voicesPath: string;
    timeoutMs: number;
    /** Parallel synth requests sent to the bridge. Its engines are single-stream: keep this at 1. */
    concurrency: number;
    /** Disk cache budget; the least recently used lines are pruned at startup. */
    maxCacheMb: number;
    voices: Record<string, VoiceConfig>;
    /** config/voice-takes.json: what the expressive engine is given instead, for lines it gets wrong. Keys from takeKey(). */
    takes: Record<string, string>;
  };
  stt: { url: string; format: SttFormat; model: string; apiKey: string; timeoutMs: number };
  /** Holds cache/ and store/. */
  dataDir: string;
  distDir: string;
}

export const DEFAULT_CONFIG: ServerConfig = {
  server: { port: 8787, host: '127.0.0.1' },
  llm: { baseUrl: '', model: 'auto', apiKey: '', timeoutMs: 25_000 },
  tts: {
    baseUrl: '',
    expressivePath: '/drama/v1/audio/speech',
    plainPath: '/v1/audio/speech',
    voicesPath: '/v1/voices',
    timeoutMs: 30_000,
    concurrency: 1,
    maxCacheMb: 4096,
    voices: {},
    takes: {},
  },
  stt: { url: '', format: 'openai', model: 'whisper-1', apiKey: '', timeoutMs: 20_000 },
  dataDir: path.join(PROJECT_ROOT, 'data'),
  distDir: path.join(PROJECT_ROOT, 'dist'),
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Deep-merge `over` onto `base` (objects merge, everything else replaces). A value whose type differs
 * from the default's is ignored, so a typo in a config file cannot crash the server later on.
 */
export function mergeConfig<T>(base: T, over: unknown): T {
  if (!isRecord(base) || !isRecord(over)) return base;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (key === '__proto__' || value === undefined || value === null) continue;
    const current = out[key];
    if (isRecord(current) && isRecord(value)) out[key] = mergeConfig(current, value);
    else if (current === undefined || typeof current === typeof value) out[key] = value;
  }
  return out as T;
}

function readJson(file: string): unknown {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return {}; // optional file
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    console.warn(`[config] ignoring ${file}: ${err instanceof Error ? err.message : String(err)}`);
    return {};
  }
}

/** "off", "none" or an empty string in a URL variable disables the service. */
const envUrl = (v: string | undefined): string | undefined =>
  v === undefined ? undefined : /^(off|none|false|0)?$/i.test(v.trim()) ? '' : v.trim();

function envPort(v: string | undefined): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  if (Number.isInteger(n) && n >= 0 && n < 65536) return n;
  console.warn(`[config] ignoring EV_PORT=${v}`);
  return undefined;
}

const noSlash = (s: string): string => s.replace(/\/+$/, '');

export function loadConfig(env: NodeJS.ProcessEnv = process.env, configDir = path.join(PROJECT_ROOT, 'config')): ServerConfig {
  let cfg = mergeConfig(DEFAULT_CONFIG, readJson(path.join(configDir, 'ai.config.json')));
  cfg = mergeConfig(cfg, readJson(path.join(configDir, 'ai.local.json')));
  cfg = mergeConfig(cfg, { tts: { takes: readJson(path.join(configDir, 'voice-takes.json')) } });
  cfg = mergeConfig(cfg, {
    server: { port: envPort(env.EV_PORT), host: env.EV_HOST || undefined },
    llm: { baseUrl: envUrl(env.EV_LLM_URL), model: env.EV_LLM_MODEL || undefined, apiKey: env.EV_LLM_KEY || undefined },
    tts: { baseUrl: envUrl(env.EV_TTS_URL) },
    stt: { url: envUrl(env.EV_STT_URL), format: env.EV_STT_FORMAT || undefined },
    dataDir: env.EV_DATA_DIR ? path.resolve(env.EV_DATA_DIR) : undefined,
  });
  cfg.llm.baseUrl = noSlash(cfg.llm.baseUrl);
  cfg.tts.baseUrl = noSlash(cfg.tts.baseUrl);
  if (cfg.stt.format !== 'choom') cfg.stt.format = 'openai';
  return cfg;
}
