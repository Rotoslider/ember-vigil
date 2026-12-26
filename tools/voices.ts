/**
 * Bakes the script: asks the game server for every scripted line exactly as the game does, so the
 * game later gets cache hits, and checks each clip by ear of machine (speech-to-text and levels).
 *
 *   npm run voices                      bake what is missing
 *   npm run voices rook                 ...of one speaker, one mission (c2m1), or one of barks, taunts, advisor
 *   npm run voices check                ...then transcribe every clip and list the worst lines
 *   npm run voices -- --retake 6        ...and try up to 6 other readings of each imperfect line; better ones go to
 *                                       config/voice-takes.json (restart the game server afterwards)
 *   npm run voices dry                  list the script, touch nothing
 *   npm run voices -- --audition --voices a,b   casting: these voices, after the current one, on the same lines
 *   npm run voices vesta -- --audition --voices a,b   the same for one character
 *   npm run voices -- --server http://127.0.0.1:8790 --jobs 2 --worst 30
 *   npm run voices paid                 needed when the voices come from an online provider: the script is about 82,000 letters
 *
 * The voices are the ones chosen on the AI services screen. --retake and --audition work with the bridge only.
 * Clips and reports stay under data/ (git-ignored). See docs/VOICES.md.
 * In PowerShell: npm.cmd in place of npm for the lines with " -- " (see "For developers" in README.md). The name and an option
 * without a value need nothing, which is why they are plain words; "--check" after " -- " is still read. So is "--only rook", but npm
 * has an option of that name and keeps it where the two dashes are lost, and then the whole script would be baked (tools/args.ts).
 */
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadConfig, PROJECT_ROOT, type TtsEngine } from '../server/config';
import { isProgram } from '../server/files';
import { reachOf } from '../server/net';
import { readSaved, resolveSetup } from '../server/setup';
import { castingOf, utterance, type Utterance } from '../server/speech';
import { engineText, takeKey, ttsCacheKey } from '../server/text';
import { BARK_SPEAKERS, BARKS, MISSION_SCRIPTS } from '../src/content';
import type { BarkSituation } from '../src/content';
import type { DialogueLine, Speaker, WavePlan } from '../src/core/types';
import { TAUNTS } from '../src/director/taunts';
import { readVoices } from './args';
import { joinWav, measure, readWav, wordErrors, type Clip, type ClipStats } from './voiceCheck';

const SPEAKERS: readonly Speaker[] = ['vesta', 'rook', 'atlas', 'cantor', 'system'];
/** Fixed sentences of src/ai/advisor.ts that hold no names or numbers. */
const ADVISOR_LINES: readonly DialogueLine[] = [
  { speaker: 'vesta', text: 'I did not catch that, Warden. Say it again?' },
  { speaker: 'vesta', text: 'I have nothing on the next group yet.' },
  { speaker: 'vesta', text: 'I have nothing on the next group, Warden. Assume the worst and build for it.' },
  { speaker: 'rook', text: 'Spend a little, save a little. That is all I have without looking at the drawings.', cue: 'dry' },
];

export interface ScriptLine extends DialogueLine {
  /** Mission id, 'barks', 'taunts' or 'advisor'. */
  group: string;
  where: string;
}

