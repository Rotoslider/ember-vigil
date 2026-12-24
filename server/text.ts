/** Pure string helpers: cache keys, store filenames, cue handling, reasoning removal. */
import { createHash } from 'node:crypto';
import type { TtsEngine } from './config';

/** Longest encoded store filename we accept (most filesystems cap names at 255 bytes). */
const MAX_NAME = 200;

/**
 * Store key → filename. Injective and reversible: [a-z0-9_-] stay, every other UTF-8 byte becomes
 * %XX. Dots, slashes and capitals are all escaped, so no key can leave the directory and two keys
 * never collide on a case-insensitive filesystem. Null when the key is empty or too long.
 */
export function keyToFile(key: string): string | null {
  if (!key) return null;
  let out = '';
  for (const byte of Buffer.from(key, 'utf8')) {
    const ch = String.fromCharCode(byte);
    out += /[a-z0-9_-]/.test(ch) ? ch : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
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

/** Remove inline thinking that some backends leave in `content`. */
export function stripReasoning(text: string): string {
  let out = text.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '');
  // Templates that open the block in the prompt only emit the closing tag.
  out = out.replace(/^[\s\S]*<\/think(?:ing)?>/i, '');
  // Cut off mid-thought: nothing after the tag is an answer.
  out = out.replace(/<think(?:ing)?>[\s\S]*$/i, '');
  return out.trim();
}
