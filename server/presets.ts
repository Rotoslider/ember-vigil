/**
 * The services a player can choose from. Addresses, headers, field names, models and voices come from the providers'
 * documentation as read on 2026-12-24 (docs/AI_SERVICES.md says how each was checked); they are data, because they change.
 */
import type { ServicePreset } from '../src/core/ai';
import type { Speaker } from '../src/core/types';
import type { KeyHeader } from './net';

type Extras = Record<string, unknown>;

/** One way to ask a model to answer without thinking first. */
export interface Quiet {
  extra: Extras;
  /** It may think all the same, and the thinking counts against the token limit: leave room for it. */
  thinks: boolean;
}

/** What an OpenAI-style chat endpoint takes. Where to start; the ladder in llm.ts finds out the rest. */
export interface ChatDialect {
  limit: 'max_tokens' | 'max_completion_tokens';
  /** Send the caller's temperature. Current hosted models refuse or ignore it, so it is left out there. */
  temperature: boolean;
  quiet: (model: string) => Quiet[];
  json: ('schema' | 'object')[];
}

export interface Preset extends ServicePreset {
  /** The player may change the address. A hosted provider's is fixed. */
  addressEditable: boolean;
  keyHeader?: KeyHeader;
  chat?: ChatDialect;
  /** Which of the listed models to propose, best first: quick and cheap ones, since the game sends many short requests. */
  prefer?: RegExp[];
  /** Models of the provider's list that need another of its interfaces. */
  cannotChat?: RegExp;
  /** Added to an address without a path ("http://box:1234"). */
  version?: string;
  /** GET that proves the key and is small; otherwise the model or voice list. */
  check?: string;
  cast?: Record<Speaker, string>;
  /** Parallel speech requests. Home servers do one thing at a time. */
  concurrency?: number;
  /** Extra fields of a speech request. */
  speech?: Extras;
  /** The speech endpoint takes `instructions`. */
  instructions?: boolean;
  /** Only shown where it is already in use: it speaks a private protocol. */
  rare?: boolean;
}

const NONE = { reasoning_effort: 'none' };
const quiet = (extra: Extras, thinks = false): Quiet => ({ extra, thinks });
const effort = (level: string): Quiet => quiet({ reasoning_effort: level }, level !== 'none');
const NOTHING = quiet({}, true);
/** `reasoning_effort` for LM Studio, `chat_template_kwargs` for vLLM and llama.cpp. */
const EVERYWHERE = quiet({ ...NONE, chat_template_kwargs: { enable_thinking: false } });

const home = (json: ChatDialect['json'], first: Quiet = EVERYWHERE): ChatDialect => ({ limit: 'max_tokens', temperature: true, quiet: () => [first, quiet({})], json });
/** `none` where the model takes it, else the lowest level it has. Names are a first guess: a wrong one costs one refused request. */
const online = (limit: ChatDialect['limit'], cannotStop: RegExp, plain?: RegExp): ChatDialect => ({
  limit,
  temperature: false,
  quiet: (model) => (plain?.test(model) ? [quiet({})] : cannotStop.test(model) ? [effort('low'), NOTHING] : [effort('none'), effort('low'), NOTHING]),
  json: ['object', 'schema'],
});

const local = { group: 'home', key: 'optional', model: 'list', addressEditable: true } as const;
const hosted = { group: 'online', key: 'required', model: 'list', addressEditable: false } as const;
const off = (service: ServicePreset['service'], description: string): Preset => ({
  id: 'off', service, kind: 'off', group: 'off', label: 'Off', address: '', addressEditable: false, key: 'none', model: 'none', description,
});

