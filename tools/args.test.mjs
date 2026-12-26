/**
 * The command lines of `npm run e2e`, `npm run voices` and `npm run readme`, as they arrive after a shell and npm have had them. There
 * is no PowerShell and no npm 12 in these tests: what they do to a line is stood in for, from what npm 11.21.3 and npm 12.2.3 did with
 * the same lines when this was written (tools/args.ts says what that was).
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { E2E, README, VOICES, readE2e, readOptions, readReadme, readVoices } from './args.ts';
import { JOURNEYS } from './e2e/journeys.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const journeys = Object.keys(JOURNEYS);
let dir;
/** For the tools that are started here: nothing that npm left in the environment of the tests, and a temporary folder of their own. */
let clean;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'ev-args-'));
  clean = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^npm_config_/i.test(name))), TMPDIR: dir, TEMP: dir, TMP: dir, EV_DATA_DIR: path.join(dir, 'data') };
});
afterAll(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));
const NONE = {}; // an environment in which npm kept nothing
const SPEC = { flags: ['clone', 'no-build', 'dry'], values: ['out', 'jobs'] };
/** Sets and maps as lists, so that two readings can be compared. */
const plain = (read) => ('error' in read ? read : { ...read, ...(read.flags ? { flags: [...read.flags].sort(), values: [...read.values].sort() } : {}) });
/** What a reading comes to: "rook" and "--only rook" are the same run. */
const run = (read) => {
  const { words: _words, ...rest } = plain(read);
  return 'error' in rest || !rest.values ? rest : { ...rest, values: rest.values.filter(([name]) => name !== 'only') };
};

describe('the options of a tool', () => {
  it('are read with and without a value, and plain words are kept in their order', () => {
    expect(plain(readOptions([], SPEC, NONE))).toEqual({ flags: [], values: [], words: [] });
    expect(plain(readOptions(['one', '--clone', '--out', 'dir', 'two', '--jobs=3', '--no-build'], SPEC, NONE))).toEqual({ flags: ['clone', 'no-build'], values: [['jobs', '3'], ['out', 'dir']], words: ['one', 'two'] });
    expect(plain(readOptions(['--', '--clone', '--', 'word'], SPEC, NONE))).toEqual({ flags: ['clone'], values: [], words: ['word'] });
    expect(plain(readOptions(['--out=a=b'], SPEC, NONE))).toEqual({ flags: [], values: [['out', 'a=b']], words: [] });
  });

  it('take an option without a value as a plain word too, which no shell and no npm takes away', () => {
    expect(plain(readOptions(['one', 'clone', 'two', 'no-build'], SPEC, NONE))).toEqual({ flags: ['clone', 'no-build'], values: [], words: ['one', 'two'] });
    expect(plain(readOptions(['clone', '--clone', 'clone'], SPEC, NONE))).toEqual({ flags: ['clone'], values: [], words: [] });
    // Only the name itself, as it is written: anything else stays a word, and the tool then says that it does not know it.
    expect(plain(readOptions(['Clone', 'clones', 'nobuild', 'out', 'jobs'], SPEC, NONE))).toEqual({ flags: [], values: [], words: ['Clone', 'clones', 'nobuild', 'out', 'jobs'] });
    // After the note of a line nothing is read, a word no more than an option.
    expect(plain(readOptions(['one', '#', 'as', 'in', 'a', 'fresh', 'clone'], SPEC, NONE))).toEqual({ flags: [], values: [], words: ['one'] });
    // npm 11 kept "--clone" and the word says the same: nothing was lost.
    expect(readOptions(['clone'], SPEC, { npm_config_clone: 'true' }).error).toBeUndefined();
  });

  it('leave out a note that was copied along with the line: the Command Prompt has none, and passes "# ..." on as words', () => {
    expect(plain(readOptions(['--clone', '#', 'as', 'in', 'a', 'fresh', 'clone', '--dry', '--nonsense'], SPEC, NONE))).toEqual({ flags: ['clone'], values: [], words: [] });
    expect(plain(readOptions(['word', '#note', '--dry'], SPEC, NONE))).toEqual({ flags: [], values: [], words: ['word'] });
    expect(readOptions(['--out', '#', 'dir'], SPEC, NONE).error).toBe('"--out" needs a value after it.');
  });

  it('refuse what the tool does not know, and an option without its value: nothing is left out without a word', () => {
    for (const argv of [['--clonee'], ['--Clone'], ['-clone'], ['-c'], ['--clone=yes'], ['--only', 'x'], ['--verbose'], ['--']].slice(0, -1)) {
      expect(readOptions(argv, SPEC, NONE).error, argv.join(' ')).toMatch(/^".+" is not an option here\. There are: --clone, --no-build, --dry, --out, --jobs\.$/);
    }
    for (const argv of [['--out'], ['--out', '--clone'], ['--out='], ['--jobs', '-2'], ['--clone', '--jobs']]) expect(readOptions(argv, SPEC, NONE).error, argv.join(' ')).toMatch(/^"--(out|jobs)" needs a value after it\.$/);
  });

  it('notice an option that npm 11 kept for itself: the tool is then started without it, with the name in its environment', () => {
    // What npm 11.21.3 leaves for "npm run x --clone", "--no-build", "--dry" (which it takes for its own "--dry-run") and "--out dir".
    for (const [env, names] of [[{ npm_config_clone: 'true' }, '"--clone"'], [{ npm_config_build: '' }, '"--no-build"'], [{ npm_config_dry_run: 'true' }, '"--dry"'], [{ npm_config_out: 'true' }, '"--out"'], [{ npm_config_clone: 'true', npm_config_jobs: 'true' }, '"--clone" and "--jobs"']]) {
      const { error } = readOptions(['dir'], SPEC, env);
      expect(error, names).toContain(`npm kept ${names} for itself`);
      expect(error, names).toMatch(/so nothing was done\. Type an option without a value as a plain word, which nothing takes away: "clone" for "--clone"\. One with a value needs " -- " before it, and in PowerShell npm\.cmd in place of npm/);
    }
    // Not when the option arrived as well, and not for what npm has in its environment anyway.
    expect(readOptions(['--clone'], SPEC, { npm_config_clone: 'true' }).error).toBeUndefined();
    expect(readOptions([], SPEC, { npm_config_cache: '/x', npm_config_user_agent: 'npm/11', npm_config_loglevel: 'verbose', npm_config_audit: 'false', npm_command: 'run' }).error).toBeUndefined();
    expect(readOptions([], VOICES, { npm_config_audit: 'false' }).error).toBeUndefined(); // not "--audition"
    // Somebody's own setting of the same name is no lost option: npm leaves "true" for one, whatever followed it.
    expect(readOptions([], VOICES, { npm_config_jobs: 'max', npm_config_server: 'http://x', npm_config_dry_run: 'false' }).error).toBeUndefined();
    expect(readOptions([], SPEC, { npm_config_build: 'true', npm_config_no_build: 'true' }).error).toContain('npm kept "--no-build" for itself');
  });
});

