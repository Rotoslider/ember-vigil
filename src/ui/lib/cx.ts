/** Tiny classnames helper: `cx('a', cond && 'b', { c: flag })`. */
export type ClassValue = string | number | false | null | undefined | Record<string, boolean | null | undefined>;

export function cx(...parts: ClassValue[]): string {
  let out = '';
  for (const p of parts) {
    if (!p && p !== 0) continue;
    if (typeof p === 'object') {
      for (const k in p) if (p[k]) out += (out ? ' ' : '') + k;
    } else {
      out += (out ? ' ' : '') + p;
    }
  }
  return out;
}
