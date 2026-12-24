/** buildTerrain(): assembles heightfield, surface, liquid, dressing, ground cover, ambient life and the ReactiveField. */
import * as THREE from 'three';
import type { WorldBuildContext } from '../../core/engine';
import { CELL, type MapDef, type Vec3 } from '../../core/types';
import { BIOME_PRESETS } from './biomes';
import { getDetailTextures } from './detailTextures';
import { buildFootprintField } from './footprint';
import { buildHeightField } from './heightfield';
import { createLiquidMaterial } from './liquid';
import { createReactiveField } from './reactiveField';
import { createSharedUniforms } from './shared';
import { createTerrainMaterial, trailParams } from './terrainMaterial';
import { buildSheetGeometry, buildTerrainTiles, tileSheet } from './terrainMesh';
import type { TerrainFootprint, TerrainHandle } from './types';
import { buildProps } from './props';
import { buildGroundCover } from './groundCover';
import { buildLife } from './life';
import { buildOrbital } from './orbital';

/** Something that lives in the terrain root and may animate. */
export interface TerrainPart {
  update?(dt: number, elapsed: number): void;
  setPower?(level: number): void;
  setCreep?(amount: number): void;
  dispose(): void;
}

const yieldFrame = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

export async function buildTerrain(map: MapDef, ctx: WorldBuildContext, footprint?: TerrainFootprint): Promise<TerrainHandle> {
  const preset = BIOME_PRESETS[map.biome];
  const renderer = ctx.engine.renderer;
  const root = new THREE.Group();
  root.name = `terrain_${map.biome}`;
  const fp = buildFootprintField(map, footprint);
  const detail = getDetailTextures(renderer);

  // reactive field: square over the footprint + margin
  const margin = 36;
  const half = Math.max(fp.fp.maxX - fp.fp.minX, fp.fp.maxZ - fp.fp.minZ) / 2 + margin;
  const bounds = { minX: fp.cx - half, minZ: fp.cz - half, maxX: fp.cx + half, maxZ: fp.cz + half };
  const field = createReactiveField(bounds, ctx.quality === 'low' ? 512 : ctx.quality === 'medium' ? 768 : 1024, detail.detail);
  const entranceIndex = new Map<string, number>();
  field.setEntrances(map.entrances.slice(0, 8).map((e, i) => {
    entranceIndex.set(e.id, i);
    return { x: (e.x + 0.5) * CELL, z: (e.z + 0.5) * CELL, maxRadius: 30 };
  }));

  const liquid = map.biome === 'orbital' ? -1000 : fp.deckMin - preset.liquidDrop;
  const shared = createSharedUniforms(preset, field.uniforms, detail.detail, detail.normal, liquid);
  const trail = trailParams(map.biome);
  const parts: TerrainPart[] = [];
  const disposables: { dispose(): void }[] = [];
  let heightAt: (x: number, z: number) => number;
  let liquidLevel: number | null = null;
  let size = 1800;

  if (map.biome === 'orbital') {
    const orb = await buildOrbital(map, ctx, preset, fp, shared, field, trail, root);
    parts.push(orb);
    heightAt = orb.heightAt;
    size = orb.size;
  } else {
    const hf = buildHeightField(map, preset, fp, ctx.quality);
    await yieldFrame();
    heightAt = hf.heightAt;
    liquidLevel = hf.liquidLevel;
    size = hf.size;
    const mat = createTerrainMaterial(shared, map.biome, trail);
    const tiles = buildTerrainTiles(hf, mat, ctx.quality);
    root.add(tiles.group);
    parts.push(tiles);
    disposables.push(mat);
    if (preset.water !== 'none' && hf.liquidLevel !== null) {
      const lgeo = buildSheetGeometry(hf, hf.liquidLevel, 0.25, ctx.quality === 'ultra' ? 1 : 2, 860);
      const lmat = createLiquidMaterial(preset.water, shared, trail);
      for (const g of tileSheet(lgeo, 240)) {
        const lmesh = new THREE.Mesh(g, lmat);
        lmesh.name = `terrain_${preset.water}`;
        lmesh.receiveShadow = true;
        lmesh.renderOrder = 2;
        lmesh.matrixAutoUpdate = false;
        root.add(lmesh);
        disposables.push(g);
      }
      disposables.push(lgeo, lmat);
    }
    await yieldFrame();
    parts.push(await buildProps(map, ctx, preset, hf, fp, shared, trail, root));
    await yieldFrame();
    parts.push(buildGroundCover(map, ctx, preset, hf, fp, shared, trail, root));
    await yieldFrame();
    parts.push(buildLife(map, ctx, preset, hf, fp, shared, field, root));
  }

  const sunDir = new THREE.Vector3();
  let gustClock = 0;
  let disposed = false;
  const tmpCol = new THREE.Color();
  const handle: TerrainHandle = {
    root,
    heightAt,
    preset,
    liquidLevel,
    size,
    field,
    setPower(level) {
      shared.uPower.value = Math.min(1, Math.max(0, level));
      for (const p of parts) p.setPower?.(shared.uPower.value);
    },
    scorch(pos: Vec3, radius: number, strength = 1) {
      field.stamp(0, pos.x, pos.z, radius, Math.min(1, Math.max(0, strength)));
      field.stamp(2, pos.x, pos.z, radius * 2.2, 0.8 * strength);
    },
    trail(pos: Vec3, radius: number) {
      field.stamp(1, pos.x, pos.z, radius, 1);
    },
    impulse(pos: Vec3, radius: number, strength: number) {
      field.stamp(2, pos.x, pos.z, radius, strength);
    },
    setCreep(entranceId: string, amount: number) {
      const i = entranceIndex.get(entranceId);
      if (i !== undefined) field.setCreep(i, amount);
      for (const p of parts) p.setCreep?.(amount);
    },
    update(dt: number, elapsed: number) {
      if (disposed) return;
      const env = ctx.engine.getEnvironment();
      const wl = Math.hypot(env.windDir.x, env.windDir.z) || 1;
      gustClock += dt * (0.35 + env.windStrength * 1.6);
      shared.uWind.value.set(env.windDir.x / wl, env.windDir.z / wl, env.windStrength, gustClock);
      shared.uTime.value = elapsed;
      const sun = ctx.engine.sun;
      sunDir.copy(sun.position).sub(sun.target.position).normalize();
      shared.uSunDir.value.copy(sunDir);
      shared.uSunColor.value.copy(sun.color).multiplyScalar(Math.min(4, sun.intensity));
      const fog = ctx.engine.scene.fog;
      if (fog) {
        shared.uFogColorLin.value.copy(tmpCol.copy(fog.color));
        shared.uFogDensity.value = ((fog as THREE.FogExp2).isFogExp2 ? (fog as THREE.FogExp2).density : 0.002) * 0.4; // the scene's fog starts behind the playfield
      }
      field.update(renderer, dt, elapsed);
      for (const p of parts) p.update?.(dt, elapsed);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      root.removeFromParent();
      for (const p of parts) p.dispose();
      for (const d of disposables) d.dispose();
      field.dispose();
      detail.dispose();
    },
  };
  return handle;
}
