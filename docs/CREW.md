# Bring your own crew

The four characters of EMBER VIGIL hold four seats. You can put a crew of your own into them: other names, other characters,
their own lines and their own voices. The seats keep their jobs, so whoever sits in VESTA's seat still gives the intel and takes
your orders.

| Seat | Job | Original |
|---|---|---|
| `vesta` | The tactical lead: intel before a wave, comms, answers, orders | VESTA |
| `rook` | Engineering and stores: towers, cost, upgrades, waste | ROOK |
| `atlas` | Survey: maps and the worlds past the edge of the map | ATLAS |
| `cantor` | The other side: speaks for the Chorus and writes its waves | THE CANTOR |

Your crew speaks in skirmishes and in expansions. The campaign keeps its own cast: its lines are written and recorded for them.

## Set it up

1. Copy `config/crew.example.json` to `config/crew.local.json`. Git ignores that file, so your crew stays on your computer.
2. Write your members and say who sits where.
3. Start the game again (`npm start`). The game server says which seats your crew holds, and what it could not use.

```json
{
  "seats": { "vesta": "mara", "rook": "tobias" },
  "members": {
    "mara": {
      "name": "Mara",
      "role": "Tactical lead",
      "persona": "Mara has stood this watch for years and still enjoys it. Steady and quick, a little wry. She calls the player Warden.",
      "contractions": true,
      "cues": ["warm", "wry"],
      "samples": ["North gate's thin. One more Sentry there and I'll stop mentioning it."],
      "voice": "af_heart",
      "lines": { "coreLost": ["That one's gone. Let's keep the rest."] }
    },
    "tobias": { "name": "Tobias", "persona": "Blunt, practical, fond of machines and suspicious of waste." }
  }
}
```

**`seats`** says who sits where, by the member's key. A seat you leave out keeps its original character. To move two members,
swap their keys on this one line; nothing else changes. One member holds one seat.

**A member**

| Field | |
|---|---|
| `name` | Needed. Letters, at most 24. The screen shows it in capitals, and you can call the member by it: "Mara, build a Sentry by the Hearth". |
| `persona` | Needed. 20 to 1,500 letters: who this is in the game and how they talk. The language model is given this in place of the original character, after one sentence about the seat's job. Short and concrete works best: a few traits, how they address you, what they never do. |
| `role` | The line under the name. Empty: the seat's own. |
| `contractions` | `true` lets them say "don't". The original cast never does. |
| `cues` | Up to six delivery cues of one to three words ("warm", "dry"). Empty: the seat's own. |
| `samples` | Up to four lines that show the tone. The model is told not to reuse them. |
| `voice` | A voice of your voice server, by its name there. With a voice bridge that has two engines: `{ "voice": "name", "engine": "expressive" }` or `"plain"`. Left out: the seat's own voice speaks. |
| `lines` | Lines of their own for moments that never wait for a model, by situation: `coreLost`, `bossSpawn`, `waveClearFlawless`, `victory`... The situations are listed in `src/content/barks/situations.ts`. |

## What it needs

- **A language model** (Settings, AI services) for the character to show: without one the game speaks its prepared lines, which are
  the original cast's, under your crew's names. Lines you give under `lines` are spoken either way.
- **A voice server** for the voices. The browser's own voices cannot be given to a member; pick those on the AI services screen.

## What stays the same

Everything the game checks: an order is carried out only as you gave it, nothing is sold that you did not say to sell, waves keep to
the mission's contract. A crew changes who speaks, not what the game allows.

## Where it is kept, and who sees it

Only in `config/crew.local.json` on the computer that runs the game (or in the file that `EV_CREW_FILE` names). The game server
sends names, characters and lines to the page that plays; it never sends the voices. Other devices that open your game get the same.
Lines that were spoken are kept in the voice cache in the data folder, like all others.
