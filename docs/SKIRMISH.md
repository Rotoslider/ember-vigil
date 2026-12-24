# Skirmish, generated maps and ATLAS: what they are worth

Measured on the night of 2026-12-23/24 with the balance bot (`tools/balance`, LLM off, no tech), in the real game for the pictures, and through
the running game server for ATLAS. The machine was shared; the sims are deterministic, so only the timings suffered.

## In short

| | before | after |
|---|---|---|
| Veteran, competent bot, whole arsenal | 97% wins, 78% of the cores | 96%, 76% |
| Nightmare, expert bot, whole arsenal | 76% wins, 51% | **69%, 38%** (target 60 to 80%, under half) |
| Spread between maps (standard deviation of cores kept, dice removed), Veteran / Nightmare | 0.23 / 0.31 | **0.17 / 0.16** |
| Shapes, worst to best mean, Veteran / Nightmare | 56 to 95% / 33 to 80% | 57 to 88% / 27 to 61% |
| **New Warden's six towers** (16 maps): Recruit novice / Warden competent / Veteran competent | 75% / 75% / 31% wins | **100% / 100% / 75%** |
| Shortest way out for a thief, medium map | 10 steps | 18 steps |
| 20-wave script | the same 13 debuts in the same order every game | cast, order, favourite attack and rhythm from the seed |
| ATLAS missions left with stock dialogue | 1 in each of 4 campaigns | 0 of 31 (8 campaigns) |

"Before" and "after" are 72 maps × 2 bot seeds a row. The "after" maps (seeds 2100 to 2307) were not used for the fit.

## 1. The generator

`npx tsx tools/mapgen.ts --survey 6`: 720 maps (8 shapes × 3 sizes × 5 biomes × 6 seeds), all valid, no warnings. Minimum / median / maximum:

| map (min/median/max) | in | out | gates | air | covered | open | fire in | fire out | harsh % | hull % |
|---|---|---|---|---|---|---|---|---|---|---|
| small serpentine | 27/46/72 | 14/23/43 | 1/1/2 | 1/1/1 | 38/42/42 | 0/0/18 | 193/292/387 | 1/122/326 | 0/40/77 | 72/110/150 |
| small spiral | 25/41/65 | 20/41/65 | 1/1/2 | 1/1/1 | 29/41/42 | 0/0/22 | 139/210/265 | 139/196/253 | 13/26/53 | 94/127/144 |
| small crossroads | 24/30/41 | 14/17/23 | 2/2/2 | 1/1/1 | 34/41/42 | 0/0/22 | 133/170/190 | 48/96/163 | 37/66/81 | 69/83/111 |
| small twin_lanes | 24/36/44 | 14/26/39 | 1/1/2 | 1/1/1 | 26/40/42 | 0/0/23 | 139/242/342 | 57/174/256 | 11/35/81 | 69/116/147 |
| small open_field | 25/37/50 | 14/18/39 | 1/1/2 | 1/1/1 | 25/39/42 | 46/68/98 | 228/267/310 | 36/162/283 | 0/32/72 | 76/119/150 |
| small islands | 25/38/47 | 14/19/29 | 1/1/2 | 1/1/1 | 15/27/40 | 0/0/14 | 152/198/245 | 66/105/193 | 38/63/78 | 72/85/110 |
| small gauntlet_loop | 26/39/51 | 14/20/38 | 1/1/2 | 1/1/1 | 27/40/42 | 2/2/2 | 223/267/330 | 68/187/327 | 0/24/58 | 89/129/150 |
| small ring | 24/39/47 | 14/18/25 | 1/1/2 | 1/1/1 | 29/41/42 | 2/2/2 | 163/272/335 | 60/102/161 | 20/37/57 | 90/111/134 |
| medium serpentine | 38/62/87 | 18/33/82 | 1/2/3 | 1/2/2 | 45/63/64 | 0/0/75 | 178/280/340 | 0/131/327 | 0/56/88 | 64/92/150 |
| medium spiral | 34/70/95 | 25/54/90 | 1/2/3 | 1/2/2 | 50/61/64 | 0/0/77 | 139/215/247 | 79/185/257 | 20/38/59 | 88/111/134 |
| medium crossroads | 32/47/65 | 18/20/39 | 2/2/3 | 1/2/2 | 61/63/64 | 0/0/43 | 130/165/212 | 23/84/214 | 21/71/100 | 60/77/132 |
| medium twin_lanes | 36/55/66 | 18/28/67 | 1/2/3 | 1/2/2 | 58/62/64 | 0/0/32 | 199/244/326 | 17/96/312 | 0/58/88 | 64/90/150 |
| medium open_field | 33/54/76 | 18/36/57 | 1/1/3 | 1/2/2 | 48/61/64 | 70/133/230 | 193/276/356 | 18/183/316 | 0/36/89 | 64/123/150 |
| medium islands | 33/55/73 | 18/20/43 | 1/2/3 | 1/1/2 | 41/58/63 | 0/0/45 | 142/200/278 | 43/100/143 | 40/58/85 | 66/88/108 |
| medium gauntlet_loop | 35/58/94 | 19/34/59 | 1/1/3 | 1/1/2 | 44/62/64 | 2/2/4 | 198/274/345 | 44/194/308 | 0/22/59 | 88/131/150 |
| medium ring | 32/59/75 | 18/23/39 | 1/1/2 | 1/2/2 | 57/62/64 | 2/2/4 | 146/282/346 | 39/90/247 | 13/48/69 | 78/99/144 |
| large serpentine | 46/86/120 | 25/46/96 | 1/2/3 | 2/2/2 | 70/91/94 | 0/0/108 | 164/238/359 | 0/137/333 | 0/49/100 | 60/99/150 |
| large spiral | 45/91/123 | 40/86/115 | 1/2/3 | 2/2/2 | 83/89/94 | 0/0/92 | 178/202/243 | 119/206/259 | 12/33/57 | 89/116/145 |
| large crossroads | 42/77/101 | 22/31/48 | 2/2/3 | 2/2/2 | 89/92/94 | 0/0/91 | 95/159/210 | 11/87/221 | 28/74/97 | 60/74/122 |
| large twin_lanes | 47/79/91 | 22/29/86 | 1/2/3 | 2/2/2 | 86/90/94 | 0/0/102 | 208/258/323 | 33/74/319 | 0/54/82 | 69/94/150 |
| large open_field | 44/71/130 | 22/32/99 | 1/2/3 | 2/2/2 | 64/90/94 | 174/283/419 | 154/264/323 | 7/168/340 | 2/49/100 | 60/104/150 |
| large islands | 47/89/132 | 20/24/61 | 1/2/3 | 2/2/2 | 57/88/91 | 0/0/59 | 177/224/280 | 25/79/136 | 46/62/79 | 71/85/101 |
| large gauntlet_loop | 43/82/121 | 25/54/109 | 1/2/3 | 2/2/2 | 68/91/94 | 2/2/4 | 252/305/375 | 7/260/335 | 0/11/74 | 75/147/150 |
| large ring | 49/85/95 | 22/33/52 | 1/1/3 | 2/2/2 | 86/91/94 | 2/2/4 | 137/293/354 | 57/126/214 | 18/40/60 | 86/108/136 |

