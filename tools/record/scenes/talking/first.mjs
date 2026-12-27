/** First Light, the battles of the lesson. One clip each, on a fresh battle: --set clip=open+status, --set take=2. Needs --ai full. */
import { EMPTY, FIRST, GATE, answer, ask, battle, calm, film, holdWave, micStandIn, must, report, say, silent, stand, type, watch } from './common.mjs';

export const options = { name: 'talking-first', size: '2560x1440', ai: 'full', maxMinutes: 20, initScripts: [micStandIn] };
const FLUX = '.ev-h-flux', CORES = '.ev-h-cores', SENTRY = [0.27, 0.935], SCORCH = [0.306, 0.935];
const TWO = [['sentry', 4, 3], ['sentry', 9, 8]];
/** A pad by the Hearth that its pillar of fire does not hide. */
const HEARTH = [9, 13];
const call = (s) => s.eval(() => window.__app.commands.callNextWave());
const clear = (s, timeout = 120) => s.until(() => !window.__game.sim.state.wave.inProgress, { every: 1, timeout, what: 'the end of the wave' });

const clips = {
  /** S07 to S15, S33, S35: three exchanges while the battle is paused, the receipt, and then the wave. */
  async open(s, name) {
    await battle(s, FIRST, { voices: true });
    await s.camera.orbit({ at: 'hearth', speed: 0.35 });
    s.showPointer(true);
    await s.record(name); const done = watch(s);
    await s.wait(0.5);
    s.mark('space'); await s.key('Space');
    await s.wait(5.3);
    const a = await type(s, 'What are Skitters?', { n: 1, before: 2.2, after: 1.8 });
    await answer(s, a, { n: 1, voice: true });
    await s.wait(3.5);
    await ask(s, 'ROOK, what should I build first?', { n: 2, voice: true });
    await must(s, /^[^.]*Scorch/i, /sentry (?:is|first)/i);
    await s.wait(0.6);
    await s.move(SENTRY); await s.wait(2.6); await s.move(SCORCH, { dur: 0.5 }); await s.wait(4.6);
    s.mark('flux'); await s.move(FLUX); await s.wait(3.8);
    await ask(s, 'Do that', { n: 3, voice: true });
    await s.wait(1.5); await silent(s); // his remark on the tower that stands now
    await s.wait(0.5); s.mark('receipt');
    s.log(`  receipt line: ${JSON.stringify(await s.eval(() => { const l = [...document.querySelectorAll('.ev-h-log__line--system')].at(-1).getBoundingClientRect(); return [l.x, l.y, l.width, l.height, innerHeight]; }))}`); await s.move([0.475, 0.795]); await s.wait(6.6);
    s.mark('rest'); await s.wait(4);
    s.mark('go');
    await s.all(() => s.camera.to({ at: { tower: 'last' }, distance: 40 }, 1.5), async () => { await s.wait(0.5); s.mark('space2'); await s.key('Space'); await s.wait(3); s.mark('n'); await s.key('n'); });
    await s.until(() => window.__game.sim.state.wave.inProgress, { every: 1 });
    await clear(s); s.mark('clear');
    await s.wait(0.5); await silent(s); s.mark('quiet'); await s.wait(1.5); await done();
    await s.cut(); await report(s, name);
  },
  async status(s, name) {
    await battle(s, FIRST, { voices: true });
    await stand(s, ...TWO);
    await s.fast(async () => { for (let i = 0; i < 2; i++) { await call(s); await s.until(() => window.__game.sim.state.wave.inProgress, { every: 1 }); await clear(s); } });
    await holdWave(s, 60); await s.wait(9); await calm(s); // her remark on the wave and the next intel are over
    s.showPointer(true);
    await s.record(name); const done = watch(s);
    s.mark('tour');
    for (const at of [FLUX, CORES, [0.245, 0.157], '.ev-hud__tl']) { await s.move(at, { dur: 0.75 }); await s.wait(1.05); }
    await s.wait(1.2);
    const id = await type(s, 'Which tower is doing the most work?');
    s.spawn(async () => {
      await s.until(() => window.__app.state.hud.peek().speaking !== null, { every: 1, timeout: 40 });
      await s.wait(1.5); s.mark('click'); await s.click({ cell: [4, 3] });
    });
    await answer(s, id, { voice: true }); await must(s, /thirteen kills|13 kills|kills, thirteen/i, /fifty.two/i);
    await s.wait(2.5); await done();
    await s.cut(); await report(s, name);
  },
  async this(s, name) {
    await battle(s, FIRST); await stand(s, ...TWO); await holdWave(s); await silent(s);
    s.showPointer(true);
    await s.record(name); await s.wait(0.8);
    s.mark('click'); await s.click({ cell: [9, 8] }); await s.wait(1.2);
    await ask(s, 'Upgrade this one');
    await s.wait(5.5); await s.cut(); await report(s, name);
  },
  /** S22: two of a kind: he asks which, and the answer to the question is the order. */
  async sell(s, name) {
    await battle(s, FIRST, { not: EMPTY });
    await s.eval(() => { window.__game.sim.state.flux = 620; });
    await stand(s, ['scorch', 4, 3], ['scorch', ...HEARTH]); await holdWave(s); await silent(s);
    s.showPointer(true); await s.placePointer([0.42, 0.3]);
    await s.record(name); await s.wait(0.4);
    s.mark('both'); await s.move({ cell: [4, 3] }, { dur: 0.6 }); await s.wait(0.8); await s.move({ cell: HEARTH }, { dur: 0.7 }); await s.wait(0.9); await s.move([0.42, 0.62], { dur: 0.5 });
    await ask(s, 'Sell the Scorch', { n: 1 });
    await s.wait(3.2);
    await ask(s, 'The one by the Hearth', { n: 2 });
    await s.wait(6); await s.cut(); await report(s, name);
  },
  /** S22b: two orders in one line. */
  async two(s, name) {
    await battle(s, FIRST); await holdWave(s);
    s.showPointer(true);
    await s.record(name); await s.wait(0.5);
    await ask(s, 'Build a Sentry by the gate and a Scorch by the Hearth', { perSecond: 20 }); await must(s, /./, /(?:three|four|five) hundred|nearly|both of them up/i);
    await s.wait(6); await s.cut(); await report(s, name);
  },
  async reflex(s, name) {
    await battle(s, FIRST); await stand(s, ...TWO); await holdWave(s); await silent(s);
    s.showPointer(true);
    await s.record(name); await s.wait(0.4);
    for (const [i, [words, after]] of [['pause', 1.2], ['resume', 1], ['faster', 1.2], ['Send the next wave', 13]].entries()) { await type(s, words, { n: i + 1, before: 0.15, after: 0.25 }); await s.wait(after); }
    await s.cut(); await report(s, name);
  },
  async say(s, name) {
    await battle(s, FIRST, { voices: true, not: GATE }); await holdWave(s);
    await s.camera.orbit({ at: 'hearth', speed: 0.35 });
    s.showPointer(true);
    await calm(s); await s.record(name); const done = watch(s);
    await s.move('.ev-h-ask__mic'); s.mark('mic'); await s.wait(6.9);
    // V let go: the hand leaves the button and its tooltip, and goes to where the new tower rises
    const hand = s.spawn(async () => {
      await s.until(() => window.__app.state.hud.peek().listening, { every: 1 }); await s.until(() => !window.__app.state.hud.peek().listening, { every: 1 });
      await s.wait(0.2); await s.move([0.34, 0.33], { dur: 0.9 });
      await s.until(() => window.__game.sim.state.towers.length > 0, { every: 1 }); await s.wait(0.5); s.mark('hand'); await s.move({ tower: 'last' }, { dur: 0.6 }); await s.wait(2.6); await s.move([0.34, 0.33], { dur: 0.8 });
    });
    s.log(`  heard: ${await say(s, 'put-a-sentry-near-the-gate.wav')}`);
    await must(s, /^.{0,125}$/, /once|first wave/i); // a short answer: the picture waits while he speaks
    await s.join(hand); await s.wait(6.3); await done();
    await s.cut(); await report(s, name);
  },
  async hearse(s, name) {
    await battle(s, FIRST, { not: GATE }); await holdWave(s);
    await s.record(name); await s.wait(0.5);
    s.log(`  heard: ${await say(s, 'show-me-the-hearth.wav')}`);
    await s.wait(3); await s.cut(); await report(s, name);
  },
  async rail(s, name) {
    await battle(s, FIRST, { not: GATE }); await holdWave(s);
    s.showPointer(true); await s.placePointer([0.55, 0.75]);
    await s.record(name); await s.wait(0.5);
    await ask(s, 'Build a Rail by the gate');
    await s.wait(1.4); await s.move(SENTRY); s.mark('cards'); await s.move([0.74, 0.93], { dur: 2.2 }); await s.wait(1.5);
    await s.cut(); await report(s, name);
  },
  async poor(s, name) {
    await battle(s, FIRST); await stand(s, ['sentry', 4, 3], ['scorch', 9, 11]);
    await s.eval(() => { const g = window.__game.sim; g.upgrade(g.state.towers.find((t) => t.kind === 'sentry').id); });
    await stand(s); await holdWave(s); await silent(s);
    s.showPointer(true);
    await s.record(name); await s.wait(0.5);
    await ask(s, 'Build a Scorch by the Hearth');
    await s.wait(1.4); s.mark('flux'); await s.move(FLUX); await s.wait(4);
    await s.cut(); await report(s, name);
  },
  async running(s, name) {
    await battle(s, FIRST, { voices: true }); await stand(s, ['sentry', 20, 11]); await calm(s);
    await call(s); await s.wait(3); await calm(s, 2.5); // she has said what she has to say about this wave
    s.showPointer(true);
    await s.record(name); const done = watch(s); await s.wait(0.5);
    await ask(s, 'Send the next wave', { voice: true, after: 2 }); // the narration ends before she answers
    await s.wait(1.5); await done(); await s.cut(); await report(s, name);
  },
  /** Under the list at the end: a wave on the road, nobody speaks. */
  async wave(s, name) {
    await battle(s, FIRST); await stand(s, ['scorch', 4, 3], ['sentry', 9, 8], ['sentry', 6, 5]).catch(() => undefined);
    await s.fast(async () => { await call(s); await s.until(() => window.__game.sim.state.wave.inProgress, { every: 1 }); await clear(s); });
    await calm(s, 2); await call(s); await s.until(() => window.__game.sim.state.enemies.length > 2, { every: 1 });
    await s.record(name); await s.wait(9); await s.cut(); await report(s, name);
  },
  async hands(s, name) {
    await battle(s, FIRST); await stand(s, ['sentry', 4, 3]);
    await call(s); await s.until(() => window.__game.sim.state.wave.inProgress, { every: 1 }); await clear(s); await s.wait(1); await silent(s);
    s.showPointer(true); await s.placePointer([0.38, 0.3]);
    await s.record(name);
    s.mark('click'); await s.click({ cell: [4, 3] }); await s.wait(0.45);
    s.mark('t'); await s.key('t'); await s.wait(1.1);
    await s.key('Escape'); s.mark('rewind'); await s.move('.ev-hud__rewind', { dur: 0.8 }); await s.wait(1.1);
    s.mark('menu'); await s.key('Escape'); await s.wait(0.5);
    await s.move({ button: /Restart mission/ }, { dur: 0.6 }); await s.wait(0.6); await s.move({ button: /Settings/ }, { dur: 0.5 }); await s.wait(3);
    await s.cut(); await report(s, name);
  },
};
export default (s) => film(s, clips);
