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
A new expansion is written for your crew: the member in the surveyor's seat plans it, and its briefings and lines are theirs. An
expansion that was written before keeps its words, spoken under your crew's names. The boss on the field stays the Cantor.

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
| `others` | A line on each of the others, by their key: how this member talks to them, what the teasing is about. Up to six, 240 letters each. Only those who hold a seat in the battle are mentioned to the model. |
| `volume` | Decibels up or down for this member's voice, from -6 to 6; 0 or left out is the level every voice is brought to. Turn a voice up that the battle covers: besides being louder, it then pushes music and effects a little further down while it speaks. 2 or 3 is a clear step. |
| `lines` | Lines of their own, by situation: `coreLost`, `bossSpawn`, `waveClearFlawless`, `victory`... The situations are listed in `src/content/barks/situations.ts`. A line may begin with a cue in square brackets: `"[warm] Clean."` |

## A crew that knows each other

A member is not a character with a new name: the model is told that she is herself, playing a seat in a game with people she knows.
Two things in the file carry that:

- **`bond`**, at the top of the file: a few sentences that every member is told. Who they are to each other, that this is a game they
  play together, that three hold the Hearth and one has drawn the other side. Up to 800 letters.
- **`others`**, in each member: a line on each of the others (see the table above).

The one across the table plays the enemy to the full and stays on her side until the battle is over: teasing, never hateful. Now and
then one of the others answers her taunt over the radio, in a few words. That happens at most every two and a half minutes, never
while something graver is waiting or being said, and an alert cuts it. A member can bring her own answer under `lines` as
`tauntHeard`, and the one across the table her own teases as `taunt`.

## Who says what

- **Grave moments** (a core taken, a core lost, the last core, a boss) never wait for a language model. The member says a line of
  their own if they brought one for that moment, else the seat's prepared line.
- **Everything else** is asked of the language model as the member: comments on a wave, the intel, answers to you, the first sight
  of an enemy, the words before the battle, the other side's taunts. Where the member brought a line of their own for the moment,
  that line and the model take turns.
- **A member's own lines come in turn.** Of the lines brought for one moment, none is said again before all the others of that
  moment have been said, through the whole battle and not wave by wave: of three, any three in a row are the three. A moment that
  a long battle has seven times will still bring each line round, so write three or four for the moments that come often (a core
  taken, a core lost). The taunts of a member in the seat opposite are taken the same way.
- **The other side's taunts** are the member's when the model wrote them as the member. The prepared taunts are the Cantor's own
  words: a member in that seat says a line from `"taunt"` under `lines` instead, or nothing.
- **The seat opposite is the enemy, in earnest.** Whoever sits there is told so in every prompt: "we" is the Chorus, the Warden and
  the crew are "you", and she neither warns nor advises. A line that the model writes for her from the defenders' side of the field
  ("we held", "our towers", "you should build a Lance") is not said. She speaks through the seat's own sound, the many voices of the
  Chorus, as she does on the Test button.
- **Without a language model** the member says their own lines where they brought some. For the rest the game has only the original
  cast's prepared lines, and they are spoken under your crew's names. The more lines you write, the less of that.

## Who holds the seats, and who plays

With a crew file in place, Settings has one more choice under **Minds**, "Who holds the seats":

| Choice | In skirmishes and expansions |
|---|---|
| The original cast | VESTA, ROOK, ATLAS and the Cantor, as without a crew file. You play. |
| My crew, I play | Your crew holds the seats and advises. You play. This is where it starts. |
| My crew plays, I watch | Your crew holds the seats and plays the battle. You watch. |

The Skirmish screen and the briefing of an expansion say which of the three is on, so a battle that plays itself is no surprise.
The campaign keeps its own cast and is always yours to play. The choice is kept like every other setting.

## Let the crew play

Choose "My crew plays, I watch", then start a skirmish or a mission of an expansion. (`?crew=play` at the end of the game's address
does the same for one visit, and lets the original cast play where there is no crew file.)

- **Before every wave the next wave waits; nothing is frozen.** A wave plays out to its end first: the last creature falls, the
  reward appears at the Hearth and fades. Then the surveyor says where the defence is thin, the engineer proposes what to build, the
  lead decides, while towers idle and Embers drift home. The game carries out the lead's orders as it carries out yours: what
  cannot be paid for is not built, and the log says what was done and what was not. When they have been heard, the countdown to
  the next wave runs on. No interest is paid while it waits.
