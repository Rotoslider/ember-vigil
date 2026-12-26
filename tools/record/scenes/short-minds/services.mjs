/** The AI services screen of a fresh copy: your own computer, your own key, nothing. Film only from a server without services. */
import { MENU, styled } from './phone.mjs';
export const options = { name: 'services', size: '1080x1920', ai: 'none', initScripts: [styled(MENU)] };
export default async function (s) {
  await s.open('/?nointro=1&vista=battle&screen=services&save=0');
  await s.ready();
  await s.screen('services');
  await s.wait(1.5);
  await s.placePointer([0.9, 0.75]);
  s.showPointer(true, 1.5);
  const at = (t) => ({ sel: `.ev-svc__row:has-text("${t}")`, fx: 0.9, fy: 0.74 });
  /** The list rolled by hand, slow enough to read the names going by. */
  const roll = async (t, sec) => {
    const [from, to] = await s.eval((t) => { const b = [...document.querySelectorAll('.ev-svc__row')].find((x) => x.textContent.startsWith(t)), v = b.closest('.ev-scroll__view'), q = v.getBoundingClientRect(), r = b.getBoundingClientRect(); return [v.scrollTop, Math.max(0, Math.min(v.scrollHeight - v.clientHeight, v.scrollTop + r.top - q.top - (q.height - r.height) / 2))]; }, t);
    await s.over(sec, (k) => s.eval((y) => { document.querySelector('.ev-svc__row').closest('.ev-scroll__view').scrollTop = y; }, from + (to - from) * k * k * (3 - 2 * k)));
  };
  await s.record('services');
  // The clicks lie on the sentences "Your own computer." (2.8 s), "Your own key." (5.3 s), "Or nothing at all." (9.8 s).
  const until = (t) => s.wait(Math.max(0.02, t - (s.time - t0)));
  const t0 = s.time;
  await until(0.7);
  await roll('LM Studio', 0.7);
  await until(1.7);
  await s.move(at('LM Studio'), { dur: 0.85 });
  s.mark('local');
  await s.click();
  await until(3.7);
  await roll('OpenRouter', 0.95);
  await until(4.7);
  await s.move(at('OpenRouter'), { dur: 0.55 });
  s.mark('online');
  await s.click();
  await until(8.1);
  await roll('No service', 0.8);
  await until(8.9);
  await s.move(at('No service'), { dur: 0.7 });
  s.mark('none');
  await s.click();
  await s.wait(0.5);
  await s.move([0.8, 0.6], { dur: 0.9 });
  await until(13.5);
  await s.cut();
}
