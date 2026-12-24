import { describe, expect, it } from 'vitest';
import {
  ABILITY_KINDS, DAMAGE_TYPES, DIFFICULTIES, ENEMY_KINDS, STRATAGEM_KINDS, TOWER_KINDS,
} from '../core/types';
import type { DamageType, SkirmishConfig } from '../core/types';
import {
  ABILITIES, DIFFICULTY, EFFECT_FAMILIES, EFFECT_KEYS, ELITE, ENEMIES, MUTATORS, STRATAGEMS, TECH, TECH_BRANCHES,
  TECH_BY_ID, TOWERS, availableEnemies, canBuyTech, challengeCode, computeScore, dailyChallenge, dailyStreak, earlyCallBonus, effectiveTowerCost,
  effectiveTowerDamageMult, enemyPaperThreat, insightReward, interestGain, interestRate, isEffectKey, medalFor,
  missionInsightBase, mutatorScoreMult, paperModel, parseEffectKey, readChallengeCode, resolveEffects, resolveHit, sellValue, startFlux,
  stratagemBudget, techEffects, tierForWave, timeToKill, towerCanTarget, towerDps, towerDpsPerFlux,
  towerEffectiveDpsPerFlux, towerTotalCost, waveBudget, waveClearBonus, waveHpScale,
} from './index';

/** Every number anywhere inside a value must be finite. */
function assertFinite(value: unknown, path: string): void {
  if (typeof value === 'number') {
    expect(Number.isFinite(value), `${path} is not finite`).toBe(true);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => assertFinite(v, `${path}[${i}]`));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) assertFinite(v, `${path}.${k}`);
  }
}

const HEX = /^#[0-9a-f]{6}$/;
const LEVELS = [0, 1, 2] as const;

describe('towers', () => {
  it('has every kind, well formed', () => {
    expect(Object.keys(TOWERS).sort()).toEqual([...TOWER_KINDS].sort());
    assertFinite(TOWERS, 'TOWERS');
    const colors = new Set<string>();
    for (const kind of TOWER_KINDS) {
      const t = TOWERS[kind];
      expect(t.kind).toBe(kind);
      expect(t.model).toBe(`tower_${kind}`);
      expect(t.color).toMatch(HEX);
      colors.add(t.color);
      expect(t.levels).toHaveLength(3);
      expect(t.name.length).toBeGreaterThan(0);
      expect(t.description.length).toBeGreaterThan(20);
      expect(t.targets.ground || t.targets.air).toBe(true);
      expect((t.damageType === null) === (t.attack === 'aura' || t.attack === 'support')).toBe(true);
    }
    expect(colors.size).toBe(TOWER_KINDS.length);
  });

  it('costs rise, marks never get worse, numbers are on scale', () => {
    for (const kind of TOWER_KINDS) {
      const [a, b, c] = TOWERS[kind].levels;
      expect(a.cost, kind).toBeGreaterThanOrEqual(100);
      expect(a.cost, kind).toBeLessThanOrEqual(450);
      expect(b.cost, kind).toBeGreaterThan(a.cost);
      expect(c.cost, kind).toBeGreaterThan(b.cost);
      for (const [lo, hi] of [[a, b], [b, c]] as const) {
        expect(hi.range, kind).toBeGreaterThan(lo.range);
        expect(hi.damage, kind).toBeGreaterThanOrEqual(lo.damage);
        expect(hi.buildTime, kind).toBeGreaterThan(lo.buildTime);
        expect(hi.fireInterval, kind).toBeLessThanOrEqual(lo.fireInterval);
        // The same params exist on every mark, so the sim never reads undefined.
        expect(Object.keys(hi.params ?? {}).sort()).toEqual(Object.keys(lo.params ?? {}).sort());
      }
      for (const s of TOWERS[kind].levels) {
        expect(s.range, kind).toBeGreaterThanOrEqual(10);
        expect(s.range, kind).toBeLessThanOrEqual(kind === 'mortar' ? 45 : 34);
        expect(s.buildTime, kind).toBeGreaterThanOrEqual(2);
        expect(s.buildTime, kind).toBeLessThanOrEqual(7);
        if (s.minRange !== undefined) expect(s.minRange).toBeLessThan(s.range / 2);
      }
    }
  });

  it('DPS grows with marks and DPS-per-flux stays in a sane band', () => {
    for (const kind of TOWER_KINDS) {
      if (!TOWERS[kind].damageType) {
        for (const l of LEVELS) expect(towerDps(kind, l)).toBe(0);
        continue;
      }
      for (const l of LEVELS) {
        const single = towerDpsPerFlux(kind, l);
        const effective = towerEffectiveDpsPerFlux(kind, l);
        expect(single, `${kind} mk${l + 1} single`).toBeGreaterThan(0.05);
        expect(single, `${kind} mk${l + 1} single`).toBeLessThan(0.4);
        expect(effective, `${kind} mk${l + 1} effective`).toBeGreaterThan(0.1);
        expect(effective, `${kind} mk${l + 1} effective`).toBeLessThan(0.6);
        if (l > 0) {
          expect(towerDps(kind, l), `${kind} dps`).toBeGreaterThan(towerDps(kind, l - 1) * 1.6);
          // Upgrading is never a better deal per flux than Mk I by more than a hair, never worse than 60%.
          expect(effective).toBeLessThan(towerEffectiveDpsPerFlux(kind, 0) * 1.05);
          expect(effective).toBeGreaterThan(towerEffectiveDpsPerFlux(kind, 0) * 0.6);
        }
      }
    }
    // The cheap generalist is the single-target efficiency benchmark.
    for (const kind of TOWER_KINDS) {
      expect(towerDpsPerFlux(kind, 0), kind).toBeLessThanOrEqual(towerDpsPerFlux('sentry', 0));
    }
  });

  it('start flux buys 3–4 Mk I towers', () => {
    const costs = TOWER_KINDS.map((k) => TOWERS[k].levels[0].cost).sort((x, y) => x - y);
    const flux = startFlux(450, 'warden');
    expect(flux).toBeGreaterThanOrEqual(costs[0] + costs[1] + costs[2]);
    expect(flux).toBeLessThan(costs[0] * 5);
    expect(towerTotalCost('sentry', 2)).toBe(510);
  });

  it('targeting rules', () => {
    expect(towerCanTarget('javelin', 0, false)).toBe(false);
    expect(towerCanTarget('javelin', 2, false)).toBe(true);
    expect(towerCanTarget('javelin', 0, true)).toBe(true);
    expect(towerCanTarget('scorch', 2, true)).toBe(false);
    expect(towerCanTarget('quake', 2, true)).toBe(false);
    expect(towerCanTarget('mortar', 2, true)).toBe(false);
  });
});

