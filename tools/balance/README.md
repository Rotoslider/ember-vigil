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
npx tsx tools/balance/run.ts --mission c4m3 --pairs --bosses         # how each boss ended
npx tsx tools/balance/run.ts --mission c3m1 --diff veteran --skill competent --seeds 3 --llm
npx tsx tools/balance/run.ts --mission campaign --pairs --seeds 8 --json out.json && npx tsx tools/balance/report.ts out.json
npx tsx tools/balance/report.ts out.json --seeds               # wins by mission, then every seed, the worst first
npx tsx tools/balance/run.ts --help
```

- **Missions**: `sample`, `gen:<archetype>[:size[:seed]]`, `study`, `campaign`, or a mission id. As the game launches them, with the
  compensation for the ground: `skir:<archetype|any>:<size>:<seed>[:biome[:h<hull>]]` (whole arsenal; `skir<n>:` what n won missions unlock), `daily:<yyyy-mm-dd>`,
  `exp:<campaign.json>#<n>` (mission n of an ATLAS campaign). `gen:` and `study` are the older skirmish without it. An id loads
  `src/content/missions/authored/<id>.ts` (`map`, `waves`) when it exists; otherwise a *stand-in* is generated from the
  brief (`--stand-in` forces that). Stand-ins check the roster and pacing, not the level design.
- **Waves**: exactly the game's. `play.ts` runs the game's own `WavePlanner` (`src/game/comms/planner.ts`) with the LLM off and the
  mission's own `directorMode`; a wave is planned when the one before it starts. `balance.test.ts` checks this against the game's
  director module. The first line of the output says what planned the waves. `--director script|adaptive|heuristic` overrides
  (`heuristic` ignores the mission contract).
- **`--llm`** asks the live LLM director through the real server on :8787, as the game does with the setting on. The sim stands still
  while it thinks; the game's 15 s limit applies, and the first line counts the waves that fell back. 5 to 10 s a wave, two runs
  at a time: use few seeds. Nothing is cached, and the LLM is not deterministic.
- **Tech**: none by default; `--tech plausible` gives campaign missions the perks their Insight could have bought.
- **`--set`** changes number fields of the data tables (and `SIM_RULES.x`) for that run only. `--tune` does the same for the bot profile.
- Runs are spread over worker threads: about 340 runs in 1.5 to 4 minutes on 12 cores, depending on what else is running.
  `--json file` writes full records (per wave, tower and enemy).
- Four seeds are noisy: ±1 win and ±1 core mean nothing. Different maps vary far more than seeds do.
- A mission that is fine on average can still have one seed that is a wall. Each record holds `firstLossWave` and `lastLossWave`
  (the wave in play when the first and the last core left the map), and `report.ts --seeds` lists every run by them: the most cores
  lost first, then the earliest first loss, whether the battle was won or not. With n seeds, one game is 1/n of a cell.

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

## Campaign

The ladder of all 13 missions, the LLM sample and the boss measurements are in [CAMPAIGN.md](CAMPAIGN.md).

## Study set today (17 maps × 4 seeds, 20 waves)

Measured again on 2026-12-23 after the mission contract (counter-picks only from kinds the script has introduced, planned when
the wave before starts) and the boss carry slow. The older tables below were taken before both.

| Difficulty | Bot | wins / cores / flawless | the same without the boss slow |
|---|---|---|---|
| Recruit | novice | 99% / 83% / 57% | 99% / 75% / 38% |
| Warden | competent | 100% / 91% / 78% | 100% / 87% / 66% |
| Veteran | competent | 94% / 74% / 49% | 94% / 65% / 25% |
| Nightmare | competent | 66% / 44% / 21% | 63% / 33% / 3% |
| Nightmare | expert | 75% / 54% / 34% | 72% / 44% / 12% |

Generated maps are easier than they were: the contract is worth about 6 points of wins on Veteran and for the competent bot on Nightmare,
the boss slow about 4 to 11 points of cores. Veteran and Nightmare skirmishes are now above their targets.

## Measured before that (study set, 17 maps × 4 seeds, 20 waves)

| Difficulty | Bot | Before the patch: wins / cores / flawless | Patch alone | Shipped (patch + Crusher 108 + Wisp tier 3) |
|---|---|---|---|---|
| Recruit | novice | 100% / 94% / 79% | 97% / 74% / 40% | 99% / 77% / 44% |
| Warden | competent | 100% / 98% / 91% | 99% / 85% / 65% | 100% / 85% / 63% |
| Veteran | competent | 100% / 90% / 72% | 84% / 59% / 24% | 88% / 59% / 21% |
| Nightmare | competent | 90% / 69% / 44% | 51% / 27% / 3% | 56% / 30% / 1% |
| Nightmare | expert | 100% / 88% / 69% | 72% / 43% / 13% | 71% / 43% / 13% |

The old data was too easy from Warden up. The shipped data meets every target except the last one: the competent bot
still wins about half of its Nightmare games (50.5% over 272 games, seeds 1 to 16) where it should lose more than it wins.

