/**
 * Writes the number tables of README.md and docs/GUIDE.md from the game's data.
 *
 *   npm run readme               rewrite the tables in place
 *   npm run readme -- --check    change nothing; exit code 1 when a table does not match the data
 *                                (in PowerShell: npm.cmd run readme -- --check; see "For developers" in README.md)
 *
 * A table stands between two comments, `<!-- table:NAME -->` and `<!-- /table:NAME -->`; BLOCKS below has one entry per name.
 * Text outside the comments is written by hand. tools/readme.test.ts runs the check with the other tests.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isProgram } from '../server/files';
import { readReadme } from './args';
import { COUNTERS } from '../src/ai/advisor';
import { CHAPTERS, MISSION_SCRIPTS } from '../src/content/campaign';
import {
  ABILITIES, ARMOR_TYPES, DIFFICULTY, DIFFICULTY_SCORE_MULT, ELITE, ENEMIES, INTEREST, MEDAL_THRESHOLDS, MUTATORS, SHIELD_MULT, STRATAGEMS, TECH, TECH_BRANCHES,
  TOWERS, authoredWave, earlyCallBonus, timeToKill, towerCanTarget, towerDps, towerPeakDps, towerTotalCost, waveBudget, waveClearBonus, waveHpScale,
} from '../src/data';
import { maxAddedStratagems, respendShare } from '../src/director';
import { COMBAT_RULES, CORE_RULES } from '../src/data/combat';
import { SKIRMISH_ABILITIES, SKIRMISH_TOWERS } from '../src/game/app/skirmish';
import { RULES } from '../src/sim/rules';
import { ABILITY_KINDS, CELL, DAMAGE_TYPES, DIFFICULTIES, ENEMY_KINDS, SELL_REFUND, TOWER_KINDS } from '../src/core/types';
import type { AbilityKind, EnemyKind, MapDef, StratagemKind, TowerKind, WavePlan } from '../src/core/types';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const FILES = ['README.md', 'docs/GUIDE.md'] as const;
const MARKS = ['Mk I', 'Mk II', 'Mk III'] as const;
const BIOME_NAMES = { verdant: 'jungle', glacier: 'glacier', dunes: 'desert canyon', caldera: 'volcanic foundry', orbital: 'orbital station' } as const;

// ───────────────────────────────────────────────────────────── small words
const n1 = (v: number): string => String(Math.round(v * 10) / 10);
const n2 = (v: number): string => String(Math.round(v * 100) / 100);
const pct = (v: number): string => `${n1(v * 100)}%`;
const signed = (v: number): string => (v > 0 ? `+${v}` : v < 0 ? `−${-v}` : '0');
const list = (a: readonly string[], none = 'none'): string => (a.length ? a.join(', ') : none);
const cap = (s: string): string => s[0].toUpperCase() + s.slice(1);
const table = (head: readonly string[], rows: readonly (readonly (string | number)[])[], align = ''): string => [
  `| ${head.join(' | ')} |`,
  `|${head.map((_, i) => (align[i] === 'r' ? '---:' : '---')).join('|')}|`,
  ...rows.map((r) => `| ${r.join(' | ')} |`),
].join('\n');
/** "8 / 14 / 17", or one number when all marks have the same. */
const marks = (f: (level: number) => string): string => { const v = [0, 1, 2].map(f); return v.every((x) => x === v[0]) ? v[0] : v.join(' / '); };
const p = (k: TowerKind, l: number, key: string): number => TOWERS[k].levels[l].params?.[key] ?? 0;
const plural = (k: EnemyKind, n: number): string => `${n} ${ENEMIES[k].name}${n === 1 ? '' : 's'}`;