describe('enemies', () => {
  it('has every kind, well formed', () => {
    expect(Object.keys(ENEMIES).sort()).toEqual([...ENEMY_KINDS].sort());
    assertFinite(ENEMIES, 'ENEMIES');
    for (const kind of ENEMY_KINDS) {
      const e = ENEMIES[kind];
      expect(e.kind).toBe(kind);
      expect(e.model).toBe(`enemy_${kind}`);
      expect(e.hp).toBeGreaterThan(0);
      expect(e.bounty).toBeGreaterThan(0);
      expect(e.threat).toBeGreaterThan(0);
      expect(e.radius).toBeGreaterThan(0);
      expect(e.tier).toBeGreaterThanOrEqual(0);
      expect(e.tier).toBeLessThanOrEqual(19);
      expect(e.flying).toBe(e.locomotion === 'fly');
      expect(e.shield > 0).toBe(e.shieldRegen > 0);
      if (!e.flying) {
        expect(e.speed, kind).toBeGreaterThanOrEqual(2.5);
        expect(e.speed, kind).toBeLessThanOrEqual(9);
      }
      for (const t of Object.keys(e.resist)) {
        expect(DAMAGE_TYPES as readonly string[]).toContain(t);
        const r = e.resist[t as DamageType] as number;
        expect(r).toBeGreaterThanOrEqual(0.2);
        expect(r).toBeLessThanOrEqual(1.5);
        expect(r).not.toBe(1);
      }
      for (const a of e.abilities) {
        if (a.type === 'spawnOnDeath') expect(ENEMIES[a.kind].abilities.some((x) => x.type === 'spawnOnDeath')).toBe(false);
        if (a.type === 'bossPhases') expect(e.size).toBe('boss');
      }
    }
    expect(ENEMY_KINDS.filter((k) => ENEMIES[k].tier === 0).length).toBeGreaterThanOrEqual(2);
    expect(ENEMIES.crusher.carry).toBe(2);
    expect(ENEMIES.cantor.carry).toBe(3);
    expect(ENEMIES.cantor.tier).toBe(19);
  });

  it('threat tracks real danger', () => {
    for (const kind of ENEMY_KINDS) {
      const ratio = ENEMIES[kind].threat / enemyPaperThreat(kind);
      // Below 1 only by rounding; above 1 is the premium for auras / heals / jams.
      expect(ratio, kind).toBeGreaterThan(0.8);
      expect(ratio, kind).toBeLessThan(2.3);
    }
    // Bounty pays ~1 flux per threat (Brood's spawn carries the other half).
    for (const kind of ENEMY_KINDS) {
      const e = ENEMIES[kind];
      let total = e.bounty;
      for (const a of e.abilities) if (a.type === 'spawnOnDeath') total += a.count * ENEMIES[a.kind].bounty;
      expect(total / e.threat, kind).toBeGreaterThan(0.9);
      expect(total / e.threat, kind).toBeLessThan(1.1);
    }
  });

  it('every damage type has friends and enemies', () => {
    for (const type of DAMAGE_TYPES) {
      const values = ENEMY_KINDS.map((k) => ENEMIES[k].resist[type] ?? 1);
      expect(values.some((v) => v > 1), `${type} has a weak target`).toBe(true);
      expect(values.some((v) => v < 1), `${type} has a resistant target`).toBe(true);
    }
  });

  it('counters work the way the codex says', () => {
    // Husk shrugs off small-calibre kinetic; beams, rails and tremors answer it.
    expect(timeToKill('sentry', 0, 'husk')).toBeGreaterThan(timeToKill('lance', 0, 'husk') * 8);
    expect(timeToKill('rail', 0, 'husk')).toBeLessThan(timeToKill('sentry', 0, 'husk') / 5);
    // Shields hate electric and blunt energy.
    expect(timeToKill('arc', 0, 'warder')).toBeLessThan(timeToKill('sentry', 0, 'warder') / 3);
    const shielded = { armor: 0, shield: 100, resist: {} };
    expect(resolveHit(40, 'electric', shielded).shield).toBe(80);
    expect(resolveHit(40, 'energy', shielded).shield).toBe(20);
    expect(resolveHit(40, 'kinetic', shielded).hull).toBe(0);
    // Shield break carries the unspent part of the hit to the hull.
    expect(resolveHit(100, 'electric', { armor: 0, shield: 100, resist: {} })).toEqual({ shield: 100, hull: 50 });
    // Armor: flat on kinetic/explosive, never below 15%, ignored by energy, pierced by rail.
    const plated = { armor: 10, shield: 0, resist: {} };
    expect(resolveHit(8, 'kinetic', plated).hull).toBeCloseTo(1.2);
    expect(resolveHit(100, 'explosive', plated).hull).toBe(90);
    expect(resolveHit(100, 'energy', plated).hull).toBe(100);
    expect(resolveHit(100, 'kinetic', plated, { armorPierce: 0.5 }).hull).toBe(95);
    expect(resolveHit(100, 'kinetic', { armor: 0, shield: 0, resist: {} }, { markPct: 0.15 }).hull).toBeCloseTo(115);
    // Manta is a missile problem, hoverers ignore tremors, flyers are out of reach of ground-only towers.
    expect(timeToKill('javelin', 0, 'manta')).toBeLessThan(timeToKill('sentry', 0, 'manta') / 8);
    expect(timeToKill('quake', 0, 'mender')).toBeGreaterThan(timeToKill('quake', 0, 'thrall') * 5);
    expect(timeToKill('scorch', 2, 'wisp')).toBe(Infinity);
    expect(timeToKill('stasis', 2, 'skitter')).toBe(Infinity);
    // Every enemy can be killed by at least three different Mk I towers in under two minutes…
    for (const kind of ENEMY_KINDS) {
      if (ENEMIES[kind].size === 'boss') continue;
      const fast = TOWER_KINDS.filter((t) => timeToKill(t, 0, kind) < 120).length;
      expect(fast, kind).toBeGreaterThanOrEqual(3);
    }
    // …and bosses by at least five Mk III towers in under five.
    for (const boss of ['cantor', 'seraph'] as const) {
      expect(TOWER_KINDS.filter((t) => timeToKill(t, 2, boss) < 300).length, boss).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('difficulty, stratagems, abilities', () => {
  it('difficulty ramps monotonically', () => {
    expect(Object.keys(DIFFICULTY).sort()).toEqual([...DIFFICULTIES].sort());
    assertFinite(DIFFICULTY, 'DIFFICULTY');
    for (let i = 0; i < DIFFICULTIES.length; i++) {
      const d = DIFFICULTY[DIFFICULTIES[i]];
      expect(d.id).toBe(DIFFICULTIES[i]);
      if (i === 0) continue;
      const p = DIFFICULTY[DIFFICULTIES[i - 1]];
      expect(d.enemyHp).toBeGreaterThan(p.enemyHp);
      expect(d.enemySpeed).toBeGreaterThan(p.enemySpeed);
      expect(d.enemyCount).toBeGreaterThan(p.enemyCount);
      expect(d.directorBudget).toBeGreaterThan(p.directorBudget);
      expect(d.cunning).toBeGreaterThan(p.cunning);
      expect(d.bounty).toBeLessThan(p.bounty);
      expect(d.startFlux).toBeLessThan(p.startFlux);
      expect(d.interest).toBeLessThan(p.interest);
      expect(d.coreDelta).toBeLessThanOrEqual(p.coreDelta);
    }
    expect(DIFFICULTY.warden).toMatchObject({ enemyHp: 1, enemySpeed: 1, enemyCount: 1, bounty: 1, startFlux: 1, directorBudget: 1, coreDelta: 0 });
  });

  it('stratagems and abilities cover every kind', () => {
    expect(Object.keys(STRATAGEMS).sort()).toEqual([...STRATAGEM_KINDS].sort());
    expect(Object.keys(ABILITIES).sort()).toEqual([...ABILITY_KINDS].sort());
    assertFinite(STRATAGEMS, 'STRATAGEMS');
    assertFinite(ABILITIES, 'ABILITIES');
    for (const kind of STRATAGEM_KINDS) {
      const s = STRATAGEMS[kind];
      expect(s.kind).toBe(kind);
      expect(s.cost).toBeGreaterThan(0);
      expect(s.minWave).toBeGreaterThanOrEqual(2);
      expect(s.minWave).toBeLessThanOrEqual(19);
      expect(Object.keys(s.params).length).toBeGreaterThan(0);
      // Affordable on Warden the first wave it is allowed, and always on the final wave of a 20-wave mission.
      expect(stratagemBudget(s.minWave, 20, 'warden'), kind).toBeGreaterThanOrEqual(s.cost);
    }
    for (const kind of ABILITY_KINDS) {
      const a = ABILITIES[kind];
      expect(a.kind).toBe(kind);
      expect(a.cooldown).toBeGreaterThanOrEqual(30);
      expect(a.cooldown).toBeLessThanOrEqual(120);
    }
  });
});

describe('effects, mutators, tech', () => {
  const items = [...MUTATORS.map((m) => ({ id: m.id, effects: m.effects })), ...TECH.map((t) => ({ id: t.id, effects: t.effects }))];

  it('every effect used is in the vocabulary and every key is used', () => {
    const used = new Set<string>();
    for (const item of items) {
      expect(Object.keys(item.effects).length, item.id).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(item.effects)) {
        expect(isEffectKey(key), `${item.id}: ${key}`).toBe(true);
        expect(Number.isFinite(value), `${item.id}: ${key}`).toBe(true);
        used.add(key);
      }
    }
    for (const key of Object.keys(EFFECT_KEYS)) expect(used.has(key), `scalar key ${key} unused`).toBe(true);
    for (const family of Object.keys(EFFECT_FAMILIES)) {
      expect([...used].some((k) => k.startsWith(`${family}_`)), `family ${family} unused`).toBe(true);
    }
    for (const type of DAMAGE_TYPES) expect(used.has(`damageMult_${type}`), `damageMult_${type} unused`).toBe(true);
    expect(parseEffectKey('towerCostMult_notATower')).toBeNull();
    expect(parseEffectKey('fluxMult')).toBeNull();
  });

  it('resolveEffects folds mul / add / set / flag', () => {
    const none = resolveEffects([]);
    expect(none.towerDamageMult).toBe(1);
    expect(none.coreCountSet).toBe(0);
    expect(none.noSell).toBe(0);
    const r = resolveEffects([
      { towerDamageMult: 1.25, towerLimit: 12, noSell: 1, enemyArmorAdd: 4, damageMult_kinetic: 1.08, bogus: 3 },
      { towerDamageMult: 1.06, towerLimit: 20, enemyArmorAdd: 1, towerCostMult_sentry: 0.9, towerCostPerTower: 0.05 },
    ]);
    expect(r.towerDamageMult).toBeCloseTo(1.325);
    expect(r.towerLimit).toBe(12);
    expect(r.noSell).toBe(1);
    expect(r.enemyArmorAdd).toBe(5);
    expect(r.damageMultByType.kinetic).toBeCloseTo(1.08);
    expect(r.unknown).toEqual(['bogus']);
    expect(effectiveTowerCost('sentry', 0, r, 4)).toBe(Math.round(100 * 0.9 * 1.2));
    expect(effectiveTowerDamageMult('sentry', r)).toBeCloseTo(1.325 * 1.08);
    expect(effectiveTowerDamageMult('lance', r)).toBeCloseTo(1.325);
    expect(sellValue(200, r)).toBe(0);
    expect(sellValue(200, none)).toBe(150);
    expect(sellValue(200, resolveEffects(techEffects(['eng_salvage_rights'])))).toBe(170);
  });

  it('mutators: 12–14, distinct, scored', () => {
    expect(MUTATORS.length).toBeGreaterThanOrEqual(12);
    expect(MUTATORS.length).toBeLessThanOrEqual(14);
    expect(new Set(MUTATORS.map((m) => m.id)).size).toBe(MUTATORS.length);
    expect(new Set(MUTATORS.map((m) => m.name)).size).toBe(MUTATORS.length);
    expect(new Set(MUTATORS.map((m) => JSON.stringify(m.effects))).size).toBe(MUTATORS.length);
    for (const m of MUTATORS) {
      expect(m.id).toMatch(/^[a-z_]+$/);
      expect(m.scoreMult).toBeGreaterThanOrEqual(0.5);
      expect(m.scoreMult).toBeLessThanOrEqual(2);
      expect(m.description.length).toBeGreaterThan(20);
    }
    for (const id of ['fog_of_war', 'iron_chorus', 'glass_embers', 'rich_veins', 'no_refunds', 'swift_tide', 'night_raid', 'tower_tax']) {
      expect(MUTATORS.some((m) => m.id === id), id).toBe(true);
    }
    expect(mutatorScoreMult(['glass_embers', 'iron_chorus', 'nope'])).toBeCloseTo(1.5 * 1.3);
  });

  it('tech: ~20 perks, 4 branches, valid acyclic prerequisites', () => {
    expect(TECH.length).toBeGreaterThanOrEqual(18);
    expect(TECH.length).toBeLessThanOrEqual(22);
    expect(new Set(TECH.map((t) => t.id)).size).toBe(TECH.length);
    for (const branch of TECH_BRANCHES) {
      const perks = TECH.filter((t) => t.branch === branch);
      expect(perks.length, branch).toBeGreaterThanOrEqual(4);
      expect(perks.filter((t) => !t.requires?.length).length, `${branch} roots`).toBe(1);
    }
    const order = new Map(TECH.map((t, i) => [t.id, i]));
    for (const t of TECH) {
      expect(t.cost).toBeGreaterThan(0);
      for (const r of t.requires ?? []) {
        expect(TECH_BY_ID[r], `${t.id} requires ${r}`).toBeDefined();
        expect(TECH_BY_ID[r].branch).toBe(t.branch);
        // Listed after its prerequisites (so the list is a topological order → no cycles) and costs more.
        expect(order.get(r) as number).toBeLessThan(order.get(t.id) as number);
        expect(t.cost).toBeGreaterThan(TECH_BY_ID[r].cost);
      }
    }
    expect(canBuyTech('ord_tungsten_cores', [], 3)).toBe(true);
    expect(canBuyTech('ord_tungsten_cores', [], 2)).toBe(false);
    expect(canBuyTech('ord_kill_solution', ['ord_tungsten_cores', 'ord_shaped_charges'], 99)).toBe(false);
    // Whole tree folded together stays "small permanent perks".
    const all = resolveEffects(techEffects(TECH.map((t) => t.id)));
    expect(all.unknown).toEqual([]);
    expect(all.towerDamageMult).toBeLessThanOrEqual(1.1);
    expect(all.towerCostMult).toBeGreaterThanOrEqual(0.9);
    expect(all.abilityCooldownMult).toBeGreaterThan(0.75);
    // A gold Warden campaign pays for roughly half the tree.
    const total = TECH.reduce((s, t) => s + t.cost, 0);
    let campaign = 0;
    for (let i = 0; i < 13; i++) campaign += insightReward({ base: missionInsightBase(i), medal: 'gold', difficulty: 'warden', firstClear: true });
    expect(campaign / total).toBeGreaterThan(0.4);
    expect(campaign / total).toBeLessThan(0.75);
  });
});

describe('economy', () => {
  it('wave budgets: finite, growing, bosses affordable when their tier arrives', () => {
    for (const d of DIFFICULTIES) {
      for (const count of [10, 15, 20, 25, 0, Infinity]) {
        const n = count > 0 && Number.isFinite(count) ? count : 40;
        for (let w = 0; w < n; w++) {
          const b = waveBudget(w, count, d);
          expect(Number.isFinite(b) && b > 0).toBe(true);
          // Surges and breathers make the curve saw-toothed; the trend must still climb: every wave beats
          // the same rhythm phase five waves earlier, and (in mission-length play) the wave two before it.
          if (w >= 5) expect(b, `${d} ${count} wave ${w}`).toBeGreaterThan(waveBudget(w - 5, count, d));
          if (w >= 2 && w < 25) expect(b, `${d} ${count} wave ${w}`).toBeGreaterThan(waveBudget(w - 2, count, d));
          const s = stratagemBudget(w, count, d);
          expect(Number.isFinite(s) && s >= 0).toBe(true);
          if (w > 0) expect(waveHpScale(w)).toBeGreaterThan(waveHpScale(w - 1));
        }
      }
    }
    expect(waveBudget(0, 20, 'warden')).toBe(30);
    expect(waveBudget(19, 20, 'warden')).toBeGreaterThan(ENEMIES.cantor.threat * 1.5);
    expect(waveBudget(14, 15, 'warden')).toBeGreaterThan(ENEMIES.cantor.threat);
    expect(waveBudget(ENEMIES.seraph.tier, 20, 'warden')).toBeGreaterThan(ENEMIES.seraph.threat);
    // Every non-boss unit costs at most half the Warden budget of the wave its tier arrives.
    for (const kind of ENEMY_KINDS) {
      const e = ENEMIES[kind];
      if (e.size !== 'boss') expect(e.threat, kind).toBeLessThanOrEqual(waveBudget(e.tier, 20, 'warden') / 2);
    }
    expect(stratagemBudget(0, 20, 'nightmare')).toBe(0);
    expect(ELITE.threatMult).toBeLessThanOrEqual(ELITE.hpMult);
  });

  it('tiers compress into short missions', () => {
    expect(tierForWave(9, 10)).toBeCloseTo(19);
    expect(tierForWave(7, 20)).toBe(7);
    expect(tierForWave(30, 0)).toBe(30);
    expect(availableEnemies(0, 20)).toEqual(['skitter', 'thrall']);
    expect(availableEnemies(19, 20).length).toBe(ENEMY_KINDS.length);
    expect(availableEnemies(19, 20, ['husk', 'wisp'])).toEqual(['husk', 'wisp']);
  });

  it('interest scales with cores at home', () => {
    expect(interestRate('warden', 5, 5)).toBeCloseTo(0.012);
    expect(interestRate('warden', 0, 5)).toBeCloseTo(0.003);
    expect(interestGain(1000, 'warden', 5, 5)).toBe(12);
    expect(interestGain(1000, 'warden', 2, 5)).toBeLessThan(12);
    expect(interestGain(1e6, 'warden', 5, 5)).toBe(30);
    expect(interestGain(-5, 'warden', 5, 5)).toBe(0);
  });

  it('bonuses, score, medals, insight', () => {
    expect(waveClearBonus(0, 'warden')).toBe(40);
    expect(waveClearBonus(10, 'warden', true)).toBe(200);
    expect(earlyCallBonus(20, 0)).toBe(30);
    expect(earlyCallBonus(0, 5)).toBe(0);
    expect(medalFor(true, 5, 5)).toBe('gold');
    expect(medalFor(true, 3, 5)).toBe('silver');
    expect(medalFor(true, 1, 5)).toBe('bronze');
    expect(medalFor(true, 1, 1)).toBe('gold');
    expect(medalFor(false, 5, 5)).toBe('none');
    const base = { threatKilled: 5000, wavesCleared: 15, flawlessWaves: 6, coresKept: 4, earlySeconds: 120 };
    const win = computeScore({ ...base, victory: true, difficulty: 'warden' });
    expect(win).toBe(50000 + 3000 + 600 + 480 + 3000 + 6000);
    expect(computeScore({ ...base, victory: false, difficulty: 'warden' })).toBeLessThan(win);
    expect(computeScore({ ...base, victory: true, difficulty: 'nightmare' })).toBe(win * 2);
    expect(computeScore({ ...base, victory: true, difficulty: 'warden', mutatorMult: 1.5 })).toBe(Math.round(win * 1.5));
    expect(insightReward({ base: 6, medal: 'none', difficulty: 'warden', firstClear: true })).toBe(0);
    expect(insightReward({ base: 6, medal: 'gold', difficulty: 'warden', firstClear: true })).toBe(6);
    expect(insightReward({ base: 6, medal: 'gold', difficulty: 'nightmare', firstClear: true })).toBe(12);
    expect(insightReward({ base: 6, medal: 'bronze', difficulty: 'recruit', firstClear: false })).toBe(1);
  });

  it('paper model: Warden holds on paper, harder difficulties need more than paper', () => {
    for (const count of [10, 15, 20, 25]) {
      const rows = paperModel('warden', count);
      assertFinite(rows, 'paper');
      for (const r of rows) {
        expect(r.pressure, `warden ${count} wave ${r.wave}`).toBeGreaterThan(0.1);
        expect(r.pressure, `warden ${count} wave ${r.wave}`).toBeLessThan(1);
      }
      // The first wave is the gentlest and the finale is the hardest wave of the mission.
      expect(rows[0].pressure).toBe(Math.min(...rows.map((r) => r.pressure)));
      if (count >= 15) expect(rows[count - 1].pressure).toBe(Math.max(...rows.map((r) => r.pressure)));
    }
    const last = DIFFICULTIES.map((d) => paperModel(d, 20)[19].pressure);
    expect(last[0]).toBeLessThan(0.7);
    for (let i = 1; i < last.length; i++) expect(last[i]).toBeGreaterThan(last[i - 1] * 1.2);
    expect(last[3]).toBeLessThan(2);
  });
});

describe('challenge codes', () => {
  const cfg: SkirmishConfig = { mapSource: 'procedural', seed: 0xffffffff, biome: 'orbital', size: 'large', waves: 100, difficulty: 'nightmare', directorMode: 'unbound', mutators: MUTATORS.map((m) => m.id) };
  it('carry every field, and every mutator has a place in them', () => {
    const code = challengeCode(cfg)!;
    expect(code).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}-[0-9A-Z]{5}$/);
    const back = readChallengeCode(code)!;
    expect({ ...back, mutators: [...back.mutators].sort() }).toEqual({ ...cfg, mutators: [...cfg.mutators].sort() });
    expect(challengeCode({ ...cfg, mapSource: 'atlas' })).toBeNull();
  });
  it('refuse a slip of the finger', () => {
    const code = challengeCode({ ...cfg, seed: 12345, mutators: [] })!.replace(/-/g, '');
    let missed = 0;
    for (let i = 0; i < code.length; i++) if (readChallengeCode(code.slice(0, i) + (code[i] === '7' ? '8' : '7') + code.slice(i + 1))) missed++;
    expect(missed).toBe(0);
    expect(readChallengeCode('hello')).toBeNull();
  });
  it('the daily vigil changes with the day, and a streak counts back from today', () => {
    const days = Array.from({ length: 30 }, (_, i) => dailyChallenge(`2027-01-${String(i + 1).padStart(2, '0')}`));
    expect(new Set(days.map((d) => d.seed)).size).toBe(30);
    for (const d of days) expect(d.mutators).toHaveLength(2);
    const held = { victory: true };
    const best = { 'daily-2026-12-22:warden': held, 'daily-2026-12-23:warden': held, 'daily-2026-12-20:warden': held };
    expect(dailyStreak(best, new Date(2026, 11, 24, 9))).toBe(2);
    expect(dailyStreak({ ...best, 'daily-2026-12-24:warden': held }, new Date(2026, 11, 24, 23))).toBe(3);
    expect(dailyStreak(best, new Date(2026, 11, 26))).toBe(0);
  });
});
