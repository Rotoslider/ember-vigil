/** Public types of the platform module. */
import type * as THREE from 'three';
import type { PlatformGrid } from './grid';

export interface PlatformOptions {
  /** Point lights the whole platform may use (portals and Hearth first, lamp posts get the rest). */
  lightBudget?: number;
  /** Depth of the support pillars below the lowest deck when `groundHeightAt` is not given (default 10 m). */
  pillarDepth?: number;
  /** Terrain height sampler: pillars are extended down to the ground it reports. */
  groundHeightAt?: (x: number, z: number) => number;
  /** Ignore kit GLBs and build everything from the procedural fallbacks. */
  forceProcedural?: boolean;
  /** Variation seed (defaults to map.seed, then a hash of map.id). */
  seed?: number;
}

/** Where the platform is, for the terrain module. */
export interface PlatformFootprint {
  /** World-space bounds (metres) of the deck cells, excluding the 0.5 m edge-trim overhang. */
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  /** width × height, row-major (index = cz * width + cx): 1 where the platform exists. */
  cells: Uint8Array;
  /** Grid size in cells and the cell size in metres. */
  width: number;
  height: number;
  cellSize: number;
  /** Deck level per cell (same indexing as `cells`; multiply by LEVEL_H for metres). */
  levels: Uint8Array;
  /** World height of the lowest deck. */
  baseY: number;
  /** Lowest point of the hanging edge structure (skirt + truss): keep terrain below this near the rim. */
  undersideY: number;
  /** How far the edge trim overhangs the cell boundary. */
  overhang: number;
  /** Tops of the support pillars (they descend from here to the ground / pillarDepth). */
  pillars: THREE.Vector3[];
}

export interface PlatformPortal {
  id: string;
  kind: 'entrance' | 'exit';
  /** Deck point under the arch (same as anchors.entrances / anchors.exits). */
  position: THREE.Vector3;
  /** Centre of the rift (the model's fx_main). */
  fx: THREE.Vector3;
  /** Unit vector pointing out of the map (MapPortal.dir). */
  dir: THREE.Vector3;
  object: THREE.Object3D;
}

export interface PlatformStats {
  drawCalls: number;
  instances: number;
  triangles: number;
  realLights: number;
  lampPosts: number;
  /** Kit pieces that came from GLBs (the rest are procedural fallbacks). */
  glbPieces: string[];
  hearthFromGlb: boolean;
  portalsFromGlb: boolean;
}

export interface PlatformHandle {
  /** Everything the platform created. Add it to the scene (the world composer does). */
  readonly root: THREE.Group;
  /** World position of the surface at a cell centre (ramps: mid-slope; pads: top of the pad). */
  cellToWorld(cx: number, cz: number): THREE.Vector3;
  /** Exact surface height at world (x,z); the lowest deck level off the platform. */
  heightAt(x: number, z: number): number;
  /** Exact ray pick against decks, ramps and pads. */
  pickCell(ray: THREE.Ray): { cx: number; cz: number; point: THREE.Vector3 } | null;
  readonly anchors: {
    hearth: THREE.Vector3;
    coreSlots: THREE.Vector3[];
    entrances: Record<string, THREE.Vector3>;
    exits: Record<string, THREE.Vector3>;
  };
  /** 0..1 base power: every platform light dims, flickers and shifts to amber/red as it drops. */
  setPower(level: number): void;
  /** Holographic placement grid. `occupied` holds cell indices (cz * width + cx). */
  showBuildGrid(on: boolean, opts?: { occupied?: Set<number>; hover?: { cx: number; cz: number; ok: boolean } | null }): void;
  /** A tower was seated on / removed from a buildable cell (socket lights, locking bollards). */
  setCellOccupied(cx: number, cz: number, occupied: boolean): void;
  readonly footprint: PlatformFootprint;
  update(dt: number, elapsed: number): void;
  dispose(): void;

  // ── extras beyond the WorldApi-shaped contract
  readonly grid: PlatformGrid;
  readonly portals: Record<string, PlatformPortal>;
  /** Effect anchors: vent-stack tops (steam), lamp heads, Hearth focus. */
  readonly fxAnchors: { vents: THREE.Vector3[]; lamps: THREE.Vector3[]; hearthFx: THREE.Vector3 };
  readonly stats: PlatformStats;
  /** Current smoothed power level (0..1). */
  readonly power: number;
  isOnPlatform(x: number, z: number): boolean;
  /** Jump all transitions (power, grid wipe) to their end state — screenshots/tests. */
  settle(): void;
}
