/** Turns the player's pointer state into holograms: placement, selection, hover, routes and ability aiming. */
import * as THREE from 'three';
import { CELL } from '../../core/types';
import type { TowerKind } from '../../core/types';
import { clamp01, damp } from '../../core/util';
import { ABILITIES, TOWERS, mutatorEffects, resolveEffects, techEffects } from '../../data';
import type { TowerState } from '../../sim';
import { stateColors } from '../shared/palette';
import type { FrameInfo, InteractionState, ViewContext } from '../types';
import { PlacementGhost } from './ghost';
import { Label, TargetMark, refusalText } from './marks';
import { RoutePreview } from './routes';
import { COLOR } from './shared';
import { TacticalOverlay } from './tactical';

const R_MAIN = 0, R_HOVER = 1, R_EXTRA = 2, R_EXTRA2 = 3;
const B_SELECT = 0, B_HOVER = 1, B_PLACE = 2;
const WALKABLE = '=oEXGH';

export class Interaction {
  private state: InteractionState | null = null;
  private readonly tac: TacticalOverlay;
  private readonly routes: RoutePreview;
  private readonly ghost: PlacementGhost;
  private readonly label: Label;
  private readonly target: TargetMark;
  private readonly rangeMult: number;
  private readonly cell = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();
  private readonly dir = { x: 1, z: 0 };
  private gridOn = false;
  private gridKey = -1;
  private cellsKey = '';
  private ringR = 0;
  private ringA = 0;
  private selectedA = 0;
  private hoverA = 0;
  private aimA = 0;
  private cellA = 0;
  private lastPlacing: TowerKind | null = null;

  constructor(private readonly ctx: ViewContext) {
    this.tac = new TacticalOverlay(ctx);
    this.routes = new RoutePreview(ctx);
    this.ghost = new PlacementGhost(ctx);
    this.label = new Label(ctx.root);
    this.target = new TargetMark(ctx);
    const o = ctx.sim.options;
    this.rangeMult = resolveEffects([...mutatorEffects(o.mutators), ...techEffects(o.tech)]).towerRangeMult;
  }

  init(): void {
    this.ghost.preload(this.ctx.sim.options.allowedTowers);
  }
  set(state: InteractionState): void {
    this.state = state;
  }

  private tower(id: number): TowerState | null {
    if (id <= 0) return null;
    for (const t of this.ctx.sim.state.towers) if (t.id === id) return t;
    return null;
  }

  update(f: FrameInfo): void {
    const s = this.state;
    const time = this.ctx.engine.elapsed;
    const { ok: good, refused: bad } = stateColors(this.ctx.settings).build;
    const playing = this.ctx.sim.state.outcome === 'playing';
    const placing = playing ? s?.placing ?? null : null;
    const aiming = playing && !placing ? s?.aiming ?? null : null;

    this.updateGrid(s, placing);
    this.updatePlacement(f, time, s, placing, good, bad);
    this.updateSelection(f, time, s, placing !== null || aiming !== null);
    this.updateAiming(f, s, aiming);

    // Routes: bright while deciding where to build, a quiet reminder between waves.
    const w = this.ctx.sim.state.wave;
    this.routes.update(f.dt, time, !playing ? 0 : placing ? 1 : aiming ? 0 : w.inProgress ? 0 : 0.42);
    this.tac.update(time);
  }

  private updateGrid(s: InteractionState | null, placing: TowerKind | null): void {
    const { world } = this.ctx;
    if (!placing) {
      if (this.gridOn) world.showBuildGrid(false);
      this.gridOn = false;
      this.gridKey = -1;
      return;
    }
    const h = s?.hoverCell ?? null;
    const key = h ? (h.cz * world.map.width + h.cx) * 2 + (s?.placeOk ? 1 : 0) : -2;
    if (this.gridOn && key === this.gridKey) return;
    this.gridOn = true;
    this.gridKey = key;
    world.showBuildGrid(true, { hover: h ? { cx: h.cx, cz: h.cz, ok: s?.placeOk ?? false } : null });
  }

