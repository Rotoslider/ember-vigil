/**
 * The battle: a wave comes, the Cantor speaks, the question is typed, VESTA answers. One clip per wave: ask-<tag>-<wave>.
 * The camera never changes its target: it stands at the gate while the wave comes in, and in the battle it drifts with the crowd, at 3 m/s at most
 * (it used to race across the map to the next enemy when one died). What was said, and what the panel showed at that moment, is printed for the choice of the take.
 */
import { HUD, styled } from './phone.mjs';
import { calmLights } from '../short-cores/staging.mjs';
export const options = { name: 'ask', size: '1080x1920', ai: 'full', quality: 'high', initScripts: [styled(HUD)] };
export default async function (s) {
  const { biome = 'glacier', seed = '4242', first = '3', waves = '1', tag = 'a', bot = 'competent', diff = 'warden' } = s.set;
  const questions = (s.set.q ?? 'What is coming next?').split('|');
  await s.open(`/?save=0&unlock=all&nointro=1&skirmish=1&biome=${biome}&size=medium&waves=15&diff=${diff}&seed=${seed}&director=unbound&autoplay=${bot}`);
  await s.ready();
  s.showPointer(false);
  await s.settings({ volumeSfx: 0.35, volumeMusic: 0.45 }); // so that the voices carry on a phone
  await s.eval(() => { const c = window.__app.services.engine.camera; c.setViewOffset(1000, 1000, 0, 200, 1000, 1000); });
  await calmLights(s, Number(s.set.calm ?? 0.35)); // shots and hits light the snow and the metal with a third of their strength
  /** A point that drifts with the crowd around it: no target, so nothing to jump to; slow to start, slow to stop. */
  await s.eval(() => {
    const spot = window.__spot = { x: 0, z: 0, on: false, vx: 0, vz: 0 }, sim = window.__game.sim;
    let t = sim.state.time;
    const go = () => {
      const dt = Math.min(0.05, sim.state.time - t); t = sim.state.time;
      if (spot.on && dt > 0) {
        let n = 0, x = 0, z = 0;
        for (const e of sim.state.enemies) if (e.hp > 0) { const w = Math.exp(-(((e.x - spot.x) ** 2 + (e.z - spot.z) ** 2) / 260)); n += w; x += w * e.x; z += w * e.z; }
        let gx = n > 1e-12 ? (x / n - spot.x) * 0.5 : 0, gz = n > 1e-12 ? (z / n - spot.z) * 0.5 : 0; const v = Math.hypot(gx, gz), top = 3;
        if (v > top) { gx *= top / v; gz *= top / v; }
        const k = 1 - Math.exp(-dt / 0.8); spot.vx += (gx - spot.vx) * k; spot.vz += (gz - spot.vz) * k; spot.x += spot.vx * dt; spot.z += spot.vz * dt;
      }
      requestAnimationFrame(go);
    };
    go();
  });
  // The player on camera keeps the Orbital Lance in its holster: it is half a second of white over the whole battlefield.
  await s.eval(() => { const { sim } = window.__game, use = sim.useAbility.bind(sim); sim.useAbility = (kind, ...a) => (window.__noLance && kind === 'orbital_lance' ? false : use(kind, ...a)); });
  const clear = () => !window.__game.sim.state.wave.inProgress;
  const hud = () => s.eval(() => { const h = window.__app.state.hud.peek(); return { speaking: h.speaking, busy: h.advisorBusy, preview: (h.wave.preview ?? []).map((u) => `${u.count} ${u.kind}${u.elite ? '*' : ''}`).join(', '), intent: h.wave.intent, left: h.wave.enemiesRemaining, last: h.comms.slice(-4).map((c) => [c.id, c.speaker, c.kind, c.text]) }; });
  for (let i = 0; i < Number(waves); i++) {
    const w = Number(first) + i;
    await s.eval(() => { window.__noLance = false; });
    await s.fast(async () => { await s.until((n) => window.__game.sim.state.wave.index >= n, { arg: w - 1, timeout: 1500, what: 'the wave before' }); await s.until(clear, { timeout: 600, what: 'a clear field' }); });
    await s.until(() => window.__app.state.hud.peek().wave.countdown <= 4.6, { timeout: 60, what: 'the last seconds' });
    console.log('towers', JSON.stringify(await s.sim((g) => g.state.towers.map((k) => [k.kind, k.cx, k.cz, k.level]))));
    await s.camera.set({ at: 'hearth', distance: 62, pitch: 40, yaw: 24 });
    await s.wait(0.3);
    const gate = await s.sim((g) => { const m = g.options.map, at = (e) => ({ id: e.id, x: e.x * 4 + 2, z: e.z * 4 + 2 }); return { gates: m.entrances.map(at), hearth: at(m.hearth) }; });
    const g = gate.gates.find((e) => e.id === (s.set.gate ?? 'A')) ?? gate.gates[0], k = 3 / Math.hypot(gate.hearth.x - g.x, gate.hearth.z - g.z);
    const door = { x: g.x + (gate.hearth.x - g.x) * k, z: g.z + (gate.hearth.z - g.z) * k };
    await s.camera.set({ at: door, distance: 50, pitch: 38, yaw: Number(s.set.yaw ?? 24) });
    await s.wait(0.1);
    await s.eval(() => { window.__noLance = true; });
    await s.record(`ask-${tag}-${w}`);
    await s.camera.orbit({ at: door, distance: 44, pitch: 37, speed: 2.5, lag: 0, blend: 6 });
    await s.until((n) => window.__game.sim.state.wave.index >= n, { arg: w, timeout: 30, every: 1, what: 'the wave' });
    s.mark('wave');
    await s.until(() => window.__game.sim.state.enemies.length > 0, { every: 1, what: 'the first enemy' });
    s.mark('enemy');
    await s.until(() => window.__app.state.hud.peek().speaking === 'cantor', { every: 1, timeout: 14, what: 'the taunt' }).then(async () => { s.mark('taunt'); await s.until(() => window.__app.state.hud.peek().speaking === null, { every: 1, timeout: 20 }); s.mark('taunted'); console.log('at the gates', JSON.stringify(await s.sim((g) => g.state.enemies.map((e) => [e.kind, Math.round(e.x / 4), Math.round(e.z / 4)])))); }, () => console.log('no taunt'));
    await s.until(() => (window.__app.state.hud.peek().wave.preview ?? []).length > 0, { every: 1, timeout: 20, what: 'the plan' }).then(() => s.mark('plan'), () => console.log('no plan seen'));
    await s.until(() => window.__app.state.hud.peek().speaking === null, { every: 1, timeout: 20 });
    // Her words about Shades leave out that towers uncover them too: no question before a wave that has them (or one named by skip=).
    const next = (await hud()).preview;
    if (!next || new RegExp((s.set.skip ?? 'shade').replaceAll('+', '|')).test(next)) { console.log('no question:', next); await s.cut(); continue; }
    await s.wait(0.6);
    // The cut of the edit lies here: to the place where towers and enemies meet.
    // First until a crowd is in reach of the towers (its own strength and that of the guns near it), so that there is something to see behind the words.
    const crowd = `(() => { const g = window.__game.sim, live = g.state.enemies.filter((e) => e.hp > 0); let best = null; for (const e of live) { let n = 0, t = 0; for (const o of live) n += Math.exp(-((e.x - o.x) ** 2 + (e.z - o.z) ** 2) / 130); for (const w of g.state.towers) t += Math.exp(-((e.x - w.cx * 4 - 2) ** 2 + (e.z - w.cz * 4 - 2) ** 2) / 200); const d = Math.min(n, 8) * Math.min(t, 1.5); if (!best || d > best.d) best = { x: e.x, z: e.z, d, n, t }; } return best; })()`;
    await s.until(`(${crowd})?.d > ${Number(s.set.crowd ?? 3.5)}`, { every: 6, timeout: 14, what: 'a crowd near the towers' }).catch(() => console.log('no crowd'));
    const near = await s.eval(crowd);
    console.log('battle at', JSON.stringify(near));
    if (near) await s.eval((p) => Object.assign(window.__spot, p, { on: true, vx: 0, vz: 0 }), { x: near.x, z: near.z });
    await s.eval(() => { const c = window.__cam; c.path([{ t: 0, at: window.__spot, distance: 50, pitch: 38, yaw: 24 }]); });
    await s.wait(0.05);
    await s.eval(() => window.__cam.orbit({ at: window.__spot, distance: 44, pitch: 36, speed: 2, lag: 0, blend: 8 }));
    await s.wait(0.15);
    s.mark('q');
    console.log('asked with', JSON.stringify(await hud()), 'field', JSON.stringify(await s.sim((g) => Object.entries(g.state.enemies.reduce((o, e) => { o[e.kind] = (o[e.kind] ?? 0) + 1; return o; }, {})))));
    await s.key('Enter');
    await s.type(questions[i % questions.length], { perSecond: 14 });
    await s.wait(0.5);
    const n = await s.eval(() => window.__app.state.hud.peek().comms.at(-1)?.id ?? 0);
    s.mark('send');
    await s.key('Enter');
    const answered = await s.until((id) => window.__app.state.hud.peek().comms.some((c) => c.id > id && c.speaker === 'vesta'), { arg: n, every: 1, timeout: 20, what: 'the answer' }).catch(() => null);
    if (!answered) { console.log('no answer'); await s.eval(() => { window.__spot.on = false; }); await s.cut(); continue; }
    s.mark('text');
    await s.until(() => window.__app.state.hud.peek().speaking === 'vesta', { every: 1, timeout: 25, what: 'her voice' }).catch(() => console.log('no voice'));
    s.mark('voice');
    await s.until(() => window.__app.state.hud.peek().speaking !== 'vesta', { every: 1, timeout: 30 });
    s.mark('said');
    console.log('then', JSON.stringify(await hud()));
    await s.wait(1.5);
    await s.eval(() => { window.__spot.on = false; });
    await s.cut();
  }
}
