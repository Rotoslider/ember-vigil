/**
 * buildPlatform(): assembles the colony platform (the playfield) from a MapDef.
 */
import { mergeStatic, ShadowBake, StaticLods } from '../staticMeshes';
import * as THREE from 'three';
import type { WorldBuildContext } from '../../core/engine';
import { CELL, LEVEL_H, type MapDef, type MapPortal } from '../../core/types';
import { hashString } from '../../core/util';
import { assemblePlatform } from './assemble';
import { PlatformGrid } from './grid';
import { buildGuides } from './guides';
import { loadKit } from './kit';
import { PlatformLights } from './lights';
import { createPlatformMaterials, type PlatformMaterials } from './materials';
import { BuildGridOverlay, SiteOverlay } from './overlays';
import { PowerState } from './power';
import { EDGE_OVERHANG, SKIRT_H } from './procEdge';
import { HEARTH_SLOT_COUNT, buildHearthFallback, buildPortalFallback, createRiftMaterial } from './procLandmarks';
import type { PlatformFootprint, PlatformHandle, PlatformOptions, PlatformPortal, PlatformStats } from './types';

interface Spinner {
  node: THREE.Object3D;
  axis: THREE.Vector3;
  speed: number;
}

/** GLB contract: `axis` is a Blender-local axis name; convert to three.js local space. */
function resolveSpinAxis(node: THREE.Object3D): THREE.Vector3 {
  const u = node.userData as { spinAxis?: number[]; axis?: string };
  if (Array.isArray(u.spinAxis) && u.spinAxis.length === 3) return new THREE.Vector3(u.spinAxis[0], u.spinAxis[1], u.spinAxis[2]).normalize();
  const a = typeof u.axis === 'string' ? u.axis.toUpperCase() : 'Z';
  if (a === 'X') return new THREE.Vector3(1, 0, 0);
  if (a === 'Y') return new THREE.Vector3(0, 0, -1);
  return new THREE.Vector3(0, 1, 0);
}

function collectSpinners(root: THREE.Object3D): Spinner[] {
  const out: Spinner[] = [];
  root.traverse((o) => {
    if (!/^spin/i.test(o.name) || /_tilt$/.test(o.name)) return;
    // only the top-most spin node of a chain (meshFromBuilder children are named "spin…:slot")
    if (o.parent && /^spin/i.test(o.parent.name) && !/_tilt$/.test(o.parent.name)) return;
    const speed = Number((o.userData as { speed?: number }).speed ?? 0.6);
    out.push({ node: o, axis: resolveSpinAxis(o), speed: Number.isFinite(speed) ? speed : 0.6 });
  });
  return out;
}

/** Re-point `light_strip` parts of an art model at the platform's power-driven strip material. */
function adoptPowerMaterials(root: THREE.Object3D, mats: PlatformMaterials): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const swap = (m: THREE.Material): THREE.Material => (m.name.replace(/\.\d+$/, '') === 'light_strip' ? mats.strip : m);
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

