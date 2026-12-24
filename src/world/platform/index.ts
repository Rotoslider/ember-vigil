/** Colony platform (the playfield) — public surface. See README.md. */
export { buildPlatform } from './platform';
export type { PlatformFootprint, PlatformHandle, PlatformOptions, PlatformPortal, PlatformStats } from './types';
export { PlatformGrid, PAD_HEIGHT, SIDE_DX, SIDE_DZ, RAMP_ORDER, ROUTE_IN, ROUTE_NONE, ROUTE_OUT } from './grid';
export type { PickResult } from './grid';
export { KIT_GLB_NAMES, KIT_PIECE_NAMES } from './kit';
export { EDGE_OVERHANG, SKIRT_H } from './procEdge';
