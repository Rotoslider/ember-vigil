/**
 * Test of the hand-turned clock: animations that begin in the middle of nowhere, as when something has just loaded, must move by
 * page time only, from their first moment, and must say when they end. Fails with a list of what was wrong. Films a second of it.
 */
export const options = { name: 'clock', size: '1280x720', ai: 'none' };

const CARD = `<!doctype html><title>clock</title><style>body{margin:0;background:#123}.b{width:80px;height:80px;background:#fa0;margin:8px}
@keyframes go{from{transform:translateX(0)}to{transform:translateX(1000px)}}.k{animation:go 500ms linear both}.d{animation:go 500ms 250ms linear both}
.t{transition:transform 500ms linear}.t.on{transform:translateX(1000px)}#v{height:100px;width:200px;overflow:auto}#v div{height:1000px}</style>
<div id=v><div></div><p id=p>end</p></div>`;
const EVERY = 1000 / 60;

export default async function (s) {
  await s.page.route('**/clock-card', (r) => r.fulfill({ contentType: 'text/html', body: CARD }));
  await s.open('/clock-card');
  await s.wait(0.2);
  await s.record('clock');
  const wrong = [];
  const near = (what, got, want, by = 0.6) => { if (!(Math.abs(got - want) <= by)) wrong.push(`${what}: ${got}, expected ${want}`); };
  // Between two pictures, where the page's own promises come in while it loads; then the wall clock runs on without a picture.
  await s.eval(() => {
    window.ends = [];
    for (const type of ['animationend', 'transitionend']) document.addEventListener(type, (e) => window.ends.push([e.target.id, performance.now()]));
    for (const c of ['k', 'd', 't', 'w']) { const e = document.createElement('div'); e.className = `b ${c}`; e.id = c; document.body.append(e); }
    document.getElementById('t').getBoundingClientRect();
    document.getElementById('t').classList.add('on');
    document.getElementById('w').animate([{ transform: 'translateX(0)' }, { transform: 'translateX(1000px)' }], { duration: 500, fill: 'both' });
    document.getElementById('p').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    window.t0 = performance.now();
  });
  await new Promise((r) => setTimeout(r, 1500));
  let scrolled = 0;
  for (let i = 1; i <= 60; i++) {
    await s.tick();
    const v = await s.eval(() => ({ x: ['k', 'd', 't', 'w'].map((id) => new DOMMatrix(getComputedStyle(document.getElementById(id)).transform).m41), top: document.getElementById('v').scrollTop }));
    const at = (delay) => Math.min(1000, Math.max(0, ((i - 1) * EVERY - delay) * 2)); // taken over at the end of the first picture
    near(`keyframes, picture ${i}`, v.x[0], at(0)); near(`with a delay, picture ${i}`, v.x[1], at(250));
    near(`transition, picture ${i}`, v.x[2], at(0)); near(`script, picture ${i}`, v.x[3], at(0));
    if (v.top < scrolled) wrong.push(`the scrolling went back at picture ${i}`);
    if (i === 5) near('smooth scrolling is on its way (share)', v.top > 0 && v.top < 900 ? 1 : 0, 1);
    scrolled = v.top;
  }
  const { ends, t0, full } = await s.eval(() => ({ ends: window.ends, t0: window.t0, full: document.getElementById('v').scrollHeight - 100 }));
  near('smooth scrolling arrives', scrolled, full, 40);
  for (const [id, ms] of [['k', 500], ['d', 750], ['t', 500]]) {
    const e = ends.filter((x) => x[0] === id);
    if (e.length !== 1) wrong.push(`${e.length} end events from ${id}`); else near(`end event of ${id}`, e[0][1] - t0, ms + EVERY, EVERY * 1.5);
  }
  await s.cut();
  if (wrong.length) throw new Error(`the clock leaks:\n    ${wrong.slice(0, 12).join('\n    ')}${wrong.length > 12 ? `\n    and ${wrong.length - 12} more` : ''}`);
  s.log('  clock: keyframes, delay, transition, script animation, smooth scrolling and end events all keep page time');
}
