# src/data — static game tables

Every static number in EMBER VIGIL lives here: towers, enemies, difficulty, stratagems, Warden
abilities, mutators, tech, the economy and the wave-budget curves. Pure TypeScript, no three.js, no
DOM, deterministic — safe to import from `src/sim` and `src/director`.

```ts
import { TOWERS, ENEMIES, DIFFICULTY, waveBudget, resolveEffects, resolveHit } from '../data';
```

Verify: `npx vitest run src/data` (20 consistency tests) and
`npx tsc --noEmit -p tsconfig.json | grep src/data` (must print nothing).

## Public API

| File | Exports |
|---|---|
| `towers.ts` | `TOWERS: Record<TowerKind, TowerDef>` (11 × 3 marks; the `params` vocabulary is documented at the top of the file), `towerParam(kind, level, key, fallback?)`, `towerTotalCost(kind, level)`, `towerCanTarget(kind, level, flying)` |
| `enemies.ts` | `ENEMIES: Record<EnemyKind, EnemyDef>` (15; ability semantics and the threat formula are documented at the top), `enemyResist(kind, type)` |
| `difficulty.ts` | `DIFFICULTY: Record<DifficultyId, DifficultyDef>`, `DIFFICULTY_SCORE_MULT`, `difficultyOf(idOrDef)` |
| `stratagems.ts` | `STRATAGEMS: Record<StratagemKind, StratagemDef>` — `{ kind, name, description, cost, minWave, params }` |
| `abilities.ts` | `ABILITIES: Record<AbilityKind, AbilityDef>` — `{ kind, name, description, cooldown, params }` |
| `effects.ts` | `EFFECT_KEYS` (29 scalar keys, each with `description`, `combine`, `scope`), `EFFECT_FAMILIES` (3 suffixed families), `resolveEffects(sources) → ResolvedEffects`, `NO_EFFECTS`, `fx()`, `parseEffectKey()`, `isEffectKey()` |
| `mutators.ts` | `MUTATORS: MutatorDef[]` (14), `MUTATORS_BY_ID`, `mutatorScoreMult(ids)`, `mutatorEffects(ids)` |
| `tech.ts` | `TECH: TechDef[]` (20), `TECH_BY_ID`, `TECH_BRANCHES`, `canBuyTech(id, owned, insight)`, `techEffects(owned)` |
| `combat.ts` | `resolveHit(amount, type, target, mods?, out?)` — the canonical damage formula; `COMBAT_RULES`, `CORE_RULES`, `ARMOR_TYPES`, `SHIELD_MULT` |
| `economy.ts` | `waveBudget(waveIndex, waveCount, difficulty)`, `stratagemBudget(...)`, `waveHpScale(waveIndex)`, `waveRhythm`, `tierForWave`, `availableEnemies`, `ELITE`, `eliteChance`, `unitThreat`, `startFlux`, `BASE_START_FLUX`, `INTEREST`, `interestRate`, `interestGain`, `waveClearBonus`, `earlyCallBonus`, `killBounty`, `SCORE`, `computeScore`, `MEDAL_THRESHOLDS`, `medalFor`, `INSIGHT`, `missionInsightBase`, `insightReward`, `skirmishInsightBase`, `PAPER`, `paperModel` |
| `derived.ts` | `towerDps`, `towerPeakDps`, `towerNominalTargets`, `towerEffectiveDps`, `towerDpsPerFlux`, `towerEffectiveDpsPerFlux`, `timeToKill(tower, level, enemy, opts?)`, `enemyPaperThreat`, `effectiveTowerCost(kind, level, effects, towersStanding)`, `effectiveTowerDamageMult(kind, effects)`, `sellValue(spent, effects)` |

Levels are 0-based everywhere (`0` = Mk I). Wave indices are 0-based. `difficulty` arguments accept
an id or a `DifficultyDef`.

### How the sim is expected to use it

```ts
const fxAll = resolveEffects([...mutatorEffects(activeMutators), ...techEffects(profile.tech)]);
const flux  = startFlux(mission.startFlux, difficulty, fxAll.startFluxAdd);
const cores = fxAll.coreCountSet || Math.max(1, map.coreCount + DIFFICULTY[difficulty].coreDelta + fxAll.coreCountAdd);

// spawning wave w
const hp = ENEMIES[kind].hp * DIFFICULTY[difficulty].enemyHp * waveHpScale(w) * fxAll.enemyHpMult * (elite ? ELITE.hpMult : 1);

// a hit
resolveHit(dmg * effectiveTowerDamageMult(tower, fxAll), type, enemy, { armorPierce, markPct }, scratch);
enemy.shield -= scratch.shield; enemy.hp -= scratch.hull;

// every INTEREST.tick seconds
flux += interestGain(flux, difficulty, coresHome, coresTotal, fxAll.interestMult);
```

### Semantics that are easy to get wrong

- `TowerLevelStats.cost` is the price of that step, not cumulative (`towerTotalCost` sums).
- `DifficultyDef.startFlux` is a **multiplier** on `MissionDef.startFlux`; `interest` is an absolute
  rate per 10 s tick; `enemyCount` scales scripted group counts while `directorBudget` scales
  `waveBudget()` — a wave uses one or the other. `authoredWave()` (`authored.ts`) is the only place that applies
  `enemyCount` (nearest unit), `minDifficulty`/`maxDifficulty` and the elite rolls to an authored wave.
