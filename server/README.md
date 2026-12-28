# Local game server

A small `node:http` server (no runtime dependencies beyond `tsx`) that sits between the browser and
the optional AI services, keeps save data on disk and hosts the production build.

```bash
npm start               # server + build from dist/ on http://127.0.0.1:8787 (Vite dev if there is no build)
npm start dev           # server + Vite dev with hot reload (5173, or the next free port)
npm start 8900          # on another port than 8787
npm run dev:server      # server only
npx vitest run server   # tests, against fake services
npx tsx server/smoke.ts # every endpoint against the real services, on port 8799
```

Up to the `#`, these are the same in bash, the Command Prompt and PowerShell. The Command Prompt has no notes after a `#` and passes them
on as words: `npm start` leaves them out, other tools may not, so type a line only up to its `#` there. Lines with ` -- ` in them
differ between the shells: see "For developers" in the [README](../README.md).

## Playing without the AI services

Nothing here is required. A fresh clone has every service off and contacts nobody. With no LLM, TTS or STT the calls answer 503 at
once (or after a timeout if an address is configured but dead) and the client returns `null`; callers then use their scripted
fallback. With no game server at all, the client's store keeps everything in localStorage.

## Configuration

Players choose services on the AI services screen (player's guide: [docs/AI_SERVICES.md](../docs/AI_SERVICES.md)). Later layers win:

1. defaults in `config.ts`
2. `config/ai.config.json`, committed and neutral: no service, no address
3. `config/ai.local.json`, same shape, only the keys you change, ignored by git: this machine's own addresses
4. `<dataDir>/services.json`, written by the screen, applied at once
5. environment variables; the screen shows such a field as fixed

| Variable | Fixes |
|---|---|
| `EV_LLM_URL`, `EV_LLM_MODEL`, `EV_LLM_KEY` | `llm.baseUrl` (including `/v1`), `llm.model` (`auto` = first chat model listed, home servers only), `llm.apiKey` (used for the address in `EV_LLM_URL`, else for the one in the files, and for no other) |
| `EV_TTS_URL` | `tts.baseUrl` |
| `EV_STT_URL`, `EV_STT_FORMAT` | `stt.url`, `stt.format` (`choom` or `openai`) |
| `EV_PORT`, `EV_HOST` | `server.port` (8787), `server.host` (127.0.0.1) |
| `EV_HOST_NAMES` | `server.names`: names on the internet under which other devices open the game, separated by commas (see below) |
| `EV_DATA_DIR` | where `cache/`, `store/`, `services.json` and `usage.json` live (default `data/`) |
| `EV_CREW_FILE` | the file of the player's own crew (default `config/crew.local.json`, ignored by git; [docs/CREW.md](../docs/CREW.md)); `off` seats nobody |

`off` or an empty value in a URL variable disables that service. In the files, `llm.provider`, `tts.provider` and `stt.provider` name a
preset of `presets.ts` (`lmstudio`, `kokoro`, `groq`...); the address may then be left out if the preset has one. Without a provider, an
address means: a generic OpenAI-style server for `llm` and `stt`, a voice bridge that takes delivery cues (`choom`) for `tts`. Further optional keys, with
defaults in `config.ts`: `tts.concurrency` (1), `tts.maxCacheMb` (4096; the baked script needs about 700), `tts.prepareAhead`, timeouts.

What the screen saves goes over the files, field by field: an address or a model that is the same as in the files is not stored, so it goes on
following them. Without a model, a provider's `defaultModel` is used. `EV_LLM_KEY` or an `apiKey` without an address or a provider is not used, and the
log says so.

The server has no login. It listens on loopback and refuses any `Origin` but its own `Host` (a page on another port of this computer is foreign too), requests
that a browser marks as coming from another page, JSON that does not say `Content-Type: application/json`, and any `Host` but a local name. No other page may
show the game in a frame. With `EV_HOST` set to a LAN address, **everybody on that network can use the store and the AI services, and so spend
what your keys pay for**: do that only in a network you trust. There is no budget per device. `Host` may then be an IP address, a home name (without a
dot, or ending in `.local`, `.lan`, `.home`, `.internal`, `.home.arpa`), this computer's own name, or one from `EV_HOST_NAMES`; anything else is refused,
because a web page could point its own name here (DNS rebinding). Other devices are told which services work, but no address, model or voice, and no
sentence of a provider: `forOthers()` in `services.ts`.
Choosing services stays with the person at the machine (below).

**Behind a proxy** (nginx, Caddy, a tunnel) every request seems to come from this computer. The proxy has to send `X-Forwarded-For`, as the
project's Vite does (`xfwd`); without it, whoever reaches the proxy and sends `Host: localhost` can change the services.

## Keys

| Rule | Where |
|---|---|
| Keys are in `<dataDir>/services.json` only, mode 0600 from the first byte, outside the store. Windows has no file modes: there the file is as private as the folder it is in, and the server changes nothing about that ([docs/AI_SERVICES.md](../docs/AI_SERVICES.md), "Where your key is kept"). | `setup.ts`, `files.ts` |
| No answer holds a key: `keySet`, and the last four characters of keys of twenty or more. | `setup.ts` `view()` |
| A key goes to the origin it was entered for, and is dropped when the address moves to another one. | `setup.ts` `applyOne()`, checked again in `net.ts` |
| With a key, redirects are not followed; without one, only within the same origin. | `net.ts` `Upstream.send()`, the only place that puts a key on a request |
| Plain http with a key is refused except to this computer and private ranges. A home name is looked up once, checked, and connected to at exactly those addresses. | `net.ts` `fetchAtHome()` |
| What a provider says is scrubbed before it is logged or returned: `detail` only takes the type that `providerSaid()` makes. If the key is in it in another spelling, all of it is withheld. Names in lists are not rewritten; one with a key in it is left out. | `errors.ts` `providerSaid()`, `net.ts` `Secret` |
| Bodies and damaged files are never printed. What looks like a key is refused in the address, model and voice fields; the screen refuses it before it is sent. | `src/core/keys.ts` |
| `/api/services*` needs a connection from this computer, a local `Host` and an `Origin` that equals it, whatever `EV_HOST` says. | `services.ts` `isAtTheMachine()` |

Keys can also come from `EV_LLM_KEY` or an `apiKey` in `ai.local.json`; they follow the same rules and are never copied into `services.json`.
When `ai.local.json` holds a key, its mode is set to 0600 at start (not on Windows, which has no file modes). A `services.json` of a newer version is copied to `services.v<N>.json` without its keys.
In the desktop app (`desktop/`) the same rules hold in another place: `<dataDir>` and the folder of `ai.local.json` and `crew.local.json` are in the
application data of the user, never in the installed app (`loadConfig(env, configDir, ownDir)`, `desktop/folders.ts`).
In development, and in a copy without a build, Vite serves the project folder on its own port. `server.fs.allow` in `vite.config.ts` names what pages are made of,
and nothing else is handed out, wherever `EV_DATA_DIR` points. `devserver.test.ts` starts it in a folder with brackets in its name and asks for the keys.

## Modules

| File | |
|---|---|
| `presets.ts` | The catalogue: addresses, dialects, voices, casts. Data; edit here when a provider changes something. |
| `setup.ts` | Layers, `services.json`, changes, what the screen sees. |
| `services.ts` | The running services, swapping them, status, the endpoints of the screen. |
| `net.ts`, `errors.ts` | Addresses and keys; one plain sentence per kind of failure. |
| `llm.ts`, `speech.ts` + `tts.ts`, `stt.ts` | The adapters. `text.ts` holds the bridge's cache key: do not change it, a baked script depends on it. |
| `wav.ts`, `usage.ts` | WAV repair and length of recordings; counters. |
| `files.ts`, `static.ts` | Writes that replace a file, also while Windows holds it busy; files kept to their owner where there are file modes. The build as web pages, and which paths are refused. |
| `devserver.test.ts` | What the dev server does not hand out. |
| `faults.test.ts`, `services.test.ts`, `testkit.ts` | Faults that reviews found, one test each; the rules of the chosen services; their shared fake providers. |
| `files.test.ts`, `text.test.ts` | What Windows does differently, stood in for on every system: a rename that is refused while a file is busy, its path rules, its device names. |

## Endpoints

The contract is the comment at the bottom of `src/core/ai.ts`. Errors are `{error, code?, detail?}` with a 4xx/5xx status; `error` is a
sentence for the player, `detail` the provider's own words.

| Endpoint | Notes |
|---|---|
| `GET /api/status` | Probes what is set up, with 2.5 s timeouts, cached 10 s (online: 5 s, cached 5 min, 30 s after a failure). `?refresh=1` probes home servers again; online ones keep their time, because the game asks every 20 s. `llm` is true when any character has a model; `services.llm.roles` has the state of each (`modelReady()` in `src/core/ai.ts`). |
| `POST /api/chat` | Beyond the contract: `think` (default false) and `timeoutMs`; the reply has `truncated: true` if it hit `maxTokens`. 503 off, 504 timeout, 502 other failures. |
| `POST /api/tts` | WAV with `X-Cache: hit\|miss`, `X-TTS-Engine: expressive\|plain\|service` (`service`: any provider but the bridge) and `X-TTS-Key` (cache file name). Beyond the contract: `background: true` (nobody is waiting: requests without it go first and promote a waiting one for the same line; 503 `not-ahead` when lines are not prepared ahead and it is not cached). |
| `/api/services`, `/api/services/test`, `sample`, `models`, `voices` | Choosing the services. Drafts are tried without being stored. |
| `POST /api/stt` | Raw audio body with its `audio/*` type. The game's own words (towers, places, the verbs of orders, the names of the crew) go with it as `prompt`, for recognisers that take one; a service that answers 400 or 422 to that is asked again without it, and from then on always (`stt.ts` `hearingPrompt()`). |
| `/api/store`, `/api/store/:key` | URL-encode the key. One JSON file per key in `data/store/`; no key can name a file outside it, and none gives a file the name of a Windows device (`text.ts` `keyToFile()`). An unreadable file answers 422 and is copied to `<file>.damaged`. |
| `GET /api/crew` | The player's own crew as it is seated (`src/core/crew.ts`): names, characters and lines, never the voices. `{crew: {}}` without a crew file. A line sent to `/api/tts` with `crew: true` is said in the voice that the member in the speaker's seat brought, if any. |
| `GET /api/crew/playbooks` | Before a battle: what each seated member keeps at home for this game, read from the address that the crew file names (`"playbook": { "read": true, "url": ... }`, `server/playbook.ts`), one `GET <url>?choom=<name>` a member, three seconds each, cleaned like any text from outside (`cleanPlaybook`) and read to 4,000 characters; a playbook that was longer is remembered, and that member's next note says so with the numbers (`server/notes.ts`). `{playbooks: {seat: text}}`, `{off: true, playbooks: {}}` when the file does not switch it on. Only for the computer that runs the game. An address that does not answer is a line in the log. |
| `GET /api/metrics` | LLM calls per `tag`: outcomes, average and p95 latency, tokens. Not in the contract. |
| anything else | `dist/`, with `index.html` for extensionless paths. Refused with 400 on every system: a path that leaves `dist/`, and one with a backslash, a colon, a Windows device name (`nul`, `con.txt`) or a name that ends in a dot or a space. On Windows a backslash and a colon lead to another file than the one they spell. The device names and the names that end in a dot or a space are a precaution: see below. The game has no such file (`static.ts` `resolveStatic()`). |

### Behaviour worth knowing

- **Dialects.** Each preset says where to start: the name of the limit field, whether to send a temperature, how to stop the thinking, which JSON
  mode. A 400 that names a field drops that field; an unclear one from an online provider gets one bare request more, not the whole ladder.
  Errors about key, credit or model are not retried. A model that thinks all the same gets 4096 tokens of extra room.
- **Anthropic** is spoken to in its own format over plain HTTP (the server has no dependencies). Whether a model can stop thinking is read
  from its entry in the model list. Its JSON mode needs the exact shape of the answer, so JSON is asked for in words.
- **Voices of other providers** always come out as WAV: asked for as WAV or 24 kHz PCM, wrapped, and mended where a streamed file has no length.
  Their cache key holds provider, address (home servers), model, voice, direction and text.
- **Limits.** An answer is read up to 8 MB (sound 64 MB, errors 64 KB), counted after unpacking; a reply up to 200,000 letters; a list up to 2,000 entries.
- **Changes while lines wait.** Lines that have not left when the key or address of the voices changes are spoken by the new service. After a refusal or a
  429, background lines rest for a minute or for `Retry-After`.
- **Usage** counts what really left. One data directory is for one server: two overwrite each other's totals.
- **Writes.** Saves, keys, counters and cached voices are written to a temporary file beside the target and renamed over it (`files.ts`), so a
  reader sees the old file or the new one. On Windows the rename fails while another program has one of the two files open, a virus
  scanner for instance. It is tried again there for up to two seconds, with 10 to 100 ms between two tries. A file that is marked
  read-only, or a folder in its place, is not waited for: that does not pass. Removing a file is tried again in the same way. A
  temporary file that cannot be removed after a write failed is named in the log; one of `services.json` goes at the next start.
  Elsewhere nothing is tried twice.
- **Names that Windows keeps for itself.** `nul`, `con`, `com1` and the like are devices there, also with an extension, and a name
  that ends in a dot or a space is cut short. That holds for programs that go by the name rules of Windows. Node does not: it hands
  every path to Windows in the form that switches those rules off (`\\?\C:\...`), so this server would write an ordinary file
  `nul.json` and look for an ordinary file `index.html.`. Such names are kept out all the same, in requests and in the store, because
  other Windows programs could not copy or delete a file of that name. It is a precaution; no fault was seen.
- **Stopping.** At `Ctrl-C`, when it is asked to end and when its window is closed, the server closes, writes its counters and leaves
  (`index.ts`). `npm start` asks it with a signal. On Windows one program cannot send another a signal, so there `npm start` closes
  the channel to the server, and the server stops in the same way when that happens. After a window is closed, Windows ends a program
  a few seconds later whatever it is doing: five by Microsoft's page on console signals, about ten by Node's. `npm start` gives the
  server three seconds. One write that waits for a busy file can take two of them, so with two such writes at the end the counters
  may not reach the disk. At logoff and shutdown Windows ends a console program without asking it, and what was counted in the last
  two seconds is lost.
- **Prepare ahead** off: warm-ups that are not cached are declined at once, and the game stops asking after three. One measured mission
  (c2m1): 75 lines and 4,268 letters without it, 128 lines and 8,641 letters with it.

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
