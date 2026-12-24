# src/director — wave planning

Pure and deterministic: no DOM, no three.js, no clock; the only randomness is `Rng(ctx.seed)`.
Imports `src/core` and `src/data` only. Tests: `npx vitest run src/director`.

## Public API (`index.ts`)

| Export | Purpose |
|---|---|
| `planCost(plan) → { threat, stratagem }`, `groupCost(g)` | Price in `WaveContext.budget` / `stratagemBudget` units |
| `validateWavePlan(raw, ctx) → { plan, issues, ok }` | Any JSON (or text containing JSON) → legal plan. Never throws |
| `HeuristicDirector` | Adaptive opponent without an LLM |
| `ScriptedDirector` | `ctx.scripted` verbatim, else heuristic |
| `AdaptiveDirector` | Authored wave with a cunning-scaled share re-spent on counter-picks |
| `missionContext(ctx, mission, 'baseline' \| 'llm')` | The sim's report narrowed to what the mission allows |
| `baselinePlan(ctx, mission)` | The wave without the LLM, by `directorMode`. Pass the sim's context |
| `validateAdaptation(raw, ctx) → { plan, issues, ok }` | LLM reply → authored wave with legal counter-picks. Never throws |
| `authoredRoster`, `isRest`, `stratagemKinds`, `respendShare`, `respendPurse`, `maxAddedStratagems` | The pieces of the contract |
| `scaleScriptedPlan(plan, difficulty, extra?)` | An authored plan as it runs at a difficulty, for tools without a sim |
| `generateScriptedWaves(opts) → WavePlan[]` | Baseline script. `rhythm` (`RHYTHMS`), `lead` (`THEME_NAMES`) and `shuffle` give it a character; without them it is what it always was |
| `describePlan(plan)`, `previewOf(plan, accuracy, rng)`, `totalEnemies(plan)` | Logs/LLM text, Warden intel, unit count |
| `analyzeDefense(ctx) → DefenseProfile` | Named insights, per-kind weakness, lane appeal (useful in an LLM prompt or for advisor intel) |
| `isFirstFlight(ctx)`, `FIRST_FLIGHT_CAP` | Has the Warden ever been sent a flyer; most flyers in the first wave that has any |
| `usableStratagems(ctx)` | Allowed and unlocked this wave — offer only these to the LLM |
| `PLAN_LIMITS`, `maxWaveDuration(waveIndex)`, `minInterval(kind)`, `TAUNTS`, `pickTaunt` | Limits and Cantor lines |

All `plan()` methods here are synchronous.

```ts
const reply = await ai.chat({ json: true, tag: 'director', ... });
const { plan, issues, ok } = reply?.json
  ? validateWavePlan(reply.json, ctx)
  : { plan: new HeuristicDirector().plan(ctx), issues: ['timeout'], ok: false };
```

## The mission contract (`contract.ts`, `respend.ts`)

`MissionDef.directorMode` binds every director; the game's `WavePlanner`, the LLM and `tools/balance` all go through here.

| Mode | LLM off, late or useless | LLM on |
|---|---|---|
| `script` | as written | as written |
| `adaptive` | `AdaptiveDirector` | `validateAdaptation()` |
| `unbound` | `AdaptiveDirector` | `validateWavePlan()`: its own wave, inside `ctx.budget`, around authored bosses |

`respend()` is the only code that changes an authored wave, for both directors:
- At most 12 / 30 / 45 / 57% (Recruit to Nightmare) of the authored threat without bosses is taken out of the author's groups and
  spent on counter-picks. A fifth of every group and at least one unit stays; supports and bosses are not touched, nor is the
  timing of what stays.
- The total stays the author's, whatever the generic budget says (±10% is enforced; exceptions fall back to the script).
  A rest therefore stays a rest, and gets no stratagem that brings units (rest = under half the wave budget).
