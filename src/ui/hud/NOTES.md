# HUD — running log
Done: every must-have in docs/briefs/ui-hud.md, README, tests. Looked at 720p, 1080p, 1920x1200 and 4K over the painted
backdrop, and at 1080p over the real world. Driven with real mouse + keyboard in Chrome.
Fixed on the way: class names clashed with src/ui/screens (`.ev-core`), so everything here is `ev-hud*` / `ev-h-*`.
Not done: seen only on the mock bridge, never with the real game session (src/game had no implementation yet).
Phase 2: checked in real battles (c1m1, c1m2, c3m3) at 1080p and 4K; see ../NOTES.md.
