/**
 * Compile the shaders of an object before it is drawn, in parallel and without blocking.
 *
 * three builds a program for the exact target, light setup and mesh kind it meets first, so a plain compileAsync()
 * during loading produces variants the engine never uses. This one compiles for the engine's half-float scene target,
 * and includes the custom depth materials that only the shadow pass draws.
 */
import * as THREE from 'three';
import type { EngineApi } from '../core/engine';

const TIMEOUT_MS = 45_000;
let target: THREE.WebGLRenderTarget | null = null;

/** three draws the back faces of one-sided materials into shadow maps. */
const SHADOW_SIDE: Record<number, THREE.Side> = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };
/** Stand-ins for the shadow renderer's private depth materials; kept forever, so their programs are too. */
const plain = new Map<THREE.Side, THREE.MeshDepthMaterial>();
function plainDepth(side: THREE.Side): THREE.MeshDepthMaterial {
  let m = plain.get(side);
  if (!m) plain.set(side, m = new THREE.MeshDepthMaterial({ side }));
  return m;
}

/**
 * `object` may already be in the scene (then it must not contain lights) or not yet (its lights are counted in).
 * `without`: scene objects that will be gone by the time `object` is drawn, such as the previous world.
 */
export async function compileForScene(engine: Pick<EngineApi, 'renderer' | 'scene' | 'camera'>, object: THREE.Object3D, without: readonly THREE.Object3D[] = []): Promise<void> {
  const { renderer, scene, camera } = engine;
  const depth = new THREE.Group();
  object.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.castShadow || Array.isArray(m.material)) return;
    // same mesh kind and vertex layout, depth material in front
    const inst = m as THREE.InstancedMesh, mat = m.customDepthMaterial ?? plainDepth(m.material.shadowSide ?? SHADOW_SIDE[m.material.side]);
    const twin = inst.isInstancedMesh ? new THREE.InstancedMesh(m.geometry, mat, 1) : new THREE.Mesh(m.geometry, mat);
    if (inst.isInstancedMesh && inst.instanceColor) (twin as THREE.InstancedMesh).instanceColor = inst.instanceColor;
    depth.add(twin);
  });
  const hidden = without.filter((o) => o.visible);
  const before = renderer.getRenderTarget(), mask = camera.layers.mask;
  let jobs: Promise<unknown>[] = [];
  try {
    target ??= new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    renderer.setRenderTarget(target);
    for (const o of hidden) o.visible = false;
    camera.layers.enableAll();
    jobs = [renderer.compileAsync(object, camera, scene)];
    if (depth.children.length) jobs.push(renderer.compileAsync(depth, camera, scene));
  } catch (e) {
    console.warn('[render] shaders will compile on first use', e);
  } finally {
    camera.layers.mask = mask;
    for (const o of hidden) o.visible = true;
    renderer.setRenderTarget(before);
  }
  await Promise.race([Promise.all(jobs).catch(() => undefined), new Promise((r) => setTimeout(r, TIMEOUT_MS))]);
}
