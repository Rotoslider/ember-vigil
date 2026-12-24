/**
 * The living vista behind the menus: the station of the campaign's next mission, seen from a slow orbit,
 * holding against a raid that never quite ends. The raid is a real sim and mission view, played by the bot,
 * with sound, shake and full-screen effects turned off.
 */
import type { Object3D } from 'three';
import type { AudioApi, EngineApi, SfxLoopHandle } from '../../core/engine';
import type { BiomeId, MapDef, Settings } from '../../core/types';
import { ABILITY_KINDS, SIM_DT, TOWER_KINDS } from '../../core/types';
import { damp, hashString } from '../../core/util';
import { createSim } from '../../sim';
import type { Sim, SimSnapshot } from '../../sim';
import { createMissionView } from '../../view';
import type { FrameInfo, MissionViewApi } from '../../view/types';
import { buildWorld } from '../../world';
import type { World } from '../../world';
import { createAutoplay } from '../mission/autoplay';
import type { Autoplay } from '../mission/autoplay';
import type { Services } from '../types';
import { calmEngine, silentAudio, wordless } from './quiet';

export interface Backdrop {
  readonly map: MapDef;
  /** Scene node of the battle, if there is one. */
  readonly viewRoot: Object3D | null;
  /** 0–1: how far to the right of the centre the Hearth sits (the title menu covers the left). */
  setOffset(v: number): void;
  update(dt: number, elapsed: number): void;
  dispose(): void;
}

export interface BackdropOptions {
  battle: boolean;
}

/** Game seconds played before anyone looks, so the first frame already shows a defended station. */
const HEAD_START = 75;
const ORBIT_DEG_PER_SEC = 1.6;
const MENU_DOF = 0.55;
/** What the renderer uses outside menus. */
export const GAME_DOF = 0.22;

const AMBIENCE: Record<BiomeId, string> = {
  verdant: 'jungle_ambience', glacier: 'wind_loop', dunes: 'wind_loop', caldera: 'lava_loop', orbital: 'space_drone',
};

interface Raid { sim: Sim; view: MissionViewApi; bot: Autoplay; start: SimSnapshot }

async function createRaid(services: Services, engine: EngineApi, world: World, map: MapDef, settings: Settings): Promise<Raid> {
  const { assets, materials, vfx } = services;
  const sim = createSim({
    map, difficulty: 'recruit', seed: hashString(`vista:${map.id}`), startFlux: 2600, waveCount: 0, interWaveTime: 5,
    allowedTowers: [...TOWER_KINDS], allowedAbilities: [...ABILITY_KINDS], mutators: [], tech: [], missionId: 'vista',
  });
  const bot = createAutoplay(sim, { maxTowers: 22 });
  for (let t = 0; t < HEAD_START && sim.state.outcome === 'playing'; t += SIM_DT) {
    sim.step();
    bot.step();
    sim.drainEvents();
  }
  const view = await createMissionView({
    engine: calmEngine(engine, () => true), world, assets, materials, vfx: wordless(vfx), audio: silentAudio(), sim, settings,
  });
  try {
    await view.init();
  } catch (e) {
    view.dispose();
    throw e;
  }
  for (const t of sim.state.towers) world.setCellOccupied(t.cx, t.cz, true);
  view.resync();
  return { sim, view, bot, start: sim.snapshot() };
}

