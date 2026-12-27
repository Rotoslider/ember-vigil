/** The Minds panel of a fresh copy and typing with no service at all (--ai none), and ATLAS's wish field (clip atlas, --ai full). */
import { FIRST, film, report, type } from './common.mjs';

export const options = { name: 'talking-menus', size: '2560x1440', ai: 'none', maxMinutes: 10 };
const clips = {
  async minds(s, name) {
    await s.open('/?nointro=1&vista=none&screen=settings'); await s.ready(); await s.screen('settings'); await s.wait(1);
    await s.placePointer([0.6, 0.28]); s.showPointer(true);
    await s.record(name);
    await s.wait(1.5); await s.move([0.69, 0.195], { dur: 0.9 }); await s.wait(2.9); await s.move([0.69, 0.2225], { dur: 0.6 }); await s.wait(2.2); await s.move([0.69, 0.25], { dur: 0.6 }); await s.wait(5);
    await s.cut();
  },
  async none(s, name) {
    await s.open(FIRST); await s.ready(); await s.screen('mission'); s.showPointer(true); await s.placePointer([0.52, 0.62]); await s.wait(6);
    await s.record(name); await s.wait(0.3);
    await type(s, 'build a sentry', { n: 1 }); await s.wait(6);
    await type(s, 'What is coming next?', { n: 2 }); await s.wait(4);
    s.mark('v'); await s.key('v', { hold: 0.6 }); await s.wait(4);
    await s.cut(); await report(s, name);
  },
  async atlas(s, name) {
    await s.open('/?save=0&nointro=1&vista=none&screen=skirmish'); await s.ready(); await s.screen('skirmish'); await s.wait(1);
    await s.placePointer([0.3, 0.55]); s.showPointer(true);
    await s.record(name); await s.wait(0.6);
    await s.click('[aria-label="Wish for ATLAS"]'); await s.wait(1); await s.click({ text: 'A long spiral into the centre' }); await s.wait(1.2); await s.click({ text: 'Air lanes from every side' }); await s.wait(4);
    await s.cut();
    s.log(`  wish: ${await s.eval(() => document.querySelector('[aria-label="Wish for ATLAS"]').value)}`);
  },
};
export default (s) => film(s, clips);