`in`, `out`: steps from each entrance and to each exit. `fire in / out`: route cells under fire, summed over the 24 best sites. `hull %`: enemy hull
that evens the ground out, against the usual ground.

### Looked at in the game

16 maps at the opening camera, all five biomes, all eight shapes:
`scratch/skirmish-quality/contact_sheet.jpg`, single pictures in `shots2/` beside it, the first round in `shots/`. (A scratch folder: copy it if it should stay.)

They read as places: the route is clear at a glance, decks are dressed after the readability change (low crates beside the road, tall machines
behind the first row), terraces and ramps look right, portals face open ground. What was wrong, and is fixed:

| Fault | Fix |
|---|---|
| Thieves had 8 to 10 steps to the exit on Crossroads, Islands, Twin Lanes: no time to win a core back | `MAP_SIZES.minExit` (14 / 18 / 22), a winding way out in Crossroads, a longer last island |
| "Crossroads" with one road | at least two entrances, unless one is asked for |
| Pads on stilts beyond a bare bridge, joined to nothing (14 of 288 maps, all Islands) | removed |
| Air lanes that pass no place to build (8 of about 430 lanes had fewer than 8 cells in reach, one had 1) | the lane is drawn again until 12 cells are within 4 (now 1 such lane, with 5 cells) |

### Waves

- A 20-wave skirmish was 13 "first appearances" in tier order and six other waves. Now a seed draws its **cast** (4 regulars and up to 6 guests), the
  **order** of the debuts (never before their tier), a **favourite attack** (swarm, column, siege, raid, flight, pincer) and a **rhythm** (surges and
  rests, crescendo, twin peaks, ambush). An air lane always gets a flyer. The last wave has the Cantor from 15 waves up; at 10 the budget cannot
  pay for it and an elite stands in.
- Rests were none (92% of the curve); after a surge it is 62% now. In long games a rest was a walk-over (two groups of 40, 14% of the budget at wave
  31); it is at least about half of the curve now.
- All of this is optional in `generateScriptedWaves` (`rhythm`, `lead`, `shuffle`); campaign stand-ins are unchanged.