const LLM: Preset[] = [
  off('llm', 'Written lines and a scripted enemy. The whole game works this way.'),
  { ...local, id: 'lmstudio', service: 'llm', kind: 'openai', label: 'LM Studio', address: 'http://localhost:1234/v1', version: '/v1', chat: home(['schema', 'object']),
    description: 'A free program that runs a language model on your own computer. Start its local server first.' },
  { ...local, id: 'ollama', service: 'llm', kind: 'openai', label: 'Ollama', address: 'http://localhost:11434/v1', version: '/v1', chat: home(['object', 'schema'], effort('none')),
    description: 'A free program that runs language models on your own computer.',
    note: 'Ollama may give a model very little room for text (4k). If answers are cut short or make no sense, start it with OLLAMA_CONTEXT_LENGTH=16384.' },
  { ...local, id: 'llamacpp', service: 'llm', kind: 'openai', label: 'llama.cpp', address: 'http://localhost:9931/v1', version: '/v1', chat: home(['object', 'schema']),
    description: 'The llama-server program with one model file.', note: 'Older versions listen on port 8080 instead of 9931.' },
  { ...local, id: 'vllm', service: 'llm', kind: 'openai', label: 'vLLM', address: 'http://localhost:8000/v1', version: '/v1', chat: home(['object', 'schema']),
    description: 'A server for computers with a large graphics card.' },
  { ...hosted, id: 'anthropic', service: 'llm', kind: 'anthropic', label: 'Anthropic (Claude)', address: 'https://api.anthropic.com/v1', keyPage: 'https://platform.claude.com/keys/api-keys',
    prefer: [/haiku/, /sonnet/], description: 'The Claude models. Paid by use.',
    note: 'When you make the key, pick one workspace as its scope. A key for the whole organization does not work here.' },
  { ...hosted, id: 'openai', service: 'llm', kind: 'openai', label: 'OpenAI', address: 'https://api.openai.com/v1', keyPage: 'https://platform.openai.com/settings/organization/api-keys',
    chat: online('max_completion_tokens', /sol|astra|^o\d/, /^gpt-(?:3|4)/), prefer: [/luna/, /mini|nano/, /terra/], cannotChat: /^(?:gpt|o\d).*-pro\b/, description: 'The GPT models. Paid by use.' },
  { ...hosted, id: 'gemini', service: 'llm', kind: 'openai', label: 'Google Gemini', address: 'https://generativelanguage.googleapis.com/v1beta/openai', keyPage: 'https://aistudio.google.com/apikey',
    chat: {
      limit: 'max_tokens', temperature: false, json: ['schema', 'object'],
      quiet: (m) => (/2\.5/.test(m) ? [effort('none'), effort('low'), NOTHING] : /lite|helium|3\.6-flash/.test(m) ? [effort('minimal'), effort('low'), NOTHING] : [effort('low'), NOTHING]),
    },
    prefer: [/flash-lite/, /helium/, /flash/], description: 'The Gemini models. Some can be tried free of charge.',
    note: 'Google allows this service only to adults, and not in programs that people under 18 are likely to use. Outside the European Economic Area, Switzerland and the UK, people at Google may read what is sent on the free tier.' },
  { ...hosted, id: 'openrouter', service: 'llm', kind: 'openai', label: 'OpenRouter', address: 'https://openrouter.ai/api/v1', keyPage: 'https://openrouter.ai/keys', check: '/key',
    chat: {
      limit: 'max_completion_tokens', temperature: false, json: ['object', 'schema'],
      quiet: () => [quiet({ reasoning: { effort: 'none' } }), quiet({ reasoning: { effort: 'low' } }, true), NOTHING],
    },
    prefer: [/:free$/, /flash|mini|haiku|small/], description: 'One key for the models of many providers. You can set a spending limit for each key.',
    note: 'Only for adults (18). Models whose name ends in ":free" cost nothing, but stop after 50 requests a day: about one mission. Once you have bought 10 credits it is 1,000 a day.' },
  { ...hosted, id: 'groq', service: 'llm', kind: 'openai', label: 'Groq', address: 'https://api.groq.com/openai/v1', keyPage: 'https://console.groq.com/keys',
    chat: online('max_completion_tokens', /gpt-oss/, /llama|compound|kimi/), prefer: [/gpt-oss-20b/, /qwen/, /gpt-oss/], description: 'Open models with very quick answers, which suits the battle.',
    note: 'Only for adults (18). A new account may be held to 10 requests a minute and 100 a day, which is about two missions; Groq shows your own limits on its page.' },
  { ...hosted, id: 'mistral', service: 'llm', kind: 'openai', label: 'Mistral', address: 'https://api.mistral.ai/v1', keyPage: 'https://console.mistral.ai/api-keys',
    chat: online('max_tokens', /large/), prefer: [/^mistral-small-latest/, /^mistral-small/, /nano/], description: 'The Mistral models. Paid by use.',
    note: 'A free account can make a key, but the key does not work for chatting until you add credit or take a paid plan.' },
  { ...hosted, id: 'xai', service: 'llm', kind: 'openai', label: 'xAI (Grok)', address: 'https://api.grok.com/v1', keyPage: 'https://console.x.ai/team/default/api-keys',
    chat: online('max_completion_tokens', /grok-(?!4\.3)/), prefer: [/grok-4\.3/], description: 'The Grok models. Paid by use.' },
  { ...local, id: 'custom', service: 'llm', kind: 'openai', label: 'Another server', address: '', version: '/v1', chat: home(['schema', 'object']),
    description: 'Any server that understands the OpenAI chat format, at an address you enter.' },
];

