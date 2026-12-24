/**
 * Showcase scene for /dev/render.html: a Hearth platform on rough terrain (or floating in orbit)
 * dressed with PBR test objects, emissives, thin structures, instanced foliage with a custom
 * onBeforeCompile shader, soft FX-layer particles and DISTORTION-layer refraction. Everything is
 * procedural stand-in art — the point is to exercise every renderer feature, not to be game content.
 */
import * as THREE from 'three';
import { LAYERS, type EngineApi } from '../../core/engine';
import { Rng } from '../../core/util';
import { fbm, makeGratingMap, makeGroundMaps, makePlateMaps } from './proceduralTextures';

export interface Showcase {
  root: THREE.Group;
  update(dt: number, t: number): void;
  /** World height of the terrain (0 on the platform). */
  heightAt(x: number, z: number): number;
}

export interface ShowcaseOptions {
  space: boolean;
  fx: boolean;
}

const DECK_W = 13;
const DECK_D = 9;
const CELL = 4;
const DECK_Y = 0.35;

export function buildShowcase(engine: EngineApi, opts: ShowcaseOptions): Showcase {
  const root = new THREE.Group();
  root.name = 'showcase';
  engine.scene.add(root);
  const rng = new Rng(20261223);
  const animators: Array<(dt: number, t: number) => void> = [];
  const shadow = <T extends THREE.Object3D>(o: T, cast = true, receive = true): T => {
    o.traverse((c) => {
      c.castShadow = cast;
      c.receiveShadow = receive;
    });
    return o;
  };

  // ── materials
  const hull = new THREE.MeshPhysicalMaterial({ color: 0xd4cfc2, metalness: 0.2, roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.28 });
  const hullDark = new THREE.MeshPhysicalMaterial({ color: 0x38424f, metalness: 0.35, roughness: 0.48, clearcoat: 0.3, clearcoatRoughness: 0.4 });
  const gun = new THREE.MeshStandardMaterial({ color: 0x2a2d33, metalness: 0.92, roughness: 0.4 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xa9adb3, metalness: 1, roughness: 0.26 });
  const copper = new THREE.MeshStandardMaterial({ color: 0xb87333, metalness: 1, roughness: 0.3 });
  const ceramic = new THREE.MeshPhysicalMaterial({ color: 0xe8e4da, metalness: 0, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.1 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, metalness: 0, roughness: 0.9 });
  const emit = (hex: number, k: number): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: 0x050607, emissive: hex, emissiveIntensity: k, roughness: 0.4 });
  const cyan = emit(0x33d6ff, 7);
  const amber = emit(0xffa630, 6);
  const magenta = emit(0xe040fb, 5);
  const red = emit(0xff3050, 7);
  const gold = emit(0xffd27a, 4);
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x9fd8ff, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.32, ior: 1.5, specularIntensity: 1, depthWrite: false });
  const chitin = new THREE.MeshPhysicalMaterial({ color: 0x1a1024, metalness: 0.65, roughness: 0.3, iridescence: 1, iridescenceIOR: 1.9, iridescenceThicknessRange: [180, 520] });
  const crystal = new THREE.MeshPhysicalMaterial({ color: 0x2a0a30, emissive: 0xe040fb, emissiveIntensity: 2.2, metalness: 0.1, roughness: 0.12, clearcoat: 1, flatShading: true });

  const plateMaps = makePlateMaps(512);
  const plate = new THREE.MeshStandardMaterial({ ...plateMaps, metalnessMap: plateMaps.roughnessMap, metalness: 0.85, roughness: 1, color: 0xffffff });
  plate.normalScale.set(1.1, 1.1);

  // ── terrain / ground
  const hillMask = (x: number, z: number): number => {
    const d = Math.hypot(x * 0.85, z);
    return THREE.MathUtils.smoothstep(d, 44, 150);
  };
  const heightAt = (x: number, z: number): number => {
    if (opts.space) return 0;
    const m = hillMask(x, z);
    if (m <= 0) return 0;
    const d = Math.hypot(x, z);
    const far = THREE.MathUtils.smoothstep(d, 170, 520);
    const ridge = 1 - Math.abs(fbm(x * 0.006 + 3.1, z * 0.006 - 1.7, 5, 11) * 2 - 1);
    const roll = fbm(x * 0.018, z * 0.018, 4, 3) - 0.45;
    return m * (roll * 9 + fbm(x * 0.09, z * 0.09, 3, 5) * 0.9) + far * (ridge * ridge * 120 + 6);
  };

  if (!opts.space) {
    const gm = makeGroundMaps(512);
    const SIZE = 1500, SEG = 300;
    const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // denser tessellation near the middle
      let x = pos.getX(i), z = pos.getZ(i);
      const w = (v: number): number => Math.sign(v) * Math.pow(Math.abs(v) / (SIZE / 2), 1.7) * (SIZE / 2);
      x = w(x);
      z = w(z);
      const y = heightAt(x, z);
      pos.setXYZ(i, x, y, z);
      const patch = fbm(x * 0.012 + 9, z * 0.012 + 4, 4, 23);
      const hgt = THREE.MathUtils.smoothstep(y, 25, 95);
      const g = 0.72 + patch * 0.6;
      col[i * 3] = g * (1 + hgt * 0.5) * (1.02 - patch * 0.1);
      col[i * 3 + 1] = g * (1 + hgt * 0.5);
      col[i * 3 + 2] = g * (1 + hgt * 0.62) * (0.94 + patch * 0.12);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 11, pos.getZ(i) / 11);
    const mat = new THREE.MeshStandardMaterial({ ...gm, vertexColors: true, roughness: 1, metalness: 0 });
    mat.normalScale.set(1.4, 1.4);
    const ground = new THREE.Mesh(geo, mat);
    ground.name = 'terrain';
    ground.receiveShadow = true;
    ground.castShadow = true;
    root.add(ground);
  }

  // ── deck: instanced plates with per-instance tint, trim and light strips
  const deck = new THREE.Group();
  deck.position.y = DECK_Y;
  root.add(deck);
  {
    const geo = new THREE.BoxGeometry(CELL - 0.06, 0.3, CELL - 0.06);
    const plates = new THREE.InstancedMesh(geo, [plate, plate, plate, plate, plate, plate], DECK_W * DECK_D);
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    let i = 0;
    for (let z = 0; z < DECK_D; z++) {
      for (let x = 0; x < DECK_W; x++) {
        const lane = z === 4 || (x === 6 && z > 4);
        m.makeRotationY((rng.int(0, 3) * Math.PI) / 2);
        m.setPosition((x - (DECK_W - 1) / 2) * CELL, -0.15 - (lane ? 0.05 : 0), (z - (DECK_D - 1) / 2) * CELL);
        plates.setMatrixAt(i, m);
        const v = lane ? 0.55 + rng.next() * 0.1 : 0.85 + rng.next() * 0.3;
        plates.setColorAt(i, c.setRGB(v, v * (lane ? 0.98 : 1), v * (lane ? 0.94 : 1.02)));
        i++;
      }
    }
    plates.material = plate;
    shadow(plates);
    deck.add(plates);

    const hw = (DECK_W * CELL) / 2, hd = (DECK_D * CELL) / 2;
    const skirt = shadow(new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 1.2, 0.9, hd * 2 + 1.2), hullDark));
    skirt.position.y = -0.62;
    deck.add(skirt);
    // perimeter light strips (emissive, base power)
    const strip = new THREE.BoxGeometry(1, 0.06, 0.12);
    const strips = new THREE.InstancedMesh(strip, cyan, 4 * 14);
    let s = 0;
    const put = (x: number, z: number, rot: number, len: number): void => {
      m.makeRotationY(rot);
      m.scale(new THREE.Vector3(len, 1, 1));
      m.setPosition(x, 0.02, z);
      strips.setMatrixAt(s++, m);
    };
    for (let k = 0; k < 13; k++) {
      const x = (k - 6) * CELL;
      put(x, hd + 0.25, 0, 2.6);
      put(x, -hd - 0.25, 0, 2.6);
    }
    for (let k = 0; k < 9; k++) {
      const z = (k - 4) * CELL;
      put(hw + 0.25, z, Math.PI / 2, 2.6);
      put(-hw - 0.25, z, Math.PI / 2, 2.6);
    }
    strips.count = s;
    deck.add(strips);
    // amber lane chevrons
    const chev = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.03, 0.14), amber, DECK_W * 2);
    let ci = 0;
    for (let x = 0; x < DECK_W; x++) {
      for (const sgn of [-1, 1]) {
        m.makeRotationY(sgn * 0.6);
        m.setPosition((x - (DECK_W - 1) / 2) * CELL + 1.2, -0.03, sgn * 0.55);
        chev.setMatrixAt(ci++, m);
      }
    }
    deck.add(chev);
  }
  const onDeck = (cx: number, cz: number): THREE.Vector3 => new THREE.Vector3((cx - (DECK_W - 1) / 2) * CELL, DECK_Y, (cz - (DECK_D - 1) / 2) * CELL);

  // ── Hearth: ember core in a cage of rings
  {
    const g = new THREE.Group();
    g.position.copy(onDeck(6, 4));
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.1, 0.7, 48), hullDark);
    base.position.y = 0.35;
    const collar = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.16, 16, 64), steel);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.75;
    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(2.72, 0.05, 8, 64), amber);
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = 0.55;
    g.add(base, collar, glowRing);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.6, 0.7), hull);
      fin.position.set(Math.cos(a) * 2.05, 1.7, Math.sin(a) * 2.05);
      fin.rotation.y = -a;
      fin.rotation.z = 0.0;
      g.add(fin);
    }
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.62, 32, 16), emit(0xffb030, 16));
    core.position.y = 2.6;
    core.castShadow = false;
    g.add(core);
    const rings: THREE.Mesh[] = [];
    for (let k = 0; k < 3; k++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05 + k * 0.2, 0.045, 10, 72), k === 1 ? copper : steel);
      ring.position.y = 2.6;
      rings.push(ring);
      g.add(ring);
    }
    const light = new THREE.PointLight(0xffa040, 160, 34, 2);
    light.position.y = 2.7;
    g.add(light);
    shadow(g);
    core.castShadow = false;
    glowRing.castShadow = false;
    root.add(g);
    animators.push((_dt, t) => {
      rings[0].rotation.set(t * 0.7, t * 0.3, 0);
      rings[1].rotation.set(0.4, t * -0.9, t * 0.5);
      rings[2].rotation.set(t * 0.45, 0, t * -0.6 + 1);
      light.intensity = 150 + Math.sin(t * 3.1) * 14 + Math.sin(t * 7.7) * 6;
    });
  }

  // ── tower stand-ins
  const towerBase = (g: THREE.Group, r = 1.5): void => {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r, 0.5, 40), gun);
    b.position.y = 0.25;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.8, 0.09, 12, 48), steel);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.52;
    const lights = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, 0.035, 8, 48), cyan);
    lights.rotation.x = Math.PI / 2;
    lights.position.y = 0.12;
    lights.castShadow = false;
    g.add(b, ring, lights);
  };
  // sentry
  {
    const g = new THREE.Group();
    g.position.copy(onDeck(3, 2));
    towerBase(g);
    const yaw = new THREE.Group();
    yaw.position.y = 0.55;
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.9), hull);
    body.position.y = 0.75;
    const cheekL = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.8, 1.5), hullDark);
    cheekL.position.set(-0.86, 0.75, 0.1);
    const cheekR = cheekL.clone();
    cheekR.position.x = 0.86;
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.5, 24), gun);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(0, 0.8, -1.05);
    const sight = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.08), cyan);
    sight.position.set(0, 1.18, 0.96);
    yaw.add(body, cheekL, cheekR, drum, sight);
    for (const sx of [-0.33, 0.33]) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.2, 16), gun);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(sx, 0.78, 1.9);
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.7, 16), steel);
      sleeve.rotation.x = Math.PI / 2;
      sleeve.position.set(sx, 0.78, 1.2);
      yaw.add(barrel, sleeve);
    }
    g.add(yaw);
    root.add(shadow(g));
    animators.push((_dt, t) => (yaw.rotation.y = Math.sin(t * 0.35) * 0.9 + 0.5));
  }
  // arc coil
  {
    const g = new THREE.Group();
    g.position.copy(onDeck(9, 2));
    towerBase(g, 1.4);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, 3.4, 24), ceramic);
    col.position.y = 2.2;
    g.add(col);
    for (let k = 0; k < 5; k++) {
      const tor = new THREE.Mesh(new THREE.TorusGeometry(0.95 - k * 0.11, 0.15, 16, 48), copper);
      tor.rotation.x = Math.PI / 2;
      tor.position.y = 1.3 + k * 0.62;
      g.add(tor);
    }
    const top = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 16), steel);
    top.position.y = 4.35;
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.03, 8, 48), emit(0xbff4ff, 9));
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 4.35;
    halo.castShadow = false;
    g.add(top, halo);
    const orbs: THREE.Mesh[] = [];
    for (let k = 0; k < 3; k++) {
      const o = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 8), steel);
      orbs.push(o);
      g.add(o);
    }
    root.add(shadow(g));
    halo.castShadow = false;
    animators.push((_dt, t) => {
      orbs.forEach((o, k) => {
        const a = t * 1.6 + (k / 3) * Math.PI * 2;
        o.position.set(Math.cos(a) * 1.25, 3.5 + Math.sin(t * 2 + k) * 0.2, Math.sin(a) * 1.25);
      });
    });
  }
  // lance spire
  {
    const g = new THREE.Group();
    g.position.copy(onDeck(3, 6));
    towerBase(g, 1.3);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.6, 4.6, 6), hull);
    spire.position.y = 2.8;
    const forkL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.5, 0.5), gun);
    forkL.position.set(-0.55, 5.4, 0);
    const forkR = forkL.clone();
    forkR.position.x = 0.55;
    g.add(spire, forkL, forkR);
    for (let k = 0; k < 4; k++) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.36 - k * 0.04, 0.36 - k * 0.04, 0.06, 32), glass);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, 5.5, -0.3 + k * 0.24);
      lens.castShadow = false;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.37 - k * 0.04, 0.025, 8, 32), steel);
      rim.position.copy(lens.position);
      g.add(lens, rim);
    }
    const coreL = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 8), red);
    coreL.position.set(0, 5.5, -0.45);
    g.add(coreL);
    for (let k = 0; k < 3; k++) {
      const capRing = new THREE.Mesh(new THREE.TorusGeometry(0.5 - k * 0.07, 0.04, 8, 32), magenta);
      capRing.rotation.x = Math.PI / 2;
      capRing.position.y = 1.4 + k * 0.9;
      capRing.castShadow = false;
      g.add(capRing);
    }
    root.add(shadow(g));
    g.traverse((o) => {
      const mm = (o as THREE.Mesh).material;
      if (mm === glass || mm === magenta || mm === red) o.castShadow = false;
    });
  }
  // beacon mast with dish
  {
    const g = new THREE.Group();
    g.position.copy(onDeck(9, 6));
    towerBase(g, 1.3);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 5.4, 10), steel);
    mast.position.y = 3.2;
    g.add(mast);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 3.4, 6), gun);
      strut.position.set(Math.cos(a) * 0.55, 2.1, Math.sin(a) * 0.55);
      strut.rotation.z = Math.cos(a) * 0.33;
      strut.rotation.x = -Math.sin(a) * 0.33;
      g.add(strut);
    }
    const dishPivot = new THREE.Group();
    dishPivot.position.y = 5.2;
    const dish = new THREE.Mesh(new THREE.SphereGeometry(1.0, 32, 12, 0, Math.PI * 2, 0, 0.9), hull);
    dish.material = new THREE.MeshPhysicalMaterial({ color: 0xd4cfc2, metalness: 0.2, roughness: 0.4, clearcoat: 0.5, side: THREE.DoubleSide });
    dish.rotation.x = -Math.PI / 2 - 0.5;
    dish.position.z = -0.75;
    const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.0, 6), steel);
    feed.rotation.x = Math.PI / 2 - 0.5;
    feed.position.set(0, 0.25, 0.1);
    dishPivot.add(dish, feed);
    const holo = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.025, 8, 64), gold);
    holo.rotation.x = Math.PI / 2;
    holo.position.y = 6.1;
    holo.castShadow = false;
    g.add(dishPivot, holo);
    root.add(shadow(g));
    holo.castShadow = false;
    animators.push((dt) => (dishPivot.rotation.y += dt * 0.6));
  }

  // ── PBR sphere sweep
  {
    const geo = new THREE.SphereGeometry(0.72, 48, 24);
    for (let r = 0; r < 2; r++) {
      for (let k = 0; k < 6; k++) {
        const mat = new THREE.MeshStandardMaterial({ color: r === 0 ? 0xc8ccd2 : 0xb04a32, metalness: r === 0 ? 1 : 0, roughness: 0.04 + k * 0.18 });
        const s = new THREE.Mesh(geo, mat);
        const p = onDeck(11 + r * 0.55, 0);
        s.position.set(p.x, DECK_Y + 0.72 + 0.25, p.z + k * 1.9 + (r ? 0.95 : 0));
        const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, 0.25, 16), gun);
        ped.position.set(s.position.x, DECK_Y + 0.125, s.position.z);
        root.add(shadow(s), shadow(ped));
      }
    }
  }

  // ── thin structures: fence, lattice tower, grating bridge
  {
    const hw = (DECK_W * CELL) / 2;
    const hd = (DECK_D * CELL) / 2;
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1.25, 0.07), gun, 28);
    const m = new THREE.Matrix4();
    for (let k = 0; k < 28; k++) {
      m.makeTranslation(-hw + 0.2 + k * ((hw * 2 - 0.4) / 27), DECK_Y + 0.62, -hd + 0.15);
      posts.setMatrixAt(k, m);
    }
    root.add(shadow(posts));
    for (let k = 0; k < 3; k++) {
      const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, hw * 2 - 0.4, 5), steel);
      wire.rotation.z = Math.PI / 2;
      wire.position.set(0, DECK_Y + 0.4 + k * 0.38, -hd + 0.15);
      root.add(shadow(wire));
    }
    // lattice comms tower
    const tower = new THREE.Group();
    const H = 26, W0 = 2.4, W1 = 0.7;
    const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number): void => {
      const len = a.distanceTo(b);
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 5), steel);
      mesh.position.copy(a).add(b).multiplyScalar(0.5);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      tower.add(mesh);
    };
    const corner = (k: number, y: number): THREE.Vector3 => {
      const w = THREE.MathUtils.lerp(W0, W1, y / H);
      return new THREE.Vector3((k & 1 ? 1 : -1) * w, y, (k & 2 ? 1 : -1) * w);
    };
    const order = [0, 1, 3, 2];
    for (let k = 0; k < 4; k++) bar(corner(k, 0), corner(k, H), 0.07);
    for (let lvl = 0; lvl < 9; lvl++) {
      const y0 = (lvl / 9) * H, y1 = ((lvl + 1) / 9) * H;
      for (let k = 0; k < 4; k++) {
        const a = order[k], b = order[(k + 1) % 4];
        bar(corner(a, y1), corner(b, y1), 0.035);
        bar(corner(a, y0), corner(b, y1), 0.028);
      }
    }
    const beaconTop = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), red);
    beaconTop.position.y = H + 0.3;
    tower.add(beaconTop);
    const tx = -hw - 9, tz = hd + 6;
    tower.position.set(tx, heightAt(tx, tz) - 0.4, tz);
    root.add(shadow(tower));
    beaconTop.castShadow = false;
    animators.push((_dt, t) => ((beaconTop.material as THREE.MeshStandardMaterial).emissiveIntensity = (Math.sin(t * 2.5) > 0.6 ? 14 : 0.6)));

    const grating = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 12),
      new THREE.MeshStandardMaterial({ map: makeGratingMap(), alphaTest: 0.5, metalness: 0.8, roughness: 0.5, side: THREE.DoubleSide }),
    );
    (grating.material as THREE.MeshStandardMaterial).map!.repeat.set(2, 6);
    grating.rotation.x = -Math.PI / 2;
    grating.position.set(0, DECK_Y + 2.2, hd + 6);
    root.add(shadow(grating));
    for (const sx of [-1.9, 1.9]) {
      for (const sz of [1, 11]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.4, 0.16), gun);
        leg.position.set(sx, DECK_Y + 1.0, hd + sz);
        root.add(shadow(leg));
      }
    }
  }

  // ── monoliths + gantry on the sun side: long shadows and something for the light shafts to cut around
  {
    const slab = new THREE.BoxGeometry(2.2, 1, 1.4);
    for (let k = 0; k < 7; k++) {
      const a = -0.5 + k * 0.42;
      const R = 40 + (k % 2) * 7;
      const x = Math.cos(a) * R * 1.15 - 6, z = Math.sin(a) * R + 2;
      const h = 13 + rng.next() * 12;
      const mono = new THREE.Mesh(slab, k % 3 === 0 ? chitin : hullDark);
      mono.scale.y = h;
      mono.position.set(x, heightAt(x, z) + h / 2 - 1, z);
      mono.rotation.set((rng.next() - 0.5) * 0.14, rng.next() * 3, (rng.next() - 0.5) * 0.14);
      root.add(shadow(mono));
    }
    const hw = (DECK_W * CELL) / 2;
    const gantry = new THREE.Group();
    const legG = new THREE.BoxGeometry(0.7, 9, 0.7);
    for (const sz of [-9, 9]) {
      const leg = new THREE.Mesh(legG, hullDark);
      leg.position.set(0, 4.5, sz);
      gantry.add(leg);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.8, 19.4), hull);
    beam.position.y = 9.2;
    gantry.add(beam);
    for (let k = -4; k <= 4; k++) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), k % 2 ? cyan : amber);
      lamp.position.set(0, 8.76, k * 2);
      lamp.castShadow = false;
      gantry.add(lamp);
    }
    gantry.position.set(-hw + 2, DECK_Y, 0);
    root.add(shadow(gantry));
    gantry.traverse((o) => {
      const mm = (o as THREE.Mesh).material;
      if (mm === cyan || mm === amber) o.castShadow = false;
    });
  }

  // ── Chorus crystal outcrop
  {
    const g = new THREE.Group();
    const cx = 34, cz = -24;
    g.position.set(cx, heightAt(cx, cz), cz);
    const mound = new THREE.Mesh(new THREE.IcosahedronGeometry(3.6, 2), chitin);
    mound.scale.set(1.5, 0.45, 1.2);
    g.add(mound);
    const cone = new THREE.ConeGeometry(0.55, 1, 6, 1);
    cone.translate(0, 0.5, 0);
    for (let k = 0; k < 14; k++) {
      const c = new THREE.Mesh(cone, crystal);
      const a = rng.next() * Math.PI * 2, r = rng.next() * 3.2;
      const h = 1.5 + rng.next() * 5.5 * (1 - r / 4.5);
      c.scale.set(0.6 + rng.next() * 0.8, h, 0.6 + rng.next() * 0.8);
      c.position.set(Math.cos(a) * r, 0.6, Math.sin(a) * r);
      c.rotation.set((rng.next() - 0.5) * 0.9, rng.next() * 3, (rng.next() - 0.5) * 0.9);
      g.add(c);
    }
    const l = new THREE.PointLight(0xe040fb, 220, 40, 2);
    l.position.y = 4;
    g.add(l);
    root.add(shadow(g));
    animators.push((_dt, t) => {
      crystal.emissiveIntensity = 2.0 + Math.sin(t * 1.3) * 0.9;
      l.intensity = 200 + Math.sin(t * 1.3) * 80;
    });
  }

  // ── rocks (instanced) and reeds (instanced, custom vertex shader via onBeforeCompile)
  if (!opts.space) {
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6b655c, roughness: 0.93, metalness: 0, flatShading: false });
    for (let v = 0; v < 3; v++) {
      const geo = new THREE.IcosahedronGeometry(1, 3);
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
        const d = 0.72 + fbm(x * 1.3 + v * 7, y * 1.3 + z * 1.3, 4, 40 + v) * 0.62;
        p.setXYZ(i, x * d, y * d * 0.72, z * d);
      }
      geo.computeVertexNormals();
      const N = 46;
      const inst = new THREE.InstancedMesh(geo, rockMat, N);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3(), c = new THREE.Color();
      for (let i = 0; i < N; i++) {
        const a = rng.next() * Math.PI * 2, r = 36 + Math.pow(rng.next(), 0.7) * 150;
        const x = Math.cos(a) * r * 1.2, z = Math.sin(a) * r;
        const sc = 0.6 + Math.pow(rng.next(), 2.4) * 7;
        t.set(x, heightAt(x, z) + sc * 0.12, z);
        q.setFromEuler(new THREE.Euler(rng.next() * 0.6, rng.next() * 6.28, rng.next() * 0.6));
        s.set(sc, sc * (0.7 + rng.next() * 0.5), sc);
        inst.setMatrixAt(i, m.compose(t, q, s));
        const g = 0.75 + rng.next() * 0.5;
        inst.setColorAt(i, c.setRGB(g, g * 0.98, g * 0.95));
      }
      root.add(shadow(inst));
    }

    const blade = new THREE.ConeGeometry(0.05, 1, 3, 3);
    blade.translate(0, 0.5, 0);
    const reedMat = new THREE.MeshStandardMaterial({ color: 0x2c8f7a, roughness: 0.65, metalness: 0, emissive: 0x0b3a30, emissiveIntensity: 0.5 });
    const uTime = { value: 0 };
    reedMat.onBeforeCompile = (shader) => {
      shader.uniforms.uSwayTime = uTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uSwayTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           #ifdef USE_INSTANCING
             vec3 evRoot = instanceMatrix[ 3 ].xyz;
             float evPh = evRoot.x * 0.35 + evRoot.z * 0.27;
             float evBend = position.y * position.y;
             transformed.x += sin( uSwayTime * 1.7 + evPh ) * 0.22 * evBend;
             transformed.z += cos( uSwayTime * 1.3 + evPh * 1.3 ) * 0.16 * evBend;
           #endif`,
        );
    };
    const N = 9000;
    const reeds = new THREE.InstancedMesh(blade, reedMat, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), t = new THREE.Vector3(), c = new THREE.Color();
    let n = 0;
    for (let i = 0; i < N * 3 && n < N; i++) {
      const a = rng.next() * Math.PI * 2, r = 30 + rng.next() * 60;
      const x = Math.cos(a) * r * 1.2, z = Math.sin(a) * r;
      if (Math.abs(x) < 29 && Math.abs(z) < 21) continue;
      if (fbm(x * 0.06, z * 0.06, 3, 77) < 0.5) continue;
      const h = 0.5 + rng.next() * 1.3;
      t.set(x, heightAt(x, z) - 0.05, z);
      q.setFromEuler(new THREE.Euler((rng.next() - 0.5) * 0.4, rng.next() * 6.28, (rng.next() - 0.5) * 0.4));
      s.set(1 + rng.next(), h, 1 + rng.next());
      reeds.setMatrixAt(n, m.compose(t, q, s));
      const g = 0.6 + rng.next() * 0.7;
      reeds.setColorAt(n, c.setRGB(g * 0.8, g, g * (0.7 + rng.next() * 0.5)));
      n++;
    }
    reeds.count = n;
    reeds.castShadow = true;
    reeds.receiveShadow = true;
    root.add(reeds);
    animators.push((dt) => (uTime.value += dt));
  } else {
    // orbit: truss under the deck and drifting asteroids
    const hw = (DECK_W * CELL) / 2, hd = (DECK_D * CELL) / 2;
    const keel = shadow(new THREE.Mesh(new THREE.BoxGeometry(hw * 1.5, 3.2, hd * 1.2), gun));
    keel.position.y = DECK_Y - 2.6;
    root.add(keel);
    for (const sx of [-1, 1]) {
      const arm = shadow(new THREE.Mesh(new THREE.BoxGeometry(22, 0.5, 2.4), hullDark));
      arm.position.set(sx * (hw + 11), DECK_Y - 0.8, 0);
      const panel = shadow(new THREE.Mesh(new THREE.BoxGeometry(18, 0.08, 12), new THREE.MeshPhysicalMaterial({ color: 0x0b1a3a, metalness: 0.7, roughness: 0.18, clearcoat: 1 })));
      panel.position.set(sx * (hw + 13), DECK_Y - 0.45, 0);
      root.add(arm, panel);
    }
    for (const sz of [-1, 1]) {
      const thr = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 1.8, 24), gun);
      thr.position.set(sz * 9, DECK_Y - 5.0, 0);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(1.4, 24), emit(0x66ccff, 10));
      glow.rotation.x = Math.PI / 2;
      glow.position.set(sz * 9, DECK_Y - 5.95, 0);
      root.add(shadow(thr), glow);
    }
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x57524c, roughness: 0.95 });
    const geo = new THREE.IcosahedronGeometry(1, 4);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const d = 0.6 + fbm(x * 1.2 + 3, y * 1.2 + z * 1.1, 5, 90) * 0.8;
      p.setXYZ(i, x * d, y * d, z * d);
    }
    geo.computeVertexNormals();
    const rocks: THREE.Mesh[] = [];
    for (let k = 0; k < 16; k++) {
      const r = new THREE.Mesh(geo, rockMat);
      const a = rng.next() * Math.PI * 2, d = 50 + rng.next() * 160;
      const sc = 2 + Math.pow(rng.next(), 2) * 16;
      r.position.set(Math.cos(a) * d, -22 + rng.next() * 50, Math.sin(a) * d);
      r.scale.set(sc, sc * (0.6 + rng.next() * 0.6), sc * (0.7 + rng.next() * 0.6));
      r.rotation.set(rng.next() * 6, rng.next() * 6, rng.next() * 6);
      rocks.push(r);
      root.add(shadow(r));
    }
    animators.push((dt) => rocks.forEach((r, k) => (r.rotation.y += dt * 0.02 * ((k % 5) - 2))));
  }

  // ── FX-layer soft particles + DISTORTION-layer refraction
  if (opts.fx) buildFx(engine, root, animators, onDeck(1, 4), onDeck(10, 4));

  return {
    root,
    heightAt,
    update(dt, t) {
      for (const a of animators) a(dt, t);
    },
  };
}