// ───────────────────────────────────────────────────────────── towers
const targetsOf = (k: TowerKind): string => {
  const at = (l: number): string => [towerCanTarget(k, l, false) && 'ground', towerCanTarget(k, l, true) && 'air'].filter(Boolean).join(' and ');
  return at(0) === at(2) ? at(0) : `${at(0)}; ${at(2)} from ${MARKS[[0, 1, 2].findIndex((l) => at(l) === at(2))]}`;
};
/** Of the damage that a shot deals to the hull of a Thrall-like target without defences, the share that a kind really takes (shield aside). */
const through = (k: TowerKind, e: EnemyKind, level = 1): number => {
  const type = TOWERS[k].damageType;
  if (!type || !towerCanTarget(k, level, ENEMIES[e].flying)) return 0;
  const hit = TOWERS[k].levels[level].damage;
  const raw = hit * (ENEMIES[e].resist[type] ?? 1);
  if (!ARMOR_TYPES[type]) return raw / hit;
  return Math.max(raw - ENEMIES[e].armor * (1 - p(k, level, 'armorPierce')), raw * COMBAT_RULES.minArmorDamage) / hit;
};
/** Good against: whoever VESTA would send this tower to. Little use against: others that take at most four fifths of its damage. */
function against(k: TowerKind): { good: string; bad: string } {
  const good = ENEMY_KINDS.filter((e) => COUNTERS[e].towers.includes(k));
  const bad = TOWERS[k].damageType ? ENEMY_KINDS.filter((e) => !good.includes(e) && towerCanTarget(k, 1, ENEMIES[e].flying) && through(k, e) <= 0.8) : [];
  const names = (a: EnemyKind[]): string => list(a.map((e) => ENEMIES[e].name));
  return { good: k === 'dronebay' ? 'whoever carries a core' : names(good), bad: names(bad) };
}
const throughTable = (): string => table(['Enemy', ...SHOOTERS.map((k) => TOWERS[k].name)], ENEMY_KINDS.map((e) => [
  ENEMIES[e].name, ...SHOOTERS.map((k) => { const v = `${Math.round(through(k, e) * 100)}%`; return !towerCanTarget(k, 1, ENEMIES[e].flying) ? '–' : COUNTERS[e].towers.includes(k) ? `**${v}**` : v; }),
]), '-rrrrrrrrr');
const rateOf = (k: TowerKind, l: number): string => {
  const s = TOWERS[k].levels[l];
  return s.fireInterval > 0 ? `${n2(s.fireInterval)} s` : 'continuous';
};
const damageOf = (k: TowerKind, l: number): string => {
  const s = TOWERS[k].levels[l];
  if (!TOWERS[k].damageType) return '';
  if (k === 'dronebay') return `${p(k, l, 'drones')} × ${s.damage}/s`;
  if (k === 'javelin') return `${p(k, l, 'salvo')} × ${s.damage}`;
  return s.fireInterval > 0 ? `${s.damage}` : `${s.damage}/s`;
};
/** "8 / 14 / 17 every 0.25 / 0.2 / 0.1 s", "27 / 52 / 100 a second". */
const damageLine = (k: TowerKind): string => {
  const d = TOWERS[k];
  const all = marks((l) => damageOf(k, l).replace('/s', ''));
  if (d.levels[0].fireInterval) return `${all} every ${marks((l) => n2(d.levels[l].fireInterval))} s`;
  return `${all} a second`;
};
/** Descriptions come from the game; these pages spell the British way. */
const british = (s: string): string => s.replace(/rmor/g, 'rmour');
/** What else a mark does, for the long table. */
const SPECIAL: Record<TowerKind, (l: number) => string> = {
  sentry: (l) => `${p('sentry', l, 'barrels')} barrels`,
  scorch: (l) => `cone of ${p('scorch', l, 'coneDeg')}°; burns on for ${p('scorch', l, 'burnTime')} s at ${p('scorch', l, 'burnDps')}/s`,
  lance: (l) => `grows to ×${p('lance', l, 'rampMax')} after ${p('lance', l, 'rampTime')} s on one target`,
  stasis: (l) => `slows by ${pct(p('stasis', l, 'slowPct'))}, bosses by half of that`,
  rail: (l) => `goes through ${p('rail', l, 'pierce')} enemies, ignores ${pct(p('rail', l, 'armorPierce'))} of armour`,
  quake: (l) => `stops walkers for ${p('quake', l, 'stagger')} s; ×${p('quake', l, 'burrowedMult')} to burrowed ones`,
  mortar: (l) => `blast ${TOWERS.mortar.levels[l].splash} m; cannot fire closer than ${TOWERS.mortar.levels[l].minRange} m`,
  javelin: (l) => `blast ${TOWERS.javelin.levels[l].splash} m${p('javelin', l, 'hitsGround') ? `; also ground targets, at ${pct(p('javelin', l, 'groundDamageMult'))} damage` : ''}`,
  arc: (l) => `stores ${p('arc', l, 'maxCharges')} charges, one every ${p('arc', l, 'chargeTime')} s; jumps to ${p('arc', l, 'chains')} more, ×${p('arc', l, 'falloff')} each`,
  beacon: (l) => `reveals; enemies take +${pct(p('beacon', l, 'markPct'))} damage and pay +${pct(p('beacon', l, 'bountyPct'))}; towers within ${p('beacon', l, 'buffRadius')} m reach +${pct(p('beacon', l, 'rangeBuffPct'))}`,
  dronebay: (l) => `${p('dronebay', l, 'drones')} drones; loose cores come home ×${p('dronebay', l, 'towSpeedMult')} as fast in tow`,
};
/** The same, all marks in one line, for the front page. */
const EFFECT: Record<TowerKind, string> = {
  sentry: `${marks((l) => String(p('sentry', l, 'barrels')))} barrels`,
  scorch: `sets alight: ${marks((l) => String(p('scorch', l, 'burnDps')))} damage a second for ${marks((l) => String(p('scorch', l, 'burnTime')))} s`,
  lance: `grows to ×${marks((l) => String(p('lance', l, 'rampMax')))} on one target within ${marks((l) => String(p('lance', l, 'rampTime')))} s`,
  stasis: `slows by ${marks((l) => pct(p('stasis', l, 'slowPct')))}; bosses by half of that`,
  rail: `goes through ${marks((l) => String(p('rail', l, 'pierce')))} enemies and ignores ${marks((l) => pct(p('rail', l, 'armorPierce')))} of armour`,
  quake: `stops walkers for ${marks((l) => String(p('quake', l, 'stagger')))} s`,
  mortar: `blast of ${marks((l) => String(TOWERS.mortar.levels[l].splash))} m; cannot fire closer than ${marks((l) => String(TOWERS.mortar.levels[l].minRange))} m`,
  javelin: `${marks((l) => String(p('javelin', l, 'salvo')))} missiles a volley; Mk III also hits the ground at ${pct(p('javelin', 2, 'groundDamageMult'))} damage`,
  arc: `stores ${marks((l) => String(p('arc', l, 'maxCharges')))} charges; each jumps to ${marks((l) => String(p('arc', l, 'chains')))} more enemies; ×${SHIELD_MULT.electric} against shields`,
  beacon: `reveals Shades; enemies take +${marks((l) => pct(p('beacon', l, 'markPct')))} damage and pay +${marks((l) => pct(p('beacon', l, 'bountyPct')))}; neighbours reach +${marks((l) => pct(p('beacon', l, 'rangeBuffPct')))}`,
  dronebay: `${marks((l) => String(p('dronebay', l, 'drones')))} drones; cores in tow come home ×${marks((l) => String(p('dronebay', l, 'towSpeedMult')))} as fast`,
};