export async function buildPlatform(map: MapDef, ctx: WorldBuildContext, opts: PlatformOptions = {}): Promise<PlatformHandle> {
  const root = new THREE.Group();
  root.name = `platform:${map.id}`;
  const grid = new PlatformGrid(map);
  const power = new PowerState();
  const mats = createPlatformMaterials(ctx.materials, power);
  const kit = await loadKit(ctx.assets, mats, { forceProcedural: opts.forceProcedural });
  grid.padTop = kit.padTop;
  const seed = opts.seed ?? map.seed ?? hashString(map.id);

  // ── portals (dedupe gates that are both entrance and exit)
  const portalCells = new Set<number>();
  for (const p of [...map.entrances, ...map.exits]) if (grid.inside(p.x, p.z)) portalCells.add(grid.index(p.x, p.z));

  // ── deck
  const layout = assemblePlatform(grid, kit, ctx.materials.get('metal_dark'), {
    seed,
    pillarDepth: opts.pillarDepth ?? 10,
    groundHeightAt: opts.groundHeightAt,
    portalCells,
  });
  root.add(layout.group);

  // ── hearth
  const useGlb = !opts.forceProcedural;
  if (useGlb) await ctx.assets.preload(['hearth', 'portal_entrance', 'portal_exit']);
  const hearthFromGlb = useGlb && ctx.assets.has('hearth');
  const hearthObj = hearthFromGlb ? await ctx.assets.load('hearth') : buildHearthFallback(mats);
  if (hearthFromGlb) adoptPowerMaterials(hearthObj, mats);
  const hearthPos = new THREE.Vector3(grid.hearthX, grid.hearthLevel * LEVEL_H, grid.hearthZ);
  hearthObj.position.copy(hearthPos);
  root.add(hearthObj);
  hearthObj.updateMatrixWorld(true);
  const slotNodes: { i: number; p: THREE.Vector3 }[] = [];
  let hearthFx = hearthPos.clone().add(new THREE.Vector3(0, 3.5, 0));
  hearthObj.traverse((o) => {
    const mm = /^core_slot_?(\d+)/.exec(o.name);
    if (mm) slotNodes.push({ i: Number(mm[1]), p: o.getWorldPosition(new THREE.Vector3()) });
    if (o.name === 'fx_main') hearthFx = o.getWorldPosition(new THREE.Vector3());
  });
  slotNodes.sort((a, b) => a.i - b.i);
  let coreSlots = slotNodes.map((s) => s.p);
  const needSlots = Math.max(map.coreCount, 1);
  if (coreSlots.length < needSlots) {
    const n = Math.max(needSlots, HEARTH_SLOT_COUNT);
    coreSlots = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      coreSlots.push(new THREE.Vector3(hearthPos.x + Math.cos(a) * 2.25, hearthPos.y + 1.3, hearthPos.z + Math.sin(a) * 2.25));
    }
  }
  const spinners = collectSpinners(hearthObj);
  const mergedGeos = mergeStatic(hearthObj, (o) => /^spin/i.test(o.name));

  // ── portals
  const rifts = { entrance: createRiftMaterial('entrance'), exit: createRiftMaterial('exit') };
  const portals: Record<string, PlatformPortal> = {};
  const entrances: Record<string, THREE.Vector3> = {};
  const exits: Record<string, THREE.Vector3> = {};
  const portalsFromGlb = useGlb && ctx.assets.has('portal_entrance') && ctx.assets.has('portal_exit');
  const portalLights: THREE.PointLight[] = [];
  const byCell = new Map<number, PlatformPortal>();
  const placePortal = async (p: MapPortal, kind: 'entrance' | 'exit'): Promise<PlatformPortal> => {
    const cell = grid.inside(p.x, p.z) ? grid.index(p.x, p.z) : -1;
    const shared = byCell.get(cell);
    if (shared) return shared;
    const dl = Math.hypot(p.dir.x, p.dir.z) || 1;
    const dir = new THREE.Vector3(p.dir.x / dl, 0, p.dir.z / dl);
    const y = grid.levelAt(p.x, p.z) * LEVEL_H;
    const position = new THREE.Vector3((p.x + 0.5) * CELL, y, (p.z + 0.5) * CELL).addScaledVector(dir, CELL / 2 + 0.28);
    const glbName = kind === 'entrance' ? 'portal_entrance' : 'portal_exit';
    const fromGlb = useGlb && ctx.assets.has(glbName);
    const object = fromGlb ? await ctx.assets.load(glbName) : buildPortalFallback(kind, mats, rifts[kind]);
    object.position.copy(position);
    object.rotation.y = Math.atan2(-dir.x, -dir.z); // model faces +Z → face into the map
    root.add(object);
    object.updateMatrixWorld(true);
    let fx = position.clone().add(new THREE.Vector3(0, 2.5, 0));
    object.traverse((o) => { if (o.name === 'fx_main') fx = o.getWorldPosition(new THREE.Vector3()); });
    if (fromGlb) {
      // the rift itself is ours: a swirling membrane hung at the model's fx_main
      const box = new THREE.Box3().setFromObject(object);
      const size = box.getSize(new THREE.Vector3());
      const span = Math.max(3, Math.max(Math.abs(dir.x) > 0.5 ? size.z : size.x, 3) * 0.72);
      const rift = new THREE.Mesh(new THREE.PlaneGeometry(span, Math.max(3, size.y * 0.86)), rifts[kind]);
      rift.name = 'rift';
      rift.position.copy(object.worldToLocal(fx.clone()));
      rift.renderOrder = 4;
      object.add(rift);
    }
    const light = new THREE.PointLight(kind === 'entrance' ? new THREE.Color(1.0, 0.25, 0.85) : new THREE.Color(0.5, 0.35, 1.0), 70, 18, 1.6);
    light.name = `portal_light_${p.id}`;
    light.position.copy(fx).addScaledVector(dir, -1.2);
    root.add(light);
    portalLights.push(light);
    const portal: PlatformPortal = { id: p.id, kind, position, fx, dir, object };
    byCell.set(cell, portal);
    return portal;
  };
  for (const e of map.entrances) {
    const p = await placePortal(e, 'entrance');
    portals[e.id] = p;
    entrances[e.id] = p.position.clone();
  }
  for (const x of map.exits) {
    const p = await placePortal(x, 'exit');
    if (!portals[x.id]) portals[x.id] = p;
    exits[x.id] = p.position.clone();
  }

  // ── static scenery: levels of detail in the main view, one merged caster for the shadows
  const lods = new StaticLods();
  const shadows = new ShadowBake(ctx.quality);
  root.updateMatrixWorld(true);
  const addStatic = (o: THREE.Object3D, moving = false): void => {
    const spin = moving || spinners.some((s) => s.node === o);
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.name !== 'rift') {
      if (!spin) shadows.add(mesh);
      lods.add(mesh);
    }
    for (const c of o.children) addStatic(c, spin);
    if (!spin) o.matrixAutoUpdate = false;
  };
  addStatic(layout.group);
  addStatic(hearthObj);
  for (const p of byCell.values()) addStatic(p.object);
  void shadows.finish(root);
  // each gyro ring of the Hearth casts through one merged mesh that turns with it
  const ringShadows: ShadowBake[] = [];
  hearthObj.traverse((o) => {
    if (!/^spin/i.test(o.name) || (o as THREE.Mesh).isMesh) return;
    const bake = new ShadowBake(ctx.quality);
    const collect = (c: THREE.Object3D): void => {
      if (c !== o && /^spin/i.test(c.name) && !(c as THREE.Mesh).isMesh) return;
      if ((c as THREE.Mesh).isMesh) bake.add(c as THREE.Mesh);
      c.children.forEach(collect);
    };
    collect(o);
    ringShadows.push(bake);
    void bake.finish(o);
  });

  // ── lights, guides, overlays
  const guides = buildGuides(grid, power);
  root.add(guides.mesh);
  const sites = new SiteOverlay(grid, layout.sites, kit, power);
  root.add(sites.group);
  const buildGrid = new BuildGridOverlay(grid);
  root.add(buildGrid.group);
  const lights = new PlatformLights(layout.lamps, grid, power, {
    quality: ctx.quality,
    focus: () => ctx.engine.cameraRig.target,
    hearth: hearthFx.clone(),
    maxLamps: opts.lightBudget === undefined ? undefined : Math.max(2, opts.lightBudget - portalLights.length - 1),
  });
  root.add(lights.group);

  // ── footprint
  let minCx = Infinity, minCz = Infinity, maxCx = -Infinity, maxCz = -Infinity;
  for (let cz = 0; cz < grid.height; cz++) for (let cx = 0; cx < grid.width; cx++) {
    if (!grid.solid[grid.index(cx, cz)]) continue;
    minCx = Math.min(minCx, cx); maxCx = Math.max(maxCx, cx);
    minCz = Math.min(minCz, cz); maxCz = Math.max(maxCz, cz);
  }
  if (!Number.isFinite(minCx)) { minCx = 0; minCz = 0; maxCx = -1; maxCz = -1; }
  const baseY = grid.minLevel * LEVEL_H;
  const footprint: PlatformFootprint = {
    minX: minCx * CELL, minZ: minCz * CELL, maxX: (maxCx + 1) * CELL, maxZ: (maxCz + 1) * CELL,
    cells: grid.solid.slice(),
    width: grid.width, height: grid.height, cellSize: CELL,
    levels: grid.level.slice(),
    baseY,
    undersideY: baseY - SKIRT_H - 1.2,
    overhang: EDGE_OVERHANG,
    pillars: layout.pillarTops,
  };

  const stats: PlatformStats = {
    drawCalls: layout.stats.drawCalls,
    instances: layout.stats.instances,
    triangles: layout.stats.triangles,
    realLights: lights.realLightCount + portalLights.length,
    lampPosts: layout.lamps.length,
    glbPieces: kit.glbPieces,
    hearthFromGlb,
    portalsFromGlb,
  };

  let disposed = false;
  let lastOpts: { occupied?: Set<number>; hover?: { cx: number; cz: number; ok: boolean } | null } | undefined;
  let gridOn = false;
  const isInternalOccupied = (cell: number): boolean => sites.isOccupied(cell);

  const handle: PlatformHandle = {
    root,
    grid,
    portals,
    footprint,
    stats,
    anchors: { hearth: hearthPos.clone(), coreSlots, entrances, exits },
    fxAnchors: { vents: layout.vents, lamps: layout.lamps.map((l) => l.pos.clone()), hearthFx },
    get power(): number {
      return power.level;
    },
    cellToWorld: (cx, cz) => grid.cellToWorld(cx, cz),
    heightAt: (x, z) => grid.heightAt(x, z),
    pickCell: (ray) => grid.pickCell(ray),
    isOnPlatform: (x, z) => grid.isSolid(Math.floor(x / CELL), Math.floor(z / CELL)),
    setPower(level: number): void {
      power.set(level);
    },
    showBuildGrid(on, o): void {
      gridOn = on;
      lastOpts = o;
      buildGrid.show(on, o, isInternalOccupied);
    },
    setCellOccupied(cx, cz, occupied): void {
      if (!grid.inside(cx, cz)) return;
      sites.setOccupied(grid.index(cx, cz), occupied);
      if (gridOn) buildGrid.show(true, lastOpts, isInternalOccupied);
    },
    update(dt: number, elapsed: number): void {
      if (disposed) return;
      power.update(dt, elapsed);
      ctx.materials.uniforms.powerLevel.value = power.level;
      lights.update(dt);
      lods.update(dt);
      sites.update(dt, elapsed);
      buildGrid.update(dt, elapsed);
      rifts.entrance.uniforms.uTime.value = elapsed;
      rifts.exit.uniforms.uTime.value = elapsed;
      // gimbal rings slow down as the Hearth loses power
      const spin = dt * (0.2 + 0.8 * power.level);
      for (const s of spinners) s.node.rotateOnAxis(s.axis, s.speed * spin);
      // rift lights breathe
      for (let i = 0; i < portalLights.length; i++) portalLights[i].intensity = 70 * (0.8 + 0.2 * Math.sin(elapsed * 2.3 + i * 1.7));
    },
    settle(): void {
      power.snap(power.target);
      ctx.materials.uniforms.powerLevel.value = power.level;
      buildGrid.settle();
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      shadows.dispose();
      for (const r of ringShadows) r.dispose();
      lods.dispose();
      for (const g of mergedGeos) g.dispose();
      guides.dispose();
      sites.dispose();
      buildGrid.dispose();
      lights.dispose();
      layout.dispose();
      kit.dispose();
      for (const l of portalLights) { l.removeFromParent(); l.dispose(); }
      const own = new Set<THREE.Material>([mats.strip, mats.lamp, mats.hearth, rifts.entrance, rifts.exit]);
      for (const obj of [hearthObj, ...Object.values(portals).map((p) => p.object)]) {
        if (obj.userData.proceduralFallback) {
          obj.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (mesh.isMesh) mesh.geometry.dispose();
          });
        }
        obj.removeFromParent();
      }
      for (const m of own) m.dispose();
      mats.dispose();
      root.removeFromParent();
    },
  };
  return handle;
}
