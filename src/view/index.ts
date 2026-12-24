/**
 * Mission view facade: assembles the view systems (enemies, towers, actors, feedback) and drives
 * them each frame. Systems are discovered by directory, so the view keeps working while some of
 * them do not exist yet (their lookups fall back to estimates from sim state).
 */
import * as THREE from 'three';
import type { Sim, SimEvent } from '../sim';
import type {
  ActorQuery, EnemyQuery, FrameInfo, InteractionState, MissionViewApi, TowerQuery, ViewContext, ViewSystem,
} from './types';

export type * from './types';

export const VIEW_SYSTEMS = ['enemies', 'towers', 'actors', 'feedback'] as const;
export type ViewSystemName = (typeof VIEW_SYSTEMS)[number];

type SystemModule = Record<string, unknown>;
const MODULES = import.meta.glob<SystemModule>('./{enemies,towers,actors,feedback}/index.ts');

const FACTORY: Record<ViewSystemName, string> = {
  enemies: 'createEnemySystem',
  towers: 'createTowerSystem',
  actors: 'createActorSystem',
  feedback: 'createFeedbackSystem',
};

function fallbackQueries(sim: Sim): { enemies: EnemyQuery; towers: TowerQuery; actors: ActorQuery } {
  const enemy = (id: number) => sim.state.enemies.find((e) => e.id === id);
  const tower = (id: number) => sim.state.towers.find((t) => t.id === id);
  return {
    enemies: {
      position(id, out) { const e = enemy(id); if (!e) return false; out.set(e.x, e.y, e.z); return true; },
      anchor(id, _name, out) { const e = enemy(id); if (!e) return false; out.set(e.x, e.y + e.radius, e.z); return true; },
      pick() { return 0; },
    },
    towers: {
      muzzle(id, _i, out) { const t = tower(id); if (!t) return false; out.set(t.x, t.y + 2.5, t.z); return true; },
      anchor(id, _n, out) { const t = tower(id); if (!t) return false; out.set(t.x, t.y + 3, t.z); return true; },
      pick(ray) {
        let best = 0, bestD = Infinity;
        const c = new THREE.Vector3();
        for (const t of sim.state.towers) {
          c.set(t.x, t.y + 1.5, t.z);
          const d = ray.distanceSqToPoint(c);
          if (d < 4 && d < bestD) { bestD = d; best = t.id; }
        }
        return best;
      },
    },
    actors: {
      corePosition(id, out) { const c = sim.state.cores.find((k) => k.id === id); if (!c) return false; out.set(c.x, c.y, c.z); return true; },
      dronePosition(id, out) { const d = sim.state.drones.find((k) => k.id === id); if (!d) return false; out.set(d.x, d.y, d.z); return true; },
    },
  };
}

export interface MissionViewOptions {
  /** Restrict which systems are created (default: every system that exists). */
  systems?: readonly ViewSystemName[];
}

export type MissionViewDeps = Omit<ViewContext, 'query' | 'root'>;

export async function createMissionView(deps: MissionViewDeps, opts: MissionViewOptions = {}): Promise<MissionViewApi> {
  const root = new THREE.Group();
  root.name = 'missionView';
  deps.engine.scene.add(root);
  const ctx: ViewContext = { ...deps, root, query: fallbackQueries(deps.sim) };
  const interaction: InteractionState = {
    placing: null, aiming: null, hoverCell: null, hoverPoint: null, aimDir: null,
    placeOk: false, placeReason: null, selectedTowerId: 0, hoverTowerId: 0,
  };

  const systems: { name: ViewSystemName; sys: ViewSystem }[] = [];
  let feedback: { setInteraction(s: InteractionState): void } | null = null;
  const wanted = opts.systems ?? VIEW_SYSTEMS;
  for (const name of VIEW_SYSTEMS) {
    if (!wanted.includes(name)) continue;
    const loader = MODULES[`./${name}/index.ts`];
    if (!loader) continue;
    try {
      const mod = await loader();
      const factory = mod[FACTORY[name]] as ((c: ViewContext) => ViewSystem & { query?: unknown; setInteraction?: (s: InteractionState) => void }) | undefined;
      if (typeof factory !== 'function') { console.warn(`[view] ${name}: ${FACTORY[name]} not exported`); continue; }
      const sys = factory(ctx);
      if (name === 'enemies' && sys.query) ctx.query.enemies = sys.query as EnemyQuery;
      if (name === 'towers' && sys.query) ctx.query.towers = sys.query as TowerQuery;
      if (name === 'actors' && sys.query) ctx.query.actors = sys.query as ActorQuery;
      if (name === 'feedback' && sys.setInteraction) feedback = { setInteraction: sys.setInteraction.bind(sys) };
      systems.push({ name, sys });
    } catch (e) {
      console.warn(`[view] ${name} system failed to load`, e);
    }
  }

  const v = new THREE.Vector3();
  const guard = (name: string, fn: () => void): void => {
    try { fn(); } catch (e) { console.error(`[view] ${name} threw`, e); }
  };

  return {
    ctx,
    interaction,
    async init(onProgress) {
      let done = 0;
      await Promise.all(systems.map(async ({ name, sys }) => {
        try { await sys.init(); } catch (e) { console.error(`[view] ${name} init failed`, e); }
        onProgress?.(++done, systems.length);
      }));
    },
    frame(events: readonly SimEvent[], frame: FrameInfo) {
      feedback?.setInteraction(interaction);
      if (events.length) for (const { name, sys } of systems) guard(`${name}.onEvents`, () => sys.onEvents(events, frame));
      for (const { name, sys } of systems) guard(`${name}.update`, () => sys.update(frame));
    },
    resync() {
      for (const { name, sys } of systems) guard(`${name}.resync`, () => sys.resync());
    },
    pickTower: (ray) => ctx.query.towers.pick(ray),
    towerScreenPos(towerId) {
      if (!ctx.query.towers.anchor(towerId, 'fx_main', v)) return null;
      v.project(ctx.engine.camera);
      if (v.z < -1 || v.z > 1) return null;
      const el = ctx.engine.canvas;
      return { x: (v.x * 0.5 + 0.5) * el.clientWidth, y: (-v.y * 0.5 + 0.5) * el.clientHeight };
    },
    dispose() {
      for (const { name, sys } of systems) guard(`${name}.dispose`, () => sys.dispose());
      deps.engine.scene.remove(root);
    },
  };
}
