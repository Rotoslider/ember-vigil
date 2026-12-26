/**
 * The range and the sandbox (Vite dev server: --url http://127.0.0.1:9245): K a late battle, Z1 to Z4 the Chorus, Z9 a dropped core picked up.
 *   --set only=K+Z1+…
 */
import { at, calm, clock, glide, range, roll, stop, until, wanted } from './common.mjs';
export const options = { name: 'range', size: '3840x2160', maxMinutes: 10 };
export default async function (s) {
  s.showPointer(false);
  if (wanted(s, 'K')) {
    await range(s, '/dev/mission.html?biome=verdant&seed=1337&t=350&cam=gameplay');
    await s.until(() => window.__game.sim.state.time >= 351.8, { every: 1 });
    await glide(s, { at: at(80, 1, 44), distance: 57, pitch: 52, yaw: 28 }, { distance: 53, yaw: 33 }, 5.4);
    await roll(s, 'K'); await s.wait(5.2); await stop(s);
  }
  if (wanted(s, 'Z1')) { await range(s, '/dev/zoo.html?enemy=skitter&n=12&view=front&dist=9'); await s.wait(1); await s.record('Z1'); await s.wait(5.2); await s.cut(); }
  if (wanted(s, 'Z2')) { await range(s, '/dev/zoo.html?enemy=thrall&n=5&view=rear&dist=8.5'); await s.wait(2.75); await s.record('Z2'); await s.wait(4.2); await s.cut(); }
  if (wanted(s, 'Z4')) { await range(s, '/dev/zoo.html?enemy=thrall&carry=1&n=3&view=34&dist=7'); await calm(s); await s.wait(1); await s.record('Z4'); await s.wait(4.4); await s.cut(); }
  if (wanted(s, 'Z3')) {
    await range(s, '/dev/zoo.html?all=enemies&view=free');
    await s.eval(() => { const d = window.__dev, es = d.sim.state.enemies; for (let i = es.length - 1; i >= 0; i--) if (['hexer', 'burrower', 'cantor', 'seraph'].includes(es[i].kind)) es.splice(i, 1); d.view.resync(); });
    // looking along the line, so that they stand behind one another
    const a = { at: at(13.5, 1, 14), distance: 17, pitch: 13, yaw: -55 };
    await s.camera.set(a);
    await s.wait(1.5);
    s.log(`    on the range: ${await s.sim((g) => g.state.enemies.map((e) => e.kind).join(' '))}`);
    await s.eval((a) => window.__cam.path([{ t: 0, ...a }, { t: 11, ...a, at: { x: 31.5, y: 1, z: 14 }, distance: 17, yaw: -50 }], { ease: 'crane' }), a);
    await s.record('Z3'); await s.wait(11.6); await s.cut();
  }
  if (wanted(s, 'Z9')) {
    await range(s, '/dev/zoo.html?enemy=thrall&n=5&view=free');
    await calm(s);
    await s.wait(1);
    const second = await s.eval(() => {
      const st = window.__dev.sim.state, [lead, next] = st.enemies.slice().sort((a, b) => b.x - a.x), c = st.cores.find((c) => c.state === 'home');
      c.state = 'carried'; c.carrierId = lead.id; c.carryIdx = lead.carrying++; lead.mode = 'flee';
      window.__lead = lead;
      return next.id;
    });
    // 2 m ahead of the second in the file, and with it
    await s.eval((id) => {
      const e = () => window.__dev.sim.state.enemies.find((q) => q.id === id);
      const put = () => { const q = e(); if (q) window.__cam.path([{ t: 0, at: { x: q.px + (q.x - q.px) + 2, y: 1.3, z: 10 }, distance: 9.5, pitch: 16, yaw: 54 }], {}); window.__stopZ9 || requestAnimationFrame(put); };
      put();
    }, second);
    await s.wait(2);
    await s.record('Z9'); await s.wait(0.4);
    s.mark('burst');
    await s.eval(() => { const l = window.__lead; l.shield = 0; l.maxHp = 100; l.hp = 0.1; l.burn = 1; l.burnDps = 1e4; });
    for (let i = 0; i < 16; i++) { await s.wait(0.2); s.log(`    +${((i + 1) * 0.2).toFixed(1)} ${await s.sim((g) => JSON.stringify([g.state.enemies.map((e) => [e.id, e.carrying]), g.state.cores.filter((c) => c.state !== 'home').map((c) => c.state)]))}`); }
    await s.cut();
  }
}