### Endless

Medium map, whole arsenal, expert bot on Warden, LLM off. It escalates and does not become a slide show: a wave has at most about 240 units, the hull
does the rest.

| wave | units | alive at once | hull | sim ticks/s (30 needed) | slowest tick |
|---|---|---|---|---|---|
| 30 | 143 | 27 | ×6.6 | 7100 | 26 ms |
| 50 | 142 | 86 | ×17 | 4800 | 23 ms |
| 80 (enemy hull cut to 15% so that the bot gets there) | 238 | 49 | ×42 | 7500 | 29 ms |

The bot fell at wave 52 after two hours of mission time. Drawing was not measured at these waves; the counts are well under the 300-enemy budget.

## 2. The ground rating

`rateGround(map)` in `src/mapgen/rating.ts`, about 3 ms:

```
logit(share of cores kept) = -18.76 + 3.27 ln(fireIn + 2 fireOut + 5) + 0.040 padsAtHome - 2.59 openShare - 4.47 ln(hull) - 1.35 on Nightmare
```

- `fireIn`, `fireOut`: put 24 towers on the best cells one after the other (reach 4 cells, crowding counts) and add up how many of them see each cell of
  the road in (mean over the entrances) and of the way out. `padsAtHome`: building cells within six cells of the Hearth. `openShare`: open floor / grid.
- Fitted to 864 games on 216 maps at hulls from 0.8 to 1.7. Cross-validated by map it explains 47% of the variance between cells; without the map terms it is 23%,
  and a good part of the rest is dice (two games on the same map differ by 0.14 to 0.27). No shape is off by more than 0.10 on average.
- **What decides a game is the way out.** Its length alone explained 61% on the old maps: most losses are the Cantor walking off with three cores.
  Number of gates, air lanes, size, attack, rhythm and cast add nothing measurable on top.

**How it is used: compensation, not rejection.** Launching solves the formula for the enemy hull that brings the map to the same expected
result (`MissionLaunch.effects.enemyHpMult`, 0.8 to 2.0, usual ground 1.33). Hull, because earlier measurements showed that budget pays for itself in
bounty. Compensation, because a harsh crossroads and a gentle spiral are both worth having, and a seed must keep its map. Only the extreme that no hull
could mend, the very short exit, is avoided when generating. The form says it: *Gentle / Fair / Harsh ground*, why, and how much the Chorus is weakened
or hardened. Not scored.

**The arsenal matters more than the ground.** Without the Arc and the Rail even Recruit was lost in a quarter of the games, and nobody had looked, because
the harness gives the bot every tower. `arsenalFactor()` in `src/game/app/skirmish.ts` multiplies the hull by 0.53 for a new Warden, ×1.18 with the Orbital
Lance, ×1.28 with the Arc, ×1.25 with the Rail (then 1). 16 maps a row, one game each:

| missions won | Recruit novice | Warden competent | Veteran competent | Nightmare competent | Nightmare expert |
|---|---|---|---|---|---|
| 0, before | 75% / 39% | 75% / 50% | 31% / 14% | 0% | 0% |
| 0 | 100% / 82% | 100% / 94% | 75% / 45% | 25% / 7% | 44% / 20% |
| 3 (Orbital Lance) | 100% / 95% | 100% / 91% | 81% / 47% | 50% / 22% | 63% / 29% |
| 4 (Arc) | 100% / 85% | 100% / 99% | 94% / 59% | 69% / 33% | 75% / 39% |
| 5 (Rail) | 100% / 78% | 100% / 100% | 100% / 63% | 31% / 14% | 56% / 32% |
| 10 (all) | 100% / 86% | 100% / 100% | 100% / 69% | 44% / 24% | 88% / 52% |

Repeat: `npx tsx tools/balance/run.ts --mission skir:any:medium:11,skir0:any:medium:11 --pairs`. `skir` is the game's own launch; the README of
`tools/balance` lists the forms, including `:h1.25` for a fixed hull when refitting.

## 3. ATLAS

Four commissions through `createExpansion` and the game server (qwen/qwen4-35b-a3b, thinking off), before, and twice after the change:

| wish | before | after, last run (first run) |
|---|---|---|
| "Ice and silence" | 143 s, 5 missions | 111 s, 4 missions (111 s) |
| three missions in a volcanic canyon: gauntlet with one gate, open slag field, ring road with three gates; armoured walkers, "heavy guns, no lasers" | 101 s | 87 s (98 s) |
| "a very polite tea party in space ... please ruin it" | 127 s, 5 missions | 160 s, 5 missions (85 s, 4) |
| German: a water caravan in the desert, sandstorms, small fast enemies, air raids, four missions | 139 s | 83 s (53 s) |

