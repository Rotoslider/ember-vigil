/**
 * Server configuration: config/ai.config.json ← config/ai.local.json ← environment variables. What the player chose on the AI
 * services screen (<dataDir>/services.json) goes between the files and the environment: see setup.ts.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ServicesConfig } from '../src/core/ai';
import { seatCrew, type SeatedCrew } from '../src/core/crew';
import { keepToOwner } from './files';
import { presetOf } from './presets';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export type TtsEngine = 'expressive' | 'plain';
export type SttFormat = 'choom' | 'openai';

export interface VoiceConfig {
  voice: string;
  engine: TtsEngine;
}

export interface ServerConfig {
  /** `names`: under which the game is opened on other devices, when that is neither an address nor a home name. */
  server: { port: number; host: string; names: string[] };
  /**
   * An empty baseUrl/url disables that service. `provider` is a preset id of presets.ts; when it is empty, it is inferred from the
   * address. A provider with a usual address may leave the address out.
   */
  llm: { provider: string; baseUrl: string; model: string; apiKey: string; timeoutMs: number };
  tts: {
    provider: string;
    baseUrl: string;
    model: string;
    apiKey: string;
    /** Speak lines before they are needed. Null: on for home servers, off for online ones. */
    prepareAhead: boolean | null;
    /** The next five are for the bridge (provider `choom`). */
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
  stt: { provider: string; url: string; format: SttFormat; model: string; apiKey: string; timeoutMs: number };
  /** Holds cache/ and store/. */
  dataDir: string;
  distDir: string;
  /** Fields fixed by an environment variable. */
  locked: ServicesConfig['locked'];
  /** The player's own crew in the four seats (config/crew.local.json, docs/CREW.md). Missing: the cast as it is. */
  crew?: SeatedCrew;
}

export const DEFAULT_CONFIG: ServerConfig = {
  server: { port: 8787, host: '127.0.0.1', names: [] },
  llm: { provider: '', baseUrl: '', model: 'auto', apiKey: '', timeoutMs: 25_000 },
  tts: {
    provider: '',
    baseUrl: '',
    model: '',
    apiKey: '',
    prepareAhead: null,
    expressivePath: '/drama/v1/audio/speech',
    plainPath: '/v1/audio/speech',
    voicesPath: '/v1/voices',
    timeoutMs: 30_000,
    concurrency: 1,
    maxCacheMb: 4096,
    voices: {},
    takes: {},
  },
  stt: { provider: '', url: '', format: 'openai', model: '', apiKey: '', timeoutMs: 20_000 },
  dataDir: path.join(PROJECT_ROOT, 'data'),
  distDir: path.join(PROJECT_ROOT, 'dist'),
  locked: [],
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
    else if (current === undefined || current === null || typeof current === typeof value) out[key] = value;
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
  } catch {
    console.warn(`[config] ignoring ${file}: it is not valid JSON`); // the parser would quote the text, which may hold a key
    return {};
  }
}