- **At an alarm in a wave** (the first core taken in it, a boss, the last core) the battle itself stands still, since it must not run
  while the lead decides. She decides alone, and may fire an ability. The effects wind down for those seconds and the music plays on,
  open and at its level: this is not your pause, and it does not sound like one.
- The crew builds, upgrades, fires abilities and calls waves in. Between waves it may also sell, the way a player does: at most two
  towers in one round of orders, each named singly, and only beside a build or an upgrade in the same orders that the sale helps to pay
  for. A sale on its own is not carried out, and nothing is sold at an alarm. The report tells them what each tower would return.
- **Where the council gives no answer that can be used** (no language model, a timeout), the station's own routines play until the
  next decision. The log says so, and at the end it counts the crew's decisions, its orders and those stretches.
- **You keep** the camera, the speed, the pause and the radio; you can talk to them. Building, upgrading, selling, abilities and
  calling a wave are theirs, and the game says so if you try. At 4× and faster only the lead is heard; the others are read.
- At 1x and 2x every line of the council is heard, in turn, and the next wave waits until the last one has been spoken (25 seconds a
  line at most, if the voices hang).
- It needs a language model, and it is not for the campaign. The result is recorded like any other battle.

## A language model for each seat

Under AI services, "Each character can have its own model" gives a provider, a model and a key of its own to the Chorus (the seat
opposite: its waves, taunts and memory), to VESTA and ROOK together (the lead and the engineer), and to ATLAS (the surveyor). Whoever
holds the seat speaks through that model, and when the crew plays, each line of the council is answered by the model of the seat
that says it. Keys are typed there and nowhere else; the crew file holds none.

A battle that the crew plays asks a model about 115 times over twenty waves: about 60 times for the council (three seats before
every wave, the lead alone at an alarm), 35 for comments and intel, 20 for the waves. With an online provider that is paid for.

## What it needs

- **A language model** (Settings, AI services) for the character to show in more than the lines you wrote.
- **A voice server** for the voices. The browser's own voices cannot be given to a member; pick those on the AI services screen.

## What stays the same

Everything the game checks: an order is carried out only as you gave it, nothing is sold that you did not say to sell, waves keep to
the mission's contract. A crew changes who speaks, not what the game allows.

## What each member is told afterwards

After a battle in which your crew spoke or played, the game writes a note for each member: the seat she held, how it went, what stood
at the end, which kinds of enemy carried Embers off and how many each took, and three things she said. A battle that you end yourself leaves a note too, once its first
wave is over: it says that you ended it, in which wave of how many, and how many Embers were still kept. A battle that you save and
leave (the pause menu) leaves no note: the note is written when it ends. When you take it up again, the seats and who plays follow
your setting as it is then, the comms log is back, so the note holds what was said before the save as well, and a crew that plays
goes on counting its decisions and decides afresh for the field as it stands. The notes of the last 30 battles are kept in the game's own
store on your computer (`crewNotes`).

They go nowhere else unless you switch that on in the crew file:

```json
"notes": { "send": true, "url": "http://127.0.0.1:3000/api/game/note" }
```

The game server then posts one note for each member to that address after every battle: `{ "choom": "<her name>", "text": "<the
note>" }` (the field is named after the kind of home service the game already knows as `choom` for voices and hearing); any program
of yours that takes the same will do. It is sent from
the computer that runs the game, only for a battle played at that computer, and only to the address in the file. If nothing
answers there, the game goes on and says nothing; the server's log has a line.

## What the crew learns

A crew gets better the way people do: by remembering what happened. After a battle (won, lost, or ended by you once its first wave
was over) each member writes down what it taught her, as herself and from her seat, out of the facts of that battle: which enemies
came, in which wave Embers were lost, where they went out and which kind of enemy took them, what the game's own book says answers
that kind, what stood at the end, and how much flux sat in the bank when a wave began. A battle that lost Embers gives one or two
lessons; one that lost nothing gives one at most, about what held, or none. One request for each member, on the language model of
her seat, after the battle: the debrief does not wait for it.

