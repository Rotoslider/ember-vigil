/** Cleaning of LLM prose before it is shown or spoken. Internal to src/ai. */
import { crewMember } from '../core/crew';
import type { DialogueLine, Speaker } from '../core/types';

export type JsonObject = Record<string, unknown>;
export const isObject = (v: unknown): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);

export const finite = (v: unknown): number | undefined => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  return typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : undefined;
};

/** Exact enum member, forgiving case, spaces and a plural s. */
export function oneOf<T extends string>(v: unknown, all: readonly T[]): T | undefined {
  if (typeof v !== 'string' || v.length > 60) return undefined;
  const s = v.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const flat = s.replace(/_/g, '');
  return all.find((k) => k === s) ?? all.find((k) => k.replace(/_/g, '') === flat || `${k.replace(/_/g, '')}s` === flat);
}

export const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

/** Plain text on one line: no markdown, emoji, tags, control characters or dashes the TTS trips over. */
export function plain(v: unknown, maxChars = 600): string {
  if (typeof v !== 'string') return '';
  return v
    .slice(0, maxChars * 4)
    .replace(/<[^>]{0,40}>/g, ' ')
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
    .replace(/[`*_#{}|~]+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\s*[\u2013\u2014]\s*/g, ', ')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Keep whole sentences up to a word limit. Empty when even the first sentence is too long. */
export function clampSentences(text: string, maxWords: number): string {
  if (wordCount(text) <= maxWords) return text;
  let out = '';
  for (const s of text.match(/[^.!?]+[.!?]+["']?\s*|[^.!?]+$/g) ?? []) {
    if (wordCount(out + s) > maxWords) break;
    out += s;
  }
  return out.trim();
}

/** Like clampSentences, but cuts mid-sentence rather than return nothing. */
export function clampWords(text: string, maxWords: number): string {
  const whole = clampSentences(text, maxWords);
  if (whole || !text) return whole;
  const cut = text.split(/\s+/).slice(0, maxWords).join(' ');
  const comma = cut.lastIndexOf(',');
  return `${(comma > cut.length * 0.5 ? cut.slice(0, comma) : cut).replace(/[\s,;:]+$/, '')}.`;
}

/** A usable delivery cue: one to three plain words. */
export function cleanCue(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s && wordCount(s) <= 3 && s.length <= 30 ? s : undefined;
}

/** "[dry] Text. [warm] More." -> the first cue plus text without any brackets. */
export function splitCue(raw: string): { text: string; cue?: string } {
  const m = /^\s*[[(]([a-zA-Z][a-zA-Z ,-]{0,30})[\])]\s*/.exec(raw);
  const cue = m ? cleanCue(m[1]) : undefined;
  const text = (m ? raw.slice(m[0].length) : raw).replace(/\[[^\]]{0,40}\]/g, ' ').replace(/\s+/g, ' ').trim();
  return cue ? { text, cue } : { text };
}

/** Models drop the brackets: a short first line without punctuation is the cue. */
function bracketCue(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  const m = /^\s*[[(*]*([A-Za-z]+(?:[ ,-]+[A-Za-z]+){0,2})[\])*:]*\s*\n+\s*(?=\S)/.exec(raw);
  return m && !/^(vesta|rook|atlas|cantor|system)$/i.test(m[1]) ? `[${m[1]}] ${raw.slice(m[0].length)}` : raw;
}

/** LLM prose to a line for one speaker: strips "VESTA:", quotes, cue brackets; limits the length. */
export function toLine(raw: unknown, speaker: Speaker, maxWords: number, cue?: unknown): DialogueLine | null {
  let s = plain(bracketCue(raw));
  const label = /^(?:the )?(vesta|rook|atlas|cantor|system)\s*:\s*/i;
  // A crew member's own name in front of the line ("Mara: Clear."), which a model writes as readily as the seat's.
  const own = crewMember(speaker)?.name;
  const unlabel = (t: string): string => {
    const cut = t.replace(label, '');
    return own && cut.toLowerCase().startsWith(`${own.toLowerCase()}:`) ? cut.slice(own.length + 1).trim() : cut;
  };
  s = unlabel(s);
  const parts = splitCue(s);
  let text = unlabel(parts.text).trim();
  if (/^".*"$/.test(text)) text = text.slice(1, -1).trim();
  text = clampWords(text, maxWords);
  if (!/[a-z]{2}/i.test(text)) return null;
  if (!/[.!?"]$/.test(text)) text += '.';
  const how = cleanCue(cue) ?? parts.cue;
  return how ? { speaker, text, cue: how } : { speaker, text };
}

export const pct = (v: number): string => `${Math.round(v * 100)}%`;
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** Compass word for a direction on the grid; north is -z, which is how maps are drawn. */
export function compass(dx: number, dz: number): string {
  if (Math.hypot(dx, dz) < 1e-6) return 'centre';
  const names = ['east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north', 'northeast'];
  return names[(Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) + 8) % 8];
}
