# Chapter 3 notes (c3m1 to c3m3)
Status: second tuning pass done (24 Dec). Maps unchanged. The files are plain literals: edit them directly, then re-run
`npx tsx tools/balance/run.ts --mission <id> --pairs --seeds 16`. The tables are in the file headers.

## How the numbers were taken
- Waves were tuned on seeds 1 to 16 (c3m2 also saw 17 to 32). The header tables are seeds 33 to 64, on which nothing was chosen.
- That mattered: with every cell of c3m2 "met" on seeds 1 to 16, seeds 17 to 32 came out easier (Warden 99%, Veteran 76% kept, expert
  14/16). Check a tuned mission on seeds it has not seen: `--seed0 65`.
- Harness as of 24 Dec, about 02:00, with the working tree's sim (new target leading in `src/sim/towers.ts`, Beacon order) and Nightmare
  hull 1.75. The aim fix alone moved cells by up to two or three wins of 16. Tables older than that do not compare.
- A group added in front of others shifts their elite rolls. Insert at the end or set `elite` when you compare two versions.

## What changed and why
- **c3m1**: elite Husks on the north road (the shortest) in waves 6, 8 and 11 from Warden up. They are the only thing found that costs the
  competent bot a core on Warden; more Wisps, elite Wisps and elite Warders did nothing there.
- **c3m2**: Recruit gets about half of the flyers of waves 8 to 11 (elite Wisps in the "rest" wave 10 once took ten cores from a novice;
  that flight is never elite now). Warden and Veteran get company for the Manta in wave 7 and elite Wisp flights in 11 and 13.
  Extra ground units, elite Husks included, did nothing on this map: the basin eats them.
- **c3m3**: Veteran has one Husk fewer in wave 3. The second Wisp flight of the finale now arrives with the Seraph, when she has hushed the
  towers at the cage. Finale locked (it used to get Tower Hex and Air Raid on top of the boss). Nightmare: the finale's Crusher is elite.
- `lockStratagems` on the debuts and rests that must stay readable: c3m2 waves 2 and 6, c3m3 waves 5, 14 and 15.

## Still off target (64 seeds: seeds 1 to 32 are partly tuned on)
- Warden, c3m1 and c3m3: 95% kept, on the edge of the band. On the fresh 32 seeds a core was lost in only 2 (c3m1), 5 (c3m2) and 6 (c3m3)
  games, where a third is wanted. Next: one more elite Husk in c3m1 wave 6 for Warden alone, or a third Manta in c3m3 wave 8.
- Veteran wins too often in c3m2 (61/64) and c3m3 (60/64); the cores kept are right (70% and 60%).
- c3m1 on Nightmare is close to hopeless for the competent bot (1/64, out around wave 8). Allowed by the target; the losses are the Husks of waves
  4 to 8. `maxDifficulty: 'veteran'` on one of them would soften it, but the expert row (48/64) is at its upper half already.
- Some Warden groups are larger than Veteran's (elite flights in c3m2, elite Husks in c3m1). Veteran's director adds its own; only somebody
  who compares the two previews would notice.
- The Seraph: on Warden nearly always shot down on her way out, on Veteran in about one game of ten, on Nightmare never.

## Live LLM (Veteran, competent bot, seeds 1 and 2)
c3m1 2/2 wins, 2 and 6 of 8 cores; c3m2 2/2, 7 and 9 of 9 (before the third Manta of wave 7); c3m3 2/2, 5 and 2 of 8. It wrote 73 of 86 waves, the rest timed out
on a busy machine. Two games each only show that it stays inside the mission's shape, not how hard it is.

## Lasting lessons
- Where the air lanes run decides most: a lane over the ground defence is free kills.
- What does not work: more ground units (they pay their own bounty), tighter spawn intervals (splash likes them), a shorter road.
- Late waves are above the Warden budget curve on purpose; at budget the bots walked through them.
- validateMap warns on c3m1 (north road 35 steps, comfortable 37) and c3m3 (west road 40, comfortable 41; the pads of the northern
  arc do not cover the default route, on purpose: they serve the long way round and the air lanes).
