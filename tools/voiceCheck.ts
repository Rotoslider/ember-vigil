/** Listening without ears: WAV measurements and word error rate. Pure. */
import { wordCount } from '../src/ai/text';

export interface Clip {
  rate: number;
  samples: Float32Array;
  seconds: number;
}

/** 16-bit PCM WAV, mixed to mono. */
export function readWav(b: Buffer): Clip | null {
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF') return null;
  let rate = 0, channels = 1, bits = 0;
  for (let at = 12; at + 8 <= b.length;) {
    const id = b.toString('latin1', at, at + 4);
    const size = b.readUInt32LE(at + 4);
    if (id === 'fmt ') { channels = b.readUInt16LE(at + 10); rate = b.readUInt32LE(at + 12); bits = b.readUInt16LE(at + 22); }
    if (id === 'data') {
      if (!rate || bits !== 16) return null;
      // Streaming encoders write 0 or 0xffffffff as the size.
      const end = Math.min(b.length, at + 8 + (size || Infinity));
      const n = Math.floor((end - at - 8) / 2 / channels);
      const samples = new Float32Array(n);
      for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) samples[i] += b.readInt16LE(at + 8 + (i * channels + c) * 2) / 32768 / channels;
      return { rate, samples, seconds: n / rate };
    }
    at += 8 + size + (size & 1);
  }
  return null;
}

/** One clip after another with a pause between, as a WAV. Null when their formats differ. */
export function joinWav(first: Clip, second: Clip): Buffer | null {
  if (first.rate !== second.rate) return null;
  const { rate } = first;
  const gap = Math.round(rate * 0.5);
  const n = first.samples.length + gap + second.samples.length;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  const put = (x: Float32Array, at: number): void => x.forEach((v, i) => void b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + (at + i) * 2));
  put(first.samples, 0);
  put(second.samples, first.samples.length + gap);
  return b;
}

export interface ClipStats {
  seconds: number;
  wordsPerSec: number;
  peak: number;
  /** Loudness of the parts where somebody speaks. */
  rmsDb: number;
  leadSec: number;
  tailSec: number;
  /** Longest pause inside the line. */
  gapSec: number;
  problems: string[];
}

export function measure(clip: Clip, text: string): ClipStats {
  const { samples: x, rate, seconds } = clip;
  const hop = Math.round(rate * 0.01);
  const frames = Math.floor(x.length / hop);
  let peak = 0, clipped = 0;
  for (const v of x) { const a = Math.abs(v); if (a > peak) peak = a; if (a > 0.999) clipped++; }
  let first = -1, last = -1, sum = 0, active = 0, gap = 0, run = 0;
  let tailLevel = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += x[i] * x[i];
    const rms = Math.sqrt(e / hop);
    if (rms > 0.006) {
      if (first < 0) first = f; else gap = Math.max(gap, run);
      last = f; run = 0; sum += e; active += hop;
    } else run++;
    if (f >= frames - 3) tailLevel = Math.max(tailLevel, rms);
  }
  const rms = active ? Math.sqrt(sum / active) : 0;
  const speech = Math.max(0.01, ((last - first + 1) * hop) / rate);
  const words = wordCount(text);
  const s: ClipStats = {
    seconds: round(seconds), wordsPerSec: round(words / speech), peak: round(peak), rmsDb: round(20 * Math.log10(rms || 1e-5)),
    leadSec: round(Math.max(0, first) * 0.01), tailSec: round((frames - 1 - last) * 0.01), gapSec: round(gap * 0.01), problems: [],
  };
  if (!active) s.problems.push('silent');
  if (active && s.rmsDb < -30) s.problems.push(`very quiet (${s.rmsDb} dBFS)`);
  if (s.rmsDb > -13) s.problems.push(`very loud (${s.rmsDb} dBFS)`);
  if (clipped > 20) s.problems.push(`clipping (${clipped} samples)`);
  if (words >= 4 && s.wordsPerSec > 5.2) s.problems.push(`rushed or cut short (${s.wordsPerSec} words/s)`);
  if (words >= 4 && s.wordsPerSec < 1.3) s.problems.push(`runaway (${s.wordsPerSec} words/s)`);
  if (gap * 0.01 > 1.6) s.problems.push(`${s.gapSec} s pause inside`);
  if (s.leadSec > 1) s.problems.push(`${s.leadSec} s of silence before`);
  // Every sound clip fades out into some silence; one that is still speaking at the end was cut off.
  if (s.tailSec < 0.03 && tailLevel > 0.006) s.problems.push('ends abruptly');
  return s;
}

