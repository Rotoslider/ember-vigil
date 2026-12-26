/** Pure string helpers: cache keys, store filenames, cue handling, reasoning removal. */
import { createHash } from 'node:crypto';
import type { ServerConfig, TtsEngine } from './config';

/** Longest encoded store filename we accept (most filesystems cap names at 255 bytes). */
const MAX_NAME = 200;

/**
 * Names that Windows keeps for devices, also with an extension. The server itself would write an ordinary file "nul.json": Node hands
 * paths to Windows in the form that switches these rules off. But other Windows programs take such a name for the device, so the file
 * could not be copied, backed up or deleted with them. The store therefore never makes one: a precaution, not a fault that was seen.
 */
const DEVICE = /^(con|prn|aux|nul|com\d|lpt\d)$/;

/**
 * Store key → filename. Injective and reversible: [a-z0-9_-] stay, every other UTF-8 byte becomes
 * %XX. Dots, slashes and capitals are all escaped, so no key can leave the directory and two keys
 * never collide on a case-insensitive filesystem. A key that spells a Windows device has its first
 * letter escaped as well, on every system, so that a store can be moved; a document that an older
 * version saved under such a key is no longer found, and the game has no such key. Null when the key is empty or too long.
 */
export function keyToFile(key: string): string | null {
  if (!key) return null;
  let out = '';
  for (const byte of Buffer.from(key, 'utf8')) {
    const ch = String.fromCharCode(byte);
    out += /[a-z0-9_-]/.test(ch) ? ch : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  if (DEVICE.test(out)) out = `%${out.charCodeAt(0).toString(16).toUpperCase()}${out.slice(1)}`;
  return out.length > MAX_NAME ? null : `${out}.json`;
}

/** Inverse of keyToFile; null for files that are not store documents. */
export function fileToKey(file: string): string | null {
  if (!file.endsWith('.json')) return null;
  try {
    const key = decodeURIComponent(file.slice(0, -5));
    return keyToFile(key) === file ? key : null;
  } catch {
    return null;
  }
}

export function ttsCacheKey(engine: TtsEngine, voice: string, text: string): string {
  return createHash('sha1').update(`${engine}\n${voice}\n${text}`).digest('hex');
}

/** Remove every [bracketed cue]; the plain engine would read them aloud. */
export const stripCues = (text: string): string =>
  text.replace(/\[[^\]]*\]/g, ' ').replace(/\s+([,.!?;:])/g, '$1').replace(/\s+/g, ' ').trim();

/** The text each engine receives. The bridge drops cues over three words, so longer ones are cut. */
export function engineText(engine: TtsEngine, text: string, cue?: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (engine === 'plain') return stripCues(clean);
  const c = (cue ?? '').replace(/[[\]]/g, ' ').trim().split(/\s+/).slice(0, 3).join(' ').replace(/[,;:.]+$/, '');
  return c && !clean.startsWith('[') ? `[${c}] ${clean}` : clean;
}

export const takeKey = (speaker: string, text: string, cue?: string): string => `${speaker}|${cue ?? ''}|${text}`;

/** Voice and exact input for a line. Null when nobody is cast for the speaker and there is no `system` voice. */
export function ttsInput(cfg: ServerConfig['tts'], speaker: string, text: string, cue?: string): { voice: string; engine: TtsEngine; input: string; key: string } | null {
  const cast = Object.hasOwn(cfg.voices, speaker) ? cfg.voices[speaker] : cfg.voices.system;
  if (!cast) return null;
  const take = takeKey(speaker, text, cue);
  const input = cast.engine === 'expressive' && Object.hasOwn(cfg.takes, take) ? cfg.takes[take] : engineText(cast.engine, text, cue);
  return { ...cast, input, key: ttsCacheKey(cast.engine, cast.voice, input) };
}

/** Characters that print nothing but move the cursor, colour a terminal, hide or turn text around: out of names and messages. */
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/g;
export const hasUnseen = (text: string): boolean => text.search(UNSEEN) >= 0;
export const visible = (text: string): string => text.replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim();

/** Remove inline thinking that some backends leave in `content`. One pass: a reply may be a megabyte of opening tags. */
export function stripReasoning(text: string): string {
  let out = '';
  let from = 0;
  let inside = false;
  for (const { 0: tag, 1: closing, index } of text.matchAll(/<(\/?)think(?:ing)?>/gi)) {
    if (!closing) {
      if (!inside) out += text.slice(from, index);
      inside = true;
      continue;
    }
    // Templates that open the block in the prompt only emit the closing tag: all before it was thinking.
    if (!inside) out = '';
    inside = false;
    from = index + tag.length;
  }
  // Cut off mid-thought: nothing after the tag is an answer.
  return (inside ? out : out + text.slice(from)).trim();
}
