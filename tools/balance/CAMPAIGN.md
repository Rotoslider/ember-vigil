# The campaign ladder

Measured 2026-12-24, after the second tuning pass of all five chapters, with Nightmare hull at 1.75 and the simulation as fixed by
the code review (Beacon mark independent of build order, Mortar leads its target, Shades re-cloak). The harness plays what the game
plays: each mission's own `directorMode` through the game's planner, LLM off, no tech perks. 16 seeds a cell on **seeds 65 to 80, which
no designer tuned on** (1,040 runs, 19 minutes on five threads). Repeat it with

```
npx tsx tools/balance/run.ts --mission campaign --pairs --seeds 16 --seed0 65 --bosses --json out.json
npx tsx tools/balance/report.ts out.json
```

**met** / **high** / **low** compare the player's result with the target: *high* means the mission is too easy at that row, *low* too hard.
Each cell shows wins, then cores kept. One win is 6 points at 16 seeds, so a cell one or two games off its band says little; the bottom
row and the cores are the steadier numbers.

| mission | Recruit, novice | Warden, competent | Veteran, competent | Nightmare, competent | Nightmare, expert |
|---|---|---|---|---|---|
| *target* | *wins ≥ 95%, kept ≥ 70%* | *wins ≥ 95%, kept 80 to 95%* | *wins 75 to 90%, kept 50 to 70%* | *wins < 50%* | *wins 60 to 80%, kept < 50%* |
| c1m1 (script) | 16/16 met, 100% met | 16/16 met, 100% **high** | 12/16 met, 64% met | 0/16 met, 0% | 12/16 met, 63% **high** |
| c1m2 (script) | 16/16 met, 100% met | 16/16 met, 100% **high** | 15/16 **high**, 78% **high** | 4/16 met, 10% | 8/16 **low**, 41% met |
| c1m3 (script) | 16/16 met, 99% met | 16/16 met, 89% met | 10/16 **low**, 31% **low** | 0/16 met, 0% | 11/16 met, 26% met |
| c2m1 (adaptive) | 16/16 met, 98% met | 16/16 met, 86% met | 13/16 met, 51% met | 1/16 met, 1% | 13/16 **high**, 45% met |
| c2m2 (adaptive) | 16/16 met, 94% met | 16/16 met, 94% met | 13/16 met, 61% met | 4/16 met, 13% | 10/16 met, 25% met |
| c2m3 (adaptive) | 16/16 met, 80% met | 16/16 met, 98% **high** | 16/16 **high**, 72% **high** | 5/16 met, 11% | 9/16 **low**, 27% met |
| c3m1 (adaptive) | 16/16 met, 95% met | 16/16 met, 88% met | 13/16 met, 54% met | 0/16 met, 0% | 15/16 **high**, 60% **high** |
| c3m2 (adaptive) | 15/16 **low**, 67% **low** | 16/16 met, 99% **high** | 15/16 **high**, 70% **high** | 4/16 met, 6% | 11/16 met, 42% met |
| c3m3 (adaptive) | 16/16 met, 92% met | 16/16 met, 98% **high** | 16/16 **high**, 54% met | 2/16 met, 2% | 8/16 **low**, 15% met |
| c4m1 (adaptive) | 16/16 met, 97% met | 16/16 met, 95% **high** | 15/16 **high**, 59% met | 2/16 met, 4% | 5/16 **low**, 13% met |
| c4m2 (adaptive) | 16/16 met, 81% met | 16/16 met, 95% met | 16/16 **high**, 59% met | 2/16 met, 2% | 7/16 **low**, 19% met |
| c4m3 (adaptive) | 16/16 met, 70% **low** | 16/16 met, 87% met | 16/16 **high**, 54% met | 1/16 met, 2% | 11/16 met, 33% met |
| c5m1 (unbound) | 16/16 met, 91% met | 16/16 met, 98% **high** | 15/16 **high**, 48% **low** | 4/16 met, 3% | 10/16 met, 16% met |
| all | 100% wins, 89% kept | 100% wins, 94% kept | 89% wins, 58% kept | 14% wins, 4% kept | 63% wins, 33% kept |

84 marks met, 22 high (too easy), 11 low (too hard).

All five difficulty rows meet their targets over the campaign as a whole:

| diff      |       bot | runs | wins | cores kept | flawless | waves | towers | upgrades |
|-----------|-----------|------|------|------------|----------|-------|--------|----------|
| recruit   |    novice |  208 | 100% |        89% |      66% |  100% |     47 |        7 |
| warden    | competent |  208 | 100% |        94% |      77% |  100% |     28 |        8 |
| veteran   | competent |  208 |  89% |        58% |      16% |   99% |     28 |        8 |
| nightmare | competent |  208 |  14% |         4% |       0% |   79% |     21 |        5 |
| nightmare |    expert |  208 |  63% |        33% |       8% |   95% |     27 |        7 |

