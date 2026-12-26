/** Subtitles for a finished timeline. */
const stamp = (t) => { const ms = Math.max(0, Math.round(t * 1000)); const p = (v, n = 2) => String(v).padStart(n, '0'); return `${p(Math.floor(ms / 3.6e6))}:${p(Math.floor(ms / 6e4) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };

/** Two lines of at most `max` letters each, broken where the lengths are most even. */
function wrap(text, max = 42) {
  if (text.length <= max) return text;
  const words = text.split(' ');
  let best = text, score = Infinity;
  for (let i = 1; i < words.length; i++) { const a = words.slice(0, i).join(' '), b = words.slice(i).join(' '), k = Math.max(a.length, b.length); if (k < score) { score = k; best = `${a}\n${b}`; } }
  return best;
}
/** Long lines become several cues, cut at the ends of sentences or at commas; each gets time by its share of the letters. */
export function cues(lines, { max = 84 } = {}) {
  const out = [];
  for (const { at, dur, text, turns = [] } of lines) {
    const parts = [];
    let left = text.trim();
    while (left.length > max) {
      const head = left.slice(0, max + 1);
      let cut = Math.max(head.lastIndexOf('. '), head.lastIndexOf('? '), head.lastIndexOf('! '), head.lastIndexOf(': ')) + 1;
      if (cut < max * 0.35) cut = head.lastIndexOf(', ') + 1;
      if (cut < max * 0.35) cut = head.lastIndexOf(' ');
      if (cut <= 0) cut = max;
      parts.push(left.slice(0, cut).trim());
      left = left.slice(cut).trim();
    }
    if (left) parts.push(left);
    const all = parts.reduce((n, p) => n + p.length, 0);
    let t = at;
    // `turns`: where the second, third… part is heard to begin, in seconds from the start of the line, when the letters guess it badly
    for (const [i, p] of parts.entries()) { const to = i === parts.length - 1 && turns.length ? at + dur : turns[i] !== undefined ? at + turns[i] : t + (dur * p.length) / all; out.push({ from: t, to, text: p }); t = to; }
  }
  return out;
}
export const srt = (lines) => cues(lines).map((c, i, all) => `${i + 1}\n${stamp(c.from)} --> ${stamp(Math.min(c.to + 0.15, all[i + 1]?.from ?? Infinity))}\n${wrap(c.text)}\n`).join('\n');
