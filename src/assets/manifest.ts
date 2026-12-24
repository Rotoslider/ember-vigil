/**
 * Which GLBs the game expects (docs/ASSET_SPEC.md) and which of them actually exist right now.
 * Models land one by one from the Blender pipeline, so everything tolerates missing entries.
 */
import { ENEMY_KINDS, TOWER_KINDS } from '../core/types';

export type ModelGroup = 'towers' | 'enemies' | 'hearth' | 'kit' | 'props';

const numbered = (base: string, n: number): string[] =>
  n === 1 ? [base] : Array.from({ length: n }, (_, i) => `${base}_${i + 1}`);

/** Every model name (no extension) the spec asks for, by family. */
export const EXPECTED_MODELS: Record<ModelGroup, readonly string[]> = {
  towers: TOWER_KINDS.flatMap((k) => [1, 2, 3].map((n) => `tower_${k}_mk${n}`)),
  enemies: ENEMY_KINDS.map((k) => `enemy_${k}`),
  hearth: ['hearth', 'ember_core', 'portal_entrance', 'portal_exit', 'projectile_shell', 'projectile_missile', 'drone_warden'],
  kit: [
    'floor_path', 'floor_open', 'pad_build', 'floor_plain_a', 'floor_plain_b', 'edge_straight', 'edge_corner_out',
    'edge_corner_in', 'railing', 'ramp', 'pillar', 'underside', 'block_a', 'block_b', 'block_c', 'block_d', 'block_e',
    'block_f', 'light_post',
  ].map((n) => `kit_${n}`),
  // ASSET_SPEC leaves the exact prop spelling to the artists; these are the first names the terrain module tries.
  props: [
    ['verdant_glowcap_tree', 2], ['verdant_fern_cluster', 1], ['verdant_vine_arch', 1], ['verdant_spore_pod', 1], ['verdant_mossy_rock', 3],
    ['glacier_ice_spire', 3], ['glacier_snow_rock', 3], ['glacier_frozen_antenna_wreck', 1], ['glacier_ice_arch', 1],
    ['dunes_mesa_rock', 3], ['dunes_rib_bone_arch', 1], ['dunes_dry_coral_tree', 2], ['dunes_wind_carved_pillar', 1],
    ['caldera_basalt_column_cluster', 3], ['caldera_lava_vent', 1], ['caldera_slag_heap', 1], ['caldera_obsidian_shard', 2],
    ['orbital_solar_array', 1], ['orbital_hull_module', 2], ['orbital_antenna_boom', 1], ['orbital_asteroid', 3], ['orbital_docking_clamp', 1],
    ['shared_crashed_dropship', 1], ['shared_comms_dish', 1], ['shared_cargo_crate', 2], ['shared_barrel_cluster', 1],
  ].flatMap(([n, c]) => numbered(`prop_${n as string}`, c as number)),
};

export function expectedModels(groups?: readonly ModelGroup[]): string[] {
  return (groups ?? (Object.keys(EXPECTED_MODELS) as ModelGroup[])).flatMap((g) => [...EXPECTED_MODELS[g]]);
}

/** HEAD probe. Dev servers answer unknown paths with index.html, so an HTML reply counts as missing. */
export async function modelExists(name: string, baseUrl = '/models/'): Promise<boolean> {
  try {
    const r = await fetch(`${baseUrl}${name}.glb`, { method: 'HEAD' });
    return r.ok && !(r.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}

export interface ModelManifest {
  present: string[];
  missing: string[];
}

/** Probe a list of models (default: everything expected) without downloading them. */
export async function scanModels(names: readonly string[] = expectedModels(), baseUrl?: string): Promise<ModelManifest> {
  const ok = await Promise.all(names.map((n) => modelExists(n, baseUrl)));
  return { present: names.filter((_, i) => ok[i]), missing: names.filter((_, i) => !ok[i]) };
}
