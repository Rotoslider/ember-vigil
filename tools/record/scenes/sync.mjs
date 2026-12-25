/**
 * Test card: a page that flashes and beeps at the same moment, once a second, while a bar moves all the time.
 * `measure.mjs sync <clip>` finds the flashes and beeps in the clip and says how far apart they are.
 */
export const options = { name: 'sync', size: '1280x720', ai: 'none' };

const CARD = `<!doctype html><title>sync</title><style>body{margin:0;background:#000;overflow:hidden}#f{position:absolute;left:0;top:0;width:40vw;height:60vh;background:#000}
#c{position:absolute;left:0;top:80vh;width:6vw;height:10vh;background:#fff}@keyframes slide{from{transform:translateX(0)}to{transform:translateX(90vw)}}
#s{position:absolute;left:0;top:92vh;width:6vw;height:5vh;background:#fa0;animation:slide 4s linear infinite}canvas{display:none}</style>
<div id=f></div><div id=c></div><div id=s></div><script>
const ctx = new AudioContext(); void ctx.resume(); const f = document.getElementById('f'), c = document.getElementById('c');
let next = null, off = 0;
const tick = (t) => {
  requestAnimationFrame(tick);
  c.style.transform = 'translateX(' + (t / 4000 % 1) * 90 + 'vw)';
  if (ctx.state !== 'running') return;
  next ??= Math.ceil(t / 1000) * 1000 + 1000;
  if (t >= next - 1) {                                   // like the game: a sound starts in the frame that shows its cause
    next += 1000; off = t + 100; f.style.background = '#fff';
    const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 1000; g.gain.setValueAtTime(0.5, ctx.currentTime); g.gain.setValueAtTime(0, ctx.currentTime + 0.1);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.12);
  } else if (t >= off) f.style.background = '#000';
};
requestAnimationFrame(tick);
</script>`;

export default async function (s) {
  // A page of the same server with other contents, so that it stands under the same rules as the game.
  await s.page.route('**/sync-card', (r) => r.fulfill({ contentType: 'text/html', body: CARD }));
  await s.open('/sync-card');
  await s.wait(1.5);
  await s.record(`sync-${s.exact ? 'exact' : 'live'}`);
  await s.wait(Number(s.set.sec ?? 12));
  await s.cut();
}
