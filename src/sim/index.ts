/** EMBER VIGIL — deterministic headless simulation: public surface. See README.md. */
export { createSim } from './sim';
export type { Sim } from './sim';
export { TARGETING_MODES } from './towers';
export { RULES as SIM_RULES } from './rules';
export { hashData } from './ctx';
export type {
  SimOptions, SimState, SimEvent, SimEventType, SimEventOf, SimSnapshot, SimSummary, SimStats,
  EnemyState, EnemyMode, TowerState, TowerStatus, CoreState, CoreStatus, CoreCounts,
  ProjectileState, ProjectileKind, DroneState, DroneStatus, ZoneState, ZoneKind, AbilityState, WaveStatus,
  Outcome, HitRecord, JamSource, FluxReason, StratagemPhase, BuildCheck, BuildRefusal, TowerInfo, TowerNumbers, TowerPreview, SimWaveContext, WavePreviewEntry,
} from './types';