/** A key in a file that others on this computer can read is made private, like services.json: where files have modes (files.ts). */
function keepPrivate(file: string, content: unknown): void {
  const holdsKey = isRecord(content) && ['llm', 'tts', 'stt'].some((s) => { const part = content[s]; return isRecord(part) && typeof part.apiKey === 'string' && part.apiKey.trim() !== ''; });
  if (holdsKey && !keepToOwner(file)) console.warn(`[config] ${file} holds a key, and other users of this computer may be able to read it`);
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

/**
 * `configDir` holds the game's files (ai.config.json, voice-takes.json), `ownDir` the player's own (ai.local.json, crew.local.json).
 * In a clone they are one folder. The desktop app keeps the player's outside the installed app (desktop/folders.ts).
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env, configDir = path.join(PROJECT_ROOT, 'config'), ownDir = configDir): ServerConfig {
  let cfg = mergeConfig(DEFAULT_CONFIG, readJson(path.join(configDir, 'ai.config.json')));
  const localFile = path.join(ownDir, 'ai.local.json');
  const local = readJson(localFile);
  keepPrivate(localFile, local);
  cfg = mergeConfig(cfg, local);
  if (cfg.tts.prepareAhead !== null && typeof cfg.tts.prepareAhead !== 'boolean') {
    console.warn('[config] tts.prepareAhead has to be true or false; it is ignored');
    cfg = { ...cfg, tts: { ...cfg.tts, prepareAhead: null } };
  }
  cfg.server = { ...cfg.server, names: (Array.isArray(cfg.server.names) ? cfg.server.names : []).filter((n) => typeof n === 'string') };
  cfg = mergeConfig(cfg, { tts: { takes: readJson(path.join(configDir, 'voice-takes.json')) } });
  const llmUrl = envUrl(env.EV_LLM_URL);
  const ttsUrl = envUrl(env.EV_TTS_URL);
  const sttUrl = envUrl(env.EV_STT_URL);
  const sttFormat = env.EV_STT_FORMAT || undefined;
  // A provider named in a file means its own address, not the one in the environment.
  if (llmUrl !== undefined && llmUrl !== noSlash(cfg.llm.baseUrl)) cfg = mergeConfig(cfg, { llm: { provider: '', apiKey: '' } });
  if (ttsUrl !== undefined && ttsUrl !== noSlash(cfg.tts.baseUrl)) cfg = mergeConfig(cfg, { tts: { provider: '', apiKey: '' } });
  if (sttFormat !== undefined || (sttUrl !== undefined && sttUrl !== cfg.stt.url)) cfg = mergeConfig(cfg, { stt: { provider: '', apiKey: '' } });
  cfg = mergeConfig(cfg, {
    server: { port: envPort(env.EV_PORT), host: env.EV_HOST || undefined, names: env.EV_HOST_NAMES?.split(/[\s,]+/).filter(Boolean) },
    llm: { baseUrl: llmUrl, model: env.EV_LLM_MODEL || undefined, apiKey: env.EV_LLM_KEY?.trim() || undefined },
    tts: { baseUrl: ttsUrl },
    stt: { url: sttUrl, format: sttFormat },
    dataDir: env.EV_DATA_DIR ? path.resolve(env.EV_DATA_DIR) : undefined,
  });
  cfg.llm.baseUrl = noSlash(cfg.llm.baseUrl);
  cfg.tts.baseUrl = noSlash(cfg.tts.baseUrl);
  if (cfg.stt.format !== 'choom') cfg.stt.format = 'openai';
  const lock = (on: unknown, name: string, ...fields: ServicesConfig['locked'][number]['field'][]): ServicesConfig['locked'] => (on ? fields.map((field) => ({ field, env: name })) : []);
  cfg.locked = [
    ...lock(llmUrl !== undefined, 'EV_LLM_URL', 'llm.provider', 'llm.address'),
    ...lock(env.EV_LLM_MODEL, 'EV_LLM_MODEL', 'llm.model'),
    ...lock(env.EV_LLM_KEY?.trim(), 'EV_LLM_KEY', 'llm.key'),
    ...lock(ttsUrl !== undefined, 'EV_TTS_URL', 'tts.provider', 'tts.address'),
    ...lock(sttUrl !== undefined, 'EV_STT_URL', 'stt.provider', 'stt.address'),
    ...lock(sttUrl === undefined && sttFormat, 'EV_STT_FORMAT', 'stt.provider'),
  ];
  // A provider that is named without an address means its usual one.
  const fill = (service: 'llm' | 'tts' | 'stt', provider: string, address: string, locked: boolean): string =>
    address || locked || provider === 'off' ? address : (presetOf(service, provider)?.address ?? '');
  cfg.llm.baseUrl = fill('llm', cfg.llm.provider, cfg.llm.baseUrl, llmUrl !== undefined);
  cfg.tts.baseUrl = fill('tts', cfg.tts.provider, cfg.tts.baseUrl, ttsUrl !== undefined);
  cfg.stt.url = fill('stt', cfg.stt.provider, cfg.stt.url, sttUrl !== undefined);
  // "off" seats nobody: for a recording or a test that wants the cast although this computer has a crew.
  const crewFile = env.EV_CREW_FILE?.trim();
  cfg.crew = crewFile && /^(off|none|false|0)$/i.test(crewFile) ? seatCrew(undefined) : loadCrew(crewFile ? path.resolve(crewFile) : path.join(ownDir, 'crew.local.json'));
  return cfg;
}

/** The crew file, if there is one. What cannot be used is named in the log and left out; the seat keeps its own character. */
export function loadCrew(file: string): SeatedCrew {
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return seatCrew(undefined); // optional file
  }
  let seated: SeatedCrew;
  try {
    seated = seatCrew(JSON.parse(raw));
  } catch {
    seated = { crew: {}, voices: {}, problems: ['It is not valid JSON.'] };
  }
  for (const p of seated.problems) console.warn(`[crew] ${file}: ${p}`);
  return seated;
}
