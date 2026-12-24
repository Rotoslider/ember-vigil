import { describe, expect, it } from 'vitest';
import { normalWords, wordErrors } from './voiceCheck';

describe('word error rate', () => {
  it('ignores what does not change the sound', () => {
    expect(wordErrors('We can not hold, Warden: 2,500 flux.', "We can't hold warden. Two thousand five hundred flux").wer).toBe(0);
    expect(wordErrors('The sea floor is warm.', 'the seafloor is warm').wer).toBe(0);
    expect(normalWords('It is 75% done')).toEqual(['it', 'is', 'seventy', 'five', 'percent', 'done']);
  });
  it('counts dropped, added and changed words', () => {
    expect(wordErrors('one two three four', 'one two four').wer).toBe(0.25);
    expect(wordErrors('one two three four', '').wer).toBe(1);
    expect(wordErrors('one two', 'one too many').wer).toBe(1);
  });
});
