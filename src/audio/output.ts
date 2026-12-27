/**
 * Feeding the output device in time.
 *
 * The browser asks for the next stretch of sound again and again, and whatever is not ready when it is due is silence: the whole
 * output drops out, voices and music with it, until the audio thread catches up. That thread has to mix a whole battle (up to 64
 * effects, the reverbs, the two compressors), and in the browsers of the Chromium family on Linux it often runs with ordinary
 * priority, so a computer that is busy with something else beside the game can keep it waiting.
 *
 * Two things are done about it here. The output buffer is asked for at four times the smallest size (about 43 ms where the
 * smallest is 11 ms): a wait that is shorter than the buffer is not heard, and effects that come 30 ms later are not noticed in
 * a game that is watched from above. And the browser's own count of what was lost is read (AudioContext.playbackStats, where
 * the browser has it), so that the game can say that sound was lost and why, instead of leaving the player to guess.
 */

/** Seconds of sound that the output holds ahead: the `latencyHint` of the audio context. */
export const OUTPUT_BUFFER_S = 0.04;

export interface OutputGaps {
  /** Times the output was not fed in time since the page was loaded. */
  gaps: number;
  /** Seconds of sound lost to that. */
  lostSec: number;
}

/** The browser's own count for this context; null where the browser does not count. Never throws. */
export function readOutput(ctx: unknown): OutputGaps | null {
  try {
    const s = (ctx as { playbackStats?: { underrunEvents?: unknown; underrunDuration?: unknown } } | null)?.playbackStats;
    if (!s || typeof s.underrunDuration !== 'number' || !Number.isFinite(s.underrunDuration)) return null;
    const gaps = typeof s.underrunEvents === 'number' && Number.isFinite(s.underrunEvents) ? s.underrunEvents : 0;
    return { gaps: Math.max(0, gaps), lostSec: Math.max(0, s.underrunDuration) };
  } catch {
    return null;
  }
}