Before the second pass the same rows read 98% / 87%, 100% / 95%, 91% / 68%, 34% / 19% and 83% / 55% (65 met, 41 high, 11 low).
Nightmare is now what it says: the competent bot loses it and the expert wins about two games in three while keeping a third of the cores.

### What is still off

- **Veteran is won a little too often in the later chapters** (16/16 in c2m3, c3m3, c4m2 and c4m3), while the cores kept there are
  in band: the mission is won, but it costs. More bite would push the cores below the floor, so this was left.
- **c1m3 on Veteran swings widely**: 10/16 and 31% kept here, 15/16 and 54% on the designer's seeds 1 to 16. It turns on whether the
  first single Husk is stopped, which is the lesson of the mission.
- **Nightmare for the expert is uneven**: c4m1 (5/16) and c4m2 (7/16) are below the band, c3m1 (15/16) above it. The bots hardly ever
  build a Quake (0 to 0.9 a game), although the c4m1 briefing tells the player to, and Burrowers take most of the cores there: a
  player who follows the briefing may find chapter 4 easier than this table says.
- **Warden is close to flawless** for the competent bot in c1m1, c1m2, c2m3, c3m2, c3m3 and c5m1 (98 to 100% kept; the target is a core or
  two lost in a third of the games). Moving Warden alone needed groups larger than Veteran's in places. If it feels too gentle to a
  person, the lever is the global step between Warden and Veteran in `src/data/difficulty.ts`, not the waves.
- **Recruit**: c3m2 (67%) and c4m3 (70%) sit at the floor. In c4m3 the Cantor leaves with three cores in every game, so 73% is the ceiling there.
- On Nightmare the adaptive director re-spends 57% of a wave and keeps buying a kind once it is introduced, which multiplies Burrowers
  in chapter 4. A cap per kind on counter-picks would let authors write Burrower waves there without cutting their own groups (not done).

Each mission file's header holds its designer's own table (16 to 32 seeds on seeds 1 to 64) and what each difficulty adds.

## Measured again with 100 seeds (2026-12-27): a note for a later retune

The game as published, nothing retuned since the ladder above. 100 seeds a cell (101 to 200), 6,500 runs, 21 minutes on six threads,
so one game moves a cell by one point. Wins of 100, then cores kept; **high** is easier than the target, **low** harder.

```
npx tsx tools/balance/run.ts --mission campaign --pairs --seeds 100 --seed0 101 --threads 6 --quiet --json out.json
npx tsx tools/balance/report.ts out.json --seeds
```

| mission | Recruit, novice | Warden, competent | Veteran, competent | Nightmare, competent | Nightmare, expert |
|---|---|---|---|---|---|
| *target* | *wins ≥ 95%, kept ≥ 70%* | *wins ≥ 95%, kept 80 to 95%* | *wins 75 to 90%, kept 50 to 70%* | *wins < 50%* | *wins 60 to 80%, kept < 50%* |
| c1m1 | 100, 100% | 100, 100% **high** | 94 **high**, 87% **high** | 8, 4% | 73, 56% **high** |
| c1m2 | 100, 100% | 100, 98% **high** | 81, 66% | 17, 8% | 52 **low**, 38% |
| c1m3 | 100, 99% | 100, 93% | 84, 48% **low** | 0, 0% | 79, 40% |
| c2m1 | 100, 100% | 100, 97% **high** | 96 **high**, 63% | 3, 0% | 75, 45% |
| c2m2 | 99, 92% | 100, 95% **high** | 90, 65% | 26, 12% | 56 **low**, 28% |
| c2m3 | 100, 84% | 100, 92% | 93 **high**, 65% | 18, 9% | 57 **low**, 31% |
| c3m1 | 100, 93% | 100, 91% | 87, 54% | 4, 1% | 69, 40% |
| c3m2 | 97, 72% | 100, 96% **high** | 93 **high**, 74% **high** | 20, 8% | 83 **high**, 50% **high** |
| c3m3 | 100, 89% | 100, 96% **high** | 95 **high**, 59% | 13, 3% | 59 **low**, 20% |
| c4m1 | 100, 95% | 100, 93% | 88, 56% | 31, 15% | 47 **low**, 25% |
| c4m2 | 100, 82% | 100, 97% **high** | 98 **high**, 69% | 22, 5% | 37 **low**, 14% |
| c4m3 | 100, 68% **low** | 100, 90% | 92 **high**, 52% | 15, 5% | 70, 27% |
| c5m1 | 100, 86% | 100, 98% **high** | 94 **high**, 48% **low** | 7, 1% | 65, 19% |
| all | 100% wins, 89% kept | 100% wins, 95% kept | 91% wins, 62% kept | 14% wins, 5% kept | 63% wins, 34% kept |

