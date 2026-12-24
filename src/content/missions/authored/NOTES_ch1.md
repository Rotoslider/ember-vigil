# Chapter 1 authored missions: notes

Second tuning pass done (2026-12-24) for c1m1, c1m2 and c1m3. Maps unchanged. Bot tables are in the file headers (16 or 24 seeds a row,
measured with the game's own planner). All three are `directorMode: 'script'`: the LLM changes nothing here.

What changed:
- c1m1: elite Thralls from Veteran up in waves 5, 6 and 7, plus elite Skitters on Nightmare. It was flawless in every row; Recruit and Warden still are.
- c1m2: elite Darts from Veteran up (waves 8 and 9), one more Dart in the finale for everybody, 18 more Thralls in the finale on Warden only,
  a thinner last Thrall group on Nightmare only.
- c1m3: eight Thralls before the first Husk (wave 2) and the Husk ten seconds later. Fewer cores lost early on Warden and Veteran. Veteran keeps 54%
  (49% before, at 8 seeds: the gain itself is within noise).

What we learned:
- Extra Thralls are all or nothing: nothing leaks, or the whole Hearth is emptied. A few elite Darts cost a core or two per game. Use those
  to move "cores kept" and leave the crowd alone.
- In c1m2 on Warden, 40 more Darts, 8 elite Thralls or 2 Husks in the finale each changed nothing. Only a second Thrall file from the east gate did, and it all falls
  on seed 6: one core left with 18 or 20 of them, the game lost with 30.
- In c1m1 one elite Thrall more or less in the flood moves the Nightmare expert by about two wins in 16.
- A group WITHOUT an `elite` field is rolled for elites by the sim, the whole group at once, from ELITE.firstWave on. All groups here set it.
- The sim rounds `count * enemyCount` to the nearest unit: 5 is 6 on Veteran and on Nightmare, 6 is 7 on both.
- Husk waves: pay the player first (Skitters, Thralls), then send the Husk.
- The camera looks from the south: a row of '#' south of a lane hides it. Use pads there (c1m3, row 8).
- Spawn intervals respect MIN_INTERVAL in src/director/limits.ts (Thrall 0.5, Skitter and Dart 0.25); "two abreast" is two groups a quarter second apart.

Still off target:
- c1m1 is easy on Veteran (15/16, 76% kept) and for the Nightmare expert (13/16, 56%). Meant: it is the first mission.
- c1m2 on Warden is flawless in 23 of 24 games (96%). Next: a small leak before the finale, for instance through the east gate in wave 7.
- c1m2, Nightmare expert: 14/24 wins. The same seeds lose whatever is taken out of the finale (Skitters, half of the elite Darts or a Thrall group), so look at
  waves 6 to 8 or at the start flux before touching the finale again.
