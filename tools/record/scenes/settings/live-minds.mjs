/** C16: a skirmish with the real services: the Chorus composes, three questions, the talk button. Film the battle only. */
export const options = { name: 'live-minds', size: '2560x1440', ai: 'full', maxMinutes: 16 };
export default async function (s) {
  await s.open(`/?save=0&unlock=all&nointro=1&skirmish=1&biome=glacier&size=medium&waves=15&diff=warden&seed=${s.set.seed ?? 4242}&director=unbound&autoplay=competent`);
  await s.ready(); await s.screen('mission'); s.showPointer(false);
  const wave = () => s.eval(() => document.querySelector('[data-hud="wave"], .ev-hud__wave, .ev-h-wave')?.innerText ?? document.body.innerText.slice(0, 600));
  await s.until(() => window.__game.sim.state.wave.inProgress, { timeout: 120, what: 'wave 1' });
  await s.settings({ volumeVoice: 0 }); // the narration speaks here
  await s.record('composing');
  await s.until(() => /is composing/i.test(document.body.innerText), { timeout: 40, every: 1, what: 'composing' }).then(() => s.mark('compose'), () => s.log('  no composing'));
  await s.until(() => !/is composing/i.test(document.body.innerText), { timeout: 60, every: 1 }); s.mark('reading'); await s.wait(4); await s.cut();
  s.log(`  ${(await wave()).replace(/\n/g, ' | ').slice(0, 300)}`);
  const ask = async (name, q) => {
    await s.until(() => !window.__game.sim.state.wave.inProgress, { timeout: 240, what: 'the end of a wave' }); await s.wait(0.5);
    await s.until(() => window.__app.state.hud.peek().speaking == null, { timeout: 60, every: 2 }).catch(() => undefined);
    await s.record(name); await s.wait(0.6);
    const before = await s.eval(() => window.__app.state.hud.peek().comms.at(-1)?.id ?? 0);
    s.mark('ask'); await s.key('Enter'); await s.wait(0.25); await s.type(q, { perSecond: 22 }); await s.wait(0.25); s.mark('sent'); await s.key('Enter');
    const a = await s.until((id) => { const h = window.__app.state.hud.peek(); const c = h.comms.filter((x) => x.id > id && x.speaker !== 'warden' && !h.advisorBusy).at(-1); return c ? { who: c.speaker, text: c.text } : null; }, { arg: before, timeout: 60, every: 1, what: 'an answer' }); s.mark('text');
    await s.until((w) => window.__app.state.hud.peek().speaking === w, { arg: a.who, timeout: 40, every: 1 }).then(() => s.mark('voice'), () => s.log('  no voice'));
    await s.until(() => window.__app.state.hud.peek().speaking == null, { timeout: 40, every: 1 }); s.mark('quiet'); await s.wait(2.5); await s.cut();
    const f = await s.sim((g) => ({ flux: g.state.flux, wave: g.state.wave.index, towers: g.state.towers.map((t) => `${t.kind} ${t.cx},${t.cz} ${t.kills} kills ${Math.round(t.damage)} damage`).join('; '), map: `${g.options.map.width}x${g.options.map.height}` }));
    s.log(`  ${name}: "${q}" → ${a.who}: ${a.text}\n    field ${JSON.stringify(f)} | next ${JSON.stringify(await s.eval(() => window.__app.state.hud.peek().wave)).slice(0, 500)}`);
  };
  await s.settings({ volumeVoice: 1 });
  await ask('answer-1', 'What should I build next?');
  await ask('answer-2', 'Are we ready for the next wave?');
  await ask('answer-3', 'Which tower is doing the most work?');
  await s.until(() => window.__game.sim.state.enemies.length > 3, { timeout: 120 }).catch(() => undefined);
  await s.settings({ volumeVoice: 0 }); await s.placePointer([0.4, 0.6]); s.showPointer(true);
  await s.record('mic'); await s.wait(0.5); await s.move('.ev-h-ask__mic', { dur: 0.9 }); s.mark('tip'); await s.wait(5.5); await s.cut();
}