87 marks met, 21 high, 9 low. The first 20 of these seeds alone gave 83, 21 and 13: with 16 or 20 seeds a
cell, most single marks are within one game of their line, so judge a mission on 100.

What holds, and it is the step between difficulties, not single missions:
- **Warden is never lost** (1,300 of 1,300), and in 8 of 13 missions more cores are kept than its target allows.
- **Veteran is won too often** in 8 of 13 missions (91% overall); the cores kept are in band in most of them.
- **Nightmare is won too seldom by the expert bot** in 6 of 13 missions, and too often in c3m2.
- **c1m3 on Veteran is in band and not a wall**: 84 of 100 won. In 80 games the first core is lost by wave 3, to the single
  Husk the mission is built around, and 64 of those are still won; the other 20 are all won. All 16 losses begin with that
  core, and 13 of them fall on the last wave.
- No seed stands out: wins per seed over the 65 cells run from 40 to 55.

**The cells share their dice** (worked out from the same 6,500 runs on 2026-12-28). A run's seed feeds three sets of dice: each wave's
plan, from the seed and the wave number alone (`planSeed` and the seed of the wave's context in `src/sim/waves.ts`); the bot's own, from
the seed alone (`play.ts`); and the battle's running stream (each enemy's place in its lane, its speed, its ability timers), which two
games share only until they differ. Nothing is rolled when a mission is set up, and the map does not depend on the seed. The first two
sets are the same in every mission and every column, so the 65 games of one seed are not 65 separate games:
- Wins per seed go together between Veteran and the two Nightmare columns: r = 0.23 and 0.23 with Veteran, 0.21 between the two
  Nightmare bots. Recruit and Warden are won too nearly always to show anything.
- Most of it comes from different missions on the same seed (covariance 0.23 to 0.38) and less from the same mission (0.10 to 0.12),
  as dice that do not know the mission would give.
- Wins per seed spread with a standard deviation of 2.92, against 2.31 for 65 separate games. Seed 102 is the lowest: 40 of 65
  (Veteran 10 of 13, Nightmare 0 and 4). That is 2.7 deviations under the mean, about where the worst of a hundred seeds lands, and its
  first cores fall in the same waves as everyone's: an unkind run of rolls, not a fault.
- Each cell is still 100 different seeds, so every mark above stands. Inside one column the wins per seed spread 7%, 26% and 9% wider
  (Veteran, Nightmare competent, Nightmare expert) than separate games would, which 100 seeds cannot tell from chance.
- Not measured: which of the two shared sets carries it. A run in which every column has dice of its own would tell: a small change to
  `play.ts` and about fifteen minutes on six threads.

For a retune this is a help: compare two settings on the same seeds, and the shared dice cancel. Only do not read one column's hard
seeds as that column's own, nor count the marks of a row of cells as separate findings.

Left as it is for now. These are bots: the competent one is steadier than a new player, and Warden is where most people start. If it
is retuned, the lever is the step between the difficulties in `src/data/difficulty.ts`, not the waves. Try a step without changing
the game with `--set` (the commands at the top of the README), on `--mission study` first and then on the campaign with 100 seeds, and compare with this table.

## With the live LLM director

Measured before the second tuning pass (2026-12-23). During the pass each designer played two or three Veteran games per mission with
the live director: every one was won, and the waves kept each mission's shape.

A local language model with 35 billion parameters through the real server, competent bot, two runs at a time. The offline column uses the same seeds (1 to 3).

| mission | difficulty | LLM: wins, cores per seed | offline: wins, cores per seed | waves the LLM wrote |
|---|---|---|---|---|
| c2m2 | Warden | 3/3, 9 9 9 of 9 | 3/3, 9 9 9 | 39 of 39 |
| c2m2 | Veteran | 3/3, 9 5 9 of 9 | 3/3, 8 9 8 | 36 of 39 |
| c3m1 | Warden | 3/3, 8 8 8 of 8 | 3/3, 8 8 8 | 39 of 39 |
| c3m1 | Veteran | 2/3, 0 6 7 of 8 | 3/3, 6 8 8 | 39 of 39 |
| c4m1 | Warden | 3/3, 8 8 8 of 8 | 3/3, 7 8 8 | 40 of 42 |
| c4m1 | Veteran | 3/3, 8 6 4 of 8 | 3/3, 7 7 7 | 31 of 42 |

