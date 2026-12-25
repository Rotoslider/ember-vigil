/** Battle in portrait: the game drawn in a 1080x1920 window without the interface, with a camera that stays by the fight. */
export const options = { name: 'vertical', size: '1080x1920' };

export default async function (s) {
  await s.open(`/?save=0&unlock=all&mission=${s.set.mission ?? 'c1m2'}&seed=11&nointro=1&autoplay=competent`);
  await s.ready();
  if (!s.set.hud) await s.hud(false, 0);
  s.showPointer(false);
  await s.fast(() => s.until((w) => window.__game.sim.state.wave.index >= w && window.__game.sim.state.enemies.length >= 10, { arg: Number(s.set.wave ?? 5), timeout: 900, what: 'a full wave' }));
  await s.camera.set({ at: { enemy: 'any' }, distance: 40, yaw: 20, pitch: 38 });
  await s.wait(1);
  await s.record('vertical');
  await s.camera.orbit({ at: { enemy: 'any' }, distance: 34, pitch: 34, speed: 7, lag: 0.7 });
  await s.wait(10);
  await s.cut();
}
