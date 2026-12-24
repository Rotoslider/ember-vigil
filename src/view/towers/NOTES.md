# view/towers — running notes
Design: instanced towers. One `ModelBatch` per kind+mark (InstancedMesh per mesh, shared instance attributes), one light
`TowerView` (bone skeleton of Object3Ds, never in the scene) per tower. State-driven (reconciled against sim.state.towers
each frame), events only trigger one-shots.
Files: rig.ts (parse GLB), batch.ts (instancing), holo.ts (hologram, rings, sprites), standin.ts (procedural rigs for
missing GLBs), view.ts (per tower animation), weapons.ts (fx + audio per kind), casings.ts, index.ts (system + query).
Status: see bottom.
Status: all files written; next: verify each tower in sandbox, README.
Verified in the sandbox (private non-HMR vite; the shared one reloads pages whenever anyone saves): all 11 weapons fire,
build / upgrade / jam / sell, resync, pick, dispose. Done: README, merged shadow casters.
rig-check: all 33 shipped models seen aiming and firing in `/dev/zoo.html?tower=<kind>&mk=<n>`; `realRigs.test.ts` checks their
rig contract. Sentry Mk III alternates sides (rig.ts reorders four-barrel pods); beacon holo rings ride up and down.
