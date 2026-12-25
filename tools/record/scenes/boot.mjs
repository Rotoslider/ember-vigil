/** From a cold start through the title to the campaign map. */
export const options = { name: 'boot', size: '2560x1440' };

export default async function (s) {
  s.showPointer(false);
  await s.placePointer([0.62, 0.7]);
  await s.record('boot');
  await s.open('/?save=0');
  await s.screen('boot');
  s.mark('boot screen');
  await s.until(() => window.__ready === true, { what: 'the game to be ready' });
  await s.prepare();
  await s.wait(2.6);
  await s.move([0.52, 0.62], { dur: 0.7 });
  await s.click();                        // any click leaves the boot screen
  await s.screen('title');
  s.mark('title');
  await s.wait(5);
  await s.click({ button: /Campaign/ });
  await s.screen('campaign');
  s.mark('campaign');
  await s.wait(3.5);
  await s.cut();
}
