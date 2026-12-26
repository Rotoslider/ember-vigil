/**
 * first-watch, the main session: boot, menus, First Light by hand, Tech, Skirmish, today's vigil. Every action is real pointer and keys.
 *
 *   EV_PORT=8841 EV_DIST=… EV_DATA_DIR=… npm run record -- tools/record/scenes/first-watch/fw-main.mjs --no-build --out videos/raw/first-watch --set part=mission
 *
 *   part=menus      fw-menus:    boot screen to "Launch mission"
 *   part=mission    fw-mission:  loading, the whole mission by the mission clock, debrief. Saves the profile it earned (won.json beside the clip)
 *   part=after      fw-tech, fw-skirmish, fw-vigil: with the profile that part=mission earned
 */
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { writeJson } from '../../lib/util.mjs';

// EV_DAY=2026-12-24: the calendar of that day, so that a clip filmed later shows the same "Today's vigil" as the others
const day = process.env.EV_DAY && Date.parse(`${process.env.EV_DAY}T12:00:00`);
const calendar = day ? [`{ const D = window.Date, off = D.now() - ${day}; window.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() - off); } static now() { return D.now() - off; } }; }`] : [];
export const options = { name: 'fw-main', size: '2560x1440', ai: 'voices', maxMinutes: 25, initScripts: calendar };

const folder = (s) => path.dirname(s.stage.take.file);

/** Remember who speaks when, for the edit: no narration over a voice of the game. */
function listen(s, log) {
  let on = true;
  const h = s.spawn(async () => {
    let last = '';
    while (on) {
      const v = await s.eval(() => {
        const st = window.__app?.state, h = st?.hud.peek(), m = st?.menuSpeaking.peek();
        if (st?.screen.peek() === 'mission' && h?.speaking) return `${h.speaking}: ${h.comms.find((c) => c.id === h.featured)?.text ?? '?'}`;
        return m ? `${m.speaker} line ${m.line}` : '';
      }).catch(() => last);
      if (v !== last) { log.push([Math.round((s.time - log.t0) * 100) / 100, v || '(quiet)']); last = v; }
      for (let i = 0; i < 6; i++) await s.tick();
    }
  });
  return async () => { on = false; await s.join(h); };
}
const newLog = (s) => { const log = []; log.t0 = s.time; return log; };
async function endClip(s, log, extra = {}) {
  const dir = folder(s);
  const side = await s.cut();
  writeJson(path.join(dir, `${side.clip}-log.json`), { voices: [...log], ...extra });
  return side;
}
/** One line of the interface says that no language model is set up; it is true and says nothing to a viewer of this video. */
const calmPanel = (s) => s.eval(() => { const st = document.createElement('style'); st.textContent = '.ev-h-comms__off--calm{display:none}'; document.head.append(st); });