  private updatePlacement(f: FrameInfo, time: number, s: InteractionState | null, placing: TowerKind | null, good: string, bad: string): void {
    const { world, sim } = this.ctx;
    const h = placing ? s?.hoverCell ?? null : null;
    const ok = s?.placeOk ?? false;
    const color = ok ? good : bad;
    // Hovering an occupied cell shows the reason there, without a ghost stuck inside the tower.
    const occupied = h !== null && sim.towerAt(h.cx, h.cz) > 0;
    if (h) this.cell.copy(world.cellToWorld(h.cx, h.cz));
    this.ghost.update(f.dt, time, placing, h && !occupied ? this.cell : null, color, ok);

    if (h && !ok && s?.placeReason) {
      this.p.copy(this.cell);
      this.p.y += occupied ? 6 : 5.2;
      this.label.show(refusalText(s.placeReason), bad, this.p);
    } else this.label.hide();

    if (placing !== this.lastPlacing) {
      this.lastPlacing = placing;
      this.ringR = 0;
    }
    if (placing && h) {
      const lv = TOWERS[placing].levels[0];
      const range = lv.range * this.rangeMult;
      const min = lv.minRange ?? 0;
      this.ringR = damp(this.ringR, range, 14, f.dt);
      this.ringA = damp(this.ringA, 1, 14, f.dt);
      this.tac.ring(R_MAIN, this.cell.x, this.cell.z, this.ringR, color, this.ringA, 'range', min);
      this.tac.box(B_PLACE, this.cell.x, this.cell.z, CELL * 0.5 + 0.08 * Math.sin(time * 5), color, 1, !ok);
      this.coverCells(this.cell.x, this.cell.z, range, min, h.cz * 1000 + h.cx);
      this.cellA = damp(this.cellA, ok ? 0.9 : 0.3, 12, f.dt);
      this.tac.cells(color, this.cellA);
    } else {
      // Selection and aiming (which run next) switch back on what they need.
      this.tac.boxOff(B_PLACE);
      this.tac.ringOff(R_MAIN);
      this.tac.cells(color, 0);
      this.ringA = 0;
      this.cellA = 0;
    }
  }

  /** Light the cells enemies can walk on that fall inside the reach. */
  private coverCells(x: number, z: number, range: number, min: number, id: number): void {
    const key = `${id}|${range.toFixed(2)}|${min}`;
    if (key === this.cellsKey) return;
    this.cellsKey = key;
    const map = this.ctx.world.map;
    this.tac.setCells((cx, cz) => {
      if (!WALKABLE.includes(map.cells[cz][cx])) return 0;
      if (this.ctx.sim.towerAt(cx, cz) > 0) return 0;
      const d = Math.hypot((cx + 0.5) * CELL - x, (cz + 0.5) * CELL - z);
      return d > 1 && d <= range && d >= min ? 1 : 0; // the cell itself belongs to the ghost
    });
  }

  /** Is the range raised (Beacon, Overclock) or cut (spore fog) right now? */
  private rangeMark(t: TowerState): -1 | 0 | 1 {
    const own = TOWERS[t.kind].levels[t.level].range * this.rangeMult, k = own > 0 ? t.range / own : 1;
    return k > 1.01 ? 1 : k < 0.99 ? -1 : 0;
  }

  private updateSelection(f: FrameInfo, time: number, s: InteractionState | null, busy: boolean): void {
    const { query } = this.ctx;
    const sel = busy ? null : this.tower(s?.selectedTowerId ?? 0);
    const hov = busy ? null : this.tower(s?.hoverTowerId ?? 0);
    this.selectedA = damp(this.selectedA, sel ? 1 : 0, sel ? 12 : 18, f.dt);
    if (sel) {
      const def = TOWERS[sel.kind];
      this.ringR = damp(this.ringR, sel.range, 12, f.dt);
      this.tac.ring(R_MAIN, sel.x, sel.z, this.ringR, def.color, this.selectedA * 0.95, 'range', def.levels[sel.level].minRange ?? 0, this.rangeMark(sel));
      this.tac.box(B_SELECT, sel.x, sel.z, CELL * 0.54 + 0.07 * Math.sin(time * 3.2), '#ffffff', this.selectedA);
      this.coverCells(sel.x, sel.z, sel.range, def.levels[sel.level].minRange ?? 0, 1e6 + sel.id);
      this.tac.cells(def.color, this.selectedA * 0.5);
      const shootsAt = sel.targetId > 0 && query.enemies.anchor(sel.targetId, 'hit_center', this.q);
      if (shootsAt && (query.towers.muzzle(sel.id, 0, this.p) || query.towers.anchor(sel.id, 'fx_main', this.p))) {
        let size = 1.4;
        for (const e of this.ctx.sim.state.enemies) if (e.id === sel.targetId) { size = Math.max(1.1, e.radius * 1.35); break; }
        this.target.show(this.p, this.q, size, def.color, this.selectedA, time);
      } else this.target.hide();
    } else {
      this.target.hide();
      this.tac.boxOff(B_SELECT);
      if (!busy) this.ringR = 0;
    }
    const show = hov !== null && hov !== sel;
    this.hoverA = damp(this.hoverA, show ? 1 : 0, 16, f.dt);
    if (show && hov) {
      const def = TOWERS[hov.kind];
      this.tac.box(B_HOVER, hov.x, hov.z, CELL * 0.52, def.color, this.hoverA * 0.8);
      this.tac.ring(R_HOVER, hov.x, hov.z, hov.range, def.color, this.hoverA * 0.35, 'range', def.levels[hov.level].minRange ?? 0, this.rangeMark(hov));
    } else {
      this.tac.boxOff(B_HOVER);
      this.tac.ringOff(R_HOVER);
    }
  }

