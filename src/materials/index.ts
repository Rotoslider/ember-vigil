/** Public surface of the materials module. */
export { createMaterialLibrary, MaterialLibrary } from './MaterialLibrary';
export type { ApplyOptions, EvMaterialInfo, MaterialLibraryUniforms, ResolveOptions, SpaceOption } from './MaterialLibrary';
export { PALETTE, PALETTE_NAMES, FALLBACK_NAME } from './palette';
export type { DirtSpec, EdgeSpec, MatSpec, ProjectionSpace } from './palette';
export { TextureForge, TEXTURE_SET_IDS } from './gen/textureForge';
export type { TextureSet, TextureSetId } from './gen/textureForge';
export { attachObjectFx, buildFxDemo, createInstancedFx, materialTwin, packTint, shareGeometry, TINT, toFxMaterial } from './instancing';
export type { FxValues, InstancedFx, ObjectFx, TintName } from './instancing';
export { mergeComposites } from './composite';
export type { CompositePart, PartSpin } from './composite';
export { bakeVertexMasks } from './vertexMasks';
export type { VertexMaskOptions } from './vertexMasks';
export { createStudioEnvironment } from './studioEnv';
export type { StudioEnvOptions } from './studioEnv';