/** One cell with the picture above the facts, so that it reads on a phone too. HTML, because Markdown tables cannot hold lists. */
const card = (img: string, alt: string, width: number, lines: readonly string[]): string => [
  '<tr>', `<td><img src="docs/media/${img}" width="${width}" alt="${alt}"><br>`, `${lines.join('<br>\n')}</td>`, '</tr>',
].join('\n');
const cards = (rows: readonly string[]): string => ['<table>', ...rows, '</table>'].join('\n');

function towerCards(): string {
  return cards(TOWER_KINDS.map((k) => {
    const d = TOWERS[k];
    const vs = against(k);
    const from = MISSION_SCRIPTS.find((m) => m.unlocks?.towers?.includes(k))?.name;
    return card(`tower-${k}.jpg`, `${d.name}, Mk I to Mk III`, 460, [
      `<b>${d.name}</b>: ${british(d.role[0].toLowerCase() + d.role.slice(1))}`,
      `<i>${british(d.description)}</i>`,
      `<b>Cost</b> ${marks((l) => String(d.levels[l].cost))} flux · <b>Range</b> ${marks((l) => String(d.levels[l].range))} m · <b>Targets</b> ${targetsOf(k)} · <b>In the campaign</b> ${from ? `after winning ${from}` : 'from the start'}`,
      ...(d.damageType
        ? [`<b>Damage</b> ${d.damageType}, ${damageLine(k)}; ${EFFECT[k]}`]
        : [`<b>Damage</b> none; ${EFFECT[k]}`]),
      `<b>Good against</b> ${vs.good}${vs.bad === 'none' ? '' : ` · <b>Little use against</b> ${vs.bad}`}`,
    ]);
  }));
}
function towerTable(): string {
  return table(['Tower', 'Mark', 'Cost', 'Total', 'Range', 'Damage', 'Every', 'A second', 'Build time', 'Special'], TOWER_KINDS.flatMap((k) => MARKS.map((m, l) => {
    const s = TOWERS[k].levels[l];
    const none = !TOWERS[k].damageType;
    const a = Math.round(towerDps(k, l)), b = Math.round(towerPeakDps(k, l));
    return [l ? '' : `**${TOWERS[k].name}**`, m, s.cost, towerTotalCost(k, l), `${s.range} m`, none ? '–' : damageOf(k, l), none ? '–' : rateOf(k, l), none ? '–' : b > a ? `${a} (${b})` : a, `${s.buildTime} s`, SPECIAL[k](l)];
  })), '--rrrrrrr');
}
const SHOOTERS = TOWER_KINDS.filter((k) => TOWERS[k].damageType);
function killTable(): string {
  const cell = (t: TowerKind, l: number, e: EnemyKind): string => {
    if (!towerCanTarget(t, l, ENEMIES[e].flying)) return '–';
    const s = timeToKill(t, l, e);
    return s > 300 ? 'over 300' : s < 0.05 ? '1 hit' : s >= 9.95 ? String(Math.round(s)) : s.toFixed(1);
  };
  return [0, 2].map((l) => `**${MARKS[l]}**\n\n${table(['Enemy', ...SHOOTERS.map((k) => TOWERS[k].name)], ENEMY_KINDS.map((e) => [ENEMIES[e].name, ...SHOOTERS.map((t) => cell(t, l, e))]), '-rrrrrrrrr')}`).join('\n\n');
}

