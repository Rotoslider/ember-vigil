/**
 * EMBER VIGIL — Chorus stratagems. Paid for from stratagemBudget() (economy.ts), which is separate
 * from the threat budget. Units a stratagem brings are EXTRA (not charged to the threat budget) and
 * pay normal bounty.
 *
 * `minWave` is on the 20-wave scale — compare against tierForWave(waveIndex, waveCount).
 * All durations are seconds, radii metres, *Mult values are multipliers.
 */
import type { StratagemKind } from '../core/types';

export interface StratagemDef {
  kind: StratagemKind;
  name: string;
  description: string;
  /** Stratagem-budget cost. */
  cost: number;
  /** First wave (20-wave scale) the director may use it. */
  minWave: number;
  params: Record<string, number>;
}

export const STRATAGEMS: Record<StratagemKind, StratagemDef> = {
  shield_escort: {
    kind: 'shield_escort',
    name: 'Shield Escort',
    description: 'A resonant dome travels with one group, giving every unit in it a regenerating shield for a while.',
    cost: 10,
    minWave: 5,
    // shield: absorb points per unit; regen: points/s; radius: dome size around the group leader; duration: s.
    params: { shield: 70, regen: 10, radius: 8, duration: 25 },
  },
  decoy_feint: {
    kind: 'decoy_feint',
    name: 'Decoy Feint',
    description: 'A burst of skitters rushes one entrance ahead of the wave to pull attention from the real push.',
    cost: 6,
    minWave: 3,
    // count: skitters spawned at `entrance`; interval: s between them; lead: s before StratagemUse.time's main force.
    params: { count: 8, interval: 0.35, lead: 6 },
  },
  emp_storm: {
    kind: 'emp_storm',
    name: 'EMP Storm',
    description: 'After a visible build-up, every tower inside the storm cell is jammed for several seconds.',
    cost: 16,
    minWave: 9,
    // warning: telegraph seconds before it lands.
    params: { radius: 12, duration: 4, warning: 2.5 },
  },
  spore_fog: {
    kind: 'spore_fog',
    name: 'Spore Fog',
    description: 'A fog patch settles over part of the map; towers inside it see less far until it clears.',
    cost: 10,
    minWave: 6,
    // rangeMult: tower range multiplier for towers standing in the fog.
    params: { radius: 14, duration: 20, rangeMult: 0.65 },
  },
  burrow_strike: {
    kind: 'burrow_strike',
    name: 'Burrow Strike',
    description: 'Burrowers bypass the whole maze and erupt beside the Hearth.',
    cost: 14,
    minWave: 12,
    // count: burrowers; surfaceCells: max distance (cells) from the Hearth they surface at; warning: rumble telegraph s.
    params: { count: 2, surfaceCells: 3, warning: 3 },
  },
  air_raid: {
    kind: 'air_raid',
    name: 'Air Raid',
    description: 'A flight of wisps — later with a manta — dives along an air lane.',
    cost: 12,
    minWave: 6,
    // wisps: count; mantas: added from mantaMinWave (20-scale) onward; interval: s between spawns.
    params: { wisps: 5, mantas: 1, mantaMinWave: 12, interval: 0.6 },
  },
  blitz: {
    kind: 'blitz',
    name: 'Blitz',
    description: 'One group surges forward at a sprint for a few seconds.',
    cost: 8,
    minWave: 4,
    params: { speedMult: 1.5, duration: 8 },
  },
  relay_runners: {
    kind: 'relay_runners',
    name: 'Relay Runners',
    description: 'Darts held in reserve are released the moment cores lie loose on the path.',
    cost: 9,
    minWave: 5,
    // count: darts; looseCores: loose-core count that triggers release; delay: s after trigger;
    // timeout: released anyway this many seconds after StratagemUse.time.
    params: { count: 3, looseCores: 1, delay: 1.5, timeout: 30 },
  },
  tower_hex: {
    kind: 'tower_hex',
    name: 'Tower Hex',
    description: 'The Chorus singles out one tower and silences it.',
    cost: 7,
    minWave: 7,
    params: { duration: 6, warning: 1.5 },
  },
  enrage: {
    kind: 'enrage',
    name: 'Enrage',
    description: 'When the wave is nearly dead, the survivors stop pacing themselves and run.',
    cost: 8,
    minWave: 8,
    // threshold: fraction of the wave still alive at which it triggers; speedMult lasts until death.
    params: { threshold: 0.25, speedMult: 1.35 },
  },
};
