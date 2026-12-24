/** Composed world preview: /dev/world.html?biome=verdant&cam=gameplay|hero|top&power=1&grid=0 */
import { createHarness } from './harness';
import { sampleMapForBiome } from './sampleMaps';
import { buildWorld } from '../world';
import type { BiomeId } from '../core/types';
import { CELL } from '../core/types';

const h = await createHarness();
const biome = (h.params.get('biome') ?? 'verdant') as BiomeId;
const map = sampleMapForBiome(biome);
let vfx: import('../core/engine').VfxApi | undefined;
try {
  const mod = await import('../vfx');
  vfx = mod.createVfx(h.engine);
  h.engine.onUpdate((dt) => vfx!.update(dt));
} catch (e) {
  console.warn('vfx unavailable', e);
}
const world = await buildWorld(map, { engine: h.engine, assets: h.assets, materials: h.materials, vfx, quality: 'ultra' });
h.engine.onUpdate((dt, t) => world.update(dt, t));
const cx = (map.width * CELL) / 2, cz = (map.height * CELL) / 2;
h.engine.cameraRig.setBounds(0, 0, map.width * CELL, map.height * CELL);
const cam = h.params.get('cam') ?? 'gameplay';
if (cam === 'hero') h.engine.cameraRig.focus({ x: world.anchors.hearth.x, y: 2, z: world.anchors.hearth.z }, { distance: 42, yawDeg: 40, pitchDeg: 22, immediate: true });
else if (cam === 'top') h.engine.cameraRig.focus({ x: cx, y: 0, z: cz }, { distance: 150, yawDeg: 0, pitchDeg: 85, immediate: true });
else h.engine.cameraRig.focus({ x: cx, y: 0, z: cz }, { distance: Number(h.params.get('dist') ?? 105), yawDeg: Number(h.params.get('yaw') ?? 30), pitchDeg: 52, immediate: true });
world.setPower(Number(h.params.get('power') ?? 1));
if (h.params.get('grid') === '1') world.showBuildGrid(true);
(window.__dev as Record<string, unknown>).world = world;
(window.__dev as Record<string, unknown>).vfx = vfx;
h.ready();
