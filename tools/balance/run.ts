/**
 * Balance harness. See README.md.
 *   npx tsx tools/balance/run.ts --mission sample --diff warden,veteran --skill competent --seeds 4
 */
import { writeFileSync } from 'node:fs';
import { DIFFICULTIES, TOWER_KINDS } from '../../src/core/types';
import type { DifficultyId, EnemyKind, TowerKind } from '../../src/core/types';
import { ENEMIES, MUTATORS_BY_ID, TOWERS } from '../../src/data';
import { BOT_SKILLS } from '../../src/sim/bot';
import type { BotSkill } from '../../src/sim/bot';
import { DIRECTOR_CHOICES, STUDY_MISSIONS, allMissionIds } from './mission';
import type { DirectorChoice } from './mission';
import type { Job, RunRecord } from './play';
import { runJobs } from './pool';

const HELP = `usage: npx tsx tools/balance/run.ts [options]
  --mission a,b    sample | gen:<archetype>[:size[:seed]] | study (17 maps) | c1m1..c5m1 | campaign   (sample)
  --diff a,b       ${DIFFICULTIES.join('|')} | all                                 (all)
  --skill a,b      ${BOT_SKILLS.join('|')} | all                                        (all)
  --pairs          only the pairings that have a target: recruit×novice, warden×competent,
                   veteran×competent, nightmare×expert, nightmare×competent
  --seeds n        seeds 1..n (3)          --seed0 n   first seed (1)
  --waves n        wave count (sample / gen only)
  --director x     mission | script | adaptive | heuristic (default mission: the mission's own mode through the
                   game's planner, LLM off; the others override it)
  --llm            ask the live LLM director as the game does (server on :8787, about 5 s a wave; 2 threads)
  --stand-in       ignore authored files, generate map and waves from the brief
  --tech plausible give campaign missions the perks a player would own by then (none)
  --mutators a,b   mutator ids
  --only a,b       allow only these towers     --ban a,b   remove these towers
  --set path=v,..  what-if data overrides, e.g. TOWERS.rail.levels.0.cost=280,DIFFICULTY.veteran.enemyHp=1.3
  --tune k=v,..    bot profile overrides, e.g. noise=1.5,mazes=0
  --random-kinds   the bot buys random tower kinds at good sites: unbiased tower statistics
  --detail         per-tower and per-enemy tables       --leaks   leaks per wave
  --bosses         how each boss ended: hull at the Hearth and at the exit
  --trace          play-by-play log (first job)         --json [file]   full records
  --threads n`;