/** Every line the game can ask speech for that is known in advance, once per distinct request. */
export async function collectScript(): Promise<ScriptLine[]> {
  const out = new Map<string, ScriptLine>();
  const add = (group: string, where: string, l: DialogueLine): void => {
    const key = `${l.speaker}|${l.cue ?? ''}|${l.text}`;
    if (!out.has(key)) out.set(key, { speaker: l.speaker, text: l.text, ...(l.cue ? { cue: l.cue } : {}), group, where });
  };
  for (const m of MISSION_SCRIPTS) {
    m.briefing.forEach((l, i) => add(m.id, `briefing ${i + 1}`, l));
    for (const b of m.dialogue) {
      const t = Object.values(b.trigger).join(' ');
      for (const l of b.lines) add(m.id, t, l);
    }
    m.debriefWin.forEach((l, i) => add(m.id, `win ${i + 1}`, l));
    m.debriefLoss.forEach((l, i) => add(m.id, `loss ${i + 1}`, l));
  }
  // Taunts are sent without a cue (src/game/comms/director.ts).
  const authored = path.join(PROJECT_ROOT, 'src/content/missions/authored');
  for (const file of (await readdir(authored)).filter((f) => f.endsWith('.ts')).sort()) {
    const { waves = [] } = (await import(pathToFileURL(path.join(authored, file)).href)) as { waves?: WavePlan[] };
    for (const w of waves) if (w.taunt) add(file.slice(0, -3), `taunt, wave ${w.index + 1}`, { speaker: 'cantor', text: w.taunt });
  }
  for (const [situation, pools] of Object.entries(BARKS) as [BarkSituation, (typeof BARKS)[BarkSituation]][]) {
    for (const s of BARK_SPEAKERS) for (const l of pools[s] ?? []) add('barks', situation, l);
  }
  for (const [key, pool] of Object.entries(TAUNTS)) for (const text of pool) add('taunts', key, { speaker: 'cantor', text });
  for (const l of ADVISOR_LINES) add('advisor', 'fixed reply', l);
  return [...out.values()];
}

// ------------------------------------------------------------------------------------ report on disk

interface Verdict extends ClipStats {
  speaker: Speaker;
  text: string;
  heard: string;
  /** Word error rate against the script. */
  wer: number;
  problems: string[];
  takes: number;
}

const cfg = loadConfig();
/** As the server resolves it: the files, the AI services screen, the environment. */
const setup = resolveSetup(cfg, readSaved(cfg.dataDir)).tts;
const casting = castingOf(cfg, setup);
const bridged = setup.preset.kind === 'choom';
const CLIPS = path.join(cfg.dataDir, 'cache', 'tts');
const REPORT = path.join(cfg.dataDir, 'voices', 'report.json');
const clipFile = (key: string): string => path.join(CLIPS, `${key}.wav`);

const TAKES = path.join(PROJECT_ROOT, 'config', 'voice-takes.json');

const castOf = (l: DialogueLine): Utterance => {
  const c = utterance(casting, l.speaker, l.text, l.cue);
  if (!c) throw new Error(`no voice is configured for ${l.speaker}`);
  return c;
};
const keyOf = (l: DialogueLine): string => castOf(l).key;

async function loadReport(): Promise<Map<string, Verdict>> {
  try {
    return new Map(Object.entries(JSON.parse(await readFile(REPORT, 'utf8')) as Record<string, Verdict>));
  } catch {
    return new Map();
  }
}

async function saveReport(r: Map<string, Verdict>): Promise<void> {
  await mkdir(path.dirname(REPORT), { recursive: true });
  await writeFile(REPORT, JSON.stringify(Object.fromEntries(r), null, 1));
}

// ------------------------------------------------------------------------------------ talking to the server

interface Take { audio: Buffer; cache: 'hit' | 'miss'; engine: string; key: string }

async function speak(server: string, l: DialogueLine): Promise<Take> {
  // The body the game sends (src/ai/client.ts); `background` lets a running game go first, but is declined when lines are not prepared ahead.
  const res = await fetch(`${server}/api/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: l.text, speaker: l.speaker, cue: l.cue, background: setup.prepareAhead }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 120)}`);
  return {
    audio: Buffer.from(await res.arrayBuffer()), cache: res.headers.get('x-cache') === 'hit' ? 'hit' : 'miss',
    engine: res.headers.get('x-tts-engine') ?? '?', key: res.headers.get('x-tts-key') ?? keyOf(l),
  };
}

const wantsExpressive = (l: DialogueLine): boolean => castOf(l).engine === 'expressive';
const PLAIN_ENGINE = /chatterbox|fatterbox|fallback|plain/i;
/** After a slow answer the bridge speaks with its plain engine for about a minute. */
const REST_MS = 65_000;
let restUntil = 0;

/** speak(), but patient: waits out the bridge's rest until the line gets its expressive take. */
async function speakWell(server: string, l: DialogueLine): Promise<Take> {
  for (let attempt = 0; ; attempt++) {
    const wait = restUntil - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    const t = await speak(server, l);
    if (t.engine !== 'plain' || !wantsExpressive(l) || attempt >= 3) return t;
    restUntil = Math.max(restUntil, Date.now() + REST_MS);
  }
}

