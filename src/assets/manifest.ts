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
  // The names the artists shipped (src/world/terrain/biomes.ts accepts these among its spellings).
  props: [
    'verdant_tree_a', 'verdant_tree_b', 'verdant_fern', 'verdant_vine_arch', 'verdant_spore_pod', 'verdant_rock_a', 'verdant_rock_b', 'verdant_rock_c',
    'glacier_spire_a', 'glacier_spire_b', 'glacier_spire_c', 'glacier_rock_a', 'glacier_rock_b', 'glacier_rock_c', 'glacier_wreck', 'glacier_ice_arch',
    'dunes_mesa_a', 'dunes_mesa_b', 'dunes_mesa_c', 'dunes_rib_arch', 'dunes_coral_a', 'dunes_coral_b', 'dunes_pillar',
    'caldera_basalt_a', 'caldera_basalt_b', 'caldera_basalt_c', 'caldera_vent', 'caldera_slag', 'caldera_shard_a', 'caldera_shard_b',
    'orbital_solar', 'orbital_hull_module_a', 'orbital_hull_module_b', 'orbital_boom', 'orbital_asteroid_a', 'orbital_asteroid_b', 'orbital_asteroid_c', 'orbital_clamp',
    'shared_dropship', 'shared_dish', 'shared_crate_a', 'shared_crate_b', 'shared_barrels',
  ].map((n) => `prop_${n}`),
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
