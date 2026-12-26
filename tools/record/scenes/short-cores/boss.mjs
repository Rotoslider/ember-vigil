/**
 * short-cores V4: the Cantor on the Glacier. Two battles of the same mission.
 * boss-take: it walks up to the cage and off with three cores; the towers near it are gone by then (staging.mjs), so that nothing bleaches or covers it.
 * boss-fall: the bot plays to the end and brings it down on the last road; seen from far enough away that the flash of its fall does not fill the picture.
 * --set clips=take|fall, k=0.15,glare=0.5: softer lights and less glare of the lens in the fall
 */
import { bossAtTheCage, calmCores, calmLights } from './staging.mjs';
export const options = { name: 'sc-boss', size: '1080x1920', ai: 'none', maxMinutes: 60 };

export default async function (s) {
  const n = (k, d) => Number(s.set[k] ?? d);
  const want = (c) => !s.set.clips || s.set.clips.split('+').includes(c);
  if (want('take')) {
    const { say, has } = await bossAtTheCage(s);
    await calmLights(s);
    await calmCores(s, { idle: n('idle', 0.25), bloom: n('bloom', 0.5) });
    const at = { enemy: 'cantor' };
    const look = { at, distance: n('d1', 30), pitch: n('p1', 28), yaw: n('y1', 45) };
    await s.camera.set(look);
    await s.wait(0.2);
    await s.record('boss-take');
    await s.camera.orbit({ ...look, speed: 3, lag: 0.6, blend: 1 });
    await s.until(has(3), { every: 1, timeout: 60, what: 'three cores' });
    s.mark('cores'); await say('it has three');
    await s.wait(1.2);
    await s.camera.orbit({ at, distance: n('d2', 22), pitch: n('p2', 36), yaw: n('y2', 45), speed: 3, lag: 0.8, blend: 3 });
    await s.wait(9);
    await s.cut();
  }
  if (want('fall')) {
    await s.open(`/?save=0&unlock=all&nointro=1&mission=c2m3&diff=warden&seed=${s.set.seed ?? 9}&autoplay=competent`);
    await s.ready();
    await s.hud(false, 0);
    s.showPointer(false);
    await s.settings({ volumeVoice: 0, volumeMusic: 0, quality: 'ultra' });
    await calmLights(s, n('k', 0.4));
    if (s.set.glare) await calmCores(s, { idle: 1, bloom: n('glare') });
    await s.fast(() => s.until((k) => { const b = window.__game.sim.state.enemies.find((e) => e.kind === 'cantor'); window.__seen ||= !!b; return window.__seen && (!b || b.hp < b.maxHp * k); }, { arg: n('low', 0.09), every: 1, timeout: 2400, what: 'the Cantor nearly down' }));
    const f = { at: { enemy: 'cantor' }, distance: n('d3', 44), pitch: n('p3', 38), ...(s.set.y3 ? { yaw: n('y3') } : {}) };
    await s.camera.set(f);
    await s.wait(0.2);
    await s.camera.orbit({ ...f, speed: 5, lag: 0.8 });
    await s.wait(0.6);
    await s.record('boss-fall');
    await s.until(() => !window.__game.sim.state.enemies.some((e) => e.kind === 'cantor' && e.hp > 0), { every: 1, timeout: 120, what: 'its fall' });
    s.mark('fall');
    s.log(`    it fell: ${JSON.stringify(await s.sim((g) => ({ t: +g.state.time.toFixed(1), cores: g.state.cores.map((c) => c.state[0]).join('') })))}`);
    await s.wait(4);
    await s.cut();
  }
}
