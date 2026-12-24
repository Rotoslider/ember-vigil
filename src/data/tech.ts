/**
 * EMBER VIGIL — Insight tech tree: 20 small permanent perks, 5 per branch.
 *
 * Shape of every branch:  T1 (3) → T2a (5), T2b (5) → T3 (8, needs T2a) → capstone (12, needs T2b + T3)
 * so a branch costs 33 Insight and the whole tree 132. A gold Warden campaign pays ~74 (see
 * missionInsightBase / insightReward in economy.ts); the rest comes from replays, higher
 * difficulties and skirmish.
 *
 * Perks are deliberately small (5–20%): they reward investment without replacing play.
 * Effects use the vocabulary in effects.ts only.
 */
import type { TechDef } from '../core/types';
import { fx } from './effects';

export const TECH: TechDef[] = [
  // ───────────────────────────── ordnance: damage
  {
    id: 'ord_tungsten_cores',
    name: 'Tungsten Cores',
    description: 'Denser slugs. Kinetic damage +8%.',
    cost: 3,
    branch: 'ordnance',
    effects: fx({ damageMult_kinetic: 1.08 }),
  },
  {
    id: 'ord_plasma_tuning',
    name: 'Plasma Tuning',
    description: 'Hotter mix, tighter focus. Thermal and energy damage +8%.',
    cost: 5,
    requires: ['ord_tungsten_cores'],
    branch: 'ordnance',
    effects: fx({ damageMult_thermal: 1.08, damageMult_energy: 1.08 }),
  },
  {
    id: 'ord_shaped_charges',
    name: 'Shaped Charges',
    description: 'Directed blast and tuned pile-drivers. Explosive and seismic damage +10%.',
    cost: 5,
    requires: ['ord_tungsten_cores'],
    branch: 'ordnance',
    effects: fx({ damageMult_explosive: 1.1, damageMult_seismic: 1.1 }),
  },
  {
    id: 'ord_capacitor_lattice',
    name: 'Capacitor Lattice',
    description: 'Better storage everywhere. Electric damage +10% and all towers fire 4% faster.',
    cost: 8,
    requires: ['ord_plasma_tuning'],
    branch: 'ordnance',
    effects: fx({ damageMult_electric: 1.1, towerFireRateMult: 1.04 }),
  },
  {
    id: 'ord_kill_solution',
    name: 'Kill Solution',
    description: 'Shared fire control. All tower damage +6% and range +4%.',
    cost: 12,
    requires: ['ord_shaped_charges', 'ord_capacitor_lattice'],
    branch: 'ordnance',
    effects: fx({ towerDamageMult: 1.06, towerRangeMult: 1.04 }),
  },

  // ───────────────────────────── engineering: cost and construction
  {
    id: 'eng_prefab_mounts',
    name: 'Prefab Mounts',
    description: 'ROOK pre-stages the hardware. Build and upgrade time −20%.',
    cost: 3,
    branch: 'engineering',
    effects: fx({ buildTimeMult: 0.8 }),
  },
  {
    id: 'eng_salvage_rights',
    name: 'Salvage Rights',
    description: 'Nothing goes to waste. Sell refund +10 points (75% → 85%).',
    cost: 5,
    requires: ['eng_prefab_mounts'],
    branch: 'engineering',
    effects: fx({ sellRefundAdd: 0.1 }),
  },
  {
    id: 'eng_sentry_doctrine',
    name: 'Sentry Doctrine',
    description: 'The workhorse, refined. Sentries cost 10% less and deal 5% more damage.',
    cost: 5,
    requires: ['eng_prefab_mounts'],
    branch: 'engineering',
    effects: fx({ towerCostMult_sentry: 0.9, towerDamageMult_sentry: 1.05 }),
  },
  {
    id: 'eng_support_foundry',
    name: 'Support Foundry',
    description: 'Cheaper eyes and wings. Beacons, Stasis emitters and Drone Bays cost 12% less.',
    cost: 8,
    requires: ['eng_salvage_rights'],
    branch: 'engineering',
    effects: fx({ towerCostMult_beacon: 0.88, towerCostMult_stasis: 0.88, towerCostMult_dronebay: 0.88 }),
  },
  {
    id: 'eng_lean_logistics',
    name: 'Lean Logistics',
    description: 'Every invoice trimmed. All towers and upgrades cost 5% less.',
    cost: 12,
    requires: ['eng_sentry_doctrine', 'eng_support_foundry'],
    branch: 'engineering',
    effects: fx({ towerCostMult: 0.95 }),
  },

  // ───────────────────────────── hearth: cores and flux
  {
    id: 'hrt_ember_tithe',
    name: 'Ember Tithe',
    description: 'A little banked heat. +50 starting flux.',
    cost: 3,
    branch: 'hearth',
    effects: fx({ startFluxAdd: 50 }),
  },
  {
    id: 'hrt_compound_yield',
    name: 'Compound Yield',
    description: 'The lattice pays better for patience. Interest +15%.',
    cost: 5,
    requires: ['hrt_ember_tithe'],
    branch: 'hearth',
    effects: fx({ interestMult: 1.15 }),
  },
  {
    id: 'hrt_homing_lattice',
    name: 'Homing Lattice',
    description: 'Guide rails in the deck. Loose cores float home 20% faster.',
    cost: 5,
    requires: ['hrt_ember_tithe'],
    branch: 'hearth',
    effects: fx({ coreReturnSpeedMult: 1.2 }),
  },
  {
    id: 'hrt_bounty_ledger',
    name: 'Bounty Ledger',
    description: 'Every kill accounted for. Bounty +5%, wave-clear and early-call bonuses +15%.',
    cost: 8,
    requires: ['hrt_compound_yield'],
    branch: 'hearth',
    effects: fx({ bountyMult: 1.05, waveBonusMult: 1.15 }),
  },
  {
    id: 'hrt_spare_ember',
    name: 'Spare Ember',
    description: 'The Hearth is trusted with one more Ember core on every world.',
    cost: 12,
    requires: ['hrt_homing_lattice', 'hrt_bounty_ledger'],
    branch: 'hearth',
    effects: fx({ coreCountAdd: 1 }),
  },

  // ───────────────────────────── command: abilities and tempo
  {
    id: 'cmd_quick_uplink',
    name: 'Quick Uplink',
    description: 'Shorter handshake with orbit. Ability cooldowns −10%.',
    cost: 3,
    branch: 'command',
    effects: fx({ abilityCooldownMult: 0.9 }),
  },
  {
    id: 'cmd_focused_strike',
    name: 'Focused Strike',
    description: 'More from every call. Ability damage and durations +15%.',
    cost: 5,
    requires: ['cmd_quick_uplink'],
    branch: 'command',
    effects: fx({ abilityPowerMult: 1.15 }),
  },
  {
    id: 'cmd_staging_time',
    name: 'Staging Time',
    description: 'VESTA buys you breathing room. The countdown between waves is 15% longer.',
    cost: 5,
    requires: ['cmd_quick_uplink'],
    branch: 'command',
    effects: fx({ interWaveTimeMult: 1.15 }),
  },
  {
    id: 'cmd_signal_discipline',
    name: 'Signal Discipline',
    description: 'Less for the Chorus to overhear. Its stratagem budget is cut by 10%, and VESTA reads the next wave a little better.',
    cost: 8,
    requires: ['cmd_focused_strike'],
    branch: 'command',
    effects: fx({ stratagemBudgetMult: 0.9 }),
  },
  {
    id: 'cmd_wardens_authority',
    name: "Warden's Authority",
    description: 'Full command clearance. Ability cooldowns a further −12% and power +10%.',
    cost: 12,
    requires: ['cmd_staging_time', 'cmd_signal_discipline'],
    branch: 'command',
    effects: fx({ abilityCooldownMult: 0.88, abilityPowerMult: 1.1 }),
  },
];

export const TECH_BY_ID: Readonly<Record<string, TechDef>> = Object.fromEntries(TECH.map((t) => [t.id, t]));

export const TECH_BRANCHES = ['ordnance', 'engineering', 'hearth', 'command'] as const satisfies readonly TechDef['branch'][];

/** Can this perk be bought given what is owned and the Insight on hand? */
export function canBuyTech(id: string, owned: readonly string[], insight: number): boolean {
  const def = TECH_BY_ID[id];
  if (!def || owned.includes(id) || insight < def.cost) return false;
  return (def.requires ?? []).every((r) => owned.includes(r));
}

/** Effect records of the owned perk ids, ready for resolveEffects(). */
export function techEffects(owned: readonly string[]): Record<string, number>[] {
  const out: Record<string, number>[] = [];
  for (const id of owned) {
    const t = TECH_BY_ID[id];
    if (t) out.push(t.effects);
  }
  return out;
}