Per map with the shipped data (wins, cores kept). Generated maps are medium, number = seed:

| map | recruit novice | warden comp. | veteran comp. | nightmare comp. | nightmare expert |
|---|---|---|---|---|---|
| sample | 4/4 61% | 4/4 72% | 4/4 41% | 1/4 4% | 2/4 29% |
| serpentine:4 | 4/4 53% | 4/4 75% | 2/4 25% | 0/4 0% | 0/4 0% |
| serpentine:21 | 4/4 100% | 4/4 100% | 4/4 97% | 4/4 64% | 4/4 82% |
| spiral:4 | 4/4 100% | 4/4 100% | 4/4 97% | 4/4 61% | 4/4 82% |
| spiral:21 | 4/4 89% | 4/4 100% | 4/4 66% | 4/4 57% | 3/4 46% |
| crossroads:4 | 4/4 50% | 4/4 47% | 1/4 3% | 0/4 0% | 0/4 0% |
| crossroads:21 | 4/4 83% | 4/4 100% | 4/4 81% | 4/4 46% | 4/4 54% |
| twin_lanes:4 | 4/4 97% | 4/4 100% | 4/4 88% | 4/4 75% | 4/4 79% |
| twin_lanes:21 | 4/4 64% | 4/4 62% | 4/4 41% | 0/4 0% | 1/4 14% |
| open_field:4 | 4/4 58% | 4/4 100% | 4/4 53% | 0/4 0% | 1/4 14% |
| open_field:21 | 3/4 39% | 4/4 59% | 3/4 31% | 0/4 0% | 3/4 32% |
| islands:4 | 4/4 67% | 4/4 62% | 3/4 44% | 0/4 0% | 2/4 25% |
| islands:21 | 4/4 67% | 4/4 72% | 3/4 41% | 3/4 32% | 4/4 32% |
| gauntlet_loop:4 | 4/4 92% | 4/4 100% | 4/4 56% | 4/4 36% | 4/4 57% |
| gauntlet_loop:21 | 4/4 100% | 4/4 100% | 4/4 97% | 4/4 64% | 4/4 89% |
| ring:4 | 4/4 100% | 4/4 97% | 4/4 78% | 3/4 25% | 4/4 54% |
| ring:21 | 4/4 92% | 4/4 100% | 4/4 69% | 3/4 39% | 4/4 50% |

(Before the ground was evened out; see `docs/SKIRMISH.md`.) The map matters more than one step of difficulty. `crossroads:4` and `serpentine:4` are brutal, `gauntlet_loop:21` and
`serpentine:21` are gentle; `rateGround()` (src/mapgen/rating.ts) now evens that out for `skir:` missions and in the game.

## recommended-data.patch

Applied to `src/data`; the file is kept as a record. The sim tests that hard-coded old numbers now read the tables, and
`src/data/readme.gen.ts` rewrites the tables in `src/data/README.md`.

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
crusher 0.67. Only Manta and Crusher stand out, both within about two errors.

## After the patch

**Crusher threat and bounty 100 → 108: shipped.** `worth.ts enemies --only crusher --seeds 4` (68 games a row): the Crusher mix
went from 0.65 to 0.70 ± 0.03, with the scripted mix at 0.71 and 0.72.

**Wisp tier 4 → 3: shipped.** The debut moves from the wave-5 surge to wave 4. Adaptive director, 51 games a row:

| | first flight, tier 4 → 3 | cores lost in that wave |
|---|---|---|
| Warden, novice | 9.1 → 4.2 wisps | 0.16 → 0.02 |
| Veteran, competent | 6.4 → 3.4 | 0.41 → 0.02 |
| Nightmare, competent | 5.4 → 3.5 | 0.90 → 0.14 |

Tiers 5 and 6 brought bigger first flights (9 to 16). The largest debut at tier 3 is still 11, and the HeuristicDirector
(unbound) can open with 30 or more at any tier: data has no way to cap a count, that needs a rule in `src/director`.

**A harder Nightmare: tried, not shipped.** 272 games a cell (seeds 1 to 16), error about ±3 points:

| Nightmare only | competent wins | expert wins |
|---|---|---|
| as shipped (budget 1.25, count 1.2) | 50.5% | 71% |
| budget 1.4, count 1.35 | 47.5% | 69% |
| budget 1.5, count 1.45 | 50.5% | 68% |
| hull 1.65 → 1.75 | 44% | 61% |

A bigger budget pays for itself in bounty and does nothing measurable; lower interest (0.004 to 0.005) did not either in smaller
runs. The study set is adaptive, so it does not test `enemyCount`, which only scales scripted waves. Hull is the lever that
works, but 1.75 puts the expert at the bottom of its 60 to 80% band; around 1.70 is the value to try if this row matters.

## Things the bot taught us

- **The first flyers are the first killer.** At tier 4 up to 20 Wisps debuted in the wave-5 surge; a player with ground-only
  towers loses every core in one wave. Tier 3 makes it a handful on wave 4 (see above). Preview and VESTA should shout about it.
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