describe('npm run e2e', () => {
  const all = { names: null, list: false, build: true, clone: false, headed: false, verbose: false };
  const e2e = (...argv) => readE2e(argv, journeys, NONE);

  it('plays every journey when none is named', () => {
    expect(e2e()).toEqual(all);
    expect(e2e('--clone', '--no-build')).toEqual({ ...all, clone: true, build: false });
    expect(e2e('clone', 'no-build')).toEqual({ ...all, clone: true, build: false });
  });

  it('takes its options without a value as plain words: "--clone" was refused twice on a Windows PC', () => {
    const want = { ...all, names: ['first-run', 'services'], clone: true };
    expect(e2e('first-run', 'services', 'clone')).toEqual(want);
    expect(e2e('clone', 'first-run', 'services')).toEqual(want);
    expect(e2e('first-run,services', 'clone')).toEqual(want);
    expect(e2e('list')).toEqual({ ...all, list: true });
    expect(e2e('vesta', 'headed', 'verbose', 'no-build')).toEqual({ ...all, names: ['vesta'], headed: true, verbose: true, build: false });
    expect(e2e('all-missions', 'no-build', '--missions', 'c2m3,c5m1')).toEqual({ ...all, names: ['all-missions'], missions: ['c2m3', 'c5m1'], build: false });
    // No journey may have the name of an option, or the word would no longer play it.
    expect(journeys.filter((name) => E2E.flags.includes(name) || E2E.values.includes(name))).toEqual([]);
    // A word that is neither is still refused.
    expect(e2e('first-run', 'clon').error).toMatch(/^no such journey: clon\./);
  });

  it('takes the journeys as plain words, which every shell and npm pass on, with spaces or commas between them', () => {
    expect(e2e('by-hand')).toEqual({ ...all, names: ['by-hand'] });
    expect(e2e('by-hand', 'vesta')).toEqual({ ...all, names: ['by-hand', 'vesta'] });
    expect(e2e('by-hand,vesta')).toEqual({ ...all, names: ['by-hand', 'vesta'] });
    expect(e2e('by-hand,', 'vesta', 'by-hand')).toEqual({ ...all, names: ['by-hand', 'vesta'] });
    expect(e2e('first-run', 'services', '--clone')).toEqual({ ...all, names: ['first-run', 'services'], clone: true });
    expect(e2e('--clone', 'services', '--out', 'x', 'first-run')).toEqual({ ...all, names: ['services', 'first-run'], clone: true, out: 'x' });
  });

  it('still takes them after --only', () => {
    expect(e2e('--only', 'by-hand,vesta')).toEqual({ ...all, names: ['by-hand', 'vesta'] });
    expect(e2e('--only=by-hand')).toEqual({ ...all, names: ['by-hand'] });
    expect(e2e('first-run', '--only', 'vesta')).toEqual({ ...all, names: ['first-run', 'vesta'] });
  });

  it('refuses a journey that does not exist, also among others, and plays nothing then', () => {
    expect(e2e('first-run', 'no-such-journey').error).toBe('no such journey: no-such-journey. "npm run e2e list" names them.');
    expect(e2e('--only', 'first-run,no-such-journey').error).toBe('no such journey: no-such-journey. "npm run e2e list" names them.');
    expect(e2e('First-Run').error).toMatch(/^no such journey: First-Run\./);
    expect(e2e('--list', 'nope').error).toMatch(/^no such journey: nope\./);
  });

  it('reads the missions of "all-missions" as a list, and notices one that a shell split at its comma', () => {
    expect(e2e('all-missions', '--missions', 'c2m3,c5m1', '--no-build')).toEqual({ ...all, names: ['all-missions'], missions: ['c2m3', 'c5m1'], build: false });
    // PowerShell, where npm is a script: "--missions c2m3,c5m1" arrives as "--missions c2m3 c5m1".
    const { error } = e2e('all-missions', '--missions', 'c2m3', 'c5m1', '--no-build');
    expect(error).toMatch(/^no such journey: c5m1\./);
    expect(error).toContain('A list after --missions is written with commas and without spaces');
  });

  it('is refused by the tool itself, before anything is built', () => {
    // Every line here carries --list, so that a tool that has unlearnt to refuse lists the journeys and plays none: this test must
    // never start a run. Should it do so all the same, the run is in the test's own folder and is ended after twenty seconds.
    const run = (argv, env = {}) => spawnSync(process.execPath, [path.join(root, 'tools', 'e2e.mjs'), ...argv, '--list'], { cwd: root, encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL', env: { ...clean, ...env } });
    const none = run(['first-run', 'no-such-journey']);
    expect([none.status, none.stdout]).toEqual([2, '']);
    expect(none.stderr).toContain('[e2e] no such journey: no-such-journey. "npm run e2e list" names them.');
    const wrong = run(['--clonee']);
    expect([wrong.status, wrong.stdout]).toEqual([2, '']);
    expect(wrong.stderr).toContain('"--clonee" is not an option here');
    // What npm 11 does to "npm run e2e --clone" when the two dashes are lost: the tool is started without the option.
    const kept = run([], { npm_config_clone: 'true' });
    expect([kept.status, kept.stdout]).toEqual([2, '']);
    expect(kept.stderr).toContain('npm kept "--clone" for itself');
    const names = run(['--list', '#', 'the', 'names', 'of', 'the', 'journeys', '--nonsense']); // the note of docs/QA.md, as the Command Prompt passes it on
    expect(names.status, names.stderr).toBe(0);
    expect(names.stdout.split(/\r?\n/).filter(Boolean).map((l) => l.split(/\s+/)[0])).toEqual(journeys);
    // The words alone, as "npm run e2e first-run services clone list" hands them on.
    const words = spawnSync(process.execPath, [path.join(root, 'tools', 'e2e.mjs'), 'first-run', 'services', 'clone', 'list'], { cwd: root, encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL', env: clean });
    expect(words.status, words.stderr).toBe(0);
    expect(words.stdout.split(/\r?\n/).filter(Boolean).map((l) => l.split(/\s+/)[0])).toEqual(journeys);
  });
});

describe('npm run voices', () => {
  const voices = (...argv) => plain(readVoices(argv, NONE));

  it('bakes the whole script when nothing is named, and one speaker, mission or group when it is named as a plain word', () => {
    expect(voices()).toEqual({ flags: [], values: [], words: [] });
    expect(voices('rook')).toEqual({ flags: [], values: [], words: ['rook'], only: 'rook' });
    expect(voices('Vesta', '--audition', '--voices', 'a,b')).toEqual({ flags: ['audition'], values: [['voices', 'a,b']], words: ['Vesta'], only: 'vesta' });
    expect(voices('--only', 'c2m1', '--check')).toMatchObject({ only: 'c2m1', flags: ['check'] });
  });

  it('takes its options without a value as plain words, and none of them is the name of something to bake', () => {
    expect(voices('check')).toEqual({ flags: ['check'], values: [], words: [] });
    expect(voices('rook', 'check')).toEqual({ flags: ['check'], values: [], words: ['rook'], only: 'rook' });
    expect(voices('dry', 'Vesta')).toEqual({ flags: ['dry'], values: [], words: ['Vesta'], only: 'vesta' });
    expect(voices('vesta', 'audition', '--voices', 'a,b')).toEqual({ flags: ['audition'], values: [['voices', 'a,b']], words: ['vesta'], only: 'vesta' });
    // What a name can be, by the tool's own words when nothing matches: a speaker, a mission, or one of three groups.
    const source = readFileSync(path.join(root, 'tools', 'voices.ts'), 'utf8');
    const speakers = /const SPEAKERS: readonly Speaker\[\] = \[([^\]]+)\]/.exec(source)[1].split(',').map((n) => n.trim().replaceAll("'", ''));
    expect(speakers).toContain('rook');
    expect([...speakers, 'barks', 'taunts', 'advisor'].filter((name) => VOICES.flags.includes(name) || VOICES.values.includes(name))).toEqual([]);
  });

  it('refuses two names, which is also what a list looks like that a shell split at its comma', () => {
    expect(voices('rook', 'vesta').error).toMatch(/^One name at a time, and "rook" and "vesta" are 2\./);
    expect(voices('rook', '--only', 'vesta').error).toMatch(/^One name at a time/);
    // PowerShell, where npm is a script: "--voices a,b" arrives as "--voices a b".
    expect(voices('vesta', '--audition', '--voices', 'a', 'b').error).toContain('A list after --voices is written with commas and without spaces');
  });

  it('refuses a number that is none, and an option it does not know', () => {
    expect(voices('--retake', 'six').error).toBe('"--retake" needs a number after it, not "six".');
    expect(voices('--jobs', '2x').error).toBe('"--jobs" needs a number after it, not "2x".');
    expect(voices('--retake', '6', '--jobs', '2', '--worst', '30', '--server', 'http://127.0.0.1:8790')).toMatchObject({ values: [['jobs', '2'], ['retake', '6'], ['server', 'http://127.0.0.1:8790'], ['worst', '30']] });
    expect(voices('--dry-run').error).toMatch(/^"--dry-run" is not an option here/);
  });

  it('is refused by the tool itself, before a line is spoken', () => {
    // With --dry, which touches nothing, and a game server at an address where there is none: this test must never bake a line.
    const run = spawnSync(process.execPath, ['--import', 'tsx', path.join(root, 'tools', 'voices.ts'), 'rook', 'vesta', '--dry', '--server', 'http://127.0.0.1:9'], { cwd: root, encoding: 'utf8', timeout: 20_000, killSignal: 'SIGKILL', env: clean });
    expect([run.status, run.stdout]).toEqual([2, '']);
    expect(run.stderr).toContain('[voices] One name at a time');
  });
});

describe('npm run readme', () => {
  it('writes the tables, or only compares them, and nothing else', () => {
    expect(readReadme([], NONE)).toEqual({ check: false });
    expect(readReadme(['--check'], NONE)).toEqual({ check: true });
    expect(readReadme(['--check', '#', 'change', 'nothing'], NONE)).toEqual({ check: true });
    expect(readReadme(['--chek'], NONE).error).toMatch(/^"--chek" is not an option here/);
    expect(readReadme(['check'], NONE)).toEqual({ check: true });
    expect(readReadme(['check', '#', 'change', 'nothing'], NONE)).toEqual({ check: true });
    expect(readReadme(['chek'], NONE).error).toBe('"chek" is not something npm run readme knows. Use: npm run readme (write the tables), npm run readme check (only compare them).');
    // "npm run readme --check" through npm 11 without the two dashes: asked to compare, it would have written.
    expect(readReadme([], { npm_config_check: 'true' }).error).toContain('npm kept "--check" for itself');
  });
});

describe('the lines of the documents', () => {
  const READ = { e2e: (argv, env) => readE2e(argv, journeys, env), voices: readVoices, readme: readReadme };
  const SPECS = { e2e: E2E, voices: VOICES, readme: README };
  /** The pages a player or a developer on Windows is sent to, and the tools' own first lines. */
  const pages = ['README.md', 'server/README.md', ...readdirSync(path.join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`), 'tools/e2e.mjs', 'tools/voices.ts', 'tools/readme.ts'];
  const LINE = /npm(?:\.cmd)? run (e2e|voices|readme)\b[^`"\n]*/g;
  /** Every line that is written to be typed: at the start of a line in a block, between backticks in a sentence, or in a tool's own notes. */
  const lines = pages.flatMap((page) => readFileSync(path.join(root, page), 'utf8').split(/\r?\n/).flatMap((text, i) => {
    // In a tool's own notes the line ends where its explanation begins, after two spaces or more.
    const typed = /^npm(\.cmd)? run /.test(text) ? [text] : /^ \*   npm run /.test(text) ? [text.slice(5).split(/\s{2,}/)[0]] : [...text.matchAll(/`(npm(?:\.cmd)? run [^`]+)`/g)].map((m) => m[1]);
    return typed.filter((t) => t.match(LINE)).map((line) => ({ at: `${page}:${i + 1}`, line: line.trim(), tool: /run (\w+)/.exec(line)[1] }));
  }));

  const words = (line) => line.split(/\s+/).slice(3); // after "npm run e2e"
  const withoutDashes = (tokens) => { const at = tokens.indexOf('--'); return at < 0 ? tokens : [...tokens.slice(0, at), ...tokens.slice(at + 1)]; };
  const withoutNote = (tokens) => { const at = tokens.findIndex((t) => t.startsWith('#')); return at < 0 ? tokens : tokens.slice(0, at); };
  /** bash, and PowerShell with npm.cmd: the note is cut off, npm takes the two dashes and passes the rest on. */
  const meant = (line) => withoutDashes(withoutNote(words(line)));
  /** The Command Prompt: the same, but it has no notes and passes one on as words. */
  const inCmd = (line) => withoutDashes(words(line));
  /** What npm has itself among the names that the tools use, with or without a value (npm 11.21.3 and 12.2.3: `only`, `dev`, and `verbose` for its log). */
  const NPM_OWN = { only: true, dev: false, verbose: false };
  /**
   * PowerShell where `npm` is a script that does not hand the two dashes on: they are gone, and `a,b` arrives as `a b`. npm then reads
   * the options as its own. Gives what the tool is started with, or null where npm stops.
   */
  const lost = (line, npm) => {
    const tokens = withoutDashes(withoutNote(words(line))).flatMap((t) => t.split(','));
    const argv = [];
    const env = {};
    for (let i = 0; i < tokens.length; i++) {
      const name = tokens[i].startsWith('--') ? tokens[i].slice(2) : null;
      if (name === null) argv.push(tokens[i]);
      else if (name in NPM_OWN) i += NPM_OWN[name] && tokens[i + 1] !== undefined && !tokens[i + 1].startsWith('-') ? 1 : 0; // kept, with its value, and no trace of it
      else if (npm === 12) return null; // "Unknown cli flag", or "Invalid abbreviated flag" for --dry
      else env[`npm_config_${name === 'dry' ? 'dry_run' : name.replace(/^no-/, '').replaceAll('-', '_')}`] = name.startsWith('no-') ? '' : 'true';
    }
    return { argv, env };
  };
  /** Does the line do something else than it says when its dashes are lost? Null when it does not: npm stops, the tool refuses, or it is the same run. */
  const otherRun = (line, tool, npm) => {
    const got = lost(line, npm);
    if (got === null) return null;
    const read = run(READ[tool](got.argv, got.env));
    const want = run(READ[tool](meant(line), NONE));
    return 'error' in read || JSON.stringify(read) === JSON.stringify(want) ? null : { read, want };
  };

  it('are found', () => {
    expect(lines.length).toBeGreaterThan(25);
    for (const tool of Object.keys(READ)) expect(lines.filter((l) => l.tool === tool).length, tool).toBeGreaterThan(3);
    for (const page of ['README.md', 'docs/QA.md', 'docs/VOICES.md', 'tools/e2e.mjs', 'tools/voices.ts']) expect(lines.some((l) => l.at.startsWith(`${page}:`)), page).toBe(true);
  });

  it('are understood by the tools as they are written, in bash and with the note that the Command Prompt passes on', () => {
    for (const { at, line, tool } of lines) {
      const want = run(READ[tool](meant(line), NONE));
      expect(want.error, `${at}: ${line}`).toBeUndefined();
      expect(run(READ[tool](inCmd(line), NONE)), `${at}: ${line}`).toEqual(want);
      // Every option of a line is one the tool has.
      for (const t of meant(line).filter((w) => w.startsWith('--'))) expect([...SPECS[tool].flags, ...SPECS[tool].values], `${at}: ${line}`).toContain(t.slice(2).split('=')[0]);
    }
  });

  it('never start another run than they say where PowerShell loses the two dashes: npm 12 stops, or the tool refuses, or it is the same run', () => {
    for (const npm of [11, 12]) expect(lines.map(({ at, line, tool }) => ({ at, line, npm, other: otherRun(line, tool, npm) })).filter((l) => l.other !== null)).toEqual([]);
  });

  it('and the rule sees what it is there for', () => {
    // As the documents had them: npm keeps "--only" for itself, and the tool is started for everything.
    expect(otherRun('npm run e2e -- --only by-hand', 'e2e', 12)).toEqual({ read: expect.objectContaining({ names: null }), want: expect.objectContaining({ names: ['by-hand'] }) });
    expect(otherRun('npm run e2e -- --only by-hand', 'e2e', 11)).not.toBeNull();
    expect(otherRun('npm run voices -- --only rook       # a speaker', 'voices', 12)).toEqual({ read: expect.not.objectContaining({ only: 'rook' }), want: expect.objectContaining({ only: 'rook' }) });
    expect(otherRun('npm run e2e -- --verbose', 'e2e', 12)).not.toBeNull();
    // The same wishes as they are written now.
    for (const npm of [11, 12]) {
      expect(otherRun('npm run e2e by-hand', 'e2e', npm)).toBeNull();
      expect(otherRun('npm run voices rook       # a speaker', 'voices', npm)).toBeNull();
      expect(otherRun('npm run e2e all-missions -- --missions c2m3,c5m1 --no-build', 'e2e', npm)).toBeNull();
      expect(otherRun('npm run readme -- --check', 'readme', npm)).toBeNull();
      expect(otherRun('npm run voices -- --dry', 'voices', npm)).toBeNull();
      // Options as words: the same run whatever happens to dashes, because there are none.
      for (const [line, tool] of [['npm run e2e first-run services clone', 'e2e'], ['npm run e2e list                      # the names of the journeys', 'e2e'], ['npm run readme check', 'readme'], ['npm run voices rook check', 'voices']]) {
        expect(otherRun(line, tool, npm), line).toBeNull();
        expect(lost(line, npm), line).toEqual({ argv: meant(line), env: {} });
      }
    }
    expect(run(READ.e2e(meant('npm run e2e first-run services clone'), NONE))).toEqual(run(READ.e2e(meant('npm run e2e first-run services -- --clone'), NONE)));
    expect(run(READ.readme(meant('npm run readme check'), NONE))).toEqual(run(READ.readme(meant('npm run readme -- --check'), NONE)));
    // Without the tools' own look at what npm kept, npm 11 would start them without their options.
    expect(lost('npm run readme -- --check', 11)).toEqual({ argv: [], env: { npm_config_check: 'true' } });
    expect(lost('npm run e2e first-run -- --clone --no-build', 11)).toEqual({ argv: ['first-run'], env: { npm_config_clone: 'true', npm_config_build: '' } });
    expect(lost('npm run voices -- --dry', 11)).toEqual({ argv: [], env: { npm_config_dry_run: 'true' } });
    expect(lost('npm run voices -- --dry', 12)).toBeNull();
  });
});
