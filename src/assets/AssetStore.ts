/**
 * Asset store — loads GLBs from /models once, swaps in library materials, and hands out clones that
 * share geometry and materials. Missing or corrupt files yield a labelled placeholder: load() never rejects.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AssetStoreApi, MaterialLibraryApi } from '../core/engine';
import { scanModels, type ModelManifest } from './manifest';
import { createPlaceholder } from './placeholder';

/** Models that move as a whole: their surface pattern must stick to the object, never to the world. */
const MOBILE_MODEL = /^(tower_|enemy_|drone_|projectile_|ember_core)/;
const CONCURRENCY = 8;
const GLB_MAGIC = 0x46546c67; // "glTF"

/** The engine reads COLOR_0 as vec4 (that is how a mesh says "I have baked masks"); widen vec3 exports. */
function ensureVec4Colors(geo: THREE.BufferGeometry): void {
  const c = geo.getAttribute('color');
  if (!c || c.itemSize === 4) return;
  const out = new Float32Array(c.count * 4);
  for (let i = 0; i < c.count; i++) out.set([c.getX(i), c.getY(i), c.getZ(i), 1], i * 4);
  geo.setAttribute('color', new THREE.BufferAttribute(out, 4));
}

/** Object3D.clone() that also carries custom shadow materials over (three drops them). */
export function cloneModel(src: THREE.Object3D): THREE.Object3D {
  const dst = src.clone(true);
  const a: THREE.Object3D[] = [];
  const b: THREE.Object3D[] = [];
  src.traverse((o) => a.push(o));
  dst.traverse((o) => b.push(o));
  for (let i = 0; i < a.length; i++) {
    if (a[i].customDepthMaterial) b[i].customDepthMaterial = a[i].customDepthMaterial;
  }
  return dst;
}

export class AssetStore implements AssetStoreApi {
  private loader = new GLTFLoader();
  private cache = new Map<string, Promise<THREE.Object3D>>();
  private present = new Map<string, boolean>();
  private active = 0;
  private queue: (() => void)[] = [];

  constructor(private materials: MaterialLibraryApi, readonly baseUrl = '/models/') {}

  private async slot<T>(job: () => Promise<T>): Promise<T> {
    if (this.active >= CONCURRENCY) await new Promise<void>((r) => this.queue.push(r));
    else this.active++;
    try {
      return await job();
    } finally {
      const next = this.queue.shift();
      if (next) next(); // hand our slot over
      else this.active--;
    }
  }

  /** Bytes of the GLB, or null when the file does not exist (404, or a dev server's HTML fallback). */
  private async fetchBytes(url: string): Promise<ArrayBuffer | null> {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(url);
        if (r.status >= 500) throw new Error(`HTTP ${r.status}`);
        if (!r.ok) return null;
        const buf = await r.arrayBuffer();
        if ((r.headers.get('content-type') ?? '').includes('text/html')) return null;
        if (buf.byteLength < 20 || new DataView(buf).getUint32(0, true) !== GLB_MAGIC) throw new Error('not a GLB file');
        return buf;
      } catch (e) {
        if (attempt >= 1) throw e; // one retry: covers a blip or a file caught mid-export
        await new Promise((res) => setTimeout(res, 250));
      }
    }
  }

  private async build(name: string): Promise<THREE.Object3D> {
    try {
      const bytes = await this.fetchBytes(`${this.baseUrl}${name}.glb`);
      if (bytes) {
        const root: THREE.Object3D = (await this.loader.parseAsync(bytes, this.baseUrl)).scene;
        // extras of the model's own root node are what callers expect at the top level
        if (root.children.length === 1) root.userData = { ...root.children[0].userData, ...root.userData };
        root.name = name;
        if (MOBILE_MODEL.test(name)) root.userData.evSpace = 'object';
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) ensureVec4Colors(m.geometry);
        });
        this.materials.apply(root);
        this.present.set(name, true);
        return root;
      }
    } catch (e) {
      console.warn(`[assets] ${name}.glb could not be loaded, using a placeholder:`, e);
    }
    this.present.set(name, false);
    return createPlaceholder(name);
  }

  /** The cached original. Read-only: do not add it to a scene or change it (use load() for that). */
  template(name: string): Promise<THREE.Object3D> {
    let p = this.cache.get(name);
    if (!p) {
      p = this.slot(() => this.build(name));
      this.cache.set(name, p);
    }
    return p;
  }

  async load(name: string): Promise<THREE.Object3D> {
    return cloneModel(await this.template(name));
  }

  async preload(names: string[], onProgress?: (done: number, total: number) => void): Promise<void> {
    const list = [...new Set(names)];
    let done = 0;
    await Promise.all(list.map(async (n) => {
      await this.template(n);
      onProgress?.(++done, list.length);
    }));
  }

  has(name: string): boolean {
    return this.present.get(name) === true;
  }

  /** Which expected models exist on the server (HEAD probes only; nothing is loaded). */
  manifest(names?: readonly string[]): Promise<ModelManifest> {
    return scanModels(names, this.baseUrl);
  }
}

/** Create the asset store. Keep this signature. */
export function createAssetStore(materials: MaterialLibraryApi, baseUrl?: string): AssetStore {
  return new AssetStore(materials, baseUrl);
}
