import type * as THREE from 'three';
import type { WorldBuildContext } from '../../core/engine';
import type { MapDef } from '../../core/types';
import type { TerrainPart } from './buildTerrain';
import type { FootprintField } from './footprint';
import type { SharedUniforms } from './shared';
import type { BiomePreset } from './types';
export interface OrbitalPart extends TerrainPart { heightAt(x: number, z: number): number; size: number }
export async function buildOrbital(_map: MapDef, _ctx: WorldBuildContext, _preset: BiomePreset, fp: FootprintField, _shared: SharedUniforms, _root: THREE.Group): Promise<OrbitalPart> {
  return { heightAt: () => fp.deckMin - 9, size: 4000, dispose() {} };
}
