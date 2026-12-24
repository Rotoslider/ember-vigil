/**
 * Map generator CLI — review maps as ASCII.
 *   npx tsx tools/mapgen.ts --seed 1 --size medium --archetype spiral [--biome glacier] [--count 20] [--levels]
 *   npx tsx tools/mapgen.ts --sweep 2000            validateMap pass rate over N seeds
 *   npx tsx tools/mapgen.ts --survey 6              every archetype x size x biome, 6 seeds each: lengths, cover, ground rating
 *   npx tsx tools/mapgen.ts --expansion "a frozen moon" --json out.json   commission a campaign through the game server
 *   npx tsx tools/mapgen.ts --atlas "two entrances, long spiral" [--count 10] [--quiet]   live LLM (config/ai.config.json)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { BIOMES, type BiomeId, type MapDef } from '../src/core/types';
import { atlasDesignMap } from '../src/mapgen/atlas';
import { createAiClient } from '../src/ai';
import { createExpansion } from '../src/game/app/expansions';
import type { AiClient } from '../src/core/ai';
import {
  ARCHETYPES, MAP_SIZE_NAMES, coverageMap, generateMapTraced, rateGround, validateMap, type Archetype, type MapSize,
} from '../src/mapgen/index';

const argv = process.argv.slice(2);
const flag = (n: string): boolean => argv.includes(`--${n}`);
const arg = (n: string): string | undefined => {
  const i = argv.indexOf(`--${n}`);
  return i >= 0 && argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined;
};
const oneOf = <T extends string>(n: string, list: readonly T[]): T | undefined => {
  const v = arg(n);
  if (v === undefined) return undefined;
  if (!(list as readonly string[]).includes(v)) { console.error(`--${n} must be one of: ${list.join(', ')}`); process.exit(2); }
  return v as T;
};
const num = (n: string): number | undefined => (arg(n) === undefined ? undefined : Number(arg(n)));

function print(map: MapDef, note: string): void {
  const v = validateMap(map);
  const s = v.stats;
  console.log(`\n=== ${map.name}  [${map.id}]  ${map.width}x${map.height}  ${note}`);
  console.log(`    ${map.meta?.description ?? ''}`);
  if (map.meta?.lore) console.log(`    "${map.meta.lore}"`);
  const second = flag('levels') ? map.levels : undefined;
  map.cells.forEach((row, z) => console.log(`    ${row}${second ? `   ${second[z]}` : ''}`));
  console.log(`    in ${s.entrances.map((e) => `${e.id}:${e.toHearth}`).join(' ')} | out ${s.exits.map((e) => `${e.id}:${e.fromHearth}`).join(' ')} | pads ${s.cells.pads} (covered ${s.coverage.coveredPads}, prime ${s.coverage.primePads}, best ${s.coverage.best.toFixed(1)}, mean ${s.coverage.mean.toFixed(1)}) | open ${s.cells.open} | ramps ${s.levels.ramps} L${s.levels.min}-${s.levels.max} | air ${s.airLanes}`);
  console.log(`    env ${JSON.stringify(map.env)}`);
  if (flag('coverage')) {
    const c = coverageMap(map);
    for (let z = 0; z < map.height; z++) {
      let row = '';
      for (let x = 0; x < map.width; x++) row += c[z * map.width + x] > 0 ? Math.min(9, Math.round(c[z * map.width + x] / 2)) : map.cells[z][x] === '.' ? ' ' : '·';
      console.log(`    ${row}`);
    }
  }
  for (const e of v.errors) console.log(`    ERROR ${e}`);
  for (const w of v.warnings) console.log(`    warn  ${w}`);
}

/** Minimal Node AiClient talking straight to the OpenAI-compatible endpoint. */
function directClient(): AiClient {
  const base = JSON.parse(readFileSync(new URL('../config/ai.config.json', import.meta.url), 'utf8')) as { llm: { baseUrl: string; model: string; apiKey?: string } };
  const localUrl = new URL('../config/ai.local.json', import.meta.url);
  const local = existsSync(localUrl) ? (JSON.parse(readFileSync(localUrl, 'utf8')) as Partial<typeof base>) : {};
  const llm = { ...base.llm, ...(local.llm ?? {}) };
  return {
    status: async () => ({ server: false, llm: true, tts: false, stt: false }),
    chat: async (req) => {
      const t0 = Date.now();
      try {
        const r = await fetch(`${llm.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(llm.apiKey ? { authorization: `Bearer ${llm.apiKey}` } : {}) },
          body: JSON.stringify({ model: llm.model, messages: req.messages, max_tokens: req.maxTokens ?? 1200, temperature: req.temperature ?? 0.8, reasoning_effort: 'none' }),
          signal: AbortSignal.timeout(req.timeoutMs ?? 20000),
        });
        if (!r.ok) { console.error(`LLM HTTP ${r.status}: ${(await r.text()).slice(0, 300)}`); return null; }
        const body = (await r.json()) as { choices?: { message?: { content?: string } }[] };
        const text = body.choices?.[0]?.message?.content ?? '';
        if (flag('raw')) console.log(text);
        return { text, ms: Date.now() - t0 };
      } catch (e) {
        console.error(`LLM call failed: ${String(e)}`);
        return null;
      }
    },
    tts: async () => null,
    stt: async () => null,
    store: { get: async () => null, set: async () => false, list: async () => [], remove: async () => false },
  };
}

/** Every archetype on every size and biome: minimum / median / maximum of what decides a game. */
function survey(seeds: number, first: number): void {
  const rows: Record<string, Record<string, number[]>> = {};
  let maps = 0;
  let bad = 0;
  let plain = 0;
  let warnings = 0;
  for (const size of MAP_SIZE_NAMES) for (const archetype of ARCHETYPES) for (const [b, biome] of BIOMES.entries()) for (let k = 0; k < seeds; k++) {
    const { map, trace } = generateMapTraced({ seed: first + k * 37 + b * 1000, biome, size, archetype });
    const v = validateMap(map);
    const g = rateGround(map);
    maps++;
    if (!v.ok) bad++;
    if (trace.issues.length) plain++;
    warnings += v.warnings.length;
    const row = (rows[`${size} ${archetype}`] ??= {});
    const add = (key: string, n: number): void => void (row[key] ??= []).push(n);
    for (const e of v.stats.entrances) add('in', e.toHearth);
    for (const e of v.stats.exits) add('out', e.fromHearth);
    add('gates', map.entrances.length); add('air', map.airLanes?.length ?? 0); add('covered', v.stats.coverage.coveredPads); add('open', v.stats.cells.open);
    add('fire in', Math.round(g.facts.fireMean)); add('fire out', g.facts.fireExit); add('harsh %', Math.round(100 * g.score)); add('hull %', Math.round(100 * g.hull));
  }
  const keys = Object.keys(Object.values(rows)[0]);
  console.log(`| map (min/median/max) | ${keys.join(' | ')} |\n|---|${keys.map(() => '---').join('|')}|`);
  for (const [name, row] of Object.entries(rows)) {
    console.log(`| ${name} | ${keys.map((k) => { const s = row[k].sort((x, y) => x - y); return `${s[0]}/${s[s.length >> 1]}/${s[s.length - 1]}`; }).join(' | ')} |`);
  }
  console.log(`\n${maps} maps, ${bad} invalid, ${warnings} warnings, ${plain} kept although a wish of the generator was not met`);
  if (bad) process.exitCode = 1;
}

/** The game's own way to a campaign, through the real server. Only prints and writes a file: nothing is stored in the game. */
async function commission(wish: string): Promise<void> {
  const ai = createAiClient(arg('server') ?? 'http://127.0.0.1:8787/api');
  const calls: string[] = [];
  const watched: AiClient = { ...ai, chat: async (req) => { const r = await ai.chat(req); calls.push(`${r ? (r.ms / 1000).toFixed(0) : '-'}s${r?.json ? '' : ' (cut off or not JSON)'}`); return r; } };
  const t0 = Date.now();
  const campaign = await createExpansion(watched, wish, { onLog: (l) => console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)}s ${l}`), onProgress: () => undefined });
  console.log(`\n${campaign.name}: ${campaign.blurb}\n${((Date.now() - t0) / 1000).toFixed(0)} s, calls ${calls.join(', ')}`);
  for (const m of campaign.missions) {
    const v = validateMap(m.map);
    console.log(`- ${m.name} (${m.subtitle}): ${m.map.name}, ${m.map.meta?.description}\n  ${v.ok ? 'valid' : v.errors[0]}, ${rateGround(m.map).label.toLowerCase()} ground, ${m.waves.length} waves, twist ${m.mutators?.[0] ?? 'none'}\n  towers ${m.allowedTowers.join(' ')}\n  enemies ${m.allowedEnemies.join(' ')}`);
    for (const l of m.briefing) console.log(`  ${l.speaker}: ${l.text}`);
  }
  const file = arg('json');
  if (file) { writeFileSync(file, JSON.stringify({ campaign }, null, 1)); console.log(`\nwritten to ${file}; play it with: npx tsx tools/balance/run.ts --mission ${campaign.missions.map((_, i) => `exp:${file}#${i + 1}`).join(',')} --diff warden --skill competent`); }
}

async function main(): Promise<void> {
  const seed = num('seed') ?? 1;
  const count = num('count') ?? 1;
  const size = oneOf<MapSize>('size', MAP_SIZE_NAMES);
  const biome = oneOf<BiomeId>('biome', BIOMES);
  const archetype = oneOf<Archetype>('archetype', ARCHETYPES);

  if (flag('survey')) { survey(num('survey') ?? 6, seed); return; }
  if (flag('expansion')) { await commission(arg('expansion') ?? ''); return; }

  const sweep = num('sweep');
  if (sweep) {
    const t0 = Date.now();
    let ok = 0;
    const tally: Record<string, Record<string, number>> = { archetype: {}, attempts: {}, issues: {}, warnings: {}, elevation: {} };
    const inc = (k: string, v: string): void => { tally[k][v] = (tally[k][v] ?? 0) + 1; };
    let repaired = 0;
    let fallback = 0;
    let slowest = 0;
    for (let s = seed; s < seed + sweep; s++) {
      const t1 = performance.now();
      const { map, trace } = generateMapTraced({
        seed: s, biome: biome ?? BIOMES[s % BIOMES.length], size: size ?? MAP_SIZE_NAMES[s % 3],
        archetype: archetype ?? (s % 2 ? ARCHETYPES[(s >> 1) % ARCHETYPES.length] : undefined),
        entrances: num('entrances') as 1 | 2 | 3 | undefined, exits: num('exits') as 1 | 2 | undefined,
      });
      slowest = Math.max(slowest, performance.now() - t1);
      const v = validateMap(map);
      if (v.ok) ok++;
      else console.log(`FAIL seed ${s}: ${v.errors.join('; ')}`);
      inc('archetype', trace.archetype);
      inc('attempts', String(trace.attempts));
      inc('elevation', String(map.meta?.tags?.[2]));
      if (trace.repaired) repaired++;
      if (trace.fallback) fallback++;
      for (const i of trace.issues) inc('issues', i.replace(/\d+/g, '#'));
      for (const w of v.warnings) inc('warnings', w.replace(/: .*/, '').replace(/\d+/g, '#'));
    }
    console.log(`${ok}/${sweep} valid (${((100 * ok) / sweep).toFixed(2)}%)  repaired ${repaired}  fallback ${fallback}  mean ${((Date.now() - t0) / sweep).toFixed(1)} ms  slowest ${slowest.toFixed(0)} ms`);
    console.log(JSON.stringify(tally, null, 1));
    if (ok !== sweep) process.exitCode = 1;
    return;
  }

  if (flag('atlas')) {
    const client = directClient();
    let llmOk = 0;
    let valid = 0;
    for (let s = seed; s < seed + count; s++) {
      const t0 = Date.now();
      const { map, source, notes } = await atlasDesignMap(client, {
        mapSource: 'atlas', seed: s, biome: biome ?? 'random', size: size ?? 'medium', waves: 20, difficulty: 'warden', mutators: [], directorMode: 'adaptive', prompt: arg('atlas') ?? '',
      }, (line) => { if (!flag('quiet')) console.log(`  ATLAS> ${line}`); });
      const ok = validateMap(map).ok;
      if (ok) valid++;
      if (source !== 'procedural') llmOk++;
      print(map, `${source} ${Date.now() - t0} ms ${ok ? 'valid' : 'INVALID'} ${notes.join('; ')}`);
    }
    console.log(`\nATLAS: ${llmOk}/${count} designed by the LLM, ${valid}/${count} valid`);
    return;
  }

  for (let s = seed; s < seed + count; s++) {
    const { map, trace } = generateMapTraced({
      seed: s, biome: biome ?? BIOMES[s % BIOMES.length], size: size ?? MAP_SIZE_NAMES[s % 3], archetype,
      entrances: num('entrances') as 1 | 2 | 3 | undefined, exits: num('exits') as 1 | 2 | undefined, airLanes: num('air'),
    });
    print(map, `${trace.archetype} try ${trace.attempts}${trace.repaired ? ' repaired' : ''}${trace.issues.length ? ` issues: ${trace.issues.join('; ')}` : ''}`);
  }
}

void main();
