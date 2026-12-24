# Chapter 1 authored missions: notes

Done: c1m1, c1m2, c1m3. validateMap gives no errors and no warnings; all three were looked at in the real game. Bot tables are in
the file headers (12 seeds a row).

- The .ts files are plain literals: edit them directly.
- A group WITHOUT an `elite` field is rolled for elites by the sim (`fromScript` in src/sim/waves.ts), the whole group at once,
  from ELITE.firstWave on. "No elites" in a brief needs `elite: false` on every group. All groups here set it.
- The sim ROUNDS `count * enemyCount` (3 stays 3 on Veteran, 4 on Nightmare); `scaleScriptedPlan` in src/director rounds UP.
- Husk waves: pay the player first (Skitters, Thralls), then send the Husk. The other way round nobody can afford the answer.
- The camera looks from the south: a row of '#' south of a lane hides it. Use pads there (c1m3, row 8).
- Spawn intervals respect MIN_INTERVAL in src/director/limits.ts; "two abreast" is two groups a quarter second apart.
- Screenshots: edits anywhere in the tree reload the shared Vite page. Use a private Vite with `hmr: false, watch: null`.

Open: c1m1 is flawless for nearly every bot up to Nightmare. More bite needs a third enemy kind, a smaller start flux or waves over the budget.
