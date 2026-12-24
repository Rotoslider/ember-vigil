/** Placement of the tower panel beside its tower: on-screen, off the tower itself, clear of other HUD blocks. */
export interface Box { x: number; y: number; w: number; h: number }
export type Side = 'left' | 'right';
export interface PlaceInput {
  anchor: { x: number; y: number };
  w: number;
  h: number;
  /** Area the panel must stay inside. */
  bounds: Box;
  /** Distance from the anchor to the panel edge. */
  gap: number;
  obstacles: readonly Box[];
  /** Current side: kept unless the other one is clearly better, so the panel does not flip-flop. */
  side?: Side | null;
}
export interface Placed { x: number; y: number; side: Side }

export function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(Math.max(lo, hi), v));

export function placePanel(p: PlaceInput): Placed {
  const { anchor: a, w, h, bounds: b, gap, obstacles } = p;
  const tower: Box = { x: a.x - gap * 0.7, y: a.y - gap * 0.5, w: gap * 1.4, h: gap * 1.6 };
  const wantY = a.y - h * 0.38;
  // candidate rows: the natural one, plus just above / below every obstacle
  const rows = [wantY];
  for (const o of obstacles) rows.push(o.y - h - gap * 0.2, o.y + o.h + gap * 0.2);
  // open away from the middle of the screen, where the fight is; once open, stay on that side
  const prefer: Side = p.side ?? (a.x < b.x + b.w / 2 ? 'left' : 'right');
  let best: Placed = { x: b.x, y: b.y, side: 'right' };
  let bestCost = Infinity;
  for (const side of ['right', 'left'] as const) {
    const wantX = side === 'right' ? a.x + gap : a.x - gap - w;
    const x = clamp(wantX, b.x, b.x + b.w - w);
    for (const row of rows) {
      const y = clamp(row, b.y, b.y + b.h - h);
      const box: Box = { x, y, w, h };
      let cost = Math.abs(y - wantY) * 0.6 + Math.abs(x - wantX) * 1.5 + overlapArea(box, tower) * 0.25;
      for (const o of obstacles) cost += overlapArea(box, o) * 0.08;
      if (side !== prefer) cost += gap * 1.5;
      if (cost < bestCost) {
        bestCost = cost;
        best = { x, y, side };
      }
    }
  }
  return best;
}
