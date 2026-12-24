/** EMBER VIGIL — wave directors: public surface of src/director. See README.md. */
export { planCost, groupCost } from './budget';
export { validateWavePlan } from './validate';
export type { ValidationResult } from './validate';
export { HeuristicDirector } from './heuristic';
export { ScriptedDirector, AdaptiveDirector, scaleScriptedPlan } from './scripted';
export { generateScriptedWaves } from './generate';
export type { GenerateOptions, Pace } from './generate';
export { describePlan, previewOf, totalEnemies } from './describe';
export type { PreviewEntry } from './describe';
export { analyzeDefense } from './analysis';
export type { DefenseProfile, Insight } from './analysis';
export { isFirstFlight, usableStratagems } from './sanitize';
export type { FlightWaveContext, SizedWaveContext } from './sanitize';
export { FIRST_FLIGHT_CAP, PLAN_LIMITS, maxWaveDuration, minInterval } from './limits';
export { TAUNTS, pickTaunt } from './taunts';
export type { TauntKey } from './taunts';
