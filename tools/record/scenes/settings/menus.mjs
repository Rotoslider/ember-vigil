/** C01, C02, C13: the way to the Settings screen from the title and from a battle; difficulty on the campaign map. */
export const options = { name: 'menus', size: '2560x1440', ai: 'none', maxMinutes: 8 };
export default async function (s) {
  const want = (s.set.only ?? 'title,pause,difficulty').split('+').join(',');
  if (want.includes('title')) {
    await s.open('/?nointro=1'); await s.ready(); await s.screen('title');
    await s.wait(4);
    await s.placePointer([0.42, 0.62]);
    await s.record('c01');
    await s.wait(0.5);
    await s.move({ button: /Settings/ }, { dur: 0.7 }); s.mark('hover'); await s.wait(0.35);
    s.mark('click'); await s.click(); await s.wait(1.6);
    await s.cut();
  }
  if (want.includes('pause')) {
    await s.open('/?save=0&nointro=1&mission=c1m1&seed=3&autoplay=1'); await s.ready(); await s.screen('mission');
    await s.wait(4); await s.eval(() => window.__app.commands.callWave?.()).catch(() => 0); await s.key('n'); await s.wait(13);
    await s.placePointer([0.62, 0.62]);
    await s.record('c02');
    await s.wait(1.2); s.mark('esc'); await s.key('Escape'); await s.wait(0.6);
    await s.move({ button: /^Settings/ }, { dur: 0.55 }); await s.wait(0.1);
    s.mark('click'); await s.click(); await s.wait(2);
    await s.cut();
  }
  if (want.includes('difficulty')) { // held to the words of r25 and r26: Recruit stays while its spare core is named, Nightmare comes on its own word
    await s.open('/?save=0&nointro=1&vista=none&screen=campaign'); await s.ready(); await s.screen('campaign');
    await s.wait(3); await s.placePointer([0.66, 0.6]);
    await s.record('c13b');
    const pick = async (d, dur, rest) => { await s.move({ button: new RegExp(`^${d}`), fy: 0.35 }, { dur }); s.mark(d.toLowerCase()); await s.click(); await s.wait(rest); };
    await s.wait(1); await pick('Veteran', 0.6, 1.1); await pick('Recruit', 0.6, 4.2); await pick('Nightmare', 0.7, 3.4); await pick('Warden', 0.6, 1.5);
    await s.cut();
  }
}
