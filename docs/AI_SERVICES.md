# AI services: a guide for players

EMBER VIGIL is complete without any of this. The enemy follows a written script, VESTA and ROOK have thousands of written words, and
everything they say appears as text. When you start the game for the first time, nothing is set up and nothing is contacted.

Three services can be added, in any combination:

| Service | What it adds |
|---|---|
| **Language model** | The Chorus reads how you defend and changes its next wave. VESTA and ROOK answer what you type or say, and carry out orders. ATLAS writes new campaigns. |
| **Voices** | The characters speak. |
| **Hearing** | Hold `V` and talk to VESTA instead of typing. |

You choose them in the game under **Settings, Minds, AI services**. A change works at once. This screen only opens on the computer that runs the
game, at the address that `npm start` shows (usually `http://127.0.0.1:8787`). Somebody who plays from another computer in the house uses what is set there and cannot change it.

## Which one should I take?

From free to paid:

1. **Nothing.** A good first evening.
2. **Your browser's own voices and hearing.** Free, no key, one click. The voices are plainer and do not sound like a radio. Many browsers
   send what you say to their maker to be understood.
3. **Programs on your own computer.** Free, and nothing leaves your home. You install a program and download a model of several gigabytes. A
   language model needs a computer with a good graphics card; a small voice server such as Kokoro runs on most computers.
4. **An online provider.** Works on any computer. You open an account there, and usually pay for what you use. You need an *API key*: a long
   password that lets the game use your account.

You can mix them: an online language model with your browser's voices, for example.

### Before you use an online provider

- **It can cost money.** With a small model a mission costs cents rather than dollars; the section "What a mission sends" below has the amounts and an
  example. The game shows what it has sent, but no prices, because they change.
  Most providers let you set a monthly limit. Do that first. OpenRouter lets you set a limit for each key.
- **Age.** Most of these services are not made for children, and some do not allow them at all. What their terms said on 24 December 2026:

  | Provider | Who may use it |
  |---|---|
  | Google Gemini | Adults (18) only, and not in programs that people under 18 are likely to use |
  | ElevenLabs, OpenRouter, Groq | Adults (18) only |
  | OpenAI, Mistral | Under 18 only with the consent of a parent or guardian |
  | Anthropic | We found no age in the terms of this service, but see below |
  | xAI | We could not read its terms; read them before you decide |

  Google, Groq and Anthropic also write that these services are for professional use and not for consumers. Read the terms before you decide.
  If children play, the programs on your own computer or your browser's own voices are the safer choice.
- **Your own account.** Do not pass keys around. Every household should have its own.
- **Free offers have limits.**
  - *Google:* some models are free up to a daily amount. Outside the European Economic Area, Switzerland and the UK, people at Google may read what is sent on the free tier.
  - *OpenRouter:* models whose name ends in `:free` cost nothing, but allow 20 requests a minute and 50 a day: about one mission. Once you have
    bought 10 credits it is 1,000 a day. The game suggests such a model when there is one; pick another if you want to play longer.
  - *Groq:* a new account may be held to 10 requests a minute and 100 a day, about two missions. Groq shows your own limits on its page.
  - *Mistral:* a free account can make a key, and the list of models appears, but chatting fails until you add credit or take a paid plan.
  - *ElevenLabs:* the voices the game uses are refused to free accounts, so it needs a paid plan.

## Step by step: everything free, on your own computer

1. Install **LM Studio** from lmstudio.ai. In it, search for a language model that fits your graphics card, and download it. On the *Developer* page, start
   the local server.
2. In the game, open **AI services**. Under *Language model*, pick **LM Studio**. The usual address is already filled in.
3. Press **Test**. The first answer can take a minute, while the model is loaded. When you see a greeting, press **Save**.
4. Under *Voices*, press **Use this browser's voices**, then **Test**, then **Save**. Under *Hearing*, press **Use this browser's hearing**, hold the test
   button while you say a few words, let go, and **Save**.

If one of these two buttons is missing, your browser does not have it. Open the game in another browser (Edge, Safari, or Chrome on Windows or a Mac), or take
Kokoro for the voices, as below. Until then the characters speak in text, and you type to VESTA.

Better voices later: install **Kokoro-FastAPI** (its page on GitHub explains how), pick **Kokoro** under *Voices*, press **Test**.

