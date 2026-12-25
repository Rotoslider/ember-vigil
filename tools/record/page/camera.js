/**
 * Scripted camera. Runs inside the game's page and takes the place of the camera rig's own update() while a move is on, so the
 * player's controls, the shake and the focus distance of the picture stay what they are. release() hands the camera back.
 */
(() => {
  const eng = () => window.__app?.services.engine;
  const DEG = Math.PI / 180;
  const game = () => window.__game;
  let move = null, own = null, baseFov = 0;
  const last = { x: 0, y: 0, z: 0 };

  /** Where something is right now, or null when it is gone. */
  function locate(at) {
    const cam = eng().camera, v = cam.position.clone();
    const g = game();
    if (!at) return null;
    if (typeof at === 'object' && 'x' in at) return { x: at.x, y: at.y ?? g?.world.heightAt(at.x, at.z) ?? 0, z: at.z };
    if (!g) return { x: 0, y: 0, z: 0 };
    const s = g.sim.state;
    const cell = (cx, cz, up = 0) => { const x = (cx + 0.5) * 4, z = (cz + 0.5) * 4; return { x, y: g.world.heightAt(x, z) + up, z }; };
    if (at === 'hearth') { const h = g.world.anchors.hearth; return { x: h.x, y: h.y + 2, z: h.z }; }
    if (at === 'entrance' || at === 'exit') { const p = Object.values(g.world.anchors[at === 'exit' ? 'exits' : 'entrances'])[0]; return { x: p.x, y: p.y + 2, z: p.z }; }
    if (at.cell) return cell(at.cell[0], at.cell[1], at.up ?? 0);
    if (at.tower !== undefined) {
      const t = typeof at.tower === 'number' ? s.towers.find((k) => k.id === at.tower) : at.tower === 'last' ? s.towers.at(-1) : s.towers.find((k) => k.kind === at.tower) ?? s.towers[0];
      return t ? cell(t.cx, t.cz, at.up ?? 2) : null;
    }
    if (at.enemy !== undefined) {
      const kind = at.enemy;
      if (at.id === undefined || !s.enemies.some((e) => e.id === at.id)) {
        // stay with one until it dies; then the one nearest to where the camera looks
        if (at.id !== undefined && at.once) return null;
        const of = s.enemies.filter((e) => e.hp > 0 && (typeof kind === 'number' ? e.id === kind : kind === 'any' || kind === 'carrier' ? (kind === 'any' || e.carrying > 0) : e.kind === kind));
        const near = at.id === undefined ? null : last;
        at.id = (near ? of.sort((a, b) => Math.hypot(a.x - near.x, a.z - near.z) - Math.hypot(b.x - near.x, b.z - near.z)) : of)[0]?.id;
      }
      return at.id !== undefined && g.view.ctx.query.enemies.position(at.id, v) ? { x: v.x, y: v.y + (at.up ?? 1.2), z: v.z } : null;
    }
    if (at.core !== undefined) return g.view.ctx.query.actors.corePosition(s.cores[at.core]?.id ?? at.core, v) ? { x: v.x, y: v.y, z: v.z } : null;
    return null;
  }

  const EASE = {
    linear: (t) => t, smooth: (t) => t * t * t * (t * (6 * t - 15) + 10), in: (t) => t * t * t, out: (t) => 1 - (1 - t) ** 3,
    /** Up to speed in the first fifth, slowing down in the last: a crane, not a rubber band. */
    crane: (t) => { const a = 0.2, v = 1 / (1 - a); return t < a ? (v * t * t) / (2 * a) : t > 1 - a ? 1 - (v * (1 - t) * (1 - t)) / (2 * a) : v * (t - a / 2); },
  };
  /** Through every key without a jerk, and without shooting over a key (monotone cubic). */
  function curve(ts, vs, t) {
    const n = ts.length;
    if (n === 1 || t <= ts[0]) return vs[0];
    if (t >= ts[n - 1]) return vs[n - 1];
    let i = 0;
    while (t > ts[i + 1]) i++;
    const slope = (k) => (vs[k + 1] - vs[k]) / (ts[k + 1] - ts[k]);
    const tan = (k) => {
      if (k === 0) return slope(0);
      if (k === n - 1) return slope(n - 2);
      const a = slope(k - 1), b = slope(k);
      if (a * b <= 0) return 0;
      const h0 = ts[k] - ts[k - 1], h1 = ts[k + 1] - ts[k];
      return (3 * (h0 + h1)) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b);
    };
    const h = ts[i + 1] - ts[i], x = (t - ts[i]) / h, x2 = x * x, x3 = x2 * x;
    return (2 * x3 - 3 * x2 + 1) * vs[i] + (x3 - 2 * x2 + x) * h * tan(i) + (3 * x2 - 2 * x3) * vs[i + 1] + (x3 - x2) * h * tan(i + 1);
  }

  /** Follows a point like a camera operator: no jolt when the target changes. `lag` = seconds behind. */
  function operator(from, lag) {
    const p = { ...from }, v = { x: 0, y: 0, z: 0 };
    return (to, dt) => {
      if (lag <= 0) return to;
      const w = 2 / lag, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
      for (const k of ['x', 'y', 'z']) { const d = p[k] - to[k], q = (v[k] + w * d) * dt; v[k] = (v[k] - w * q) * e; p[k] = to[k] + (d + q) * e; }
      return { ...p };
    };
  }

  function put(rig, p, dt) {
    const cam = eng().camera;
    rig.target.set(p.x, p.y, p.z);
    rig.distance = p.distance;
    rig.yaw = p.yaw * DEG;
    rig.pitch = p.pitch * DEG;
    // where the rig would go by itself: here, so that a release does not jump
    rig.goal.set(p.x, p.y, p.z);
    rig.goalDist = p.distance;
    rig.goalYaw = rig.yaw;
    rig.pitchOffset = rig.pitch - rig.basePitch(p.distance);
    if (p.fov && Math.abs(cam.fov - p.fov) > 1e-4) { cam.fov = p.fov; cam.updateProjectionMatrix(); }
    Object.assign(last, { x: p.x, y: p.y, z: p.z });
    rig.apply(dt);
  }
  const current = () => { const r = eng().rig, s = r.getState(); return { x: s.x, y: s.y, z: s.z, distance: s.distance, yaw: s.yawDeg, pitch: s.pitchDeg, fov: eng().camera.fov }; };

  function hook() {
    const e = eng(), rig = e.rig;
    if (own?.rig === rig) return;
    own = { rig, update: rig.update };
    baseFov ||= e.camera.fov;
    rig.update = function (dt) { if (move) move.run(rig, dt); else own.update.call(rig, dt); };
  }

  window.__cam = {
    current, locate,
    get busy() { return move !== null && !move.done; },
    /**
     * keys: [{ t, at, distance, yaw, pitch, fov }]; what a key leaves out stays as in the key before (the first key starts from
     * the camera as it is). Angles in degrees; yaw may go past 360 for several turns.
     */
    path(keys, { ease = 'crane', lag = 0 } = {}) {
      hook();
      const start = current();
      let prev = { at: { x: start.x, y: start.y, z: start.z }, ...start };
      const list = keys.map((k) => {
        const out = { ...prev, ...k, at: k.at ?? prev.at };
        // the short way round, unless the script says otherwise
        if (k.yaw !== undefined && !k.turns) out.yaw = prev.yaw + ((((k.yaw - prev.yaw) % 360) + 540) % 360) - 180;
        if (k.turn !== undefined) out.yaw = prev.yaw + k.turn;
        prev = out;
        return out;
      });
      if (list[0].t > 0) list.unshift({ t: 0, at: { x: start.x, y: start.y, z: start.z }, ...start });
      const ts = list.map((k) => k.t), total = ts.at(-1);
      const seen = list.map(() => null);
      let t = 0, held = null, op = null;
      move = {
        done: false,
        run(rig, dt) {
          t += dt;
          const u = total > 0 ? EASE[ease](Math.min(1, t / total)) * total : 0;
          const pts = list.map((k, i) => (seen[i] = locate(k.at) ?? seen[i] ?? held ?? start));
          const c = (f) => curve(ts, list.map((k) => k[f]), u);
          let p = { x: curve(ts, pts.map((q) => q.x), u), y: curve(ts, pts.map((q) => q.y), u), z: curve(ts, pts.map((q) => q.z), u) };
          op ??= operator(p, lag);
          p = op(p, dt);
          held = p;
          put(rig, { ...p, distance: c('distance'), yaw: c('yaw'), pitch: c('pitch'), fov: c('fov') }, dt);
          if (t >= total) this.done = true;
        },
      };
    },
    /** Round and round something, or beside it: `speed` in degrees per second. Eases in from where the camera is. */
    orbit({ at = 'hearth', distance, pitch, speed = 6, yaw, fov, lag = 0.6, blend = 1.6 } = {}) {
      hook();
      const from = current(), op = operator({ x: from.x, y: from.y, z: from.z }, Math.max(lag, 0));
      let t = 0, held = { x: from.x, y: from.y, z: from.z }, seen = null, turned = yaw ?? from.yaw;
      move = {
        done: true,
        run(rig, dt) {
          t += dt;
          const w = blend > 0 ? EASE.smooth(Math.min(1, t / blend)) : 1;
          turned += speed * dt * w;
          seen = locate(at) ?? seen ?? held;
          const mix = (a, b) => (b === undefined ? a : a + (b - a) * w);
          held = op(seen, dt);
          const short = yaw === undefined ? turned : from.yaw + ((((turned - from.yaw) % 360) + 540) % 360 - 180) * w;
          put(rig, { ...held, distance: mix(from.distance, distance), yaw: yaw === undefined || w >= 1 ? turned : short, pitch: mix(from.pitch, pitch), fov: mix(from.fov, fov) }, dt);
        },
      };
    },
    /** Back to the player's camera, gliding when the lens or the place has changed. */
    release() {
      move = null;
      const cam = eng().camera;
      if (baseFov && cam.fov !== baseFov) { cam.fov = baseFov; cam.updateProjectionMatrix(); }
    },
  };
})();