// ───────────────────────────────────────────────────────────── shots 3 to 7
async function menus(s) {
  s.showPointer(false);
  await s.placePointer([0.55, 0.72]);
  await s.record('fw-menus');
  const log = newLog(s);
  await s.open('/?seed=11');
  await s.screen('boot');
  s.mark('boot');
  await s.until(() => window.__ready === true, { what: 'the game to be ready' });
  await s.prepare();
  const quiet = listen(s, log);
  await s.until(() => /press any key/i.test(document.querySelector('.ev-root')?.innerText ?? ''), { what: 'the boot screen to be complete' });
  s.mark('complete');
  await s.wait(3.4);
  s.mark('boot-key');
  await s.key('Space');
  await s.screen('title');
  s.mark('title');
  await s.wait(2.6);
  s.showPointer(true);
  // down the menu in one move
  await s.move({ button: /Begin the vigil/, fx: 0.62 }, { dur: 0.8 });
  await s.wait(0.3);
  await s.move({ button: /Settings/, fx: 0.5 }, { dur: 3.6, arc: 0.01 });
  await s.click(undefined, { settle: 0.3 });
  await s.screen('settings');
  s.mark('settings');
  await s.wait(0.7);
  await s.move({ sel: '[aria-label="Quality"] [role="radio"]', nth: 0 }, { dur: 0.8 });
  await s.move({ sel: '[aria-label="Quality"] [role="radio"]', nth: 3 }, { dur: 2.2, arc: 0 });
  await s.wait(0.4);
  await s.move({ sel: '[aria-label="Hold frame rate"]' }, { dur: 0.9 });
  await s.wait(1.7);
  await s.move({ sel: '[role="slider"][aria-label="Master"]' }, { dur: 0.8 });
  for (const n of ['Effects', 'Music', 'Voices']) { await s.wait(0.12); await s.move({ sel: `[role="slider"][aria-label="${n}"]` }, { dur: 0.5, arc: 0 }); }
  await s.wait(0.2);
  await s.move({ sel: '[aria-label="Subtitles"]' }, { dur: 0.8 });
  await s.wait(1.0);
  s.mark('settings-out');
  await s.key('Escape');
  await s.screen('title');
  s.mark('title2');
  await s.wait(0.7);
  await s.click({ button: /Campaign/ }, { dur: 0.7 });
  await s.screen('campaign');
  s.mark('campaign');
  await s.wait(0.9);
  await s.move({ sel: '.ev-chapter', nth: 0 }, { dur: 0.8 });
  await s.move({ sel: '.ev-chapter', nth: 4 }, { dur: 3.0, arc: 0 });
  await s.wait(0.2);
  await s.click({ sel: '.ev-node__gem', nth: 0 }, { dur: 1.0 });
  await s.wait(0.6);
  await s.move({ button: /^Warden$/ }, { dur: 0.8 });
  await s.wait(1.6);
  await s.click({ button: /Open briefing/ }, { dur: 0.8 });
  await s.screen('briefing');
  s.mark('briefing');
  const at = () => s.eval(() => Number(/(\d) of/.exec(document.querySelector('.ev-brief__log')?.textContent.match(/\d of \d/)?.[0] ?? '1 of')?.[1] ?? 1));
  const line = (n) => s.until((k) => document.querySelector('.ev-brief__log')?.textContent.includes(`${k} of 6`), { arg: n, every: 1, timeout: 60, what: `line ${n}` });
  const spoken = (n) => s.until((k) => window.__app.state.menuSpeaking.peek()?.line === k - 1, { arg: n, every: 1, timeout: 20, what: `the voice of line ${n}` });
  const silent = () => s.until(() => !window.__app.state.menuSpeaking.peek(), { every: 1, timeout: 60, what: 'the end of the line' });
  const road = (cx, cz) => s.eval(([x, z]) => {
    const el = [...document.querySelectorAll('.ev-brief__map svg, .ev-brief__map canvas')].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0], b = el.getBoundingClientRect();
    const k = Math.min(b.width / 24, b.height / 16); // the map keeps its shape
    return [b.x + b.width / 2 + (x + 0.5 - 12) * k, b.y + b.height / 2 + (z + 0.5 - 8) * k];
  }, [cx, cz]);
  await spoken(1);
  s.mark('line1');
  await s.wait(1.2);
  await s.move([0.52, 0.8], { dur: 1.4 });
  await line(2);
  s.mark('skip');
  for (const n of [2, 3]) {
    if (n > 2) await line(n);
    await s.key('Space', { hold: 0.05 });
    await s.wait(0.06);
    await s.key('Space', { hold: 0.05 });
  }
  await spoken(4);
  s.mark('line4');
  // Skitters and Thralls in the list, then the way they come: gate to Hearth on the survey map
  await s.move({ text: /^Skitter$/ }, { dur: 1.1 });
  await s.wheel(2, { sec: 0.5 });
  await s.wait(0.2);
  await s.move({ text: /^Thrall$/ }, { dur: 0.5 });
  await s.wait(0.5);
  const way = [[1, 2], [18, 2], [18, 6], [3, 6], [3, 9], [10, 9], [10, 12]];
  await s.move(await road(...way[0]), { dur: 0.8 });
  for (const [i, c] of way.slice(1).entries()) await s.move(await road(...c), { dur: 0.16 + 0.035 * (Math.abs(c[0] - way[i][0]) + Math.abs(c[1] - way[i][1])), arc: 0 });
  await silent();
  await spoken(5);
  s.mark('line5');
  await s.move(await road(4, 2), { dur: 0.7 });
  await s.move(await road(16, 2), { dur: 2.0, arc: 0 });
  await s.wait(0.3);
  await s.move(await road(3, 7), { dur: 1.2 });
  await silent();
  s.mark('line5-end');
  await s.click({ button: /Launch mission/ }, { dur: 0.45, settle: 0.05 });
  s.mark('launch');
  await s.wait(0.6);
  await quiet();
  await endClip(s, log);
}