- `waveHpScale(w)` multiplies hull **and shield** of everything spawned in wave `w`; bounty is not scaled.
- Budgets use the absolute wave index. Unlock tiers (`EnemyDef.tier`, `StratagemDef.minWave`) are on
  a 20-wave scale — compare them with `tierForWave(waveIndex, waveCount)`.
- Units brought by a stratagem (decoy skitters, relay darts, air raid, burrow strike) are extra:
  not charged to the threat budget, normal bounty.
- Javelin's `TowerDef.targets` says air only; Mk III sets `params.hitsGround = 1` — use
  `towerCanTarget()` rather than reading `targets` directly.
- `dronebay.damage` equals `params.droneDps` (per drone, per second). `stasis`/`beacon` have
  `damage 0`, `fireInterval 0`; their `range` is the aura radius.
- Slows, burns, marks, Beacon buffs, shield auras and heals never stack — the strongest applies.
- Effects: `'set'` keys (`coreCountSet`, `towerLimit`) use 0 for "not set"; the smallest non-zero wins.

## Balance philosophy

1. **One yardstick.** A threat point is about 22 effective hull points and pays 1 flux. Every
   enemy is priced by `ehp × mobility / 22` (formula in `enemies.ts`), with a visible premium for
   force multipliers. The director cannot find a bargain unit; it can only find the unit *your*
   build is bad at.
2. **Sentry is the benchmark, everything else is a trade.** Sentry Mk I has the best raw
   single-target DPS per flux in the game (0.32) and hits ground and air. Every other tower gives up
   raw efficiency for something the Sentry cannot do: area, reach, armor-ignoring damage, shield
   stripping, burst, control, economy, or core recovery.
3. **Damage types must matter.** Flat armor makes low-per-hit kinetic collapse against plated
   targets (a Mk I Sentry needs 106 s for one Husk; a Lance needs 6). Shields double electric and
   halve energy. Each type has at least one enemy that takes extra and one that resists — asserted
   by the tests. The LLM director reads `damageByType`, so mono-type defenses get punished by design.
4. **Upgrades are a fair deal.** Mk II costs 1.2–1.35× the Mk I price, Mk III 2.2–2.9×; power is
   roughly ×2–2.2 and ×4–5.3 for ×2.2–2.4 and ×4.4–5.1 total flux. Per-flux efficiency stays within
   +5% and −18% of Mk I (at the old 1.5×/3× prices the bots hardly ever upgraded), and pads are finite, range grows every mark, and Mk III adds a qualitative step (quad barrels, full
   armor pierce, ground-capable Javelin, 8 stored Arc charges).
5. **Income is a decision.** Bounty is flat per threat while hull scales with the wave
   (`waveHpScale`), so flux per hull point tightens over a mission. Interest (1.2% per 10 s on
   Warden, capped at the first 2500 banked, scaled 25–100% by cores at home) and the early-call
   bonus both pay for confidence. Losing cores costs income before it costs the mission.
6. **Rhythm.** Budgets follow `30 + 18n + 2.4n²` with a surge every fifth wave (×1.12), a breather
   after it (×0.92) and a finale (×1.15). Stratagems have their own small budget from wave 3.
7. **Perks are small.** The whole tech tree folded together is about +14–17% damage (6% global on
   top of 8–10% per type), −5% cost, −21% cooldowns and one extra core. Mutators are where the big swings live, and they pay in score.

## Towers: DPS, DPS per flux, role

Generated from the tables (`towerDps`, `towerEffectiveDps`, `towerTotalCost`). **DPS** is sustained
single-target damage before resist/armor; the value in brackets is the peak (fully ramped Lance, Arc
dumping stored charges). **Eff. DPS** multiplies by the paper number of targets an attack is worth in
a mid-game stream (`towerNominalTargets`: cone 2.5, pulse 3.5, lob 2.25, pierce 2, chain up to 3
jumps with falloff, missile splash 1.15). Flux columns divide by cumulative cost.