- Counter-picks come from `ctx.roster`: kinds the authored waves have brought up to this one, on this difficulty. Unlock tiers do not
  apply. Stratagems that would bring an unseen kind (Air Raid, Burrow Strike, Relay Runners, Decoy) wait as well.
- The first-flight cap applies to the finished wave.
- Authored stratagems always play. Up to 1 / 2 / 3 / 4 are added from what the stratagem budget leaves, none on a wave with
  `lockStratagems`, never one from `bannedStratagems`.

## Rules that are easy to miss

- **First flight.** Until the mission has sent its first flyer, `legalizeGroups(…, ctx)` caps the flyers of a wave
  (recruit 3, warden 4, veteran 6, nightmare 8), gives what they cost to the ground troops, and refuses `air_raid`.
  Heuristic, adaptive and LLM plans all pass through it; `ScriptedDirector` stays verbatim. "Ever sent" is
  `ctx.flyersSent`, which the sim fills: `enemyPerformance` covers the last wave only and is just the fallback.
  Pass `ctx` to `previewOf` as well, so those flyers are always announced, with their true count.
- **Difficulty scaling happens once**, in `authoredWave()` of `src/data`, which the sim calls. `ctx.scripted` from the sim is already
  scaled, gated and rolled for elites. Do not scale it again, nor what a director returns. `generateScriptedWaves` budgets already include the difficulty;
  pass `'warden'` if the result will go through `scaleScriptedPlan`.
- **`ok: false`** means the reply was unusable and `plan` is the heuristic one (`source: 'heuristic'`).
  Ordinary repairs keep `ok: true` and are listed in `issues`.
- **Underspending is not corrected.** A legal LLM plan that uses 20% of its budget stays that small;
  compare `planCost(plan).threat` with `ctx.budget` if you want to reject or retry it.
- **Enemy tiers are not enforced on LLM plans**, only `allowedEnemies` and the budget. Pass
  `availableEnemies(w, waveCount, mission.allowedEnemies)` as `allowedEnemies` to enforce them.
  Stratagem `minWave` and the elite first wave are enforced.
- **The budget can be exceeded in one case**: it cannot buy even one of the cheapest allowed unit.
  The plan is then a single unit, because a wave must not be empty.
- **Cell bounds.** `WaveContext` has no map size. Pass `{ ...ctx, mapSize: { width, height } }`
  (`SizedWaveContext`) for an exact check; otherwise the box around the entrances, Hearth, towers and
  kill zones is used, which can reject cells near the far edges.
- `ctx.entrances[].pathLength` is read as **cells**. It only affects stratagem timing and a small
  preference for short lanes.
- Boss waves in generated scripts use an elite champion when no allowed boss is unlocked and
  affordable, which is normal for missions shorter than about 14 waves.
- Generated scripts contain no stratagems: `generateScriptedWaves` is not told which are allowed.

## How the heuristic thinks

1. `analysis.ts` simulates every tower against every enemy kind with `timeToKill()` and compares
   the result with a balanced reference defence (`weakness`). It then adds named insights: damage
   types, open or over-guarded sky, guarded lane, kill zone, loose cores, slow fields, no Beacon,
   tower clusters, one dominant tower, last wave's best performer. With no towers yet, tower names
   found in `ctx.memory` stand in.
2. `composeGroups` picks a lead and one to three supporting kinds by weight, adds escorts, and
   schedules them as vanguard → main push → sting. Cunning scales how sharply insight bends weights.
3. `composeStratagems` picks up to 1/2/3/4 uses (Recruit → Nightmare) and times them to the main
   group's walk; tower-targeting ones only pick towers on the lane that group uses.
4. `reasoning` and `taunt` are built only from insights the final plan acts on.

With nothing learned (no towers, no memory) `AdaptiveDirector` returns the script unchanged.

## Not done

Weights in `analysis.ts` and `heuristic.ts` were tuned by reading plans; what they do in play is in `tools/balance/CAMPAIGN.md`. Lanes are approximated as straight lines from entrance to Hearth.