// ───────────────────────────────────────────────────────────── the Chorus
const abilityText = (k: EnemyKind): string[] => ENEMIES[k].abilities.map((a) => {
  switch (a.type) {
    case 'shieldAura': return `gives allies within ${a.radius} m a shield of ${a.shield}`;
    case 'heal': return `heals allies within ${a.radius} m by ${a.hps} a second`;
    case 'cloak': return `cannot be seen or shot until ${a.revealRange} m from a tower, or in a Beacon's light`;
    case 'spawnOnDeath': return `bursts into ${plural(a.kind, a.count)}`;
    case 'jamPulse': return `silences (switches off) towers within ${a.radius} m for ${a.duration} s, every ${a.interval} s`;
    case 'burrow': return `tunnels, and comes up within ${a.surfaceCells * CELL} m of the Hearth, as the road goes`;
    case 'bossPhases': return `${a.phases} times the shield returns and ${plural(a.summon, a.summonCount)} come to help`;
    case 'bombard': return `silences (switches off) towers within ${a.radius} m below it for ${a.duration} s, every ${a.interval} s`;
  }
});
const resistOf = (k: EnemyKind, more: boolean): string => list(DAMAGE_TYPES.filter((t) => { const r = ENEMIES[k].resist[t] ?? 1; return more ? r > 1 : r < 1; })
  .filter((t) => !(ENEMIES[k].flying && (t === 'thermal' || t === 'seismic'))).map((t) => `${t} ×${ENEMIES[k].resist[t]}`), 'nothing');
const moves: Record<string, string> = { walk: 'walks', hover: 'hovers along the road', fly: 'flies', burrow: 'tunnels' };

