/**
 * BASELINE asset store — loads GLBs from /models, applies library materials, caches, and
 * returns clones. Missing files yield a labelled placeholder so the game always runs.
 * Keep `createAssetStore()` and the AssetStoreApi contract intact.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AssetStoreApi, MaterialLibraryApi } from '../core/engine';

function placeholder(name: string): THREE.Object3D {
  const g = new THREE.Group();
  g.name = name;
  const isEnemy = name.startsWith('enemy_');
  const isTower = name.startsWith('tower_');
  const color = isEnemy ? 0xb040d0 : isTower ? 0x40c0e0 : 0x808890;
  const geo = isEnemy ? new THREE.CapsuleGeometry(0.6, 1.2, 4, 12) : isTower ? new THREE.CylinderGeometry(1.1, 1.5, 3, 16) : new THREE.BoxGeometry(2, 2, 2);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 }));
  mesh.position.y = isEnemy ? 1.2 : isTower ? 1.5 : 1;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'placeholder';
  g.add(mesh);
  g.userData.placeholder = true;
  return g;
}

class BasicAssetStore implements AssetStoreApi {
  private loader = new GLTFLoader();
  private cache = new Map<string, Promise<THREE.Object3D>>();
  private present = new Map<string, boolean>();

  constructor(private materials: MaterialLibraryApi, private baseUrl = '/models/') {}

  private fetchModel(name: string): Promise<THREE.Object3D> {
    let p = this.cache.get(name);
    if (!p) {
      p = this.loader.loadAsync(`${this.baseUrl}${name}.glb`).then(
        (gltf) => {
          const root = gltf.scene;
          root.name = name;
          this.materials.apply(root);
          this.present.set(name, true);
          return root as THREE.Object3D;
        },
        () => {
          this.present.set(name, false);
          return placeholder(name);
        },
      );
      this.cache.set(name, p);
    }
    return p;
  }

  async load(name: string): Promise<THREE.Object3D> {
    const src = await this.fetchModel(name);
    const clone = src.clone(true);
    clone.userData = { ...src.userData };
    return clone;
  }
  async preload(names: string[], onProgress?: (done: number, total: number) => void): Promise<void> {
    let done = 0;
    await Promise.all(names.map((n) => this.fetchModel(n).then(() => onProgress?.(++done, names.length))));
  }
  has(name: string): boolean {
    return this.present.get(name) === true;
  }
}

/** Create the asset store. Keep this signature. */
export function createAssetStore(materials: MaterialLibraryApi, baseUrl?: string): AssetStoreApi {
  return new BasicAssetStore(materials, baseUrl);
}