const round = (n: number): number => Math.round(n * 1000) / 1000;

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen',
  'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function spell(n: number): string {
  if (n < 20) return NUMBERS[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ` ${NUMBERS[n % 10]}` : '');
  if (n < 1000) return `${NUMBERS[Math.floor(n / 100)]} hundred${n % 100 ? ` ${spell(n % 100)}` : ''}`;
  if (n < 2000 && n % 1000 >= 100) return `${NUMBERS[Math.floor(n / 100)]} hundred${n % 100 ? ` ${spell(n % 100)}` : ''}`; // sixteen hundred
  if (n < 1e6) return `${spell(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${spell(n % 1000)}` : ''}`;
  return String(n);
}

/** Words that sound the same (in the British accents of the cast), so the transcriber's choice says nothing about the voice. */
const SAME: Record<string, string> = {
  gray: 'grey', armour: 'armor', colour: 'color', towards: 'toward', ok: 'okay', honour: 'honor', draughty: 'drafty', favourite: 'favorite', metres: 'meters', metre: 'meter',
  cantor: 'canter', chord: 'cord', chords: 'cords', century: 'sentry', centuries: 'sentries', cause: 'cores', corps: 'core', caw: 'core', hexa: 'hexer', amenda: 'amender',
  queued: 'cued', waived: 'waved', alright: 'allright', marvellous: 'marvelous', complimenting: 'complementing', licences: 'licenses', talk: 'torque', brewed: 'brood',
  mourning: 'morning', dense: 'dents', paws: 'pause', ark: 'arc', kilometre: 'kilometer', kilometres: 'kilometers', centimetres: 'centimeters', practising: 'practicing',
  centre: 'center', defence: 'defense', theatre: 'theater', learnt: 'learned', whilst: 'while', programme: 'program', neighbours: 'neighbors',
};

const CONTRACTIONS: [RegExp, string][] = [
  [/\bwon't\b/g, 'will not'], [/\bcan't\b/g, 'can not'], [/\bcannot\b/g, 'can not'], [/n't\b/g, ' not'], [/'re\b/g, ' are'], [/'ve\b/g, ' have'], [/'ll\b/g, ' will'],
  [/\bi'm\b/g, 'i am'], [/\b(it|that|there|here|what|who|he|she|nothing|everything|something)'s\b/g, '$1 is'], [/\blet's\b/g, 'let us'], [/'d\b/g, ' would'],
];

export function normalWords(text: string): string[] {
  let t = text.toLowerCase().replace(/[’‘]/g, "'").replace(/\[[^\]]*\]/g, ' ');
  for (const [re, to] of CONTRACTIONS) t = t.replace(re, to);
  t = t.replace(/(\d),(\d{3})/g, '$1$2').replace(/%/g, ' percent').replace(/\d+/g, (d) => ` ${spell(Number(d))} `);
  return t.replace(/'/g, '').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean).map((w) => SAME[w] ?? w.replace(/is(e|es|ed|ing)$/, 'iz$1'));
}

/** Levenshtein over words, on text without case, punctuation, contractions, or the way compounds are written. */
export function wordErrors(script: string, heard: string): { wer: number; words: number; errors: number } {
  const a = normalWords(script);
  const b = normalWords(heard);
  if (a.join('') === b.join('')) return { wer: 0, words: a.length, errors: 0 }; // "sea floor" / "seafloor"
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  let prev2: number[] = [];
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      let c = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (j > 1 && a[i - 1] === b[j - 2] + b[j - 1]) c = Math.min(c, prev[j - 2]);
      if (i > 1 && a[i - 2] + a[i - 1] === b[j - 1]) c = Math.min(c, prev2[j - 1]);
      cur.push(c);
    }
    prev2 = prev;
    prev = cur;
  }
  return { wer: a.length ? prev[b.length] / a.length : 0, words: a.length, errors: prev[b.length] };
}
