/** Effect library: every effect id the game can play, plus beam / decal presets. */
import type { EffectDef } from '../defs';
import type { BeamStyle } from '../beams';
import { COMBAT } from './combat';
import { UNITS } from './units';
import { WORLD } from './world';
import { COL } from './types';

export const EFFECTS: Record<string, EffectDef> = { ...COMBAT, ...UNITS, ...WORLD };

/** Public one-shot / looping effect ids (ids starting with "_" are internal helpers). */
export const FX_IDS = [
  'muzzle_sentry', 'muzzle_rail', 'rail_impact', 'impact_kinetic', 'impact_energy', 'impact_thermal', 'impact_electric',
  'flame_scorch', 'burn_small', 'lance_impact', 'stasis_field', 'quake_pulse', 'mortar_launch', 'mortar_trail',
  'missile_launch', 'missile_trail', 'explosion_small', 'explosion_medium', 'explosion_large', 'arc_charge', 'arc_hit',
  'beacon_pulse', 'drone_thruster', 'build_start', 'build_complete', 'upgrade_complete', 'sell_poof', 'enemy_spawn',
  'enemy_death_small', 'enemy_death_medium', 'enemy_death_large', 'enemy_death_boss', 'shield_hit', 'shield_break',
  'heal_pulse', 'jam_pulse', 'cloak_shimmer', 'burrow_dust', 'burrow_emerge', 'core_idle', 'core_grab', 'core_drop',
  'core_trail', 'core_return', 'core_lost', 'portal_idle', 'hearth_idle', 'orbital_lance', 'overclock_field',
  'recall_pulse', 'emp_storm', 'spore_fog', 'elite_aura', 'steam_vent', 'lava_bubble', 'lightning_strike', 'ember_spark',
] as const;
export type FxId = (typeof FX_IDS)[number];

/** Effects meant for VfxApi.loop() (they emit until stopped). Everything else is a burst. */
export const FX_LOOP_IDS: readonly FxId[] = [
  'flame_scorch', 'burn_small', 'lance_impact', 'stasis_field', 'mortar_trail', 'missile_trail', 'arc_charge',
  'drone_thruster', 'burrow_dust', 'core_idle', 'core_trail', 'portal_idle', 'hearth_idle', 'overclock_field',
  'spore_fog', 'elite_aura', 'steam_vent',
];

export const BEAM_IDS = ['lance', 'tow', 'heal', 'shield_link'] as const;
export type BeamId = (typeof BEAM_IDS)[number];
export const DECAL_IDS = ['scorch', 'crater', 'creep', 'glow_ring'] as const;
export type DecalId = (typeof DECAL_IDS)[number];

export interface BeamDef { style: BeamStyle; color: number; width: number; wobble: number; flare: number; /** end-point light intensity (0 = none) */ light: number }
export const BEAM_DEFS: Record<string, BeamDef> = {
  lance: { style: 'lance', color: COL.energy, width: 0.34, wobble: 0, flare: 1, light: 150 },
  tow: { style: 'tow', color: COL.green, width: 0.2, wobble: 0.16, flare: 0.7, light: 0 },
  heal: { style: 'heal', color: COL.heal, width: 0.42, wobble: 0.1, flare: 0.6, light: 0 },
  shield_link: { style: 'shield_link', color: COL.shield, width: 0.2, wobble: 0.05, flare: 0.5, light: 0 },
};

export const DECAL_DEFAULTS: Record<DecalId, { color: number; life: number }> = {
  scorch: { color: 0xffffff, life: 45 },
  crater: { color: 0xffffff, life: 60 },
  creep: { color: COL.magenta, life: 0 },
  glow_ring: { color: COL.cyan, life: 2.5 },
};

/** Nominal world radius of each effect at scale 1 (pass scale = wanted / nominal). */
export const FX_RADIUS: Record<string, number> = Object.fromEntries(Object.entries(EFFECTS).map(([id, d]) => [id, d.radius ?? 1]));
