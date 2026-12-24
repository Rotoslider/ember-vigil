# Chapter 2 authoring notes (c2m1, c2m2, c2m3)

Done: three hand-drawn maps (no validateMap errors or warnings), waves, bot tables in the file headers, one in-game screenshot of each map checked.

- The literals in c2m*.ts are the source of truth. `#` is used only beside roads: more of it hides the route in the real render.
- Bounty feeds the defence. Fatter waves everywhere made c2m3 easier; a lean opening plus dense spikes (short intervals) made it harder.
- Scripted Husks in c2m1 stay few: the adaptive director adds its own. Cheap fodder (skitters) helps Nightmare by paying for towers.
- c2m3's exit length sets the Cantor duel. At 44 steps Warden always (or nearly) killed it, at 39 it does so in 11 of 16 games.

Off target, in order of size:
- c2m1 Nightmare expert wins 7/16 (target 60 to 80%). Easing the finale did nothing; the losses are Husks the director adds in waves 3 to 9.
- c2m3 Nightmare is easy (expert 14/16, competent 9/16). c2m2 and c2m3 Veteran never or almost never lose.
- c2m1 Warden never loses a core.
- Spikes exceed waveBudget: c2m3 waves 9, 12, 14, 15 at 1.5 to 2.2 times, c2m2 wave 12 at 1.5 times.
- Not measured: the LLM director. One autoplay run of c2m2 on Warden lost three cores by wave 4 of 13.
