/**
 * Live harness for src/ai against the real LLM (and TTS), through the real server code and client.
 *
 *   npx tsx tools/ai-probe.ts                         everything, 3 trials per fixture
 *   npx tsx tools/ai-probe.ts director --n 10         one suite: director | advisor | ask | nemesis | atlas | tts
 *   npx tsx tools/ai-probe.ts director --show 1       print plans of the first N trials per fixture (default 1)
 *   --prompt  print the director prompts   --think  let the model reason   --timeout ms   --only fixture
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createGameServer } from '../server/app';
import { loadConfig } from '../server/config';
import { createAiClient } from '../src/ai/client';
import { LlmDirector, TAUNT_MAX_WORDS, buildDirectorPrompt } from '../src/ai/chorus';
import { CONTEXTS } from '../src/ai/fixtures';
import { isObject, wordCount } from '../src/ai/text';
import type { AiClient } from '../src/core/ai';
import type { EnemyKind } from '../src/core/types';
import { describePlan, planCost } from '../src/director';
import { ENEMIES, unitThreat } from '../src/data';

const argv = process.argv.slice(2);
const flag = (name: string): boolean => argv.includes(`--${name}`);
const value = (name: string, fallback: number): number => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? Number(argv[i + 1]) : fallback;
};
const only = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : undefined;
const suites = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--') || ['director', 'advisor', 'ask', 'nemesis', 'atlas', 'tts'].includes(a));
const N = value('n', 3);
const SHOW = value('show', 1);
const wants = (s: string): boolean => suites.length === 0 || suites.includes(s);
const say = (s = ''): void => void process.stdout.write(`${s}\n`);

const percentile = (list: number[], p: number): number => {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.ceil(s.length * p) - 1)] : 0;
};
const latency = (ms: number[]): string => `p50 ${Math.round(percentile(ms, 0.5))} ms, p90 ${Math.round(percentile(ms, 0.9))} ms, max ${Math.round(Math.max(0, ...ms))} ms`;
const rate = (k: number, n: number): string => `${k}/${n} (${Math.round((100 * k) / Math.max(1, n))}%)`;

/** Threat the model asked for, before any repair; for shares, their sum applied to the budget. */
function rawThreat(raw: unknown, budget: number): number {
  if (isObject(raw) && Array.isArray(raw.groups) && raw.groups.some((g) => isObject(g) && g.share !== undefined)) {
    return (budget * raw.groups.reduce((s: number, g: unknown) => s + (isObject(g) ? Number(g.share ?? 0) : 0), 0)) / 100;
  }
  if (!isObject(raw) || !Array.isArray(raw.groups)) return 0;
  return raw.groups.reduce((s: number, g: unknown) => {
    if (!isObject(g) || !Object.hasOwn(ENEMIES, String(g.kind))) return s;
    return s + unitThreat(g.kind as EnemyKind, g.elite === true) * Number(g.count ?? 0);
  }, 0);
}

async function director(ai: AiClient): Promise<void> {
  say('== director');
  const all: number[] = [];
  let ok = 0;
  let clean = 0;
  let rawFit = 0;
  let trials = 0;
  const issues = new Map<string, number>();
  for (const [name, make] of Object.entries(CONTEXTS)) {
    if (only && only !== name) continue;
    if (flag('prompt')) say(buildDirectorPrompt(make()));
    const d = new LlmDirector(ai, { timeoutMs: value('timeout', 15_000), think: flag('think') });
    for (let i = 0; i < N; i++) {
      const ctx = make();
      const plan = await d.plan(ctx);
      const t = d.lastTrace!;
      trials++;
      all.push(t.ms);
      const asked = rawThreat(t.raw, ctx.budget);
      if (t.ok) ok++;
      if (t.ok && !t.issues.length) clean++;
      if (t.ok && asked <= ctx.budget * 1.02 && asked >= ctx.budget * 0.6) rawFit++;
      for (const s of t.issues) {
        const k = s.replace(/\d+/g, 'N');
        issues.set(k, (issues.get(k) ?? 0) + 1);
      }
      const words = wordCount(plan.taunt ?? '');
      if (words > TAUNT_MAX_WORDS) say(`!! taunt of ${words} words`);
      if (i < SHOW) {
        say(`\n-- ${name} #${i + 1} ${t.ok ? 'ok' : `FALLBACK (${t.reason})`} ${t.ms} ms; asked ${Math.round(asked)}, final ${Math.round(planCost(plan).threat)} of ${Math.round(ctx.budget)}`);
        say(describePlan(plan));
        if (t.issues.length) say(`  issues: ${t.issues.join(' | ')}`);
      }
      say(`  taunt [${name}]: ${plan.taunt}`);
    }
  }
  say(`\ndirector: usable ${rate(ok, trials)}; no repair needed ${rate(clean, trials)}; asked for 60-102% of budget ${rate(rawFit, trials)}; ${latency(all)}`);
  for (const [k, n] of [...issues].sort((a, b) => b[1] - a[1]).slice(0, 12)) say(`   ${n}x ${k}`);
}

async function main(): Promise<void> {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'ev-probe-'));
  const cfg = loadConfig();
  const log = console.log;
  console.log = () => undefined; // the server logs every call
  const server = await createGameServer({ ...cfg, server: { host: '127.0.0.1', port: 0 }, dataDir });
  try {
    const ai = createAiClient(`${server.url}/api`);
    say(`status ${JSON.stringify(await ai.status())}`);
    if (wants('director')) await director(ai);
  } finally {
    await server.close();
    rmSync(dataDir, { recursive: true, force: true });
    console.log = log;
  }
}

void main();