/** Builds the scene and takes over the camera. Rejects only if the world itself cannot be built. */
export async function createBackdrop(services: Services, map: MapDef, opts: BackdropOptions): Promise<Backdrop> {
  const { engine, assets, materials, vfx, audio } = services;
  const settings = services.settings();
  const world = await buildWorld(map, { engine, assets, materials, vfx, quality: settings.quality });
  vfx.setGroundSampler((x, z) => world.heightAt(x, z));
  let raid: Raid | null = null;
  // The view keeps this object: refreshed in place, so a setting changed in the menus (colour-blind mode,
  // damage numbers) reaches the battle behind them at once, as it does in a mission.
  const live: Settings = { ...settings };
  let settingsAge = 0;
  if (opts.battle) {
    try {
      raid = await createRaid(services, engine, world, map, live);
    } catch (e) {
      console.warn('[app] the menu battle could not start, showing the station only', e);
    }
  }

  const hearth = world.anchors.hearth;
  const rig = engine.cameraRig;
  rig.setBounds(-1e4, -1e4, 1e4, 1e4);
  rig.setEnabled(false);
  engine.postfx.setDof(MENU_DOF);
  const look = { x: hearth.x, y: hearth.y, z: hearth.z };
  const shot = { distance: 60, yawDeg: 0, pitchDeg: 22, immediate: true };
  let yaw = hashString(map.id) % 360;
  let clock = 0;
  let offset = 1;
  let wantOffset = 1;
  const wide = Math.min(74, 34 + Math.max(map.width, map.height) * 0.9);

  let ambience: SfxLoopHandle | null = audio.loop(AMBIENCE[map.biome], { gain: 0.35 });
  const frame: FrameInfo = { dt: 0, gameDt: 0, alpha: 0, time: 0, speed: 1, paused: false };
  let acc = 0;
  let over = 0;
  let failed = false;

  function moveCamera(dt: number): void {
    clock += dt;
    yaw += dt * ORBIT_DEG_PER_SEC;
    offset = damp(offset, wantOffset, 1.6, dt);
    shot.yawDeg = yaw;
    shot.distance = wide + Math.sin(clock * 0.061) * 9;
    shot.pitchDeg = 23 + Math.sin(clock * 0.043 + 1) * 5;
    const a = (yaw * Math.PI) / 180;
    const side = shot.distance * 0.3 * offset;
    look.x = hearth.x - Math.cos(a) * side;
    look.y = hearth.y + 3;
    look.z = hearth.z + Math.sin(a) * side;
    rig.focus(look, shot);
  }

  function stepRaid(r: Raid, dt: number): void {
    const { sim, view } = r;
    acc = Math.min(acc + dt, SIM_DT * 6);
    while (acc >= SIM_DT) {
      acc -= SIM_DT;
      sim.step();
      r.bot.step();
    }
    if (sim.state.outcome !== 'playing' && (over += dt) > 5) {
      // The station fell: begin again from the first look.
      over = 0;
      sim.restore(r.start);
      sim.drainEvents();
      for (const c of world.map.cells.keys()) for (let x = 0; x < world.map.width; x++) world.setCellOccupied(x, c, sim.towerAt(x, c) !== 0);
      view.resync();
    }
    frame.dt = dt;
    frame.gameDt = dt;
    frame.alpha = acc / SIM_DT;
    frame.time = sim.state.time + acc - SIM_DT;
    view.frame(sim.drainEvents(), frame);
  }

  return {
    map,
    viewRoot: raid?.view.ctx.root ?? null,
    setOffset(v) { wantOffset = v; },
    update(dt, elapsed) {
      moveCamera(dt);
      if ((settingsAge += dt) > 0.25) {
        settingsAge = 0;
        Object.assign(live, services.settings());
      }
      if (raid && !failed) {
        try { stepRaid(raid, dt); } catch (e) { failed = true; console.error('[app] menu battle stopped', e); }
      }
      world.update(dt, elapsed);
      vfx.update(dt);
    },
    dispose() {
      ambience?.stop(0.6);
      ambience = null;
      raid?.view.dispose();
      world.dispose();
      vfx.clear();
      vfx.setGroundSampler(null);
      materials.uniforms.powerLevel.value = 1;
      engine.postfx.setDof(GAME_DOF);
      rig.setEnabled(true);
    },
  };
}

/** Positions the audio listener at the camera (missions do this in the view). */
export function menuListener(engine: EngineApi, audio: AudioApi): () => void {
  const forward = { x: 0, y: 0, z: -1 };
  const up = { x: 0, y: 1, z: 0 };
  return () => {
    const e = engine.camera.matrixWorld.elements;
    forward.x = -e[8]; forward.y = -e[9]; forward.z = -e[10];
    audio.setListener(engine.camera.position, forward, up);
  };
}