/** Straight to the bridge, for inputs and voices the server would not use. Null when it only offers its plain engine. */
async function bridge(engine: TtsEngine, voice: string, input: string): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = restUntil - Date.now();
    if (engine === 'expressive' && wait > 0) await new Promise((r) => setTimeout(r, wait));
    const res = await fetch(casting.bridge.baseUrl + (engine === 'expressive' ? casting.bridge.expressivePath : casting.bridge.plainPath), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input, voice }), signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`${voice}: ${res.status} ${(await res.text()).slice(0, 120)}`);
    const wav = Buffer.from(await res.arrayBuffer());
    if (engine === 'plain' || !PLAIN_ENGINE.test(res.headers.get('x-tts-engine') ?? '')) return wav;
    restUntil = Math.max(restUntil, Date.now() + REST_MS);
  }
  return null;
}

/** Cues close to the scripted one: the same intent, another reading. */
const NEAR_CUES: Record<string, readonly string[]> = {
  quiet: ['soft', 'calm'], grave: ['serious', 'solemn'], warm: ['gentle', 'kind'], dry: ['deadpan', 'flat'], urgent: ['alert', 'tense'], amused: ['playful', 'wry'],
  curious: ['intrigued', 'thoughtful'],
};
/** Other inputs that say the same words. The engine is deterministic, so only a different input gives a different take. */
function readings(l: DialogueLine): string[] {
  const { input } = castOf(l);
  const near = l.cue ? NEAR_CUES[l.cue] ?? [] : ['calm', 'clear'];
  const body = l.text.replace(/\s+/g, ' ').trim();
  const cue = l.cue ? `[${l.cue}] ` : '';
  return [...new Set([
    ...near.map((c) => `[${c}] ${body}`), `${cue}${body.replace(/, /g, ' ')}`, `${cue}${body.replace(/\. /g, '... ')}`, ...(l.cue ? [body] : []), `${cue}${body.replace(/\.$/, '!')}`,
  ])].filter((r) => r !== input);
}

