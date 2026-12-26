/** Public surface of the render module. */
export { createEngine, DEFAULT_ENV } from './Engine';
export type { EngineOptions, RenderEngine } from './Engine';
export { RtsCameraRig } from './CameraRig';
export type { CameraRigOptions, CameraRigState } from './CameraRig';
export { QUALITY_TIERS } from './quality';
export type { QualityTier } from './quality';
export { SKY_LOOKS, sunElevationFromTime } from './atmosphere';
export type { AtmoFrame, SkyLook } from './atmosphere';
export type { DebugView, TonemapMode } from './PostPipeline';
export type { FrameStats } from './Stats';
export { renderScaleNow } from './governor';
export { describeDevice, deviceText } from './device';
export { ENGINE_UNIFORMS, GLSL_EVG_DECL, GLSL_EV_COMMON, installShaderGlobals } from './globals';
export { compileForScene } from './warm';
export { castWithLod, KEEP_GROUP, lodView, requestLods, viewDistance, LodSet } from './lod';
export type { LodOptions } from './lod';
