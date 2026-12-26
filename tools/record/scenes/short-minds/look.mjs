/** Stills: where is what on the phone frame? */
import { HUD, styled } from './phone.mjs';
export const options = { name: 'look', size: '1080x1920', ai: 'full', initScripts: [styled(HUD)] };
export default async function (s) {
  const biome = s.set.biome ?? 'glacier';
  await s.open(`/?save=0&unlock=all&nointro=1&skirmish=1&biome=${biome}&size=medium&waves=15&diff=warden&seed=${s.set.seed ?? 4242}&director=unbound&autoplay=competent`);
  await s.ready();
  s.showPointer(false);
  await s.fast(() => s.until((w) => window.__game.sim.state.wave.index >= w && window.__game.sim.state.enemies.length >= 5, { arg: Number(s.set.wave ?? 3), timeout: 900, what: 'wave' }), { speed: 4 });
  console.log(JSON.stringify(await s.sim((g) => ({ w: g.options.map.width, h: g.options.map.height, hearth: g.options.map.hearth ?? null, keys: Object.keys(g.options.map), towers: g.state.towers.map((t) => [t.kind, t.cx, t.cz]), en: g.state.enemies.slice(0, 6).map((e) => [e.kind, Math.round(e.x), Math.round(e.z)]) }))));
  await s.record(`look-${biome}`);
  for (const c of [{ at: 'hearth', distance: 70, pitch: 48, yaw: 20 }, { at: { enemy: 'any' }, distance: 38, pitch: 40, yaw: 20 }, { at: { x: 60, z: 44 }, distance: 110, pitch: 55, yaw: 0 }]) { await s.camera.set(c); await s.wait(0.5); }
  await s.cut();
}
