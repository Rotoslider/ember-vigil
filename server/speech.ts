/**
 * What is sent to a voice provider for one line, and how. The bridge (kind `choom`) has its own rules in text.ts, which must
 * not change: a baked script depends on its cache keys.
 */
import { createHash } from 'node:crypto';
import type { VoiceList } from '../src/core/ai';
import type { Speaker } from '../src/core/types';
import type { ServerConfig, TtsEngine, VoiceConfig } from './config';
import { ServiceError } from './errors';
import { MOST, MOST_LISTED, type Upstream } from './net';
import { ELEVEN_VOICES, GEMINI_VOICES, MANNER } from './presets';
import { SPEAKERS, type Setup } from './setup';
import { engineText, ttsInput } from './text';
import { toWav } from './wav';

/** `service` = any provider but the bridge: it has one engine. */
export type SpeechEngine = TtsEngine | 'service';

/** One line, ready to be sent. */
export interface Utterance {
  voice: string;
  engine: SpeechEngine;
  /** The exact text for the provider. */
  input: string;
  /** Direction that goes beside the text. */
  style: string;
  /** Cache file name. */
  key: string;
}

const isSpeaker = (s: string): s is Speaker => (SPEAKERS as readonly string[]).includes(s);

/** The part of the configuration that decides what a line sounds like. */
export type Casting = Pick<Setup['tts'], 'provider' | 'preset' | 'address' | 'model' | 'cast'> & { bridge: ServerConfig['tts'] };

export function castingOf(cfg: ServerConfig, tts: Setup['tts'], crew: Partial<Record<Speaker, VoiceConfig>> = {}): Casting {
  const voices = { ...cfg.tts.voices };
  // The cast decides the voice; the file knows the engine.
  if (tts.preset.kind === 'choom') for (const s of SPEAKERS) if (tts.cast[s]) voices[s] = { voice: tts.cast[s], engine: voices[s]?.engine ?? (s === 'system' ? 'plain' : 'expressive') };
  // A crew member brings a voice of their own to the seat, and with it the engine.
  const cast = { ...tts.cast };
  for (const s of SPEAKERS) {
    const own = crew[s];
    if (!own) continue;
    voices[s] = own;
    cast[s] = own.voice;
  }
  return { provider: tts.provider, preset: tts.preset, address: tts.address, model: tts.model, cast, bridge: { ...cfg.tts, baseUrl: tts.preset.kind === 'choom' ? tts.address : '', voices } };
}

/** Null when nobody is cast for the speaker. */
export function utterance(c: Casting, speaker: string, text: string, cue?: string): Utterance | null {
  const { kind } = c.preset;
  // Lines baked by the bridge are played even while it is switched off.
  if (kind === 'choom' || kind === 'off') {
    const line = ttsInput(c.bridge, speaker, text, cue);
    return line && { ...line, style: '' };
  }
  const who = isSpeaker(speaker) ? speaker : 'system';
  const voice = c.cast[who];
  if (!voice) return null;
  const said = engineText('plain', text);
  const direction = [MANNER[who], (cue ?? '').replace(/[^\p{L}\p{N} ,'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)].filter(Boolean).join(', ');
  let input = said;
  let style = '';
  // Only these models act on tags; older ones might read them aloud.
  if (kind === 'elevenlabs') input = direction && /^eleven_v[34]/.test(c.model) ? `[${direction}] ${said}` : said;
  else if (kind === 'gemini') style = direction;
  else if (c.preset.instructions && direction) style = `Speak in a ${direction} voice.`;
  // Everything that changes the sound is in the key. The address too: two servers may call different voices by one name.
  const key = createHash('sha1').update(JSON.stringify([c.provider, c.preset.addressEditable ? c.address : '', c.model, voice, style, input])).digest('hex');
  return { voice, engine: 'service', input, style, key };
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

const PCM_RATE = 24_000;
const JSON_TYPE = { 'Content-Type': 'application/json' };

/** Say one line: always a whole WAV file. Not for the bridge. */
export async function synthesize(c: Casting, up: Upstream, line: Utterance, signal: AbortSignal, leaving?: () => void): Promise<Buffer> {
  const upset = { ...up.upset, voice: line.voice, model: c.model };
  const post = async (path: string, body: Obj): Promise<Response> => {
    const res = await up.send(path, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(body) }, signal, leaving);
    if (!res.ok) throw await ServiceError.from(res, upset);
    return res;
  };
  const bytes = async (res: Response, rate?: number): Promise<Buffer> => sound(await up.body(res, MOST.sound), res.headers.get('content-type') ?? '', rate);
  const sound = (data: Buffer, type: string, rate?: number): Buffer => {
    const wav = toWav(data, type, rate);
    if (!wav) throw new ServiceError('rejected', `${up.label} did not send sound that the game can play (it needs WAV).`, { status: 503, detail: up.said(type) });
    return wav;
  };

  if (c.preset.kind === 'elevenlabs') {
    const res = await post(`/v1/text-to-speech/${encodeURIComponent(line.voice)}?output_format=pcm_${PCM_RATE}`, { text: line.input, model_id: c.model });
    return bytes(res, PCM_RATE);
  }
  if (c.preset.kind === 'gemini') {
    const res = await post('/interactions', {
      model: c.model,
      input: [{ type: 'user_input', content: [{ type: 'text', text: line.input, ...(line.style ? { annotations: [{ type: 'speech_metadata', style: line.style }] } : {}) }] }],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice: line.voice }] },
      store: false,
    });
    const body = obj(await up.json(res, MOST.sound));
    const parts = list(body.steps).flatMap((s) => (obj(s).type === 'model_output' ? list(obj(s).content) : [])).map(obj).filter((p) => p.type === 'audio' && typeof p.data === 'string');
    const part = parts.at(-1);
    if (!part) throw new ServiceError('empty', `${up.label} sent no sound for this line.`, { status: 503, detail: up.said(`${text(body.status)} ${JSON.stringify(body.errors ?? '')}`) });
    const rate = typeof part.sample_rate === 'number' ? part.sample_rate : PCM_RATE;
    return sound(Buffer.from(part.data as string, 'base64'), text(part.mime_type), /l16|pcm/i.test(text(part.mime_type)) ? rate : undefined);
  }
  const res = await post('/audio/speech', {
    model: c.model || 'tts-1', input: line.input, voice: line.voice, response_format: 'wav', ...c.preset.speech, ...(line.style ? { instructions: line.style } : {}),
  });
  return bytes(res);
}

