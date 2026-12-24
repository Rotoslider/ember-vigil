/** Labelled stand-in for a GLB that does not exist (yet), carrying the rig nodes callers look up. */
import * as THREE from 'three';

function label(text: string): THREE.Sprite | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 72;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = 'rgba(8,12,18,0.72)';
  g.fillRect(0, 0, 512, 72);
  g.font = '600 34px ui-monospace, monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffd27a';
  g.fillText(text, 256, 38, 496);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false }));
  s.scale.set(3, 3 * (72 / 512), 1);
  s.name = 'placeholder_label';
  return s;
}

function empty(name: string, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Object3D {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(x, y, z);
  parent.add(o);
  return o;
}

export function createPlaceholder(name: string): THREE.Object3D {
  const root = new THREE.Group();
  root.name = name;
  root.userData.placeholder = true;
  const add = (geo: THREE.BufferGeometry, color: number, parent: THREE.Object3D, y: number, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 }));
    m.position.set(0, y, z);
    m.castShadow = m.receiveShadow = true;
    m.name = 'placeholder';
    parent.add(m);
    return m;
  };
  let top = 2.6;
  if (name.startsWith('enemy_') || name.startsWith('drone_')) {
    const body = empty('body', root, 0, 1, 0);
    const geo = new THREE.CapsuleGeometry(0.5, 1.1, 4, 14);
    geo.rotateX(Math.PI / 2);
    add(geo, 0xb040d0, body, 0);
    empty('hit_center', body);
    empty('core_anchor', body, 0, 0.8, 0);
    empty('tow_anchor', body, 0, -0.6, 0);
    top = 2.2;
  } else if (name.startsWith('tower_')) {
    add(new THREE.CylinderGeometry(1.2, 1.5, 1.4, 20), 0x3f5a68, root, 0.7).name = 'base';
    const yaw = empty('yaw', root, 0, 1.4, 0);
    add(new THREE.BoxGeometry(1.3, 0.9, 1.5), 0x40c0e0, yaw, 0.5);
    const pitch = empty('pitch', yaw, 0, 0.6, 0.6);
    const barrel = new THREE.CylinderGeometry(0.13, 0.16, 1.5, 14);
    barrel.rotateX(Math.PI / 2);
    add(barrel, 0x808890, pitch, 0, 0.7).name = 'barrel1';
    empty('muzzle1', pitch, 0, 0, 1.45);
    empty('fx_main', yaw, 0, 1, 0);
    top = 3.4;
  } else {
    add(new THREE.BoxGeometry(2, 2, 2), 0x808890, root, 1);
    empty('fx_main', root, 0, 2, 0);
  }
  const tag = label(name);
  if (tag) { tag.position.y = top; root.add(tag); }
  return root;
}
