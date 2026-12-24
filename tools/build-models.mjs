#!/usr/bin/env node
/**
 * Build every Blender model of the game: assets/blender/{towers,enemies,kit,props,misc}/*.py
 * -> public/models/*.glb + assets/previews/*.png.  Files starting with "_" are skipped (shared helpers).
 *
 *   node tools/build-models.mjs [filter…] [options] [-- <args for the scripts>]
 *
 *   --only <substr>    only scripts whose "category/file.py" path contains substr (repeatable; bare words work too)
 *   --jobs <n>, -j n   Blender processes in parallel (default 4)
 *   --no-render        export GLBs only, skip the contact sheets (much faster)
 *   --timeout <s>      kill a script that runs longer than this (default 1800)
 *   --list             print what would be built and exit
 *   --verbose          stream each script's [lib] log lines
 *   -- …               passed to every script, e.g.  -- --only mk3 --out /tmp/x --samples 24
 *
 * Prints a pass/fail summary (with the tail of the log for failures); exits 1 if anything failed.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const blender = process.env.BLENDER || path.join(root, '.tools/blender/blender');
const CATEGORIES = ['towers', 'enemies', 'kit', 'props', 'misc'];

const opt = { only: [], jobs: 4, timeout: 1800, list: false, verbose: false, pass: [] };
const argv = process.argv.slice(2);
const usage = (msg) => {
  console.error(`${msg}\nusage: node tools/build-models.mjs [--only substr] [--jobs n] [--no-render] [--timeout s] [--list] [--verbose] [-- script args]`);
  process.exit(2);
};
const positive = (flag, v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) usage(`${flag} needs a positive number`);
  return n;
};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--') { opt.pass.push(...argv.slice(i + 1)); break; }
  else if (a === '--only') opt.only.push(argv[++i] ?? usage('--only needs a value'));
  else if (a === '--jobs' || a === '-j') opt.jobs = Math.floor(positive(a, argv[++i])) || 1;
  else if (a === '--timeout') opt.timeout = positive(a, argv[++i]);
  else if (a === '--no-render') opt.pass.push('--no-render');
  else if (a === '--list') opt.list = true;
  else if (a === '--verbose') opt.verbose = true;
  else if (a.startsWith('-')) usage(`unknown option ${a}`);
  else opt.only.push(a);
}

const scripts = [];
for (const cat of CATEGORIES) {
  const dir = path.join(root, 'assets/blender', cat);
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).sort()) {
    if (f.endsWith('.py') && !f.startsWith('_')) scripts.push(`${cat}/${f}`);
  }
}
const queue = scripts.filter((s) => !opt.only.length || opt.only.some((o) => s.includes(o)));
if (opt.list) { console.log(queue.join('\n')); process.exit(0); }
if (!queue.length) { console.error(`no scripts match (${scripts.length} available)`); process.exit(1); }
if (!fs.existsSync(blender)) { console.error(`Blender not found at ${blender} (set BLENDER=…)`); process.exit(1); }

function run(rel) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const args = ['-b', '--python-exit-code', '1', '--python', path.join(root, 'assets/blender', rel)];
    if (opt.pass.length) args.push('--', ...opt.pass);
    const p = spawn(blender, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let tail = '';
    let rest = '';
    let timedOut = false;
    const models = [];
    const warnings = [];
    const onData = (d) => {
      tail = (tail + d).slice(-6000);
      const lines = (rest + d).split('\n');
      rest = lines.pop();
      for (const l of lines) {
        const m = /^\[lib\] finished (\S+): ([\d,]+) tris/.exec(l);
        if (m) models.push(`${m[1]} (${m[2]})`);
        if (/\bWARN\b/.test(l) && !/WARN \(bpy/.test(l)) warnings.push(l.trim());
        if (opt.verbose && l.startsWith('[lib]')) console.log(`  ${rel}  ${l}`);
      }
    };
    p.stdout.setEncoding('utf8').on('data', onData);
    p.stderr.setEncoding('utf8').on('data', onData);
    const timer = setTimeout(() => { timedOut = true; p.kill('SIGKILL'); }, opt.timeout * 1000);
    let settled = false;
    const done = (code, err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // a script that exits 0 without finishing a model is broken, unless a script-level --only filtered everything out
      const empty = code === 0 && !models.length && !opt.pass.includes('--only');
      const why = err ? err.message : timedOut ? `timed out after ${opt.timeout} s` : empty ? 'finished no model (finish() never ran)' : `exit code ${code}`;
      resolve({ rel, ok: code === 0 && !empty, why, tail, models, warnings, secs: (Date.now() - t0) / 1000 });
    };
    p.on('error', (e) => done(1, e));
    p.on('close', (code) => done(code));
  });
}

console.log(`building ${queue.length} script(s), ${Math.min(opt.jobs, queue.length)} in parallel`);
const t0 = Date.now();
const results = [];
const todo = [...queue];
await Promise.all(Array.from({ length: Math.min(opt.jobs, queue.length) }, async () => {
  while (todo.length) {
    const r = await run(todo.shift());
    results.push(r);
    console.log(`[${results.length}/${queue.length}] ${r.ok ? 'PASS' : 'FAIL'}  ${r.rel}  ${r.secs.toFixed(1)} s  ${r.ok ? r.models.join(', ') : r.why}`);
    for (const w of r.warnings) console.log(`        ${w}`);
  }
}));

const failed = results.filter((r) => !r.ok).sort((a, b) => a.rel.localeCompare(b.rel));
for (const r of failed) {
  const log = r.tail.trim().split('\n').slice(-25).join('\n    ');
  console.log(`\n--- ${r.rel}: ${r.why}\n    ${log}`);
}
const nModels = results.reduce((n, r) => n + r.models.length, 0);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed, ${nModels} model(s) in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failed.length ? 1 : 0);