Every campaign finished, every map was valid. A fifth, typed into the real screen, took 65 s.

**Before**: names and dialogue fitted, the game under them did not. The canyon got islands and a spiral instead of the slag field and the ring, and Lances; nobody
read "armoured walkers". All missions had the same wave shapes and no twist. One mission in each campaign kept stock dialogue because the reply was
cut off at 1400 tokens, and wishes were cut at 300 characters.

**Now** the model chooses from closed lists that the generators carry out: shape, gates, air lanes, floor, road, terraces, sky, size, length, attack, rhythm,
a mutator as the mission's twist, and towers to withhold. Order: plan, then maps and waves, then dialogue *about the finished map and script*, so VESTA
names the gate the first wave really uses. The canyon campaign got, both times, a gauntlet with one gate, an open field and a ring with three gates, and neither
Lance nor Arc in any mission.

Repairs: no reply was unusable in the 8 campaigns after the change (40 calls); a cut-off reply is read as far as it goes, a useless one is asked for once more,
and after that the template steps in and ATLAS says so.

**Playable?** Competent bot, 3 games a mission, 16 missions: Warden 48 of 48 won, 97% of the cores (a core or more lost in 3 missions); Nightmare 58%
won, 45%. Winnable everywhere, on Warden rather too kind, like the campaign.

**Different from the plain generator?** Same generators, chosen on purpose: within a campaign no two missions had the same shape, and twist, sky and attack
follow the story. A road of ATLAS's own hand appears in skirmishes ("Ask ATLAS"): 9 of 12 test wishes were built from its sketch, 2 fell back
to its shape and knobs, 1 call timed out behind other work and the wish was read by keywords.

ATLAS maps are kept (`atlas-maps/…` in the store): the same wish and seed bring the same map back.

**Without the LLM**: Expansions says what is missing, that written campaigns still play, and points to Skirmish. "Ask ATLAS" reads the wish by keywords.

## 4. Reasons to come back

There were mutators, medals, scores, Insight, nemesis memories, endless and a list of recent runs that could not be played again. New:

- **Today's vigil** on the Skirmish screen, with a mark on the title screen until it is held: seed from the date, 15 waves on Warden, one mutator that bites and
  one that changes the plan, best score of the day, days in a row. 24 days × 2 bot games: all won, 77% of the cores.
- **Challenge code** (15 characters, with a check sum): seed, world, size, waves, difficulty, director, mutators. Copy it, paste it, also from the debrief.
- **Again** on every recent run, and "New skirmish" on the debrief.
- **The map before the launch**: plan, name, ground, who is coming and how.

Everything stays on the machine. The same code means the same map and script; the cast also depends on which towers the Warden owns (no Shades without a Beacon).

Mutators, one at a time (8 maps × 2, 15 waves, Veteran competent; none: 94% wins, 55% kept): Crescendo 64%, Paragons 60, Static Skies 59, Rich Veins 57, No Refunds 55,
Skeleton Crew 55, Heavy Embers 51, Swift Tide 49, Iron Chorus 48, Night Raid 46, Fog of War 42 (75% wins), Undying Chorus 35 (63%), **Tower Tax 17 (50%)**.

## 5. Still weak

- **Mutator prices** were off against what each costs the bot, and were changed afterwards from the table above: Tower Tax ×1.20 → ×1.60,
  Undying Chorus ×1.25 → ×1.40, Fog of War ×1.25 → ×1.35, Crescendo ×1.35 → ×1.20, Skeleton Crew ×1.30 → ×1.20. Tower Tax itself is unchanged
  and still the hardest by far, so it stays out of the vigil and of ATLAS's twists.
- **Warden is kind** to somebody with the whole arsenal (98% of the cores, 92% flawless). Raising the usual hull would push Nightmare under its target: it needs
  the difficulty table, not the map.
- Half of the spread between maps remains, and dice. The rating knows nothing of ramps, tower heights or mazes; the bots hardly maze, so **open floor is
  rated harsher than it is for a good player**.
- 10-wave skirmishes are easier than 20-wave ones (Veteran 91% kept, no Cantor). The formula was fitted at 20 waves.
- A Spiral with an exit spur and two gates may look like a T. Small maps with three gates still have exits of 9 to 14 steps.
- ATLAS likes Iron Chorus and Night Raid, and now and then states a wrong fact about a tower in dialogue ("only the Arc breaks that dome"). Unknown units are
  filtered, wrong claims are not.
- Changing the map or wave generator changes what a challenge code means. Raise `VERSION` in `src/data/challenge.ts` when that happens.
- Not measured: human players, unbound waves by the live LLM, frame rate at wave 50 and later.
