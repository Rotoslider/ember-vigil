/**
 * short-cores V1: the rule. First Light, four Sentries on the exit road and nothing else: every enemy walks to the cage, lifts a
 * core and is shot down on its way out. Clips: a (theft, kill, core floats), c (a late Thrall takes a core off the road), d (all come home), e (the Hearth, for the end card).
 */
import { calmLights, openRule } from './staging.mjs';
export const options = { name: 'sc-rule', size: '1080x1920', ai: 'none', maxMinutes: 40 };

export default async function (s) {
  await openRule(s);
  await calmLights(s);
  const want = (c) => !s.set.clips || s.set.clips.split('+').includes(c);
  const say = async (what) => s.log(`    ${what}: ${JSON.stringify(await s.sim((g) => ({ t: +g.state.time.toFixed(1), wave: g.state.wave.index + 1, cores: g.state.cores.map((c) => c.state[0]).join(''), enemies: g.state.enemies.length, problem: window.__problem })))}`);

  // ── a: wave 3, the first Thrall with a core
  await s.fast(() => s.until(() => window.__game.sim.state.wave.index === 2 && window.__game.sim.state.enemies.some((e) => e.carrying > 0), { every: 1, timeout: 600, what: 'the first carrier of wave 3' }));
  await say('first carrier');
  if (want('a')) {
    await s.camera.set({ at: { enemy: 'carrier' }, distance: 12, pitch: 38 });
    await s.waitGame(Number(s.set.lead ?? 1.6));
    await s.record('a');
    const first = await s.sim((g) => { const e = g.state.enemies.find((k) => k.carrying > 0); return { id: e.id, core: g.state.cores.findIndex((c) => c.carrierId === e.id) }; });
    const move = s.spawn(() => s.camera.path([{ t: 0, at: { enemy: first.id, once: true }, distance: 12, pitch: 38 }, { t: 5, at: { enemy: first.id, once: true }, distance: 24, pitch: 42 }], { ease: 'smooth', lag: 0.4 }));
    await s.until((id) => !window.__game.sim.state.enemies.some((e) => e.id === id), { arg: first.id, every: 1, what: 'the fall' });
    s.mark('fall'); await say('the carrier fell');
    await s.camera.follow({ core: first.core }, { distance: 16, pitch: 40, lag: 0.6, blend: 1.6 });
    await s.until((i) => window.__game.sim.state.cores[i].state === 'returning', { arg: first.core, every: 1 });
    s.mark('drift');
    await s.wait(4.5);
    await s.cut();
    await s.join(move);
    await say('end of a');
  }
  // ── b: wave 4, the cage has just been emptied: the first one that comes too late, while there are few cores on the road
  if (want('b')) {
    await s.fast(() => s.until(() => { const { wave, cores } = window.__game.sim.state; return wave.index === 3 && cores.every((c) => c.state !== 'home'); }, { every: 1, timeout: 600, what: 'an empty cage' }));
    await s.eval((x) => { window.__late = x; }, Number(s.set.late ?? 46));
    // the one in front of those that found the cage empty, once they are out on the exit road
    await s.fast(() => s.until(() => window.__game.sim.state.enemies.some((e) => e.carrying === 0 && e.kind === 'thrall' && e.x > window.__late && e.z > 46), { every: 1, timeout: 60, what: 'the first late one' }));
    const early = await s.sim((g) => g.state.enemies.filter((e) => e.carrying === 0 && e.kind === 'thrall').sort((a, b) => b.x - a.x)[0].id);
    await say('the cage is empty');
    await s.camera.set({ at: { enemy: early }, distance: 16, pitch: 42, yaw: 95 });
    await s.wait(0.1);
    await s.record('b');
    await s.camera.follow({ enemy: early, once: true }, { distance: 16, pitch: 42, yaw: 95, lag: 0.4 });
    await s.until((id) => { const e = window.__game.sim.state.enemies.find((k) => k.id === id); return !e || e.carrying > 0; }, { arg: early, every: 1, timeout: 30, what: 'the first grab' });
    s.mark('grab'); await say('the first grab');
    await s.wait(4);
    await s.cut();
  }
  // ── c: wave 4, the one that came too late for the cage
  if (want('c')) await s.fast(() => s.until(() => { const { wave, enemies, cores } = window.__game.sim.state; return wave.index === 3 && cores.every((c) => c.state !== 'home') && enemies.filter((e) => e.carrying === 0).length <= 2 && enemies.length <= 9; }, { every: 1, timeout: 600, what: 'the late ones' }));
  await say('the late ones');
  const late = await s.sim((g) => g.state.enemies.filter((e) => e.carrying === 0).sort((a, b) => b.goalDist - a.goalDist)[0]?.id ?? 0);
  s.log(`    late one: ${JSON.stringify(await s.sim((g, id) => g.state.enemies.filter((e) => !e.carrying).map((e) => [e.id, e.kind, +(e.x / 4).toFixed(1), +(e.z / 4).toFixed(1), +g.state.time.toFixed(2)]), late))}`);
  if (want('c') && late) {
    await s.camera.set({ at: { enemy: late }, distance: 18, pitch: 50, yaw: 100 });
    await s.wait(0.2);
    await s.record('c');
    await s.camera.follow({ enemy: late, once: true }, { distance: 18, pitch: 50, yaw: 100, lag: 0.4 });
    await s.until((id) => window.__game.sim.state.enemies.find((e) => e.id === id)?.carrying > 0, { arg: late, every: 1, timeout: 30, what: 'the grab' });
    s.mark('grab'); await say('the grab');
    await s.until((id) => !window.__game.sim.state.enemies.some((e) => e.id === id), { arg: late, every: 1 });
    s.mark('fall'); await say('it fell');
    await s.wait(1.2);
    await s.cut();
  }
  // ── d: the way home
  await s.until(() => window.__game.sim.state.enemies.length === 0, { every: 1 });
  if (want('d')) {
    await s.camera.set({ at: { x: 60.8, z: 50 }, distance: 42, pitch: 50 });
    await s.speed(4);
    await s.wait(0.1);
    await s.record('d');
    await s.until(() => window.__game.sim.state.cores.every((c) => c.state === 'home'), { every: 1, timeout: 30, what: 'all home' });
    s.mark('home'); await say('all home');
    await s.wait(1.2);
    await s.cut();
  }
  // ── e: the Hearth with all ten home again, behind the end card
  if (want('e')) {
    await s.until(() => window.__game.sim.state.cores.every((c) => c.state === 'home'), { every: 1, timeout: 60, what: 'all home' });
    await s.speed(1);
    await s.camera.set({ at: 'hearth', distance: 30, pitch: 24 });
    await s.camera.orbit({ at: 'hearth', distance: 24, pitch: 20, speed: 9, blend: 4 });
    await s.wait(1);
    await s.record('e');
    await s.wait(7);
    await s.cut();
  }
}
