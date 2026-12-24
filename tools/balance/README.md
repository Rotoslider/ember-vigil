# tools/balance: the bot plays, we count

Headless and deterministic. The player is `src/sim/bot` (`createBot(sim, { skill, seed })`, call `act()` once per tick);
it only uses the public `Sim` API and `sim.state`, so it works in the browser too (attract mode).

```
npx tsx tools/balance/run.ts --mission sample --diff warden --skill competent --seeds 5 --leaks --detail
npx tsx tools/balance/run.ts --mission c2m1 --pairs --seeds 6        # a mission against its targets (below)
npx tsx tools/balance/run.ts --mission c2m1 --diff veteran --skill competent --seeds 1 --trace   # play by play
npx tsx tools/balance/run.ts --mission study --pairs --seeds 4       # 17 maps: use this to judge data changes
npx tsx tools/balance/run.ts --mission study --pairs --set DIFFICULTY.veteran.enemyHp=1.35,TOWERS.rail.levels.0.cost=320
npx tsx tools/balance/worth.ts towers  --share 0.3 --diff nightmare  # is each tower worth its cost?
npx tsx tools/balance/worth.ts enemies --share 0.3 --diff nightmare  # does each enemy cost what it threatens?
npx tsx tools/balance/run.ts --help
```

- **Missions**: `sample`, `gen:<archetype>[:size[:seed]]`, `study`, `campaign`, or a mission id. An id loads
  `src/content/missions/authored/<id>.ts` (`map`, `waves`) when it exists; otherwise a *stand-in* is generated from the
  brief (`--stand-in` forces that). Stand-ins check the roster and pacing, not the level design.
- **Waves**: `script` missions run as written; `adaptive` ones go through `AdaptiveDirector`, `unbound` ones through
  `HeuristicDirector`, one wave ahead as in the game. No LLM. `--director` overrides.
- **Tech**: none by default; `--tech plausible` gives campaign missions the perks their Insight could have bought.
- **`--set`** changes number fields of the data tables for that run only. `--tune` does the same for the bot profile.
- Runs are spread over worker threads: about 340 runs in 1.5 to 4 minutes on 12 cores, depending on what else is running.
  `--json file` writes full records (per wave, tower and enemy).
- Four seeds are noisy: ±1 win and ±1 core mean nothing. Different maps vary far more than seeds do.

## Skill levels

| | novice | competent | expert |
|---|---|---|---|
| Hands | an action every 3 s | 1.2 s | 0.5 s |
| Judgement error | large, plus favourite bad corners | small | almost none |
| Knows counters | vaguely (35%) | well (92%) | exactly |
| Reads the wave preview | no, learns from what it has seen | yes | yes |
| Saves for the right tower | 16 s of patience | 60 s | 60 s |
| Support towers | undervalues them | mostly right | right |
| Upgrades mid-fight | yes | waits for a lull | waits for a lull |
| Abilities | 3.5 s late, half of them missed | 1.4 s, some missed | 0.4 s |
| Mazes, early calls, targeting modes, selling | no | no | yes |

Nobody cheats: the levels differ in the numbers in `src/sim/bot/skills.ts` only.

## Targets

| Difficulty | Bot | Target |
|---|---|---|
| Recruit | novice | wins (≥ 95%) with most cores (≥ 70%) |
| Warden | competent | wins (≥ 95%), loses a core or two in a third of the games (80 to 95% kept) |
| Veteran | competent | on the edge: 75 to 90% wins, about 60% kept |
| Nightmare | expert | survives barely: 60 to 80% wins, under half the cores |
| Nightmare | competent | loses more often than it wins |

Use `--pairs` for exactly these five rows.

## Measured (study set, 17 maps × 4 seeds, 20 waves)

| Difficulty | Bot | Current data: wins / cores / flawless | With the patch: wins / cores / flawless |
|---|---|---|---|
| Recruit | novice | 100% / 94% / 79% | 97% / 74% / 40% |
| Warden | competent | 100% / 98% / 91% | 99% / 85% / 65% |
| Veteran | competent | 100% / 90% / 72% | 84% / 59% / 24% |
| Nightmare | competent | 90% / 69% / 44% | 51% / 27% / 3% |
| Nightmare | expert | 100% / 88% / 69% | 72% / 43% / 13% |

**Current data is too easy from Warden up.** The order of the ladder is right; the steps are too small.

Per map with the patch (wins, cores kept). Generated maps are medium, number = seed:

| map | recruit novice | warden comp. | veteran comp. | nightmare comp. | nightmare expert |
|---|---|---|---|---|---|
| sample | 4/4 64% | 4/4 88% | 2/4 28% | 1/4 11% | 2/4 29% |
| serpentine:4 | 4/4 42% | 4/4 59% | 1/4 12% | 0/4 0% | 0/4 0% |
| serpentine:21 | 4/4 94% | 4/4 100% | 4/4 97% | 4/4 82% | 4/4 100% |
| spiral:4 | 4/4 100% | 4/4 100% | 4/4 97% | 3/4 21% | 3/4 54% |
| spiral:21 | 4/4 92% | 4/4 100% | 4/4 72% | 3/4 50% | 4/4 50% |
| crossroads:4 | 2/4 25% | 4/4 56% | 0/4 0% | 0/4 0% | 0/4 0% |
| crossroads:21 | 4/4 83% | 4/4 100% | 4/4 59% | 3/4 36% | 4/4 46% |
| twin_lanes:4 | 4/4 92% | 4/4 100% | 4/4 100% | 4/4 57% | 4/4 79% |
| twin_lanes:21 | 4/4 61% | 4/4 59% | 3/4 34% | 2/4 7% | 1/4 7% |
| open_field:4 | 4/4 56% | 4/4 100% | 4/4 69% | 1/4 14% | 2/4 14% |
| open_field:21 | 4/4 47% | 3/4 47% | 3/4 31% | 0/4 0% | 4/4 39% |
| islands:4 | 4/4 67% | 4/4 62% | 4/4 56% | 0/4 0% | 2/4 18% |
| islands:21 | 4/4 67% | 4/4 72% | 4/4 56% | 1/4 4% | 3/4 39% |
| gauntlet_loop:4 | 4/4 100% | 4/4 100% | 4/4 59% | 3/4 43% | 4/4 64% |
| gauntlet_loop:21 | 4/4 100% | 4/4 100% | 4/4 100% | 4/4 54% | 4/4 89% |
| ring:4 | 4/4 92% | 4/4 100% | 4/4 72% | 3/4 36% | 4/4 54% |
| ring:21 | 4/4 75% | 4/4 100% | 4/4 62% | 3/4 39% | 4/4 54% |

