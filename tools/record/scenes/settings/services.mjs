/**
 * C14: Minds and the AI services screen, from nothing set up to two services saved. Needs standin.mjs around it.
 * The game prints an example address of a home network over the Address field; that line is kept invisible here (and the edit's crops leave it out as well).
 */
import { KEY } from './key.mjs';
export const options = { name: 'services', size: '2560x1440', ai: 'none', maxMinutes: 14 };
const VEIL = () => {
  const hide = () => { for (const e of document.querySelectorAll('.ev-svc *, .ev-svc__foot *')) if (!e.childElementCount) { const home = /192\.168/.test(e.textContent); if (home || e.dataset.veil) { e.style.visibility = home ? 'hidden' : ''; e.dataset.veil = '1'; } } };
  new MutationObserver(hide).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
};
export default async function (s) {
  const row = (name) => ({ role: 'radio', name });
  const paste = (t) => s.page.keyboard.insertText(t);
  const save = '.ev-svc__foot .ev-btn--primary', undo = '.ev-svc__foot .ev-btn--ghost', test = '.ev-svc__try button', tile = (n) => ({ sel: '.ev-svc__tile', nth: n });
  const words = (re) => ({ text: re });
  const at = (sel, fx = 0.5, fy = 0.5, o = {}) => ({ ...(typeof sel === 'string' ? { sel } : sel), fx, fy, ...o });
  /** The pointer runs under a line of text, as a finger does. */
  const under = async (place, sec, from = 0.05, to = 0.8, fy = 1.05) => { await s.move(at(place, from, fy), { dur: 0.6 }); await s.move(at(place, to, fy), { dur: sec, arc: 0.004 }); };
  /** Rolls the list on the left until an entry can be reached. */
  const bring = async (re) => {
    for (let i = 0; i < 12; i++) {
      const p = await s.find(row(re));
      if (p.y < s.H * 0.72 && p.y > s.H * 0.2) return;
      if (!i) await s.move([0.33, 0.6], { dur: 0.45 });
      await s.wheel(p.y > s.H * 0.5 ? 1 : -1, { sec: 0.14 });
    }
  };
  /** The panel on the right back to its top (a test rolls it down). */
  const top = async () => { await s.move([0.86, 0.45], { dur: 0.4 }); await s.wheel(-8, { sec: 0.4 }); await s.wait(0.1); };
  const answered = () => s.until(() => /answered in|spoke in/.test(document.querySelector('.ev-svc')?.innerText ?? ''), { timeout: 60, what: 'the green box' });
  await s.open('/?nointro=1&vista=quiet&screen=settings'); await s.ready(); await s.screen('settings'); await s.eval(VEIL); await s.wait(2);
  await s.placePointer([0.6, 0.4]);
  const only = s.set.part ?? 'ab';
  if (only.includes('a')) {
  await s.record('c14a');
  // 1 the lamps
  s.mark('lamps'); await s.wait(0.6);
  for (let i = 0; i < 3; i++) { await s.move(at({ sel: '.ev-set__lamp', nth: i }, 0.62), { dur: 0.7 }); await s.wait(0.7); }
  await s.wait(3.2);
  s.mark('nothing'); await under({ sel: '.ev-set__lamps p' }, 2.4);
  await s.wait(0.6);
  s.mark('cards'); for (let i = 0; i < 3; i++) { await s.move(at({ sel: '.ev-mind', nth: i }, 0.5, 0.75), { dur: 0.6 }); await s.wait(0.9); }
  await s.wait(0.6);
  // 2, 3 the screen
  s.mark('setup'); await s.move({ button: /Set up AI services/ }, { dur: 0.7 }); await s.click(); await s.screen('services'); s.mark('services'); await s.wait(1.2);
  for (let i = 0; i < 3; i++) { s.mark(`tile ${i}`); await s.move(at(tile(i), 0.7), { dur: 0.6 }); await s.wait(0.9); }
  await s.move([0.33, 0.5], { dur: 0.9 }); await s.wait(1.2);
  // 4 a program on this computer
  s.mark('lmstudio'); await s.move(row(/LM Studio/), { dur: 0.6 }); await s.click(); await s.wait(1.5);
  s.mark('address'); await under('input[aria-label="Address"]', 1.4, 0.05, 0.5, 0.95); await s.wait(1.6);
  // 5 what is sent
  s.mark('sent'); { const box = words(/Stays on this computer/); await s.move(at(box, 0.05, 0.3), { dur: 0.8 }); await s.wait(1.4); await s.move(at(box, 0.85, 0.35), { dur: 2.2, arc: 0.01 }); await s.move(at(box, 0.1, 0.7), { dur: 0.7 }); await s.move(at(box, 0.8, 0.75), { dur: 2.4, arc: 0.01 }); await s.wait(1.2); }
  // 6 test, save
  s.mark('test'); await s.move(test, { dur: 0.7 }); await s.click(); s.mark('tested'); await answered(); s.mark('answered'); await s.wait(3);
  s.mark('save'); await s.move(save, { dur: 0.7 }); await s.click(); s.mark('saved'); await s.wait(2.6);
  // 7 an online provider
  s.mark('online'); await bring(/OpenRouter/); await s.wait(0.2); await s.move(row(/OpenRouter/), { dur: 0.5 }); await s.click(); s.mark('openrouter'); await s.wait(0.5); await top(); s.mark('amber');
  await s.move(at(words(/Goes over the internet to OpenRouter/), 0.1, 0.4), { dur: 0.9 }); await s.wait(1.2); await s.move(at(words(/Goes over the internet to OpenRouter/), 0.8, 0.6), { dur: 2.4, arc: 0.02 }); await s.wait(1.2);
  s.mark('key field'); await s.move(at('input[aria-label="API key"]', 0.3, 0.6), { dur: 0.7 }); await s.wait(3.2);
  s.mark('cost'); { const note = words(/What it costs goes to/); await s.move(at(note, 0.1, 0.35), { dur: 0.9 }); await s.wait(0.8); s.mark('limit'); await s.move(at(note, 0.75, 0.38), { dur: 1.6, arc: 0.01 }); await s.wait(0.8); s.mark('fifty'); await s.move(at(note, 0.25, 0.62), { dur: 0.9 }); await s.wait(1.6); s.mark('cents'); await s.move(at(note, 0.55, 0.97), { dur: 1.2 }); await s.wait(1.8); }
  s.mark('adults'); await under(words(/Only for adults/), 2.6, 0.05, 0.6, 0.35); await s.wait(1.4);
  s.mark('fold'); await s.move('.ev-svc__fold', { dur: 0.9 }); await s.click(); s.mark('folded'); await s.wait(2.6); await s.click('.ev-svc__fold'); await s.wait(0.8);
  // 8 a server with a key
  s.mark('server'); await bring(/^Another server/); await s.move(row(/^Another server/), { dur: 0.7 }); await s.click(); s.mark('server on'); await s.wait(0.5); await top(); s.mark('server top');
  await s.click('input[aria-label="Address"]', { dur: 0.5 }); await s.wait(0.2); s.mark('pasted'); await paste('127.0.0.1:8827'); await s.wait(0.6);
  await s.move(at(words(/Stays on this computer/), 0.3, 0.4), { dur: 0.8 }); await s.wait(0.8);
  s.mark('key'); await s.click('input[aria-label="API key"]', { dur: 0.7 }); await s.wait(0.25); s.mark('dots'); await paste(KEY); await s.wait(1);
  s.mark('goes'); await under(words(/The key goes to/), 2, 0.05, 0.9); await s.wait(0.5);
  s.mark('ask'); await s.move({ button: /Ask this server for its models/ }, { dur: 0.5 }); await s.click(); await s.wait(0.9);
  await s.click('input[aria-label="Model"]', { dur: 0.5 }); await s.wait(0.5); await s.click({ role: 'option', name: /stand-in-mini/ }, { dur: 0.35 }).catch(() => s.click('[role="option"]')); await s.wait(0.25);
  s.mark('test 2'); await s.move(test, { dur: 0.5 }); await s.click(); await answered(); s.mark('answered 2'); await s.wait(0.9);
  s.mark('save 2'); await s.move(save, { dur: 0.6 }); await s.click(); s.mark('saved 2'); await s.wait(1.6);
  // 9 where the key is
  s.mark('kept'); await s.move(at('input[aria-label="API key"]', 0.4, 0.8), { dur: 1.1 }); await s.wait(5.2);
  s.mark('ends'); await s.move(at(words(/Key saved/), 0.75, 0.9), { dur: 0.7 }); await s.wait(1.5); await s.move({ button: /^Remove/ }, { dur: 0.6 }); await s.wait(2.4);
  await s.cut();
  } else { await s.click({ button: /Set up AI services/ }); await s.screen('services'); await s.wait(1); }
  if (!only.includes('b')) return;
  await s.record('c14b'); await s.wait(0.3);
  // 10 voices
  s.mark('voices'); await s.move(tile(1), { dur: 0.8 }); await s.click(); s.mark('voices on'); await s.wait(1);
  await s.move(at(row(/browser/i), 0.4, 0.7), { dur: 0.8 }); await s.wait(1.9); s.mark('begin'); await s.move(at(words(/This browser has no voices/), 0.3, 0.8), { dur: 0.9 }).catch(() => undefined); await s.wait(3.2);
  // 11 a program for voices
  s.mark('voice server'); await bring(/^Another server/); await s.move(row(/^Another server/), { dur: 0.6 }); await s.click(); s.mark('voice server on'); await s.wait(0.5);
  await s.click('input[aria-label="Address"]', { dur: 0.5 }); await paste('127.0.0.1:8827'); await s.wait(0.3); await s.click('input[aria-label="API key"]', { dur: 0.45 }); await paste(KEY); await s.wait(0.35);
  await s.move({ button: /Ask this server for its voices/ }, { dur: 0.45 }); await s.click(); await s.until(() => [...document.querySelectorAll('.ev-svc__cast input')].filter((i) => i.value).length === 5, { timeout: 30, what: 'the cast' }); s.mark('cast full'); await s.wait(1);
  // 12 the cast
  s.mark('cast'); const actor = (n) => ({ sel: '.ev-svc__actor', nth: n });
  await s.move(at(actor(0), 0.2), { dur: 0.6 }); await s.move(at(actor(4), 0.2), { dur: 1.3, arc: 0.01 }); await s.wait(0.2);
  s.mark('list'); await s.click('[aria-label="Voice of VESTA"]', { dur: 0.6 }); await s.wait(1.2); await s.key('Escape'); await s.wait(0.6); await s.move(at(actor(1), 0.3), { dur: 0.7 }); await s.wait(0.8);
  s.mark('hear'); await s.move({ button: /Hear ROOK/ }, { dur: 0.6 }); await s.click(); s.mark('pressed'); await s.until(() => window.__app.state.voiceLevel?.peek?.() > 0.02, { timeout: 30, every: 1, what: 'ROOK' }).catch(() => undefined); s.mark('rook speaks'); await s.wait(7.2);
  // 13 what is sent, prepare ahead
  s.mark('sent voices'); await s.move(at(words(/Stays on this computer/), 0.1, 0.4), { dur: 0.8 }); await s.move(at(words(/Stays on this computer/), 0.8, 0.6), { dur: 2.2, arc: 0.01 }); await s.wait(1.2);
  s.mark('ahead'); await s.move(at('[aria-label="Prepare lines ahead"]', 0.5, 1.2), { dur: 0.8 }); await s.wait(1.2); await s.move(at('.ev-svc__ahead', 0.5, 0.95), { dur: 1.6 }); await s.wait(2.0);
  s.mark('save 3'); await s.move(save, { dur: 0.6 }); await s.click(); s.mark('saved 3'); await s.wait(1.8);
  // 14 online voices
  s.mark('eleven'); await bring(/ElevenLabs/); await s.move(row(/ElevenLabs/), { dur: 0.5 }); await s.click(); s.mark('eleven on'); await s.wait(0.6);
  await s.move([0.86, 0.6], { dur: 0.5 }); await s.wheel(5, { sec: 0.6 }); await s.wait(0.2); s.mark('ahead off'); await s.move(at('[aria-label="Prepare lines ahead"]', 0.5, 1.2), { dur: 0.7 }); await s.wait(0.8); await s.move(at('.ev-svc__ahead', 0.6, 0.9), { dur: 1.6 }); await s.wait(3);
  await s.click(undo); await s.wait(0.8);
  // 15, 16 hearing
  s.mark('hearing'); await s.move(tile(2), { dur: 0.7 }); await s.click(); s.mark('hearing on'); await s.wait(1);
  await under(words(/sends what you say/), 4.2, 0.05, 0.9, 0.6); await s.wait(3);
  s.mark('whisper'); await bring(/whisper\.cpp/); await s.move(row(/whisper\.cpp/), { dur: 0.7 }); await s.click(); s.mark('whisper on'); await s.wait(0.6); await s.move(at(words(/Stays on this computer/), 0.1, 0.4), { dur: 0.8 }); await s.wait(1); await s.move(at(words(/Stays on this computer/), 0.8, 0.7), { dur: 3, arc: 0.02 }); await s.wait(3);
  await s.click(undo); await s.wait(0.6);
  // 17 the count
  s.mark('count'); for (const x of [0.12, 0.42, 0.75]) { await s.move(at('.ev-svc__usage', x, 0.7), { dur: 0.9 }); await s.wait(1.7); }
  await s.wait(0.8);
  // 18 back
  s.mark('back'); await s.key('Escape'); await s.screen('settings'); s.mark('settings'); await s.wait(1); await s.move(at({ sel: '.ev-set__lamp', nth: 0 }, 0.6), { dur: 0.8 }); await s.wait(0.9); await s.move(at({ sel: '.ev-set__lamp', nth: 2 }, 0.6), { dur: 0.8 }); await s.wait(1.6);
  s.mark('switches'); const flip = (l) => `[role="switch"][aria-label="${l}"]`, three = ['The Chorus thinks', 'VESTA and ROOK answer', 'Spoken voices'];
  await s.wait(1.2); for (const [i, l] of three.entries()) { await s.move(flip(l), { dur: 0.5 }); s.mark(`off ${i}`); await s.click(); await s.wait(0.85); }
  await s.wait(1); s.mark('on again'); for (const l of three) { await s.click(flip(l), { dur: 0.35 }); await s.wait(0.2); } await s.wait(2.2);
  await s.cut();
}
