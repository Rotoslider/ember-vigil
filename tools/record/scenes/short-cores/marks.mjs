/**
 * short-cores V2: First Light defended by the plan of the long video. Clips: mk1, mk2, mk3 (one Sentry from one place, three marks)
 * and flood (wave 7, 112 Skitters into the Scorch).
 */
import { calmLights, openPlan } from './staging.mjs';
export const options = { name: 'sc-marks', size: '1080x1920', ai: 'none', maxMinutes: 40 };
const SENTRY = { at: { cell: [9, 8], up: 3.2 }, distance: 10.5, pitch: 22, yaw: 182 }; // from the front, where the barrels can be counted

export default async function (s) {
  await openPlan(s);
  await calmLights(s, Number(s.set.k ?? 0.4));
  const say = async (what) => s.log(`    ${what}: ${JSON.stringify(await s.sim((g) => ({ t: +g.state.time.toFixed(1), wave: g.state.wave.index + 1, units: g.state.wave.total_units, cores: g.state.cores.map((c) => c.state[0]).join(''), enemies: g.state.enemies.length, towers: g.state.towers.map((t) => `${t.kind} ${t.cx},${t.cz} ${t.level + 1}${t.targetId || t.firing ? '*' : ''}`), said: window.__said })))}`);
  const until = (t) => s.until((v) => window.__game.sim.state.time >= v, { arg: t, every: 1, timeout: 900 });
  const clip = async (name, from, to, start, move) => {
    if (s.set.clips && !s.set.clips.split('+').includes(name)) return;
    await s.fast(() => until(from - 5));
    await s.camera.set(start);
    await until(from);
    await s.record(name); await say(name);
    if (move) await move();
    await until(to);
    await s.cut(); await say(`end of ${name}`);
  };
  await clip('mk1', 200, 204, SENTRY);
  // The stream on the upper straight, close; then up and back until the whole flood and the flame are in the picture.
  const yaw = Number(s.set.yaw ?? 100);
  await clip('flood', 350, 356.5, { at: { x: 37.6, z: 9.7 }, distance: 17, pitch: 24, yaw }, () => s.camera.path([{ t: 0, at: { x: 37.6, z: 9.7 }, distance: 17, pitch: 24, yaw }, { t: 6, at: { x: 40, z: 17 }, distance: 50, pitch: 44, yaw: yaw + 12 }], { ease: 'smooth' }));
  await clip('mk2', 366, 370, SENTRY);
  await clip('mk3', 428, 432, SENTRY);
}