| Tower | Mk | Cost (total) | Range | DPS (peak) | DPS/flux | Eff. DPS | Eff. DPS/flux | Role |
|---|---|---|---|---|---|---|---|---|
| Sentry | I | 100 (100) | 16 | 32 | 0.320 | 32 | 0.320 | Cheap rapid-fire all-rounder |
| Sentry | II | 120 (220) | 18 | 70 | 0.318 | 70 | 0.318 |  |
| Sentry | III | 290 (510) | 20 | 170 | 0.333 | 170 | 0.333 |  |
| Scorch | I | 150 (150) | 11 | 35 | 0.233 | 88 | 0.583 | Short-range crowd burner |
| Scorch | II | 180 (330) | 12.5 | 67 | 0.203 | 168 | 0.508 |  |
| Scorch | III | 340 (670) | 14 | 128 | 0.191 | 320 | 0.478 |  |
| Lance | I | 220 (220) | 18 | 49 (70) | 0.223 | 49 | 0.223 | Sustained single-target beam that ramps up |
| Lance | II | 260 (480) | 20 | 98 (143) | 0.203 | 98 | 0.203 |  |
| Lance | III | 500 (980) | 22 | 192 (288) | 0.196 | 192 | 0.196 |  |
| Stasis | I | 140 (140) | 12 | — | — | — | — | Slows everything in its radius |
| Stasis | II | 190 (330) | 14 | — | — | — | — |  |
| Stasis | III | 360 (690) | 16 | — | — | — | — |  |
| Rail | I | 300 (300) | 24 | 53 | 0.178 | 107 | 0.356 | Long-range armor-piercing line shot |
| Rail | II | 360 (660) | 26 | 119 | 0.180 | 237 | 0.359 |  |
| Rail | III | 770 (1430) | 28 | 267 | 0.186 | 533 | 0.373 |  |
| Quake | I | 240 (240) | 10 | 24 | 0.100 | 84 | 0.350 | Ground pulse around itself; hits burrowed units |
| Quake | II | 290 (530) | 11.5 | 51 | 0.096 | 179 | 0.338 |  |
| Quake | III | 540 (1070) | 13 | 108 | 0.100 | 376 | 0.352 |  |
| Mortar | I | 320 (320) | 10–36 | 33 | 0.103 | 74 | 0.231 | Very long range arcing splash with a minimum range |
| Mortar | II | 380 (700) | 10–40 | 66 | 0.094 | 148 | 0.211 |  |
| Mortar | III | 720 (1420) | 11–45 | 143 | 0.101 | 321 | 0.226 |  |
| Javelin | I | 200 (200) | 24 | 60 | 0.300 | 69 | 0.345 | Anti-air missile battery |
| Javelin | II | 240 (440) | 26 | 134 | 0.305 | 154 | 0.351 |  |
| Javelin | III | 450 (890) | 28 | 271 | 0.304 | 311 | 0.350 |  |
| Arc | I | 260 (260) | 15 | 40 (171) | 0.154 | 93 | 0.356 | Banks charges while idle, then chains lightning; shreds shields |
| Arc | II | 310 (570) | 16.5 | 78 (350) | 0.136 | 186 | 0.326 |  |
| Arc | III | 580 (1150) | 18 | 158 (760) | 0.138 | 386 | 0.336 |  |
| Beacon | I | 180 (180) | 14 | — | — | — | — | Support: reveals, marks, raises bounty, extends neighbours |
| Beacon | II | 220 (400) | 17 | — | — | — | — |  |
| Beacon | III | 400 (800) | 20 | — | — | — | — |  |
| Drone Bay | I | 340 (340) | 26 | 40 | 0.118 | 40 | 0.118 | Autonomous drones that hunt carriers and tow loose cores home |
| Drone Bay | II | 440 (780) | 30 | 96 | 0.123 | 96 | 0.123 |  |
| Drone Bay | III | 910 (1690) | 34 | 208 | 0.123 | 208 | 0.123 |  |

Why these numbers:

- **Sentry** 0.32 → 0.33 DPS/flux: the benchmark. 8–17 damage per round is deliberate — 10 armor
  reduces it to the 15% floor, which is the whole Husk/Manta/Crusher story.
- **Scorch** has the best effective efficiency (0.58) and a very short reach (11–14 m, ground only).
  Thermal ignores armor; burn (8/15/28 per s for 3–4 s) keeps working after targets leave the cone.
- **Lance** averages 0.22 and peaks at 0.32 only after 3–4 s on one target (×2.5–3 ramp), so it is
  poor against swarms and the best answer to anything with a big hull. Energy ignores armor but is
  halved by shields — Warders are its counter.
- **Stasis** deals nothing. A 35/46/58% slow is ×1.54/×1.85/×2.38 time-in-range for every tower
  covering its 12–16 m radius; it pays for itself once two or three towers overlap it. Bosses take
  half the slow.
- **Rail** 0.18 single-target, ×2+ down a lane. 160/320/640 per slug with 50/75/100% armor pierce
  one-shots light units and is the kinetic answer to plates. Slow turn rate (1.8 rad/s) and a
  2.4–3 s cycle make it bad against scattered fast targets.
- **Quake** only 0.10 per target but hits everything on the ground within 10–13 m, staggers
  (0.35–0.6 s per pulse, ~18–38% uptime) and is the only thing that touches burrowed units (×1.5).
  Hoverers take 20%.
- **Mortar** is the least efficient per target (0.10) and the only tower with 36–45 m reach — one
  Mortar is engaged for most of a wave. 10–11 m minimum range and 1–2 s shell flight mean Darts
  outrun it.
- **Javelin** 0.30 against air, with 2–4 missiles per volley on separate locks. It out-ranges the
  Sentry by 8 m and its 60+ damage per missile beats Manta armor. Useless against ground until
  Mk III (60% yield).
- **Arc** sustains only 0.15 on the primary but opens with 4/6/8 stored discharges (171/350/760
  burst DPS) and chains to 3–6 more targets at 75–80% per jump. Electric doubles against shields.
  It rewards being placed where it can rest between groups.
- **Beacon** +15/22/30% damage taken inside 14–20 m: it out-earns one more gun once about seven
  towers' worth of fire lands in its light (five at Mk II, three to four at Mk III). Also +10–20%
  bounty, the only cloak reveal with reach, and +8–16% range for towers in the eight neighbouring cells.
