/** What the browser counted as lost because its output was not fed in time. */
import { describe, expect, it } from 'vitest';
import { OUTPUT_BUFFER_S, readOutput } from './output';

describe('the output that is not fed in time', () => {
  it('is read from the browser where it counts', () => {
    expect(readOutput({ playbackStats: { underrunEvents: 3, underrunDuration: 0.42, totalDuration: 600 } })).toEqual({ gaps: 3, lostSec: 0.42 });
    expect(readOutput({ playbackStats: { underrunDuration: 0 } })).toEqual({ gaps: 0, lostSec: 0 });
  });

  it('is unknown where the browser does not count, and never breaks the game', () => {
    expect(readOutput({})).toBeNull();
    expect(readOutput(null)).toBeNull();
    expect(readOutput({ playbackStats: { underrunEvents: 1, underrunDuration: Number.NaN } })).toBeNull();
    expect(readOutput({ get playbackStats(): never { throw new Error('not allowed'); } })).toBeNull();
  });

  it('asks for a buffer that a busy computer can keep waiting, and that nobody hears as a delay', () => {
    expect(OUTPUT_BUFFER_S).toBeGreaterThanOrEqual(0.03);
    expect(OUTPUT_BUFFER_S).toBeLessThanOrEqual(0.06);
  });
});
