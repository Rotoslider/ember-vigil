/** View-side state of one enemy: interpolated transform, gait, springs, secondary motion and FX channels. */
import type { EnemyState } from '../../sim';
import type { EnemyKind } from '../../core/types';
import { ENEMIES } from '../../data';
import type { Rig } from './rig';
import { TUNING, type Tuning } from './tuning';

export const LIFE = { ALIVE: 0, DYING: 1, EXITING: 2 } as const;

/** Floats per leg: planted xyz, swing start xyz, swinging flag, touchdown counter. */
export const LEG = 8;
/** Trail samples kept for worm bodies (x, y, z each). */
export const TRAIL_N = 80;
export const TRAIL_STEP = 0.2;

let seedCounter = 1;
function rand(): number {
  // view-only randomness; a Weyl sequence keeps neighbours well spread
  seedCounter = (seedCounter + 0.61803398875) % 1;
  return seedCounter;
}

export class Unit {
  readonly id: number;
  readonly kind: EnemyKind;
  readonly rig: Rig;
  readonly tune: Tuning;
  readonly fly: boolean;
  readonly hover: boolean;
  readonly worm: boolean;
  readonly boss: boolean;
  readonly seed: number;
  readonly radius: number;
  readonly elite: boolean;
  /** Instance slot inside the kind's batch (stable for the unit's whole life). */
  slot = -1;
  /** Sim object of the last tick it was seen in (null once it left the sim). */
  sim: EnemyState | null;
  stamp = 0;

  life: number = LIFE.ALIVE;
  lifeT = 0;
  spawnT = 0;
  spawnDur: number;

  /** Render position (ground contact or flight position) and motion. */
  x: number; y: number; z: number;
  vx = 0; vz = 0; vy = 0; speed = 0;
  yaw: number; yawRate = 0;
  baseScale: number;
  scale = 1;

  phase: number;
  readonly legs: Float64Array;
  flapPhase: number;
  spin: number;
  clock: number;

  // springs (value, velocity)
  bobY = 0; bobV = 0;
  leanX = 0; leanVX = 0;
  leanZ = 0; leanVZ = 0;
  slopeX = 0;
  headYaw = 0;
  bodyPitch = 0;
  bodyRoll = 0;

  burrowK = 0; grabK = 0; carryK = 0; shockK = 0;
  /** Distance travelled (drives worm waves). */
  dist = 0;
  readonly tailYaw: Float64Array;
  readonly trail: Float64Array | null;

  // death tumble
  dvx = 0; dvy = 0; dvz = 0;
  tumbleX = 0; tumbleZ = 0; tumbleVX = 0; tumbleVZ = 0;
  dropY = 0;
  landed = false;
  deathDur = 1;

  // FX channels
  flash = 0;
  shieldHit = 0;
  tint = 0;
  tintAmount = 0;
  cloak = 0;
  dissolve = 0;
  glow = 1;
  eyeGlow = 1;
  eyeTint = 0;
  hidden = false;

  // health bar
  hpLag = 1;
  barAlpha = 0;
  /** How much room the bar has on the screen, see Overlays.declutter. */
  barRoom = 0;
  barHold = 0;

  /** World matrices of every rig node (column major, 16 floats each), refreshed by the animator. */
  readonly world: Float32Array;

  constructor(e: EnemyState, rig: Rig, spawning: boolean) {
    this.id = e.id;
    this.kind = e.kind;
    this.rig = rig;
    this.tune = TUNING[e.kind];
    const def = ENEMIES[e.kind];
    this.fly = def.locomotion === 'fly';
    this.hover = def.locomotion === 'hover';
    this.worm = def.locomotion === 'burrow';
    this.boss = def.size === 'boss';
    this.radius = e.radius;
    this.elite = e.elite;
    this.sim = e;
    this.seed = rand();
    this.x = e.x; this.y = e.y; this.z = e.z;
    this.yaw = e.heading;
    this.baseScale = def.radius > 0 ? e.radius / def.radius : 1;
    this.spawnDur = this.boss ? 2.4 : def.size === 'huge' ? 1.3 : 0.65;
    this.spawnT = spawning ? 0 : this.spawnDur;
    this.phase = this.seed;
    this.flapPhase = this.seed * Math.PI * 2;
    this.clock = this.seed * 40;
    this.spin = this.seed * Math.PI * 2;
    this.legs = new Float64Array(rig.legs.length * LEG);
    this.tailYaw = new Float64Array(rig.nodes.length).fill(e.heading);
    this.trail = this.worm ? new Float64Array(TRAIL_N * 3) : null;
    this.burrowK = e.burrowed ? 1 : 0;
    this.carryK = e.carrying > 0 ? 1 : 0;
    this.cloak = e.cloaked ? 1 : 0;
    this.hpLag = e.maxHp > 0 ? e.hp / e.maxHp : 1;
    this.world = new Float32Array(rig.nodes.length * 16);
    this.settle();
  }

  /** Put every foot on its rest spot and straighten the trail (spawn, teleport). */
  settle(): void {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), k = this.baseScale;
    const L = this.rig.legs;
    for (let i = 0; i < L.length; i++) {
      const o = i * LEG;
      const lx = L[i].footX * k, lz = L[i].footZ * k;
      this.legs[o] = this.legs[o + 3] = this.x + lx * c + lz * s;
      this.legs[o + 1] = this.legs[o + 4] = this.y;
      this.legs[o + 2] = this.legs[o + 5] = this.z - lx * s + lz * c;
      this.legs[o + 6] = 0;
      this.legs[o + 7] = -1e9;
    }
    if (this.trail) {
      for (let i = 0; i < TRAIL_N; i++) {
        this.trail[i * 3] = this.x - s * i * TRAIL_STEP;
        this.trail[i * 3 + 1] = this.y;
        this.trail[i * 3 + 2] = this.z - c * i * TRAIL_STEP;
      }
    }
    this.tailYaw.fill(this.yaw);
  }
}
