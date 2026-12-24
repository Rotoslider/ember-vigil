/**
 * EMBER VIGIL — tower table (11 towers × 3 marks). Pure data.
 *
 * Reading a level row
 *   cost         flux to BUILD (Mk I) or to UPGRADE to that mark (not cumulative — see towerTotalCost()).
 *   damage       per hit; per SECOND for continuous attacks (cone / beam / drones); per pulse for quake.
 *   fireInterval seconds between shots; 0 = continuous (or passive aura).
 *   range        metres. For auras (stasis, beacon) and quake it is the effect radius; for the drone
 *                bay it is the leash radius drones operate in.
 *
 * `params` vocabulary (every number the sim needs beyond the common fields)
 *   sentry    projectileSpeed (m/s, tracer travel; damage is applied on arrival), barrels (2 / 4, view only)
 *   scorch    coneDeg (full cone angle), burnDps + burnTime (thermal DoT applied to everything the cone
 *             touches; refreshes, never stacks — the strongest burn wins)
 *   lance     rampMax (damage multiplier reached after rampTime seconds on the SAME target; linear from
 *             ×1; resets when the target changes or the beam breaks)
 *   stasis    slowPct (0–1 speed reduction inside the aura; slows never stack, strongest wins),
 *             bossSlowMult (bosses only suffer slowPct × this)
 *   rail      pierce (max enemies hit along the line, full damage each), armorPierce (0–1 fraction of
 *             target armor ignored)
 *   quake     stagger (seconds each ground unit hit is stopped), burrowedMult (damage multiplier vs
 *             burrowed units — Quake is the only tower that can hit them)
 *   mortar    shellSpeed (horizontal m/s; flight time = distance / shellSpeed), edgeFalloff (damage
 *             fraction at the rim of `splash`, linear from 1 at the centre)
 *   javelin   salvo (missiles per volley, each locks a different target when possible), lockTime (s to
 *             acquire before a volley), missileSpeed (m/s), hitsGround (0/1 — Mk III may engage ground),
 *             groundDamageMult (damage multiplier vs ground targets when hitsGround = 1)
 *   arc       maxCharges (stored discharges), chargeTime (s to bank one charge, always charging),
 *             chains (extra jumps after the primary), chainRange (m between jumps), falloff (damage
 *             multiplier per jump), shockTime (stun seconds on the primary target).
 *             fireInterval is the minimum gap between discharges while charges remain.
 *   beacon    markPct (enemies in range take +X damage), bountyPct (+X bounty for kills in range),
 *             rangeBuffPct (+X range for towers within buffRadius metres), buffRadius. Also reveals
 *             cloaked units inside `range`. Beacon effects never stack — strongest wins.
 *   dronebay  drones (count), droneSpeed (m/s), droneDps (per drone; equals `damage`),
 *             droneRange (m a drone must close to before firing), towSpeedMult (core return speed
 *             multiplier while a drone tows it)
 */
import type { TowerDef, TowerKind, TowerLevelStats } from '../core/types';

type P = Record<string, number>;

/** Compact row builder: cost, damage, fireInterval, range, buildTime, params, optional extras. */
function lv(
  cost: number,
  damage: number,
  fireInterval: number,
  range: number,
  buildTime: number,
  params: P,
  extra: Pick<TowerLevelStats, 'minRange' | 'splash'> = {},
): TowerLevelStats {
  return { cost, damage, fireInterval, range, buildTime, ...extra, params };
}

