/** Stills to choose a camera by: one moment, several places. --set what=marks|late */
import { openPlan, openRule } from './staging.mjs';
export const options = { name: 'sc-look', size: '540x960', ai: 'none', maxMinutes: 40 };

export default async function (s) {
  const until = (t) => s.until((v) => window.__game.sim.state.time >= v, { arg: t, every: 1, timeout: 900 });
  const shots = async (label, cams) => {
    await s.pause(true);
    for (const [i, c] of cams.entries()) {
      await s.camera.set(c);
      await s.wait(0.1);
      await s.page.screenshot({ path: `videos/raw/short-cores/look/${label}-${i}.png`, clip: { x: 0, y: 0, width: s.W, height: s.H } });
    }
    s.log(`    ${label}`);
    await s.pause(false);
  };
  if (s.set.what !== 'late') {
    await openPlan(s);
    const home = await s.camera.state();
    s.log(`    default camera ${JSON.stringify(home)}`);
    const sentry = [40, 80, 120, 160, 200, 240, 300].map((d) => ({ at: { cell: [9, 8] }, distance: 12, pitch: 22, yaw: home.yaw + d }));
    const crowd = () => s.sim((g) => { let best = null, n = -1; for (const e of g.state.enemies) { const k = g.state.enemies.filter((o) => Math.hypot(o.x - e.x, o.z - e.z) < 9).length; if (k > n) { n = k; best = e; } } return best && { x: best.x, z: best.z, n }; });
    await s.fast(() => until(196));
    await until(201); await shots('mk1', sentry);
    for (const t of [336, 341, 346, 351]) {
      await s.fast(() => until(t - 1)); await until(t);
      const c = await crowd(); s.log(`    ${t}: ${JSON.stringify(c)}`);
      const at = { x: c.x, z: c.z };
      await shots(`flood${t}`, [{ at, distance: 24, pitch: 34, yaw: home.yaw }, { at, distance: 34, pitch: 40, yaw: home.yaw }, { at, distance: 24, pitch: 28, yaw: home.yaw + 90 }, { at, distance: 24, pitch: 28, yaw: home.yaw + 180 }, { at, distance: 24, pitch: 28, yaw: home.yaw + 270 }]);
    }
    await s.fast(() => until(366)); await until(368); await shots('mk2', sentry);
    await s.fast(() => until(427)); await until(430.5); await shots('mk3', sentry);
  }
  if (s.set.what !== 'marks') {
    await openRule(s);
    const home = await s.camera.state();
    await s.fast(() => until(261));
    await until(261.7);
    const late = await s.sim((g) => g.state.enemies.filter((e) => e.carrying === 0).sort((a, b) => b.goalDist - a.goalDist)[0].id);
    const at = { enemy: late };
    for (const t of [262, 262.9, 263.8, 265, 266.5]) {
      await until(t);
      await shots(`late${t}`, [{ at, distance: 20, pitch: 58, yaw: home.yaw }, { at, distance: 26, pitch: 66, yaw: home.yaw }, { at, distance: 16, pitch: 22, yaw: home.yaw + 90 }, { at, distance: 16, pitch: 22, yaw: home.yaw - 90 }, { at, distance: 16, pitch: 30, yaw: home.yaw + 180 }, { at, distance: 18, pitch: 50, yaw: home.yaw + 60 }]);
    }
  }
}
