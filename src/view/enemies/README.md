# view/enemies: the Chorus on screen

`createEnemySystem(ctx): ViewSystem & { query, onFootfall }`. Everything is driven by `sim.state.enemies` and sim events;
nothing here writes to the sim. Animation uses `frame.gameDt`, so it slows, speeds up and freezes with the game.

## For other systems
- `ctx.query.enemies.position | anchor | pick` as in `src/view/types.ts`. Corpses keep answering until they have dissolved.
  `anchor(id, 'core_anchor', out, i)` stacks upward when a unit carries more cores than its rig has anchors.
- Footfalls of husk, brood, crusher and Cantor: `(ctx.query.enemies as EnemyViewQuery).onFootfall(cb)` returns an unsubscribe
  function. The event `{ id, kind, x, y, z, strength 0-1 }` is reused: copy what you keep.
- The system draws bodies, bars, domes, sigils and the burrow mound. Particles, decals, sound and shake belong to feedback.

- `query.carryScale(id)` (on `EnemyViewQuery`): how big to draw a core this unit carries, from `CARRY_SCALE` in `tuning.ts`.

- `query.setFocus(id)`: the unit under the pointer; its bar always shows. The mission session calls it every frame.

## How it works
| file | job |
|---|---|
| `rig.ts` | GLB to a flat node list (role, pivot, motion props) and leg/tail/anchor metrics. Prop axes are Blender-local |
| `proxy.ts` | contract-true procedural rigs for kinds whose GLB is missing or unusable |
| `tuning.ts` | per-kind character: duty factor, stride, bob, agility, flap, pulse, death time, footfall strength |
| `unit.ts` | per-enemy view state (feet, springs, trail, FX channels) |
| `pose.ts` | gait, two-bone IK, hover/fly/worm motion, tails, wings, spin/hinge/slide parts to node matrices |
| `life.ts` | status to tint/glow/cloak, hit flinch, death tumble and dissolve, portal exit |
| `rigTexture.ts` | re-export of `../shared/rigTexture.ts`, GPU rigid skinning: matrices in a float texture, parts merged per material |
| `batch.ts` | one InstancedMesh per (kind, material) + one merged shadow caster, stable slots, FX attributes |
| `overlays.ts` | instanced bars (`declutter`: ranked, overlapping ones fade out; status glyph and elite gem beside them; colours from `../shared/palette`), hex domes and hit bubbles, elite/boss sigils, burrow mounds. Overlapping domes draw as one merged shell with a seam (`mergeShells`), bubbles of a packed group share their light |

- **Draw calls.** One InstancedMesh per part and material cost about 1300 extra calls with 300 mixed units, so parts are merged per
  material and skinned from a texture: about 130 calls now. Library materials are not mutated; `RigTexture.material()` makes
  a twin that redefines `instanceMatrix`. A three upgrade that renames that attribute would break it.
- **Gait.** Phase advances with distance travelled. A foot plants in world space at touchdown and stays until lift-off, so it cannot
  slide; stride length comes from what the legs can reach. Units standing still finish or correct their steps.
  The stance is also capped by the distance between neighbouring feet of one side (`Rig.footGap`), or they would cross.
- **LOD.** Every kind has simplified index buffers (`ENEMY_LODS` in batch.ts, metres of deviation); the nearest unit of the kind picks
  the level, shadow cascades pick their own. Emissive parts (eyes, crystals) never vanish.
- **Shadows.** Casters sit on layer 13, which the shadow cameras see and the main camera does not.
- **Slots** never move during a unit's life: library shaders seed surface patterns with `gl_InstanceID`.
- Leg nodes must have identity rest rotation (the asset spec requires it).

Tests: `npx vitest run src/view/enemies` (finite poses, foot slip, IK reach for every kind, on the stand-in rigs;
`realRigs.test.ts` audits the shipped GLBs: slip, reach, leg extension, foot spacing, corpse landing; `--silent=false` prints the numbers).
Look at them: `/dev/zoo.html?enemy=<kind>&view=side` or `?all=enemies&look=<kind>&solo=1` (options at the top of `src/dev/zoo.ts`).

## Limits
- One status tint at a time: shock > burn > slow > marked > hasted/enraged > elite.
- A unit that spawns and dies between two rendered frames leaves no corpse. At most 90 corpses; beyond that units vanish.
- A new GLB is picked up after a page reload.