  private updateAiming(f: FrameInfo, s: InteractionState | null, aiming: InteractionState['aiming']): void {
    const { sim, world } = this.ctx;
    const h = world.anchors.hearth;
    if (s?.hoverPoint) this.aim.copy(s.hoverPoint);
    else if (s?.hoverCell) this.aim.copy(world.cellToWorld(s.hoverCell.cx, s.hoverCell.cz));
    const armed = aiming !== null && (aiming === 'recall_pulse' || !!(s?.hoverPoint || s?.hoverCell));
    this.aimA = damp(this.aimA, armed ? 1 : 0, 14, f.dt);
    this.tac.stripOff();
    this.tac.ringOff(R_EXTRA);
    this.tac.ringOff(R_EXTRA2);
    if (!aiming || !armed) return;
    if (aiming === 'orbital_lance') {
      const P = ABILITIES.orbital_lance.params;
      const d = s?.aimDir;
      const len = d ? Math.hypot(d.x, d.z) : 0;
      this.dir.x = d && len > 1e-4 ? d.x / len : 1;
      this.dir.z = d && len > 1e-4 ? d.z / len : 0;
      this.tac.strip(this.aim.x, this.aim.z, this.dir.x, this.dir.z, P.length, P.width, '#8fdcff', this.aimA);
      this.tac.ring(R_EXTRA, this.aim.x, this.aim.z, P.width * 0.9, '#8fdcff', this.aimA * 0.8, 'reticle');
    } else if (aiming === 'overclock') {
      const r = ABILITIES.overclock.params.radius;
      this.tac.ring(R_EXTRA, this.aim.x, this.aim.z, r, COLOR.amber, this.aimA, 'reticle');
      // The towers that would be boosted light up under the circle.
      let mask = 0;
      for (const t of sim.state.towers) if ((t.x - this.aim.x) ** 2 + (t.z - this.aim.z) ** 2 <= r * r) mask = (Math.imul(mask, 31) + t.id) | 0;
      const key = `oc${mask}`;
      if (key !== this.cellsKey) {
        this.cellsKey = key;
        const ax = this.aim.x, az = this.aim.z;
        this.tac.setCells((cx, cz) => (sim.towerAt(cx, cz) > 0 && Math.hypot((cx + 0.5) * CELL - ax, (cz + 0.5) * CELL - az) <= r ? 1 : 0));
      }
      this.tac.cells(COLOR.amber, this.aimA);
    } else {
      this.tac.ring(R_EXTRA, h.x, h.z, Math.hypot(world.map.width, world.map.height) * CELL * 0.8, COLOR.cyan, this.aimA, 'ping');
      // Mark the loose core closest to being taken.
      let best = Infinity;
      for (const c of sim.state.cores) {
        if (c.state === 'home' || c.state === 'carried' || c.state === 'lost') continue;
        const d = -Math.hypot(c.x - h.x, c.z - h.z);
        if (d < best) {
          best = d;
          this.p.set(c.x, c.y, c.z);
        }
      }
      if (best < Infinity) this.tac.ring(R_EXTRA2, this.p.x, this.p.z, 3.2 + 0.4 * Math.sin(this.ctx.engine.elapsed * 6), COLOR.gold, clamp01(this.aimA), 'reticle');
    }
  }

  resync(): void {
    this.routes.resync();
    this.ghost.resync();
    this.cellsKey = '';
    this.target.hide();
    this.label.hide();
  }
  dispose(): void {
    if (this.gridOn) this.ctx.world.showBuildGrid(false);
    this.tac.dispose();
    this.routes.dispose();
    this.ghost.dispose();
    this.label.dispose();
    this.target.dispose();
  }
}
