# Working notes: player-chosen services (server side)

State: finished 2026-12-24.

Done
- Catalogue, key rules, adapters, hot swap, usage counters, endpoints, contract (`src/core/ai.ts`), client (`ai.services`)
- `config/ai.config.json` neutral; this machine's own values in `config/ai.local.json` (git-ignored)
- Tests: `server/services.test.ts` (each key rule was also broken on purpose once: a test failed every time)
- Checked on local services (LM Studio, a local voice server, a local transcriber): status, chat, sample, transcript, 3 baked lines hit, `npm run voices -- --dry` = 1229 baked
- Measured one mission (c2m1) and one ATLAS campaign; numbers in docs/AI_SERVICES.md

After three reviews (keys, documentation, robustness; 2026-12-24)
- Every fault in the code has a test in `server/faults.test.ts`, seen to fail on the code before (the two that froze the server were only timed
  there, with smaller inputs). Wording in the guide has none. Shared harness: `server/testkit.ts`
- Rules that no test guarded (serialized saves, rest of the expressive engine, queue, pruning, online lifetime...) now have one

After the newcomer's walk and the key hunt (2026-12-24)
- Vite: an allow-list instead of patterns with the folder's name in them; no CORS; no frames. Only the page's own origin may ask; JSON needs its content type
- A server the player entered is called by its host in every sentence. Keys without a known prefix are refused as address or model, unless the provider lists that model

For the screen
- `services.llm.roles[role]` in the status also has `state` and `problem`. `AiStatus.llm` is now true when any character has a working model, and
  `model` is then that one's. `services.llm.state` and `problem` are still about the main model (with it off: about those that have one).
  `modelReady(status, role)` in `src/core/ai.ts` answers for one character; ATLAS screens want `modelReady(ai, 'atlas')` instead of `ai.llm`
- `status(true)` no longer reaches online providers before their time (5 min, 30 s while down). After a save everything is asked anew
- New refusal: a key pasted into address, model or voice gives code `address`, `model` or `voice` with `field` `llm.address`, `llm.model`, `tts.cast`...
- A save that cannot be written: status 507, code `rejected`, a sentence. Presets anthropic, openrouter, groq and mistral now have a `note`
- `message` of a test with a `:free` OpenRouter model ends with the requests left today; lists stop at 2,000 entries and say so
- `detail` is only sent to a browser at the machine. `/api/services*` always is
- An empty model of a voice or hearing provider comes back as its default model

Next, if anybody asks for it
- A budget per device for players on other computers (EV_HOST)
- Hosted providers were never called: with a real key, check each preset once with Test (dialects in presets.ts are from documentation)
- Hearing: language hint (`language` / `languages[]`), ElevenLabs and Deepgram adapters
- One key for voices and hearing of the same provider (today it is entered twice)