function buildFx(engine: EngineApi, root: THREE.Group, animators: Array<(dt: number, t: number) => void>, ventPos: THREE.Vector3, blastPos: THREE.Vector3): void {
  const depthTex = engine.getDepthTexture();
  const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.5, 24), new THREE.MeshStandardMaterial({ color: 0x24262b, metalness: 0.9, roughness: 0.45 }));
  vent.position.copy(ventPos).y += 0.25;
  vent.castShadow = vent.receiveShadow = true;
  const ventGlow = new THREE.Mesh(new THREE.CircleGeometry(0.7, 24), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff5a10, emissiveIntensity: 9 }));
  ventGlow.rotation.x = -Math.PI / 2;
  ventGlow.position.copy(ventPos).y += 0.52;
  root.add(vent, ventGlow);

  // soft smoke/ember sprites — depth-faded against the opaque scene via engine.getDepthTexture()
  const N = 90;
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const seeds = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) {
    seeds[i * 4] = Math.random();
    seeds[i * 4 + 1] = Math.random();
    seeds[i * 4 + 2] = Math.random();
    seeds[i * 4 + 3] = i < 60 ? 0 : 1;
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
  geo.instanceCount = N;
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOrigin: { value: ventPos.clone() }, tDepth: { value: depthTex }, uDepthParams: engine.depthParams },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform vec3 uOrigin;
      varying vec2 vUv;
      varying float vLife;
      varying float vKind;
      varying float vViewZ;
      void main() {
        float life = fract( aSeed.x + uTime * mix( 0.16, 0.5, aSeed.w ) * ( 0.7 + aSeed.y * 0.6 ) );
        vLife = life;
        vKind = aSeed.w;
        vUv = position.xy;
        float ang = aSeed.z * 6.283;
        vec3 p = uOrigin + vec3( cos( ang ), 0.0, sin( ang ) ) * ( 0.25 + life * ( 1.2 + aSeed.y ) * mix( 1.0, 0.6, aSeed.w ) );
        p.y += 0.5 + life * mix( 7.5, 5.0, aSeed.w ) + sin( life * 9.0 + ang ) * 0.15 * aSeed.w;
        p.x += life * life * 2.2;
        float size = mix( 0.55 + life * 2.4, 0.05, aSeed.w );
        vec4 mv = viewMatrix * vec4( p, 1.0 );
        mv.xy += position.xy * size;
        vViewZ = - mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tDepth;
      uniform vec4 uDepthParams;
      varying vec2 vUv;
      varying float vLife;
      varying float vKind;
      varying float vViewZ;
      void main() {
        float r = length( vUv );
        if ( r > 1.0 ) discard;
        float d = texture2D( tDepth, gl_FragCoord.xy * uDepthParams.zw ).r;
        float sceneZ = ( uDepthParams.x * uDepthParams.y ) / ( uDepthParams.y - d * ( uDepthParams.y - uDepthParams.x ) );
        float soft = clamp( ( sceneZ - vViewZ ) / 0.9, 0.0, 1.0 );
        float fade = smoothstep( 0.0, 0.12, vLife ) * ( 1.0 - vLife );
        vec3 smoke = mix( vec3( 1.0, 0.42, 0.1 ) * 2.6, vec3( 0.16, 0.15, 0.16 ), smoothstep( 0.0, 0.35, vLife ) );
        vec3 col = mix( smoke, vec3( 1.0, 0.6, 0.2 ) * 14.0, vKind );
        float a = mix( ( 1.0 - r * r ) * 0.34, 1.0 - r, vKind ) * fade * soft;
        gl_FragColor = vec4( col * a, a * ( 1.0 - vKind ) );
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  });
  const sprites = new THREE.Mesh(geo, mat);
  sprites.frustumCulled = false;
  sprites.layers.set(LAYERS.FX);
  root.add(sprites);

  // heat haze above the vent: rg = uv offset
  const hazeMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; vec4 mv = modelViewMatrix * vec4( 0.0, position.y, 0.0, 1.0 ); mv.x += position.x; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        float m = smoothstep( 0.5, 0.0, abs( vUv.x - 0.5 ) ) * smoothstep( 0.0, 0.15, vUv.y ) * ( 1.0 - vUv.y );
        vec2 o = vec2( sin( vUv.y * 38.0 - uTime * 7.0 + vUv.x * 9.0 ), cos( vUv.y * 27.0 - uTime * 5.0 ) ) * 0.004 * m;
        gl_FragColor = vec4( o, 0.0, 1.0 );
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const haze = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 7), hazeMat);
  haze.position.copy(ventPos).y += 3.9;
  haze.layers.set(LAYERS.DISTORTION);
  root.add(haze);

  // shockwave: refracting ring on the DISTORTION layer + a glowing ring on the FX layer
  const ringGeo = new THREE.RingGeometry(0.72, 1, 96, 1);
  ringGeo.rotateX(-Math.PI / 2);
  const waveMat = new THREE.ShaderMaterial({
    uniforms: { uFade: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vT; varying vec2 vDir;
      void main() {
        vT = ( length( position.xz ) - 0.72 ) / 0.28;
        vec4 c = projectionMatrix * modelViewMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        vec4 p = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
        vDir = normalize( p.xy / p.w - c.xy / c.w + 1e-5 );
        gl_Position = p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uFade; varying float vT; varying vec2 vDir;
      void main() { float w = sin( vT * 3.14159 ); gl_FragColor = vec4( vDir * w * w * 0.03 * uFade, 0.0, 1.0 ); }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const wave = new THREE.Mesh(ringGeo, waveMat);
  wave.position.copy(blastPos).y += 0.25;
  wave.layers.set(LAYERS.DISTORTION);
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.4, 1.6, 2.4), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const glowRing = new THREE.Mesh(new THREE.RingGeometry(0.95, 1, 96, 1).rotateX(-Math.PI / 2), glowMat);
  glowRing.position.copy(wave.position);
  glowRing.layers.set(LAYERS.FX);
  root.add(wave, glowRing);

  animators.push((_dt, t) => {
    mat.uniforms.uTime.value = t;
    hazeMat.uniforms.uTime.value = t;
    haze.quaternion.copy(engine.camera.quaternion);
    const period = 3.2;
    const k = (t % period) / 1.3;
    const active = k < 1;
    wave.visible = glowRing.visible = active;
    if (active) {
      const r = 1 + k * 13;
      wave.scale.setScalar(r);
      glowRing.scale.setScalar(r);
      waveMat.uniforms.uFade.value = (1 - k) * (1 - k);
      glowMat.opacity = (1 - k) * 0.9;
    }
  });
}