**Ollama** works in place of LM Studio. If its answers stop half-way or make no sense, it gives the model too little room for text; its setting
is called `OLLAMA_CONTEXT_LENGTH`, and 16384 is enough.

If the program runs on another computer in the house, the one with the graphics card for example, see
[A program on another computer in the house](#a-program-on-another-computer-in-the-house).

If a program of your own wants a key, pick **Another server** or change the address, paste the key, and press **Ask this server for its models**. The key goes to that
address when you press this, **Test**, **Hear** or **Save**, and not before: a mistyped address does not get it.

## A program on another computer in the house

The language model, the voices and the hearing can each run on another computer than the game, often the one with the graphics card. The
game's computer then only asks it.

1. **On the other computer**, let the program answer the network. Many answer only their own computer until they are told otherwise: LM
   Studio has a switch *Serve on Local Network*, Ollama wants `OLLAMA_HOST=0.0.0.0`, and many voice programs have a setting called *host*,
   where `0.0.0.0` means everybody in your network. If that computer has a firewall, let the program's port through.
2. **Find that computer's address** in its network settings. It looks like `192.168.1.20`.
3. **On the computer that runs the game**, open **AI services** and pick the program: for voices **Kokoro**, **Speaches**, **Chatterbox** or
   **LocalAI**, and **Another server** for anything else. In the address, put the other computer's address where `localhost` stands and keep
   the number after the colon: `192.168.1.20:8880`. You may leave out `http://`; the game adds it.
4. Press **Test**. For voices, the list of that program's voices appears: pick one for each character, press **Hear**, then **Save**.

If the test fails, its sentence says which half is wrong. "Nothing answered" means that the program is not running there, answers only its
own computer (step 1), or a firewall is in the way. To make sure, open the same address in a browser on the game's computer: when the
browser gets no answer either, the fault is not in the game. "Something answered, but it is not the kind of service the game expects" means
that the computer was reached, and that the number after the colon belongs to another program or the address needs more behind it.

**Another server** fits every voice program that speaks in the OpenAI way. At that address the game asks `/v1/audio/speech` for the
sound, as a WAV file, and `/v1/audio/voices` for the list of voices, or `/v1/voices` where that is not there. If the program has no
list at all, type the name of a voice beside each character. A program with more than one engine has each under a path of its own: enter
the address up to `/v1`, for example `192.168.1.20:8004/expressive/v1`.

The lines are fetched ahead as for a program on the game's own computer, and each is kept once it was spoken, so a line is only slow the first
time. The address can also be written into a file, for a copy of the game that should always use it:
[server/README.md](../server/README.md).

## Your browser's own voices and hearing

**Voices.** The browser reads the lines itself, with the voices your computer has. The game gives each character a different one where there are enough;
change them in the list and press **Hear**. A voice marked *on this computer* sends nothing. One marked *online* sends the text of each line to the maker of
the browser; the game never picks one of those by itself while there is another. What you lose: the radio sound and the echo, and the portraits move by
guesswork. Some browsers have no voices at all, Chrome on Linux for example may offer only online ones; the screen says so.

**Hearing.** Chrome sends what you say while you hold `V` to Google, Edge to Microsoft. Firefox (160 or newer, on a computer) understands you by itself and may ask to
download a language file first. Safari uses the engine of Siri. The screen names yours. The browser listens only while you hold the key.

## Step by step: an online language model

1. Pick the provider under *Language model*. The screen shows the page where you get a key.
2. Open an account there. Set a spending limit. Create a key and copy it at once: most providers show it only one time. At Anthropic, pick one
   workspace as the *scope* of the key: a key for the whole organization does not work in the game.
3. Paste the key into the game. The game asks the provider for its list of models with it, and the list appears.
4. Choose a small, quick model. The game suggests one if it recognises it. It sends many short requests, and an answer that comes late is not
   used. The largest models are slower and cost far more, and hardly make a better opponent.
5. Press **Test**, then **Save**. Saving needs both, the key and a model: until then the button is grey and the reason stands beside it.

You can look at other providers on the left in between: what you typed stays with its provider until you save, undo or leave the screen.

You can give single characters another model under *A different model for…*: a quick one for the Chorus, for example, and a larger one for ATLAS, who has
more time.

## Step by step: online voices

1. Pick **ElevenLabs** or **Google Gemini** under *Voices*, and get a key as above.
2. Press **Hear** beside each character. The voices were chosen from the providers' descriptions, without listening to them, so trust your ears
   and change any you do not like. The fifth voice on the list, *Announcements*, is the station's own. In a battle it speaks when you gave an
   order by voice (hold `V`): after the character's reply it says that the order was carried out, as the comms log does in writing. An order
   that you typed is confirmed in the log only.
3. **Save**.

The panel on the right says what is sent and to whom, and the strip at the bottom counts what has been sent so far.

**Prepare lines ahead** is off for online voices, also for a server of your own choice on the internet. When it is on, the game fetches all lines of a mission when it starts, although you will hear
only a part of them. That gives you less waiting, and costs about twice as much. When it is off, a line is fetched when it is needed: the
voice starts a moment later, and a line whose voice is not ready in time appears as text only (five seconds for a prepared line, nine for a
comment written on the spot, sixteen for an answer to you). Every line that has been spoken once is
kept on your computer and never paid for again, as long as you keep the same provider, model and voice.

## What is sent to whom

| To | What |
|---|---|
| The language model's provider | The state of the battle in words and numbers (map, towers, enemies, your resources), what you type or say to VESTA, a short record of your earlier battles, and what you ask ATLAS for |
| The provider of the voices | The lines the characters speak, and a hint such as "dry" or "urgent" |
| The provider of the hearing | The recording made while you hold `V` (and for a quarter of a second after you let go), and nothing else. The first time you hold `V` in a battle the microphone is opened, and it then stays open until the battle ends or nobody has spoken for five minutes: opening it anew each time cost the first word of every order. Nothing is recorded or sent while the key is up |

Nothing else is sent: not your name, not your saved games. While the game is open, it asks an online provider every five minutes whether the
key still works (every half minute while it does not); that request holds none of your text. Like any program on the internet, the provider sees your internet address. With programs
on your own computer or in your home, nothing leaves the house. The exception is an Ollama model whose name ends in "cloud": it runs at
Ollama, and the screen says so.

## Where your key is kept

- In one file on the computer that runs the game: `data/services.json` in the game's folder. On Linux and Mac, only your user account
  can read it.
- On Windows the game does not lock the file in that way. There, whoever may read the folder may read the file. If you are the only
  one with an account on the PC, that is you. If others have accounts on it, keep the game's folder inside your own user folder, for
  example in `C:\Users\<your name>\Games`: Windows normally lets nobody else in there. A folder made elsewhere on the disk, such as
  `C:\Games` or `C:\Projects`, can normally be read by every account on the PC, and often changed as well. Expect the same of a
  folder on a second drive, such as `D:\Games`: it is in nobody's user folder. To see who may read a folder, type `icacls` and its
  name, for example `icacls D:\Games`. If a line of the list names `Users`, `Authenticated Users` or `Everyone` (translated on a
  Windows that is not English) and ends in `(R)`, `(RX)`, `(M)` or `(F)`, the other accounts can read the folder. If the game is
  already in such a place, copy the whole folder into your user folder and delete the old one: a copy takes on the rights of its
  new place, a folder that is moved may keep its old ones.
- Do not keep the game in a folder that is copied to the internet. Where OneDrive backs up Documents, Desktop or Pictures, a game
  kept in one of them is uploaded with the key in it, and appears on your other devices.
- A USB stick or a drive formatted as FAT32 or exFAT has no such rights at all: whoever has the drive can read the file.
- An administrator of the computer can read any file on it, on every system.
- The game never shows it again. You see the last four characters at most.
- It is sent only to the provider it was entered for, over a secure connection. If you change the address, it is deleted and you
  enter it again.
- A program in your home usually has no secure connection. If you give such a program a key, the key is only as safe as the network: anybody
  who controls the network you are on could read it. Do not use a valuable key there, above all on a laptop that joins other networks.
- Your browser is not meant to keep it either: Chrome does not offer to store it as a password. If a password manager offers to, say no.
- It is not part of your saved game. Still, **do not give away the game's folder with the `data` folder in it**: your key is inside.

**To remove a key**, press **Remove** beside it, or switch the service off. To remove everything, close the game and delete
`data/services.json`. If a key may have fallen into the wrong hands, withdraw it on the provider's page as well: that is the only thing that stops others from using it.

## What a mission sends

Measured on 24 December 2026: the fourth campaign mission (12 waves, 16 minutes, difficulty Warden), played by a bot at normal speed with LM Studio, with four
questions and orders typed to VESTA.

| Service | One mission |
|---|---|
| Language model | 46 requests: 12 for the waves, 33 for VESTA and ROOK, 1 for the memory. About **60,000 tokens in and 4,000 out**. |
| Voices, prepare ahead off | 75 lines, about **4,300 letters** |
| Voices, prepare ahead on | 128 lines, about **8,600 letters**: 53 of them were fetched and never heard |
| Hearing | One recording for each time you hold `V`, up to 20 seconds; a spoken order is about 5 |

A new campaign of four missions by ATLAS took 5 requests, about 8,400 tokens in and 4,200 out, and 55 seconds.

How to read this:

- A *token* is a short word or a piece of a longer one. Another provider counts a little differently, and a model that thinks before it answers can send
  several times as much out.
- **What that costs.** Providers have a page called *Pricing* with two prices for each model, per million tokens: one for what you send (*input*) and
  one for what comes back (*output*). A mission is 0.06 million in and 0.004 million out. An example, made up on 24 December 2026: at 1 dollar in and 5 dollars out,
  that is 0.06 × 1 + 0.004 × 5 = 0.08, so **8 cents a mission**. A model that costs ten times as much makes it 80 cents.
  For voices, look for the price per 1,000 or per million letters (*characters*).
- The letters are for the first time you play a mission. About half of them are script, which is kept on your computer; the other half is
  written new each time. A few providers also count the hints ("dry", "urgent"); the game's own counter includes them.
- Longer missions, more questions and higher speed change the numbers. This was one mission, not an average.
- Preparing the **whole script** at once (`npm run voices`, a tool for the command line) is 1,229 lines, about 82,000 letters. With an online
  provider it refuses until you add the word `paid` (`npm run voices paid`).

The screen counts what was really sent, for this session and in total.

## When something does not work

The screen says what is wrong in one sentence. The most common ones:

| It says | Do this |
|---|---|
| Nothing answered at this address | Is the program running, and has its server been started? Is the number after the colon right? |
| Something answered at this address, but it is not the kind of service the game expects | The computer was reached, but not the program: check the number after the colon and what follows it. For a program on another computer, see [above](#a-program-on-another-computer-in-the-house). |
| … refused the key | Copy it again, all of it. Some providers need a minute before a new key works. |
| … has no credit left | Add credit on the provider's page. A new account often starts with none. |
| … for one day is used up | Free amounts start again the next day. Wait, take a paid plan, or pick another model. |
| … is getting too many requests | Wait a minute. If it does not get better, you have probably used up what a free or new account may use in a day. |
| … does not know the model | Pick one from the list. |
| … does not allow this for the account | The plan does not include it, or the key was made for something else. |
| … is for a whole organization | At Anthropic, make a new key and pick one workspace as its scope. |
| … sent the request on to another address | The game does not follow. Enter the address where the service really is, often the same one with `https://`. |
| That looks like a key | You pasted the key into another field. It goes into the key field. |
| A key is only sent over a secure connection | The address has to start with `https://`. Only addresses in your own home may do without. |
| … did not finish within … seconds | Try once more: the first request loads the model. If it stays slow, take a smaller one. |
| … did not answer within … seconds | Something is there, but it is stuck. Close the program and start it again. |
| This is not an address yet | Something is missing or misspelt: it looks like `192.168.1.20:1234` or `https://example.com/v1`. |
| Pick a model from the list | An online provider needs one. If the list is empty, the line under the field says why. |
| … needs a key | Paste one, or press **Undo changes**. Nothing was changed yet. |
| This browser has no voices | Open the game in another browser, or take Kokoro. |

When a service fails during a battle, nothing breaks: the game goes on with written lines and text.

When you hold `V` in a battle and no hearing is set up, the comms panel says so.

The microphone only works when the game is open at an address that starts with `http://127.0.0.1` or `http://localhost`. Browsers block it on another
computer that opens the game over the network.

## How the providers were checked

None of the online providers was called while this was built: no key was available. What the game sends them follows
their documentation as read on 24 December 2026, and was tried against stand-ins on the developer's computer. The limits of free accounts and
the age rules are from the same pages; providers change them often. LM Studio was tested for real. If
something has changed at a provider since, the **Test** button will say so. Hosted OpenAI voices are missing on purpose: OpenAI is ending that service on
6 January 2027.
