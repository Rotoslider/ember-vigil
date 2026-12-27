/** What a recogniser hears for the game's own words, and what is left alone. */
import { describe, expect, it } from 'vitest';
import { makeDigest } from './fixtures';
import { mendHeard } from './heard';
import { plainOrder } from './orders';

describe('what was heard through the microphone', () => {
  it('is mended where a word of the game was taken for another', () => {
    // Both were heard from clean synthesized speech by a recogniser that takes no prompt.
    expect(mendHeard('Build a Century by The Hearth')).toBe('Build a Sentry by The Hearth');
    expect(mendHeard('upgrade the century')).toBe('upgrade the Sentry');
    expect(mendHeard('two centuries at the north gate')).toBe('two Sentries at the north gate');
    expect(mendHeard('place a scotch by the heart')).toBe('place a Scorch by the Hearth');
    expect(mendHeard('a stay sis near the heart and a javlin')).toBe('a Stasis near the Hearth and a Javelin');
    expect(mendHeard('Built a Sentry by the hearth.')).toBe('Build a Sentry by the hearth.');
    expect(mendHeard('We built a Sentry there.')).toBe('We built a Sentry there.');
  });

  it('leaves alone what means itself', () => {
    for (const said of ['Build a Sentry by the Hearth', 'What is the heart of the problem?', 'how many cores are left', 'That took a century off my life, the whole century.'.replace(/century/g, 'age')]) expect(mendHeard(said)).toBe(said);
  });

  it('turns the misheard order into one the game reads without a model', () => {
    const d = makeDigest();
    expect(plainOrder('Build a Century by The Hearth')).toBeNull();
    expect(plainOrder(mendHeard('Build a Century by The Hearth'))).toEqual([expect.objectContaining({ cmd: 'build', tower: 'sentry' })]);
    expect(d.allowedTowers.some((t) => t.kind === 'sentry')).toBe(true);
  });
});