// ───────────────────────────────────────────────────────────── shots 8 to 33
async function mission(s) {
  s.showPointer(true);
  await s.placePointer([0.62, 0.8]);
  await s.open('/?mission=c1m1&diff=warden&seed=11&background=1');
  await s.until(() => window.__app?.state.screen.peek() === 'loading' && document.querySelector('.ev-screen[data-screen="loading"]'), { every: 1, what: 'the loading screen' });
  await s.record('fw-mission');
  const log = newLog(s);
  await s.screen('mission');
  await s.prepare();
  await calmPanel(s);
  const quiet = listen(s, log);
  await s.until(() => window.__game?.sim.state.time > 0, { every: 1, what: 'the mission clock' });
  s.mark('t0');

  const at = (t) => s.until((k) => window.__game.sim.state.time >= k, { arg: t, every: 1, timeout: 400, what: `mission clock ${t}` });
  // what happens, watched beside the play
  let watching = true;
  const events = [];
  const watch = s.spawn(async () => {
    let was = null, burnt = false;
    const note = (label, time) => { s.mark(label); events.push([label, Math.round(time * 10) / 10, Math.round((s.time - log.t0) * 100) / 100]); s.log(`    ${time.toFixed(1)}  ${label}`); };
    while (watching) {
      const n = await s.eval(() => {
        const g = window.__game?.sim.state;
        if (!g) return null;
        const c = g.enemies.find((e) => e.carrying > 0);
        return { time: g.time, wave: g.wave.index, live: g.wave.inProgress, ...g.coreCounts, outcome: g.outcome, flux: Math.round(g.flux), x: c ? Math.round(c.x / 4 * 10) / 10 : null, burn: g.zones.length, towers: g.towers.map((t) => `${t.kind}${t.level}`).join(' ') };
      }).catch(() => null);
      if (n && was) {
        if (n.live && !was.live) note(`wave${n.wave + 1}`, n.time);
        if (!n.live && was.live) { note(`clear${was.wave + 1}`, n.time); s.log(`          flux ${n.flux}, ${n.towers}`); }
        if (n.carried > was.carried) note('lift', n.time);
        if (n.loose > was.loose) note('fall', n.time);
        if (n.home > was.home) note('home', n.time);
        if (n.lost > was.lost) note('LOST', n.time);
        if (n.outcome !== was.outcome) note(`outcome-${n.outcome}`, n.time);
      }
      was = n ?? was;
      await s.tick(); await s.tick();
    }
  });

  await at(4.2);
  s.mark('towers');
  await s.wait(0.6);
  let wide;
  /** Esc, but only when there is something to put down: otherwise it opens the pause menu. */
  const drop = async () => { if (await s.eval(() => { const h = window.__app.state.hud.peek(); return h.placing !== null || h.selection !== null; })) await s.key('Escape'); };
  const back = async (sec = 2) => { await s.camera.to({ at: { x: wide.x, y: wide.y, z: wide.z }, distance: wide.distance, yaw: wide.yaw, pitch: wide.pitch }, sec); s.camera.release(); };
  // three Sentries with Shift held
  await at(5.1);
  await s.key('1');
  await s.page.keyboard.down('Shift');
  s.mark('shift');
  await s.move({ cell: [11, 3] }, { dur: 0.9 });
  await at(6.4);
  await s.click();
  await s.move({ cell: [9, 8] }, { dur: 1.1 });
  await at(9.3);
  await s.click();
  await s.move({ cell: [20, 11] }, { dur: 1.3 });
  await at(12.8);
  await s.click();
  await s.page.keyboard.up('Shift');
  await s.wait(0.5);
  await drop();
  wide = await s.camera.state();
  s.log(`    wide view ${JSON.stringify(wide)}`);
  await s.move({ cell: [13, 3] }, { dur: 1.3 });
  await at(17.6);
  s.spawn(() => s.move({ button: /Call wave now/ }, { dur: 1.0 }));
  await at(20);
  await s.key('n');
  await s.wait(0.5);
  await s.all(() => s.camera.to({ at: { cell: [9, 3] }, distance: 38, pitch: 42 }, 2.6), () => s.move([0.9, 0.62], { dur: 1.2 }));
  await s.until(() => !window.__game.sim.state.wave.inProgress && window.__game.sim.state.time > 25, { every: 1, what: 'wave 1 cleared' });
  await s.wait(0.5);
  await back(2.4);
  await s.move({ sel: '.ev-h-flux', fx: 1.12, fy: 0.75 }, { dur: 1.1 });
  await at(39.5);
  await s.move({ button: /Call wave now/ }, { dur: 1.2 });
  await at(43);
  await s.key('n');
  s.camera.orbit({ at: { cell: [14, 3] }, distance: 46, pitch: 42, speed: 4, blend: 2.8 });
  await s.move([0.9, 0.62], { dur: 1.2 });
  await s.until(() => !window.__game.sim.state.wave.inProgress && window.__game.sim.state.time > 48, { every: 1, what: 'wave 2 cleared' });
  await back(1.9);
  // a fourth Sentry
  await s.key('1');
  await s.click({ cell: [21, 13] }, { dur: 0.8 });
  await s.wait(0.3);
  await drop();
  await at(64);
  await s.key('n');
  await s.until(() => window.__game.sim.state.enemies.some((e) => e.kind === 'thrall'), { every: 1, what: 'the first Thrall' });
  s.camera.follow({ enemy: 'thrall' }, { distance: 30, pitch: 42, lag: 0.8, blend: 2.4 });
  await s.move([0.9, 0.62], { dur: 1.1 });
  await at(80.4);
  await s.camera.to({ at: { cell: [14, 5] }, distance: 52, yaw: wide.yaw, pitch: 44 }, 1.8);
  const fast = async () => { s.mark(`fast${++fast.n}`); await s.key(']'); await s.wait(0.05); await s.key(']'); };
  fast.n = 0;
  const slow = async () => { await s.key('['); await s.wait(0.05); await s.key('['); s.mark(`slow${fast.n}`); };
  const clear = (after) => s.until((t) => !window.__game.sim.state.wave.inProgress && window.__game.sim.state.time > t, { arg: after, every: 1, what: 'the end of the wave' });
  await fast();
  await clear(85);
  await slow();
  // round to the east side for the next wave: the two bends in front
  s.camera.orbit({ at: { cell: [14, 4] }, distance: 50, pitch: 42, speed: 3.2, blend: 3.5 });
  await at(110.4);
  await s.key('n');
  await at(117);
  await fast();
  await clear(122);
  await slow();
  await back(2.6);
  await s.move({ button: /Call wave now/ }, { dur: 1.2 });
  await at(161);
  await s.key('n');
  await s.all(() => s.move([0.9, 0.62], { dur: 1.0 }), () => s.camera.to({ at: { cell: [9, 3] }, distance: 56, pitch: 42 }, 2.2));
  s.camera.orbit({ at: { cell: [17, 4] }, distance: 60, pitch: 44, speed: -4, blend: 5 });
  await fast();
  await at(183);
  await slow();
  // the overtake
  s.mark('overtake');
  await at(190.5);
  s.camera.follow({ enemy: 'skitter' }, { distance: 40, pitch: 46, lag: 0.8, blend: 2.2 });
  await at(203.5);
  await s.camera.to({ at: { cell: [8, 9] }, distance: 34, yaw: wide.yaw, pitch: 46 }, 2.4);
  await at(215);
  await s.camera.to({ at: 'hearth', distance: 26, pitch: 40 }, 2.6);
  // it has a core
  await s.until(() => window.__game.sim.state.enemies.some((e) => e.carrying > 0), { every: 1, timeout: 60, what: 'a core lifted' });
  s.spawn(async () => { await s.wait(0.5); await s.click({ button: /Look/ }, { dur: 0.7, settle: 0.05 }).catch((e) => s.log(`    no Look: ${e.message}`)); await s.move([0.9, 0.62], { dur: 0.9 }); });
  await s.wait(0.2);
  s.camera.follow({ enemy: 'carrier' }, { distance: 16, pitch: 40, lag: 0.5, blend: 1.4 });
  await s.until(() => window.__game.sim.state.coreCounts.carried === 0, { every: 1, timeout: 60, what: 'the carrier to fall' });
  const loose = await s.sim((g) => g.state.cores.findIndex((c) => c.state !== 'home'));
  s.camera.follow({ core: Math.max(0, loose) }, { distance: 16, pitch: 40, lag: 0.6, blend: 1.2 });
  await s.wait(3.0);
  await s.camera.to({ at: { cell: [14, 11] }, distance: 40, yaw: wide.yaw, pitch: 46 }, 1.6);
  const up = async (cell) => { await s.click({ cell, up: 1.2 }, { dur: 0.6 }); await s.wait(0.25); await s.key('u'); };
  s.mark('upgrade');
  await up([9, 8]);
  await s.wait(1.2);
  await up([20, 11]);
  await s.until(() => window.__game.sim.state.coreCounts.home === 10, { every: 1, timeout: 40, what: 'the core home' });
  await s.wait(1.2);
  await drop();
  // a Scorch at the bend
  s.mark('scorch');
  await s.camera.to({ at: { cell: [7, 7] }, distance: 30, pitch: 44 }, 2.4);
  await at(249.6);
  await s.key('2');
  await s.click({ cell: [6, 7] }, { dur: 0.9 });
  await s.wait(0.4);
  await drop();
  await s.move([0.9, 0.62], { dur: 1.0 });
  await at(261.8);
  await up([6, 7]);
  await at(265.5);
  await drop();
  // the long road and both bends, near enough to see what walks there
  await s.all(() => s.camera.to({ at: { cell: [12, 4] }, distance: 47, yaw: wide.yaw, pitch: 44 }, 1.6), () => s.move([0.9, 0.62], { dur: 1.2 }));
  await fast();
  await at(295);
  await slow();
  // the second knot
  s.mark('knot');
  await s.camera.to({ at: { cell: [12, 5] }, distance: 44, pitch: 45 }, 2.6);
  await at(304.6);
  await s.camera.to({ at: { cell: [7, 7] }, distance: 30, pitch: 44 }, 2.8);
  await clear(300);
  await s.wait(1.2);
  await back(2.4);
  await s.move({ button: /Call wave now/ }, { dur: 1.2 });
  await at(326);
  await s.key('n');
  // the flood
  await s.all(() => s.camera.to({ at: { cell: [5, 3] }, distance: 32, pitch: 38 }, 2.4), () => s.move([0.9, 0.62], { dur: 1.0 }));
  await at(335.5);
  await s.camera.to({ at: { cell: [12, 4] }, distance: 60, pitch: 40 }, 3.2);
  await at(346);
  await s.camera.to({ at: { cell: [7, 7] }, distance: 30, pitch: 44 }, 2.6);
  await at(356);
  s.camera.orbit({ at: { cell: [8, 7] }, distance: 28, pitch: 42, speed: 5, blend: 2.4 });
  await clear(345);
  await s.wait(0.4);
  // last preparations
  const now = await s.camera.state();
  await s.camera.to({ at: { cell: [8, 7] }, distance: 30, yaw: wide.yaw, pitch: 44 }, 1.8 + Math.abs(now.yaw - wide.yaw) / 90);
  s.mark('prepare');
  await up([6, 7]);
  await s.wait(2.6);
  await up([9, 8]);
  await s.wait(1.2);
  await drop();
  await s.key('1');
  await s.click({ cell: [12, 5] }, { dur: 0.9 });
  await s.wait(0.3);
  await drop();
  await s.spawn(() => back(2.2)).done;
  await s.move({ button: /Call wave now/ }, { dur: 1.2 });
  await at(390);
  await s.key('n');
  // the column
  await s.all(() => s.camera.to({ at: { cell: [6, 3] }, distance: 36, pitch: 38 }, 3), () => s.move([0.9, 0.62], { dur: 1.0 }));
  await at(399);
  s.camera.follow({ enemy: 'thrall' }, { distance: 40, pitch: 44, lag: 0.9, blend: 2.4 });
  await at(415);
  await s.camera.to({ at: { cell: [8, 7] }, distance: 30, yaw: wide.yaw, pitch: 44 }, 2.8);
  await at(431);
  s.camera.orbit({ at: { cell: [8, 7] }, distance: 32, pitch: 44, speed: 3, blend: 2 });
  // let go before the last one falls: the game's own ending then takes the camera to the Hearth
  await s.until(() => window.__app.state.hud.peek().wave.enemiesRemaining <= 1, { every: 1, timeout: 90, what: 'the last of them' });
  s.camera.release();
  await s.until(() => window.__game.sim.state.outcome !== 'playing', { every: 1, timeout: 90, what: 'the end of the mission' });
  const end = await s.sim((g) => ({ outcome: g.state.outcome, time: g.state.time, cores: g.state.coreCounts, score: g.state.score, towers: g.state.towers.map((t) => ({ kind: t.kind, level: t.level, cell: [t.cx, t.cz], kills: t.kills })) }));
  s.log(`    ${JSON.stringify(end)}`);
  watching = false;
  await s.join(watch);
  s.showPointer(false);
  await s.screen('debrief');
  s.mark('debrief');
  await s.until(() => window.__app.state.menuSpeaking.peek()?.line === 0, { every: 2, timeout: 30, what: 'the first line of the debrief' });
  s.showPointer(true);
  await s.placePointer([0.62, 0.96]);
  await s.wait(3);
  await s.move({ text: /^Waves cleared$/ }, { dur: 1.2 });
  await s.move({ text: /^Insight gained$/ }, { dur: 3.0, arc: 0 });
  await s.wait(1.2);
  await s.move({ sel: '.ev-debrief__tower', nth: 0 }, { dur: 1.2 });
  await s.wait(1.2);
  await s.move({ sel: '.ev-debrief__tower', nth: 1 }, { dur: 0.7 });
  await s.until(() => window.__app.state.menuSpeaking.peek()?.line === 1, { every: 2, timeout: 40, what: 'the second line' });
  await s.move({ sel: '.ev-debrief__unlock', nth: 0 }, { dur: 1.1 });
  await s.wait(3.4);
  await s.move({ sel: '.ev-debrief__unlock', nth: 1 }, { dur: 0.8 });
  await s.until(() => window.__app.state.menuSpeaking.peek()?.line === 2, { every: 2, timeout: 40, what: 'the third line' });
  await s.move({ sel: '.ev-debrief__chorus', fy: 0.35 }, { dur: 1.2 });
  await s.move({ sel: '.ev-debrief__chorus', fy: 0.75 }, { dur: 2.8, arc: 0.01 });
  await s.until(() => !window.__app.state.menuSpeaking.peek(), { every: 2, timeout: 40, what: 'silence' });
  await s.wait(0.3);
  s.mark('menu');
  await s.click({ button: /Menu/ }, { dur: 0.8 });
  await s.screen('title');
  await s.wait(1.5);
  await quiet();
  const dir = folder(s);
  await endClip(s, log, { events, end });
  // the profile this battle has earned, for part=after
  await s.wait(2);
  const store = await s.eval(async () => { const out = {}; for (const k of (await (await fetch('/api/store?prefix=')).json()).keys) out[k] = (await (await fetch(`/api/store/${encodeURIComponent(k)}`)).json()).value; return out; });
  writeJson(path.join(dir, 'won.json'), store);
  s.log(`    kept ${Object.keys(store).join(', ')}`);
}

