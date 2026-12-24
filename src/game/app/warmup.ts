/**
 * Keeps shader compilation behind the curtain and rare.
 *
 * Every lit program is compiled for an exact number of point lights, and each world has its own number (gates,
 * lamps, glowing plants), so going from one map to the next used to recompile everything: over a minute on a busy
 * machine. Three measures: the light count is padded to a fixed step, programs outlive the world that first
 * needed them, and new ones compile in parallel before the first frame is drawn.
 */
import * as THREE from 'three';
import type { EngineApi } from '../../core/engine';
import { withTimeout } from './persist';

const LIGHT_STEP = 8;
const COMPILE_TIMEOUT_MS = 60_000;

export interface Warmup {
  /** Call when the world and everything in it is in the scene, before drawing it. */
  prepare(): Promise<void>;
}

export function createWarmup(engine: EngineApi): Warmup {
  const { renderer, scene, camera } = engine;
  const padding = new THREE.Group();
  padding.name = 'light-padding';
  padding.position.y = -1e4;
  scene.add(padding);
  const kept = new WeakSet<object>();
  // Programs also depend on the colour space of their target; the scene is drawn into a half-float one.
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });

  function padLights(): void {
    let n = 0;
    scene.traverseVisible((o) => { if ((o as THREE.PointLight).isPointLight && o.parent !== padding) n++; });
    // buildWorld already brings every world of a quality tier to the same count (WORLD_LIGHTS + the effect pool);
    // this only rounds up what the view systems add on top, so low and medium are not pushed to the high count.
    const want = Math.ceil(n / LIGHT_STEP) * LIGHT_STEP - n;
    while (padding.children.length < want) padding.add(new THREE.PointLight(0x000000, 0, 0.01));
    padding.children.forEach((l, i) => { l.visible = i < want; });
  }

  function keepPrograms(): void {
    // three deletes a program when its last material goes; one extra user keeps it for the next world
    for (const p of renderer.info.programs ?? []) {
      // hand-written shaders get a new identity with every material, so a kept copy would never be found again
      if (kept.has(p) || (p as unknown as { type?: string }).type?.endsWith('ShaderMaterial')) continue;
      kept.add(p);
      p.usedTimes++;
    }
  }

  return {
    async prepare() {
      padLights();
      try {
        const before = renderer.getRenderTarget();
        renderer.setRenderTarget(target);
        const compiling = renderer.compileAsync(scene, camera);
        renderer.setRenderTarget(before);
        await withTimeout(compiling.then(() => undefined), COMPILE_TIMEOUT_MS, undefined);
      } catch (e) {
        console.warn('[app] shaders will compile on first use', e);
      }
      keepPrograms();
    },
  };
}

/** Remember every geometry under `root` now; the returned function frees their GPU copies later. */
export function collectGeometry(root: THREE.Object3D | null | undefined): () => void {
  const found = new Set<THREE.BufferGeometry>();
  root?.traverse((o) => { const g = (o as Partial<THREE.Mesh>).geometry; if (g) found.add(g); });
  return () => { for (const g of found) g.dispose(); };
}
