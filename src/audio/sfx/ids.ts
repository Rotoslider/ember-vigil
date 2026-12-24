/** The public SFX id list (the contract other modules code against). */
export const SFX_IDS = [
  // towers
  'sentry_fire', 'scorch_loop', 'lance_loop', 'lance_start', 'stasis_loop', 'rail_charge', 'rail_fire', 'quake_slam',
  'mortar_fire', 'mortar_whistle', 'javelin_launch', 'arc_charge_loop', 'arc_zap', 'beacon_ping', 'drone_launch', 'drone_loop',
  // impacts
  'hit_kinetic', 'hit_energy', 'hit_shield', 'shield_break', 'explosion_small', 'explosion_medium', 'explosion_large',
  // the Chorus
  'spawn', 'death_small', 'death_medium', 'death_large', 'death_boss', 'skitter_steps', 'heavy_step', 'wing_loop',
  'heal_pulse', 'jam_pulse', 'cloak', 'burrow_loop', 'burrow_emerge', 'boss_roar', 'chorus_chant',
  // Ember cores
  'core_hum', 'core_grab', 'core_drop', 'core_return', 'core_lost', 'alarm_core',
  // world
  'wind_loop', 'rain_loop', 'storm_thunder', 'lava_loop', 'ice_creak', 'jungle_ambience', 'space_drone',
  // ui / command
  'ui_hover', 'ui_click', 'ui_back', 'ui_error', 'ui_confirm', 'build_place', 'build_done', 'upgrade_done', 'sell',
  'wave_horn', 'wave_clear', 'flux_tick', 'ability_ready', 'orbital_charge', 'orbital_strike', 'overclock', 'recall',
  'victory_sting', 'defeat_sting',
] as const;

export type SfxId = (typeof SFX_IDS)[number];

/** Ids that are loops (use `audio.loop(id)`); everything else is a one-shot (`audio.sfx(id)`). */
export const SFX_LOOP_IDS: readonly SfxId[] = [
  'scorch_loop', 'lance_loop', 'stasis_loop', 'arc_charge_loop', 'drone_loop', 'skitter_steps', 'wing_loop', 'burrow_loop',
  'chorus_chant', 'core_hum', 'alarm_core', 'wind_loop', 'rain_loop', 'lava_loop', 'jungle_ambience', 'space_drone',
];