const TTS: Preset[] = [
  off('tts', 'Text on the screen, no voices.'),
  { id: 'browser', service: 'tts', kind: 'browser', group: 'browser', label: "This browser's voices", address: '', addressEditable: false, key: 'none', model: 'none',
    description: 'Free and ready at once. They sound plainer and do not pass through the radio effects.' },
  { ...local, id: 'kokoro', service: 'tts', kind: 'openai', label: 'Kokoro', address: 'http://localhost:8880/v1', version: '/v1', defaultModel: 'kokoro', speech: { stream: false },
    cast: { vesta: 'bf_emma', rook: 'am_michael', atlas: 'bm_george', cantor: 'af_nicole', system: 'af_sarah' },
    description: 'Kokoro-FastAPI, a small free voice server that also runs without a graphics card.' },
  { ...local, id: 'speaches', service: 'tts', kind: 'openai', label: 'Speaches', address: 'http://localhost:8000/v1', version: '/v1', defaultModel: 'speaches-ai/Kokoro-82M-v1.0-ONNX',
    cast: { vesta: 'bf_emma', rook: 'am_michael', atlas: 'bm_george', cantor: 'af_nicole', system: 'af_sarah' },
    description: 'A free server for voices and for hearing.', note: 'Download the voice model in Speaches first.' },
  { ...local, id: 'chatterbox', service: 'tts', kind: 'openai', label: 'Chatterbox', address: 'http://localhost:8004/v1', version: '/v1', defaultModel: 'chatterbox', model: 'none',
    cast: { vesta: 'Emily.wav', rook: 'Adrian.wav', atlas: 'Olivia.wav', cantor: 'Alexander.wav', system: 'Alice.wav' },
    description: 'Chatterbox-TTS-Server: livelier voices, for computers with a graphics card.' },
  { ...local, id: 'localai', service: 'tts', kind: 'openai', label: 'LocalAI', address: 'http://localhost:8080/v1', version: '/v1', instructions: true,
    description: 'A free server for many kinds of models. Pick one of its voice models.' },
  { ...hosted, id: 'elevenlabs', service: 'tts', kind: 'elevenlabs', label: 'ElevenLabs', address: 'https://api.elevenlabs.io', keyHeader: 'xi-api-key', keyPage: 'https://elevenlabs.io/app/api/api-keys',
    defaultModel: 'eleven_v4', concurrency: 2,
    cast: { vesta: 'WQP7cQUF5aAS6Axh5yaa', rook: 'jSuBIjxMKhqIfb0wCK1F', atlas: 'gOupLcAkjEnguROwi4oS', cantor: '22N9cF8z0o7y23njdyaY', system: 'fnYMz3F5gMEDGMWcH1ex' },
    description: 'Very natural voices that act. Paid by the letter.', note: 'You need a paid plan: these voices are refused to free accounts. ElevenLabs requires users to be 18 or older, with an account of their own.' },
  { ...hosted, id: 'gemini', service: 'tts', kind: 'gemini', label: 'Google Gemini', address: 'https://generativelanguage.googleapis.com/v1beta', keyHeader: 'x-goog-api-key', keyPage: 'https://aistudio.google.com/apikey',
    defaultModel: 'gemini-3.8-flash-tts', concurrency: 1,
    cast: { vesta: 'Erinome', rook: 'Algenib', atlas: 'Sulafat', cantor: 'Enceladus', system: 'Schedar' },
    description: 'Voices that take direction, with some free use each day.',
    note: 'Google allows this service only to adults, and not in programs that people under 18 are likely to use. Outside the European Economic Area, Switzerland and the UK, people at Google may read what is sent on the free tier.' },
  { ...local, id: 'choom', service: 'tts', kind: 'choom', label: 'Voice bridge', address: '', model: 'none', key: 'none', rare: true,
    cast: { vesta: '', rook: '', atlas: '', cantor: '', system: '' }, description: 'A private voice server with an expressive and a plain engine.' },
  { ...local, id: 'custom', service: 'tts', kind: 'openai', label: 'Another server', address: '', version: '/v1',
    description: 'Any server that understands the OpenAI speech format, at an address you enter.' },
];