c3m1 on Veteran looked different, so six more LLM runs were made there (seeds 1 and 4 to 8):

| c3m1 Veteran | runs | wins | cores kept | per run |
|---|---|---|---|---|
| LLM | 9 | 6/9 | 50% | 0 6 7, 7 8 1 0 0 7 |
| offline | 8 | 8/8 | 78% | 6 8 8 7 6 2 7 6 |

- **Warden: no difference** in these samples. The LLM re-spends at most 30% there.
- **Veteran: the LLM is harder in c3m1, and it happens in the last two waves**, where nearly all its cores were taken. Both directors spend the same threat
  from the same kinds. The offline director spreads it over many small groups and adds a Decoy Feint; the LLM puts it into one or two
  large ones at the moment the author's push arrives (60 Skitters, 60 Darts, 10 elite Husks) and hexed the tower that kills most in every finale seen.
  With it the row meets the target (75 to 90% wins, about 60% kept) better than without. Nine runs are few: read it as "harder", not as a rate.
  c2m2 and c4m1 kept a core or so less on average than offline, which three seeds cannot tell from chance.
- Early waves on Recruit and some first waves on Warden have a share too small to buy anything: the LLM is not asked and the authored wave plays.
- 16 of 240 plans hit the 15 s limit and the baseline played, 11 of them in c4m1 on Veteran. Other work was using the same model and
  machine (server average 9.9 s a plan that evening, against 7 s measured alone), so a player alone should see fewer.
- Not measured with the LLM: Nightmare, Recruit, c5m1 (the only mission in which it writes whole waves), human players.

## Bosses that leave with the cores

**Why the Cantor nearly always walked out of c4m3** (from the sim, before the change):
- It heads for the nearest exit (exit flow field) at 90% speed, as any carrier: 2.25 m/s. 15 cells took it 24 s.
- It reached the Hearth with 54% of its hull on Warden and 72% on Veteran. In those 24 s it lost 16 to 18 points. At its hull thresholds it also refills its shield.
- Towers have no preference for carriers in their default mode. Making them prefer a boss with cores changed **nothing** (same wins and
  cores in all 48 runs): few towers stand along the exit, and those that do already shoot at it. Not adopted.
- Dropping its shield while it carries, alone, saved 1 of 8 in c4m3 on Warden. Not adopted.

**Change made**: a boss loses 20% of its speed for every core it carries (`SIM_RULES.bossCarrySlow` in `src/sim/rules.ts`): a Cantor with three cores
walks at 0.9 m/s, a Seraph with two flies at 1.7. The boss bar says "slowed by 3 cores", and the codex and the enemy cards mention it.
Competent bot, 24 seeds:

| | cores kept, before → after | wins | Cantor killed after taking cores | Seraph killed after taking cores |
|---|---|---|---|---|
| c2m3 Warden | 96% → 100% | 24/24 → 24/24 | 21 → 24 of 24 | |
| c2m3 Veteran | 63% → 76% | 22/24 → 22/24 | 0 → 11 of 24 | |
| c4m3 Warden | 67% → 83% | 24/24 → 24/24 | **0 → 13 of 24** | |
| c4m3 Veteran | 46% → 46% | 22/24 → 22/24 | 0 → 0 of 23 | |
| c5m1 Warden | 81% → 96% | 24/24 → 24/24 | 7 of 17 → 18 of 20 | 11 → 23 of 24 |
| c5m1 Veteran | 32% → 27% | 18/24 → 18/24 | 0 → 0 of 23 | 0 → 1 of 24 |

Other strengths in c4m3 (24 seeds, Cantor killed on Warden competent / Veteran expert): 0.15 gave 4 / 1, 0.2 gave 13 / 8, 0.25 gave 21 / 21.
0.2 makes it an even fight on Warden and keeps the Cantor frightening on Veteran. No win rate moved. c5m1 on Veteran kept slightly fewer
cores; the bosses still leave with theirs there, so this is probably chance (the games diverge after wave 13).

