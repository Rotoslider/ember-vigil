/** A camera flight over a battle in progress, 3840x2160. The bot has built and fought up to the wave before, off camera. */
export const options = { name: 'flight', size: '3840x2160', quality: 'high' };

export default async function (s) {
  const mission = s.set.mission ?? 'c4m2', wave = Number(s.set.wave ?? 8);
  await s.open(`/?save=0&unlock=all&mission=${mission}&seed=11&nointro=1&autoplay=competent`);
  await s.ready();
  await s.hud(false, 0);
  s.showPointer(false);
  await s.fast(() => s.until((w) => { const g = window.__game.sim.state; if (g.outcome !== 'playing') throw new Error('the battle is over'); return g.wave.index >= w && g.enemies.length >= 14; }, { arg: wave, timeout: 900, what: `a full wave ${wave}` }));
  await s.camera.set({ at: { enemy: 'any' }, distance: 26, yaw: 30, pitch: 24 });
  await s.wait(1.5);
  await s.record('flight', { grab: s.set.grab });
  await s.camera.path([
    { t: 0, at: { enemy: 'any' }, distance: 24, yaw: 30, pitch: 20 },
    { t: 4.5, at: { enemy: 'any' }, distance: 34, yaw: 95, pitch: 30 },
    { t: 10, at: 'hearth', distance: 62, yaw: 170, pitch: 42 },
  ], { ease: 'crane', lag: 0.45 });
  await s.cut();
}
