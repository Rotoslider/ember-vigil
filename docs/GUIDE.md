# Player's guide: the numbers

The tables that would make the [front page](../README.md) too long. `npm run readme` writes them from the game's data. They hold the basic values:
difficulty, perks, mutators, elites and the number of the wave change them.

- [Towers, mark by mark](#towers-mark-by-mark)
- [How much damage gets through](#how-much-damage-gets-through)
- [How long one tower needs](#how-long-one-tower-needs)
- [Enemies](#enemies)
- [Tech tree](#tech-tree)
- [Stratagems](#stratagems)
- [Every wave of the campaign](#every-wave-of-the-campaign)

## Towers, mark by mark

*Cost* is the price of that step, *Total* everything paid so far. *Damage* is per shot, or per second for weapons that never pause. *A second* is the
damage a second on one target without armour, shield or resistances; in brackets the peak: a Lance at full heat, an Arc while its stored charges last.

<!-- table:tower-marks -->
| Tower | Mark | Cost | Total | Range | Damage | Every | A second | Build time | Special |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| **Sentry** | Mk I | 100 | 100 | 16 m | 8 | 0.25 s | 32 | 2 s | 2 barrels |
|  | Mk II | 120 | 220 | 18 m | 14 | 0.2 s | 70 | 3 s | 2 barrels |
|  | Mk III | 290 | 510 | 20 m | 17 | 0.1 s | 170 | 4 s | 4 barrels |
| **Scorch** | Mk I | 150 | 150 | 11 m | 27/s | continuous | 35 | 2.5 s | cone of 50°; burns on for 3 s at 8/s |
|  | Mk II | 180 | 330 | 12.5 m | 52/s | continuous | 67 | 3.5 s | cone of 55°; burns on for 3.5 s at 15/s |
|  | Mk III | 340 | 670 | 14 m | 100/s | continuous | 128 | 5 s | cone of 60°; burns on for 4 s at 28/s |
| **Lance** | Mk I | 220 | 220 | 18 m | 28/s | continuous | 49 (70) | 3 s | grows to ×2.5 after 4 s on one target |
|  | Mk II | 260 | 480 | 20 m | 52/s | continuous | 98 (143) | 4 s | grows to ×2.75 after 3.5 s on one target |
|  | Mk III | 500 | 980 | 22 m | 96/s | continuous | 192 (288) | 5.5 s | grows to ×3 after 3 s on one target |
| **Stasis** | Mk I | 140 | 140 | 12 m | – | – | – | 2.5 s | slows by 35%, bosses by half of that |
|  | Mk II | 190 | 330 | 14 m | – | – | – | 3.5 s | slows by 46%, bosses by half of that |
|  | Mk III | 360 | 690 | 16 m | – | – | – | 5 s | slows by 58%, bosses by half of that |
| **Rail** | Mk I | 300 | 300 | 24 m | 160 | 3 s | 53 | 3.5 s | goes through 3 enemies, ignores 50% of armour |
|  | Mk II | 360 | 660 | 26 m | 320 | 2.7 s | 119 | 4.5 s | goes through 5 enemies, ignores 75% of armour |
|  | Mk III | 770 | 1430 | 28 m | 640 | 2.4 s | 267 | 6 s | goes through 8 enemies, ignores 100% of armour |
| **Quake** | Mk I | 240 | 240 | 10 m | 48 | 2 s | 24 | 3.5 s | stops walkers for 0.35 s; ×1.5 to burrowed ones |
|  | Mk II | 290 | 530 | 11.5 m | 92 | 1.8 s | 51 | 4.5 s | stops walkers for 0.45 s; ×1.5 to burrowed ones |
|  | Mk III | 540 | 1070 | 13 m | 172 | 1.6 s | 108 | 6 s | stops walkers for 0.6 s; ×1.5 to burrowed ones |
| **Mortar** | Mk I | 320 | 320 | 36 m | 115 | 3.5 s | 33 | 4 s | blast 5 m; cannot fire closer than 10 m |
|  | Mk II | 380 | 700 | 40 m | 210 | 3.2 s | 66 | 5 s | blast 6 m; cannot fire closer than 10 m |
|  | Mk III | 720 | 1420 | 45 m | 400 | 2.8 s | 143 | 6.5 s | blast 7.5 m; cannot fire closer than 11 m |
| **Javelin** | Mk I | 200 | 200 | 24 m | 2 × 60 | 2 s | 60 | 3 s | blast 2.5 m |
|  | Mk II | 240 | 440 | 26 m | 3 × 85 | 1.9 s | 134 | 4 s | blast 3 m |
|  | Mk III | 450 | 890 | 28 m | 4 × 115 | 1.7 s | 271 | 5.5 s | blast 3.5 m; also ground targets, at 60% damage |
| **Arc** | Mk I | 260 | 260 | 15 m | 60 | 0.35 s | 40 (171) | 3.5 s | stores 4 charges, one every 1.5 s; jumps to 3 more, ×0.75 each |
|  | Mk II | 310 | 570 | 16.5 m | 105 | 0.3 s | 78 (350) | 4.5 s | stores 6 charges, one every 1.35 s; jumps to 4 more, ×0.78 each |
|  | Mk III | 580 | 1150 | 18 m | 190 | 0.25 s | 158 (760) | 6 s | stores 8 charges, one every 1.2 s; jumps to 6 more, ×0.8 each |
| **Beacon** | Mk I | 180 | 180 | 14 m | – | – | – | 3 s | reveals; enemies take +15% damage and pay +10%; towers within 6.5 m reach +8% |
|  | Mk II | 220 | 400 | 17 m | – | – | – | 4 s | reveals; enemies take +22% damage and pay +15%; towers within 6.5 m reach +12% |
|  | Mk III | 400 | 800 | 20 m | – | – | – | 5.5 s | reveals; enemies take +30% damage and pay +20%; towers within 6.5 m reach +16% |
| **Drone Bay** | Mk I | 340 | 340 | 26 m | 2 × 20/s | continuous | 40 | 4 s | 2 drones; loose cores come home ×2 as fast in tow |
|  | Mk II | 440 | 780 | 30 m | 3 × 32/s | continuous | 96 | 5 s | 3 drones; loose cores come home ×2.5 as fast in tow |
|  | Mk III | 910 | 1690 | 34 m | 4 × 52/s | continuous | 208 | 6.5 s | 4 drones; loose cores come home ×3 as fast in tow |
<!-- /table:tower-marks -->

A hit on the hull is multiplied by the resistance, then loses the armour value if it is kinetic or explosive. Shields are hit first; armour and resistances do
not count for them. How damage types treat armour and shields is on the [front page](../README.md#towers).

## How much damage gets through

The share of the damage of a Mk II that reaches the hull, after armour and resistances and without the shield. **Bold**: the towers VESTA recommends against
that enemy. The share is not everything: the Rail loses part of its damage on a Husk or a Cantor, but it hits so hard and so far that it is still one of the best answers.

<!-- table:damage-through -->
| Enemy | Sentry | Scorch | Lance | Rail | Quake | Mortar | Javelin | Arc | Drone Bay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Skitter | **100%** | **125%** | 100% | 100% | **90%** | **100%** | – | **100%** | 100% |
| Thrall | **93%** | **100%** | 100% | 100% | 100% | **100%** | – | 100% | 100% |
| Husk | 11% | 80% | **120%** | **74%** | **125%** | 95% | – | 85% | 120% |
| Dart | **100%** | 100% | 100% | 100% | 100% | 70% | – | **120%** | 100% |
| Warder | 86% | **100%** | 100% | **100%** | 100% | 99% | – | **125%** | 100% |
| Mender | **110%** | **130%** | 80% | 110% | 20% | **100%** | – | 100% | 80% |
| Shade | 100% | **115%** | 100% | 100% | 100% | 100% | – | **120%** | 100% |
| Brood | 86% | **130%** | 100% | 100% | **110%** | **119%** | – | 100% | 100% |
| Wisp | **100%** | – | 100% | 100% | – | – | **100%** | **120%** | 100% |
| Manta | 37% | – | **110%** | **80%** | – | – | **113%** | 90% | 110% |
| Crusher | 28% | 80% | **115%** | **84%** | **130%** | 96% | – | 80% | 115% |
| Hexer | **110%** | 100% | 90% | **110%** | 20% | 100% | – | **130%** | 90% |
| Burrower | 64% | 70% | **100%** | 100% | **150%** | 78% | – | 60% | 100% |
| Cantor | 12% | 80% | 100% | **79%** | **110%** | 85% | – | **90%** | 100% |
| Seraph | 42% | – | 85% | **85%** | – | – | **108%** | **115%** | 85% |
<!-- /table:damage-through -->

## How long one tower needs

Seconds until one tower alone has killed one enemy in wave 1 on Warden that never leaves its range. Splash, chains and shots through several enemies are not
counted, so the Mortar, the Quake, the Rail, the Scorch and the Arc do better against crowds than it looks here. The Burrower counts as surfaced.

<!-- table:kill-times -->
**Mk I**

| Enemy | Sentry | Scorch | Lance | Rail | Quake | Mortar | Javelin | Arc | Drone Bay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Skitter | 1.1 | 0.8 | 1.1 | 1 hit | 1 hit | 1 hit | – | 1 hit | 0.9 |
| Thrall | 3.8 | 3.2 | 2.7 | 1 hit | 4.0 | 1 hit | – | 0.4 | 2.8 |
| Husk | 106 | 14 | 5.8 | 9.1 | 12 | 11 | – | 6.1 | 7.9 |
| Dart | 1.8 | 1.7 | 1.7 | 1 hit | 2.0 | 1 hit | – | 1 hit | 1.5 |
| Warder | 10 | 7.5 | 6.1 | 3.1 | 10 | 7.1 | – | 1.1 | 8.5 |
| Mender | 4.3 | 3.3 | 3.9 | 1 hit | 30 | 3.6 | – | 0.8 | 4.7 |
| Shade | 4.1 | 3.2 | 3.0 | 1 hit | 4.0 | 3.6 | – | 0.4 | 3.3 |
| Brood | 12 | 6.6 | 5.5 | 3.1 | 10 | 7.1 | – | 1.6 | 7.5 |
| Wisp | 1.3 | – | 1.3 | 1 hit | – | – | 0.5 | 1 hit | 1.1 |
| Manta | 83 | – | 5.4 | 6.1 | – | – | 4.4 | 3.1 | 7.3 |
| Crusher | over 300 | 71 | 26 | 45 | 64 | 63 | – | 57 | 44 |
| Hexer | 9.3 | 9.2 | 7.3 | 3.1 | 58 | 7.1 | – | 1.1 | 11 |
| Burrower | 33 | 16 | 6.9 | 6.1 | 10 | 14 | – | 12 | 10 |
| Cantor | over 300 | over 300 | 189 | over 300 | over 300 | over 300 | – | over 300 | over 300 |
| Seraph | over 300 | – | 137 | 210 | – | – | 130 | 159 | 239 |

**Mk III**

| Enemy | Sentry | Scorch | Lance | Rail | Quake | Mortar | Javelin | Arc | Drone Bay |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Skitter | 0.3 | 0.2 | 0.4 | 1 hit | 1 hit | 1 hit | 0.4 | 1 hit | 0.2 |
| Thrall | 0.7 | 0.9 | 0.9 | 1 hit | 1 hit | 1 hit | 0.4 | 1 hit | 0.5 |
| Husk | 14 | 3.7 | 2.0 | 1 hit | 1.6 | 1 hit | 2.0 | 0.6 | 1.5 |
| Dart | 0.4 | 0.5 | 0.6 | 1 hit | 1 hit | 1 hit | 0.4 | 1 hit | 0.3 |
| Warder | 1.7 | 2.0 | 2.1 | 1 hit | 1.6 | 1 hit | 0.4 | 1 hit | 1.7 |
| Mender | 0.9 | 0.9 | 1.4 | 1 hit | 6.4 | 1 hit | 0.4 | 1 hit | 0.9 |
| Shade | 0.8 | 0.9 | 1.0 | 1 hit | 1 hit | 1 hit | 0.4 | 1 hit | 0.6 |
| Brood | 2.0 | 1.8 | 1.9 | 1 hit | 1.6 | 1 hit | 0.4 | 0.3 | 1.5 |
| Wisp | 0.3 | – | 0.4 | 1 hit | – | – | 0.4 | 1 hit | 0.2 |
| Manta | 4.3 | – | 1.9 | 1 hit | – | – | 0.4 | 0.3 | 1.4 |
| Crusher | 31 | 20 | 7.1 | 7.2 | 13 | 14 | 14 | 7.3 | 8.4 |
| Hexer | 1.8 | 2.5 | 2.5 | 1 hit | 11 | 1 hit | 2.0 | 0.3 | 2.1 |
| Burrower | 3.4 | 4.5 | 2.4 | 1 hit | 1.6 | 2.8 | 2.0 | 0.8 | 1.9 |
| Cantor | 267 | 104 | 46 | 50 | 96 | 98 | 89 | 62 | 63 |
| Seraph | 79 | – | 34 | 31 | – | – | 24 | 28 | 46 |
<!-- /table:kill-times -->

## Enemies

Speed is in metres a second; *Cores* is how many it can carry.

<!-- table:enemy-stats -->
| Enemy | Hull | Shield | Armour | Speed | Cores | Bounty |
|---|---:|---:|---:|---:|---:|---:|
| Skitter | 36 | – | – | 6 | 1 | 2 |
| Thrall | 110 | – | 1 | 3.6 | 1 | 5 |
| Husk | 380 | – | 10 | 2.6 | 1 | 18 |
| Dart | 60 | – | – | 9 | 1 | 6 |
| Warder | 180 | 80 | 2 | 3.2 | 1 | 18 |
| Mender | 150 | – | – | 3.4 | – | 14 |
| Shade | 130 | – | – | 4.6 | 1 | 9 |
| Brood | 300 | – | 2 | 2.9 | 1 | 12 |
| Wisp | 45 | – | – | 8.5 | 1 | 5 |
| Manta | 320 | – | 6 | 4.5 | 1 | 31 |
| Crusher | 2000 | – | 8 | 2.5 | 2 | 108 |
| Hexer | 240 | 80 | – | 3.3 | – | 24 |
| Burrower | 400 | – | 5 | 3.8 | 1 | 32 |
| Cantor | 9000 | 2000 | 10 | 2.5 | 3 | 750 |
| Seraph | 6000 | 1200 | 6 | 3.2 | 2 | 600 |
<!-- /table:enemy-stats -->

Damage to the hull is multiplied by these numbers: above 1 it takes more.

<!-- table:enemy-resist -->
| Enemy | Kinetic | Thermal | Energy | Explosive | Electric | Seismic |
|---|---:|---:|---:|---:|---:|---:|
| Skitter | 1 | 1.25 | 1 | 1 | 1 | 0.9 |
| Thrall | 1 | 1 | 1 | 1 | 1 | 1 |
| Husk | 0.75 | 0.8 | 1.2 | 1 | 0.85 | 1.25 |
| Dart | 1 | 1 | 1 | 0.7 | 1.2 | 1 |
| Warder | 1 | 1 | 1 | 1 | 1.25 | 1 |
| Mender | 1.1 | 1.3 | 0.8 | 1 | 1 | 0.2 |
| Shade | 1 | 1.15 | 1 | 1 | 1.2 | 1 |
| Brood | 1 | 1.3 | 1 | 1.2 | 1 | 1.1 |
| Wisp | 1 | – | 1 | 1 | 1.2 | – |
| Manta | 0.8 | – | 1.1 | 1.2 | 0.9 | – |
| Crusher | 0.85 | 0.8 | 1.15 | 1 | 0.8 | 1.3 |
| Hexer | 1.1 | 1 | 0.9 | 1 | 1.3 | 0.2 |
| Burrower | 1 | 0.7 | 1 | 0.8 | 0.6 | 1.5 |
| Cantor | 0.8 | 0.8 | 1 | 0.9 | 0.9 | 1.1 |
| Seraph | 0.85 | – | 0.85 | 1.15 | 1.15 | – |
<!-- /table:enemy-resist -->

## Tech tree

<!-- table:tech-summary -->
20 perks in 4 branches (ordnance, engineering, hearth, command); the whole tree costs 132 Insight.
<!-- /table:tech-summary -->

<!-- table:tech -->
| Branch | Perk | Insight | Effect | Needs |
|---|---|---:|---|---|
| **Ordnance** | Tungsten Cores | 3 | Denser slugs. Kinetic damage +8%. | – |
|  | Plasma Tuning | 5 | Hotter mix, tighter focus. Thermal and energy damage +8%. | Tungsten Cores |
|  | Shaped Charges | 5 | Directed blast and tuned pile-drivers. Explosive and seismic damage +10%. | Tungsten Cores |
|  | Capacitor Lattice | 8 | Better storage everywhere. Electric damage +10% and all towers fire 4% faster. | Plasma Tuning |
|  | Kill Solution | 12 | Shared fire control. All tower damage +6% and range +4%. | Shaped Charges, Capacitor Lattice |
| **Engineering** | Prefab Mounts | 3 | ROOK pre-stages the hardware. Build and upgrade time −20%. | – |
|  | Salvage Rights | 5 | Nothing goes to waste. Sell refund +10 points (75% → 85%). | Prefab Mounts |
|  | Sentry Doctrine | 5 | The workhorse, refined. Sentries cost 10% less and deal 5% more damage. | Prefab Mounts |
|  | Support Foundry | 8 | Cheaper eyes and wings. Beacons, Stasis emitters and Drone Bays cost 12% less. | Salvage Rights |
|  | Lean Logistics | 12 | Every invoice trimmed. All towers and upgrades cost 5% less. | Sentry Doctrine, Support Foundry |
| **Hearth** | Ember Tithe | 3 | A little banked heat. +50 starting flux. | – |
|  | Compound Yield | 5 | The lattice pays better for patience. Interest +15%. | Ember Tithe |
|  | Homing Lattice | 5 | Guide rails in the deck. Loose cores float home 20% faster. | Ember Tithe |
|  | Bounty Ledger | 8 | Every kill accounted for. Bounty +5%, wave-clear and early-call bonuses +15%. | Compound Yield |
|  | Spare Ember | 12 | The Hearth is trusted with one more Ember core on every world. | Homing Lattice, Bounty Ledger |
| **Command** | Quick Uplink | 3 | Shorter handshake with orbit. Ability cooldowns −10%. | – |
|  | Focused Strike | 5 | More from every call. Ability damage and durations +15%. | Quick Uplink |
|  | Staging Time | 5 | VESTA buys you breathing room. The countdown between waves is 15% longer. | Quick Uplink |
|  | Signal Discipline | 8 | Less for the Chorus to overhear. Its stratagem budget is cut by 10%, and VESTA reads the next wave a little better. | Focused Strike |
|  | Warden's Authority | 12 | Full command clearance. Ability cooldowns a further −12% and power +10%. | Staging Time, Signal Discipline |
<!-- /table:tech -->

## Stratagems

Tricks the Chorus pays for from a second budget, which grows with the waves and the difficulty.

<!-- table:stratagems -->
| Stratagem | What happens | From wave* |
|---|---|---:|
| Shield Escort | A resonant dome travels with one group, giving every unit in it a regenerating shield for a while. | 6 |
| Decoy Feint | A burst of skitters rushes one entrance ahead of the wave to pull attention from the real push. | 4 |
| EMP Storm | After a visible build-up, every tower inside the storm cell is jammed for several seconds. | 10 |
| Spore Fog | A fog patch settles over part of the map; towers inside it see less far until it clears. | 7 |
| Burrow Strike | Burrowers bypass the whole maze and erupt beside the Hearth. | 13 |
| Air Raid | A flight of wisps — later with a manta — dives along an air lane. | 7 |
| Blitz | One group surges forward at a sprint for a few seconds. | 5 |
| Relay Runners | Darts held in reserve are released the moment cores lie loose on the path. | 6 |
| Tower Hex | The Chorus singles out one tower and silences it. | 8 |
| Enrage | When the wave is nearly dead, the survivors stop pacing themselves and run. | 9 |
<!-- /table:stratagems -->

\* In a game of 20 waves. Shorter missions bring them forward.

## Every wave of the campaign

As written, with the numbers for Warden. Spoilers, of a kind.

- The first three missions play exactly like this. In the others the Chorus trades a part of each wave for units that counter your defence and may add stratagems
  (see [Waves](../README.md#waves)); in the last one a language model, if there is one, writes its own waves around the bosses.
- From the sixth wave on, a group can turn out elite by a throw of the dice. The table marks only those that always are.
- Recruit has fewer units, Veteran and Nightmare have more and some groups of their own.

<!-- table:waves -->
<details>
<summary><b>1. First Light</b>: 8 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 5 Skitters |  |
| 2 | 8 Skitters |  |
| 3 | 6 Thralls |  |
| 4 | 6 Thralls, 10 Skitters |  |
| 5 | 10 Thralls, 16 Skitters |  |
| 6 | 18 Thralls |  |
| 7 | 112 Skitters |  |
| 8 | 52 Thralls, 27 Skitters |  |

</details>

<details>
<summary><b>2. The Long Grass</b>: 10 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 10 Skitters |  |
| 2 | 8 Thralls, 5 Skitters |  |
| 3 | 8 Thralls, 12 Skitters |  |
| 4 | 14 Thralls, 3 Darts |  |
| 5 | 21 Thralls, 22 Skitters |  |
| 6 | 64 Skitters |  |
| 7 | 34 Thralls, 8 Darts |  |
| 8 | 36 Skitters, 30 Thralls, 8 Darts |  |
| 9 | 56 Thralls, 7 Darts |  |
| 10 | 82 Thralls, 47 Skitters, 6 Darts |  |

</details>

<details>
<summary><b>3. Weather Coming</b>: 12 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 15 Skitters |  |
| 2 | 9 Skitters, 6 Thralls |  |
| 3 | 28 Skitters, 8 Thralls, 1 Husk |  |
| 4 | 16 Thralls, 4 Darts |  |
| 5 | 9 Thralls, 22 Skitters, 3 Husks |  |
| 6 | 50 Skitters |  |
| 7 | 28 Thralls, 6 Darts |  |
| 8 | 3 Husks, 46 Skitters, 8 Thralls |  |
| 9 | 4 Husks, 50 Skitters, 14 Thralls |  |
| 10 | 1 elite Husk, 48 Thralls, 7 Darts |  |
| 11 | 92 Skitters, 12 Darts |  |
| 12 | 11 Husks, 16 Darts, 24 Thralls, 36 Skitters |  |

</details>

<details>
<summary><b>4. Thin Ice</b>: 12 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 7 Thralls |  |
| 2 | 9 Skitters, 6 Thralls |  |
| 3 | 4 Wisps, 8 Thralls, 3 Darts |  |
| 4 | 32 Skitters, 9 Thralls |  |
| 5 | 15 Thralls, 7 Darts, 4 Wisps |  |
| 6 | 76 Skitters |  |
| 7 | 2 Husks, 14 Thralls, 6 Wisps, 26 Skitters | Decoy Feint |
| 8 | 32 Wisps, 2 Husks |  |
| 9 | 18 Darts, 16 Thralls, 14 Skitters |  |
| 10 | 4 Husks, 28 Thralls, 10 Wisps, 34 Skitters |  |
| 11 | 28 Skitters, 20 Darts, 4 Husks, 18 Thralls | Blitz |
| 12 | 40 Thralls, 8 Husks, 20 Wisps, 12 Darts, 24 Skitters, 5 elite Husks |  |

</details>

<details>
<summary><b>5. Under Glass</b>: 13 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 8 Thralls |  |
| 2 | 10 Skitters, 7 Thralls |  |
| 3 | 5 Wisps, 8 Thralls, 4 Darts |  |
| 4 | 1 Warder, 6 Thralls, 14 Skitters |  |
| 5 | 2 Husks, 12 Darts, 14 Thralls |  |
| 6 | 2 Warders, 16 Thralls, 7 Wisps |  |
| 7 | 48 Skitters, 8 Darts, 6 Husks, 4 elite Husks |  |
| 8 | 3 Warders, 26 Thralls, 14 Wisps |  |
| 9 | 14 Husks, 24 Darts |  |
| 10 | 28 Wisps, 18 Thralls, 28 Skitters |  |
| 11 | 4 Warders, 18 Husks, 20 Thralls | Shield Escort |
| 12 | 40 Darts, 32 Wisps, 28 Thralls, 3 Warders, 6 Husks | Blitz |
| 13 | 8 Warders, 24 Husks, 31 Thralls, 24 Wisps, 32 Darts, 8 elite Husks |  |

</details>

<details>
<summary><b>6. An Audience</b>: 16 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 7 Thralls |  |
| 2 | 12 Skitters, 5 Thralls |  |
| 3 | 2 Husks, 4 Thralls, 5 Wisps |  |
| 4 | 1 Warder, 7 Thralls, 7 Darts |  |
| 5 | 2 Husks, 2 Menders, 8 Thralls |  |
| 6 | 12 Wisps, 16 Skitters, 2 Husks |  |
| 7 | 2 Warders, 12 Thralls, 1 Mender, 3 Husks |  |
| 8 | 14 Darts, 6 Husks, 8 Wisps |  |
| 9 | 38 Skitters, 7 Husks, 2 Menders |  |
| 10 | 5 Warders, 11 Husks, 3 Menders, 18 Thralls, 9 Darts | Spore Fog |
| 11 | 18 Wisps, 15 Darts, 2 Husks | Blitz |
| 12 | 23 Thralls, 3 Warders, 4 Menders, 3 Husks |  |
| 13 | 22 Husks, 7 Warders, 6 Menders, 10 Darts, 22 Skitters |  |
| 14 | 8 Thralls, 8 Skitters |  |
| 15 | 8 Warders, 24 Husks, 4 Menders, 19 Thralls, 18 Wisps, 14 Darts | Decoy Feint |
| 16 | 32 Thralls, 1 Cantor, 3 Warders, 15 Husks, 3 Menders, 18 Darts, 18 Wisps |  |

</details>

<details>
<summary><b>7. Footprints</b>: 13 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 6 Thralls |  |
| 2 | 5 Thralls, 8 Skitters |  |
| 3 | 10 Thralls, 2 Shades |  |
| 4 | 2 Husks, 12 Skitters, 3 Wisps |  |
| 5 | 16 Thralls, 18 Skitters, 2 Husks |  |
| 6 | 8 Darts, 8 Thralls, 8 Wisps |  |
| 7 | 10 Thralls, 3 Husks, 2 elite Husks, 8 Darts, 6 Shades |  |
| 8 | 4 Husks, 2 Menders, 10 Thralls, 6 Darts, 5 Shades | Relay Runners |
| 9 | 32 Wisps, 10 Thralls, 4 elite Husks, 8 Shades | Spore Fog |
| 10 | 6 Husks, 12 Thralls, 2 Warders, 12 Darts, 18 Shades | Relay Runners, Blitz |
| 11 | 10 Shades, 2 elite Husks, 14 Darts, 28 Wisps, 2 Menders | EMP Storm |
| 12 | 5 Warders, 5 Husks, 16 Shades, 5 elite Husks, 14 Darts, 24 Wisps | Spore Fog, Shield Escort |
| 13 | 8 Husks, 2 Menders, 2 Warders, 20 Thralls, 4 elite Husks, 18 Darts, 56 Wisps, 16 Shades, 6 elite Shades | Spore Fog, EMP Storm |

</details>

<details>
<summary><b>8. The Singing Sand</b>: 14 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 6 Thralls |  |
| 2 | 12 Skitters, 4 Thralls |  |
| 3 | 1 Brood, 8 Thralls |  |
| 4 | 3 Husks, 16 Skitters, 4 Wisps |  |
| 5 | 10 Thralls, 3 Husks, 8 Darts, 1 Brood |  |
| 6 | 46 Skitters, 12 Thralls | Spore Fog |
| 7 | 1 Manta, 12 Thralls, 4 Husks, 20 Skitters |  |
| 8 | 3 Broods, 30 Skitters, 12 Darts, 6 Shades, 3 Mantas, 10 Wisps | Decoy Feint, Blitz |
| 9 | 6 Husks, 2 Warders, 14 Darts, 2 Menders, 2 Mantas, 14 Wisps | Spore Fog |
| 10 | 4 Broods, 2 Warders, 6 Husks, 14 Thralls, 8 Shades, 3 Mantas | Shield Escort |
| 11 | 22 Wisps, 5 Mantas, 8 Thralls, 10 Darts |  |
| 12 | 11 Mantas, 3 elite Husks, 2 Menders, 16 Skitters, 1 Warder, 24 elite Wisps | EMP Storm |
| 13 | 5 Broods, 10 Mantas, 3 elite Husks, 2 Warders, 8 Shades, 20 Wisps | Spore Fog, Blitz |
| 14 | 4 Husks, 3 elite Husks, 5 Broods, 3 Warders, 3 Menders, 10 Thralls, 13 Mantas, 22 Wisps, 36 elite Wisps, 5 elite Shades, 12 Darts | Shield Escort, Enrage, Relay Runners |

</details>

<details>
<summary><b>9. Nine</b>: 16 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 6 Thralls |  |
| 2 | 6 Thralls, 12 Skitters |  |
| 3 | 11 Thralls, 3 Shades |  |
| 4 | 3 Husks, 14 Skitters, 4 Wisps |  |
| 5 | 18 Thralls, 8 Darts, 2 Husks |  |
| 6 | 1 Crusher, 10 Thralls |  |
| 7 | 26 Skitters, 2 Broods, 8 Wisps, 10 Thralls |  |
| 8 | 2 Warders, 5 Husks, 12 Shades, 14 Thralls | Relay Runners |
| 9 | 3 Mantas, 3 Broods, 14 Thralls, 2 Menders, 4 Husks, 8 Darts |  |
| 10 | 1 Crusher, 3 Menders, 5 Husks, 16 Thralls, 7 Shades, 14 Wisps | Shield Escort |
| 11 | 20 Thralls, 30 Skitters, 12 Darts, 3 Mantas |  |
| 12 | 5 Broods, 4 Warders, 7 Husks, 2 Menders, 8 Shades, 5 Mantas | EMP Storm |
| 13 | 2 Crushers, 2 Menders, 3 elite Husks, 16 Darts, 4 Mantas, 8 Shades |  |
| 14 | 16 Mantas, 30 Wisps, 16 Thralls, 5 Husks |  |
| 15 | 24 Thralls, 5 Husks, 20 Skitters |  |
| 16 | 4 elite Husks, 12 Thralls, 2 Warders, 2 Menders, 1 Crusher, 1 Seraph, 30 Wisps, 4 Mantas |  |

</details>

<details>
<summary><b>10. What the Forge Makes</b>: 14 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 5 Skitters, 4 Thralls |  |
| 2 | 6 Thralls, 9 Skitters |  |
| 3 | 7 Thralls, 1 Burrower |  |
| 4 | 3 Husks, 10 Skitters, 4 Wisps |  |
| 5 | 4 Husks, 11 Thralls, 3 Burrowers |  |
| 6 | 8 Darts, 24 Skitters, 5 Wisps |  |
| 7 | 10 Shades, 5 Broods |  |
| 8 | 6 Husks, 3 Warders, 14 Thralls, 2 Menders |  |
| 9 | 6 Husks, 14 Wisps, 8 Shades, 2 Mantas |  |
| 10 | 9 Husks, 4 Warders, 16 Thralls, 5 Burrowers |  |
| 11 | 6 Broods, 16 Thralls, 3 Menders, 3 Mantas |  |
| 12 | 1 elite Crusher, 2 Menders, 16 Shades, 18 Darts, 30 Skitters |  |
| 13 | 8 Husks, 5 Mantas, 4 Burrowers, 18 Wisps |  |
| 14 | 18 Thralls, 2 Crushers, 4 Warders, 3 Menders, 3 Burrowers, 1 elite Burrower, 7 Husks, 2 Mantas, 22 Wisps |  |

</details>

<details>
<summary><b>11. Dead Air</b>: 15 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 6 Thralls |  |
| 2 | 11 Skitters, 6 Thralls |  |
| 3 | 1 Hexer, 9 Thralls |  |
| 4 | 3 Husks, 6 Darts, 3 Wisps |  |
| 5 | 2 Hexers, 4 Husks, 11 Thralls |  |
| 6 | 9 Thralls, 20 Skitters, 7 Wisps |  |
| 7 | 4 Broods, 3 Warders, 13 Thralls |  |
| 8 | 3 Hexers, 14 Shades, 4 Husks |  |
| 9 | 12 Darts, 4 Mantas, 4 Burrowers, 10 Wisps |  |
| 10 | 2 Hexers, 1 Crusher, 2 Menders, 9 Husks, 30 Skitters |  |
| 11 | 4 Broods, 11 Shades, 2 Burrowers, 1 elite Burrower |  |
| 12 | 1 elite Crusher, 8 Thralls |  |
| 13 | 5 Warders, 9 Husks, 2 Hexers, 4 Mantas, 16 Wisps |  |
| 14 | 40 Skitters, 16 Shades, 20 Darts, 4 Broods, 3 Burrowers |  |
| 15 | 4 Hexers, 2 Crushers, 2 Menders, 5 Mantas, 8 Husks, 20 Thralls |  |

</details>

<details>
<summary><b>12. Please</b>: 17 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 6 Thralls |  |
| 2 | 11 Skitters, 4 Thralls |  |
| 3 | 4 Darts, 2 Husks |  |
| 4 | 2 Shades, 9 Thralls, 6 Wisps |  |
| 5 | 4 Husks, 9 Thralls, 1 Burrower |  |
| 6 | 1 Hexer, 26 Skitters, 6 Wisps |  |
| 7 | 12 Shades, 4 Broods |  |
| 8 | 6 Husks, 4 Warders, 3 Menders, 9 Darts |  |
| 9 | 2 Hexers, 2 Crushers, 2 Menders, 10 Thralls |  |
| 10 | 7 Husks, 1 Hexer, 4 Mantas, 18 Wisps |  |
| 11 | 20 Thralls, 3 Burrowers, 8 Shades |  |
| 12 | 1 Crusher, 3 Warders, 5 Broods, 14 Darts |  |
| 13 | 4 Hexers, 11 Shades, 7 Husks, 4 Mantas |  |
| 14 | 14 Thralls, 2 Menders |  |
| 15 | 2 Hexers, 2 Crushers, 2 Menders, 14 Thralls, 1 Burrower, 4 Mantas |  |
| 16 | 20 Skitters, 5 Husks, 3 Warders, 2 Hexers, 3 Broods, 8 Shades, 1 Crusher, 8 Darts, 1 Burrower, 10 Wisps, 1 Manta |  |
| 17 | 1 Cantor, 2 elite Warders | Shield Escort |

</details>

<details>
<summary><b>13. The Last Verse</b>: 20 waves</summary>

| Wave | What comes | Written stratagems |
|---:|---|---|
| 1 | 10 Thralls, 12 Skitters |  |
| 2 | 20 Skitters, 9 Thralls |  |
| 3 | 14 Thralls, 18 Skitters |  |
| 4 | 3 Husks, 12 Thralls |  |
| 5 | 27 Thralls, 4 Husks |  |
| 6 | 14 Skitters, 4 Thralls |  |
| 7 | 2 Warders, 7 Husks, 18 Thralls, 10 Darts |  |
| 8 | 14 Wisps, 18 Thralls, 7 Shades |  |
| 9 | 20 Thralls, 14 Shades, 3 Warders, 5 Husks, 2 Menders, 8 Wisps |  |
| 10 | 5 Broods, 10 Husks, 3 Menders, 12 Wisps, 10 Darts |  |
| 11 | 30 Skitters, 10 Wisps |  |
| 12 | 3 Hexers, 12 Husks, 14 Shades, 4 Mantas, 2 Warders |  |
| 13 | 24 Thralls, 10 Shades, 6 Husks, 1 Seraph, 10 Wisps |  |
| 14 | 3 Crushers, 4 Menders, 8 elite Thralls, 6 Broods, 12 Darts |  |
| 15 | 8 Burrowers, 6 elite Husks, 2 Crushers, 4 Warders, 20 Wisps | Shield Escort |
| 16 | 36 Skitters, 8 Shades |  |
| 17 | 4 Crushers, 4 Hexers, 6 Mantas, 4 Burrowers, 14 Shades |  |
| 18 | 10 elite Husks, 12 elite Shades, 5 Menders, 8 Broods, 5 Warders, 4 Mantas |  |
| 19 | 46 Darts, 140 Skitters, 14 elite Darts, 26 Wisps | Blitz, Blitz, Relay Runners |
| 20 | 20 Thralls, 8 Husks, 4 Warders, 16 Wisps, 12 Shades, 1 Cantor, 2 Crushers, 3 Menders, 4 Burrowers, 4 Mantas, 30 Skitters, 12 Darts | Shield Escort, EMP Storm |

</details>
<!-- /table:waves -->
