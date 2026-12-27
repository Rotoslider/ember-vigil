/**
 * What a speech recogniser makes of the game's own words. It has never met a Sentry, so it writes "Century"; a Scorch becomes
 * "Scotch"; the Hearth, "the heart". A recogniser that takes a prompt is sent the game's words (server/stt.ts); many do not take
 * one. So what was heard through the microphone is mended here before anyone reads it: only words that mean nothing else on
 * this radio, and never what the Warden typed.
 */
const MENDS: readonly [RegExp, string][] = [
  // The first word of an order, in the past: "Built a Sentry by the Hearth." was "Build".
  [/^built(?= (?:a|an|another|one|two|three|four|\d+) )/i, 'Build'],
  [/\bcentury\b/gi, 'Sentry'],
  [/\bcenturies\b/gi, 'Sentries'],
  [/\bsentr(?:ee|i)\b/gi, 'Sentry'],
  [/\bscotch\b/gi, 'Scorch'],
  [/\bscotches\b/gi, 'Scorches'],
  [/\bstay[ -]?sis\b/gi, 'Stasis'],
  [/\bjav(?:l[aei]n|al[ei]n)\b/gi, 'Javelin'],
  [/\bbeak[eo]n\b/gi, 'Beacon'],
  [/\bmorter\b/gi, 'Mortar'],
  // "By the heart", "at the heart": on this radio that is the Hearth. "The heart of it" is left alone.
  [/\b(by|at|near|to|from|behind|beside|around|on|for) the heart\b(?! of\b)/gi, '$1 the Hearth'],
];

export function mendHeard(text: string): string {
  let out = text;
  for (const [heard, meant] of MENDS) out = out.replace(heard, meant);
  return out;
}
