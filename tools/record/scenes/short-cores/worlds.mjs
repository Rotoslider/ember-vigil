/** short-cores V3: a generated map in another biome, wave 8 or later. --set biome=dunes|caldera|orbital,seed=4242,wave=8,yaw=20
 * busy=6: wait until so many towers have a target; x=44,z=56: look there instead of at the enemy with the most guns on it;
 * k=0.4: lights of shots and white-outs at that strength; bloom=0.6: the glare of the lens. */
import { calmCores, calmLights } from './staging.mjs';
export const options = { name: 'sc-worlds', size: '1080x1920', ai: 'none', maxMinutes: 40 };

export default async function (s) {
  for (const biome of (s.set.biome ?? 'dunes+caldera+orbital').split('+')) {
    const { seed = 4242, wave = 8, yaw, distance = 36, pitch = 36, sec = 5, busy = 0, x, z, k = 1, bloom } = s.set;
    await s.open(`/?save=0&unlock=all&nointro=1&skirmish=1&biome=${biome}&size=medium&waves=15&diff=warden&seed=${seed}&autoplay=competent`);
    await s.ready();
    await s.hud(false, 0);
    s.showPointer(false);
    await s.settings({ volumeVoice: 0, volumeMusic: 0, quality: 'ultra' });
    await calmLights(s, Number(k));
    if (bloom) await calmCores(s, { idle: 1, bloom: Number(bloom) });
    await s.fast(() => s.until(([w, busy]) => { const { wave, enemies, towers } = window.__game.sim.state; return wave.index >= w - 1 && (busy ? enemies.length >= 8 && towers.filter((t) => t.targetId).length >= busy : enemies.filter((e) => e.goalDist > 0).length >= 10); }, { arg: [Number(wave), Number(busy)], timeout: 1500, every: busy ? 1 : 2, what: 'a full wave' }));
    // The middle of the fight: the enemy with the most guns on it.
    const fight = () => s.sim((g) => { const n = {}; for (const t of g.state.towers) if (t.targetId) n[t.targetId] = (n[t.targetId] ?? 0) + 1; const id = Number(Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0); return n[id] >= 2 ? id : 0; });
    let id = 0;
    for (let i = 0; x === undefined && i < 900 && !(id = await fight()); i++) await s.tick();
    const at = x !== undefined ? { x: Number(x), z: Number(z) } : await s.sim((g, k) => { const e = g.state.enemies.find((x) => x.id === k) ?? g.state.enemies[0]; return { x: e.x, z: e.z }; }, id);
    s.log(`    ${biome}: ${JSON.stringify(await s.sim((g) => ({ t: +g.state.time.toFixed(1), wave: g.state.wave.index + 1, towers: g.state.towers.length, enemies: g.state.enemies.length, firing: g.state.towers.filter((t) => t.targetId).length })))}`);
    await s.camera.set({ at, distance: Number(distance) + 6, pitch: Number(pitch) + 4, ...(yaw ? { yaw: Number(yaw) } : {}) });
    await s.wait(0.1); // or the orbit starts from the camera before this one
    await s.camera.orbit({ at, distance: Number(distance), pitch: Number(pitch), speed: 9, lag: 0.7, blend: 3 });
    await s.wait(x === undefined ? 0.6 : 0.1);
    await s.record(`world-${biome}${s.set.tag ?? ''}`);
    await s.wait(Number(sec));
    await s.cut();
  }
}
