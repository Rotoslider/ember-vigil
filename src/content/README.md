# src/content: campaign, dialogue, codex, barks, tips

Pure data plus a few helpers. No three.js, no DOM. Import from `src/content`. Story bible: `docs/STORY.md`.

| File | What |
|---|---|
| `types.ts` | `MissionScript`, `MissionDraft`, `MapBrief`, `WaveBrief`, `CodexEntry`, `Tip`, line helpers `vesta() rook() atlas() cantor() beat()` |
| `missions/chapterN.ts` | The hand-written drafts |
| `campaign.ts` | `CHAPTERS`, `MISSION_SCRIPTS`, `MISSION_SCRIPTS_BY_ID`, `CAMPAIGN_META`, `STARTING_TOWERS`, `STARTING_CODEX`, `missionFromScript()` |
| `barks.ts`, `barks/` | Offline line pools: `pickBark()`, `BarkPicker`, `BARKS`, `SITUATIONS` (each key documents when to fire it). `LineBag`: the lines a crew member brought for a moment are taken in turn, none again before all the others of that moment have been said, for the whole battle |
| `codex.ts`, `codex/` | `CODEX`, `codexEntry(id)`, `unlockedCodex(ids, category?)` |
| `tips.ts` | `TIPS`, `pickTip(rng, previous?)` |

## Building the playable campaign (next phase)

```ts
const def = missionFromScript(MISSION_SCRIPTS_BY_ID.c1m1, map, waves); // → MissionDef
```

Author `map` from `script.mapBrief` (`map.coreCount` must equal `mapBrief.cores`, because `coreLost { remaining }` beats
depend on it) and `waves` from `script.waveBrief` (`count`, `bossWaves` and `introduces` are binding, `notes` is intent).
The env of a hand-drawn map stands as it is (pass `authored = true`; `src/game/app/campaign.ts` does); `script.env` is
written over `map.env` only for generated maps and for authored ones without an env. Leave `fogDensity` out on caldera maps.

### Authored waves at run time

- **Scaling** happens once, in the sim: `count × enemyCount` to the nearest unit (3 stays 3 on Veteran and becomes 4 on
  Nightmare), never below one; bosses stay single.
- **Elites.** A group without an `elite` field is rolled by the sim from wave index `ELITE.firstWave` (5) on, the whole group at
  once, with a chance that grows with the wave and the difficulty. `elite: true` is always elite, `elite: false` never. The roll
  depends on the mission seed and the wave only and falls when the wave is resolved, one wave ahead: the preview, the
  directors' budget (an elite costs `ELITE.threatMult`) and the spawn all see the same result. Intel may miss a whole
  entry on the harder difficulties, but what it shows is truthful about elites.
- **`minDifficulty` / `maxDifficulty`** on a group: it exists only at or above / at or below that difficulty. Gating a group does
  not change its neighbours' elite rolls. Keep at least one ungated group in every wave (if none is left, the gates are ignored).
  A kind counts as introduced only on the difficulties where its group exists.
- **`lockStratagems: true`** on a wave: only the stratagems written there. **`bannedStratagems`** on a mission script: no director uses
  them, an authored wave still may.
- What a director may change in an `adaptive` mission: 12 / 30 / 45 / 57% of the fighting threat by difficulty, and 1 / 2 / 3 / 4
  more stratagems. See "The mission contract" in `src/director/README.md`.

- **All wave numbers are 0-based**, like `WavePlan.index`.
- `allowed*`, `insightReward` and codex unlocks are derived in `campaign.ts` from each draft's `unlocks`, `bosses` and
  `waveBrief.introduces`. Edit the draft. What a mission unlocks is available from the *next* mission.
- The last wave fires `victory`, not `waveClear`.
- Mute the Cantor (barks and director taunts) while `mission.index < CANTOR_SPEAKS_FROM_INDEX`.

## Barks

```ts
const picker = new BarkPicker();                       // one per mission
picker.pick('waveClear', 'rook', rng);                 // BarkLine | null
picker.pick('coreLost', null, rng, ['cantor']);        // anyone but the Cantor
picker.pick(enemySeen('brood'), null, rng);            // VESTA
picker.pick(towerBuilt('rail'), null, rng);            // ROOK
```

A `BarkLine` is a `DialogueLine`. A pool does not repeat its last n/2 lines. `null` means that speaker has nothing for
that situation (ATLAS never comments on flux). Campaign beats should win over barks when both fire at once. Use
non-gameplay randomness, so that chatter does not disturb the sim's seed.

## Adding lines

Prefix with `[cue]`: urgent, dry, warm, amused, grave, quiet, curious. No contractions, no em dashes, barks at most 150
characters. The tests enforce this, along with unlock order, legal triggers and codex completeness:
`npx vitest run src/content`.

Not here: map layouts, wave plans, expansion writing (LLM). Nothing is stubbed.