function args(argv: string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument "${argv[i]}"\n${HELP}`);
    const [k, v] = argv[i].slice(2).split(/=(.*)/s);
    if (v !== undefined) out.set(k, v);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) out.set(k, argv[++i]);
    else out.set(k, '');
  }
  return out;
}

function list<T extends string>(text: string | undefined, all: readonly T[], what: string, fallback: readonly T[] = all): T[] {
  if (text === undefined) return [...fallback];
  if (text === 'all') return [...all];
  return text.split(',').filter(Boolean).map((t) => {
    if (!(all as readonly string[]).includes(t)) throw new Error(`unknown ${what} "${t}" (${all.join(', ')})`);
    return t as T;
  });
}

const PAIRS: [DifficultyId, BotSkill][] = [
  ['recruit', 'novice'], ['warden', 'competent'], ['veteran', 'competent'], ['nightmare', 'competent'], ['nightmare', 'expert'],
];

const mean = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);

export function table(head: string[], rows: (string | number)[][]): string {
  const all = [head, ...rows.map((r) => r.map(String))];
  const width = head.map((_, c) => Math.max(...all.map((r) => (r[c] ?? '').length)));
  const line = (r: string[]): string => `| ${r.map((v, c) => (c < 1 ? v.padEnd(width[c]) : v.padStart(width[c]))).join(' | ')} |`;
  return [line(all[0]), `|${width.map((w) => '-'.repeat(w + 2)).join('|')}|`, ...all.slice(1).map(line)].join('\n');
}

export function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(it);
  }
  return out;
}

export function summaryTable(records: RunRecord[]): string {
  const rows: (string | number)[][] = [];
  for (const g of groupBy(records, (r) => `${r.mission}|${r.difficulty}|${r.skill}`).values()) {
    const r = g[0];
    rows.push([
      r.mission, r.difficulty, r.skill, `${g.filter((x) => x.victory).length}/${g.length}`,
      `${mean(g.map((x) => x.coresKept)).toFixed(1)}/${r.coresTotal}`, g.map((x) => x.coresKept).join(' '),
      `${mean(g.map((x) => x.wavesCleared)).toFixed(1)}/${r.waveCount}`, Math.round(mean(g.map((x) => x.spent))), Math.round(mean(g.map((x) => x.banked))),
      mean(g.map((x) => x.towers)).toFixed(0), mean(g.map((x) => x.upgrades)).toFixed(0), mean(g.map((x) => x.earlyCalls)).toFixed(0),
      mean(g.map((x) => x.abilities)).toFixed(0), `${(mean(g.map((x) => x.timeSec)) / 60).toFixed(1)}m`,
    ]);
  }
  return table(['mission', 'diff', 'bot', 'wins', 'cores', 'per seed', 'waves', 'spent', 'bank', 'towers', 'upgr', 'early', 'abil', 'time'], rows);
}

/** Bosses: how many died, where, and how much hull they had left. */
export function bossTable(records: RunRecord[]): string {
  const all = records.flatMap((r) => r.bosses.map((b) => ({ ...b, run: `${r.mission} ${r.difficulty} ${r.skill}` })));
  const pct = (v: number[]): string => (v.length ? `${Math.round(100 * mean(v))}%` : '-');
  return table(['run', 'boss', 'sent', 'died on the way in', 'reached', 'died on the way out', 'left with cores', 'hull at Hearth', 'hull at exit', 'exit s'],
    [...groupBy(all, (b) => `${b.run}|${b.kind} w${b.wave + 1}`).values()].map((g) => {
      const reached = g.filter((b) => b.hearthHull !== null);
      const out = g.filter((b) => b.end === 'escaped');
      return [g[0].run, `${ENEMIES[g[0].kind].name} w${g[0].wave + 1}`, g.length, g.filter((b) => b.end === 'killed' && b.hearthHull === null).length, reached.length,
        reached.filter((b) => b.end === 'killed').length, out.filter((b) => b.cores > 0).length, pct(reached.map((b) => b.hearthHull ?? 0)),
        pct(out.map((b) => b.endHull)), mean(out.map((b) => b.exitSec)).toFixed(0)];
    }));
}

/** What planned the waves, mission by mission. */
export function directorLine(records: RunRecord[]): string {
  const by = [...groupBy(records, (r) => r.director)].map(([d, g]) => `${d} (${[...new Set(g.map((r) => r.mission))].join(', ')})`);
  const llm = records.filter((r) => r.llmMisses);
  if (!llm.length) return `${by.join('; ')}; LLM off`;
  const waves = llm.reduce((n, r) => n + Object.values(r.plans).reduce((x, y) => x + (y ?? 0), 0), 0);
  const why = new Map<string, number>();
  for (const m of llm.flatMap((r) => r.llmMisses ?? [])) { const k = m.replace(/^w\d+ /, ''); why.set(k, (why.get(k) ?? 0) + 1); }
  return `${by.join('; ')}; the LLM wrote ${llm.reduce((n, r) => n + (r.plans.llm ?? 0), 0)} of ${waves} waves${why.size ? `, baseline for the rest: ${[...why].map(([k, n]) => `${k} ${n}`).join(', ')}` : ''}`;
}

/** One row per difficulty × bot over all missions. */
export function ladderTable(records: RunRecord[]): string {
  const rows = [...groupBy(records, (r) => `${r.difficulty}|${r.skill}`).values()].map((g) => {
    const kept = g.map((x) => x.coresKept / x.coresTotal);
    const pct = (v: number): string => `${Math.round(100 * v)}%`;
    return [
      g[0].difficulty, g[0].skill, g.length, pct(g.filter((x) => x.victory).length / g.length), pct(mean(kept)), pct(kept.filter((k) => k === 1).length / g.length),
      pct(mean(g.map((x) => x.wavesCleared / x.waveCount))), mean(g.map((x) => x.towers)).toFixed(0), mean(g.map((x) => x.upgrades)).toFixed(0),
    ];
  });
  return table(['diff', 'bot', 'runs', 'wins', 'cores kept', 'flawless', 'waves', 'towers', 'upgrades'], rows);
}

export function towerTable(records: RunRecord[]): string {
  const rows: (string | number)[][] = [];
  const total = { spent: 0, damage: 0, fw: 0 };
  const acc = TOWER_KINDS.map((k) => {
    const a = { k, spent: 0, built: 0, kills: 0, damage: 0, fw: 0 };
    for (const r of records) {
      a.spent += r.spentBy[k] ?? 0;
      a.built += r.builtBy[k] ?? 0;
      a.kills += r.killsBy[k] ?? 0;
      a.damage += r.damageBy[k] ?? 0;
      a.fw += r.fluxWaves[k] ?? 0;
    }
    total.spent += a.spent;
    total.damage += a.damage;
    total.fw += a.fw;
    return a;
  });
  const n = records.length;
  for (const a of acc) {
    if (!a.built) { rows.push([TOWERS[a.k].name, 0, 0, '0%', 0, '0%', '-', '-']); continue; }
    rows.push([
      TOWERS[a.k].name, (a.built / n).toFixed(1), Math.round(a.spent / n), `${((100 * a.spent) / total.spent).toFixed(0)}%`, Math.round(a.kills / n),
      `${((100 * a.damage) / total.damage).toFixed(0)}%`, (a.damage / a.fw).toFixed(2), (a.damage / a.fw / (total.damage / total.fw)).toFixed(2),
    ]);
  }
  return table(['tower', 'built', 'flux', 'flux%', 'kills', 'dmg%', 'dmg/flux/wave', 'vs mean'], rows);
}

export function enemyTable(records: RunRecord[]): string {
  const rows: (string | number)[][] = [];
  for (const k of Object.keys(ENEMIES) as EnemyKind[]) {
    let spawned = 0;
    let reached = 0;
    let stole = 0;
    for (const r of records) {
      const e = r.enemies[k];
      if (!e) continue;
      spawned += e.spawned;
      reached += e.reached;
      stole += e.escapedWithCore;
    }
    if (!spawned) continue;
    const t = ENEMIES[k].threat;
    rows.push([ENEMIES[k].name, t, (spawned / records.length).toFixed(1), `${((100 * reached) / spawned).toFixed(1)}%`, `${((100 * stole) / spawned).toFixed(1)}%`,
      ((1000 * reached) / (spawned * t)).toFixed(2), ((1000 * stole) / (spawned * t)).toFixed(2)]);
  }
  return table(['enemy', 'threat', 'sent/run', 'reached', 'stole', 'reach/1k thr', 'stole/1k thr'], rows);
}

export function leakTable(records: RunRecord[]): string {
  const waves = Math.max(...records.map((r) => r.waveCount));
  const rows = [...groupBy(records, (r) => `${r.mission} ${r.difficulty} ${r.skill}`)].map(([k, g]) => [
    k, ...Array.from({ length: waves }, (_, w) => {
      const at = g.map((r) => r.waves.find((x) => x.wave === w)).filter((x) => x !== undefined);
      return at.length ? `${mean(at.map((x) => x.reached)).toFixed(0)}/${mean(at.map((x) => x.lost)).toFixed(1)}` : '.';
    }),
  ]);
  return table(['reached Hearth / cores lost', ...Array.from({ length: waves }, (_, w) => `w${w + 1}`)], rows);
}

async function main(): Promise<void> {
  const a = args(process.argv.slice(2));
  if (a.has('help')) { console.log(HELP); return; }
  const known = new Set(['mission', 'diff', 'skill', 'pairs', 'seeds', 'seed0', 'waves', 'director', 'llm', 'stand-in', 'tech', 'mutators', 'only', 'ban', 'set', 'tune', 'random-kinds', 'detail', 'leaks', 'bosses', 'trace', 'json', 'threads', 'quiet']);
  for (const k of a.keys()) if (!known.has(k)) throw new Error(`unknown option --${k}\n${HELP}`);
  const missions = (a.get('mission') ?? 'sample').split(',').flatMap((m) => (m === 'campaign' ? allMissionIds() : m === 'study' ? STUDY_MISSIONS : [m]));
  const combos: [DifficultyId, BotSkill][] = a.has('pairs')
    ? PAIRS
    : list(a.get('diff'), DIFFICULTIES, 'difficulty').flatMap((d) => list(a.get('skill'), BOT_SKILLS, 'skill').map((s): [DifficultyId, BotSkill] => [d, s]));
  const seeds = Number(a.get('seeds') ?? 3);
  const seed0 = Number(a.get('seed0') ?? 1);
  if (!(seeds >= 1)) throw new Error('--seeds needs a number');
  const numbers = (key: string): Record<string, number> | undefined => {
    if (!a.get(key)) return undefined;
    return Object.fromEntries(a.get(key)!.split(',').map((p) => {
      const [k, v] = p.split('=');
      if (!v || !Number.isFinite(Number(v))) throw new Error(`--${key} ${p}: expected name=number`);
      return [k, Number(v)];
    }));
  };
  const set = numbers('set');
  const tune = numbers('tune');
  const director = a.get('director') as DirectorChoice | undefined;
  if (director && !DIRECTOR_CHOICES.includes(director)) throw new Error(`unknown director "${director}"`);
  const mutators = a.get('mutators')?.split(',').filter(Boolean);
  for (const m of mutators ?? []) if (!MUTATORS_BY_ID[m]) throw new Error(`unknown mutator "${m}"`);

  const jobs: Job[] = [];
  for (const mission of missions) for (const [difficulty, skill] of combos) for (let i = 0; i < seeds; i++) {
    jobs.push({
      mission, difficulty, skill, seed: seed0 + i, set, tune, randomKinds: a.has('random-kinds'), director, llm: a.has('llm'), mutators, standIn: a.has('stand-in'),
      waves: a.get('waves') ? Number(a.get('waves')) : undefined, tech: a.get('tech') === 'plausible' ? 'plausible' : 'none',
      only: a.has('only') ? list<TowerKind>(a.get('only'), TOWER_KINDS, 'tower') : undefined,
      ban: a.has('ban') ? list<TowerKind>(a.get('ban'), TOWER_KINDS, 'tower') : undefined, trace: a.has('trace') && jobs.length === 0,
    });
  }
  const t0 = Date.now();
  const tty = process.stderr.isTTY && !a.has('quiet');
  const records = await runJobs(jobs, a.get('threads') ? Number(a.get('threads')) : a.has('llm') ? 2 : undefined, (n) => { if (tty) process.stderr.write(`\r${n}/${jobs.length} runs`); });
  if (tty) process.stderr.write('\r');
  if (a.has('trace')) console.log(records[0].trace!.join('\n'), '\n');
  if (a.has('json') && !a.get('json')) { console.log(JSON.stringify(records)); return; }
  if (a.get('json')) writeFileSync(a.get('json')!, JSON.stringify(records));
  console.log(`director: ${directorLine(records)}\n`);
  console.log(summaryTable(records));
  if (missions.length > 1) console.log(`\nall missions\n${ladderTable(records)}`);
  if (a.has('bosses')) console.log(`\n${bossTable(records)}`);
  if (a.has('leaks')) console.log(`\n${leakTable(records)}`);
  if (a.has('detail')) for (const [k, g] of groupBy(records, (r) => `${r.difficulty} ${r.skill}`)) console.log(`\n${k}\n${towerTable(g)}\n\n${enemyTable(g)}`);
  const stuck = records.filter((r) => !r.finished);
  if (stuck.length) console.log(`\n${stuck.length} run(s) hit the 90 minute cap without an outcome`);
  console.log(`\n${records.length} runs in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

if (process.argv[1]?.endsWith('run.ts')) main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
