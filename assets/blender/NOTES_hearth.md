# hearth assignment notes

- hearth.glb DONE (79.8k tris, misc/hearth.py). core_slot_i are ordered so any first-N subset is spread evenly round the ring. Gyro spins are nested through `gimbal_*` empties because platform.ts collectSpinners skips a spin whose direct parent is a spin.
- ember_core.glb DONE (15.0k tris, misc/ember_core.py). Origin = centre of the sun (sits on core_slot / core_anchor directly).
- portal_entrance.glb / portal_exit.glb DONE (40.2k / ~36k tris, misc/portals.py). Opening about 4.4 x 4.3 m kept clear for the engine's rift membrane at fx_main (z = 2.35).
- projectile_shell.glb / projectile_missile.glb DONE (7.7k / 7.4k tris, misc/projectiles.py). Origin at the centre, nose along -Y.
