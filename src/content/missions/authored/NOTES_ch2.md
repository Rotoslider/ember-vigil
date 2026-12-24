# Chapter 2 authoring notes (c2m1, c2m2, c2m3)

Second tuning pass done (2026-12-24): all rows are on target at 32 seeds a cell but one (below). The tables and what each
difficulty adds are in the file headers; the literals in c2m*.ts are the source of truth. The maps are unchanged.

## What changed and why

- **c2m1**: elite Husks behind the first column of the finale, in a different number per difficulty (5 Warden, 4 Veteran, 1 Nightmare).
  Warden was flawless; now a core or more goes in about a fifth of the games, always in the last wave.
- **c2m2**: was too easy from Warden up. Four elite Husks in wave 6 and eight in the finale (Warden and Veteran); three in wave 10 and
  six in the finale (Nightmare).
- **c2m3**: waves 9, 10 and 11 are about 40% thinner for everybody; 12 and 14 are thin on Recruit and Warden and full on Veteran and
  Nightmare. Less bounty is what gives the Cantor a chance on Warden now that its cores slow it.

## What we learned

- Bounty feeds the defence. In c2m3 every elite group tried on Warden and Veteran (waves 5, 7, 10, 12, 14, 15) left Warden flawless and
  most made Veteran easier. Thinning the waves was the only thing that worked. Fog and EMP on the exit road did nothing.
- In c2m2 the time of the wave 6 elites matters more than their number: from 20 s on they come after the second Skitter knot and cost
  Warden cores, at 14 s seven of them cost none.
- An elite late in a mission mostly decides one unlucky seed; an elite at wave 6, before the Arcs stand, spreads the losses over many games.
- Nightmare in c2m2 loses its cores in waves 4 to 6 without any help: do not add there.
- `#` is used only beside roads: more of it hides the route in the real render.
- `?autoplay=1` is not the bot of the harness: it builds blindly, calls every wave early and lost c2m2 on Veteran in wave 4. For a late wave
  in the game, import `createBot` from `/src/sim/bot/index.ts` in the page and call `act()` before every `__game.sim.step()`.

## Still off, and what to try next

- c2m1 Veteran wins 30/32 (target at most 90%) with 55% of the cores kept, which is on target. More elites would push the cores out of the band.
- c2m1 Nightmare: the competent bot wins 0/32 while the expert wins 21/32. The losses are Husks the director adds in waves 6 to 9.
- c2m3 Warden: the only loss is the Cantor with three cores, so a game keeps 10 or 7. If it should lose one or two instead, the exit is
  the lever: with the portal at x = 8 on row 26 (31 steps instead of 40), before the waves were thinned, it got away in 1 of 16.
- Authored threat against waveBudget (without the director): c2m3 waves 12 and 14 are 2.0 to 2.2 times on Veteran and Nightmare (1.1 to
  1.2 on Recruit and Warden), 10 and 11 only half. On Warden and Veteran the
  elites take c2m2 wave 6 to 1.8 times and wave 12 to 2.0 times.

## With the live LLM director (Veteran, competent bot, seeds 1 and 2)

It wrote every wave: c2m1 2/2 wins with 8 and 7 of 9 cores, c2m2 2/2 with 6 and 5 of 9,
c2m3 2/2 with 7 and 7 of 10. The cores fall in the same waves as offline: 11, 6 and the Cantor.
