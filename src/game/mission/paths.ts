/** Direction of the enemy route near a point — the default orientation of the Orbital Lance strip. */
import type { Vec2 } from '../../core/types';
import type { Sim } from '../../sim';

/** Unit direction of the polyline segment closest to (x, z); null when there are no segments. */
export function nearestPathDir(paths: readonly (readonly Vec2[])[], x: number, z: number, out: Vec2): Vec2 | null {
  let best = Infinity;
  for (const p of paths) for (let i = 1; i < p.length; i++) {
    const ax = p[i - 1].x, az = p[i - 1].z;
    const bx = p[i].x, bz = p[i].z;
    const dx = bx - ax, dz = bz - az;
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = (ax + dx * t - x) ** 2 + (az + dz * t - z) ** 2;
    if (d < best) {
      best = d;
      // smooth over the neighbouring segments so the strip does not flip on single grid steps
      const q = p[Math.min(p.length - 1, i + 1)], r = p[Math.max(0, i - 2)];
      const sx = q.x - r.x, sz = q.z - r.z;
      const l = Math.hypot(sx, sz);
      const n = Math.sqrt(l2);
      out.x = l > 1e-6 ? sx / l : dx / n;
      out.z = l > 1e-6 ? sz / l : dz / n;
    }
  }
  return best < Infinity ? out : null;
}

/** Routes of every entrance plus the exit route, recomputed only when the maze changes. */
export function createPathCache(sim: Sim): () => Vec2[][] {
  let version = -1;
  let paths: Vec2[][] = [];
  return () => {
    if (version !== sim.state.pathVersion) {
      version = sim.state.pathVersion;
      paths = [...sim.options.map.entrances.map((e) => sim.pathPreview(e.id)), sim.exitPreview()];
    }
    return paths;
  };
}
