# Local game server

A small `node:http` server (no runtime dependencies beyond `tsx`) that sits between the browser and
the optional AI services, keeps save data on disk and hosts the production build.

```bash
npm start               # server + build from dist/ on http://127.0.0.1:8787 (Vite dev if there is no build)
npm start -- --dev      # server + Vite dev with hot reload (5173, or the next free port)
npm run dev:server      # server only
npx vitest run server   # tests, against fake services
npx tsx server/smoke.ts # every endpoint against the real services, on port 8799
```

## Playing without the AI services

Nothing here is required. With no LLM, TTS or STT the calls answer 503 at once (or after a timeout if
an address is configured but dead) and the client returns `null`; callers then use their scripted
fallback. The committed config points at the author's LAN, so elsewhere either switch the services off:

```bash
EV_LLM_URL=off EV_TTS_URL=off EV_STT_URL=off npm start
```

or point them at your own in `config/ai.local.json`. Any OpenAI-compatible LLM server works. With no
game server at all, the client's store keeps everything in localStorage.

## Configuration

`config/ai.config.json`, overlaid by `config/ai.local.json` (same shape, only the keys you change),
overlaid by the environment. Read at startup.

| Variable | Overrides |
|---|---|
| `EV_LLM_URL`, `EV_LLM_MODEL`, `EV_LLM_KEY` | `llm.baseUrl` (including `/v1`), `llm.model` (`auto` = first chat model listed), `llm.apiKey` |
| `EV_TTS_URL` | `tts.baseUrl` |
| `EV_STT_URL`, `EV_STT_FORMAT` | `stt.url` (full endpoint), `stt.format` (`choom` or `openai`) |
| `EV_PORT`, `EV_HOST` | `server.port` (8787), `server.host` (127.0.0.1) |
| `EV_DATA_DIR` | where `cache/` and `store/` live (default `data/`) |

`off` or an empty value in a URL variable disables that service. Further optional keys, with defaults
in `config.ts`: `tts.concurrency` (1), `tts.maxCacheMb` (4096; the baked script needs about 700), `stt.model`, `stt.apiKey`.

There is no authentication. The server listens on loopback and refuses foreign `Origin` and `Host`
headers; setting `EV_HOST` to a LAN address exposes the store and the AI services to that network.

## Endpoints

The contract is the comment at the bottom of `src/core/ai.ts`. Errors are `{error}` with a 4xx/5xx status.

| Endpoint | Notes |
|---|---|
| `GET /api/status` | Probes with 2.5 s timeouts, cached 10 s; `?refresh=1` probes again. |
| `POST /api/chat` | Beyond the contract: `think` (default false) and `timeoutMs`; the reply has `truncated: true` if it hit `maxTokens`. 503 off, 504 timeout, 502 other failures. |
| `POST /api/tts` | WAV with `X-Cache: hit\|miss`, `X-TTS-Engine: expressive\|plain` and `X-TTS-Key` (cache file name). Beyond the contract: `background: true` (nobody is waiting: requests without it go first and promote a waiting one for the same line). |
| `POST /api/stt` | Raw audio body with its `audio/*` type. |
| `/api/store`, `/api/store/:key` | URL-encode the key. One JSON file per key in `data/store/`. An unreadable file answers 422 and is copied to `<file>.damaged`. |
| `GET /api/metrics` | LLM calls per `tag`: outcomes, average and p95 latency, tokens. Not in the contract. |
| anything else | `dist/`, with `index.html` for extensionless paths. |

### Behaviour worth knowing

- **Thinking.** LM Studio honours only `reasoning_effort: "none"`; `"low"` and
  `chat_template_kwargs.enable_thinking` still think. Both fields are sent when `think` is false, for
  other backends' sake. One short call took 1.7 s with thinking and 0.5-0.7 s without. `think: true`
  adds 4096 tokens to `maxTokens` so that reasoning cannot use up the answer.
- **JSON mode** asks for `json_schema` with a bare object schema (LM Studio rejects `json_object`). A
  backend that answers 400 is tried with fewer optional fields. What worked is remembered if the 400 named a field, else for a
  minute ("Model unloaded."), and forgotten when a reply comes back empty.
- **Retry**: once, only when the connection fails. A browser that aborts also cancels the LLM call.
- **TTS cues** go to the expressive engine as `[cue] text`, cut to three words (the bridge drops
  longer ones). The plain engine never sees brackets.
- **TTS takes**: the expressive engine always gives the same clip for the same input. Lines it gets wrong have another input in
  `config/voice-takes.json`, written by `npm run voices -- --retake 6` (docs/VOICES.md).
- **TTS fallback**: expressive, then plain. After two failures in a row expressive rests for 60 s. A
  line spoken by the fallback, including the bridge's own, is cached as plain, so it gets its
  expressive take on a later request.
- **TTS load**: identical requests share one synthesis and the bridge gets one at a time, since its
  engines are single-stream. Cached lines play even while the bridge is down.

## Browser client (`src/ai/client.ts`)

```ts
const ai = createAiClient();                    // base = '/api'
const plan = await ai.chat({ messages, json: true, tag: 'director', timeoutMs: 15_000 });
if (plan?.json) { /* validate it: any object can come back */ }
const wav = await ai.tts({ text: 'North gate breached.', speaker: 'vesta', cue: 'urgent' });
```

- Nothing throws; failures are `null` or `false`.
- `chat` with `json: true` still returns the text when no object could be parsed; check `.json`.
- To let the model think, pass a `ThinkingChatRequest` (`think: true`) and a longer `timeoutMs`.
- `store` mirrors to localStorage. Changes made while the server is away are sent when it returns, and
  win over the server's copy. `set` returns true if either place accepted the value.
- `get` also gives `null` when the server is away and nothing is mirrored. What is written after that has never seen the server's
  document, so it does not replace it: `createAiClient(base, { reconcile: { key: merge } })` joins the two (profile and nemesis memory
  do), and without a rule the server's document is kept under `backup:<key>`. `remove` always removes.
- A document the server can no longer read (422) or, for the keys in `restore` (the profile), no longer has is taken from the mirror.
  So deleting `data/store/profile.json` does not reset a browser that has played: use Settings, Reset profile.
- `tts` takes a `signal` (`SpeechRequest`).
- `extractJson(text)` is exported for other LLM text.
