/**
 * EMBER VIGIL — skirmish/campaign mutators. Effects use the vocabulary in effects.ts only.
 * scoreMult > 1 = harder than baseline, < 1 = easier. Multipliers of all active mutators multiply.
 *
 * Prices follow what each one cost the competent bot on Veteran (docs/SKIRMISH.md, section 4; cores kept with
 * none: 55%): Tower Tax 17% and half the games lost, Undying Chorus 35%, Fog of War 42% are the hard ones;
 * Crescendo (64%) and Skeleton Crew (55%) cost the bot nothing, because their own bonus pays for them.
 */
import type { MutatorDef } from '../core/types';
import { fx } from './effects';

export const MUTATORS: MutatorDef[] = [
  {
    id: 'fog_of_war',
    name: 'Fog of War',
    description: 'You only see the Chorus inside tower range, and VESTA cannot preview the next wave. Beacons become eyes.',
    scoreMult: 1.35,
    effects: fx({ fogOfWar: 1 }),
  },
  {
    id: 'iron_chorus',
    name: 'Iron Chorus',
    description: 'Every unit grows +4 armor and 25% thicker shields. Small-calibre fire stops mattering.',
    scoreMult: 1.3,
    effects: fx({ enemyArmorAdd: 4, enemyShieldMult: 1.25 }),
  },
  {
    id: 'glass_embers',
    name: 'Glass Embers',
    description: 'The Hearth holds a single Ember core. Lose it and the vigil ends.',
    scoreMult: 1.5,
    effects: fx({ coreCountSet: 1 }),
  },
  {
    id: 'rich_veins',
    name: 'Rich Veins',
    description: '+200 starting flux, +35% bounty and +25% interest — but the rich seam draws a hardier brood (+15% hull).',
    scoreMult: 0.8,
    effects: fx({ startFluxAdd: 200, bountyMult: 1.35, interestMult: 1.25, enemyHpMult: 1.15 }),
  },
  {
    id: 'no_refunds',
    name: 'No Refunds',
    description: 'Towers cannot be sold. Every placement is permanent.',
    scoreMult: 1.15,
    effects: fx({ noSell: 1 }),
  },
  {
    id: 'swift_tide',
    name: 'Swift Tide',
    description: 'The Chorus moves 25% faster and the lull between waves is 40% shorter.',
    scoreMult: 1.3,
    effects: fx({ enemySpeedMult: 1.25, interWaveTimeMult: 0.6 }),
  },
  {
    id: 'night_raid',
    name: 'Night Raid',
    description: 'The battle is fought in darkness: towers lose 15% range and the Chorus has half again as many stratagems to spend.',
    scoreMult: 1.25,
    effects: fx({ night: 1, towerRangeMult: 0.85, stratagemBudgetMult: 1.5 }),
  },
  {
    id: 'tower_tax',
    name: 'Tower Tax',
    description: 'Every tower already standing makes the next build or upgrade 5% dearer. Fewer, better towers.',
    scoreMult: 1.6,
    effects: fx({ towerCostPerTower: 0.05 }),
  },
  {
    id: 'undying_chorus',
    name: 'Undying Chorus',
    description: 'Every unit knits itself back together at 1.5% of its hull per second. Burst it down or lose the work.',
    scoreMult: 1.4,
    effects: fx({ enemyRegenPct: 0.015 }),
  },
  {
    id: 'paragons',
    name: 'Paragons',
    description: 'Elite units are far more common (+20% chance per group). They pay well — if they die.',
    scoreMult: 1.2,
    effects: fx({ eliteChanceAdd: 0.2, bountyMult: 1.1 }),
  },
  {
    id: 'skeleton_crew',
    name: 'Skeleton Crew',
    description: 'Only twelve towers may stand at once, but each hits 25% harder.',
    scoreMult: 1.2,
    effects: fx({ towerLimit: 12, towerDamageMult: 1.25 }),
  },
  {
    id: 'crescendo',
    name: 'Crescendo',
    description: 'Every wave is 30% larger. Clearing one pays 25% more.',
    scoreMult: 1.2,
    effects: fx({ waveBudgetMult: 1.3, waveBonusMult: 1.25 }),
  },
  {
    id: 'static_skies',
    name: 'Static Skies',
    description: 'A charged atmosphere: electric damage +35%, energy damage −25%, and Warden abilities recharge 25% slower.',
    scoreMult: 1.1,
    effects: fx({ damageMult_electric: 1.35, damageMult_energy: 0.75, abilityCooldownMult: 1.25 }),
  },
  {
    id: 'heavy_embers',
    name: 'Heavy Embers',
    description: 'Dropped cores drift home at half speed. Every loose Ember is an invitation.',
    scoreMult: 1.2,
    effects: fx({ coreReturnSpeedMult: 0.5 }),
  },
];

export const MUTATORS_BY_ID: Readonly<Record<string, MutatorDef>> = Object.fromEntries(MUTATORS.map((m) => [m.id, m]));

/** Product of scoreMult over the given mutator ids (unknown ids are ignored). */
export function mutatorScoreMult(ids: readonly string[]): number {
  let mult = 1;
  for (const id of ids) mult *= MUTATORS_BY_ID[id]?.scoreMult ?? 1;
  return mult;
}

/** Effect records of the given mutator ids, ready for resolveEffects(). */
export function mutatorEffects(ids: readonly string[]): Record<string, number>[] {
  const out: Record<string, number>[] = [];
  for (const id of ids) {
    const m = MUTATORS_BY_ID[id];
    if (m) out.push(m.effects);
  }
  return out;
}