function enemyCards(): string {
  const first = Object.fromEntries(MISSION_SCRIPTS.flatMap((m) => m.waveBrief.introduces.map((k) => [k, m.name])));
  return cards(ENEMY_KINDS.map((k) => {
    const e = ENEMIES[k];
    const c = COUNTERS[k];
    return card(`enemy-${k}.jpg`, e.name, 260, [
      `<b>${e.name}</b>${e.size === 'boss' ? ' (boss)' : ''}: ${e.size === 'boss' ? '' : `${e.size}, `}${moves[e.locomotion]}, ${e.speed} m/s, ${e.carry ? `carries ${e.carry} core${e.carry > 1 ? 's' : ''}` : 'carries nothing'}`,
      `<i>${british(e.description)}</i>`,
      `<b>Hull</b> ${e.hp}${e.armor ? ` · <b>Armour</b> ${e.armor}` : ''}${e.shield ? ` · <b>Shield</b> ${e.shield}, regrows ${e.shieldRegen} a second` : ''} · <b>Bounty</b> ${e.bounty} flux`,
      ...(e.abilities.length ? [`<b>Trait</b> ${abilityText(k).join('; ')}`] : []),
      `<b>Takes more from</b> ${resistOf(k, true)} · <b>less from</b> ${resistOf(k, false)}`,
      `<b>Send</b> ${c.towers.map((t) => TOWERS[t].name).join(', ')} · <b>First met in</b> ${first[k]}`,
    ]);
  }));
}
const enemyTable = (): string => table(['Enemy', 'Hull', 'Shield', 'Armour', 'Speed', 'Cores', 'Bounty'], ENEMY_KINDS.map((k) => {
  const e = ENEMIES[k];
  return [e.name, e.hp, e.shield || '–', e.armor || '–', e.speed, e.carry || '–', e.bounty];
}), '-rrrrrr');
const resistTable = (): string => table(['Enemy', ...DAMAGE_TYPES.map(cap)], ENEMY_KINDS.map((k) => {
  const e = ENEMIES[k];
  return [e.name, ...DAMAGE_TYPES.map((t) => (e.flying && (t === 'thermal' || t === 'seismic') ? '–' : `${e.resist[t] ?? 1}`))];
}), '-rrrrrr');
const damageTypes = (): string => table(['Damage type', 'Towers', 'Against armour', 'Against shields'], DAMAGE_TYPES.map((t) => [
  cap(t), list(TOWER_KINDS.filter((k) => TOWERS[k].damageType === t).map((k) => TOWERS[k].name)),
  ARMOR_TYPES[t] ? `every hit loses the armour value, down to ${pct(COMBAT_RULES.minArmorDamage)} at worst` : 'ignores it', `×${SHIELD_MULT[t]}`,
]));

// ───────────────────────────────────────────────────────────── waves
interface Authored { map: MapDef; waves: WavePlan[] }
async function authored(): Promise<Record<string, Authored>> {
  const out: Record<string, Authored> = {};
  for (const m of MISSION_SCRIPTS) out[m.id] = (await import(`../src/content/missions/authored/${m.id}.ts`)) as Authored;
  return out;
}
const DIRECTOR = { script: 'scripted', adaptive: 'adaptive', unbound: 'unbound' } as const;
const biomeOf = (chapter: number): keyof typeof BIOME_NAMES => CHAPTERS[chapter - 1].biome as keyof typeof BIOME_NAMES;
/** What wins you what: towers and abilities of a mission are there from the next one on. */
const rewards = (m: (typeof MISSION_SCRIPTS)[number]): string => list([
  ...(m.unlocks?.towers ?? []).map((k) => TOWERS[k as TowerKind].name), ...(m.unlocks?.abilities ?? []).map((k) => ABILITIES[k as AbilityKind].name),
], '–');
const missionTable = (maps: Record<string, Authored>): string => table(['', 'Mission', 'Biome', 'Waves', 'Cores', 'Gates', 'Director', 'New enemies', 'Winning it unlocks'], MISSION_SCRIPTS.map((m, i) => {
  const { map, waves } = maps[m.id];
  const air = map.airLanes?.length ?? 0;
  const bosses = [...new Set(waves.flatMap((w) => w.groups.map((g) => g.kind)).filter((k) => ENEMIES[k].size === 'boss'))];
  const old = bosses.filter((k) => !m.waveBrief.introduces.includes(k)).map((k) => `(${ENEMIES[k].name} returns)`);
  return [i + 1, `**${m.name}**`, BIOME_NAMES[biomeOf(m.chapter)], waves.length, map.coreCount, `${map.entrances.length}${air ? ` + ${air} air` : ''}`, DIRECTOR[m.directorMode],
    list([...m.waveBrief.introduces.map((k) => `${ENEMIES[k].name}${ENEMIES[k].size === 'boss' ? ' (boss)' : ''}`), ...old], '–'), rewards(m)];
}), 'r--rr');