- **Drone Bay** 0.12 — the worst damage per flux, bought for what it does that nothing else can:
  drones go to the carrier anywhere within a 26–34 m leash and tow loose cores home at ×2–3 speed.

## Enemies

Threat is the director's price; **paper** is `enemyPaperThreat()` from raw stats; the ratio above 1
is the premium for a force-multiplier ability (Warder aura, Mender heal, Hexer jam). Manta (1.09) and Crusher
(1.06) carry a small premium because the bots measured them as underpriced.

| Enemy | hp | shield | armor | speed | carry | threat | paper | ratio | tier |
|---|---|---|---|---|---|---|---|---|---|
| Skitter | 36 | 0 | 0 | 6 | 1 | 2 | 2.3 | 0.85 | 0 |
| Thrall | 110 | 0 | 1 | 3.6 | 1 | 5 | 5.2 | 0.96 | 0 |
| Husk | 380 | 0 | 10 | 2.6 | 1 | 18 | 19.3 | 0.93 | 3 |
| Dart | 60 | 0 | 0 | 9 | 1 | 6 | 5.2 | 1.16 | 2 |
| Warder | 180 | 80 | 2 | 3.2 | 1 | 18 | 13.2 | 1.37 | 5 |
| Mender | 150 | 0 | 0 | 3.4 | 0 | 14 | 6.6 | 2.14 | 6 |
| Shade | 130 | 0 | 0 | 4.6 | 1 | 9 | 8.8 | 1.03 | 7 |
| Brood | 300 | 0 | 2 | 2.9 | 1 | 24 | 24.7 | 0.97 | 8 |
| Wisp | 45 | 0 | 0 | 8.5 | 1 | 5 | 5.0 | 0.99 | 3 |
| Manta | 320 | 0 | 6 | 4.5 | 1 | 31 | 28.5 | 1.09 | 10 |
| Crusher | 2000 | 0 | 8 | 2.5 | 2 | 108 | 102.3 | 1.06 | 11 |
| Hexer | 240 | 80 | 0 | 3.3 | 0 | 24 | 15.4 | 1.56 | 12 |
| Burrower | 400 | 0 | 5 | 3.8 | 1 | 32 | 31.7 | 1.01 | 13 |
| Cantor | 9000 | 2000 | 10 | 2.5 | 3 | 750 | 749.2 | 1.00 | 19 |
| Seraph | 6000 | 1200 | 6 | 3.2 | 2 | 600 | 574.3 | 1.04 | 15 |

**First flyers.** Wisps unlock at tier 3, one wave before the wave-5 surge, on purpose: the small wave-4 budget
keeps their debut to a handful. At tier 4 they debuted in the surge itself. Mantas follow at tier 10.

Resist multipliers (bold = takes extra; `·` = 1):

| Enemy | kinetic | thermal | energy | explosive | electric | seismic | Abilities |
|---|---|---|---|---|---|---|---|
| Skitter | · | **1.25** | · | · | · | 0.9 | — |
| Thrall | · | · | · | · | · | · | — |
| Husk | 0.75 | 0.8 | **1.2** | · | 0.85 | **1.25** | — |
| Dart | · | · | · | 0.7 | **1.2** | · | — |
| Warder | · | · | · | · | **1.25** | · | shieldAura |
| Mender | **1.1** | **1.3** | 0.8 | · | · | 0.2 | heal |
| Shade | · | **1.15** | · | · | **1.2** | · | cloak |
| Brood | · | **1.3** | · | **1.2** | · | **1.1** | spawnOnDeath |
| Wisp | · | · | · | · | **1.2** | · | — |
| Manta | 0.8 | · | **1.1** | **1.2** | 0.9 | · | — |
| Crusher | 0.85 | 0.8 | **1.15** | · | 0.8 | **1.3** | — |
| Hexer | **1.1** | · | 0.9 | · | **1.3** | 0.2 | jamPulse |
| Burrower | · | 0.7 | · | 0.8 | 0.6 | **1.5** | burrow |
| Cantor | 0.8 | 0.8 | · | 0.9 | 0.9 | **1.1** | bossPhases |
| Seraph | 0.85 | · | 0.85 | **1.15** | **1.15** | · | bombard |

## Time to kill

Seconds for **one** tower to kill **one** enemy at base hull (Warden, wave 1 scale) while it stays
in range — `timeToKill()`, stepped at `SIM_DT` with `resolveHit()`. `—` cannot target, `>300` is
effectively never. Burrowers are shown surfaced. Cantor's phase shield refills are not modelled, so
its real figure is longer. Multiply by `waveHpScale` (×1.5 at wave 10, ×3.4 at wave 20) for late-game.

Mk I:

