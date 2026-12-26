/** Captions and title cards as a transparent film (page/overlay.js drawn on nothing), for the edit to lay on top. */
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fontCss } from './stage.mjs';
import { FPS, HERE, WORK, ensure } from './util.mjs';

let browser = null, page = null, size = '';
const code = readFileSync(path.join(HERE, 'page/overlay.js'), 'utf8');

async function open(W, H) {
  browser ??= await chromium.launch({ channel: 'chrome', headless: true });
  if (size === `${W}x${H}`) return;
  await page?.close();
  page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.setContent('<!doctype html><style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}</style><div id="over" style="position:fixed;inset:0"></div>');
  await page.evaluate(`window.__recFonts = ${JSON.stringify(fontCss())};`);
  await page.evaluate(code);
  await page.evaluate(([w, h]) => window.__overlay.mount(document.getElementById('over'), w, h), [W, H]);
  size = `${W}x${H}`;
}

/** One card of `sec` seconds as a film with transparency. Kept until the words, the style or the size change. */
export async function cardClip(kind, o, sec, [W, H]) {
  const key = createHash('sha1').update(JSON.stringify([kind, o, sec, W, H, code])).digest('hex').slice(0, 16);
  const file = path.join(ensure(path.join(WORK, 'cards')), `${key}.mov`);
  if (existsSync(file)) return file;
  await open(W, H);
  const frames = Math.round(sec * FPS);
  await page.evaluate(([kind, o, sec]) => { window.__overlay.frame(0); window.__overlay.add('card', kind, o, sec, 0); }, [kind, o, sec]);
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(FPS), '-i', '-', '-c:v', 'qtrle', '-pix_fmt', 'argb', '-f', 'mov', `${file}.part`], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = once(ff, 'close');
  // Between coming and going nothing moves (a title still grows a little), so those pictures are not drawn again.
  const still = kind === 'title' ? null : [kind === 'chapter' ? Math.ceil(((o.askAt ?? 1) + 0.6) * FPS) : Math.ceil(0.9 * FPS), frames - Math.ceil(0.36 * FPS)];
  let png = null;
  for (let i = 0; i < frames; i++) {
    if (!(still && png && i > still[0] && i < still[1])) {
      await page.evaluate((t) => window.__overlay.frame(t), (i * 1000) / FPS + 0.01);
      png = await page.screenshot({ omitBackground: true, type: 'png' });
    }
    if (!ff.stdin.write(png)) await once(ff.stdin, 'drain');
  }
  ff.stdin.end();
  const [exit] = await closed;
  if (exit !== 0) throw new Error('the card could not be written');
  await page.evaluate(() => window.__overlay.remove('card'));
  renameSync(`${file}.part`, file);
  return file;
}

/** One picture: `still` (a file) or nothing behind a card at time `t`. */
export async function cardStill(kind, o, [W, H], out, { background, t = 3, quality = 92 } = {}) {
  await open(W, H);
  await page.evaluate(([kind, o, bg, t]) => {
    document.body.style.background = bg ? `url(${bg}) center/cover` : 'transparent';
    window.__overlay.frame(0); window.__overlay.add('card', kind, o, null, 0); window.__overlay.frame(t * 1000);
  }, [kind, o, background ? `data:image/png;base64,${readFileSync(background).toString('base64')}` : null, t]);
  await page.waitForTimeout(150);
  await page.screenshot({ path: out, ...(out.endsWith('.png') ? { type: 'png', omitBackground: !background } : { type: 'jpeg', quality }) });
  await page.evaluate(() => { window.__overlay.remove('card'); document.body.style.background = 'transparent'; });
  return out;
}
export async function closeCards() { await browser?.close(); browser = page = null; size = ''; }
