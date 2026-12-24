/** Actor system: Ember cores, Warden drones, shells and missiles, timed zones. See README.md. */
import * as THREE from 'three';
import { TOWERS } from '../../data';
import type { ActorQuery, ViewContext, ViewSystem } from '../types';
import type { ActorShared } from './common';
import { CoreActors } from './cores';
import { DroneActors } from './drones';
import { createFxShared, GlowSprites, GroundMarks } from './fxGlow';
import { loadActorModel } from './models';
import { ProjectileActors } from './projectiles';
import { RigBatch } from './rig';
import { ZoneActors } from './zones';

export function createActorSystem(ctx: ViewContext): ViewSystem & { query: ActorQuery } {
  const fx = createFxShared(ctx.engine);
  const sh: ActorShared = { ctx, fx, glow: new GlowSprites(fx, 384), marks: new GroundMarks(fx, 256) };
  let cores: CoreActors | null = null;
  let drones: DroneActors | null = null;
  let projectiles: ProjectileActors | null = null;
  let zones: ZoneActors | null = null;

  const query: ActorQuery = {
    corePosition(id, out) {
      if (cores?.position(id, out)) return true;
      const list = ctx.sim.state.cores;
      for (let i = 0; i < list.length; i++) if (list[i].id === id) { out.set(list[i].x, list[i].y, list[i].z); return list[i].state !== 'lost'; }
      return false;
    },
    dronePosition(id, out) {
      if (drones?.position(id, out)) return true;
      const list = ctx.sim.state.drones;
      for (let i = 0; i < list.length; i++) if (list[i].id === id) { out.set(list[i].x, list[i].y, list[i].z); return true; }
      return false;
    },
  };

  return {
    query,

    async init() {
      const { assets, materials, root } = ctx;
      const [core, drone, shell, missile] = await Promise.all([
        loadActorModel(assets, materials, 'ember_core', '#ffa53a'),
        loadActorModel(assets, materials, 'drone_warden', TOWERS.dronebay.color),
        loadActorModel(assets, materials, 'projectile_shell', TOWERS.mortar.color),
        loadActorModel(assets, materials, 'projectile_missile', TOWERS.javelin.color),
      ]);
      const rigs = [new RigBatch(core, 32, 'cores'), new RigBatch(drone, 96, 'drones'), new RigBatch(shell, 128, 'shells'), new RigBatch(missile, 256, 'missiles')];
      for (const r of rigs) root.add(r.root);
      root.add(sh.marks.mesh, sh.glow.mesh);
      cores = new CoreActors(sh, rigs[0]);
      drones = new DroneActors(sh, rigs[1]);
      projectiles = new ProjectileActors(sh, rigs[2], rigs[3]);
      zones = new ZoneActors(sh);
      // compile everything now: the first EMP or orbital strike must not hitch
      zones.setPrewarm(true);
      const { renderer, scene, camera } = ctx.engine;
      const layers = camera.layers.mask;
      camera.layers.enableAll();
      try { await renderer.compileAsync(root, camera, scene); } catch { /* compiled lazily instead */ }
      camera.layers.mask = layers;
      zones.setPrewarm(false);
    },

    onEvents(events) {
      cores?.onEvents(events);
      drones?.onEvents(events);
      projectiles?.onEvents(events);
      zones?.onEvents(events);
    },

    update(frame) {
      fx.uTime.value = frame.time % 3600;
      fx.uDepthTex.value = ctx.engine.getDepthTexture();
      fx.uViewH.value = ctx.engine.renderer.getDrawingBufferSize(size).y;
      sh.glow.begin();
      sh.marks.begin();
      drones?.update(frame);
      cores?.update(frame);
      projectiles?.update(frame);
      zones?.update(frame);
      sh.glow.end();
      sh.marks.end();
    },

    resync() {
      cores?.resync();
      drones?.resync();
      projectiles?.resync();
      zones?.resync();
    },

    dispose() {
      cores?.dispose();
      drones?.dispose();
      projectiles?.dispose();
      zones?.dispose();
      sh.glow.dispose();
      sh.marks.dispose();
    },
  };
}

const size = new THREE.Vector2();