The map matters more than one step of difficulty. `crossroads:4` and `serpentine:4` are brutal, `gauntlet_loop:21` and
`serpentine:21` are gentle; skirmish generation has no notion of map difficulty yet.

## recommended-data.patch

`git apply tools/balance/recommended-data.patch` (not applied). `src/data` tests pass with it. Five assertions in
`src/sim/combat.test.ts` and `src/sim/sim.test.ts` hard-code old numbers (stasis slow ×2, quake damage, elite hp, sentry
Mk II cost) and need updating, as do the generated tables in `src/data/README.md`.

| Edit | Why |
|---|---|
| Mk II / Mk III cost about −20% / −25% (Rail III −14%, Sentry III and Drone Bay II/III about −10%) | Every upgrade was a worse deal than one more Mk I, so bots built 50 to 60 towers and hardly upgraded. Now 40 to 45 towers and about 50% more upgrades |
| Scorch range 10/11.5/13 → 11/12.5/14, damage +13% | Worst earner in play: at 10 m a unit is in reach for a few seconds only |
| Quake damage +15% | Weakest damage tower but Scorch in the earlier forced-mix runs; enemies that never bunch up are out of its reach |
| Stasis cost 160 → 140, range +1 m, slow 30/42/55 → 35/46/58% | Removing it *improved* the expert's result at the old price |
| Manta threat and bounty 28 → 31 | Waves shifted toward Mantas hurt more than any other kind |
| `hpGrowth` 0.9 → 2.4 (hull × 3.4 at wave 20, was 1.9) | The defence compounds faster than the old curve: with decent play almost nothing but the boss was a threat late in a mission |
| Enemy hull: Recruit 0.8 → 0.75, Veteran 1.2 → 1.35, Nightmare 1.4 → 1.65 | The ladder above. Warden stays the 1.0 reference |
| `PAPER.killHpPerFluxPerWave` 5.5 → 11.5 | Only re-anchors the paper check so Warden stays below 1. It is not a measurement |

Tower worth with the patch (Nightmare expert, 34 games each, outcome 0–1, error ±0.03 to 0.05). "30%" forces that share
of the flux into the tower; "12%" is a fairer test for specialists:

| | free mix | arc | rail | dronebay | quake | lance | mortar | sentry | scorch | stasis | javelin | beacon |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 30% | 0.73 | 0.72 | 0.72 | 0.69 | 0.67 | 0.66 | 0.66 | 0.64 | 0.64 | 0.63 | 0.61 | 0.56 |
| 12% | 0.73 | | | | 0.73 | | 0.72 | | 0.69 | 0.69 | 0.68 | 0.69 |

No tower beats the free mix (none is dominant) and none is useless. Sentry matters more than this shows: without it the
early game collapses (15 wins of 40 in an earlier ban test, against 39).

Enemy worth with the patch (30% of the threat moved to one kind; lower = hurts more than its price): husk, brood, shade 0.78,
dart, warder 0.77, mender, thrall 0.76, hexer, burrower, wisp 0.75, *as scripted 0.74*, skitter 0.73, manta 0.69,
crusher 0.67. Only Manta and Crusher stand out, both within about two errors; Crusher 100 → 108 is worth trying next.

## Things the bot taught us

- **The first flyers are the first killer.** With surges on wave 5 a dozen or more Wisps arrive at once (tier 4); a player with ground-only
  towers loses every core in one wave. Preview and VESTA should shout about it.
- **Husks before Lances.** c1m3's stand-in (Husks, four tower kinds) is lost by the expert on Nightmare and mostly lost by the
  competent bot on Veteran, before and after the patch. Go easy on early Husks when authoring it.
- **Bosses are the main leak.** On most maps nothing else reaches the Hearth, then the Cantor walks out with three cores.
- Other campaign stand-ins are easier than the study set (Nightmare 90% wins); the authored maps and waves must add the bite.

## Calibrating the bot

`FIELD_FACTOR` in `src/sim/bot/model.ts` turns paper rate of fire into expected damage. It was fitted by comparing predicted with
dealt damage over 40 `--random-kinds` games, then nudged by hand (Scorch down, Rail and Mortar less far up) where that made the bot win more. If tower mechanics change a lot, compare `--random-kinds --detail` tables before
and after and adjust. Judge any change to the bot on `study`, never on one map: several "improvements" on five maps
turned out worse on seventeen.

## Limits

- The bot does not micro-manage: no targeting changes in a fight, no selling to refund, no holding flux for interest.
- Mazing is greedy and only pays on some maps. It never builds a maze in a corner nobody walks through.
- The numbers were taken while the machine and the tree were shared; the sim may have moved since. Re-measure before
  arguing about a few percent.
