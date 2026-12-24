# c5m1 notes
- Map hand-drawn (no generator seed): wheel 44x32, 3 arms, NE stair, SW stair, hub lvl 0, rear dock south. Passes validateMap.
- Sources for iteration: scratchpad c5m1/ (gen.ts -> edit.ts -> emit.ts, waves.ts). The .ts file is self-contained; edit it directly if those are gone.
- Next: bot (--director script and default heuristic), screenshot.
- Screenshot looked at: route reads clearly, layout good. Nearly on the ladder with --director script (Warden 6/6 83%, Veteran 6/6 43%, NM expert 6/6 41%).
- Bosses are the leak (Seraph 2 cores, Cantor 3). Seraph exit lane made longer so it can be shot down while carrying.
- DONE: final bot numbers are in the header of c5m1.ts. Taunts dropped on waves 0/12/18/19 (scripted beats speak there).
- Open: Recruit novice keeps about 60% of cores (target 70%); Veteran wins every game (target 75-90%) but keeps 39%.
- "Second-line Seraph only on Veteran+" cannot be written in one WavePlan list; wave 19 has Mantas instead.
