/** The battles of the "settings" video without any service: colour-blind mode, shake, edge pan, numbers, keys, a slower card, a change of level, nothing set up. --set only=… */
export const options = { name: 'battles', size: '2560x1440', ai: 'none', maxMinutes: 12 };
const FIRST = '/?save=0&nointro=1&mission=c1m1&seed=3';
const SHELF = '/?save=0&nointro=1&skirmish=1&biome=glacier&size=medium&waves=10&seed=7&unlock=all&autoplay=1';
/** The camera at the towers that stand closest together, as soon as enemies are in front of them; then it stays with the enemies. */
async function closeTo(s, distance, pitch, total = 3, close = 3) {
  const cell = await s.sim((g) => { const t = g.state.towers.filter((k) => k.kind !== 'beacon'); let best = null; for (const k of t) { const n = t.filter((o) => Math.hypot(o.cx - k.cx, o.cz - k.cz) < 5).length; if (!best || n > best.n) best = { n, cell: [k.cx, k.cz] }; } return best.cell; });
  await s.placePointer([0.985, 0.42]);
  await s.camera.set({ at: { cell }, distance, pitch, yaw: 12, fov: 40 });
  for (let i = 0; ; i++) {
    if (i > 900) throw new Error('no fight at the towers');
    const [near, all, calm] = await s.sim((g, [x, z]) => [g.state.enemies.filter((e) => Math.hypot(e.x - (x + 0.5) * 4, e.z - (z + 0.5) * 4) < 16).length, g.state.enemies.length, !g.state.wave.inProgress], cell);
    if (near >= close && all >= total) break;
    if (calm) await s.key('n');
    await s.wait(0.2);
  }
  const spot = await s.sim((g, [x, z]) => { const near = g.state.enemies.filter((e) => Math.hypot(e.x - (x + 0.5) * 4, e.z - (z + 0.5) * 4) < 16); return { x: (near.reduce((n, e) => n + e.x, 0) / near.length + (x + 0.5) * 4) / 2, z: (near.reduce((n, e) => n + e.z, 0) / near.length + (z + 0.5) * 4) / 2 }; }, cell);
  await s.camera.orbit({ at: spot, distance, pitch, speed: 2.5, blend: 0.8, lag: 0.8 });
  await s.wait(1);
}
export default async function (s) {
  const only = (s.set.only ?? 'fight+slow+change+colour+lance+keys+nothing').split('+');
  const short = Boolean(s.set.short);
  const go = async (url) => { await s.open(url); await s.ready(); await s.screen('mission'); await s.wait(5); };
  const foes = (n) => s.until((k) => window.__game.sim.state.enemies.length >= k, { arg: n, timeout: 400, what: `${n} enemies` });

  if (only.includes('fight')) { // T08, T09: Ultra, waves 5 to 8, without the frame-rate badge
    await go(`${FIRST}&autoplay=1`);
    await s.fast(async () => { await s.until(() => window.__game.sim.state.wave.index >= 5 && window.__game.sim.state.enemies.length >= 8, { timeout: 900, what: 'wave 5' }); });
    s.showPointer(false);
    await closeTo(s, 36, 36);
    await s.placePointer([0.985, 0.42]);
    await s.record('fight'); await s.wait(short ? 3 : 12); await s.cut();
  }
  if (only.includes('slow')) { // T09, T15: the badge and the hold on a slower card, simulated
    for (const [name, card, sec] of [['slow', { full: 30, helps: true }, 24], ['slow-back', { full: 100 / 3, helps: false }, 18]]) {
      await go(`${FIRST}&autoplay=1`);
await s.fast(() => s.until((w) => window.__game.sim.state.wave.index >= w && window.__game.sim.state.enemies.length >= 6, { arg: name === 'slow' ? 4 : 5, timeout: 900, what: 'a later wave' }));
      await s.camera.set({ at: { cell: [12, 6] }, distance: 62, yaw: 12, pitch: 46, fov: 40 }); await s.wait(0.3);
      await s.eval(() => window.__app.services.engine.governor.reset());
      await s.slowCard(card);
      await s.placePointer([0.985, 0.42]); s.showPointer(false);
      await s.record(name);
      const h = s.spawn(async () => { for (let was = 1, t = s.time; s.time - t < sec - 0.5;) { const now = await s.eval(() => window.__app.services.engine.governor.scale); if (Math.abs(now - was) > 0.004) { s.mark(`${now < was ? 'down' : 'up'} ${Math.round(now * 100)}`); was = now; } await s.wait(0.1); } });
      if (name === 'slow') await s.wait(0.6);
      s.mark('f3'); await s.key('F3'); await s.join(h); await s.wait(0.3);
      await s.cut();
    }
  }
  if (only.includes('change')) { // T10
    await go(`${FIRST}&autoplay=1`);
    await s.key('n'); await foes(4); await s.wait(9);
    await s.placePointer([0.6, 0.5]);
    await s.key('Escape'); await s.wait(0.6); await s.click({ button: /^Settings/ }); await s.screen('settings'); await s.wait(1.5); await s.placePointer([0.24, 0.32]);
    await s.record('change');
    await s.wait(0.3); await s.click({ role: 'radio', name: /^High/ }, { dur: 0.4 }); s.mark('click'); await s.wait(0.45);
    const h = s.spawn(async () => { s.mark('held'); await s.until(() => window.__app.services.engine.raf !== 0, { every: 1 }); s.mark('moves'); });
    await s.key('Escape'); await s.wait(0.5);
    const menu = await s.eval(() => document.body.innerText.toLowerCase().includes('vigil suspended'));
    if (menu) { s.mark('menu'); await s.key('Escape'); }
    s.mark('back'); await s.join(h); await s.wait(3.5);
    await s.cut();
  }
  if (only.includes('colour')) { // C09
    await go(FIRST);
    s.showPointer(true);
    for (const c of [[19, 11], [18, 13]]) { await s.key('1'); await s.wait(0.2); await s.click({ cell: c }); await s.wait(0.4); await s.key('Escape'); await s.wait(0.2); if (await s.eval(() => document.body.innerText.toLowerCase().includes('vigil suspended'))) await s.key('Escape'); }
    if (s.set.plain) await s.eval(() => { window.__game.view.ctx.vfx.text = () => {}; }); // no reward figure ("+2") over the mark of the loose core
    s.log(`  towers: ${await s.sim((g) => g.state.towers.map((t) => `${t.kind} ${t.cx},${t.cz}`).join('; '))}`);
    await s.key('n'); s.showPointer(false);
    await s.fast(() => s.until(() => { const h = window.__app.state.hud.peek(); if (h.cores.loose >= 1 && h.cores.carried >= 1) { window.__app.commands.togglePause(); return true; } return false; }, { timeout: 200, every: 1, what: 'one core loose and one carried' }), { speed: 2 });
    if (s.set.later) { await s.pause(false); await s.waitGame(Number(s.set.later)); } // until the reward figure has gone
    await s.pause(true); await s.wait(1);
    const loose = await s.sim((g) => g.state.cores.findIndex((c) => c.state === 'dropped'));
    s.log(`  loose core ${loose}; ${JSON.stringify(await s.eval(() => window.__app.state.hud.peek().cores))} at ${await s.sim((g) => g.state.time)}`);
    const wide = [{ t: 0, at: { x: 61, z: 50.5 }, distance: 20, yaw: -8, pitch: 30, fov: 40 }, { t: 10, yaw: 0 }];
    const near = (at) => [{ t: 0, at, distance: 12, yaw: -8, pitch: 32, fov: 40 }, { t: 4, yaw: -5 }];
    for (const mode of ['usual', 'on']) {
      if (mode === 'on') { await s.settings({ colorblind: true }); await s.wait(1); }
      for (const [n, keys] of [['wide', wide], ['carriers', near({ enemy: 'carrier' })], ['loose', near({ core: loose })]]) {
        if (s.set.views && !s.set.views.split('+').includes(n)) continue;
        await s.camera.set(keys[0]); await s.wait(0.5); await s.record(`${s.set.tag ?? 'cb'}-${mode}-${n}`);
        await s.camera.path(short ? [keys[0], { ...keys[1], t: 0.4 }] : keys, { ease: 'linear' }); await s.cut();
      }
    }
  }
  if (only.includes('lance')) { // C10
    await go(SHELF);
    await s.bot(false); await s.settings({ cameraShake: 1, showDamageNumbers: false, cameraEdgePan: false });
    const view = async () => { await s.camera.set({ at: { cell: [3, 6] }, distance: 44, yaw: 12, pitch: 40, fov: 40 }); await s.wait(0.2); await s.camera.release(); };
    const near = () => s.sim((g) => g.state.enemies.filter((e) => Math.hypot(e.x - 14, e.z - 26) < 20).length);
    for (const [name, shake] of [['lance-100', 1], ['lance-0', 0]]) {
      await s.settings({ cameraShake: shake });
      await s.fast(async () => { await s.until(() => { const a = window.__app.state.hud.peek().abilities.find((x) => x.kind === 'lance' || /lance/i.test(x.name ?? x.kind)); return !a || (a.ready ?? !(a.cooldown > 0)); }, { timeout: 400, what: 'the lance' }); });
      if (await s.sim((g) => g.state.enemies.length) < 3) await s.key('n');
      await view();
      const t = s.time; while (await near() < 5 && s.time - t < 90) { await s.wait(0.3); if (s.time - t > 25 && await s.sim((g) => g.state.enemies.length) < 2) await s.key('n'); }
      s.log(`  ${await near()} near the gate`);
      await s.placePointer([0.5, 0.5]); s.showPointer(true);
      await s.record(name); await s.wait(0.4); s.mark('aim'); await s.key('z'); await s.wait(0.25);
      await s.move({ cell: [4, 6] }, { dur: 0.5 }); s.mark('fire'); await s.click(undefined, { settle: 0 }); s.showPointer(false); await s.placePointer([0.985, 0.42]); await s.wait(5); await s.cut();
      s.log(`  aiming afterwards: ${await s.eval(() => document.body.innerText.includes('AIMING') || /aiming/i.test(document.querySelector('.ev-hud')?.innerText ?? ''))}`);
      if (name === 'lance-100') { await s.bot('expert'); await s.fast(() => s.wait(20)); await s.bot(false); }
    }
    await s.camera.set({ at: { cell: [8, 9] }, distance: 46, yaw: 12, pitch: 46 }); await s.wait(0.2); await s.camera.release();
    await s.settings({ cameraEdgePan: true, cameraShake: 0.6 }); await s.placePointer([0.55, 0.5]); s.showPointer(true);
    await s.record('edge'); await s.wait(0.7);
    s.mark('right'); await s.move([0.9995, 0.47], { dur: 0.55 }); await s.wait(0.55); await s.move([0.6, 0.5], { dur: 0.5 }); await s.wait(0.6);
    s.mark('top'); await s.move([0.52, 0.0005], { dur: 0.55 }); await s.wait(0.6); await s.move([0.5, 0.45], { dur: 0.5 }); await s.wait(1.2); await s.cut();
  }
  if (only.includes('numbers')) for (const w of (s.set.waves ?? '2').split('+').map(Number)) { // T23: a wave runs into the towers, and an Orbital Lance strikes it for the heavy figures
    await go(SHELF);
    await s.settings({ cameraShake: 0.2, showDamageNumbers: true });
    await s.fast(() => s.until((n) => window.__game.sim.state.wave.index >= n && window.__game.sim.state.enemies.length >= 4, { arg: w, timeout: 900, what: `wave ${w}` }), { speed: 4 });
    await s.bot(false);
    await closeTo(s, 27, 42, 4, 1);
    const log = async (when) => s.log(`  wave ${w} ${when}: ${await s.sim((g) => `${g.state.enemies.length} enemies, ${g.state.towers.map((t) => `${t.kind} ${t.cx},${t.cz}`).join('; ')}`)}, lance ready ${await s.eval(() => window.__app.state.hud.peek().abilities.find((x) => /lance/i.test(x.kind + x.name))?.ready)}`);
    await log('before');
    s.showPointer(!s.set.quiet); await s.placePointer(s.set.quiet ? [0.985, 0.42] : [0.6, 0.62]);
    await s.record(s.set.waves ? `numbers-${w}` : 'numbers'); await s.wait(1.7);
    if (s.set.quiet) { await s.wait(4); await s.cut(); continue; }
    s.mark('aim'); await s.key('z'); await s.wait(0.15);
    // the road under the enemy nearest to the middle of the picture
    const cell = await s.eval(() => { const g = window.__game.sim.state; const list = g.enemies.map((e) => ({ e, p: window.__where({ enemy: e.id }) })).filter((k) => k.p && k.p.x > innerWidth * 0.3 && k.p.x < innerWidth * 0.9 && k.p.y > innerHeight * 0.2 && k.p.y < innerHeight * 0.8); list.sort((a, b) => Math.hypot(a.p.x - innerWidth / 2, a.p.y - innerHeight / 2) - Math.hypot(b.p.x - innerWidth / 2, b.p.y - innerHeight / 2)); const e = list[0]?.e; return e ? [Math.floor(e.x / 4), Math.floor(e.z / 4)] : null; });
    s.log(`  aimed at ${cell}`);
    await s.move(cell ? { cell } : [0.5, 0.5], { dur: 0.45 }); await s.click(undefined, { settle: 0 }); s.mark('fire'); s.showPointer(false); await s.placePointer([0.985, 0.42]);
    await s.wait(short ? 3 : 6.5); await s.cut(); await log('after');
  }
  if (only.includes('keys')) { // C11
    await go(FIRST);
    await s.camera.set({ at: 'hearth', distance: 70, yaw: 12, pitch: 46 }); await s.wait(0.2); await s.camera.release(); await s.placePointer([0.5, 0.55]);
    await s.record('keys-camera'); await s.wait(0.9);
    s.mark('wasd'); for (const k of ['w', 'a', 's', 'd']) { s.mark(k); await s.key(k, { hold: 0.7 }); await s.wait(0.13); }
    await s.wait(0.2); s.mark('qe'); await s.key('q', { hold: 0.75 }); await s.wait(0.15); await s.key('e', { hold: 0.75 }); await s.wait(0.2);
    s.mark('wheel'); await s.wheel(-6, { sec: 0.7 }); await s.wait(0.5); await s.wheel(5, { sec: 0.6 }); await s.wait(1.4); await s.cut();
    await go(FIRST);
    const pads = await s.pads('sentry'); s.log(`  pads ${JSON.stringify(pads.slice(0, 5))}`);
    await s.key('1'); await s.click(pads[0]); await s.wait(0.5);
    await s.key('n'); await foes(4); await s.wait(3); await s.camera.set({ at: { cell: [13, 7] }, distance: 66, yaw: 12, pitch: 46 }); await s.wait(0.2); await s.camera.release(); await s.placePointer([0.56, 0.6]);
    await s.record('keys-pause'); await s.wait(0.6);
    s.mark('space'); await s.key('Space'); await s.wait(0.5); s.mark('build'); await s.key('1'); await s.move((await s.pads('sentry'))[1], { dur: 0.7 }); await s.wait(0.2); await s.click(); s.mark('built'); await s.wait(0.9);
    s.mark('resume'); await s.key('Space'); await s.wait(0.5);
    s.mark('two'); await s.key(']'); await s.wait(1); s.mark('four'); await s.key(']'); await s.wait(1.9); s.mark('slower'); await s.key('['); await s.wait(0.5); await s.key('['); await s.wait(1.5);
    s.log(`  towers ${await s.sim((g) => g.state.towers.length)}, paused ${await s.eval(() => window.__app.state.hud.peek().paused)}`);
    await s.cut();
  }
  if (only.includes('nothing')) { // C15
    await go(`${FIRST}&autoplay=1`); s.showPointer(false);
    await s.fast(() => s.until(() => window.__game.sim.state.wave.index >= 3 && window.__game.sim.state.enemies.length >= 6, { timeout: 900, what: 'wave 4' }));
    await s.camera.set({ at: { cell: [11, 7] }, distance: 54, yaw: 16, pitch: 42, fov: 40 });
    await s.camera.orbit({ at: { cell: [11, 7] }, distance: 54, pitch: 42, speed: 2, blend: 0.1, lag: 0 });
    await s.wait(0.5);
    await s.record('nothing');
    const h = s.spawn(async () => { let was = ''; for (let i = 0; i < (short ? 20 : 70); i++) { const now = await s.eval(() => window.__app.state.hud.peek().comms.at(-1)?.text ?? ''); if (now !== was) { s.mark(`line ${i}: ${now.slice(0, 60)}`); was = now; } await s.wait(0.2); } });
    await s.join(h); await s.cut();
  }
}
