#!/usr/bin/env node
/**
 * Plays the game from the first click to the credits, with a real mouse and keyboard, in Chrome on the real GPU (Edge where there is no
 * Chrome).
 *
 *   npm run e2e                         every journey
 *   npm run e2e first-run services      some of them, by name; "npm run e2e list" names them
 *   npm run e2e first-run clone         with an option: one without a value is a plain word as well
 *
 * Plain words need nothing: every shell and npm pass them on. An option with a value stands after " -- ":
 * npm run e2e all-missions -- --missions c2m3,c5m1. In PowerShell that needs npm.cmd in place of npm (README.md, "For developers").
 * The words are also read with dashes, after " -- ": --clone. tools/args.ts reads the line and says what npm does to it.
 *
 *   list             the names of the journeys
 *   --out <dir>      where screenshots, stores and report.json go (default: <system temp>/ember-vigil-e2e)
 *   no-build         use the build of the last run again
 *   clone            as in a fresh clone: nothing of this computer's config/ai.local.json, environment or voice cache
 *   headed           watch it
 *   --missions c1m1,c4m3   limit the journey "all-missions"
 *   verbose          print console output as it happens
 *   --only a,b       the journeys a and b, as the plain words do. Better not: npm has an option of this name, and where the two
 *                    dashes are lost it keeps "--only a,b" for itself, so that every journey would be played
 *
 * It builds the game into <out>/dist and starts its own game servers on free ports with empty stores, so a real
 * profile is never touched and nothing else has to run. Steps that need a language model are skipped where none is
 * configured. Exit code 1 when a step failed, 2 when the run cannot start. See docs/QA.md.
 */
import os from 'node:os';
import path from 'node:path';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { register } from 'tsx/esm/api';

register(); // the game server is TypeScript
const { Journey, StepFailed, buildGame, launchChrome, modelFault } = await import('./e2e/harness.mjs');
const { JOURNEYS } = await import('./e2e/journeys.mjs');

const { readE2e } = await import('./args.ts');

const asked = readE2e(process.argv.slice(2), Object.keys(JOURNEYS));
if (asked.error) { console.error(`[e2e] ${asked.error}`); process.exit(2); }
if (asked.list) {
  for (const [name, j] of Object.entries(JOURNEYS)) console.log(`${name.padEnd(14)} ${j.about}`);
  process.exit(0);
}
const names = asked.names ?? Object.keys(JOURNEYS);
// Said first, so that a run that was meant to be shorter is seen at once (a "--only" that npm kept for itself leaves no other trace).
if (!asked.names) console.log(`Every journey: ${names.length} of them. For some: npm run e2e ${names[0]} ${names[2]}`);

// A model that is configured wrongly is a fault to mend, not a reason to skip.
const fault = !asked.clone && names.some((n) => JOURNEYS[n].model) ? await modelFault() : null;
if (fault) { console.error(`The language model is not configured rightly: ${fault}. See server/README.md. With the word clone after it (npm run e2e clone) the run goes without it.`); process.exit(2); }

const out = path.resolve(asked.out ?? path.join(os.tmpdir(), 'ember-vigil-e2e'));
const dist = path.join(out, 'dist');
mkdirSync(out, { recursive: true });
const started = Date.now();
if (asked.build || !existsSync(path.join(dist, 'index.html'))) {
  console.log('Building the game');
  await buildGame(dist);
  console.log(`  ${((Date.now() - started) / 1000).toFixed(0)} s`);
}

const report = [];
let told = false;
for (const name of names) {
  // One browser per journey: a crash in one cannot take the next one down.
  const browser = await launchChrome(asked.headed);
  if (browser.channel !== 'chrome' && !told) console.log('Chrome is not installed here: the journeys run in Edge.');
  told = true;
  const j = new Journey(name, { browser, dist, out, verbose: asked.verbose, clone: asked.clone, missions: asked.missions });
  const t0 = Date.now();
  console.log(`\n${name}: ${JOURNEYS[name].about}`);
  let aborted = null;
  try { await JOURNEYS[name].run(j); } catch (e) {
    aborted = e instanceof StepFailed ? `stopped after "${e.message}"` : String(e.stack ?? e);
    if (!(e instanceof StepFailed)) j.steps.push({ n: '!!', name: 'the journey itself', ok: false, error: aborted.slice(0, 600), detail: '', sec: 0 });
    console.log(`       ${aborted}`);
  }
  await j.finish();
  await browser.close().catch(() => undefined);
  report.push({ name, sec: (Date.now() - t0) / 1000, aborted, steps: j.steps, notes: j.notes, problems: j.unexpected() });
  writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 1));
}

console.log('\n──────────────────────────────────────────────');
let failed = 0;
const skipped = [];
for (const r of report) {
  const bad = r.steps.filter((s) => s.ok === false);
  const good = r.steps.filter((s) => s.ok).length;
  const left = r.steps.filter((s) => s.skipped);
  skipped.push(...left.map((s) => ({ journey: r.name, ...s })));
  failed += bad.length + (r.aborted && !bad.length ? 1 : 0);
  console.log(`${bad.length || r.aborted ? 'FAIL' : ' ok '} ${r.name.padEnd(14)} ${String(good).padStart(3)} passed ${String(bad.length).padStart(3)} failed ${String(left.length).padStart(3)} skipped  ${(r.sec / 60).toFixed(1)} min${r.aborted ? '  (did not reach the end)' : ''}`);
  for (const s of bad) console.log(`       ${s.n} ${s.name}: ${s.error}`);
}
if (skipped.length) {
  console.log(`Skipped, neither passed nor failed: ${skipped.length}`);
  for (const why of new Set(skipped.map((s) => s.skipped))) {
    console.log(`  ${why}`);
    for (const s of skipped.filter((k) => k.skipped === why)) console.log(`    ${s.journey} ${s.n} ${s.name}`);
  }
}
console.log(`${((Date.now() - started) / 60000).toFixed(1)} min in all. Screenshots and report.json in ${out}`);
process.exit(failed ? 1 : 0);
