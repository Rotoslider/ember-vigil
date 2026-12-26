/** C12: the first seconds of First Light with voices, subtitles on and off. Film with the voices only. */
export const options = { name: 'subtitles', size: '2560x1440', ai: 'voices', maxMinutes: 5 };
export default async function (s) {
  for (const on of [true, false]) {
    await s.open('/?save=0&nointro=1&mission=c1m1&seed=3'); await s.ready(); await s.settings({ subtitles: on, volumeMusic: 0.4, volumeVoice: on ? 1 : 0 }); await s.screen('mission');
    await s.placePointer([0.4, 0.6]); s.showPointer(!on);
    await s.record(on ? 'subs-on' : 'subs-off');
    const h = s.spawn(async () => { for (let was = null, n = 0, t = s.time; s.time - t < 15;) { const now = await s.eval(() => window.__app.state.hud.peek().speaking ?? null); if (now !== was) { s.mark(now ? `speaks ${++n}` : `quiet ${n}`); was = now; } await s.wait(0.05); } });
    if (!on) { await s.wait(9); s.mark('chevron'); await s.click('.ev-h-comms__plate button', { dur: 0.7 }).catch(() => s.click({ button: /log/i })); s.mark('opened'); }
    await s.join(h); await s.cut();
    s.log(JSON.stringify(await s.eval(() => window.__app.state.hud.peek().comms.map((c) => `${c.speaker}: ${c.text}`))));
  }
}
