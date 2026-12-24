# src/ai working log

State: all must-haves of docs/briefs/ai-brains.md are done, tested (ai.test.ts) and measured (README.md, "Measured").
client.ts belongs to the server engineer.

Findings
- The model multiplies badly: director groups use `share` (percent of budget), counts are computed in chorus.ts.
- It drops cue brackets: toLine() accepts "warm\ntext" as well as "[warm] text".
- Mission dialogue calls run in parallel: 92 s became about 65 s for five missions.

Next, if anyone continues
- Try real mission contexts once src/game fills WaveContext and GameDigest; tune GAP/cooldowns in advisor.ts by ear.
- `think: true` for the director is wired (LlmDirectorOptions.think) but not measured.