| Enemy (hp) | Sentry | Scorch | Lance | Rail | Quake | Mortar | Javelin | Arc | Drone Bay |
|---|---|---|---|---|---|---|---|---|---|
| Skitter (36) | 1.1 | 0.8 | 1.1 | 1 hit | 1 hit | 1 hit | — | 1 hit | 0.9 |
| Thrall (110) | 3.8 | 3.2 | 2.7 | 1 hit | 4.0 | 1 hit | — | 0.4 | 2.8 |
| Husk (380) | 106 | 14 | 5.8 | 9.1 | 12 | 11 | — | 6.1 | 7.9 |
| Dart (60) | 1.8 | 1.7 | 1.7 | 1 hit | 2.0 | 1 hit | — | 1 hit | 1.5 |
| Warder (180+80s) | 10 | 7.5 | 6.1 | 3.1 | 10 | 7.1 | — | 1.1 | 8.5 |
| Mender (150) | 4.3 | 3.3 | 3.9 | 1 hit | 30 | 3.6 | — | 0.8 | 4.7 |
| Shade (130) | 4.1 | 3.2 | 3.0 | 1 hit | 4.0 | 3.6 | — | 0.4 | 3.3 |
| Brood (300) | 12 | 6.6 | 5.5 | 3.1 | 10 | 7.1 | — | 1.6 | 7.5 |
| Wisp (45) | 1.3 | — | 1.3 | 1 hit | — | — | 0.5 | 1 hit | 1.1 |
| Manta (320) | 83 | — | 5.4 | 6.1 | — | — | 4.4 | 3.1 | 7.3 |
| Crusher (2000) | >300 | 71 | 26 | 45 | 64 | 63 | — | 57 | 44 |
| Hexer (240+80s) | 9.3 | 9.2 | 7.3 | 3.1 | 58 | 7.1 | — | 1.1 | 11 |
| Burrower (400) | 33 | 16 | 6.9 | 6.1 | 10 | 14 | — | 12 | 10 |
| Cantor (9000+2000s) | >300 | >300 | 189 | >300 | >300 | >300 | — | >300 | >300 |
| Seraph (6000+1200s) | >300 | — | 137 | 210 | — | — | 130 | 159 | 239 |

Mk III:

| Enemy (hp) | Sentry | Scorch | Lance | Rail | Quake | Mortar | Javelin | Arc | Drone Bay |
|---|---|---|---|---|---|---|---|---|---|
| Skitter (36) | 0.3 | 0.2 | 0.4 | 1 hit | 1 hit | 1 hit | 0.4 | 1 hit | 0.2 |
| Thrall (110) | 0.7 | 0.9 | 0.9 | 1 hit | 1 hit | 1 hit | 0.4 | 1 hit | 0.5 |
| Husk (380) | 14 | 3.7 | 2.0 | 1 hit | 1.6 | 1 hit | 2.0 | 0.6 | 1.5 |
| Dart (60) | 0.4 | 0.5 | 0.6 | 1 hit | 1 hit | 1 hit | 0.4 | 1 hit | 0.3 |
| Warder (180+80s) | 1.7 | 2.0 | 2.1 | 1 hit | 1.6 | 1 hit | 0.4 | 1 hit | 1.7 |
| Mender (150) | 0.9 | 0.9 | 1.4 | 1 hit | 6.4 | 1 hit | 0.4 | 1 hit | 0.9 |
| Shade (130) | 0.8 | 0.9 | 1.0 | 1 hit | 1 hit | 1 hit | 0.4 | 1 hit | 0.6 |
| Brood (300) | 2.0 | 1.8 | 1.9 | 1 hit | 1.6 | 1 hit | 0.4 | 0.3 | 1.5 |
| Wisp (45) | 0.3 | — | 0.4 | 1 hit | — | — | 0.4 | 1 hit | 0.2 |
| Manta (320) | 4.3 | — | 1.9 | 1 hit | — | — | 0.4 | 0.3 | 1.4 |
| Crusher (2000) | 31 | 20 | 7.1 | 7.2 | 13 | 14 | 14 | 7.3 | 8.4 |
| Hexer (240+80s) | 1.8 | 2.5 | 2.5 | 1 hit | 11 | 1 hit | 2.0 | 0.3 | 2.1 |
| Burrower (400) | 3.4 | 4.5 | 2.4 | 1 hit | 1.6 | 2.8 | 2.0 | 0.8 | 1.9 |
| Cantor (9000+2000s) | 267 | 104 | 46 | 50 | 96 | 98 | 89 | 62 | 63 |
| Seraph (6000+1200s) | 79 | — | 34 | 31 | — | — | 24 | 28 | 46 |