const STT: Preset[] = [
  off('stt', 'You type to VESTA instead of talking.'),
  { id: 'browser', service: 'stt', kind: 'browser', group: 'browser', label: "This browser's speech recognition", address: '', addressEditable: false, key: 'none', model: 'none',
    description: 'Free and ready at once.', note: 'Many browsers send what you say to their maker to be understood.' },
  { ...local, id: 'speaches', service: 'stt', kind: 'openai', label: 'Speaches', address: 'http://localhost:8000/v1', version: '/v1', defaultModel: 'Systran/faster-distil-whisper-small.en', check: '/models',
    description: 'A free server for voices and for hearing.', note: 'Download the model in Speaches first. The first request after a pause is slow.' },
  { ...local, id: 'whispercpp', service: 'stt', kind: 'openai', label: 'whisper.cpp', address: 'http://localhost:8080/inference', version: '/inference', model: 'none', key: 'none', check: '/health',
    description: 'The whisper-server program with one model file.', note: 'Start it with --convert (it needs ffmpeg), or it cannot read what the browser records.' },
  { ...local, id: 'localai', service: 'stt', kind: 'openai', label: 'LocalAI', address: 'http://localhost:8080/v1', version: '/v1', check: '/models',
    description: 'A free server for many kinds of models. Pick one of its transcription models.' },
  { ...hosted, id: 'groq', service: 'stt', kind: 'openai', label: 'Groq', address: 'https://api.groq.com/openai/v1', keyPage: 'https://console.groq.com/keys', defaultModel: 'whisper-large-v3-turbo', check: '/models',
    description: 'Quick and cheap. Every request counts as at least ten seconds.',
    note: 'Only for adults (18). A new account may be held to 100 requests a day.' },
  { ...hosted, id: 'openai', service: 'stt', kind: 'openai', label: 'OpenAI', address: 'https://api.openai.com/v1', keyPage: 'https://platform.openai.com/settings/organization/api-keys', defaultModel: 'gpt-transcribe', check: '/models',
    description: 'Paid by use.' },
  { ...local, id: 'choom', service: 'stt', kind: 'choom', label: 'Hearing bridge', address: '', model: 'none', key: 'none', rare: true, description: 'A private speech recognition server.' },
  { ...local, id: 'custom', service: 'stt', kind: 'openai', label: 'Another server', address: '', version: '/v1',
    description: 'Any server that understands the OpenAI transcription format, at an address you enter.' },
];

export const PRESETS: Record<ServicePreset['service'], readonly Preset[]> = { llm: LLM, tts: TTS, stt: STT };

export const presetOf = (service: ServicePreset['service'], id: string): Preset | undefined => PRESETS[service].find((p) => p.id === id);

/** ElevenLabs' stock voices that do not expire, for when the account's own list cannot be read. */
export const ELEVEN_VOICES: readonly (readonly [id: string, label: string])[] = [
  ['WQP7cQUF5aAS6Axh5yaa', 'Elara - Crisp Pro Narrator'], ['jSuBIjxMKhqIfb0wCK1F', 'Baxter - Dry Calm Aussie'], ['gOupLcAkjEnguROwi4oS', 'Darian - Warm Grounded Storyteller'],
  ['22N9cF8z0o7y23njdyaY', 'Florence - Atmospheric Storyteller'], ['fnYMz3F5gMEDGMWcH1ex', 'Finley - Articulate Anchor'], ['OZ0L6eISlOejga3XjDFt', 'Talia - Warm Soft Guide'],
  ['6WwXjDDEMyNmFG95zycZ', 'Eldrin - Crisp British Baritone'], ['fs2OqxduwXgp9foh2xjK', 'Callum - Husky Trickster'], ['BFd5oBc2DDna33pSi4Gf', 'Alicia - Polished Global Anchor'],
  ['l7kNoIfnJKPg7779LI2t', 'Eddie - Natural and Helpful'], ['AaOhDHYJ1XLZk74lXhdE', 'Caleb - Trusted Guide'], ['8dEUmyPMdDdK91vboYih', 'Sawyer - Midnight Storyteller'],
  ['FrS6cKLB1wg4WYgPa9GW', 'Wyatt - Seasoned Mentor'], ['QtY3JBOUKEB5xzrRfOKc', 'Maisie - Friendly Casual Neighbor'],
];

/** Gemini's thirty fixed voices with Google's one-word descriptions, for when the list cannot be read. */
export const GEMINI_VOICES: Readonly<Record<string, string>> = {
  Zephyr: 'bright', Puck: 'upbeat', Charon: 'informative', Kore: 'firm', Fenrir: 'excitable', Leda: 'youthful', Orus: 'firm', Aoede: 'breezy', Callirrhoe: 'easy-going',
  Autonoe: 'bright', Enceladus: 'breathy', Iapetus: 'clear', Umbriel: 'easy-going', Algieba: 'smooth', Despina: 'smooth', Erinome: 'clear', Algenib: 'gravelly',
  Rasalgethi: 'informative', Laomedeia: 'upbeat', Achernar: 'soft', Alnilam: 'firm', Schedar: 'even', Gacrux: 'mature', Pulcherrima: 'forward', Achird: 'friendly',
  Zubenelgenubi: 'casual', Vindemiatrix: 'gentle', Sadachbia: 'lively', Sadaltager: 'knowledgeable', Sulafat: 'warm',
};

/** How each character speaks, for providers that take direction. The line's own cue is added to it. */
export const MANNER: Readonly<Record<Speaker, string>> = {
  vesta: 'calm, warm, precise',
  rook: 'dry, deadpan',
  atlas: 'curious, measured',
  cantor: 'hushed, courteous, unhurried',
  system: '',
};
