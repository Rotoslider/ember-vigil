# The campaign ladder

> **Stale for Nightmare.** After this table was measured, Nightmare enemy hull went from 1.65 to 1.75 and the
> chapter designers began a second tuning pass. The final ladder replaces this file when they finish.

Measured 2026-12-23 with the harness that plays what the game plays: the missions' own `directorMode` through the game's planner,
LLM off, no tech perks, 8 seeds a cell (520 runs). Repeat it with

```
npx tsx tools/balance/run.ts --mission campaign --pairs --seeds 8 --bosses --json out.json
npx tsx tools/balance/report.ts out.json
```

**met** / **high** / **low** compare the player's result with the target: *high* means the mission is too easy at that row, *low* too hard.
Each cell shows wins, then cores kept. "About 60% kept" on Veteran is read as 50 to 70%. One win is 12 points at 8 seeds, so a single
win off target means little; the cores are the steadier number.

| mission | Recruit, novice | Warden, competent | Veteran, competent | Nightmare, competent | Nightmare, expert |
|---|---|---|---|---|---|
| *target* | *wins ≥ 95%, kept ≥ 70%* | *wins ≥ 95%, kept 80 to 95%* | *wins 75 to 90%, kept 50 to 70%* | *wins < 50%* | *wins 60 to 80%, kept < 50%* |
| c1m1 (script) | 8/8 met, 100% met | 8/8 met, 100% **high** | 8/8 **high**, 100% **high** | 8/8 **high**, 97% | 8/8 **high**, 100% **high** |
| c1m2 (script) | 8/8 met, 100% met | 8/8 met, 100% **high** | 7/8 met, 88% **high** | 1/8 met, 13% | 7/8 **high**, 47% met |
| c1m3 (script) | 8/8 met, 99% met | 8/8 met, 84% met | 7/8 met, 49% **low** | 0/8 met, 0% | 7/8 **high**, 54% **high** |
| c2m1 (adaptive) | 8/8 met, 100% met | 8/8 met, 100% **high** | 8/8 **high**, 85% **high** | 2/8 met, 6% | 8/8 **high**, 75% **high** |
| c2m2 (adaptive) | 8/8 met, 89% met | 8/8 met, 100% **high** | 8/8 **high**, 97% **high** | 5/8 **high**, 53% | 7/8 **high**, 66% **high** |
| c2m3 (adaptive) | 8/8 met, 97% met | 8/8 met, 100% **high** | 7/8 met, 69% met | 4/8 **high**, 25% | 8/8 **high**, 69% **high** |
| c3m1 (adaptive) | 8/8 met, 93% met | 8/8 met, 100% **high** | 8/8 **high**, 78% **high** | 0/8 met, 0% | 8/8 **high**, 73% **high** |
| c3m2 (adaptive) | 7/8 **low**, 61% **low** | 8/8 met, 100% **high** | 8/8 **high**, 74% **high** | 5/8 **high**, 17% | 8/8 **high**, 84% **high** |
| c3m3 (adaptive) | 7/8 **low**, 79% met | 8/8 met, 91% met | 6/8 met, 42% **low** | 3/8 met, 11% | 8/8 **high**, 45% met |
| c4m1 (adaptive) | 8/8 met, 96% met | 8/8 met, 98% **high** | 7/8 met, 73% **high** | 2/8 met, 16% | 3/8 **low**, 14% met |
| c4m2 (adaptive) | 8/8 met, 85% met | 8/8 met, 92% met | 7/8 met, 45% **low** | 2/8 met, 9% | 2/8 **low**, 11% met |
| c4m3 (adaptive) | 8/8 met, 59% **low** | 8/8 met, 79% **low** | 8/8 **high**, 56% met | 2/8 met, 4% | 6/8 met, 39% met |
| c5m1 (unbound) | 8/8 met, 78% met | 8/8 met, 94% met | 6/8 met, 26% **low** | 1/8 met, 2% | 6/8 met, 40% met |
| all | 98% wins, 87% kept | 100% wins, 95% kept | 91% wins, 68% kept | 34% wins, 19% kept | 83% wins, 55% kept |

65 marks met, 41 high (too easy), 11 low (too hard).

### What a designer should look at first

- **Too hard on Nightmare for the expert: c4m1 (3/8) and c4m2 (2/8).** Most of c4m1's losses come before its last waves (12.4 of 14 waves on average).
- **Too easy on Nightmare for the expert: chapters 2 and 3**, all six missions (7/8 or 8/8). c3m3 already leaves few cores, so there
  it is the wins only. `minDifficulty: 'nightmare'` groups can now add bite there without touching the other rows.
- **Warden is flawless for the competent bot in c1m1, c1m2, c2m1, c2m2, c2m3, c3m1 and c3m2** (target: a core or two lost in a third of the games).
- **Veteran**: c2m2 (97% kept), c2m1, c3m1 and c3m2 are too easy; c3m3, c4m2 and c5m1 keep too few cores (c5m1 26%: the Seraph takes two,
  the Cantor three, every time).
- **Recruit**: c3m2 (61%) and c4m3 (59%) cost a novice too many cores. `maxDifficulty: 'recruit'` twins of the heaviest groups, or
  `minDifficulty: 'warden'` on them, would change that row alone (not tried).
- c1m1 is flawless on every row, by design of its two enemy kinds.
- c4m3 on Warden is marked low at 79%; with 24 seeds it is 83%, which is on target.

## With the live LLM director

qwen/qwen4-35b-a3b through the real server, competent bot, two runs at a time. The offline column uses the same seeds (1 to 3).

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
