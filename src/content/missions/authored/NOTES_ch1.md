# Chapter 1 authored missions: notes

- Status: maps c1m1, c1m2, c1m3 done (validateMap: no errors, no warnings); waves playable; balance tuning in progress.
- The three .ts files are plain literals: edit them directly. (They were first written by a scratch emitter, which is not in the repo.)
- Trap: a group WITHOUT an `elite` field is rolled for elites by the sim (`fromScript` in src/sim/waves.ts), the whole group
  at once, from wave 5 or so. "No elites" in a brief therefore needs `elite: false` on every group. All groups here set it.
- The sim ROUNDS `count * enemyCount` (3 stays 3 on Veteran, 4 on Nightmare); `scaleScriptedPlan` in src/director rounds UP.
- Husk waves: pay the player first (Skitters, Thralls), then send the Husk. The other way round nobody can afford the answer.
- Balance is final for this pass (12 seeds per row, table in each file header). Left: look at c1m1 and c1m3 in the real game
  (c1m2 was checked: it reads well). The app took minutes to load while the machine was at load 80; use --timeout 300000.
