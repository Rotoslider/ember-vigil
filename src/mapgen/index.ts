/** Map generation: procedural generator, analysis, validation/repair and ATLAS (LLM) authoring. */
export * from './analysis';
export { ARCHETYPES, ARCHETYPE_INFO, type Archetype, type ExitMode } from './archetypes';
export { ELEVATION_STYLES, type ElevationStyle } from './elevation';
export { validateMap, mapLimits, SKY_PRESETS, WEATHER_KINDS, type MapLimits, type MapStats, type ValidationResult } from './validate';
export { repairMap } from './repair';
export {
  generateMap, generateMapTraced, emergencyMap, qualityIssues, DEFAULT_PARAMS, MAP_SIZES, MAP_SIZE_NAMES,
  type GenerateMapOptions, type GenerationTrace, type GenParams, type MapSize,
} from './procedural';
export { generateMapName, generateMapLore, sanitiseMapName, surveyNarration } from './names';
export { moodFor, moodNames, BIOME_SKIES, BIOME_WEATHER } from './env';
export { atlasGenerateMap, atlasDesignMap, looseJson, readWish, type AtlasResult, type AtlasSource, type WishHints } from './atlas';
export { groundEffects, groundFacts, rateGround, USUAL_HULL, type GroundFacts, type GroundLabel, type GroundRating } from './rating';
