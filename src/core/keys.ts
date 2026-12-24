/** Text that is a key although it stands in another field. The AI services screen looks before anything is sent, the game server before anything is saved. */

/** Letters and digits as only a machine mixes them ("DeepSeekCoderV2LiteInstruct16B" was named by a person). */
function isRandom(text: string): boolean {
  if (!/^[A-Za-z0-9]{24,}$/.test(text) || !/\d/.test(text)) return false;
  const turns = text.match(/[A-Za-z](?=\d)|\d(?=[A-Za-z])/g)?.length ?? 0;
  return turns >= 5 || (/[a-z]/.test(text) && /[A-Z]/.test(text) && !/[a-z]{6}/.test(text));
}

const wordsOf = (text: string): string[] => text.split(/[\s/:@?&=#,;"']+/);

/**
 * By a known beginning, or because it holds one of `keys`, those the player has entered. Voice names may begin like a key
 * ("sk-SK-LukasNeural" is Slovak).
 */
export function isKeyShaped(text: string, keys: readonly (string | null | undefined)[] = []): boolean {
  if (keys.some((k) => k && k.trim().length >= 12 && text.includes(k.trim()))) return true;
  return wordsOf(text).some((word) => !/^[a-z]{2}-[A-Z]{2}-/.test(word) && (/^(?:sk|pk|rk|gsk|xai)[-_](?=.*\d)[\w-]{16,}$/i.test(word) || /^AIza[\w-]{20,}$/.test(word)));
}

/** The same, and also a key without a known beginning. For the address and the model, not for voices: many have such ids. */
export function isKeyLike(text: string, field: 'address' | 'model', keys: readonly (string | null | undefined)[] = []): boolean {
  if (isKeyShaped(text, keys)) return true;
  return wordsOf(text).some((word) => {
    if (/^AQ\.[\w-]{20,}$/.test(word)) return true; // Google's newer keys
    // The number of an account in the middle of a path, as in Cloudflare's addresses.
    if (field === 'address' && /^[0-9a-f]+$/.test(word) && text.includes(`/${word}/`) && /^(?:https?:\/\/)?[^/]*\./.test(text)) return false;
    return word.split(/[-_.]/).some(isRandom);
  });
}

export const WRONG_FIELD = 'That looks like a key. It goes into the key field.';

/** A key as it was copied: without spaces around it, and without the quotation marks of an example. */
export const bareKey = (typed: string): string => typed.trim().replace(/^(["'`\u2018\u201c])(.*)["'`\u2019\u201d]$/s, '$2').trim();