The facts leave out how many kills each kind of tower had, on purpose. A kill goes to whichever tower fires last, the cheap ones
fire most, and a crew that read "the Sentries did the killing" told itself to build Sentries and little else: measured over two
runs of three battles, it then lost Embers it had kept before (docs/QA.md). For the same reason no lesson may tell to build one
kind of tower and little else. The note of a battle leaves the kills out as well: what a member reads there she may write
into the playbook she keeps, and so bring it to the next battle.

The game keeps a short list for each member (`crewLessons2` in its own store on your computer): the newest first, a lesson that says
an older one again takes its place, and never more than five. After a battle in which Embers were lost she is also shown what she
had written before, by number, and may strike a lesson that the facts speak against (two at most): a wrong lesson is unlearned the
way it was learned, by a battle. A battle that cost nothing strikes nothing. Before the next battle each member gets her list back after her
character text, as her own advice to herself: when the crew plays, when it advises and answers you, and in the enemy's seat, where
the lessons are about how the others defend and are kept apart from the ones she has on the side of the Hearth. It is advice and
no order: whatever is ordered in a battle is checked exactly as before.

You can read what they have written under **Settings, What they have learned**, and so watch them change. To make a member forget,
delete her entry from `crewLessons2` in the data folder's store, or the whole document.

Nothing is written without a language model. The lessons do change how a crew plays: a small local model does what it has told
itself, for better and for worse, which is why what it is given to learn from matters so much. The lessons journey (`npm run e2e lessons`) plays a battle with the example crew and shows
what your model writes.

## A playbook of her own

The lessons above are kept by the game. A member who has a home of her own (a companion program of yours that keeps her memory and
her files) can also bring what she herself chose to remember: a playbook for this game that she writes there, in her own words and
with her own tools, whenever she likes. The game only reads it. Switch that on in the crew file:

```json
"playbook": { "read": true, "url": "http://127.0.0.1:3000/api/game/playbook", "where": "a file named ember_vigil_playbook.md in your own folder" }
```

Before a battle the game server asks that address once for each seated member, `GET <url>?choom=<her name>`, and expects
`{ "text": "..." }`, with an empty text when she keeps none; any program of yours that answers so will do. What comes back is
cleaned like any text from outside: headings, list marks, code and brackets go, a sentence that speaks to a machine and not about
play is left out. It is held for that battle only and given to her after her lessons, with the same standing: her own advice, no
order. It is asked for from the computer that runs the game, only for a battle played at that computer, and only at the address in
the file. If nothing answers within three seconds, the battle goes on with what she has learned in the game.

**Only the first 4,000 characters are read.** Whatever comes after them is lost to the battle. That length is about a thousand
tokens, and it rides along on every request of her seat for the whole battle: each comment, each answer, each plan of the other
side, and when the crew plays, each of the council's requests, which carry the three of them, so up to three thousand tokens more
on each. A local model reads that in a moment; with a model that is paid by the token it is part of what a battle costs. The
answer may say that it was cut and how long the playbook really was (`"cut": true, "length": 4612`); the game counts for itself
when it is sent more.

`where` is how she comes to know of it. When the notes are sent (above), her first note after the game server has started ends with
this, unless she keeps a playbook already:

> If you want to bring something of your own to the next battle, you may keep a playbook for this game, in your own words: *(what
> `where` says)*. Only the first 4,000 characters are read; whatever comes after them is lost. Check the length before you save
> it, and shorten it first if it is over. Put that rule in the first line of the playbook itself, so that it is in front of you
> every time you write there. The game reads it before a battle and gives it back to you there; nothing has to be written.

And when the playbook she keeps was longer than what is read, her note of that battle says so, every time, with the numbers: "Your
playbook was 4,612 characters; only the first 4,000 were read. Shorten it before the next battle." Nothing has to be written, and
nothing makes her write.

## Where it is kept, and who sees it

Only in `config/crew.local.json` on the computer that runs the game (or in the file that `EV_CREW_FILE` names; `EV_CREW_FILE=off`
starts the game with the original cast, for a recording or a stream that should not show your crew). The game server
sends names, characters and lines to the page that plays; it never sends the voices. Other devices that open your game get the same.
Lines that were spoken are kept in the voice cache in the data folder, like all others.
