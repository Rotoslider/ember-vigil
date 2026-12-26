/** C03: one walk down the Settings screen, a mark at every step. */
export const options = { name: 'settings', size: '2560x1440', ai: 'none', maxMinutes: 10 };
export default async function (s) {
  const seg = (n) => ({ role: 'radio', name: new RegExp(`^${n}`), fy: 0.85 });
  const track = (label, v, lo = 0, hi = 1) => ({ sel: `[role="slider"][aria-label="${label}"]`, fx: (v - lo) / (hi - lo) });
  const flip = (l) => `[role="switch"][aria-label="${l}"]`;
  await s.open('/?nointro=1&vista=quiet&screen=settings');
  s.showPointer(false);
  await s.ready();
  await s.record('c03');
  await s.screen('settings');
  s.mark('open'); await s.wait(7);
  await s.placePointer([0.31, 0.34]); s.showPointer(true);
  s.mark('quality');
  for (const q of ['Low', 'Medium', 'High', 'Ultra']) { s.mark(q.toLowerCase()); await s.click(seg(q), { dur: 0.45 }); await s.wait(0.55); }
  await s.wait(1.2);
  s.mark('scale');
  await s.drag(track('Resolution scale', 1, 0.5, 2), track('Resolution scale', 0.5, 0.5, 2), { dur: 0.8 }); await s.wait(0.5);
  await s.drag(track('Resolution scale', 0.5, 0.5, 2), track('Resolution scale', 2, 0.5, 2), { dur: 1.1 }); s.mark('scale200'); await s.wait(1.2);
  await s.drag(track('Resolution scale', 2, 0.5, 2), track('Resolution scale', 1, 0.5, 2), { dur: 0.7 }); await s.wait(0.5);
  s.mark('hold');
  await s.move({ sel: flip('Hold frame rate'), fx: 1.4, fy: 1.2 }, { dur: 0.8 }); await s.wait(1.2);
  await s.move({ sel: flip('Hold frame rate'), fx: -3.5, fy: 2.0 }, { dur: 1.6 }); await s.wait(1.6);
  s.mark('colour');
  await s.move(flip('Colour-blind mode'), { dur: 0.6 }); await s.wait(0.15); s.mark('colour on'); await s.click(); await s.wait(3);
  s.mark('camera');
  await s.wheel(5, { sec: 0.7 }); await s.wait(0.6);
  s.mark('shake'); await s.drag(track('Shake', 0.6), track('Shake', 0), { dur: 1 }); await s.wait(1);
  for (const [m, l] of [['edge', 'Pan at screen edges'], ['numbers', 'Damage numbers'], ['readout', 'Performance readout']]) { s.mark(m); await s.click(flip(l), { dur: 0.7 }); await s.wait(1.4); }
  s.mark('faders');
  await s.move(track('Master', 0.8), { dur: 0.8 }); await s.wait(1.4);
  for (const v of [['Effects', 0.8], ['Music', 0.55], ['Voices', 1]]) { await s.move(track(...v), { dur: 0.5 }); await s.wait(0.35); }
  await s.wait(1.6);
  s.mark('music'); await s.move(track('Music', 0.55), { dur: 0.5 }); await s.drag(track('Music', 0.55), track('Music', 0), { dur: 1.9 }); s.mark('silent'); await s.wait(1.4); s.mark('click'); await s.click(track('Effects', 0.8), { dur: 0.7 }); await s.wait(2.4);
  s.mark('subtitles'); await s.click(flip('Subtitles')); await s.wait(1.4);
  s.mark('defaults'); await s.click({ button: /Restore defaults/ }); s.mark('restored'); await s.wait(3);
  s.mark('reset'); await s.click({ button: /Reset profile/ }); s.mark('dialog'); await s.wait(2.6);
  await s.move({ button: /Erase profile/ }, { dur: 1.1 }); await s.wait(3.2);
  await s.move({ button: /Keep my profile/ }, { dur: 0.8 }); s.mark('keep'); await s.click(); await s.wait(1);
  s.mark('minds'); await s.move([0.72, 0.24], { dur: 1.1 }); await s.wait(4);
  await s.cut();
}