function waveRow(w: WavePlan): string {
  const by = new Map<string, number>();
  const plan = authoredWave(w, { difficulty: 'warden' });
  for (const g of plan.groups) { const key = `${g.kind}|${g.elite === true}`; by.set(key, (by.get(key) ?? 0) + g.count); }
  return [...by].map(([key, n]) => { const [k, elite] = key.split('|'); return elite === 'true' ? `${n} elite ${ENEMIES[k as EnemyKind].name}${n === 1 ? '' : 's'}` : plural(k as EnemyKind, n); }).join(', ');
}
const waveExample = (maps: Record<string, Authored>, id: string): string => table(['Wave', 'What comes on Warden', 'Idea'], maps[id].waves.map((w, i) => [i + 1, waveRow(w), w.intent ?? '']), 'r');
const allWaves = (maps: Record<string, Authored>): string => MISSION_SCRIPTS.map((m, i) => {
  const rows = maps[m.id].waves.map((w, j) => [j + 1, waveRow(w), list((w.stratagems ?? []).map((s) => STRATAGEMS[s.kind as StratagemKind].name), '')]);
  return `<details>\n<summary><b>${i + 1}. ${m.name}</b>: ${rows.length} waves</summary>\n\n${table(['Wave', 'What comes', 'Written stratagems'], rows, 'r')}\n\n</details>`;
}).join('\n\n');
const CURVE = [1, 5, 10, 15, 20];
const waveCurve = (): string => table(['Wave', ...CURVE.map(String)], [
  ['Threat the Chorus may spend (Warden)', ...CURVE.map((w) => waveBudget(w - 1, 20, 'warden'))],
  ['Hull and shield of every unit', ...CURVE.map((w) => `×${n2(waveHpScale(w - 1))}`)],
  ['Flux for clearing it (Warden)', ...CURVE.map((w) => waveClearBonus(w - 1, 'warden'))],
  ['The same without losing a core', ...CURVE.map((w) => waveClearBonus(w - 1, 'warden', true))],
  ['Flux for calling it 20 s early', ...CURVE.map((w) => earlyCallBonus(20, w - 1))],
], '-rrrrr');
const elites = (): string => `From wave ${ELITE.firstWave + 1} on, **elite** units may come: larger, with ${ELITE.hpMult} times the hull, ${ELITE.shieldMult} times the shield, ${ELITE.armorAdd} more armour and ${ELITE.bountyMult} times the bounty.`;
const share = (): string => table(['', ...DIFFICULTIES.map((k) => DIFFICULTY[k].name)], [
  ['Share of a written wave the Chorus may trade', ...DIFFICULTIES.map((k) => pct(respendShare({ difficulty: k })))],
  ['Stratagems it may add to a wave', ...DIFFICULTIES.map((k) => String(maxAddedStratagems({ difficulty: k })))],
], '-rrrr');
const stratagemTable = (): string => table(['Stratagem', 'What happens', 'From wave*'], (Object.keys(STRATAGEMS) as StratagemKind[]).map((k) => [STRATAGEMS[k].name, STRATAGEMS[k].description, STRATAGEMS[k].minWave + 1]), '--r');

