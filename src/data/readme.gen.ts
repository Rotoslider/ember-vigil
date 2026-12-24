/**
 * Rewrites the number tables of README.md from the data. Not imported by the game.
 *   npx tsx src/data/readme.gen.ts          rewrite the tables in place
 *   npx tsx src/data/readme.gen.ts --check  only report rows that are out of date (exit code 1)
 * Prose, the role column and the resist table are written by hand.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DIFFICULTIES, ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import type { EnemyKind, TowerKind } from '../core/types';
import {
  DIFFICULTY, DIFFICULTY_SCORE_MULT, ENEMIES, TOWERS, enemyPaperThreat, paperModel, stratagemBudget, timeToKill, towerCanTarget,
  towerDps, towerEffectiveDps, towerPeakDps, towerTotalCost,
} from './index';

const file = fileURLToPath(new URL('./README.md', import.meta.url));
const check = process.argv.includes('--check');
const lines = readFileSync(file, 'utf8').split('\n');
let stale = 0;

/** Replace the rows of the first table whose header starts with `header`, searching below the line `after`. */
function put(header: string, make: (old: string[]) => string[], after?: string): void {
  let i = after === undefined ? 0 : lines.indexOf(after);
  while (i >= 0 && i < lines.length && !lines[i].startsWith(header)) i++;
  if (i < 0 || i >= lines.length) throw new Error(`table "${after ?? ''} ${header}" not found`);
  let end = i + 2;
  while (lines[end]?.startsWith('|')) end++;
  const old = lines.slice(i + 2, end);
  const rows = make(old);
  for (let r = 0; r < rows.length; r++) if (rows[r] !== old[r]) { stale++; console.log(rows[r]); }
  lines.splice(i + 2, old.length, ...rows);
}

const MARKS = ['I', 'II', 'III'];
put('| Tower | Mk |', (old) => TOWER_KINDS.flatMap((k: TowerKind) => MARKS.map((mark, l) => {
  const lv = TOWERS[k].levels[l];
  const total = towerTotalCost(k, l);
  const dps = Math.round(towerDps(k, l));
  const peak = Math.round(towerPeakDps(k, l));
  const eff = towerEffectiveDps(k, l);
  const role = old.find((o) => o.startsWith(`| ${TOWERS[k].name} | ${mark} |`))?.split('|')[9].trim() ?? '';
  const nums = dps > 0
    ? [peak > dps ? `${dps} (${peak})` : dps, (towerDps(k, l) / total).toFixed(3), Math.round(eff), (eff / total).toFixed(3)]
    : ['—', '—', '—', '—'];
  return `| ${TOWERS[k].name} | ${mark} | ${lv.cost} (${total}) | ${lv.minRange ? `${lv.minRange}–` : ''}${lv.range} | ${nums.join(' | ')} | ${role} |`;
})));

put('| Enemy | hp |', () => ENEMY_KINDS.map((k: EnemyKind) => {
  const e = ENEMIES[k];
  const paper = enemyPaperThreat(k);
  return `| ${e.name} | ${e.hp} | ${e.shield} | ${e.armor} | ${e.speed} | ${e.carry} | ${e.threat} | ${paper.toFixed(1)} | ${(e.threat / paper).toFixed(2)} | ${e.tier} |`;
}));

const SHOOTERS: TowerKind[] = ['sentry', 'scorch', 'lance', 'rail', 'quake', 'mortar', 'javelin', 'arc', 'dronebay'];
function seconds(t: TowerKind, l: number, e: EnemyKind): string {
  if (!towerCanTarget(t, l, ENEMIES[e].flying)) return '—';
  const s = timeToKill(t, l, e);
  if (s > 300) return '>300';
  if (s < 0.05) return '1 hit';
  return s >= 9.95 ? String(Math.round(s)) : s.toFixed(1);
}
for (const [level, title] of [[0, 'Mk I:'], [2, 'Mk III:']] as const) {
  put('| Enemy (hp) |', () => ENEMY_KINDS.map((k: EnemyKind) => {
    const e = ENEMIES[k];
    return `| ${e.name} (${e.hp}${e.shield ? `+${e.shield}s` : ''}) | ${SHOOTERS.map((t) => seconds(t, level, k)).join(' | ')} |`;
  }), title);
}

put('| | enemy hp |', () => DIFFICULTIES.map((k) => {
  const d = DIFFICULTY[k];
  return `| ${d.name} | ${d.enemyHp} | ${d.enemySpeed} | ${d.enemyCount} | ${d.directorBudget} | ${d.bounty} | ${d.startFlux} | ${(d.interest * 100).toFixed(1)}% | ${d.cunning} | ${d.coreDelta > 0 ? '+' : ''}${d.coreDelta} | ×${DIFFICULTY_SCORE_MULT[k]} |`;
}));

const paper = DIFFICULTIES.map((d) => paperModel(d, 20));
put('| Wave | Budget (warden)', () => paper[DIFFICULTIES.indexOf('warden')].map((r, i) =>
  `| ${i + 1} | ${r.budget} | ${stratagemBudget(i, 20, 'warden')} | ${r.hpScale.toFixed(2)} | ${Math.round(r.wealth)} | ${paper.map((p) => p[i].pressure.toFixed(2)).join(' | ')} |`));

console.log(`${stale} rows ${check ? 'out of date' : 'rewritten'}`);
if (check) process.exitCode = stale ? 1 : 0;
else writeFileSync(file, lines.join('\n'));
