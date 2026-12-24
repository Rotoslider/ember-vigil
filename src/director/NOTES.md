# src/director: running log

## 2026-12-23, director-campaign (docs/briefs/director-campaign.md): the authored wave is the contract
Done
- `contract.ts` (who may do what, by `directorMode`), `respend.ts` (the only code that changes an authored wave), `contract.test.ts`.
  The planner of the game, the LLM and `tools/balance` go through them. Rules in README.md, "The mission contract".
- Scaling, difficulty gates and elite rolls: one function, `authoredWave()` in `src/data/authored.ts`, called once by the sim.
  Before, the game already scaled once (the sim's rounding to nearest); `scaleScriptedPlan` rounded up but nothing in the game called it.
- New fields work: `SpawnGroup.minDifficulty/maxDifficulty`, `WavePlan.lockStratagems`, `MissionDef.bannedStratagems`. No mission uses them yet.
- `WaveContext.roster` (optional, new in `src/core/types.ts`): the kinds introduced so far. `missionContext()` fills it, not the sim.

What was wrong
- `unbound` without the LLM played generic heuristic waves; with it, bosses only.
- `adaptive` counter-picks were filtered by unlock tier, not by the author's debuts, and a rest could get an Air Raid.
- The LLM got the generic wave budget in `adaptive` missions (rests grew to full waves) and could drop everything but the boss.
- The harness planned a wave when the one before it was *cleared*; the game plans when the one before it *starts*, so the director
  knows less than the bots' numbers assumed.
- Re-spending ran the author's own groups through the generic repair, which compressed long waves and trimmed big ones.

Decisions worth knowing
- The LLM does not rewrite an adaptive wave and get judged afterwards: it only ever proposes counter-picks for the share it may
  re-spend. So hostile or confused replies cannot break the wave, and LLM and offline play differ by at most that share.
- Bosses do not count toward the share. A finale with a Cantor changes less than it used to.
- Skirmishes and expansions follow the same rules with their generated scripts. An `unbound` skirmish without the LLM is therefore
  the generated script with counter-picks now, not `HeuristicDirector`.

Next, if anyone continues
- A designer pass over CAMPAIGN.md. Good first uses: `minDifficulty: 'nightmare'` groups in chapters 2 and 3, `lockStratagems` on tuned finales.
- `HeuristicDirector` is only reached for waves without a script (endless play past the script) and `--director heuristic`.
