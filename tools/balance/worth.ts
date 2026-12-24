/**
 * Is everything worth its price?
 *   npx tsx tools/balance/worth.ts [towers|enemies] [--share 0.3] [--diff nightmare] [--skill expert]
 *                                  [--seeds 6] [--mission a,b] [--only kind,kind] [--set path=v,..]
 * towers   The bot plays its normal game but must keep `share` of its flux in one kind. The outcome per kind, next to
 *          the free mix, is that tower's worth. Unlike damage shares this is not fooled by towers that merely
 *          shoot first. Towers above the free mix are too good; far below it, too weak (specialists: use --share 0.12).
 * enemies  `share` of the threat of every wave from the sixth on is re-spent on one kind at its listed price.
 *          Kinds whose waves hurt more than the base mix are too cheap; those that hurt less are overpriced.
 * outcome = half waves cleared + half cores kept, 0–1.
 */
import { DIFFICULTIES, ENEMY_KINDS, TOWER_KINDS } from '../../src/core/types';
import type { DifficultyId, EnemyKind, TowerKind } from '../../src/core/types';
import { ENEMIES } from '../../src/data';
import type { BotSkill } from '../../src/sim/bot';
import type { Job, RunRecord } from './play';
import { runJobs } from './pool';

const STUDY_MISSIONS = 'sample,gen:serpentine:medium:3,gen:crossroads:medium:5,gen:open_field:medium:2,gen:ring:large:4';
const [what = 'towers', ...rest] = process.argv.slice(2)[0]?.startsWith('--') ? ['towers', ...process.argv.slice(2)] : process.argv.slice(2);
const get = (name: string, fallback: string): string => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 && rest[i + 1] !== undefined ? rest[i + 1] : fallback;
};
if (what !== 'towers' && what !== 'enemies') throw new Error('first argument: towers or enemies');
const diff = get('diff', 'nightmare') as DifficultyId;
if (!DIFFICULTIES.includes(diff)) throw new Error(`unknown difficulty "${diff}"`);
const share = Number(get('share', '0.3'));
const seeds = Number(get('seeds', '6'));
if (!(share > 0 && share < 1) || !(seeds >= 1)) throw new Error('--share needs 0–1 and --seeds a count');
const setText = get('set', '');
const set = setText ? Object.fromEntries(setText.split(',').map((p) => [p.split('=')[0], Number(p.split('=')[1])])) : undefined;
const all: readonly string[] = what === 'towers' ? TOWER_KINDS : ENEMY_KINDS.filter((k) => ENEMIES[k].size !== 'boss');
const only = get('only', '').split(',').filter(Boolean);
for (const k of only) if (!all.includes(k)) throw new Error(`unknown kind "${k}" (${all.join(', ')})`);
const kinds: (string | undefined)[] = [undefined, ...(only.length ? only : all)];

const jobs: Job[] = [];
for (const kind of kinds) for (const mission of get('mission', STUDY_MISSIONS).split(',')) for (let seed = 1; seed <= seeds; seed++) {
  const job: Job = { mission, difficulty: diff, skill: get('skill', 'expert') as BotSkill, seed, set };
  if (what === 'enemies') job.director = 'script';
  if (kind && what === 'towers') job.favour = { kind: kind as TowerKind, share };
  if (kind && what === 'enemies') job.push = { kind: kind as EnemyKind, share };
  jobs.push(job);
}
const records = await runJobs(jobs);
const score = (r: RunRecord): number => (0.5 * r.wavesCleared) / r.waveCount + (0.5 * r.coresKept) / r.coresTotal;
const rows = kinds.map((k) => {
  const g = records.filter((r) => (what === 'towers' ? r.favour : r.push) === k);
  const mean = (f: (r: RunRecord) => number): number => g.reduce((s, r) => s + f(r), 0) / g.length;
  const m = mean(score);
  return {
    k: k ?? (what === 'towers' ? '(free mix)' : '(as scripted)'), m, err: Math.sqrt(mean((r) => (score(r) - m) ** 2) / g.length),
    wins: g.filter((r) => r.victory).length, n: g.length, cores: mean((r) => r.coresKept / r.coresTotal),
    reached: what === 'enemies' && k ? mean((r) => (r.enemies[k as EnemyKind]?.reached ?? 0) / Math.max(1, r.enemies[k as EnemyKind]?.spawned ?? 1)) : NaN,
  };
});
rows.sort((a, b) => b.m - a.m);
console.log(`${diff}, ${share * 100}% ${what === 'towers' ? 'of flux in' : 'of threat re-spent on'} one kind\n`);
console.log(`| ${what === 'towers' ? 'tower' : 'enemy'} | wins | cores kept | outcome | ± |${what === 'enemies' ? ' reached the Hearth |' : ''}\n|---|---|---|---|---|${what === 'enemies' ? '---|' : ''}`);
for (const r of rows) {
  const tail = what === 'enemies' ? ` ${Number.isNaN(r.reached) ? '' : `${(r.reached * 100).toFixed(1)}%`} |` : '';
  console.log(`| ${r.k} | ${r.wins}/${r.n} | ${(r.cores * 100).toFixed(0)}% | ${r.m.toFixed(2)} | ${r.err.toFixed(2)} |${tail}`);
}
