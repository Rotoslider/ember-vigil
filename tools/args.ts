/**
 * What the tools behind `npm run e2e`, `npm run voices` and `npm run readme` were given on their command lines.
 *
 * Between the person and the tool stand a shell and npm, and both may take something away. PowerShell, where `npm` is a script, can
 * lose the " -- " and split `a,b` in two. npm then reads the options that follow as its own:
 *
 * - one that it does not know stops npm 12 ("Unknown cli flag"), which is safe;
 * - npm 11 and older warn, start the tool without the option and leave `npm_config_<name>` in its environment. `readOptions` finds
 *   that and refuses, so that `npm run readme --check` does not rewrite the tables it was asked to compare;
 * - one that npm has itself (`--only`, `--verbose`, `--dev`) is kept by every version without a trace, and the tool starts without
 *   it. Nothing here can see that. So what narrows a run down is a plain word, which every shell and npm pass on:
 *   `npm run e2e by-hand`, `npm run voices rook`. `--only` is still read, for those who have it in their fingers.
 *
 * An option without a value can be typed as a plain word too: `npm run e2e first-run clone` is `npm run e2e first-run -- --clone`.
 * On the owner's Windows PC (PowerShell, npm 12.2.3) `--clone` was refused a second time after the first repair ("Unknown cli
 * flag"), so the documents now have the words. Only an option with a value still needs the dashes.
 *
 * A word that the tool does not know is refused: nothing is left out without a word, and a list that was split shows up.
 */
export interface Spec {
  /** Options without a value: `--clone`, or the plain word `clone`. Nothing else that the tool is told by a word may have such a name. */
  flags: readonly string[];
  /** Options with one: `--out dir` or `--out=dir`. */
  values: readonly string[];
}
export interface Read {
  flags: ReadonlySet<string>;
  values: ReadonlyMap<string, string>;
  /** What was typed without dashes, in its order, without the words that are options. */
  words: readonly string[];
}
export interface Refused { error: string }

export const HOW = 'Type an option without a value as a plain word, which nothing takes away: "clone" for "--clone". One with a value needs " -- " before it, and in PowerShell npm.cmd in place of npm (README, "For developers").';

/**
 * How npm, up to version 11, leaves an option that it kept for itself in the environment of the tool: `--clone` as
 * `npm_config_clone=true` (also when a value followed, which npm then takes for a word), `--no-build` as an empty `npm_config_build`,
 * `--dry` as its own `--dry-run`. Only these values count: `npm_config_jobs=max` is somebody's own setting, not a lost `--jobs`.
 */
const keptAs = (name: string): [string, string][] => {
  const key = name.replaceAll('-', '_');
  return [[`npm_config_${key}`, 'true'], ...(key.startsWith('no_') ? [[`npm_config_${key.slice(3)}`, ''] as [string, string]] : []), ...(name === 'dry' ? [['npm_config_dry_run', 'true'] as [string, string]] : [])];
};

export function readOptions(argv: readonly string[], spec: Spec, env: Record<string, string | undefined> = process.env): Read | Refused {
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const words: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    // A note copied along with the line ("npm run e2e -- --clone   # as in a fresh clone"). bash and PowerShell cut it off; the Command
    // Prompt has no notes and passes it on as words.
    if (a.startsWith('#')) break;
    if (a === '--') continue; // left over where the separator had to be typed twice
    if (!a.startsWith('-')) {
      // "clone" for "--clone": a plain word reaches the tool through every shell and npm, the dashes do not.
      if (spec.flags.includes(a)) flags.add(a);
      else words.push(a);
      continue;
    }
    const [name, given] = a.startsWith('--') ? a.slice(2).split(/=(.*)/s) : [''];
    if (spec.flags.includes(name) && given === undefined) flags.add(name);
    else if (spec.values.includes(name)) {
      const value = given ?? argv[i + 1];
      if (value === undefined || value === '' || value.startsWith('-') || value.startsWith('#')) return { error: `"--${name}" needs a value after it.` };
      if (given === undefined) i++;
      values.set(name, value);
    } else return { error: `"${a}" is not an option here. There are: ${[...spec.flags, ...spec.values].map((n) => `--${n}`).join(', ')}.` };
  }
  const kept = [...spec.flags, ...spec.values].filter((n) => !flags.has(n) && !values.has(n) && keptAs(n).some(([k, v]) => env[k] === v));
  if (kept.length) return { error: `npm kept ${kept.map((n) => `"--${n}"`).join(' and ')} for itself and did not pass ${kept.length > 1 ? 'them' : 'it'} on, so nothing was done. ${HOW}` };
  return { flags, values, words };
}

