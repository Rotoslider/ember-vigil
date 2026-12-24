# Chapter 3 notes (c3m1 to c3m3)
Status: done. Maps hand-drawn, valid, and looked at in the real game; waves balanced with the bot (8 seeds, tables in the file headers).
The files are plain literals: edit them directly, then re-run `npx tsx tools/balance/run.ts --mission <id> --pairs --seeds 8`.

What moved the results, strongest first
- Where the air lanes run. A lane over the ground defence is free kills; a lane that keeps off it makes the player build for the sky.
- Wisp and Manta flights and elites in the second half. Their debuts stay small and announced.
- Early waves on Nightmare: one more Husk or Shade in waves 2 to 5 decides the game.
- What did not work: more ground units (they pay their own bounty), tighter spawn intervals (splash likes them), a shorter road.

Known deviations
- Late waves are above the Warden budget curve (finales 1.3 to 1.7 times): at budget the bots walked through them.
- c3m2 and c3m3 on Veteran are won 8 of 8 (target 75 to 90%); c3m2 keeps 79% of its cores there (target about 60%).
- c3m3: the competent and expert bots seldom stop the Seraph before it takes its two cores.
- validateMap warns on c3m1 (north road 35 steps, comfortable 37) and c3m3 (west road 40, comfortable 41; the pads of the northern
  arc do not cover the default route, on purpose: they serve the long way round and the air lanes).
