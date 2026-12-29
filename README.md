# EMBER VIGIL

![A file of Broods walks out of a gate over a lava field, into two Lance beams, Stasis rings and an explosion](docs/media/hero.jpg)

<!-- videos -->
**Videos**
- [From start-up to the first victory](https://youtu.be/eLsgNNZE-ds) The whole first mission, a boss on the ice and a look at skirmish, in ten and a half minutes.
- [Good morning, Warden. Your first briefing](https://youtu.be/DFbQn_ynCO8) The station, the cores and the Chorus, in four and a half minutes.
- [How to talk to VESTA: type it or say it](https://youtu.be/bDczrpCopNA) Questions and orders in your own words, in six and a half minutes.
- [Settings: what each one changes, and why](https://youtu.be/9kD4NS2enlk) Every setting shown at work, in seven and a half minutes.
- [They are not here for you. They are here for the cores.](https://youtu.be/sNEjgvJp7ps) The core that floats home, in 45 seconds.
- [Ask this tower defense anything. It answers.](https://youtu.be/ceIIYW52Nb0) Talking to the station's minds, in 41 seconds.

Aliens come to steal your energy cores. Shoot the thief and the core floats home by itself, unless another one grabs it on the way.

EMBER VIGIL is a 3D tower defence game for one player that runs in your browser, on Windows, macOS and Linux. You are the Warden of a lonely station. In its middle stands the
Hearth, the cage with the Ember cores that keep the lights on. Wave after wave, the aliens (the Chorus) walk in, take a core and carry it out. You build towers beside the
road, or in its way as a maze. A core is lost only when it is carried off the map.

- **11 towers, three marks each**, 15 kinds of enemies, two of them bosses, three abilities, a tech tree.
- **A campaign** of 13 hand-built missions over five biomes: jungle, glacier, desert canyon, volcanic foundry, orbital station. Four difficulties.
- **Mazing**: on open floor your towers are the walls, and the enemy has to walk around them.
- **Skirmish** on generated maps, with 14 mutators, a new map every day, challenge codes for a friend, and endless runs.
- **Four characters** who talk to you: an adviser, an engineer with opinions, a surveyor, and the voice of the enemy.
- A colour-blind mode, subtitles for every spoken line, and checkpoints to rewind to.
- **AI services, only if you want them**: your own language model and voices let you talk to the adviser, let the enemy write waves against your defence, and write
  whole new campaigns. Without them the game is complete, with written waves, lines and text.
- Everything is original and generated in this repository: the models are built by Blender Python scripts; materials, terrain, effects,
  sound and music are procedural. No downloaded art or sound.

**Contents**: [Run it](#run-it) · [What you need](#what-you-need) · [How a battle goes](#how-a-battle-goes) · [Your first battle](#your-first-battle) · [Towers](#towers) ·
[The Chorus](#the-chorus) · [Waves](#waves) · [The campaign](#the-campaign) · [Abilities](#abilities) · [Tech tree](#tech-tree) ·
[Difficulty](#difficulty) · [Skirmish](#skirmish) · [Mutators](#mutators) · [Expansions](#expansions) · [The characters](#the-characters) ·
[AI services](#ai-services-optional) · [Settings](#settings-worth-knowing) · [Controls](#controls) · [For developers](#for-developers) ·
[Credits and licences](#credits-and-licences)

More tables (every mark of every tower, every wave of the campaign, kill times): **[docs/GUIDE.md](docs/GUIDE.md)**.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or newer, [Git](https://git-scm.com/downloads), and a current Chrome, Edge, Brave or Firefox. The
lines below are the same on Windows, macOS and Linux.

Get a copy and go into its folder. Without Git: press **Code**, **Download ZIP** at the top of this page, unpack it, and open a terminal
in the unpacked folder.

```bash
git clone https://github.com/Rotoslider/ember-vigil.git
```

```bash
cd ember-vigil
```

Then, the first time:

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Then open http://127.0.0.1:8787 (`npm start` prints the address). Leave the window with `npm start` open while you play; `Ctrl-C` in it stops
the game. The next time, `npm start` is enough.

If it says that port 8787 is in use, the game may already be running in another window. Otherwise give it another port:

```bash
npm start 8900
```

and open http://127.0.0.1:8900. The environment variable `EV_PORT` does the same. `npm start dev` runs with hot reload instead.

Type them in Terminal on a Mac or on Linux, and on Windows in the Command Prompt or in PowerShell. Should PowerShell refuse to run `npm`
with a message about scripts being disabled, type `npm.cmd` instead. Further down, some lines for developers have ` -- ` in them: those
need `npm.cmd` in PowerShell as well ([For developers](#for-developers)).

`npm install` ends with a few lines of its own. None of them needs anything from you:

- **"found 0 vulnerabilities"**. Should npm ever count some here, do not run the `npm audit fix --force` it then suggests: that swaps a
  tool of `npm run build` for an older one that does not work here.
- **Install scripts**: newer versions of npm list the packages whose install scripts they did not run. The game needs none of them
  and `package.json` says so, so npm has nothing to list and nothing for you to approve.
- **"looking for funding"** and **"new version of npm available"** are notices.

### Or download the app

A release that carries the app needs none of the above: no Node, no Git, no terminal, no browser. Take the file for your computer from
the [releases page](https://github.com/Rotoslider/ember-vigil/releases). It is the same game in a window of its own, and it asks the
system for the fast graphics card by itself.

| Your computer | File | Then |
|---|---|---|
| Windows | `EMBER-VIGIL-<version>-win-x64.exe` | Double-click it. It installs for your account without questions and starts the game; afterwards the game is in the Start menu. |
| Mac with Apple silicon (M1 and later) | `EMBER-VIGIL-<version>-mac-arm64.dmg` | Open it and drag EMBER VIGIL into Applications. |
| Mac with an Intel processor | `EMBER-VIGIL-<version>-mac-x64.dmg` | The same. |
| Linux | `EMBER-VIGIL-<version>-linux-x86_64.AppImage` | Allow it to run as a program (in the file's properties, or `chmod +x` and its name), then double-click it. Nothing is installed. |

**The very first start is slow.** The game builds its shaders for your graphics card, and the window answers sluggishly until the
title screen shows the map behind it. Later starts are quicker, because the built shaders are kept.

The apps are not signed with a bought certificate, so Windows and macOS stop the first start of a file you downloaded and ask. That
is what they do with every downloaded program whose maker has not paid for one; it says nothing about this file. Take the file from
the releases page of this project only.

- **Windows** shows a blue window, "Windows protected your PC", from Microsoft Defender SmartScreen, with "Unknown publisher". Press
  **More info**, then **Run anyway**. Before that, the browser may say the file is not commonly downloaded: choose to keep it.
- **macOS** says that Apple could not verify that EMBER VIGIL is free of malware, and offers **Done** and **Move to Trash**. Press
  **Done**, open **System Settings**, **Privacy & Security**, scroll down to **Security** and press **Open Anyway** next to the name
  of the game; macOS offers that for about an hour after the refused start, and asks for your password. On macOS 14 and older,
  hold Control, click the app, choose **Open**, and **Open** again. Should macOS say instead that the app "is damaged and can't be
  opened", it is not damaged: type this in Terminal, then start it again.

  ```bash
  xattr -dr com.apple.quarantine "/Applications/EMBER VIGIL.app"
  ```

- **Linux** asks nothing. On Ubuntu 24.04 and later the system does not let a downloaded program use the isolation that Chromium
  wants for its pages, and the app then starts without it; the window shows the game's own pages and nothing from the internet.

The app keeps your saves, settings, keys and voice cache in a folder `EMBER VIGIL` in your own application data, never in the installed
app, so an update or a removal leaves them alone: `%APPDATA%\EMBER VIGIL` on Windows, `~/Library/Application Support/EMBER VIGIL` on a
Mac, `~/.config/EMBER VIGIL` on Linux. Where this page or the guides name `data/` or `config/` in the game's folder, the app has
`data` and `config` in that folder: `config/ai.local.json` and `config/crew.local.json` go there. `F11` switches the whole screen on
and off. The app plays on its own computer only; to play from another device at home, run the game from a copy as above.

The app has been played on Windows 11, on a Mac with Apple silicon and on Ubuntu 24.04; what is still untried is in
[docs/QA.md](docs/QA.md), "The desktop app".

## What you need

| | |
|---|---|
| System | Windows, macOS or Linux. |
| Browser | A current Chrome, Edge, Brave or Firefox. Safari has not been tried. |
| Graphics | A separate graphics card, or an Apple chip of the larger kind, and the browser has to be using it: see [If the game runs slowly](#if-the-game-runs-slowly). The game starts on Ultra, so go down to High or Medium if it stutters. Where the browser draws with built-in graphics or without a graphics card, it starts on Low instead and says so in the first battle. |
| Disk | About 550 MB: the game with its models 210, `npm install` 190, `npm run build` 150. |

Frame rates in a heavy battle:

| Graphics | Window | Quality | Frames a second |
|---|---|---|---|
| NVIDIA RTX PRO 6000 Max-Q | 2560×1440 | Ultra | 60 |
| | 3840×2160 | Ultra | 49 to 59 |
| NVIDIA RTX 4000 Ada | 3440×1440 | Ultra | 35 to 60 |
| | | High, with "Hold frame rate" drawing at 70 to 75% | 60 |
| Apple M3 Ultra | 3440×1352 | High, with "Hold frame rate" drawing at 70% | 48, while the same Mac ran the language models and the voices for the game |
| Intel graphics built into the processor | 3440×1440 | Low | 11 to 16 |

What was tested and how, and what is still open: [docs/QA.md](docs/QA.md).

### If the game runs slowly

`F3` in a battle shows the frame rate. If it is far below what the computer's graphics card should manage, first find out whether the
browser is using that card at all. Laptops and some desktop computers have two: a small one built into the processor and a separate, fast
one. The game asks for the fast one, but on Windows, Chrome and Edge decide for themselves and often take the small one. A Mac with an
Apple chip has one, so there is nothing to choose.

The game shows which one it got:

- **Settings**, **Graphics and controls** begins with the line **Graphics device**. Under built-in graphics, and where there is no graphics
  card at all, it says what to do.
- `F3` shows the same name under the frame rate.
- In a battle, a notice at the top says once that the browser is drawing with built-in graphics or without a graphics card: when the
  game runs slowly on them, and also when it runs well but has chosen Low because of them. After you have opened **Settings** in that
  browser, where the same stands at length, that notice does not come again.
- When the game runs slowly for another reason that it can tell, the notice names it: a Quality that is too much for the card, or the
  resolution. It does not take the 30 frames a second that a display or television at 30 Hz, or a browser saving energy, hands out
  for a slow computer.
- **Copy performance report**, also under **Graphics and controls**, puts a short text on the clipboard: graphics device, browser, settings
  and the frame rate of the last battle. Paste it where you ask for help. The game sends it nowhere. Firefox does not let a page
  measure the graphics card's time, and the report says so in place of the number.

The browser has a page of its own for this: open `chrome://gpu` (in Edge `edge://gpu`, in Brave `brave://gpu`) and look for the line
marked `*ACTIVE*`, or the line `GL_RENDERER`. In Firefox it is `about:support`, under **Graphics**.

- **It names Intel, or "AMD Radeon(TM) Graphics", and the computer has an NVIDIA or Radeon card**: in Windows open **Settings**, **System**,
  **Display**, **Graphics**. Add the browser to the list of apps (`chrome.exe` or `msedge.exe`), open its **Options** and choose
  **High performance**. Windows names the graphics it will use beside that choice: if it names the same built-in graphics again, the
  computer has no other. Then close every window of the browser and start it again. On a desktop computer, also see that the monitor's
  cable goes into the graphics card and not into the socket on the motherboard. On a laptop with Linux, many desktops offer
  **Launch using Discrete Graphics Card** when you right-click the browser's icon.
- **It names SwiftShader or "Microsoft Basic Render Driver"**: the browser is drawing without a graphics card. In the browser's settings,
  under **System**, switch on **Use graphics acceleration when available** and restart the browser.
- **It names the right card**: go down in the game's **Settings** under **Graphics and controls**: **Quality** first, then
  **Resolution scale**. The game starts on Ultra; with built-in graphics, or none, on Low. A Quality you chose yourself stays.

## How a battle goes

![The battlefield with the HUD: flux and Ember cores on top, the next wave on the left, comms below it, towers and abilities at the bottom](docs/media/battle-hud.jpg)

Enemies come out of the gates, walk to the Hearth, take a core and carry it to an exit. You spend **flux** on towers, on the build pads
beside the road or on open floor, where they form a maze. You cannot seal the road: the game refuses the last wall.

| ![A carrier bursts and lets go of its core](docs/media/core-dropped.jpg) | ![The same core floats back along the road](docs/media/core-home.jpg) |
|---|---|
| A carrier falls on its way out and drops the core. | Three seconds later the core floats home, against the arrows of the exit road. |

**The core rule**

<!-- table:core-rules -->
- An enemy needs 0.6 s at the Hearth to take a core, and walks at 90% of its speed while it carries one. Bosses lose a further 20% for every core they hold.
- When the carrier dies, the core hangs in the air for 1.5 s and then drifts back along the road at 2.2 m/s. A Drone Bay or the Recall Pulse makes it faster.
- Any enemy with a free hand that comes within 2.5 m of a loose core (big ones reach further) takes it and turns for the exit.
- A core is lost only when it is carried off the map. When all are lost, the mission is lost. With one left after the last wave, you have won.
- Medals: gold for keeping every core, silver for at least 60%, bronze for any other victory.
- Banked flux earns interest every 10 s, on up to 2500 flux. The rate falls as cores leave the Hearth, to 25% of its value when none is home.
<!-- /table:core-rules -->

So a leak is not the end, and where a carrier falls matters: cores that lie loose on a busy road are taken again. Guard the way out as well
as the way in. When a wave goes wrong, `R` rewinds to the checkpoint at its start.

A battle does not have to be finished in one sitting. **Save and leave** in the pause menu (`Esc`) keeps it as it stands, in the game's
own store, so that it is still there after the browser or the server was closed. The title then offers it again, and so does the screen
of its kind (Campaign, Skirmish or Expansions): the mission, the wave, the Embers still kept and when it was saved, with **Resume** and
**Discard**. This works in campaign missions, skirmishes and expansion missions alike. One battle is kept at a time: saving a second one
asks first, and then takes the place of the first. A resumed battle starts paused. It counts like any other when it ends (nothing is
recorded when it is saved), and its rewind goes back to the moment it was saved until the next wave begins. Taking a battle up takes it
out of the store, so save it again to leave it again. A battle saved by another version of the game is not continued: the title says so
and offers to discard it.

## Your first battle

<!-- table:first-battle -->
1. **Two or three Sentries first** (100 flux each; the first mission starts you with 500). Put them where the road bends or doubles back, so that they see two stretches of it.
2. **Then a Scorch** (150) on the inside of a bend, where crowds bunch up. Its flame is short, so it must stand right beside the road.
3. **Cover the way out as well.** An enemy with a core still has to walk to the exit, and one tower there saves many cores.
4. **Build before you upgrade, while good places are free.** A second Sentry and an upgrade give about the same damage for the flux (0.32 damage a second per flux either way). Upgrade when the good places are taken, and against armour: Husks shrug off small bullets.
5. **Look at the forecast on the left before each wave.** The first flyers come in mission 4, Thin Ice: have a Javelin or a few Sentries under the air lane by then. A Scorch, a Mortar and a Quake cannot shoot up.
<!-- /table:first-battle -->

`N` calls the first wave when you are ready; until then nothing comes. Hints on the screen show the first steps.

## Towers

| ![Placing a Lance: free pads are lit, a ring shows the range, arrows show the roads](docs/media/build-menu.jpg) | ![The panel of a selected tower with the upgrade and what it changes](docs/media/upgrade.jpg) |
|---|---|
| Building: keys `1` to `9`, `0` and `-` pick a tower. The free pads light up, the ring is its range, the arrows are the roads the enemies take. | A selected tower: upgrade, targeting, sell. |

<!-- table:upgrade-rules -->
- **Mk I to Mk III.** Select a tower and press `U`. An upgrade costs flux and a few seconds (3 to 6.5).
- **Selling** (`X`) returns 75% of everything you paid for the tower.
- **Targeting** (`T`) decides whom a tower shoots first.
<!-- /table:upgrade-rules -->

Numbers with slashes are for Mk I / Mk II / Mk III; the cost of a mark is what that step costs. "Good against" lists the enemies for which VESTA, your
adviser in the game, recommends the tower. Every mark in detail, with its damage a second: [the guide](docs/GUIDE.md#towers-mark-by-mark).

<!-- table:towers -->
<table>
<tr>
<td><img src="docs/media/tower-sentry.jpg" width="460" alt="Sentry, Mk I to Mk III"><br>
<b>Sentry</b>: cheap rapid-fire all-rounder<br>
<i>Twin autocannon that tracks anything on the ground or in the air. Low damage per round means armour plates shrug it off.</i><br>
<b>Cost</b> 100 / 120 / 290 flux · <b>Range</b> 16 / 18 / 20 m · <b>Targets</b> ground and air · <b>In the campaign</b> from the start<br>
<b>Damage</b> kinetic, 8 / 14 / 17 every 0.25 / 0.2 / 0.1 s; 2 / 2 / 4 barrels<br>
<b>Good against</b> Skitter, Thrall, Dart, Mender, Wisp, Hexer · <b>Little use against</b> Husk, Manta, Crusher, Burrower, Cantor, Seraph</td>
</tr>
<tr>
<td><img src="docs/media/tower-scorch.jpg" width="460" alt="Scorch, Mk I to Mk III"><br>
<b>Scorch</b>: short-range crowd burner<br>
<i>Plasma thrower that bathes a cone of ground in fire and leaves everything it touches burning. Ignores armour; cannot reach the sky.</i><br>
<b>Cost</b> 150 / 180 / 340 flux · <b>Range</b> 11 / 12.5 / 14 m · <b>Targets</b> ground · <b>In the campaign</b> from the start<br>
<b>Damage</b> thermal, 27 / 52 / 100 a second; sets alight: 8 / 15 / 28 damage a second for 3 / 3.5 / 4 s<br>
<b>Good against</b> Skitter, Thrall, Warder, Mender, Shade, Brood · <b>Little use against</b> Husk, Crusher, Burrower, Cantor</td>
</tr>
<tr>
<td><img src="docs/media/tower-lance.jpg" width="460" alt="Lance, Mk I to Mk III"><br>
<b>Lance</b>: sustained single-target beam that ramps up<br>
<i>A focusing spire whose beam grows hotter the longer it holds one target. Melts heavy hulls; wasted on swarms and blunted by shields.</i><br>
<b>Cost</b> 220 / 260 / 500 flux · <b>Range</b> 18 / 20 / 22 m · <b>Targets</b> ground and air · <b>In the campaign</b> after winning The Long Grass<br>
<b>Damage</b> energy, 28 / 52 / 96 a second; grows to ×2.5 / 2.75 / 3 on one target within 4 / 3.5 / 3 s<br>
<b>Good against</b> Husk, Manta, Crusher, Burrower · <b>Little use against</b> Mender</td>
</tr>
<tr>
<td><img src="docs/media/tower-stasis.jpg" width="460" alt="Stasis, Mk I to Mk III"><br>
<b>Stasis</b>: slows everything in its radius<br>
<i>Projects a stasis field that drags on every Chorus unit inside it, walking or flying. Deals no damage — it buys time for the towers that do.</i><br>
<b>Cost</b> 140 / 190 / 360 flux · <b>Range</b> 12 / 14 / 16 m · <b>Targets</b> ground and air · <b>In the campaign</b> after winning First Light<br>
<b>Damage</b> none; slows by 35% / 46% / 58%; bosses by half of that<br>
<b>Good against</b> Dart</td>
</tr>
<tr>
<td><img src="docs/media/tower-rail.jpg" width="460" alt="Rail, Mk I to Mk III"><br>
<b>Rail</b>: long-range armour-piercing line shot<br>
<i>Hurls a slug through everything standing in a line. Slow to cycle and slow to turn, but armour barely notices it was there.</i><br>
<b>Cost</b> 300 / 360 / 770 flux · <b>Range</b> 24 / 26 / 28 m · <b>Targets</b> ground and air · <b>In the campaign</b> after winning Under Glass<br>
<b>Damage</b> kinetic, 160 / 320 / 640 every 3 / 2.7 / 2.4 s; goes through 3 / 5 / 8 enemies and ignores 50% / 75% / 100% of armour<br>
<b>Good against</b> Husk, Warder, Manta, Crusher, Hexer, Cantor, Seraph</td>
</tr>
<tr>
<td><img src="docs/media/tower-quake.jpg" width="460" alt="Quake, Mk I to Mk III"><br>
<b>Quake</b>: ground pulse around itself; hits burrowed units<br>
<i>A pile-driver that slams the deck, staggering every ground unit around it. The only tower that can reach a burrowed enemy.</i><br>
<b>Cost</b> 240 / 290 / 540 flux · <b>Range</b> 10 / 11.5 / 13 m · <b>Targets</b> ground · <b>In the campaign</b> after winning Nine<br>
<b>Damage</b> seismic, 48 / 92 / 172 every 2 / 1.8 / 1.6 s; stops walkers for 0.35 / 0.45 / 0.6 s<br>
<b>Good against</b> Skitter, Husk, Brood, Crusher, Burrower, Cantor · <b>Little use against</b> Mender, Hexer</td>
</tr>
<tr>
<td><img src="docs/media/tower-mortar.jpg" width="460" alt="Mortar, Mk I to Mk III"><br>
<b>Mortar</b>: very long range arcing splash with a minimum range<br>
<i>Lobs plasma shells across the map onto clustered ground units. Cannot hit what is right next to it, and shells take time to land.</i><br>
<b>Cost</b> 320 / 380 / 720 flux · <b>Range</b> 36 / 40 / 45 m · <b>Targets</b> ground · <b>In the campaign</b> after winning Footprints<br>
<b>Damage</b> explosive, 115 / 210 / 400 every 3.5 / 3.2 / 2.8 s; blast of 5 / 6 / 7.5 m; cannot fire closer than 10 / 10 / 11 m<br>
<b>Good against</b> Skitter, Thrall, Mender, Brood · <b>Little use against</b> Dart, Burrower</td>
</tr>
<tr>
<td><img src="docs/media/tower-javelin.jpg" width="460" alt="Javelin, Mk I to Mk III"><br>
<b>Javelin</b>: anti-air missile battery<br>
<i>Locks several flyers at once and looses a volley of homing missiles. Air only until Mk III, which can also engage ground targets at reduced yield.</i><br>
<b>Cost</b> 200 / 240 / 450 flux · <b>Range</b> 24 / 26 / 28 m · <b>Targets</b> air; ground and air from Mk III · <b>In the campaign</b> after winning Weather Coming<br>
<b>Damage</b> explosive, 2 × 60 / 3 × 85 / 4 × 115 every 2 / 1.9 / 1.7 s; 2 / 3 / 4 missiles a volley; Mk III also hits the ground at 60% damage<br>
<b>Good against</b> Wisp, Manta, Seraph</td>
</tr>
<tr>
<td><img src="docs/media/tower-arc.jpg" width="460" alt="Arc, Mk I to Mk III"><br>
<b>Arc</b>: banks charges while idle, then chains lightning; shreds shields<br>
<i>A coil that stores charge between fights and dumps it as chain lightning. Devastating opening burst, double damage to shields, modest once drained.</i><br>
<b>Cost</b> 260 / 310 / 580 flux · <b>Range</b> 15 / 16.5 / 18 m · <b>Targets</b> ground and air · <b>In the campaign</b> after winning Thin Ice<br>
<b>Damage</b> electric, 60 / 105 / 190 every 0.35 / 0.3 / 0.25 s; stores 4 / 6 / 8 charges; each jumps to 3 / 4 / 6 more enemies; ×2 against shields<br>
<b>Good against</b> Skitter, Dart, Warder, Shade, Wisp, Hexer, Cantor, Seraph · <b>Little use against</b> Crusher, Burrower</td>
</tr>
<tr>
<td><img src="docs/media/tower-beacon.jpg" width="460" alt="Beacon, Mk I to Mk III"><br>
<b>Beacon</b>: support: reveals, marks, raises bounty, extends neighbours<br>
<i>A comms mast that strips cloaks, paints targets so they take more damage, pays extra for kills in its light and lends range to towers beside it.</i><br>
<b>Cost</b> 180 / 220 / 400 flux · <b>Range</b> 14 / 17 / 20 m · <b>Targets</b> ground and air · <b>In the campaign</b> after winning An Audience<br>
<b>Damage</b> none; reveals Shades; enemies take +15% / 22% / 30% damage and pay +10% / 15% / 20%; neighbours reach +8% / 12% / 16%<br>
<b>Good against</b> Shade</td>
</tr>
<tr>
<td><img src="docs/media/tower-dronebay.jpg" width="460" alt="Drone Bay, Mk I to Mk III"><br>
<b>Drone Bay</b>: autonomous drones that hunt carriers and tow loose cores home<br>
<i>Launches Warden drones that chase down core carriers anywhere in their leash and tow dropped Embers home far faster than they drift.</i><br>
<b>Cost</b> 340 / 440 / 910 flux · <b>Range</b> 26 / 30 / 34 m · <b>Targets</b> ground and air · <b>In the campaign</b> after winning The Singing Sand<br>
<b>Damage</b> energy, 2 × 20 / 3 × 32 / 4 × 52 a second; 2 / 3 / 4 drones; cores in tow come home ×2 / 2.5 / 3 as fast<br>
<b>Good against</b> whoever carries a core · <b>Little use against</b> Mender</td>
</tr>
</table>
<!-- /table:towers -->

**Damage types.** *Hull* is an enemy's health. Armour takes a fixed amount off each hit, so it stops many small bullets better than one big one. A shield is hit before the hull.

<!-- table:damage-types -->
| Damage type | Towers | Against armour | Against shields |
|---|---|---|---|
| Kinetic | Sentry, Rail | every hit loses the armour value, down to 15% at worst | ×1 |
| Thermal | Scorch | ignores it | ×1 |
| Energy | Lance, Drone Bay | ignores it | ×0.5 |
| Explosive | Mortar, Javelin | every hit loses the armour value, down to 15% at worst | ×1 |
| Electric | Arc | ignores it | ×2 |
| Seismic | Quake | ignores it | ×1 |
<!-- /table:damage-types -->

## The Chorus

![All fifteen kinds with their names, to the same scale](docs/media/chorus-lineup.jpg)

Walkers follow the road and your maze. Flyers ignore both and come along an air lane. In the pictures below
the small ones are shown larger than the big ones; the picture above has the true sizes. "Send" is what VESTA recommends.

<!-- table:enemies -->
<table>
<tr>
<td><img src="docs/media/enemy-skitter.jpg" width="260" alt="Skitter"><br>
<b>Skitter</b>: small, walks, 6 m/s, carries 1 core<br>
<i>Six-legged swarm unit. Fragile, quick and never alone.</i><br>
<b>Hull</b> 36 · <b>Bounty</b> 2 flux<br>
<b>Takes more from</b> thermal ×1.25 · <b>less from</b> seismic ×0.9<br>
<b>Send</b> Scorch, Quake, Mortar, Arc, Sentry · <b>First met in</b> First Light</td>
</tr>
<tr>
<td><img src="docs/media/enemy-thrall.jpg" width="260" alt="Thrall"><br>
<b>Thrall</b>: medium, walks, 3.6 m/s, carries 1 core<br>
<i>Standard line infantry of the Chorus. No tricks, no weaknesses.</i><br>
<b>Hull</b> 110 · <b>Armour</b> 1 · <b>Bounty</b> 5 flux<br>
<b>Takes more from</b> nothing · <b>less from</b> nothing<br>
<b>Send</b> Sentry, Scorch, Mortar · <b>First met in</b> First Light</td>
</tr>
<tr>
<td><img src="docs/media/enemy-husk.jpg" width="260" alt="Husk"><br>
<b>Husk</b>: large, walks, 2.6 m/s, carries 1 core<br>
<i>Slow walker under heavy plates. Small-calibre kinetic fire barely scratches it; beams and tremors do.</i><br>
<b>Hull</b> 380 · <b>Armour</b> 10 · <b>Bounty</b> 18 flux<br>
<b>Takes more from</b> energy ×1.2, seismic ×1.25 · <b>less from</b> kinetic ×0.75, thermal ×0.8, electric ×0.85<br>
<b>Send</b> Lance, Rail, Quake · <b>First met in</b> Weather Coming</td>
</tr>
<tr>
<td><img src="docs/media/enemy-dart.jpg" width="260" alt="Dart"><br>
<b>Dart</b>: small, walks, 9 m/s, carries 1 core<br>
<i>Two-legged sprinter bred to snatch cores. First to any Ember left loose on its road.</i><br>
<b>Hull</b> 60 · <b>Bounty</b> 6 flux<br>
<b>Takes more from</b> electric ×1.2 · <b>less from</b> explosive ×0.7<br>
<b>Send</b> Stasis, Sentry, Arc · <b>First met in</b> The Long Grass</td>
</tr>
<tr>
<td><img src="docs/media/enemy-warder.jpg" width="260" alt="Warder"><br>
<b>Warder</b>: medium, walks, 3.2 m/s, carries 1 core<br>
<i>Projects a shield dome over nearby allies. Electric discharge collapses the lattice.</i><br>
<b>Hull</b> 180 · <b>Armour</b> 2 · <b>Shield</b> 80, regrows 12 a second · <b>Bounty</b> 18 flux<br>
<b>Trait</b> gives allies within 9 m a shield of 50<br>
<b>Takes more from</b> electric ×1.25 · <b>less from</b> nothing<br>
<b>Send</b> Arc, Scorch, Rail · <b>First met in</b> Under Glass</td>
</tr>
<tr>
<td><img src="docs/media/enemy-mender.jpg" width="260" alt="Mender"><br>
<b>Mender</b>: medium, hovers along the road, 3.4 m/s, carries nothing<br>
<i>A drifting jelly-crystal that knits wounded allies back together. Carries nothing; kill it first.</i><br>
<b>Hull</b> 150 · <b>Bounty</b> 14 flux<br>
<b>Trait</b> heals allies within 8 m by 9 a second<br>
<b>Takes more from</b> kinetic ×1.1, thermal ×1.3 · <b>less from</b> energy ×0.8, seismic ×0.2<br>
<b>Send</b> Scorch, Sentry, Mortar · <b>First met in</b> An Audience</td>
</tr>
<tr>
<td><img src="docs/media/enemy-shade.jpg" width="260" alt="Shade"><br>
<b>Shade</b>: medium, walks, 4.6 m/s, carries 1 core<br>
<i>Low, sleek and cloaked until a Beacon paints it or it brushes past a tower.</i><br>
<b>Hull</b> 130 · <b>Bounty</b> 9 flux<br>
<b>Trait</b> cannot be seen or shot until 6 m from a tower, or in a Beacon's light<br>
<b>Takes more from</b> thermal ×1.15, electric ×1.2 · <b>less from</b> nothing<br>
<b>Send</b> Beacon, Arc, Scorch · <b>First met in</b> Footprints</td>
</tr>
<tr>
<td><img src="docs/media/enemy-brood.jpg" width="260" alt="Brood"><br>
<b>Brood</b>: large, walks, 2.9 m/s, carries 1 core<br>
<i>A bloated carrier whose egg-sac bursts into skitters when it dies. Choose where you pop it.</i><br>
<b>Hull</b> 300 · <b>Armour</b> 2 · <b>Bounty</b> 12 flux<br>
<b>Trait</b> bursts into 6 Skitters<br>
<b>Takes more from</b> thermal ×1.3, explosive ×1.2, seismic ×1.1 · <b>less from</b> nothing<br>
<b>Send</b> Scorch, Mortar, Quake · <b>First met in</b> The Singing Sand</td>
</tr>
<tr>
<td><img src="docs/media/enemy-wisp.jpg" width="260" alt="Wisp"><br>
<b>Wisp</b>: small, flies, 8.5 m/s, carries 1 core<br>
<i>Fast, light flyer on four crystal wings. Ignores the maze entirely.</i><br>
<b>Hull</b> 45 · <b>Bounty</b> 5 flux<br>
<b>Takes more from</b> electric ×1.2 · <b>less from</b> nothing<br>
<b>Send</b> Javelin, Arc, Sentry · <b>First met in</b> Thin Ice</td>
</tr>
<tr>
<td><img src="docs/media/enemy-manta.jpg" width="260" alt="Manta"><br>
<b>Manta</b>: large, flies, 4.5 m/s, carries 1 core<br>
<i>Armoured glider. Autocannon rounds skip off its belly; missiles and beams do not.</i><br>
<b>Hull</b> 320 · <b>Armour</b> 6 · <b>Bounty</b> 31 flux<br>
<b>Takes more from</b> energy ×1.1, explosive ×1.2 · <b>less from</b> kinetic ×0.8, electric ×0.9<br>
<b>Send</b> Javelin, Lance, Rail · <b>First met in</b> The Singing Sand</td>
</tr>
<tr>
<td><img src="docs/media/enemy-crusher.jpg" width="260" alt="Crusher"><br>
<b>Crusher</b>: huge, walks, 2.5 m/s, carries 2 cores<br>
<i>A walking siege mass with enormous reserves. Hauls two cores at once.</i><br>
<b>Hull</b> 2000 · <b>Armour</b> 8 · <b>Bounty</b> 108 flux<br>
<b>Takes more from</b> energy ×1.15, seismic ×1.3 · <b>less from</b> kinetic ×0.85, thermal ×0.8, electric ×0.8<br>
<b>Send</b> Quake, Lance, Rail · <b>First met in</b> Nine</td>
</tr>
<tr>
<td><img src="docs/media/enemy-hexer.jpg" width="260" alt="Hexer"><br>
<b>Hexer</b>: medium, hovers along the road, 3.3 m/s, carries nothing<br>
<i>Hovering jammer. Its pulse silences every tower nearby for a few seconds.</i><br>
<b>Hull</b> 240 · <b>Shield</b> 80, regrows 10 a second · <b>Bounty</b> 24 flux<br>
<b>Trait</b> silences (switches off) towers within 10 m for 2.5 s, every 9 s<br>
<b>Takes more from</b> kinetic ×1.1, electric ×1.3 · <b>less from</b> energy ×0.9, seismic ×0.2<br>
<b>Send</b> Arc, Rail, Sentry · <b>First met in</b> Dead Air</td>
</tr>
<tr>
<td><img src="docs/media/enemy-burrower.jpg" width="260" alt="Burrower"><br>
<b>Burrower</b>: large, tunnels, 3.8 m/s, carries 1 core<br>
<i>Tunnels beneath the maze where only a Quake can reach it, then surfaces beside the Hearth.</i><br>
<b>Hull</b> 400 · <b>Armour</b> 5 · <b>Bounty</b> 32 flux<br>
<b>Trait</b> tunnels, and comes up within 20 m of the Hearth, as the road goes<br>
<b>Takes more from</b> seismic ×1.5 · <b>less from</b> thermal ×0.7, explosive ×0.8, electric ×0.6<br>
<b>Send</b> Quake, Lance · <b>First met in</b> What the Forge Makes</td>
</tr>
<tr>
<td><img src="docs/media/enemy-cantor.jpg" width="260" alt="Cantor"><br>
<b>Cantor</b> (boss): walks, 2.5 m/s, carries 3 cores<br>
<i>The mouthpiece of the Chorus. Sheds and regrows its shield in phases, calls reinforcements and carries three cores; each one slows it.</i><br>
<b>Hull</b> 9000 · <b>Armour</b> 10 · <b>Shield</b> 2000, regrows 50 a second · <b>Bounty</b> 750 flux<br>
<b>Trait</b> 3 times the shield returns and 6 Thralls come to help<br>
<b>Takes more from</b> seismic ×1.1 · <b>less from</b> kinetic ×0.8, thermal ×0.8, explosive ×0.9, electric ×0.9<br>
<b>Send</b> Arc, Quake, Rail · <b>First met in</b> An Audience</td>
</tr>
<tr>
<td><img src="docs/media/enemy-seraph.jpg" width="260" alt="Seraph"><br>
<b>Seraph</b> (boss): flies, 3.2 m/s, carries 2 cores<br>
<i>Six-winged flying boss. Its halo bombards the towers beneath it into silence. Each core it carries slows it.</i><br>
<b>Hull</b> 6000 · <b>Armour</b> 6 · <b>Shield</b> 1200, regrows 30 a second · <b>Bounty</b> 600 flux<br>
<b>Trait</b> silences (switches off) towers within 9 m below it for 3 s, every 8 s<br>
<b>Takes more from</b> explosive ×1.15, electric ×1.15 · <b>less from</b> kinetic ×0.85, energy ×0.85<br>
<b>Send</b> Javelin, Arc, Rail · <b>First met in</b> Nine</td>
</tr>
</table>
<!-- /table:enemies -->

<!-- table:elites -->
From wave 6 on, **elite** units may come: larger, with 2.5 times the hull, 1.5 times the shield, 1 more armour and 2.25 times the bounty.
<!-- /table:elites -->

| ![The Cantor walks toward the Hearth behind a pack of Darts](docs/media/boss.jpg) | ![The Seraph in front of the planet, above the Orbital Hearth](docs/media/boss-seraph.jpg) |
|---|---|
| **The Cantor** walks, and can carry off three cores at once. | **The Seraph** flies over the maze and silences what stands below it. |

## Waves

Each mission has a written script of waves. A kind is introduced where you can look at it, then it comes back in numbers and in company, with a
rest after a hard wave. As an example, the third mission as written for Warden:

<!-- table:wave-example -->
| Wave | What comes on Warden | Idea |
|---:|---|---|
| 1 | 15 Skitters | Skitters on the south lane |
| 2 | 9 Skitters, 6 Thralls | Skitters, then Thralls on the north lane |
| 3 | 28 Skitters, 8 Thralls, 1 Husk | Skitters and Thralls south, then a single Husk north |
| 4 | 16 Thralls, 4 Darts | Thralls north, Darts south |
| 5 | 9 Thralls, 22 Skitters, 3 Husks | Storm surge: Husks among Thralls |
| 6 | 50 Skitters | Skitters in the rain |
| 7 | 28 Thralls, 6 Darts | Thralls in both lanes, Darts behind |
| 8 | 3 Husks, 46 Skitters, 8 Thralls | Armour north, swarm south |
| 9 | 4 Husks, 50 Skitters, 14 Thralls | Armour south, swarm north |
| 10 | 1 elite Husk, 48 Thralls, 7 Darts | An elite Husk leads the line |
| 11 | 92 Skitters, 12 Darts | Darts and Skitters test both lanes |
| 12 | 11 Husks, 16 Darts, 24 Thralls, 36 Skitters | A wall of Husks with Darts tucked in behind |
<!-- /table:wave-example -->

The scripts of all 13 missions are in [the guide](docs/GUIDE.md#every-wave-of-the-campaign).

**How they grow.** Every unit gets tougher from wave to wave, while its bounty stays the same. In a skirmish, and wherever the Chorus composes a wave itself, it has a budget of
*threat* that rises with each wave, with surges and rests.

<details>
<summary>Threat, toughness and flux in waves 1, 5, 10, 15 and 20</summary>

<!-- table:wave-curve -->
| Wave | 1 | 5 | 10 | 15 | 20 |
|---|---:|---:|---:|---:|---:|
| Threat the Chorus may spend (Warden) | 30 | 157 | 433 | 843 | 1424 |
| Hull and shield of every unit | ×1 | ×1.11 | ×1.54 | ×2.3 | ×3.4 |
| Flux for clearing it (Warden) | 40 | 88 | 148 | 208 | 268 |
| The same without losing a core | 50 | 110 | 185 | 260 | 335 |
| Flux for calling it 20 s early | 30 | 42 | 57 | 72 | 87 |
<!-- /table:wave-curve -->

The usual curve, with a surge every fifth wave. A skirmish draws its own rhythm from its seed.

</details>

**Calling a wave early** (`N`) pays flux for every second of the countdown you skip, more in later waves, and adds to the score. The price: less time to
build, and the last of the old wave may still be on the road.

**Who plans the waves** depends on the mission:

- **Scripted** (missions 1 to 3): exactly as written.
- **Adaptive** (missions 4 to 12, and the usual skirmish): the written wave stays, but the Chorus trades a part of it for units that counter your
  defence, and adds *stratagems* such as an EMP storm, a decoy or an air raid. The Cantor makes these choices and tells you
  about it.
- **Unbound** (mission 13, and "Chorus Unbound" in a skirmish): a language model writes the whole wave within its budget, around the bosses. Without
  one these missions play as adaptive.

The harder the difficulty, the more it may change:

<!-- table:director-share -->
|  | Recruit | Warden | Veteran | Nightmare |
|---|---:|---:|---:|---:|
| Share of a written wave the Chorus may trade | 12% | 30% | 45% | 57% |
| Stratagems it may add to a wave | 1 | 2 | 3 | 4 |
<!-- /table:director-share -->

Before each wave you see what is coming; the harder the difficulty, the more often that forecast is incomplete.

## The campaign

![The campaign map](docs/media/campaign.jpg)

<!-- table:missions -->
|  | Mission | Biome | Waves | Cores | Gates | Director | New enemies | Winning it unlocks |
|---:|---|---|---:|---:|---|---|---|---|
| 1 | **First Light** | jungle | 8 | 10 | 1 | scripted | Skitter, Thrall | Stasis, Recall Pulse |
| 2 | **The Long Grass** | jungle | 10 | 10 | 2 | scripted | Dart | Lance |
| 3 | **Weather Coming** | jungle | 12 | 10 | 2 | scripted | Husk | Javelin, Orbital Lance |
| 4 | **Thin Ice** | glacier | 12 | 9 | 2 + 1 air | adaptive | Wisp | Arc |
| 5 | **Under Glass** | glacier | 13 | 9 | 2 + 1 air | adaptive | Warder | Rail |
| 6 | **An Audience** | glacier | 16 | 10 | 2 + 1 air | adaptive | Mender, Cantor (boss) | Beacon |
| 7 | **Footprints** | desert canyon | 13 | 8 | 3 + 1 air | adaptive | Shade | Mortar |
| 8 | **The Singing Sand** | desert canyon | 14 | 9 | 2 + 2 air | adaptive | Brood, Manta | Drone Bay |
| 9 | **Nine** | desert canyon | 16 | 8 | 2 + 2 air | adaptive | Crusher, Seraph (boss) | Quake |
| 10 | **What the Forge Makes** | volcanic foundry | 14 | 8 | 2 + 1 air | adaptive | Burrower | Overclock |
| 11 | **Dead Air** | volcanic foundry | 15 | 8 | 3 + 1 air | adaptive | Hexer | – |
| 12 | **Please** | volcanic foundry | 17 | 10 | 2 + 2 air | adaptive | (Cantor returns) | – |
| 13 | **The Last Verse** | orbital station | 20 | 12 | 3 + 3 air | unbound | (Seraph returns), (Cantor returns) | – |
<!-- /table:missions -->

| ![Verdant Reach](docs/media/biome-verdant.jpg) | ![Glacier Line](docs/media/biome-glacier.jpg) |
|---|---|
| **Verdant Reach**, jungle | **Glacier Line** |
| ![Dune Sea](docs/media/biome-dunes.jpg) | ![Caldera Forge](docs/media/biome-caldera.jpg) |
| **Dune Sea**, desert canyon | **Caldera Forge**, volcanic foundry |

![Orbital Hearth](docs/media/biome-orbital.jpg)

**Orbital Hearth**, space station

| ![A briefing before a mission](docs/media/briefing.jpg) | ![The debrief after a mission](docs/media/debrief.jpg) |
|---|---|
| Every mission opens with a briefing by the crew of the station. | The debrief: medal, score, what each tower did, and what the Chorus was thinking. |

## Abilities

![The beam of the Orbital Lance moves across the road and leaves a wall of fire in a column of Thralls](docs/media/orbital-lance.jpg)

<!-- table:abilities -->
| Ability | Key | Recharge | What it does | In the campaign, after winning |
|---|---|---:|---|---|
| **Orbital Lance** | `Z` | 75 s | 700 energy damage, +70 for every wave before this one, on a strip of 44 × 6 m, 1.2 s after the call; the ground burns for 3 s | Weather Coming |
| **Overclock** | `C` | 60 s | ×1.6 rate of fire within 12 m for 8 s; ends and blocks jamming | What the Forge Makes |
| **Recall Pulse** | `B` | 90 s | loose cores drift ×6 as fast for 6 s; nothing can take them for the first 2.5 s | First Light |
<!-- /table:abilities -->

## Tech tree

![The tech tree](docs/media/tech.jpg)

Victories pay *Insight*, more for a better medal and a harder difficulty. It buys small permanent perks:
<!-- table:tech-summary -->
20 perks in 4 branches (ordnance, engineering, hearth, command); the whole tree costs 132 Insight.
<!-- /table:tech-summary -->
All of them are listed in [the guide](docs/GUIDE.md#tech-tree).

## Difficulty

Recruit, Warden, Veteran and Nightmare. Warden is the one the game is made for; the harder ones have tougher, faster and more numerous enemies, less flux and a more cunning Chorus, and pay more score and Insight.
On Veteran and Nightmare some missions also have extra elites or a second boss.

<details>
<summary>What each difficulty changes</summary>

<!-- table:difficulty -->
|  | Recruit | Warden | Veteran | Nightmare |
|---|---:|---:|---:|---:|
| Enemy hull and shield | ×0.75 | ×1 | ×1.35 | ×1.75 |
| Enemy speed | ×0.92 | ×1 | ×1.05 | ×1.1 |
| Units in a written wave | ×0.85 | ×1 | ×1.1 | ×1.2 |
| Budget of the Chorus's own waves | ×0.85 | ×1 | ×1.15 | ×1.25 |
| How cunning it is (0 to 1) | 0.2 | 0.5 | 0.75 | 0.95 |
| Bounty and wave bonus | ×1.15 | ×1 | ×0.92 | ×0.85 |
| Starting flux | ×1.25 | ×1 | ×0.9 | ×0.85 |
| Interest every 10 s | 1.5% | 1.2% | 1% | 0.8% |
| Ember cores | +1 | 0 | 0 | −1 |
| Score | ×0.75 | ×1 | ×1.4 | ×2 |
<!-- /table:difficulty -->

</details>

## Skirmish

![The skirmish screen with a generated map](docs/media/skirmish.jpg)

Pick a biome, a size and 5 to 50 waves, or endless, and play a generated map. Before you launch you see the plan of the map, who is coming, and whether the ground is
gentle or harsh.

**What you have unlocked counts.**

<!-- table:skirmish-start -->
A new player has 6 towers here from the start (Sentry, Scorch, Lance, Stasis, Mortar, Javelin) and one ability (Recall Pulse). What the campaign unlocks is added to them.
<!-- /table:skirmish-start -->

The same seed, biome and size always give the same map. Which enemies come, in what order, and how tough they are also depend on your unlocked towers and abilities, and on the
ground: the hull of the enemies is raised or lowered, sometimes by almost half, so that a difficulty means about the same on every map and for every player. While you play, the Chorus
changes the waves to fit your defence.

- **Today's vigil**: one map a day, 15 waves on Warden with two mutators. Map, length, difficulty and mutators are the same for everybody who plays that day; the enemies depend on what
  you have unlocked, as above.
- **Challenge codes**: 15 characters that hold the seed, the world and all the rules. Copy yours, and a friend gets the same map under the same rules. You meet the same enemies if both
  of you have unlocked the same.
- **Endless**: no last wave.
- **Ask ATLAS**: describe the map you want. With a language model ATLAS, the surveyor, designs it; without one the wish is read by its keywords.

Sixteen generated maps side by side, and how they are measured: [docs/SKIRMISH.md](docs/SKIRMISH.md#looked-at-in-the-game).

## Mutators

![Night Raid: the battle is fought in darkness](docs/media/night-raid.jpg)

They change the rules of a skirmish, and multiply its score. Above, **Night Raid**.

<details>
<summary>All 14 mutators</summary>

<!-- table:mutators -->
| Mutator | What changes | Score |
|---|---|---:|
| **Fog of War** | You only see the Chorus inside tower range, and VESTA cannot preview the next wave. Beacons become eyes. | ×1.35 |
| **Iron Chorus** | Every unit grows +4 armour and 25% thicker shields. Small-calibre fire stops mattering. | ×1.3 |
| **Glass Embers** | The Hearth holds a single Ember core. Lose it and the vigil ends. | ×1.5 |
| **Rich Veins** | +200 starting flux, +35% bounty and +25% interest — but the rich seam draws a hardier brood (+15% hull). | ×0.8 |
| **No Refunds** | Towers cannot be sold. Every placement is permanent. | ×1.15 |
| **Swift Tide** | The Chorus moves 25% faster and the lull between waves is 40% shorter. | ×1.3 |
| **Night Raid** | The battle is fought in darkness: towers lose 15% range and the Chorus has half again as many stratagems to spend. | ×1.25 |
| **Tower Tax** | Every tower already standing makes the next build or upgrade 5% dearer. Fewer, better towers. | ×1.6 |
| **Undying Chorus** | Every unit knits itself back together at 1.5% of its hull per second. Burst it down or lose the work. | ×1.4 |
| **Paragons** | Elite units are far more common (+20% chance per group). They pay well — if they die. | ×1.2 |
| **Skeleton Crew** | Only twelve towers may stand at once, but each hits 25% harder. | ×1.2 |
| **Crescendo** | Every wave is 30% larger. Clearing one pays 25% more. | ×1.2 |
| **Static Skies** | A charged atmosphere: electric damage +35%, energy damage −25%, and Warden abilities recharge 25% slower. | ×1.1 |
| **Heavy Embers** | Dropped cores drift home at half speed. Every loose Ember is an invitation. | ×1.2 |
<!-- /table:mutators -->

</details>

## Expansions

![The expansions screen, where ATLAS takes commissions](docs/media/expansions.jpg)

Describe a campaign in a sentence, and ATLAS writes it: three to five missions with maps, waves, a twist and dialogue. It needs a language model, and takes one to three
minutes with a local one. Finished campaigns stay on your computer and play without it.

## The characters

![VESTA answers a question during a battle](docs/media/comms-vesta.jpg)

*A question typed in the battle, and VESTA's answer from a local language model. The yellow Javelin was built on an order typed to her: "Put a Javelin near the gate."*

| | With AI services | Without |
|---|---|---|
| **VESTA**, tactical adviser | Answers whatever you type, or say while holding `V`, about the battle in front of you. Carries out orders in plain language: "put a Sentry near the gate". | Written lines for what happens in the battle, a forecast of the next wave, answers to common questions and simple build orders. |
| **ROOK**, engineer | Comments on your towers and your spending, with opinions. | The same from written lines. |
| **The Cantor**, voice of the Chorus | Reads how you defend, plans waves against it, tells you so, and remembers you between missions. After the battle you can read its reasoning. | A rule-based planner counters your towers; the Cantor speaks written lines. |
| **ATLAS**, surveyor | Designs skirmish maps from a wish and writes expansions. | Reads map wishes by keywords. Plays its part in the campaign from the script. |

All four speak when a voice service is set up. Every line is also shown as text.

## AI services (optional)

Nothing is set up in a fresh copy, and nothing is contacted. Three
services add to the game, each on its own, chosen in the game under **Settings, Minds, AI services**:

| ![The AI services screen of a fresh copy: no service](docs/media/ai-services.jpg) | ![A service has been chosen and its test has passed](docs/media/ai-services-test.jpg) |
|---|---|
| A fresh copy: nothing is set up. | A server on this computer, chosen and tested. |

| Service | Used for | Free, on your own computer | Online, with your own key |
|---|---|---|---|
| Language model | the Cantor's waves, VESTA's and ROOK's replies, ATLAS campaigns | LM Studio, Ollama, llama.cpp, vLLM | Anthropic, OpenAI, Google Gemini, OpenRouter, Groq, Mistral, xAI |
| Voices | the characters speak | your browser's voices, Kokoro, Speaches, Chatterbox, LocalAI | ElevenLabs, Google Gemini |
| Hearing | talking to VESTA (hold `V`) | your browser's recognition, Speaches, whisper.cpp, LocalAI | Groq, OpenAI |

Any other server with an OpenAI-style interface works through "Another server". The programs may run on another computer in your network, the
one with the graphics card for example: [how to point the game at it](docs/AI_SERVICES.md#a-program-on-another-computer-in-the-house). Keys stay on the computer that runs the game and are sent
only to the provider they belong to. The **Test** button says whether a provider and your key work; the online ones follow their
documentation ([how they were checked](docs/AI_SERVICES.md#how-the-providers-were-checked)).
What is sent to whom, step-by-step setups and how much a mission uses:
[docs/AI_SERVICES.md](docs/AI_SERVICES.md). Configuration by file or environment variable: [server/README.md](server/README.md).

The four seats can be given to a crew of your own, with their names, characters, lines and voices, for skirmishes and expansions,
and the crew can play a battle itself while you watch: [docs/CREW.md](docs/CREW.md).

### Preparing the voices ahead of time

A voice program on your own computer can need several seconds for a line it has not spoken before, and a remark that waits too long
for its sound is shown as text only. Every line is kept once it has been spoken, and is heard at once from then on. To have the
whole script ready before you play, leave the game running (`npm start`) and type in a second terminal, in the game's folder:

```bash
npm run voices
```

It speaks every scripted line once, about 1,200 of them, in the voices chosen on the AI services screen. It skips what is already
kept and can be stopped and started again. With a voice program on your own computer the whole script takes one to two hours.

- `npm run voices rook` prepares one character: `vesta`, `rook`, `atlas` or `cantor`.
- `npm run voices dry` lists what is missing and speaks nothing.
- After you give a character another voice, run it again: a kept line belongs to the voice that spoke it.
- With an online voice provider it asks for the word `paid` first (`npm run voices paid`): the script is about 82,000 letters.

Lines that a language model writes during a battle cannot be prepared. More: [docs/VOICES.md](docs/VOICES.md).

## Settings worth knowing

![The settings screen](docs/media/settings.jpg)

- **Graphics device**: the chip the browser is drawing with, by name; under built-in graphics, and where there is no graphics card, it says what to do, and
  that Low is much faster while the Quality is above it.
- **Quality**: Low, Medium, High, Ultra. They change shadows, ambient occlusion, light shafts, anti-aliasing and the detail of models. Low also draws at 80% of the
  resolution. **Resolution scale** goes from 50% to 200%.
- **Hold frame rate** (on by default): when the graphics card falls behind, the battlefield is drawn at a lower resolution, down to 70%, until it keeps up. The
  interface stays sharp. `F3` shows the frame rate, the resolution in use and the graphics device.
- **Copy performance report**: puts the graphics device, the settings and the frame rate of the last battle on the clipboard as a short text, and sends nothing anywhere.
- **Colour-blind mode**: danger is orange, safe is blue and white, in battle and menus. Shapes, icons and words that carry the same meaning are there in both modes.
- **Subtitles**: types out the line beside the speaker. The comms log keeps it either way.
- **The Chorus thinks**, **VESTA and ROOK answer**, **Spoken voices**: switch each use of the AI services off without removing the service.

| ![Colour-blind mode off](docs/media/colourblind-off.jpg) | ![Colour-blind mode on](docs/media/colourblind-on.jpg) |
|---|---|
| The usual colours | Colour-blind mode |

## Controls

| | |
|---|---|
| Camera | `W A S D` or arrows pan (`Shift` faster), `Q E` rotate, wheel zooms toward the cursor, middle-drag pans, right-drag orbits, screen-edge pan (optional) |
| Build | `1`–`9`, `0`, `-` pick a tower, click a pad to place, hold `Shift` to keep placing (drag for a row), `Esc` or right-click cancels |
| Tower | click to select, `U` upgrade, `X` or `Delete` sell, `T` targeting mode |
| Abilities | `Z` Orbital Lance (click to fire along the road, or press and drag to set the direction), `C` Overclock, `B` Recall Pulse |
| Time | `Space` pause, `]` faster, `[` slower, `N` call the next wave early, `R` rewind to checkpoint |
| Comms | `Enter` type to VESTA, hold `V` to talk, `H` jump to the Hearth |
| Other | `F3` frame rate and graphics device, `Esc` pause menu (Save and leave is there) |

## For developers

- [docs/DESIGN.md](docs/DESIGN.md): the game. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the
  modules and how to verify work. [docs/ASSET_SPEC.md](docs/ASSET_SPEC.md): the model contract. [docs/SKIRMISH.md](docs/SKIRMISH.md): how generated maps are made and
  measured. [docs/STORY.md](docs/STORY.md): the story, **with the whole plot**.
- `npm run typecheck`, `npm test`. `npm run e2e` plays the whole game in Chrome with a real mouse and keyboard
  ([docs/QA.md](docs/QA.md)); `npm run e2e by-hand` runs one journey, and `npm run e2e first-run services clone` two of them the
  way a fresh clone would see them.
- `EV_PERF=1 npm test` also asserts speeds, which otherwise are only printed; for an idle computer.
- **On Windows**, a journey, a speaker and an option without a value are plain words, which every shell and npm pass on:
  `npm run e2e by-hand vesta`, `npm run e2e first-run services clone`, `npm run e2e list`, `npm run voices rook check`,
  `npm run readme check`. Only an option with a value still stands after ` -- `, as in
  `npm run e2e all-missions -- --missions c2m3,c5m1`. Such a line works in the Command Prompt. In PowerShell type `npm.cmd` in
  place of `npm` for it, and `npx.cmd` in place of `npx` when a line has a comma in it: PowerShell otherwise keeps the two dashes for
  itself and splits `a,b` in two. If you read "Unknown cli flag", the dashes were lost on the way.
- Many lines in the documents end in a note after a `#`. bash and PowerShell leave the note out. The Command Prompt has no such notes
  and passes them on as words: type a line only up to its `#` there. `npm start`, `npm run e2e`, `npm run voices` and
  `npm run readme` leave the note out by themselves.
- Some lines are bash and need another form on Windows. A variable in front of a line: in PowerShell it is `$env:EV_PERF = "1"` and
  then `npm test`, in the Command Prompt `set EV_PERF=1` and then `npm test`; both hold until the window is closed. `&&` between two
  commands: the Command Prompt and PowerShell 7 know it, in Windows PowerShell 5.1 type the two commands one after the other. `grep`
  is not part of Windows: `findstr` does its work in the Command Prompt, `Select-String` in PowerShell.
- A check on GitHub runs the types, the tests and the build on Linux, Windows and macOS at every push, and on Windows it types a few
  of the lines of this page in PowerShell and in the Command Prompt. What was tested, on which systems, and what is still open:
  [docs/QA.md](docs/QA.md).
- `npm run readme` writes the tables of this page and of the guide from the game's data. A test fails when they are out of date.
- `npm run app` makes the desktop app for the system it runs on, in `desktop/out`: an AppImage, a DMG for each kind of Mac, or a
  Windows installer. `npm run app smoke` also starts the Linux one without a window, up to the title screen. The tools for it
  (Electron, electron-builder) are installed into `desktop/` at the first run, about 120 MB; playing from a copy never needs them.
  Pushing a version tag makes all three on GitHub and attaches them to a draft release (`.github/workflows/packages.yml`).
- `npm run models` rebuilds every model from the scripts in `assets/blender` (needs Blender 4.5: set the environment variable `BLENDER` to the path of the program).
- `npx tsx tools/balance/run.ts` plays the game headless with bots and prints win rates.
- Dev pages (with `npm start dev`): `/dev/mission.html` (battle sandbox), `/dev/world.html`
  (biomes), `/dev/zoo.html` (every model in motion), `/dev/viewer.html`, `/dev/ui.html`.

## Credits and licences

The game is under the MIT licence, see [LICENSE](LICENSE). It stands on:

| | Used for | Licence |
|---|---|---|
| [three.js](https://threejs.org) | 3D rendering | MIT |
| [Preact](https://preactjs.com) and @preact/signals | the interface | MIT |
| [Vite](https://vite.dev) | building it | MIT |
| [meshoptimizer](https://github.com/zeux/meshoptimizer), its simplifier | levels of detail; a copy is in `src/render/lod` | MIT |
| [Barlow and Barlow Semi Condensed](https://github.com/jpt/barlow), [Chakra Petch](https://github.com/m4rc1e/Chakra-Petch), [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), packed by Fontsource | lettering | SIL Open Font License 1.1 |
