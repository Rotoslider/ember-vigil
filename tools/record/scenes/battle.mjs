/** The first mission, by hand: build Sentries, upgrade one, fight the first wave. */
export const options = { name: 'battle', size: '2560x1440' };

export default async function (s) {
  await s.open('/?save=0&mission=c1m1&seed=11&nointro=1');
  await s.ready();
  await s.placePointer([0.5, 0.62]);
  await s.wait(4.2);                      // the opening glide of the camera, off the record
  // Two pads on either side of the road just behind its first bend (column, row): the fight then happens in the middle of the picture.
  const pads = [{ cell: [17, 4] }, { cell: [19, 3] }];
  await s.record('battle');
  await s.wait(0.6);
  s.mark('first tower');
  await s.click('[data-hud="tower:sentry"]');
  await s.wait(0.25);
  await s.move(pads[0]);
  await s.wait(0.35);
  await s.click();
  s.mark('second tower');
  await s.all(() => s.move(pads[1], { dur: 0.9 }), async () => { await s.wait(0.35); await s.key('1'); });
  await s.wait(0.2);
  await s.click();
  await s.until(() => window.__game.sim.state.towers[0]?.state === 'idle' || (window.__game.sim.state.towers[0] && window.__game.sim.state.towers[0].state !== 'building'), { what: 'the first tower to stand' });
  await s.click({ ...pads[0], up: 1.2 });
  await s.wait(0.7);
  s.mark('upgrade');
  await s.keyHint('U', 'Upgrade', 2.2);
  await s.key('u');
  await s.wait(1.2);
  await s.key('Escape');
  s.mark('call wave');
  await s.key('n');
  await s.move([0.66, 0.74], { dur: 0.9 });   // the hand rests where nothing happens
  await s.until(() => window.__game.sim.state.enemies.length > 0, { what: 'the first enemy' });
  s.mark('contact');
  // Down the road with the first of them, then stay where the towers reach the road, clear of the panels on the left.
  await s.camera.to({ at: { enemy: 'any' }, distance: 34, pitch: 42 }, 2.4);
  await s.until(() => window.__game.sim.state.enemies.some((e) => e.x > 8 * 4), { every: 1, what: 'the first enemy half way to the bend' });
  s.mark('fight');
  await s.camera.to({ at: { cell: [14, 3] }, distance: 40, pitch: 42 }, 2.8);
  await s.until(() => !window.__game.sim.state.wave.inProgress, { timeout: 60, what: 'the end of the wave' });
  await s.wait(2);
  await s.cut();
}