Still open: on Veteran the Cantor of c4m3 and both bosses of c5m1 arrive with 57 to 92% of their hull. No exit length makes up for that; it is a matter of
the missions (the exit's cover, the escort, what the player can afford by then), not of the rule. With the slow, c2m3 on Warden is flawless in every run.

### After the second tuning pass (seeds 65 to 80, 16 a cell)

`sent` is below 16 where the battle was lost before the boss wave.

| run                      |       boss | sent | died on the way in | reached | died on the way out | left with cores | hull at Hearth | hull at exit | exit s |
|--------------------------|------------|------|--------------------|---------|---------------------|-----------------|----------------|--------------|--------|
| c2m3 recruit novice      | Cantor w16 |   16 |                  0 |      16 |                   4 |              12 |            59% |          12% |    174 |
| c2m3 warden competent    | Cantor w16 |   16 |                  0 |      16 |                  15 |               1 |            51% |          24% |    122 |
| c2m3 veteran competent   | Cantor w16 |   16 |                  0 |      16 |                   6 |              10 |            60% |          20% |    144 |
| c2m3 nightmare competent | Cantor w16 |    7 |                  0 |       7 |                   0 |               7 |            76% |          52% |    124 |
| c2m3 nightmare expert    | Cantor w16 |   12 |                  0 |      12 |                   0 |              12 |            62% |          29% |    134 |
| c3m3 recruit novice      | Seraph w16 |   16 |                  0 |      16 |                  11 |               5 |            37% |          10% |     52 |
| c3m3 warden competent    | Seraph w16 |   16 |                  0 |      16 |                  16 |               0 |            28% |            - |      0 |
| c3m3 veteran competent   | Seraph w16 |   16 |                  0 |      16 |                   0 |              16 |            66% |          15% |     47 |
| c3m3 nightmare competent | Seraph w16 |    6 |                  0 |       4 |                   0 |               4 |            90% |          61% |     38 |
| c3m3 nightmare expert    | Seraph w16 |   15 |                  0 |      14 |                   0 |              13 |            83% |          61% |     41 |
| c4m3 recruit novice      | Cantor w17 |   16 |                  0 |      16 |                   0 |              16 |            63% |          29% |     69 |
| c4m3 warden competent    | Cantor w17 |   16 |                  0 |      16 |                  10 |               6 |            48% |          13% |     60 |
| c4m3 veteran competent   | Cantor w17 |   16 |                  0 |      16 |                   0 |              16 |            69% |          28% |     62 |
| c4m3 nightmare competent | Cantor w17 |    4 |                  0 |       4 |                   0 |               4 |            75% |          56% |     45 |
| c4m3 nightmare expert    | Cantor w17 |   16 |                  0 |      16 |                   0 |              16 |            75% |          47% |     52 |
| c5m1 recruit novice      | Seraph w13 |   16 |                  0 |      16 |                  15 |               1 |            76% |          10% |    132 |
| c5m1 recruit novice      | Cantor w20 |   16 |                  0 |      16 |                  14 |               2 |            31% |          10% |     50 |
| c5m1 warden competent    | Seraph w13 |   16 |                  0 |      16 |                  16 |               0 |            67% |            - |      0 |
| c5m1 warden competent    | Cantor w20 |   16 |                  3 |      13 |                  12 |               1 |            18% |           5% |     50 |
| c5m1 veteran competent   | Seraph w13 |   16 |                  0 |      16 |                   8 |               8 |            92% |          12% |    117 |
| c5m1 veteran competent   | Seraph w20 |   16 |                  0 |      16 |                  13 |               3 |            94% |          28% |     92 |
| c5m1 veteran competent   | Cantor w20 |   16 |                  0 |      16 |                   0 |              14 |            56% |          40% |     47 |
| c5m1 nightmare competent | Seraph w13 |   16 |                  0 |      16 |                   0 |              16 |            98% |          35% |    114 |
| c5m1 nightmare competent | Seraph w20 |    7 |                  0 |       6 |                   0 |               5 |           100% |          51% |     94 |
| c5m1 nightmare competent | Cantor w20 |    7 |                  0 |       6 |                   0 |               6 |            80% |          75% |     39 |
| c5m1 nightmare expert    | Seraph w13 |   16 |                  0 |      16 |                   0 |              16 |            99% |          37% |    114 |
| c5m1 nightmare expert    | Seraph w20 |   15 |                  0 |      15 |                   6 |               7 |            86% |          25% |     85 |
| c5m1 nightmare expert    | Cantor w20 |   15 |                  0 |      15 |                   0 |              11 |            82% |          69% |     41 |

On Warden the bosses are now nearly always killed on the way out (c2m3 15 of 16, c3m3 16 of 16, c4m3 10 of 16, c5m1 both). On Veteran the
Cantor of c4m3 and c5m1 still always leaves; the first Seraph of c5m1 is shot down in half the games since its exit lane was lengthened.