What to read off it: Sentry vs Husk/Manta/Crusher (106 s / 83 s / never) is the armor wall; Lance,
Rail and Drone Bay cut through it. Arc deletes Warders and Hexers in about a second. Quake is nearly
useless against the two hoverers. Only Javelin, Sentry, Lance, Rail, Arc and drones reach the sky,
and of those only Javelin and the armor-ignoring ones handle a Manta. No single Mk I tower stops a
Crusher (26–72 s against a unit that spends 10–15 s per pass inside one tower's range) — it takes
a team or upgrades.

## Difficulty

| | enemy hp | speed | scripted count | director budget | bounty | start flux | interest / 10 s | cunning | cores | score |
|---|---|---|---|---|---|---|---|---|---|---|
| Recruit | 0.75 | 0.92 | 0.85 | 0.85 | 1.15 | 1.25 | 1.5% | 0.2 | +1 | ×0.75 |
| Warden | 1 | 1 | 1 | 1 | 1 | 1 | 1.2% | 0.5 | 0 | ×1 |
| Veteran | 1.35 | 1.05 | 1.1 | 1.15 | 0.92 | 0.9 | 1.0% | 0.75 | 0 | ×1.4 |
| Nightmare | 1.65 | 1.1 | 1.2 | 1.25 | 0.85 | 0.85 | 0.8% | 0.95 | -1 | ×2 |

## Wave curve and the paper check

`waveBudget(n) = round((30 + 18n + 2.4n²) × rhythm × difficulty.directorBudget)`,
`waveHpScale(n) = 1 + 2.4 (n/19)²`,
`stratagemBudget(n) = round((4 + 1.5n) × (0.5 + cunning))` from wave 3 (×1.25 on the finale).

`paperModel()` plays a mission on paper: a threat point is 22 hull; one flux invested in towers
removes 11.5 hull per wave (≈ 0.22 blended DPS/flux × ~52 s; an anchor that keeps Warden below 1, not a measurement); the player
invests 90% of lifetime income and calls half the waves early. **Pressure** = hull fielded ÷ hull
the paper player can remove. Below 1 an unremarkable defense holds; above 1 the player needs what
the paper ignores — mazing (×1.5–2 path), Stasis (up to ×2.4 time in range), Beacon marks, counters
and abilities.

Pressure by difficulty, 20-wave mission (budget, stratagem budget and wealth shown for Warden):

| Wave | Budget (warden) | Strat. budget | Hull × | Wealth | recruit | warden | veteran | nightmare |
|---|---|---|---|---|---|---|---|---|
| 1 | 30 | 0 | 1.00 | 450 | 0.07 | 0.14 | 0.26 | 0.37 |
| 2 | 50 | 0 | 1.01 | 544 | 0.10 | 0.20 | 0.35 | 0.50 |
| 3 | 76 | 7 | 1.03 | 674 | 0.12 | 0.25 | 0.42 | 0.61 |
| 4 | 106 | 9 | 1.06 | 844 | 0.15 | 0.28 | 0.48 | 0.69 |
| 5 | 157 | 10 | 1.11 | 1060 | 0.18 | 0.35 | 0.59 | 0.85 |
| 6 | 166 | 12 | 1.17 | 1342 | 0.16 | 0.31 | 0.51 | 0.73 |
| 7 | 224 | 13 | 1.24 | 1650 | 0.19 | 0.36 | 0.59 | 0.85 |
| 8 | 274 | 15 | 1.33 | 2032 | 0.21 | 0.38 | 0.63 | 0.89 |
| 9 | 328 | 16 | 1.43 | 2482 | 0.22 | 0.40 | 0.66 | 0.93 |
| 10 | 433 | 18 | 1.54 | 3003 | 0.26 | 0.47 | 0.77 | 1.09 |
| 11 | 414 | 19 | 1.66 | 3648 | 0.23 | 0.40 | 0.65 | 0.92 |
| 12 | 518 | 21 | 1.80 | 4293 | 0.26 | 0.46 | 0.75 | 1.06 |
| 13 | 592 | 22 | 1.96 | 5062 | 0.28 | 0.49 | 0.78 | 1.11 |
| 14 | 670 | 24 | 2.12 | 5925 | 0.29 | 0.51 | 0.82 | 1.16 |
| 15 | 843 | 25 | 2.30 | 6887 | 0.34 | 0.60 | 0.96 | 1.35 |
| 16 | 773 | 27 | 2.50 | 8045 | 0.29 | 0.51 | 0.82 | 1.15 |
| 17 | 932 | 28 | 2.70 | 9157 | 0.34 | 0.58 | 0.94 | 1.32 |
| 18 | 1030 | 30 | 2.92 | 10451 | 0.35 | 0.61 | 0.98 | 1.37 |
| 19 | 1132 | 31 | 3.15 | 11869 | 0.37 | 0.64 | 1.02 | 1.43 |
| 20 | 1424 | 41 | 3.40 | 13414 | 0.44 | 0.77 | 1.22 | 1.72 |

Warden climbs from 0.14 to 0.77 with visible spikes on waves 5/10/15 and relief after each; Recruit
never passes 0.44; Veteran reaches 1 on wave 19 and ends at 1.22; Nightmare first passes 1 on wave 10, stays
above it from wave 12 and ends at 1.72. A 10-wave mission follows the same first nine rows and ends on a 0.48 finale
(budgets depend on waves actually played, because that is what the player's wealth depends on).

The paper check only shows the shape of the curve. How hard a difficulty really is comes from the
balance bot: judge every change with `tools/balance` (its README holds the targets and the measured ladder).

## Economy

- **Start flux**: `MissionDef.startFlux` (recommended `BASE_START_FLUX` = 450: four Sentries, or
  Sentry + Scorch + Stasis) × difficulty multiplier + `startFluxAdd`.
- **Bounty**: `EnemyDef.bounty` (= threat) × difficulty × `bountyMult` × (1 + Beacon `bountyPct`);
  elites ×2.25. `killBounty()`.
- **Interest**: every 10 s, `floor(min(flux, 2500) × rate)`,
  `rate = difficulty.interest × interestMult × (0.25 + 0.75 × coresHome / coresTotal)`.
  1000 banked on Warden with all cores home = 12 flux per tick, ~100 per wave.
- **Wave clear**: `(40 + 12n) × difficulty.bounty`, ×1.25 flawless (no core lost, all home).
- **Early call**: `secondsSkipped × (1.5 + 0.15n)` flux, plus 4 score per second.
- **Sell**: 75% of flux actually spent (+10 points with Salvage Rights; 0 under No Refunds). `sellValue()`.
- **Elites**: hull ×2.5, shield ×1.5, +1 armor, bounty and threat ×2.25; from wave 6;
  chance `min(0.25, (n − 4) × 0.012 × (0.5 + cunning)) + eliteChanceAdd`.
- **Score**: `(10·threatKilled + 200·wavesCleared + 100·flawlessWaves + 4·earlySeconds
  + [victory](3000 + 1500·coresKept)) × difficultyMult × Π mutator scoreMult`.
- **Medals**: gold = every core kept, silver ≥ 60%, bronze = any victory.
- **Insight**: `base × medal (0.5/0.75/1) × difficulty (0.75/1/1.5/2) × (repeat ? 0.25 : 1) × mutators`,
  min 1 on a win. `missionInsightBase(i) = 4 + floor(i/3)` gives 74 Insight for a gold Warden
  campaign against a 132-point tree.
- **Cores** (`CORE_RULES`): hang 1.5 s, drift home at 2.2 m/s (Drone tow ×2–3, Recall Pulse ×6),
  grab radius 2.5 m; carriers move at 90% speed, and a boss loses another 20% per core (`SIM_RULES.bossCarrySlow` in `src/sim/rules.ts`).

## Stratagems

Costs come out of `stratagemBudget()`; first wave is 1-based here.

| Stratagem | Cost | First wave (of 20) | Params |
|---|---|---|---|
| Shield Escort | 10 | 6 | shield 70, regen 10, radius 8, duration 25 |
| Decoy Feint | 6 | 4 | count 8, interval 0.35, lead 6 |
| EMP Storm | 16 | 10 | radius 12, duration 4, warning 2.5 |
| Spore Fog | 10 | 7 | radius 14, duration 20, rangeMult 0.65 |
| Burrow Strike | 14 | 13 | count 2, surfaceCells 3, warning 3 |
| Air Raid | 12 | 7 | wisps 5, mantas 1, mantaMinWave 12, interval 0.6 |
| Blitz | 8 | 5 | speedMult 1.5, duration 8 |
| Relay Runners | 9 | 6 | count 3, looseCores 1, delay 1.5, timeout 30 |
| Tower Hex | 7 | 8 | duration 6, warning 1.5 |
| Enrage | 8 | 9 | threshold 0.25, speedMult 1.35 |

## Effect keys

| Key | Combine | Meaning |
|---|---|---|
| `towerDamageMult` | mul | Multiplies all tower and drone damage (not Warden abilities). |
| `towerRangeMult` | mul | Multiplies tower range (auras and drone leash included). |
| `towerFireRateMult` | mul | Multiplies fire rate (divide fireInterval; continuous attacks multiply damage instead). |
| `towerCostMult` | mul | Multiplies build and upgrade cost of every tower. |
| `towerCostPerTower` | add | Each tower already standing adds this fraction to build/upgrade costs (0.05 = +5% per tower). |
| `towerLimit` | set | Maximum number of towers the Warden may have at once (0 = unlimited). |
| `buildTimeMult` | mul | Multiplies build and upgrade time. |
| `sellRefundAdd` | add | Added to SELL_REFUND (clamped to 0–1). |
| `noSell` | flag | Towers cannot be sold. |
| `enemyHpMult` | mul | Multiplies enemy hull hp. |
| `enemySpeedMult` | mul | Multiplies enemy move speed. |
| `enemyArmorAdd` | add | Flat armor added to every enemy. |
| `enemyShieldMult` | mul | Multiplies enemy shield pools (native, aura-granted and stratagem-granted). |
| `enemyRegenPct` | add | Every enemy regenerates this fraction of max hull per second (0.015 = 1.5%/s). |
| `waveBudgetMult` | mul | Multiplies the threat budget of every wave (and scripted group counts). |
| `stratagemBudgetMult` | mul | Multiplies the stratagem budget of every wave. |
| `eliteChanceAdd` | add | Added to the per-group elite chance (see eliteChance()). |
| `interWaveTimeMult` | mul | Multiplies the countdown between waves. |
| `bountyMult` | mul | Multiplies kill bounty. |
| `interestMult` | mul | Multiplies the interest rate. |
| `startFluxAdd` | add | Flux added to the starting bank (after the difficulty multiplier). |
| `waveBonusMult` | mul | Multiplies wave-clear and early-call bonuses. |
| `coreCountSet` | set | Overrides the number of Ember cores (0 = use the map value). |
| `coreCountAdd` | add | Cores added to the map value (ignored when coreCountSet is active). |
| `coreReturnSpeedMult` | mul | Multiplies how fast loose cores float home. |
| `abilityCooldownMult` | mul | Multiplies Warden ability cooldowns. |
| `abilityPowerMult` | mul | Multiplies Warden ability damage and effect durations. |
| `fogOfWar` | flag | Enemies are hidden unless inside a tower's range (Beacons count); wave preview is withheld. |
| `night` | flag | Forces a night environment for the mission (render-side; pair with towerRangeMult for the gameplay cost). |
| `damageMult_<DamageType>` | mul | Multiplies all damage of one damage type (towers, drones and abilities). |
| `towerDamageMult_<TowerKind>` | mul | Multiplies damage of one tower kind. |
| `towerCostMult_<TowerKind>` | mul | Multiplies build and upgrade cost of one tower kind. |

## Mutators

| Name | id | Score | Effects |
|---|---|---|---|
| Fog of War | `fog_of_war` | ×1.25 | fogOfWar 1 |
| Iron Chorus | `iron_chorus` | ×1.3 | enemyArmorAdd 4, enemyShieldMult 1.25 |
| Glass Embers | `glass_embers` | ×1.5 | coreCountSet 1 |
| Rich Veins | `rich_veins` | ×0.8 | startFluxAdd 200, bountyMult 1.35, interestMult 1.25, enemyHpMult 1.15 |
| No Refunds | `no_refunds` | ×1.15 | noSell 1 |
| Swift Tide | `swift_tide` | ×1.3 | enemySpeedMult 1.25, interWaveTimeMult 0.6 |
| Night Raid | `night_raid` | ×1.25 | night 1, towerRangeMult 0.85, stratagemBudgetMult 1.5 |
| Tower Tax | `tower_tax` | ×1.2 | towerCostPerTower 0.05 |
| Undying Chorus | `undying_chorus` | ×1.25 | enemyRegenPct 0.015 |
| Paragons | `paragons` | ×1.2 | eliteChanceAdd 0.2, bountyMult 1.1 |
| Skeleton Crew | `skeleton_crew` | ×1.3 | towerLimit 12, towerDamageMult 1.25 |
| Crescendo | `crescendo` | ×1.35 | waveBudgetMult 1.3, waveBonusMult 1.25 |
| Static Skies | `static_skies` | ×1.1 | damageMult_electric 1.35, damageMult_energy 0.75, abilityCooldownMult 1.25 |
| Heavy Embers | `heavy_embers` | ×1.2 | coreReturnSpeedMult 0.5 |

## Tech

Each branch: root (3) → two tier-2 perks (5 each) → tier 3 (8) → capstone (12) = 33 Insight.

| Branch | Perk | Cost | Requires | Effects |
|---|---|---|---|---|
| ordnance | Tungsten Cores | 3 | — | damageMult_kinetic 1.08 |
| ordnance | Plasma Tuning | 5 | Tungsten Cores | damageMult_thermal 1.08, damageMult_energy 1.08 |
| ordnance | Shaped Charges | 5 | Tungsten Cores | damageMult_explosive 1.1, damageMult_seismic 1.1 |
| ordnance | Capacitor Lattice | 8 | Plasma Tuning | damageMult_electric 1.1, towerFireRateMult 1.04 |
| ordnance | Kill Solution | 12 | Shaped Charges + Capacitor Lattice | towerDamageMult 1.06, towerRangeMult 1.04 |
| engineering | Prefab Mounts | 3 | — | buildTimeMult 0.8 |
| engineering | Salvage Rights | 5 | Prefab Mounts | sellRefundAdd 0.1 |
| engineering | Sentry Doctrine | 5 | Prefab Mounts | towerCostMult_sentry 0.9, towerDamageMult_sentry 1.05 |
| engineering | Support Foundry | 8 | Salvage Rights | towerCostMult_beacon 0.88, towerCostMult_stasis 0.88, towerCostMult_dronebay 0.88 |
| engineering | Lean Logistics | 12 | Sentry Doctrine + Support Foundry | towerCostMult 0.95 |
| hearth | Ember Tithe | 3 | — | startFluxAdd 50 |
| hearth | Compound Yield | 5 | Ember Tithe | interestMult 1.15 |
| hearth | Homing Lattice | 5 | Ember Tithe | coreReturnSpeedMult 1.2 |
| hearth | Bounty Ledger | 8 | Compound Yield | bountyMult 1.05, waveBonusMult 1.15 |
| hearth | Spare Ember | 12 | Homing Lattice + Bounty Ledger | coreCountAdd 1 |
| command | Quick Uplink | 3 | — | abilityCooldownMult 0.9 |
| command | Focused Strike | 5 | Quick Uplink | abilityPowerMult 1.15 |
| command | Staging Time | 5 | Quick Uplink | interWaveTimeMult 1.15 |
| command | Signal Discipline | 8 | Focused Strike | stratagemBudgetMult 0.9 |
| command | Warden's Authority | 12 | Staging Time + Signal Discipline | abilityCooldownMult 0.88, abilityPowerMult 1.1 |

## What is stubbed / not decided here

- Balance is fitted to a bot (`tools/balance`), not to people. No human playtest has checked it yet.
- `towerNominalTargets` and `PAPER` are assumptions for the tables, not sim rules.
- `timeToKill` ignores travel time, turn rate, jamming, boss phase refills and overkill.
- Status durations that belong to an attacker live in that attacker's `params`; anything not listed
  there or in `COMBAT_RULES` / `CORE_RULES` (targeting priorities, drone pathing, spawn spacing,
  wave duration) is the sim's and the director's to decide.
- The number tables above are written by `npx tsx src/data/readme.gen.ts` (`--check` only reports stale
  rows). Run it after changing a number. The prose, role column and resist table are kept by hand.
