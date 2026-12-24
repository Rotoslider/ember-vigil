# ui-menus: running log
Done: all 12 screens and parts/, unit tests, README. Driven in Chrome with real keyboard and mouse; checked for overflow at 1920x1080, 3840x2160, 2560x1080 and 1280x800 with the real tech and mutator tables.
Phase 2: narration, expansion state, biome loading done; see ../NOTES.md.

# AI services screen (docs/briefs/services-ui.md): finished 2026-12-24
Done: screen (`services/`), desk (`src/game/app/services.ts`), the browser's own speech (`src/ai/voice.ts`), truth pass, journey `services`, docs, `docs/progress/services.jpg`.
Checked with stand-ins, and once each with the owner's LM Studio and voice bridge. Never checked: a hosted provider with a real key; real browser voices and real browser
recognition (headless Chrome has no voices, and its recognition would have sent the microphone to Google).
Ideas: a button that installs Chrome's on-device recognition (`SpeechRecognition.install`); today it is used only when it is already there.
After two reviews (same day): `TypedKeys`, `lackOf`, `mayAsk`, a draft per provider, focus after Save/Undo/dialog/return, 12 px minimum, no save without key, address or model.
