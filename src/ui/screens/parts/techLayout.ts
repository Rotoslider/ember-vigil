/** Tree layout for one tech branch. */
import type { TechDef } from '../../../core/types';

export interface Placed { t: TechDef; row: number; x: number }

/** Row = longest prerequisite chain; siblings share a row and are ordered under their parents. */
export function place(list: TechDef[]): Placed[] {
  const by = new Map(list.map((t) => [t.id, t]));
  const memo = new Map<string, number>();
  const depth = (t: TechDef, seen: Set<string>): number => {
    const hit = memo.get(t.id);
    if (hit != null) return hit;
    if (seen.has(t.id)) return 0;
    seen.add(t.id);
    const ps = (t.requires ?? []).map((r) => by.get(r)).filter((p): p is TechDef => !!p);
    const d = ps.length ? 1 + Math.max(...ps.map((p) => depth(p, seen))) : 0;
    memo.set(t.id, d);
    return d;
  };
  const rows: TechDef[][] = [];
  for (const t of list) (rows[depth(t, new Set())] ??= []).push(t);
  const xs = new Map<string, number>();
  return rows.flatMap((r, row) => r.map((t, i) => {
    // a lone child sits under a lone parent chain so its line does not cross a sibling
    const ps = (t.requires ?? []).filter((p) => xs.has(p));
    const x = r.length > 1 ? (i + 0.5) / r.length : ps.length === 1 ? xs.get(ps[0]) ?? 0.5 : 0.5;
    xs.set(t.id, x);
    return { t, row, x };
  }));
}
