# view/enemies: working notes
Done: all brief items; tests pass; all 15 shipped GLBs seen moving in `/dev/zoo.html` (rig-check): gait, turns, flight, hover,
burrow and emerge. Carried cores seen on 12 of the 13 kinds that can carry (not Seraph); ten deaths seen, all 15 landings tested.
Next: `view/actors/cores.ts` should multiply the carried core's scale by `query.enemies.carryScale(id)`; 4K timing on an idle machine.
