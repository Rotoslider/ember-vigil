/**
 * EMBER VIGIL — Warden abilities. Cooldowns in seconds (scaled by the `abilityCooldownMult` effect);
 * damage and durations scale with `abilityPowerMult`.
 */
import type { AbilityKind } from '../core/types';

export interface AbilityDef {
  kind: AbilityKind;
  name: string;
  description: string;
  /** Seconds. */
  cooldown: number;
  params: Record<string, number>;
}

export const ABILITIES: Record<AbilityKind, AbilityDef> = {
  orbital_lance: {
    kind: 'orbital_lance',
    name: 'Orbital Lance',
    description: 'Calls a line strike from orbit: heavy energy damage along a strip, leaving the ground burning.',
    cooldown: 75,
    // damage: energy, to every enemy (ground and air) in the strip; + damagePerWave × waveIndex so it
    // keeps pace with waveHpScale. length × width: strip in metres, aimed by a point and a direction.
    // delay: telegraph before impact. burnDps/burnTime: thermal DoT on survivors (ground only).
    params: { damage: 700, damagePerWave: 70, length: 44, width: 6, delay: 1.2, burnDps: 40, burnTime: 3 },
  },
  overclock: {
    kind: 'overclock',
    name: 'Overclock',
    description: 'Towers in the target area fire faster for a few seconds and shake off any jamming.',
    cooldown: 60,
    // fireRateMult: fire-rate multiplier (continuous attacks deal ×fireRateMult damage instead).
    // cleanse = 1: removes and blocks the jammed status for the duration.
    params: { radius: 12, duration: 8, fireRateMult: 1.6, cleanse: 1 },
  },
  recall_pulse: {
    kind: 'recall_pulse',
    name: 'Recall Pulse',
    description: 'Every loose Ember core rushes home along the path, briefly untouchable.',
    cooldown: 90,
    // speedMult: core return speed multiplier for `duration` s; immuneTime: seconds during which
    // rushing cores cannot be grabbed. Carried cores are unaffected.
    params: { speedMult: 6, duration: 6, immuneTime: 2.5 },
  },
};
