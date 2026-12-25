# audio NOTES
- done: effects, music, voice chains, dev page, tests, README. Verified numerically (offline renders + live run in headless Chrome).
- done (audio-check): `tools/audio-report.mjs` + `report.ts`; rebalanced to its targets, see docs/AUDIO_REPORT.md.
  Main finding: music was 4 LU louder than the effects, the alarm and "core lost" were inaudible in a heavy battle.
- battle logs live in data/audio-report/logs (git-ignored); the tool records them again when they are missing.
- next: tune by ear. The list of what to check first is at the top of docs/AUDIO_REPORT.md.
