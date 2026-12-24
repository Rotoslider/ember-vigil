/**
 * World composer: natural terrain (src/world/terrain) + colony platform (src/world/platform)
 * behind the single WorldApi the game uses.
 */
import * as THREE from 'three';
import type { QualityLevel, WorldApi, WorldBuildContext } from '../core/engine';
import { LEVEL_H, type EnvSettings, type MapDef, type Vec3 } from '../core/types';
import { compileForScene, type RenderEngine } from '../render';
import { buildPlatform } from './platform';
import type { PlatformHandle } from './platform';
import { BIOME_PRESETS, buildTerrain } from './terrain';
import type { TerrainHandle } from './terrain';

export interface World extends WorldApi {
  readonly platform: PlatformHandle;
  readonly terrain: TerrainHandle;
  /** Environment this map wants (biome preset overlaid by map.env). */
  readonly env: EnvSettings;
}

export interface BuildWorldOptions {
  /** Apply the map's environment to the engine immediately (default true). */
  applyEnv?: boolean;
  onProgress?: (stage: string, fraction: number) => void;
}

/**
 * Point lights of every world of a tier. Lit shaders are compiled for an exact number of lights, so all maps have the
 * same number: lamp posts share what portals, beacons and glowing pools leave over, and dark lights fill the rest.
 */
export const WORLD_LIGHTS: Record<QualityLevel, number> = { low: 16, medium: 24, high: 32, ultra: 32 };
const LIGHT_STEP = 8;
const TIERS: readonly QualityLevel[] = ['low', 'medium', 'high', 'ultra'];

function countPointLights(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => { if ((o as THREE.PointLight).isPointLight) n++; });
  return n;
}

/** Environment for a map: the biome's default look overlaid by the map's own settings. */
export function envForMap(map: MapDef): EnvSettings {
  return { ...BIOME_PRESETS[map.biome].env, ...(map.env ?? {}) };
}

export async function buildWorld(map: MapDef, ctx: WorldBuildContext, opts: BuildWorldOptions = {}): Promise<World> {
  const root = new THREE.Group();
  root.name = `world:${map.id}`;
  const env = envForMap(map);
  if (opts.applyEnv !== false) ctx.engine.setEnvironment(env);

  // callers may ask for more than the engine is set to draw; the lower tier wins
  const engine = ctx.engine as WorldBuildContext['engine'] & Partial<Pick<RenderEngine, 'quality' | 'setShadowBounds'>>;
  if (engine.quality && TIERS.indexOf(engine.quality) < TIERS.indexOf(ctx.quality)) ctx = { ...ctx, quality: engine.quality };

  opts.onProgress?.('terrain', 0.05);
  const terrain = await buildTerrain(map, ctx);
  opts.onProgress?.('platform', 0.55);
  const platform = await buildPlatform(map, ctx, {
    groundHeightAt: (x, z) => terrain.heightAt(x, z),
    lightBudget: WORLD_LIGHTS[ctx.quality] - countPointLights(terrain.root),
  });
  root.add(terrain.root, platform.root);
  // spend the shadow cascades on the playfield: only this slab of heights needs close-up resolution
  const { levels, cells, baseY } = platform.footprint;
  let top = baseY;
  for (let i = 0; i < cells.length; i++) if (cells[i]) top = Math.max(top, levels[i] * LEVEL_H);
  engine.setShadowBounds?.(baseY - 9, top + 12);
  const lights = countPointLights(root);
  const want = Math.max(WORLD_LIGHTS[ctx.quality], Math.ceil(lights / LIGHT_STEP) * LIGHT_STEP);
  for (let i = lights; i < want; i++) {
    const pad = new THREE.PointLight(0x000000, 0, 0.01);
    pad.position.y = -1e4;
    root.add(pad);
  }
  // compile while the world is still off stage, so a loading screen that keeps rendering never waits for a shader
  opts.onProgress?.('shaders', 0.8);
  root.updateMatrixWorld(true);
  await compileForScene(ctx.engine, root, ctx.engine.scene.children.filter((o) => o.name.startsWith('world:')));
  ctx.engine.scene.add(root);
  ctx.vfx?.setWeather(env.weather, env.weatherIntensity); // the wind is the engine environment's
  opts.onProgress?.('done', 1);

  let power = 1;
  const creepStep = new Map<string, number>();
  const tmp = new THREE.Vector3();

  const world: World = {
    map,
    root,
    platform,
    terrain,
    env,
    anchors: platform.anchors,
    cellToWorld: (cx, cz) => platform.cellToWorld(cx, cz),
    heightAt: (x, z) => platform.heightAt(x, z),
    pickCell: (ray) => platform.pickCell(ray),
    setPower(level: number): void {
      power = level;
      platform.setPower(level);
      terrain.setPower(level);
      ctx.materials.uniforms.powerLevel.value = level;
    },
    showBuildGrid: (on, o) => platform.showBuildGrid(on, o),
    scorch(pos: Vec3, radius: number, strength = 1): void {
      const onDeck = platform.isOnPlatform(pos.x, pos.z);
      // The reactive field lives on the natural ground; burns on the deck are decals. In orbit there is no ground beside the
      // deck, only trusses and modules far below it, which a fire up here must not set alight.
      if (!onDeck || map.biome !== 'orbital') terrain.scorch(pos, radius, strength);
      if (ctx.vfx && onDeck) {
        tmp.set(pos.x, platform.heightAt(pos.x, pos.z) + 0.03, pos.z);
        ctx.vfx.decal('scorch', tmp, radius * 2, { rotation: (pos.x * 12.9898 + pos.z * 78.233) % 6.283, life: 90 });
      }
    },
    trail: (pos, radius) => terrain.trail(pos, radius),
    impulse: (pos, radius, strength) => terrain.impulse(pos, radius, strength),
    setCreep(entranceId: string, amount: number): void {
      terrain.setCreep(entranceId, amount);
      const p = platform.anchors.entrances[entranceId];
      // deck creep grows in four steps (each a larger permanent decal) instead of stacking one per call
      const step = Math.min(4, Math.floor(amount * 4 + 0.001));
      if (ctx.vfx && p && step > (creepStep.get(entranceId) ?? 0)) {
        creepStep.set(entranceId, step);
        ctx.vfx.decal('creep', p, 5 + step * 3.5, { life: 0, rotation: step * 1.7 });
      }
    },
    setCellOccupied: (cx, cz, occupied) => platform.setCellOccupied(cx, cz, occupied),
    update(dt: number, elapsed: number): void {
      terrain.update(dt, elapsed);
      platform.update(dt, elapsed);
    },
    dispose(): void {
      ctx.engine.scene.remove(root);
      platform.dispose();
      terrain.dispose();
    },
  };
  void power;
  return world;
}

export { BIOME_PRESETS } from './terrain';