// ───────────────────────────────────────────────────────────── shots 34, 40 to 43
async function after(s) {
  const store = JSON.parse(readFileSync(path.resolve(s.set.won ?? 'videos/raw/first-watch/won.json'), 'utf8'));
  for (const [k, value] of Object.entries(store)) {
    const r = await fetch(new URL(`/api/store/${encodeURIComponent(k)}`, s.stage.base), { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ value }) });
    if (!r.ok) throw new Error(`the store refused ${k}: ${r.status}`);
  }
  const only = (s.set.only ?? 'tech,skirmish,vigil').split('+');
  const has = (k) => s.set.only === undefined || only.includes(k);
  s.showPointer(true);
  await s.open('/?screen=title&background=1');
  await s.ready();
  await s.screen('title');
  if (has('tech')) {
    await s.placePointer([0.05, 0.9]);
    await s.wait(3);
    await s.record('fw-tech');
    const log = newLog(s);
    s.mark('title');
    await s.move({ sel: '.ev-title__profile', fx: 0.6, fy: 0.75 }, { dur: 1.1 });
    await s.wait(0.7);
    await s.click({ button: /^Tech/ }, { dur: 1.1 });
    await s.screen('tech');
    s.mark('tech');
    await s.wait(1.3);
    await s.click({ sel: '.ev-tnode[aria-label^="Prefab Mounts"]' }, { dur: 1.0 });
    s.mark('prefab');
    await s.wait(3.4);
    await s.click({ button: /Research for 3/ }, { dur: 0.9 });
    s.mark('researched');
    await s.wait(2.2);
    for (const n of ['Tungsten Cores', 'Ember Tithe', 'Quick Uplink']) { await s.click({ sel: `.ev-tnode[aria-label^="${n}"]` }, { dur: 0.9 }); await s.wait(1.1); }
    await s.wait(0.6);
    s.mark('tech-out');
    await s.key('Escape');
    await s.screen('title');
    await s.wait(1);
    await endClip(s, log);
  }
  if (has('skirmish')) {
    await s.placePointer([0.6, 0.6]);
    await s.wait(2);
    await s.record('fw-skirmish');
    const log = newLog(s);
    const quiet = listen(s, log);
    await s.wait(0.4);
    await s.click({ button: /^Skirmish/ }, { dur: 1.0 });
    await s.screen('skirmish');
    s.mark('skirmish');
    await s.wait(0.9);
    await s.move({ button: /Ask ATLAS/ }, { dur: 0.8 });
    await s.wait(0.4);
    await s.click({ button: /Roll a seed/ }, { dur: 0.6 });
    await s.wait(0.4);
    // the biome first: the same number gives the same world only on the same ground, and the forecast shows its name at once
    await s.click({ sel: '.ev-biome', nth: 1 }, { dur: 0.7 });
    s.mark('biome');
    await s.wait(0.4);
    await s.click({ sel: 'input[aria-label="Seed"]' }, { dur: 0.7 });
    await s.page.keyboard.down('Control'); await s.key('a'); await s.page.keyboard.up('Control');
    s.mark('seed');
    await s.type('4242', { perSecond: 6 });
    s.mark('typed');
    await s.wait(1.2);
    await s.move({ sel: '[role="radio"]', nth: 0 }, { dur: 0.6 });
    await s.move({ sel: '[role="radio"]', nth: 2 }, { dur: 0.7 });
    await s.wait(0.5);
    await s.move({ sel: '[aria-label="Endless"]' }, { dur: 0.9 });
    await s.wait(0.3);
    await s.move({ sel: '.ev-choice--sm', nth: 0 }, { dur: 0.6 });
    await s.move({ sel: '.ev-choice--sm', nth: 3 }, { dur: 1.0 });
    await s.move({ button: /Chorus Unbound/ }, { dur: 0.7 });
    await s.wait(0.4);
    s.mark('mutators');
    await s.move({ sel: '.ev-mut', nth: 1 }, { dur: 0.8 });
    await s.wheel(5, { sec: 2 });
    await s.wait(1.2);
    await s.click({ button: /Launch/ }, { dur: 0.9 });
    s.mark('launch');
    await s.screen('mission');
    await s.prepare();
    await calmPanel(s);
    await s.until(() => window.__game?.sim.state.time > 0, { every: 1, what: 'the mission clock' });
    s.mark('t0');
    await s.placePointer([0.6, 0.7]);
    await s.wait(4.2);
    s.camera.orbit({ at: 'hearth', speed: 6, blend: 3 });
    await s.wait(8);
    s.mark('leave');
    await quiet();
    await endClip(s, log);
    s.camera.release();
    await s.key('Escape');
    await s.wait(0.6);
    await s.click({ button: /Abandon mission/ });
    await s.click({ button: /^Abandon$/ });
    await s.screen('title');
  }
  if (has('vigil')) {
    await s.placePointer([0.6, 0.6]);
    await s.wait(2);
    await s.record('fw-vigil');
    const log = newLog(s);
    const quiet = listen(s, log);
    await s.click({ button: /^Skirmish/ }, { dur: 0.9 });
    await s.screen('skirmish');
    s.mark('skirmish');
    await s.wait(0.7);
    await s.move({ sel: '.ev-daily', fx: 0.35 }, { dur: 0.9 });
    s.mark('card');
    await s.wait(2.2);
    await s.click();
    s.mark('launch');
    await s.screen('mission');
    await s.prepare();
    await calmPanel(s);
    await s.until(() => window.__game?.sim.state.time > 0, { every: 1, what: 'the mission clock' });
    s.mark('t0');
    s.showPointer(false);
    await s.wait(5.6);
    // the crew has had its say; from here on this runs under the end card
    await s.settings({ volumeVoice: 0 });
    s.camera.orbit({ at: 'hearth', distance: 84, pitch: 36, speed: 5, blend: 6 });
    s.mark('end');
    await s.hud(false, 1);
    await s.wait(21);
    await quiet();
    await endClip(s, log);
  }
}

export default async function (s) {
  const part = s.set.part ?? 'menus';
  await { menus, mission, after }[part](s);
}
