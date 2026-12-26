/** Screens: T1 the logo striking up on black, M1 the first world, M2 the strip of chapters, Q the quiet station behind the title.   --set only=T1+M+Q */
import { at, glide, wanted } from './common.mjs';
export const options = { name: 'menus', size: '3840x2160', ai: 'none', maxMinutes: 10 };
export default async function (s) {
  const { W, H } = s;
  if (wanted(s, 'T1')) {
    await s.open('/?save=0&screen=title&nointro=1&vista=none');
    // the same magnifying glass, there before the first letter is drawn: the logo alone. (It stands still: while its strength changes, the browser leaves tiles of the page out. The edit comes nearer.)
    const css = () => { const w = 1920 / 2.5, x = 0.1865 * 1920 - w / 2, y = 0.2 * 1080 - (w * 9) / 32; return `#ui{transform-origin:0 0;transform:translate(${(-x * W) / w}px,${(-y * W) / w}px) scale(${1920 / w})}`; };
    await s.until((c) => { if (!document.head || !document.getElementById('ui')) return false; const e = document.createElement('style'); e.id = 'lens'; e.textContent = c; document.head.append(e); return true; }, { arg: css(), every: 1, timeout: 600 });
    await s.until(() => window.__app?.state?.screen.peek() === 'title' && document.querySelector('.ev-screen[data-screen="title"]'), { every: 1, timeout: 600 });
    await s.record('T1');
    await s.wait(6);
    await s.cut();
  }
  if (wanted(s, 'M')) {
    await s.open('/?save=0&screen=campaign&nointro=1');
    await s.ready();
    await s.screen('campaign');
    await s.wait(3);
    // a magnifying glass on the page itself: sharp at any size, and nothing on the screen is changed
    const lens = (x, y, w) => s.eval(([x, y, w, W, H]) => { const k = 1920 / w, e = document.getElementById('ui'); e.style.transformOrigin = '0 0'; e.style.transform = `translate(${(-x * k * W) / 1920}px, ${(-y * k * H) / 1080}px) scale(${k})`; }, [x, y, w, W, H]);
    await lens(0, 470, 585); await s.wait(0.5);
    await s.record('M1');
    await s.wait(5.2);
    await s.cut();
    await lens(0, 772, 540); await s.wait(1);
    await s.record('M2');
    await s.over(6.8, (k) => { const e = 0.15 * k + 0.85 * (k * k * (3 - 2 * k)); return lens(885 * e, 772, 540); });
    await s.cut();
    await s.eval(() => { document.getElementById('ui').style.transform = ''; });
  }
  if (wanted(s, 'Q')) {
    await s.open('/?save=0&screen=title&nointro=1&vista=quiet&background=1');
    await s.ready();
    await s.screen('title');
    await s.settings({ volumeMusic: 0, volumeVoice: 0, volumeSfx: 0.8, volumeMaster: 0.8 });
    await s.hud(false, 0);
    await s.wait(4);
    await s.record('Q'); await s.wait(14); await s.cut();
  }
}
