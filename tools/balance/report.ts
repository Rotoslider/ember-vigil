/**
 * Marks a saved run against the targets, as Markdown (the ladder in CAMPAIGN.md):
 *   npx tsx tools/balance/run.ts --mission campaign --pairs --seeds 8 --json out.json
 *   npx tsx tools/balance/report.ts out.json
 *   npx tsx tools/balance/report.ts out.json --seeds    # wins by mission, then every seed, the worst first
 */
import { readFileSync } from 'node:fs';
import type { RunRecord } from './play';
import { groupBy } from './run';

type Mark = 'met' | 'high' | 'low';
const band = (v: number, min: number, max: number): Mark => (v < min - 1e-9 ? 'low' : v > max + 1e-9 ? 'high' : 'met');

/** Wins and cores kept, 0 to 1. 'high' = the player does better than intended. */
export const TARGETS: Record<string, { title: string; text: string; wins: [number, number]; kept: [number, number] }> = {
  'recruit novice': { title: 'Recruit, novice', text: 'wins ≥ 95%, kept ≥ 70%', wins: [0.95, 1], kept: [0.7, 1] },
  'warden competent': { title: 'Warden, competent', text: 'wins ≥ 95%, kept 80 to 95%', wins: [0.95, 1], kept: [0.8, 0.95] },
  'veteran competent': { title: 'Veteran, competent', text: 'wins 75 to 90%, kept 50 to 70%', wins: [0.75, 0.9], kept: [0.5, 0.7] },
  'nightmare competent': { title: 'Nightmare, competent', text: 'wins < 50%', wins: [0, 0.499], kept: [0, 1] },
  'nightmare expert': { title: 'Nightmare, expert', text: 'wins 60 to 80%, kept < 50%', wins: [0.6, 0.8], kept: [0, 0.499] },
};

export function markdown(records: RunRecord[]): string {
  const keys = Object.keys(TARGETS).filter((k) => records.some((r) => `${r.difficulty} ${r.skill}` === k));
  const mean = (g: RunRecord[]): number => g.reduce((n, r) => n + r.coresKept / r.coresTotal, 0) / g.length;
  const show = (m: Mark): string => (m === 'met' ? 'met' : `**${m}**`);
  const tally = { met: 0, high: 0, low: 0 };
  const cell = (g: RunRecord[], key: string): string => {
    const t = TARGETS[key];
    const wins = g.filter((r) => r.victory).length;
    const w = band(wins / g.length, ...t.wins);
    const k = band(mean(g), ...t.kept);
    tally[w]++;
    if (key !== 'nightmare competent') tally[k]++;
    return `${wins}/${g.length} ${show(w)}, ${Math.round(100 * mean(g))}%${key === 'nightmare competent' ? '' : ` ${show(k)}`}`;
  };
  const rows = [...groupBy(records, (r) => r.mission)].map(([id, g]) =>
    `| ${id} (${g[0].director}) | ${keys.map((k) => { const s = g.filter((r) => `${r.difficulty} ${r.skill}` === k); return s.length ? cell(s, k) : '-'; }).join(' | ')} |`);
  const total = `| all | ${keys.map((k) => { const s = records.filter((r) => `${r.difficulty} ${r.skill}` === k); return `${Math.round((100 * s.filter((r) => r.victory).length) / s.length)}% wins, ${Math.round(100 * mean(s))}% kept`; }).join(' | ')} |`;
  return [
    `| mission | ${keys.map((k) => TARGETS[k].title).join(' | ')} |`, `|---|${keys.map(() => '---').join('|')}|`,
    `| *target* | ${keys.map((k) => `*${TARGETS[k].text}*`).join(' | ')} |`, ...rows, total,
    '', `${tally.met} marks met, ${tally.high} high (too easy), ${tally.low} low (too hard).`,
  ].join('\n');
}

const pairOf = (r: RunRecord): string => `${r.difficulty} ${r.skill}`;

/** Wins by mission and pairing, without the marks: "18/20 (90%)". The last row is the whole campaign. */
export function winRateTable(records: RunRecord[]): string {
  const keys = Object.keys(TARGETS).filter((k) => records.some((r) => pairOf(r) === k));
  const cell = (g: RunRecord[]): string => {
    if (!g.length) return '-';
    const wins = g.filter((r) => r.victory).length;
    return `${wins}/${g.length} (${Math.round((100 * wins) / g.length)}%)`;
  };
  const row = (name: string, g: RunRecord[]): string => `| ${name} | ${keys.map((k) => cell(g.filter((r) => pairOf(r) === k))).join(' | ')} |`;
  return [
    `| mission | ${keys.map((k) => TARGETS[k].title).join(' | ')} |`, `|---|${keys.map(() => '---').join('|')}|`,
    ...[...groupBy(records, (r) => r.mission)].map(([id, g]) => row(id, g)), row('all', records),
  ].join('\n');
}

/** Cores that left the map for good. */
export const coresLost = (r: RunRecord): number => r.coresTotal - r.coresKept;

/**
 * The worst run first: the most cores lost, then the earliest first loss, then the earliest end, then the seed. Won or lost is
 * not a key, so a battle that lost everything by wave 5 stands above one that fell at wave 14, and a win that kept one core
 * above a win that kept all.
 */
export function worstFirst(a: RunRecord, b: RunRecord): number {
  const never = Number.MAX_SAFE_INTEGER;
  return coresLost(b) / b.coresTotal - coresLost(a) / a.coresTotal
    || (a.firstLossWave ?? never) - (b.firstLossWave ?? never)
    || (a.lastLossWave ?? never) - (b.lastLossWave ?? never)
    || a.seed - b.seed;
}

/** Every run of one mission as a row, pairing by pairing in the order of the targets, the worst seed of each first. */
export function seedTable(records: RunRecord[]): string {
  const keys = Object.keys(TARGETS);
  const order = (r: RunRecord): number => { const i = keys.indexOf(pairOf(r)); return i < 0 ? keys.length : i; };
  const rows = [...records].sort((a, b) => order(a) - order(b) || pairOf(a).localeCompare(pairOf(b)) || worstFirst(a, b)).map((r) => {
    const end = r.victory ? `held all ${r.waveCount}` : r.finished ? `fell on wave ${r.lastLossWave ?? r.wavesCleared + 1} of ${r.waveCount}` : 'no outcome';
    return `| ${r.difficulty} | ${r.skill} | ${r.seed} | ${r.victory ? 'won' : 'lost'} | ${r.firstLossWave ?? '-'} | ${coresLost(r)} of ${r.coresTotal} | ${end} |`;
  });
  return ['| difficulty | bot | seed | result | first core lost on wave | cores lost | end |', '|---|---|---|---|---|---|---|', ...rows].join('\n');
}

/** The win rates, then one table a mission with every seed. */
export function seedReport(records: RunRecord[]): string {
  return [winRateTable(records), ...[...groupBy(records, (r) => r.mission)].map(([id, g]) => `### ${id}\n\n${seedTable(g)}`)].join('\n\n');
}

if (process.argv[1]?.endsWith('report.ts')) {
  const args = process.argv.slice(2);
  const records = args.filter((f) => !f.startsWith('--')).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')) as RunRecord[]);
  console.log(args.includes('--seeds') ? seedReport(records) : markdown(records));
}