export const TOWERS: Record<TowerKind, TowerDef> = {
  sentry: {
    kind: 'sentry',
    name: 'Sentry',
    role: 'Cheap rapid-fire all-rounder',
    description:
      'Twin autocannon that tracks anything on the ground or in the air. Low damage per round means armor plates shrug it off.',
    attack: 'bullet',
    damageType: 'kinetic',
    targets: { ground: true, air: true },
    color: '#35e0ff',
    model: 'tower_sentry',
    turnRate: 7,
    levels: [
      lv(100, 8, 0.25, 16, 2, { projectileSpeed: 150, barrels: 2 }),
      lv(120, 14, 0.2, 18, 3, { projectileSpeed: 160, barrels: 2 }),
      lv(290, 17, 0.1, 20, 4, { projectileSpeed: 170, barrels: 4 }),
    ],
  },
  scorch: {
    kind: 'scorch',
    name: 'Scorch',
    role: 'Short-range crowd burner',
    description:
      'Plasma thrower that bathes a cone of ground in fire and leaves everything it touches burning. Ignores armor; cannot reach the sky.',
    attack: 'cone',
    damageType: 'thermal',
    targets: { ground: true, air: false },
    color: '#ff7a1a',
    model: 'tower_scorch',
    turnRate: 3.5,
    levels: [
      lv(150, 27, 0, 11, 2.5, { coneDeg: 50, burnDps: 8, burnTime: 3 }),
      lv(180, 52, 0, 12.5, 3.5, { coneDeg: 55, burnDps: 15, burnTime: 3.5 }),
      lv(340, 100, 0, 14, 5, { coneDeg: 60, burnDps: 28, burnTime: 4 }),
    ],
  },
  lance: {
    kind: 'lance',
    name: 'Lance',
    role: 'Sustained single-target beam that ramps up',
    description:
      'A focusing spire whose beam grows hotter the longer it holds one target. Melts heavy hulls; wasted on swarms and blunted by shields.',
    attack: 'beam',
    damageType: 'energy',
    targets: { ground: true, air: true },
    color: '#ff2d6f',
    model: 'tower_lance',
    turnRate: 4,
    levels: [
      lv(220, 28, 0, 18, 3, { rampMax: 2.5, rampTime: 4 }),
      lv(260, 52, 0, 20, 4, { rampMax: 2.75, rampTime: 3.5 }),
      lv(500, 96, 0, 22, 5.5, { rampMax: 3, rampTime: 3 }),
    ],
  },
  stasis: {
    kind: 'stasis',
    name: 'Stasis',
    role: 'Slows everything in its radius',
    description:
      'Projects a stasis field that drags on every Chorus unit inside it, walking or flying. Deals no damage — it buys time for the towers that do.',
    attack: 'aura',
    damageType: null,
    targets: { ground: true, air: true },
    color: '#7a6bff',
    model: 'tower_stasis',
    turnRate: 0,
    levels: [
      lv(140, 0, 0, 12, 2.5, { slowPct: 0.35, bossSlowMult: 0.5 }),
      lv(190, 0, 0, 14, 3.5, { slowPct: 0.46, bossSlowMult: 0.5 }),
      lv(360, 0, 0, 16, 5, { slowPct: 0.58, bossSlowMult: 0.5 }),
    ],
  },
  rail: {
    kind: 'rail',
    name: 'Rail',
    role: 'Long-range armor-piercing line shot',
    description:
      'Hurls a slug through everything standing in a line. Slow to cycle and slow to turn, but armor barely notices it was there.',
    attack: 'pierce',
    damageType: 'kinetic',
    targets: { ground: true, air: true },
    color: '#2f8dff',
    model: 'tower_rail',
    turnRate: 1.8,
    levels: [
      lv(300, 160, 3.0, 24, 3.5, { pierce: 3, armorPierce: 0.5 }),
      lv(360, 320, 2.7, 26, 4.5, { pierce: 5, armorPierce: 0.75 }),
      lv(770, 640, 2.4, 28, 6, { pierce: 8, armorPierce: 1 }),
    ],
  },
  quake: {
    kind: 'quake',
    name: 'Quake',
    role: 'Ground pulse around itself; hits burrowed units',
    description:
      'A pile-driver that slams the deck, staggering every ground unit around it. The only tower that can reach a burrowed enemy.',
    attack: 'pulse',
    damageType: 'seismic',
    targets: { ground: true, air: false },
    color: '#ffb300',
    model: 'tower_quake',
    turnRate: 0,
    levels: [
      lv(240, 48, 2.0, 10, 3.5, { stagger: 0.35, burrowedMult: 1.5 }),
      lv(290, 92, 1.8, 11.5, 4.5, { stagger: 0.45, burrowedMult: 1.5 }),
      lv(540, 172, 1.6, 13, 6, { stagger: 0.6, burrowedMult: 1.5 }),
    ],
  },
  mortar: {
    kind: 'mortar',
    name: 'Mortar',
    role: 'Very long range arcing splash with a minimum range',
    description:
      'Lobs plasma shells across the map onto clustered ground units. Cannot hit what is right next to it, and shells take time to land.',
    attack: 'lob',
    damageType: 'explosive',
    targets: { ground: true, air: false },
    color: '#2fe6a8',
    model: 'tower_mortar',
    turnRate: 1.5,
    levels: [
      lv(320, 115, 3.5, 36, 4, { shellSpeed: 24, edgeFalloff: 0.5 }, { minRange: 10, splash: 5 }),
      lv(380, 210, 3.2, 40, 5, { shellSpeed: 26, edgeFalloff: 0.5 }, { minRange: 10, splash: 6 }),
      lv(720, 400, 2.8, 45, 6.5, { shellSpeed: 28, edgeFalloff: 0.5 }, { minRange: 11, splash: 7.5 }),
    ],
  },
  javelin: {
    kind: 'javelin',
    name: 'Javelin',
    role: 'Anti-air missile battery',
    description:
      'Locks several flyers at once and looses a volley of homing missiles. Air only until Mk III, which can also engage ground targets at reduced yield.',
    attack: 'missile',
    damageType: 'explosive',
    targets: { ground: false, air: true },
    color: '#ffe23d',
    model: 'tower_javelin',
    turnRate: 3,
    levels: [
      lv(200, 60, 2.0, 24, 3, { salvo: 2, lockTime: 0.4, missileSpeed: 32, hitsGround: 0, groundDamageMult: 0 }, { splash: 2.5 }),
      lv(240, 85, 1.9, 26, 4, { salvo: 3, lockTime: 0.35, missileSpeed: 36, hitsGround: 0, groundDamageMult: 0 }, { splash: 3 }),
      lv(450, 115, 1.7, 28, 5.5, { salvo: 4, lockTime: 0.3, missileSpeed: 40, hitsGround: 1, groundDamageMult: 0.6 }, { splash: 3.5 }),
    ],
  },
  arc: {
    kind: 'arc',
    name: 'Arc',
    role: 'Banks charges while idle, then chains lightning; shreds shields',
    description:
      'A coil that stores charge between fights and dumps it as chain lightning. Devastating opening burst, double damage to shields, modest once drained.',
    attack: 'chain',
    damageType: 'electric',
    targets: { ground: true, air: true },
    color: '#c8f6ff',
    model: 'tower_arc',
    turnRate: 0,
    levels: [
      lv(260, 60, 0.35, 15, 3.5, { maxCharges: 4, chargeTime: 1.5, chains: 3, chainRange: 7, falloff: 0.75, shockTime: 0.15 }),
      lv(310, 105, 0.3, 16.5, 4.5, { maxCharges: 6, chargeTime: 1.35, chains: 4, chainRange: 8, falloff: 0.78, shockTime: 0.2 }),
      lv(580, 190, 0.25, 18, 6, { maxCharges: 8, chargeTime: 1.2, chains: 6, chainRange: 9, falloff: 0.8, shockTime: 0.25 }),
    ],
  },
  beacon: {
    kind: 'beacon',
    name: 'Beacon',
    role: 'Support: reveals, marks, raises bounty, extends neighbours',
    description:
      'A comms mast that strips cloaks, paints targets so they take more damage, pays extra for kills in its light and lends range to towers beside it.',
    attack: 'support',
    damageType: null,
    targets: { ground: true, air: true },
    color: '#ffd98a',
    model: 'tower_beacon',
    turnRate: 0,
    levels: [
      lv(180, 0, 0, 14, 3, { markPct: 0.15, bountyPct: 0.1, rangeBuffPct: 0.08, buffRadius: 6.5 }),
      lv(220, 0, 0, 17, 4, { markPct: 0.22, bountyPct: 0.15, rangeBuffPct: 0.12, buffRadius: 6.5 }),
      lv(400, 0, 0, 20, 5.5, { markPct: 0.3, bountyPct: 0.2, rangeBuffPct: 0.16, buffRadius: 6.5 }),
    ],
  },
  dronebay: {
    kind: 'dronebay',
    name: 'Drone Bay',
    role: 'Autonomous drones that hunt carriers and tow loose cores home',
    description:
      'Launches Warden drones that chase down core carriers anywhere in their leash and tow dropped Embers home far faster than they drift.',
    attack: 'drones',
    damageType: 'energy',
    targets: { ground: true, air: true },
    color: '#5dff6a',
    model: 'tower_dronebay',
    turnRate: 0,
    levels: [
      lv(340, 20, 0, 26, 4, { drones: 2, droneSpeed: 14, droneDps: 20, droneRange: 5, towSpeedMult: 2 }),
      lv(440, 32, 0, 30, 5, { drones: 3, droneSpeed: 16, droneDps: 32, droneRange: 5, towSpeedMult: 2.5 }),
      lv(910, 52, 0, 34, 6.5, { drones: 4, droneSpeed: 18, droneDps: 52, droneRange: 5, towSpeedMult: 3 }),
    ],
  },
};

/** Tower level index (0 = Mk I). */
export type TowerLevel = 0 | 1 | 2;

/** Read a kind-specific param with a fallback (params are always present in this table). */
export function towerParam(kind: TowerKind, level: number, key: string, fallback = 0): number {
  return TOWERS[kind].levels[level as TowerLevel]?.params?.[key] ?? fallback;
}

/** Cumulative flux spent to own a tower at `level` (0-based). */
export function towerTotalCost(kind: TowerKind, level: number): number {
  let sum = 0;
  for (let i = 0; i <= level && i < 3; i++) sum += TOWERS[kind].levels[i].cost;
  return sum;
}

/** Whether this tower at this mark may engage ground / air targets (handles Javelin Mk III). */
export function towerCanTarget(kind: TowerKind, level: number, flying: boolean): boolean {
  const def = TOWERS[kind];
  if (flying) return def.targets.air;
  return def.targets.ground || towerParam(kind, level, 'hitsGround') > 0;
}