// ───────────────────────────────────────────────────────────── rules, difficulty, extras
const coreRules = (): string => [
  `- An enemy needs ${CORE_RULES.hearthGrabTime} s at the Hearth to take a core, and walks at ${pct(COMBAT_RULES.carrierSpeedMult)} of its speed while it carries one. Bosses lose a further ${pct(RULES.bossCarrySlow)} for every core they hold.`,
  `- When the carrier dies, the core hangs in the air for ${CORE_RULES.hangTime} s and then drifts back along the road at ${CORE_RULES.returnSpeed} m/s. A Drone Bay or the Recall Pulse makes it faster.`,
  `- Any enemy with a free hand that comes within ${CORE_RULES.grabRadius} m of a loose core (big ones reach further) takes it and turns for the exit.`,
  '- A core is lost only when it is carried off the map. When all are lost, the mission is lost. With one left after the last wave, you have won.',
  `- Medals: gold for keeping every core, silver for at least ${pct(MEDAL_THRESHOLDS.silver)}, bronze for any other victory.`,
  `- Banked flux earns interest every ${INTEREST.tick} s, on up to ${INTEREST.bankCap} flux. The rate falls as cores leave the Hearth, to ${pct(INTEREST.coreFloor)} of its value when none is home.`,
].join('\n');
const upgradeRules = (): string => [
  `- **Mk I to Mk III.** Select a tower and press \`U\`. An upgrade costs flux and a few seconds (${n1(Math.min(...TOWER_KINDS.map((k) => TOWERS[k].levels[1].buildTime)))} to ${n1(Math.max(...TOWER_KINDS.map((k) => TOWERS[k].levels[2].buildTime)))}).`,
  `- **Selling** (\`X\`) returns ${pct(SELL_REFUND)} of everything you paid for the tower.`,
  '- **Targeting** (`T`) decides whom a tower shoots first.',
].join('\n');
const skirmishStart = (): string => `A new player has ${SKIRMISH_TOWERS.length} towers here from the start (${list(TOWER_KINDS.filter((k) => SKIRMISH_TOWERS.includes(k)).map((k) => TOWERS[k].name))}) and one ability (${list(SKIRMISH_ABILITIES.map((k) => ABILITIES[k].name))}). What the campaign unlocks is added to them.`;
/** Advice for a first game; the prices and the damage per flux are the game's. */
const firstBattle = (): string => {
  const cost = (k: TowerKind, l = 0): number => TOWERS[k].levels[l].cost;
  const per = (l: number): string => n2((towerDps('sentry', l) - (l ? towerDps('sentry', l - 1) : 0)) / cost('sentry', l));
  const air = MISSION_SCRIPTS.findIndex((m) => m.waveBrief.introduces.some((k) => ENEMIES[k].flying));
  return [
    `1. **Two or three Sentries first** (${cost('sentry')} flux each; the first mission starts you with ${MISSION_SCRIPTS[0].startFlux}). Put them where the road bends or doubles back, so that they see two stretches of it.`,
    `2. **Then a Scorch** (${cost('scorch')}) on the inside of a bend, where crowds bunch up. Its flame is short, so it must stand right beside the road.`,
    '3. **Cover the way out as well.** An enemy with a core still has to walk to the exit, and one tower there saves many cores.',
    `4. **Build before you upgrade, while good places are free.** A second Sentry and an upgrade give about the same damage for the flux (${per(0) === per(1) ? `${per(0)} damage a second per flux either way` : `${per(0)} and ${per(1)} damage a second per flux`}). Upgrade when the good places are taken, and against armour: Husks shrug off small bullets.`,
    `5. **Look at the forecast on the left before each wave.** The first flyers come in mission ${air + 1}, ${MISSION_SCRIPTS[air].name}: have a Javelin or a few Sentries under the air lane by then. A Scorch, a Mortar and a Quake cannot shoot up.`,
  ].join('\n');
};
const difficultyTable = (): string => {
  const row = (name: string, f: (d: (typeof DIFFICULTY)['warden']) => string): string[] => [name, ...DIFFICULTIES.map((k) => f(DIFFICULTY[k]))];
  return table(['', ...DIFFICULTIES.map((k) => DIFFICULTY[k].name)], [
    row('Enemy hull and shield', (d) => `×${d.enemyHp}`), row('Enemy speed', (d) => `×${d.enemySpeed}`), row('Units in a written wave', (d) => `×${d.enemyCount}`),
    row("Budget of the Chorus's own waves", (d) => `×${d.directorBudget}`), row('How cunning it is (0 to 1)', (d) => `${d.cunning}`),
    row('Bounty and wave bonus', (d) => `×${d.bounty}`), row('Starting flux', (d) => `×${d.startFlux}`), row(`Interest every ${INTEREST.tick} s`, (d) => pct(d.interest)),
    row('Ember cores', (d) => signed(d.coreDelta)), row('Score', (d) => `×${DIFFICULTY_SCORE_MULT[d.id]}`),
  ], '-rrrr');
};
const abilityFacts: Record<AbilityKind, (a: Record<string, number>) => string> = {
  orbital_lance: (a) => `${a.damage} energy damage, +${a.damagePerWave} for every wave before this one, on a strip of ${a.length} × ${a.width} m, ${a.delay} s after the call; the ground burns for ${a.burnTime} s`,
  overclock: (a) => `×${a.fireRateMult} rate of fire within ${a.radius} m for ${a.duration} s; ends and blocks jamming`,
  recall_pulse: (a) => `loose cores drift ×${a.speedMult} as fast for ${a.duration} s; nothing can take them for the first ${a.immuneTime} s`,
};
const ABILITY_KEYS: Record<AbilityKind, string> = { orbital_lance: 'Z', overclock: 'C', recall_pulse: 'B' };
const abilityTable = (): string => table(['Ability', 'Key', 'Recharge', 'What it does', 'In the campaign, after winning'], ABILITY_KINDS.map((k) => [
  `**${ABILITIES[k].name}**`, `\`${ABILITY_KEYS[k]}\``, `${ABILITIES[k].cooldown} s`, abilityFacts[k](ABILITIES[k].params), MISSION_SCRIPTS.find((m) => m.unlocks?.abilities?.includes(k))?.name ?? 'from the start',
]), '--r');
const techTable = (): string => table(['Branch', 'Perk', 'Insight', 'Effect', 'Needs'], TECH_BRANCHES.flatMap((b) => TECH.filter((t) => t.branch === b).map((t, i) => [
  i ? '' : `**${cap(b)}**`, t.name, t.cost, t.description, list((t.requires ?? []).map((r) => TECH.find((x) => x.id === r)?.name ?? r), '–'),
])), '--r');
const techSummary = (): string => `${TECH.length} perks in ${TECH_BRANCHES.length} branches (${TECH_BRANCHES.join(', ')}); the whole tree costs ${TECH.reduce((s, t) => s + t.cost, 0)} Insight.`;
const mutatorTable = (): string => table(['Mutator', 'What changes', 'Score'], MUTATORS.map((m) => [`**${m.name}**`, british(m.description), `×${m.scoreMult}`]), '--r');

