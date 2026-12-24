/** Public surface of the VFX module. */
export { createVfx, VfxSystem } from './Vfx';
export type { VfxOptions, VfxLoopHandle, VfxSystemApi, VfxStats } from './Vfx';
export { FX_IDS, FX_LOOP_IDS, BEAM_IDS, DECAL_IDS, FX_RADIUS } from './library';
export type { FxId, BeamId, DecalId } from './library';
export { SPRITES } from './atlas';
export type { SpriteName, VfxTextures } from './atlas';
export type { EffectDef, EmitterDef } from './defs';
export type { ParticleTypeDef } from './particles';
