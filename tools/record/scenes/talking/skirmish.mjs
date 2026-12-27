/** Dryreach Sea, a skirmish with two gates and everything unlocked. Clips as in first.mjs. Needs --ai full. */
import { EMPTY, GATE, SKIRMISH, ask, answer, battle, film, holdWave, micStandIn, must, report, say, silent, stand, type } from './common.mjs';

export const options = { name: 'talking-skirmish', size: '2560x1440', ai: 'full', maxMinutes: 20, initScripts: [micStandIn] };
const clips = {
  /** S01: an order said aloud, and the fire on the road. */
  async lance(s, name) {
    await battle(s, SKIRMISH, { not: EMPTY });
    await stand(s, ['lance', 3, 7], ['javelin', 17, 11], ['stasis', 5, 7]); await silent(s);
    // The wave comes without the Cantor's line: this picture is about somebody else.
    await s.eval(() => { const g = window.__game.sim, p = g.getWavePlan(0); delete p.taunt; g.setWavePlan(p); window.__app.commands.callNextWave(); });
    await s.until(() => window.__game.sim.state.enemies.filter((e) => e.visible).length >= 4, { every: 1, timeout: 60, what: 'four enemies' });
    await s.record(name); await s.wait(0.5);
    s.spawn(async () => { await s.until(() => !window.__game.sim.state.abilities.find((a) => a.kind === 'orbital_lance').ready, { every: 1, timeout: 60 }); s.mark('fired'); });
    s.log(`  heard: ${await say(s, 'fire-the-orbital-lance.wav')}`);
    await must(s, /./, /still|remain/i); // what is still on the road when she answers is ash a second later
    await s.wait(14); await s.cut(); await report(s, name);
  },
  async gates(s, name) {
    await battle(s, SKIRMISH, { not: GATE }); await holdWave(s); s.showPointer(true);
    await s.record(name); await s.wait(3);
    await ask(s, 'Put a Lance at the northwest gate', { after: 1.1 });
    await s.wait(6.5); await s.cut(); await report(s, name);
  },
  async near(s, name) {
    await battle(s, SKIRMISH, { not: EMPTY }); await stand(s, ['lance', 3, 7]); await holdWave(s); await silent(s); s.showPointer(true);
    await s.record(name); s.mark('tour');
    await s.wait(0.9); await s.move([0.278, 0.236], { dur: 0.8 }); await s.wait(0.9); await s.move([0.836, 0.377], { dur: 0.9 }); await s.wait(1.8); await s.move([0.699, 0.657], { dur: 0.7 }); await s.wait(0.9);
    let id; await s.all(async () => { id = await type(s, 'Build a Stasis near the Lance'); }, async () => { await s.wait(1.2); await s.move({ tower: 'lance' }, { dur: 1 }); });
    await answer(s, id);
    await s.wait(4.5); await s.cut(); await report(s, name);
  },
  async javelin(s, name) {
    await battle(s, SKIRMISH); await holdWave(s); s.showPointer(true);
    await s.record(name); await s.wait(0.8);
    await ask(s, 'Build a Javelin by the northeast gate', { perSecond: 18, after: 0.2 });
    await s.wait(1.2); await s.move({ tower: 'javelin' }); await s.wait(5); await s.cut(); await report(s, name);
  },
  /** The view goes where it is asked to. */
  async show(s, name) {
    await battle(s, SKIRMISH, { not: EMPTY }); await stand(s, ['lance', 3, 7], ['stasis', 5, 7]); await holdWave(s); await silent(s); s.showPointer(true);
    await s.record(name); await s.wait(0.5);
    await type(s, 'Show me the northwest gate'); await s.wait(6); await s.cut(); await report(s, name);
  },
  /** S32: one half done, the other refused with its reason. */
  async mixed(s, name) {
    await battle(s, SKIRMISH); await stand(s, ['lance', 3, 7]); await holdWave(s); await silent(s); s.showPointer(true);
    await s.record(name); await s.wait(0.6);
    await ask(s, 'Upgrade the Lance and fire the Orbital Lance', { perSecond: 20 });
    await s.wait(1.6); s.mark('log'); await s.move({ sel: '.ev-h-log__line--system >> nth=-1', fy: 1.25 }); await s.wait(3);
    s.mark('line'); await s.move({ sel: '.ev-h-comms__line', fx: 0.75, fy: 1.02 }); await s.wait(3); s.mark('tower'); await s.move({ tower: 'lance' }); await s.wait(9); await s.cut(); await report(s, name);
  },
};
export default (s) => film(s, clips);