type Make = (maps: Record<string, Authored>) => string;
export const BLOCKS: Record<string, Make> = {
  'core-rules': coreRules, 'first-battle': firstBattle, 'damage-through': throughTable, 'enemy-resist': resistTable, 'upgrade-rules': upgradeRules, towers: towerCards, 'tower-marks': towerTable, 'kill-times': killTable, 'damage-types': damageTypes, enemies: enemyCards, 'enemy-stats': enemyTable,
  missions: missionTable, 'wave-example': (maps) => waveExample(maps, 'c1m3'), waves: allWaves, 'wave-curve': waveCurve, elites, 'director-share': share, stratagems: stratagemTable,
  difficulty: difficultyTable, 'skirmish-start': skirmishStart, abilities: abilityTable, tech: techTable, 'tech-summary': techSummary, mutators: mutatorTable,
};

/** The text with every table made anew, and the names of those that had been different. */
export async function refresh(text: string): Promise<{ text: string; stale: string[] }> {
  const maps = await authored();
  const stale: string[] = [];
  const open = [...text.matchAll(/<!-- table:([\w-]+) -->/g)].map((m) => m[1]);
  let done = 0;
  const out = text.replace(/<!-- table:([\w-]+) -->\n([\s\S]*?)<!-- \/table:\1 -->/g, (_all, name: string, old: string) => {
    const make = BLOCKS[name];
    if (!make) throw new Error(`there is no table called "${name}"`);
    done++;
    const now = `${make(maps)}\n`;
    if (now !== old) stale.push(name);
    return `<!-- table:${name} -->\n${now}<!-- /table:${name} -->`;
  });
  if (done !== open.length) throw new Error(`a table is not closed: ${open.join(', ')}`);
  return { text: out, stale };
}

async function main(): Promise<void> {
  const asked = readReadme(process.argv.slice(2));
  if ('error' in asked) {
    console.error(`[readme] ${asked.error}`);
    process.exitCode = 2;
    return;
  }
  const { check } = asked;
  let bad = 0;
  for (const name of FILES) {
    const file = path.join(ROOT, name);
    const before = readFileSync(file, 'utf8');
    const { text, stale } = await refresh(before);
    if (!check && text !== before) writeFileSync(file, text);
    bad += stale.length;
    console.log(`${name}: ${stale.length ? `${check ? 'out of date' : 'rewritten'}: ${stale.join(', ')}` : 'up to date'}`);
  }
  if (check && bad) { console.error('Run "npm run readme" and look at the difference.'); process.exitCode = 1; }
}
if (isProgram(import.meta.url)) await main();