async function transcribe(server: string, wav: Buffer): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(`${server}/api/stt`, {
        method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(wav), signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 120)}`);
      return ((await res.json()) as { text: string }).text;
    } catch (e) {
      if (attempt >= 2) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/** Run `work` over the items, `jobs` at a time. */
async function pool<T>(items: readonly T[], jobs: number, work: (item: T, i: number) => Promise<void>): Promise<void> {
  let at = 0;
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, async () => {
    while (at < items.length) { const i = at++; await work(items[i], i); }
  }));
}

const tty = process.stdout.isTTY;
function progress(text: string, last: boolean): void {
  if (tty) process.stdout.write(`\r\x1b[K${text}${last ? '\n' : ''}`);
  else if (last) console.log(text);
}

// ------------------------------------------------------------------------------------ main

/** "Hearth" in it matters: alone, "Hearth Nine" is heard as the time of day, half nine. */
const CARRIER = 'The Hearth looks its best like this.';
const carriers = new Map<Speaker, Promise<Clip | null>>();
function carrier(server: string, speaker: Speaker): Promise<Clip | null> {
  let c = carriers.get(speaker);
  if (!c) carriers.set(speaker, (c = speakWell(server, { speaker, text: CARRIER }).then((t) => readWav(t.audio), () => null)));
  return c;
}

async function judge(server: string, l: DialogueLine, wav: Buffer): Promise<Omit<Verdict, 'takes'>> {
  const clip = readWav(wav);
  if (!clip) throw new Error('not a PCM WAV');
  const stats = measure(clip, l.text);
  let heard = await transcribe(server, wav);
  let errors = wordErrors(l.text, heard);
  if (errors.wer > 0) {
    // Short clips are sometimes taken for another language, and long ones lose a sentence. A second opinion, after a
    // sentence that is always understood, tells the transcriber's slips from the voice's.
    const lead = await carrier(server, l.speaker);
    const joined = lead && joinWav(lead, clip);
    const again = joined ? await transcribe(server, joined) : heard;
    const second = wordErrors(`${CARRIER} ${l.text}`, again);
    if (second.errors < errors.errors) { errors = { ...second, wer: second.errors / errors.words }; heard = again; }
  }
  const problems = [...stats.problems];
  if (errors.wer > 0.15) problems.push(`misheard ${Math.round(errors.wer * 100)}%`);
  return { ...stats, speaker: l.speaker, text: l.text, heard, wer: errors.wer, problems };
}

const badness = (v: Pick<Verdict, 'wer' | 'problems'>): number => v.wer + v.problems.filter((p) => !p.startsWith('misheard')).length * 0.5;

/** One characteristic line per character. The voices to hear on it come from `--voices a,b,c`; the current one always comes first. */
const AUDITION: readonly DialogueLine[] = [
  { speaker: 'vesta', cue: 'warm', text: 'Good morning, Warden. The lights are on. That is what a VESTA says when a Hearth has someone in it again.' },
  { speaker: 'rook', cue: 'dry', text: 'One road in, one road out. If that turns out to be complicated, I can paint arrows.' },
  { speaker: 'atlas', cue: 'curious', text: 'The Skitters arrived at the third verse, exactly on the beat. I have been charting them for a year.' },
  { speaker: 'cantor', text: 'Good evening, Warden. We heard your fire from very far away. May we come in?' },
];
/** Clip 1 is the line above; the others are spread over the speaker's script, for a fairer error rate. */
const AUDITION_LINES = 8;

/** Straight to the bridge, because the server only knows the cast voices. Clips go to data/voices/audition. */
async function audition(server: string, only: string | undefined, candidates: readonly string[]): Promise<void> {
  const dir = path.join(cfg.dataDir, 'voices', 'audition');
  await mkdir(dir, { recursive: true });
  const script = await collectScript();
  for (const line of AUDITION) {
    const { speaker } = line;
    if (only && speaker !== only) continue;
    const voices = [...new Set([cfg.tts.voices[speaker]?.voice, ...candidates])].filter((v): v is string => Boolean(v));
    if (!voices.length) throw new Error(`no voice to hear for ${speaker}: name some with --voices a,b,c`);
    const own = script.filter((l) => l.speaker === speaker && l.text.split(' ').length > 6);
    const lines = [line, ...Array.from({ length: AUDITION_LINES - 1 }, (_, i) => own[Math.floor(((i + 0.5) * own.length) / (AUDITION_LINES - 1))])];
    console.log(`\n${speaker}: ${line.cue ? `[${line.cue}] ` : ''}${line.text}`);
    for (const [voice, engine] of [...voices.map((v) => [v, 'expressive'] as const), [voices[0], 'plain'] as const]) {
      const got: string[] = [];
      let errors = 0, takes = 0;
      const all: Omit<Verdict, 'takes'>[] = [];
      for (const [i, l] of lines.entries()) {
        const wav = await bridge(engine, voice, engineText(engine, l.text, l.cue));
        if (!wav) continue;
        await writeFile(path.join(dir, `${speaker}-${voice}-${engine}-${i + 1}.wav`), wav);
        const v = await judge(server, l, wav);
        all.push(v);
        errors += v.wer;
        takes++;
        got.push(...v.problems);
      }
      const avg = (f: (v: Omit<Verdict, 'takes'>) => number): string => (all.reduce((n, v) => n + f(v), 0) / Math.max(1, takes)).toFixed(2);
      console.log(`  ${voice.padEnd(24)} ${engine.padEnd(10)} takes ${takes}  WER ${((100 * errors) / Math.max(1, takes)).toFixed(1).padStart(5)}%  ${avg((v) => v.seconds)} s  ${avg((v) => v.wordsPerSec)} words/s  ${avg((v) => v.rmsDb)} dBFS  peak ${avg((v) => v.peak)}  ${[...new Set(got)].join(', ') || 'no problems'}`);
    }
  }
  console.log(`\nclips: ${dir}`);
}

const imperfect = (v: Pick<Verdict, 'wer' | 'problems'>): boolean => v.wer > 0 || v.problems.length > 0;

async function main(): Promise<void> {
  const asked = readVoices(process.argv.slice(2));
  if ('error' in asked) {
    console.error(`[voices] ${asked.error}`);
    process.exitCode = 2;
    return;
  }
  const flag = (n: string): boolean => asked.flags.has(n);
  const value = (n: string): string | undefined => asked.values.get(n);
  const server = (value('server') ?? `http://127.0.0.1:${cfg.server.port}`).replace(/\/$/, '');
  const { only } = asked;
  const retakes = Number(value('retake') ?? 0);
  const check = flag('check') || retakes > 0;
  const jobs = Number(value('jobs') ?? 2);

  let lines = await collectScript();
  if (only) lines = lines.filter((l) => l.speaker === only || l.group === only);
  if (!lines.length) throw new Error(`nothing matches "${only}"; name a speaker (${SPEAKERS.join(', ')}), a mission id, barks, taunts or advisor`);

  if (flag('dry')) {
    let cached = 0;
    for (const l of lines) {
      const have = await access(clipFile(keyOf(l))).then(() => true, () => false);
      if (have) cached++;
      console.log(`${have ? 'baked  ' : 'missing'} ${l.group.padEnd(7)} ${l.where.padEnd(22)} ${l.speaker.padEnd(6)} ${l.cue ? `[${l.cue}] ` : ''}${l.text}`);
    }
    const per = SPEAKERS.map((s) => [s, lines.filter((l) => l.speaker === s).length] as const).filter(([, n]) => n);
    console.log(`\n${lines.length} lines (${per.map(([s, n]) => `${s} ${n}`).join(', ')}), ${cached} baked, ${lines.length - cached} missing`);
    return;
  }

  const status = (await fetch(`${server}/api/status`).then((r) => r.json(), () => null)) as { tts?: boolean; stt?: boolean } | null;
  if (!status) throw new Error(`no game server at ${server}; start it with npm run dev:server`);

  if (!bridged && (retakes > 0 || flag('audition'))) throw new Error(`--retake and --audition need the voice bridge; the voices come from ${setup.preset.label}. Try voices with "Hear" on the AI services screen.`);
  if (flag('audition')) return audition(server, only, (value('voices') ?? '').split(',').map((v) => v.trim()).filter(Boolean));

  if (setup.address && reachOf(setup.address) === 'internet' && !flag('paid')) {
    let letters = 0;
    for (const l of lines) if (!(await access(clipFile(keyOf(l))).then(() => true, () => false))) letters += castOf(l).input.length + castOf(l).style.length;
    throw new Error(`${setup.preset.label} is an online provider: this would send it ${letters.toLocaleString('en')} letters, which may cost money. Run it again with the word paid after it (npm run voices paid) if that is what you want.`);
  }

  // ── bake
  const started = Date.now();
  let done = 0, hits = 0, misses = 0, fallback = 0, seconds = 0;
  const failed: string[] = [];
  let inARow = 0;
  const line = (): string => `bake ${done}/${lines.length}  hits ${hits}  new ${misses}  failed ${failed.length}  ${Math.round((Date.now() - started) / 1000)}s`;
  await pool(lines, jobs, async (l) => {
    if (inARow >= 8) { failed.push(l.text); done++; return; }
    try {
      const t = await speakWell(server, l);
      if (t.engine === 'plain' && wantsExpressive(l)) fallback++;
      if (t.cache === 'hit') hits++; else misses++;
      seconds += (readWav(t.audio)?.seconds ?? 0);
      inARow = 0;
    } catch (e) {
      failed.push(`${l.speaker}: ${l.text} (${e instanceof Error ? e.message : String(e)})`);
      if (++inARow === 8) console.error('\nEight failures in a row; is the TTS bridge up? Giving up on the rest.');
    }
    done++;
    if (tty || done % 50 === 0 || done === lines.length) progress(line(), !tty || done === lines.length);
  });
  for (const f of failed.slice(0, 20)) console.log(`  failed  ${f}`);
  console.log(`${lines.length} lines: ${hits} hits, ${misses} new, ${failed.length} failed, ${fallback} in the fallback voice engine; ${(seconds / 60).toFixed(1)} minutes of audio`);

  // ── check
  if (check) {
    if (!status.stt) throw new Error('speech-to-text is not available, so nothing can be checked');
    const report = await loadReport();
    const todo = lines.filter((l) => { const v = report.get(keyOf(l)); return !v || flag('recheck') || (retakes > 0 && imperfect(v) && v.takes <= retakes); });
    let n = 0, fixed = 0;
    await pool(todo, jobs, async (l) => {
      const key = keyOf(l);
      try {
        let known = report.get(key);
        if (!known || flag('recheck')) known = { ...(await judge(server, l, (await speakWell(server, l)).audio)), takes: known?.takes ?? 1 };
        report.set(key, known);
        if (retakes > 0 && imperfect(known) && known.takes <= retakes) {
          const cast = castOf(l);
          if (cast.engine === 'service') throw new Error('only lines of the bridge can be taken again');
          let best = known;
          let input = cast.input;
          let clip: Buffer | null = null;
          for (const reading of readings(l).slice(0, retakes)) {
            const wav = await bridge(cast.engine, cast.voice, reading);
            const v = wav && { ...(await judge(server, l, wav)), takes: retakes + 1 };
            if (wav && v && badness(v) < badness(best)) { best = v; input = reading; clip = wav; }
            if (!imperfect(best)) break;
          }
          if (clip) {
            const at = ttsCacheKey(cast.engine, cast.voice, input);
            await writeFile(clipFile(at), clip);
            casting.bridge.takes[takeKey(l.speaker, l.text, l.cue)] = input;
            report.set(at, best);
            await writeFile(TAKES, `${JSON.stringify(casting.bridge.takes, null, 2)}\n`);
            fixed++;
          } else report.set(key, { ...known, takes: retakes + 1 });
        }
      } catch (e) {
        console.error(`\n  not checked  ${l.speaker}: ${l.text} (${e instanceof Error ? e.message : String(e)})`);
      }
      n++;
      if (n % 25 === 0) await saveReport(report);
      if (tty || n % 50 === 0 || n === todo.length) progress(`check ${n}/${todo.length}  fixed ${fixed}`, !tty || n === todo.length);
    });
    await saveReport(report);
    summarise(lines, report, Number(value('worst') ?? 20));
  }
  if (failed.length) process.exitCode = 1;
}