/** A list as it is typed: `a,b`, or `a b` where a shell took the comma away. */
const listOf = (parts: readonly string[]): string[] => [...new Set(parts.flatMap((p) => p.split(',')).map((p) => p.trim()).filter(Boolean))];

// ─────────────────────────────────────────────────────────────── npm run e2e
export const E2E: Spec = { flags: ['list', 'no-build', 'clone', 'headed', 'verbose'], values: ['only', 'out', 'missions'] };
export interface E2eRun {
  /** The journeys to play, in the order they were named; null: all of them. */
  names: string[] | null;
  list: boolean;
  build: boolean;
  clone: boolean;
  headed: boolean;
  verbose: boolean;
  out?: string;
  missions?: string[];
}

/** `npm run e2e first-run services clone`: journeys as plain words (or after `--only`, with commas), options as plain words or after " -- ". */
export function readE2e(argv: readonly string[], journeys: readonly string[], env?: Record<string, string | undefined>): E2eRun | Refused {
  const read = readOptions(argv, E2E, env);
  if ('error' in read) return read;
  const names = listOf([...read.words, read.values.get('only') ?? '']);
  const unknown = names.filter((n) => !journeys.includes(n));
  if (unknown.length) {
    // "--missions c2m3 c5m1": a shell that splits a list leaves its second half as a word of its own.
    const split = read.values.has('missions') ? ' A list after --missions is written with commas and without spaces; PowerShell splits it unless npm.cmd is typed in place of npm.' : '';
    return { error: `no such journey: ${unknown.join(', ')}. "npm run e2e list" names them.${split}` };
  }
  const missions = read.values.get('missions');
  return {
    names: names.length ? names : null,
    list: read.flags.has('list'),
    build: !read.flags.has('no-build'),
    clone: read.flags.has('clone'),
    headed: read.flags.has('headed'),
    verbose: read.flags.has('verbose'),
    ...(read.values.has('out') ? { out: read.values.get('out') } : {}),
    ...(missions === undefined ? {} : { missions: listOf([missions]) }),
  };
}

// ─────────────────────────────────────────────────────────────── npm run voices
export const VOICES: Spec = { flags: ['check', 'dry', 'audition', 'paid', 'recheck'], values: ['retake', 'only', 'voices', 'server', 'jobs', 'worst'] };
const NUMBERS = ['retake', 'jobs', 'worst'] as const;
export interface VoicesRun extends Read {
  /** One speaker, one mission or one group of lines; undefined: the whole script. */
  only?: string;
}

/** `npm run voices rook check`: what narrows the script down as a plain word (or after `--only`), options as plain words or after " -- ". */
export function readVoices(argv: readonly string[], env?: Record<string, string | undefined>): VoicesRun | Refused {
  const read = readOptions(argv, VOICES, env);
  if ('error' in read) return read;
  const named = [...read.words, ...(read.values.has('only') ? [read.values.get('only')!] : [])];
  // "--voices a b": the second half of a list that a shell split would otherwise pass for a speaker.
  if (named.length > 1) return { error: `One name at a time, and "${named.join('" and "')}" are ${named.length}. A list after --voices is written with commas and without spaces; PowerShell splits it unless npm.cmd is typed in place of npm.` };
  for (const n of NUMBERS) {
    const v = read.values.get(n);
    if (v !== undefined && !/^\d+$/.test(v)) return { error: `"--${n}" needs a number after it, not "${v}".` };
  }
  return { ...read, ...(named.length ? { only: named[0].toLowerCase() } : {}) };
}

// ─────────────────────────────────────────────────────────────── npm run readme
export const README: Spec = { flags: ['check'], values: [] };

/** `npm run readme` writes the tables, `npm run readme check` (or `-- --check`) only compares them. */
export function readReadme(argv: readonly string[], env?: Record<string, string | undefined>): { check: boolean } | Refused {
  const read = readOptions(argv, README, env);
  if ('error' in read) return read;
  if (read.words.length) return { error: `"${read.words[0]}" is not something npm run readme knows. Use: npm run readme (write the tables), npm run readme check (only compare them).` };
  return { check: read.flags.has('check') };
}
