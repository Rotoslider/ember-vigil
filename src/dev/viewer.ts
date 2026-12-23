/** Model viewer: /dev/viewer.html?model=tower_sentry_mk1[,other]&dist=14&yaw=35&pitch=40&spin=1&env=clear */
import * as THREE from 'three';
import { createHarness } from './harness';

const h = await createHarness();
h.addGround(200);
const names = (h.params.get('model') ?? 'tower_sentry_mk1').split(',');
const spacing = Number(h.params.get('spacing') ?? 6);
const group = new THREE.Group();
h.engine.scene.add(group);
await Promise.all(names.map(async (n, i) => {
  const obj = await h.assets.load(n.trim());
  obj.position.x = (i - (names.length - 1) / 2) * spacing;
  group.add(obj);
}));
const box = new THREE.Box3().setFromObject(group);
const size = box.getSize(new THREE.Vector3());
const center = box.getCenter(new THREE.Vector3());
h.engine.cameraRig.focus({ x: center.x, y: center.y, z: center.z }, {
  distance: Number(h.params.get('dist') ?? Math.max(8, size.length() * 1.6)),
  yawDeg: Number(h.params.get('yaw') ?? 35),
  pitchDeg: Number(h.params.get('pitch') ?? 40),
  immediate: true,
});
if (h.params.get('spin') === '1') h.engine.onUpdate((dt) => (group.rotation.y += dt * 0.5));
h.ready();