function summarise(lines: readonly ScriptLine[], report: Map<string, Verdict>, worst: number): void {
  const rows = lines.flatMap((l) => { const v = report.get(keyOf(l)); return v ? [{ l, v }] : []; });
  console.log('\nspeaker  lines  mean WER  exact  flagged  loudness dBFS (min..max)  words/s');
  for (const s of SPEAKERS) {
    const own = rows.filter((r) => r.l.speaker === s).map((r) => r.v);
    if (!own.length) continue;
    const mean = (f: (v: Verdict) => number): number => own.reduce((a, v) => a + f(v), 0) / own.length;
    const loud = own.map((v) => v.rmsDb);
    console.log(`${s.padEnd(8)} ${String(own.length).padStart(5)}  ${(mean((v) => v.wer) * 100).toFixed(1).padStart(7)}%  ${String(own.filter((v) => v.wer === 0).length).padStart(5)}  ${String(own.filter((v) => v.problems.length).length).padStart(7)}  ${mean((v) => v.rmsDb).toFixed(1).padStart(8)} (${Math.min(...loud).toFixed(1)}..${Math.max(...loud).toFixed(1)})  ${mean((v) => v.wordsPerSec).toFixed(2)}`);
  }
  const bad = rows.filter((r) => r.v.problems.length || r.v.wer > 0).sort((a, b) => badness(b.v) - badness(a.v));
  console.log(`\n${bad.filter((r) => r.v.problems.length).length} lines flagged; the worst:`);
  for (const { l, v } of bad.slice(0, worst)) {
    console.log(`- ${l.speaker} ${l.group} ${l.where}: ${v.problems.join(', ') || `small mishearing ${Math.round(v.wer * 100)}%`} (${v.takes} takes) ${keyOf(l)}\n    script: ${l.text}\n    heard:  ${v.heard}`);
  }
}

if (isProgram(import.meta.url)) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  });
}
