/**
 * Dev-page harness: boots engine + materials + assets on a full-window canvas with a ground
 * plane, and exposes automation hooks for tools/shot.mjs:
 *   window.__ready = true once `ready()` is called;  window.__dev = { engine, materials, assets, ... }
 * Usage (src/dev/<module>.ts):  const h = await createHarness(); ...; h.ready();
 */
import * as THREE from 'three';
import type { AssetStoreApi, EngineApi, MaterialLibraryApi } from '../core/engine';
import { createEngine } from '../render/Engine';
import { createMaterialLibrary } from '../materials/MaterialLibrary';
import { createAssetStore } from '../assets/AssetStore';

export interface Harness {
  engine: EngineApi;
  materials: MaterialLibraryApi;
  assets: AssetStoreApi;
  params: URLSearchParams;
  /** Add a big neutral ground plane (receives shadows). */
  addGround(size?: number, color?: number): THREE.Mesh;
  /** Mark the page ready for screenshots. */
  ready(): void;
}

declare global {
  interface Window {
    __ready?: boolean;
    __dev?: Record<string, unknown>;
  }
}

export async function createHarness(opts?: { start?: boolean }): Promise<Harness> {
  document.documentElement.style.cssText = 'margin:0;height:100%;background:#000;overflow:hidden';
  document.body.style.cssText = 'margin:0;height:100%;overflow:hidden';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100vw;height:100vh';
  document.body.appendChild(canvas);
  const params = new URLSearchParams(location.search);
  const engine = createEngine(canvas, { quality: (params.get('quality') as never) ?? 'ultra' });
  const materials = createMaterialLibrary();
  const assets = createAssetStore(materials);
  engine.onUpdate((dt) => materials.update(dt));
  const h: Harness = {
    engine, materials, assets, params,
    addGround(size = 400, color = 0x3a3d42) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ color, roughness: 0.9, metalness: 0 }));
      m.rotation.x = -Math.PI / 2;
      m.receiveShadow = true;
      engine.scene.add(m);
      return m;
    },
    ready() {
      window.__ready = true;
    },
  };
  window.__dev = { ...h, THREE };
  if (opts?.start !== false) engine.start();
  return h;
}
