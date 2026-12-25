# c5m1 notes

Map hand-drawn, no generator seed: wheel 44x32, three arms, North Stair, south-west stair, hub on level 0, rear dock south.
`c5m1.ts` is the only source; edit it directly. The final bot table is in its header.

## Second tuning pass

Before (same harness, 16 seeds): Recruit 16/16 82%, Warden 16/16 95%, Veteran 13/16 29%, Nightmare competent 1/16 1%, expert 10/16 28%.
Only Veteran was off target: the Seraph always left with two cores (25% hull at the exit), the Cantor with three.

| Change | Why |
|---|---|
| `air2` leaves over the North Stair and the north-west rim instead of the north-east corner | The Seraph's exit went from 76 to about 118 s, most of the added part over the towers at the stair. Veteran kills it in 25 games of 32 (was 1 of 16) |
| Wave 13 `lockStratagems` | An added Air Raid beside the first Seraph buried the few anti-air guns there are by then. The wave has one idea |
| Second Seraph in wave 20, `minDifficulty: 'veteran'` | Planned from the start. It flies ahead of the Cantor and costs Veteran 0.4 cores a game; Nightmare feels it more |
| Wave 10 Wisps 16 -> 12 | Two of 16 Veteran games broke here |
| Wave 17: Crushers 5 -> 4, Mantas 8 -> 6, Burrowers 6 -> 4 and 4 s later | The largest leak outside the boss waves. The director puts what it may re-spend into more Burrowers, so a smaller total helps twice |
| Wave 20: Husks 10 -> 8, Burrowers 6 -> 4, Skitters 36 -> 30 | Pays for the second Seraph; same reason for the Burrowers |

Tried and dropped: `lockStratagems` on wave 20. It mostly removes the Enrage. Warden then keeps 98% (too easy), and on Veteran the Cantor
still leaves, only with less hull (28% instead of 36%).

## With the live LLM (3 seeds, competent bot)

Warden 3/3, 12 12 12 of 12. Veteran 3/3, 9 2 7 of 12. The LLM wrote 106 of 120 waves; 11 hit the 15 s limit, 3 had no budget.
- It buys Seraphs of its own once the kind is known: in wave 17 (Warden), in wave 18 (Veteran), and in the game itself on Veteran in
  wave 16, which is a rest.
- It does not know about rests. In one Veteran game it filled the rest in wave 6 with Wisps and took 5 cores there.
- Its taunt also plays in wave 20, between "Would you stay, please, until it is finished?" and the end. The authored wave has none on purpose.

Seen in the game: Recruit through victory, debrief and ending (`autoplay=1`), Veteran with the competent bot (won, 7 of 12). `autoplay=1`
on its own is a weak bot (28 towers, calls every wave early): it lost Warden and Veteran in wave 10, which says nothing about the mission.
ATLAS's last line after the victory is cut off by the debrief (`FAREWELL_MS` in `src/game/comms/comms.ts`).

## Still open

- Veteran wins 29 of 32 (91%, target 75 to 90%); Nightmare expert 19 of 32 (59%, target 60 to 80%). Both a win off.
- Nightmare expert keeps 18%: it still never kills the first Seraph (36% hull at the exit).
- On Veteran the Cantor leaves in every game of the bots, with about a third of its hull. To make that a fight: more road between the Hearth
  and the rear dock, or a slower Cantor per core (`SIM_RULES.bossCarrySlow`). The waves do not move it.
- Next to try if Nightmare should be kinder: gate the wave 15 Burrowers from the south-east with `maxDifficulty: 'veteran'`.

Taunts are left out on waves 1, 13, 19 and 20: scripted beats speak there. Wave numbers in this file count from 1.
