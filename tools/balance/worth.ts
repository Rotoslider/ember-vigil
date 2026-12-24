/**
 * What is each tower worth? Ridge regression of the outcome on where the flux went, over the records of
 *   npx tsx tools/balance/run.ts --random-kinds --mission … --seeds 80 --json rk.json
 *   npx tsx tools/balance/worth.ts rk.json [min waves cleared = 8]
 * Outcome = ½ waves cleared + ½ cores kept (0–1), centred per mission. A coefficient of +0.5 means that moving
 * 10% of the budget into this tower (away from the average mix) is worth +0.05 of outcome.
 */
import { readFileSync } from 'node:fs';
import { TOWER_KINDS } from '../../src/core/types';
import type { RunRecord } from './play';

/** Solve (A) x = b by Gauss-Jordan; also returns the inverse's diagonal for error bars. */
function solve(A: number[][], b: number[]): { x: number[]; diag: number[] } {
  const n = b.length;
  const m = A.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    const d = m[c][c];
    for (let j = 0; j < 2 * n; j++) m[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c];
      if (f) for (let j = 0; j < 2 * n; j++) m[r][j] -= f * m[c][j];
    }
  }
  const inv = m.map((r) => r.slice(n));
  return { x: inv.map((r) => r.reduce((s, v, j) => s + v * b[j], 0)), diag: inv.map((r, i) => r[i]) };
}

const file = process.argv[2];
if (!file) throw new Error('usage: npx tsx tools/balance/worth.ts records.json');
const records = JSON.parse(readFileSync(file, 'utf8')) as RunRecord[];
/** Games lost early have a handful of purchases and extreme shares; leave them out unless asked. */
const minWaves = Number(process.argv[3] ?? 8);
const rows: { m: string; x: number[]; y: number }[] = [];
for (const r of records) {
  const total = Object.values(r.spentBy).reduce((a, b) => a + b, 0);
  if (total <= 0 || r.wavesCleared < minWaves) continue;
  rows.push({ m: `${r.mission} ${r.difficulty}`, x: TOWER_KINDS.map((k) => (r.spentBy[k] ?? 0) / total), y: (r.wavesCleared / r.waveCount + r.coresKept / r.coresTotal) / 2 });
}
const means = new Map<string, { n: number; x: number[]; y: number }>();
for (const r of rows) {
  const a = means.get(r.m) ?? { n: 0, x: TOWER_KINDS.map(() => 0), y: 0 };
  a.n++;
  a.y += r.y;
  r.x.forEach((v, i) => (a.x[i] += v));
  means.set(r.m, a);
}
const X = rows.map((r) => { const a = means.get(r.m)!; return r.x.map((v, i) => v - a.x[i] / a.n); });
const Y = rows.map((r) => { const a = means.get(r.m)!; return r.y - a.y / a.n; });
const n = TOWER_KINDS.length;
const lambda = 0.02 * rows.length * 0.01;
const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => X.reduce((s, x) => s + x[i] * x[j], 0) + (i === j ? lambda : 0)));
const b = Array.from({ length: n }, (_, i) => X.reduce((s, x, k) => s + x[i] * Y[k], 0));
const { x: beta, diag } = solve(A, b);
const resid = Y.reduce((s, y, k) => s + (y - X[k].reduce((t, v, i) => t + v * beta[i], 0)) ** 2, 0) / Math.max(1, rows.length - n);
const centre = beta.reduce((a, v) => a + v, 0) / n;
console.log(`${rows.length} runs, mean outcome ${(rows.reduce((s, r) => s + r.y, 0) / rows.length).toFixed(2)}\n\n| tower | share of flux | worth | ± |\n|---|---|---|---|`);
TOWER_KINDS.map((k, i) => ({ k, i })).sort((p, q) => beta[q.i] - beta[p.i]).forEach(({ k, i }) => {
  const share = rows.reduce((s, r) => s + r.x[i], 0) / rows.length;
  console.log(`| ${k} | ${(share * 100).toFixed(0)}% | ${(beta[i] - centre >= 0 ? '+' : '') + (beta[i] - centre).toFixed(2)} | ${(Math.sqrt(resid * diag[i])).toFixed(2)} |`);
});