type Voices = VoiceList['voices'];

/** A voice in any of the shapes that servers list them in. */
function voiceRow(v: unknown): Voices[number] | null {
  if (typeof v === 'string') return { id: v, label: v };
  const o = obj(v);
  const id = text(o.voice_id) || text(o.id) || text(o.name);
  if (!id) return null;
  const labels = obj(o.labels);
  const note = [o.gender ?? labels.gender, o.accent ?? labels.accent, o.description].map(text).filter(Boolean).join(', ').slice(0, 120);
  return { id, label: text(o.display_name) || text(o.name) || id, ...(note ? { note } : {}) };
}

/** Voices of the provider; for the two online ones, their stock voices are added, since an account's own list may lack them. */
export async function listVoices(c: Casting, up: Upstream, timeoutMs: number): Promise<Voices> {
  const { kind } = c.preset;
  const path = kind === 'elevenlabs' ? '/v2/voices?page_size=100' : kind === 'gemini' ? '/voices?language_code=en-US&type=prebuilt&page_size=200' : kind === 'choom' ? c.bridge.voicesPath : '/audio/voices';
  const rowsOf = (body: unknown): unknown[] => (Array.isArray(body) ? body : list(obj(body).voices ?? obj(body).data));
  const rows = rowsOf(await up.getJson(path, timeoutMs).catch(async (err: unknown) => {
    // Some servers of the OpenAI kind keep their list one step up, at /v1/voices, and speak at the usual place. Only a list that is not
    // there is looked for again, and only voices count as an answer: otherwise the player is told what the usual place said.
    if (kind !== 'openai' || !(err instanceof ServiceError) || err.code !== 'address') throw err;
    const above = await up.getJson('/voices', timeoutMs).catch(() => null);
    if (!rowsOf(above).some((row) => voiceRow(row))) throw err;
    return above;
  }));
  const found = new Map<string, Voices[number]>();
  for (const row of rows) {
    const raw = voiceRow(row);
    const v = raw && up.listed(raw);
    if (v) found.set(v.id, v);
    if (found.size >= MOST_LISTED) break;
  }
  for (const v of stockVoices(c)) if (!found.has(v.id)) found.set(v.id, v);
  return [...found.values()];
}

export function stockVoices(c: Pick<Casting, 'preset'>): Voices {
  if (c.preset.kind === 'elevenlabs') return ELEVEN_VOICES.map(([id, label]) => ({ id, label }));
  if (c.preset.kind === 'gemini') return Object.entries(GEMINI_VOICES).map(([id, note]) => ({ id, label: id, note }));
  return [];
}

/** Who speaks with what, out of this list: the present cast where it exists, else one voice after the other. */
export function castFrom(c: Casting, voices: Voices): Record<Speaker, string> {
  const ids = new Set(voices.map((v) => v.id));
  const taken = new Set(SPEAKERS.map((s) => c.cast[s]).filter((v) => ids.has(v)));
  const free = voices.filter((v) => !taken.has(v.id));
  let at = 0;
  return Object.fromEntries(SPEAKERS.map((s) => {
    if (!voices.length || ids.has(c.cast[s])) return [s, c.cast[s]];
    const pool = free.length ? free : voices;
    return [s, pool[at++ % pool.length].id];
  })) as Record<Speaker, string>;
}

const VOICE_MODEL = /tts|speech|voice|kokoro|piper|vibe|bark|parler|xtts|chatterbox|orpheus/i;

const offered = (up: Upstream, rows: { id: string; label: string }[]): { id: string; label: string }[] => rows.flatMap((r) => up.listed(r) ?? []).slice(0, MOST_LISTED);

/** Voice models of the provider. */
export async function listVoiceModels(c: Casting, up: Upstream, timeoutMs: number): Promise<{ id: string; label: string }[]> {
  if (c.preset.model === 'none') return [];
  if (c.preset.kind === 'elevenlabs') {
    return offered(up, list(await up.getJson('/v1/models', timeoutMs)).map(obj).filter((m) => m.can_do_text_to_speech === true).map((m) => ({ id: text(m.model_id), label: text(m.name) })));
  }
  const body = await up.getJson(c.preset.kind === 'gemini' ? '/models?pageSize=1000' : '/models', timeoutMs);
  const all = list(obj(body).data ?? obj(body).models ?? body).map(obj).map((m) => (text(m.id) || text(m.name)).replace(/^models\//, '')).filter(Boolean);
  const speech = all.filter((id) => VOICE_MODEL.test(id));
  return offered(up, (speech.length ? speech : c.preset.kind === 'gemini' ? [] : all).map((id) => ({ id, label: id })));
}
