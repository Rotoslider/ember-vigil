/** The journeys of tools/e2e.mjs. docs/QA.md says what each one is for. */
import { existsSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, sleep } from './harness.mjs';
import { extractJson } from '../../src/ai/client.ts';
import { FAKE_KEY, HELLO, UNDERSTOOD, browserSpeech, startProviders } from './providers.mjs';

/** For the steps that need a real model's wits. How to have them run, in one line. */
const needsModel = (srv) => (srv.llm ? null : 'no language model is configured: name one in config/ai.local.json or EV_LLM_URL, see server/README.md, and run without the word clone');

/**
 * What the model was asked under `tag` since request number `from`, and what came of it. The game has an answer of its own when the model
 * fails, so what is on the screen does not show that a model answered. `text`: its reply, or null; `why`: how it failed, in words;
 * `late`: it was given the full time and did not make it.
 */
const toModel = (t, from, tag, has = '') => Promise.all(t.requests.slice(from)
  .filter((r) => r.url.endsWith('/api/chat'))
  .map((r) => ({ r, asked: JSON.parse(r.body ?? '{}') }))
  .filter(({ asked }) => asked.tag === tag && asked.messages.at(-1).content.includes(has))
  .map(async ({ r, asked }) => {
    const text = r.status === 200 ? (await r.answer)?.text ?? null : null;
    const late = (r.status === 504 || (r.status === undefined && /ABORTED/.test(r.failed ?? ''))) && r.took >= asked.timeoutMs - 1000;
    return { text, late, why: `${r.status ? `status ${r.status}` : r.failed || 'no answer yet'}${r.took === undefined ? '' : ` after ${(r.took / 1000).toFixed(1)} s`}` };
  }));

const CLOSE_TO = (a, b, tol) => Math.abs(a - b) <= tol;

// ═════════════════════════════════════════════════════════════ shared pieces
/** From a cold start through the title and the briefing into a mission, with clicks only. */
async function titleToMission(t, url, { difficulty } = {}) {
  await t.goto(url);
  await t.page.mouse.click(960, 540); // the boot screen goes on at any click
  await t.onScreen('title');
  await t.press(/Campaign/, t.view.getByRole('navigation'));
  await t.onScreen('campaign');
  if (difficulty) await t.press(difficulty);
  await t.press(/Open briefing/);
  await t.onScreen('briefing');
  await t.press(/Launch mission/);
  await t.inMission();
}

// ═════════════════════════════════════════════════════════════ 1. first run
async function firstRun(t) {
  const srv = await t.server({ voices: true });
  await t.browser();
  await t.step('boot screen', async () => {
    await t.goto(`${srv.url}/`);
    await t.onScreen('boot');
    await t.sees(/self-test/);
    await t.sees('Press any key', { timeout: 8000 });
  }, { must: true });
  await t.step('a key leads to the title', async () => {
    await t.key('k');
    await t.onScreen('title');
    await t.sees('Begin the vigil');
    await sleep(2500);
  }, { must: true });
  await t.step('campaign map: only the first mission is open', async () => {
    await t.press(/Campaign/, t.view.getByRole('navigation'));
    await t.onScreen('campaign');
    const nodes = await t.view.locator('.ev-node').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    t.check(nodes.length === 13, `${nodes.length} missions on the map`);
    t.check(nodes[0].endsWith('open') && nodes.slice(1).every((n) => n.endsWith('locked')), nodes.join('; '));
    await sleep(1200);
  }, { must: true });
  await t.step('a locked mission says what opens it', async () => {
    await t.view.locator('.ev-node__gem').nth(1).click();
    await t.sees(/^Win .* first$/);
    t.check(await t.button(/Open briefing/).getAttribute('aria-disabled') === 'true', 'the briefing of a locked mission can be opened');
  });
  await t.step('choose a difficulty and open the briefing', async () => {
    await t.view.locator('.ev-node__gem').first().click();
    await t.press(/Recruit/);
    await t.press(/Warden/);
    await t.press(/Open briefing/);
    await t.onScreen('briefing');
  }, { must: true });
  await t.step('the briefing types and a voice is requested', async () => {
    const text = t.view.locator('.ev-brief__text');
    await t.until('text in the briefing', async () => ((await text.innerText()).trim().length > 5), { timeout: 12_000 });
    t.check(t.requests.some((r) => r.url.endsWith('/api/tts')), 'no speech was requested');
    await t.until('sound from the voice chain', () => t.page.evaluate(() => window.__app.services.audio.voice.level() > 0.05), { every: 40 });
    await sleep(1500);
  });
  await t.step('Space skips through the lines', async () => {
    const lines = await t.page.evaluate(() => window.__app.state.briefing.peek().mission.briefing.map((l) => l.text));
    for (let i = 0; i < lines.length * 2 + 2; i++) { await t.key('Space'); await sleep(150); }
    await t.until('the last line', async () => (await t.view.locator('.ev-brief__text').innerText()).includes(lines.at(-1).slice(0, 30)));
    await t.sees(`${lines.length} of ${lines.length}`);
  });
  await t.step('launch: the loading screen', async () => {
    await t.press(/Launch mission/);
    await t.onScreen('loading');
    await sleep(900);
  }, { must: true });
  await t.step('the mission starts', async () => { await t.inMission(); await sleep(4500); }, { must: true });
  await t.step('VESTA explains what to do', async () => {
    const said = await t.until('a line in the comms panel', async () => {
      const h = await t.hud();
      return h.comms.filter((c) => c.speaker === 'vesta').map((c) => c.text).join(' | ');
    }, { timeout: 25_000 });
    await t.until('the line on the screen', async () => (await t.view.locator('.ev-h-comms__line').innerText()).length > 10);
    const h = await t.hud();
    t.check(h.wave.index === 0 && h.wave.countdown > 0, 'the first wave does not count down');
    return said.slice(0, 90);
  });
}

/** Someone who clicks as fast as the screen lets them, never waiting for the game to be ready. */
async function impatient(t) {
  const srv = await t.server();
  await t.browser();
  await t.step('a click on the boot screen the moment it appears', async () => {
    await t.page.goto(`${srv.url}/`, { waitUntil: 'commit' });
    await t.view.locator('.ev-boot').waitFor({ state: 'visible' });
    await t.page.mouse.click(600, 400);
    await t.onScreen('title');
  }, { must: true });
  await t.step('straight to the campaign map', async () => {
    await t.press(/Campaign/, t.view.getByRole('navigation'));
    await t.onScreen('campaign');
    await sleep(150);
    t.check(!(await t.view.getByText('The mission archive did not load').isVisible()), 'it says that the mission archive did not load');
    await t.view.locator('.ev-node').first().waitFor({ state: 'attached' });
  });
  await t.step('briefing, launch, no waiting', async () => {
    await t.press(/Open briefing/);
    await t.onScreen('briefing');
    await t.press(/Launch mission/);
    await t.inMission();
  }, { must: true });
  await t.step('quit during the next loading screen', async () => {
    await t.key('Escape');
    await t.page.getByRole('button', { name: /Restart mission/ }).click();
    await t.page.getByRole('button', { name: /^Restart$/ }).click();
    await t.onScreen('loading');
    await t.inMission();
    await t.abandon();
    await t.press(/Begin the vigil/);
    await t.onScreen('briefing');
    await t.press(/Back/);
    await t.onScreen('campaign');
    await t.press(/Back/);
    await t.onScreen('title');
    await sleep(8000);
  });
}

// ═════════════════════════════════════════════════════════════ 2. a mission by hand
async function byHand(t) {
  const srv = await t.server({ voices: true });
  await t.browser();
  await t.step('from the title into the first mission', async () => {
    await titleToMission(t, `${srv.url}/?seed=11`, { difficulty: /Warden/ });
    await sleep(2500);
    await t.cameraAtRest();
  }, { must: true });

  const flux = async () => (await t.hud()).flux;
  let tower = null;
  await t.step('1 picks the Sentry; the ghost follows the pointer', async () => {
    await t.key('1');
    await t.sees('Placing');
    const [pad] = await t.cells('B', 'sentry');
    t.check(pad, 'no reachable pad');
    await t.pointAt(pad);
    const ix = await t.page.evaluate(() => { const i = window.__game.view.interaction; return { placing: i.placing, ok: i.placeOk, cell: i.hoverCell }; });
    t.check(ix.placing === 'sentry' && ix.ok && ix.cell?.cx === pad.cx && ix.cell?.cz === pad.cz, JSON.stringify(ix));
    tower = pad;
    await sleep(400);
  }, { must: true });
  await t.step('a click builds it and the flux drops', async () => {
    const before = await flux();
    await t.page.mouse.click(tower.x, tower.y);
    await t.until('a tower', async () => (await t.sim((s) => s.state.towers.length)) === 1);
    const cost = (await t.hud()).buildMenu.find((b) => b.kind === 'sentry').cost;
    await t.until('less flux', async () => (await flux()) <= before - cost + 1);
    await t.until('the counter on the screen', async () => CLOSE_TO(Number((await t.view.locator('.ev-h-flux__num .ev-t-num').first().innerText()).replace(/\D/g, '')), await flux(), 3));
    return `${before} → ${await flux()}`;
  }, { must: true });
  await t.step('an illegal cell is refused with a reason', async () => {
    await t.key('1');
    const [road] = await t.cells('=');
    await t.pointAt(road);
    await sleep(500);
    await t.page.mouse.click(road.x, road.y);
    await t.sees('Cannot build there');
    t.check((await t.sim((s) => s.state.towers.length)) === 1, 'it was built');
    await sleep(300);
  });
  await t.step('Esc cancels placing without opening the menu', async () => {
    await t.key('Escape');
    const h = await t.hud();
    t.check(h.placing === null, 'still placing');
    t.check(!(await t.page.evaluate(() => window.__app.state.pauseMenu.peek())), 'the pause menu opened');
  });
  await t.step('a click on the tower opens its panel', async () => {
    await t.until('the tower to be finished', async () => (await t.sim((s) => s.state.towers[0].state)) !== 'building', { timeout: 20_000 });
    const p = await t.page.evaluate((c) => window.__e2e.cellPoint(c.cx, c.cz), tower);
    await t.pointAt({ x: p.x, y: p.y - 6 });
    await t.page.mouse.click(p.x, p.y - 6);
    await t.sees('Sentry', { root: t.view.locator('.ev-h-sel') });
    await sleep(700);
  }, { must: true });
  await t.step('U upgrades', async () => {
    const before = await flux();
    await t.key('u');
    await t.sees('Upgrading', { root: t.view.locator('.ev-h-sel') });
    t.check((await flux()) < before, 'the upgrade was free');
    await t.until('Mk II', async () => (await t.hud()).selection?.level === 1 && !(await t.hud()).selection?.busy, { timeout: 25_000 });
    await t.sees(/Mk II/i, { root: t.view.locator('.ev-h-sel') });
  });
  await t.step('T changes the targeting', async () => {
    const label = t.view.locator('.ev-h-sel__target .ev-t-label b');
    const before = await label.innerText();
    await t.key('t');
    await t.until('another target', async () => (await label.innerText()) !== before);
    return `${before} → ${await label.innerText()}`;
  });
  await t.step('X sells and refunds', async () => {
    const before = await flux();
    await t.key('x');
    await t.until('no tower', async () => (await t.sim((s) => s.state.towers.length)) === 0);
    t.check((await flux()) > before, 'nothing was refunded');
    await t.view.locator('.ev-h-sel').waitFor({ state: 'detached', timeout: 3000 });
  });
  await t.step('Space pauses and resumes', async () => {
    await t.key('Space');
    await t.sees('Paused');
    const a = (await t.sim((s) => s.state.time));
    await sleep(900);
    t.check((await t.sim((s) => s.state.time)) === a, 'time went on');
    await t.key('Space');
    await t.until('time to go on', async () => (await t.sim((s) => s.state.time)) > a);
  });
  await t.step('] and [ change the speed', async () => {
    const seen = [];
    for (const k of [']', ']', '[', '[']) { await t.key(k); await sleep(120); seen.push((await t.hud()).speed); }
    t.check(seen.join() === '2,4,2,1', seen.join());
  });
  await t.step('build three Sentries with Shift held', async () => {
    await t.key('1');
    await t.page.keyboard.down('Shift');
    for (let i = 0; i < 3; i++) {
      const [pad] = await t.cells('B', 'sentry');
      t.check(pad, 'no pad left');
      await t.pointAt(pad);
      await t.page.mouse.click(pad.x, pad.y);
      await sleep(150);
    }
    await t.page.keyboard.up('Shift');
    await t.key('Escape');
    const n = await t.sim((s) => s.state.towers.length);
    t.check(n >= 3, `${n} towers`);
  });
  await t.step('N calls the wave', async () => {
    await t.key('n');
    await t.until('wave 1', async () => { const w = (await t.hud()).wave; return w.index === 1 && w.inProgress; });
    await t.sees(/hostiles? left/);
  }, { must: true });
  await t.step('pan, rotate and zoom', async () => {
    const hold = async (k, ms = 450) => { const a = await t.camera(); await t.page.keyboard.down(k); await sleep(ms); await t.page.keyboard.up(k); await sleep(350); return [a, await t.camera()]; };
    for (const k of ['w', 's', 'a', 'd', 'ArrowUp']) {
      const [a, b] = await hold(k);
      t.check(Math.hypot(a.tx - b.tx, a.tz - b.tz) > 0.5, `${k} does not pan`);
    }
    for (const k of ['q', 'e']) { const [a, b] = await hold(k); t.check(Math.abs(a.yaw - b.yaw) > 0.03, `${k} does not rotate`); }
    let a = await t.camera();
    await t.page.mouse.move(960, 520);
    await t.page.mouse.wheel(0, -500);
    await sleep(600);
    let b = await t.camera();
    t.check(b.dist < a.dist - 1, 'the wheel does not zoom in');
    await t.page.mouse.wheel(0, 700);
    await sleep(600);
    a = await t.camera();
    for (const button of ['middle', 'right']) {
      await t.page.mouse.move(960, 520);
      await t.page.mouse.down({ button });
      await t.page.mouse.move(1100, 560, { steps: 6 });
      await t.page.mouse.up({ button });
      await sleep(500);
      b = await t.camera();
      t.check(button === 'middle' ? Math.hypot(a.tx - b.tx, a.tz - b.tz) > 0.5 : Math.abs(a.yaw - b.yaw) > 0.03, `${button}-drag does nothing`);
      a = b;
    }
    await t.key('h');
    await t.cameraAtRest();
  });
  await t.step('pointing at a tower shows its reach', async () => {
    const at = await t.page.evaluate(() => { const s = window.__game.sim.state.towers.find((w) => w.state !== 'building') ?? window.__game.sim.state.towers[0]; return { ...window.__e2e.cellPoint(s.cx, s.cz), id: s.id }; });
    await t.pointAt({ x: at.x, y: at.y - 6 });
    await t.until('hover', async () => (await t.page.evaluate(() => window.__game.view.interaction.hoverTowerId)) === at.id, { timeout: 4000 });
    await sleep(500);
  });
  await t.step('tooltips: build card, next wave, abilities', async () => {
    const tip = t.page.locator('.ev-tooltip').filter({ visible: true }).first();
    for (const sel of ['[data-hud="tower:sentry"]', '.ev-h-unit', '.ev-h-abil', '.ev-h-flux']) {
      const el = t.view.locator(sel).first();
      if (!(await el.count())) continue;
      await el.hover();
      await tip.waitFor({ state: 'visible', timeout: 3000 }).catch(() => { throw new Error(`no tooltip on ${sel}`); });
      t.check((await tip.innerText()).length > 8, `an empty tooltip on ${sel}`);
      await sleep(350);
    }
  });
  await t.step('pointing at an enemy says what it is', async () => {
    await t.until('an enemy under the pointer', async () => {
      const at = await t.page.evaluate(() => {
        for (const e of window.__game.sim.state.enemies) {
          const p = window.__e2e.project(e.x, e.y + 0.8, e.z);
          if (window.__e2e.free(p)) return p;
        }
        return null;
      });
      if (!at) return false;
      await t.page.mouse.move(at.x, at.y);
      await sleep(250);
      return t.view.locator('.ev-h-foe').isVisible();
    }, { timeout: 40_000, every: 50 });
    return (await t.view.locator('.ev-h-foe').innerText()).replace(/\s+/g, ' ');
  });
  await t.step('abilities fire', async () => {
    const list = (await t.hud()).abilities.filter((a) => a.unlocked);
    const done = [];
    for (const a of list) {
      await t.key(a.hotkey.toLowerCase());
      if (a.kind === 'recall_pulse') { // nothing loose: refused, and it says so
        await t.sees('No loose cores to recall');
        done.push(`${a.name} refused`);
        continue;
      }
      await t.sees('Aiming');
      await t.page.mouse.move(900, 480);
      await t.page.mouse.down();
      await t.page.mouse.move(980, 500, { steps: 4 });
      await t.page.mouse.up();
      await t.until(`${a.name} on cooldown`, async () => !(await t.hud()).abilities.find((b) => b.kind === a.kind).ready);
      done.push(a.name);
    }
    return done.join(', ') || 'none unlocked in this mission';
  });
  await t.step('the pause menu, a volume and the quality', async () => {
    await t.key('Escape');
    if (await t.page.evaluate(() => !window.__app.state.pauseMenu.peek())) await t.key('Escape'); // the first one deselected
    const menu = t.page.getByRole('dialog');
    await t.sees('Vigil suspended', { root: menu });
    await menu.getByRole('button', { name: /Settings/ }).click();
    await t.onScreen('settings');
    const before = await t.page.evaluate(() => window.__app.state.settings.peek());
    const music = t.view.getByRole('slider', { name: 'Music' });
    const box = await music.boundingBox();
    await t.page.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
    await t.view.getByRole('radio', { name: 'Medium' }).click();
    const after = await t.page.evaluate(() => window.__app.state.settings.peek());
    t.check(after.volumeMusic !== before.volumeMusic, 'the slider did not move');
    t.check(after.quality === 'medium', `quality is ${after.quality}`);
    await t.until('the new tier', async () => (await t.page.evaluate(() => window.__app.services.engine.quality)) === 'medium', { timeout: 90_000 });
  });
  await t.step('back in the battle, resumed', async () => {
    await t.press(/Back/);
    await t.onScreen('mission');
    await t.page.getByRole('dialog').getByRole('button', { name: /Resume/ }).click();
    const a = await t.sim((s) => s.state.time);
    await t.until('time to go on', async () => (await t.sim((s) => s.state.time)) > a + 0.5);
    t.check((await t.sim((s) => s.state.towers.length)) >= 3, 'towers are missing');
    await sleep(800);
  }, { must: true });
  await t.step('a click on a stolen core looks at it', async () => {
    await t.page.evaluate(() => { for (const w of [...window.__game.sim.state.towers]) window.__game.sim.sell(w.id); }); // let them have one
    await t.key(']'); await t.key(']');
    await t.until('a core to be taken', async () => { const c = (await t.hud()).cores; return c.carried + c.loose > 0; }, { timeout: 120_000 });
    await t.key('Space');
    const before = await t.camera();
    await t.view.locator('.ev-h-pipbtn').first().click();
    await sleep(900);
    const after = await t.camera();
    const core = await t.sim((s) => { const c = s.state.cores.find((k) => k.state !== 'home' && k.state !== 'lost'); return { x: c.x, z: c.z }; });
    t.check(Math.hypot(after.tx - core.x, after.tz - core.z) < Math.max(12, Math.hypot(before.tx - core.x, before.tz - core.z) * 0.5), 'the camera did not go there');
    await t.key('Space');
  });
  await t.step('the bot plays on at 4× to victory', async () => {
    await t.bot();
    const end = await t.playOut({ timeout: 600_000 });
    t.check((await t.page.evaluate(() => window.__app.state.debrief.peek().result.victory)), `lost in wave ${end?.wave}`);
    return `${end?.wave} waves`;
  }, { must: true, shot: false });
  await t.step('the debrief', async () => {
    await t.onScreen('debrief');
    await t.sees(/The Ember holds|Every light holds/);
    await t.sees('Hardware report');
    await t.until('a spoken line', async () => (await t.view.locator('.ev-debrief__line .ev-t-body').innerText()).length > 10, { timeout: 15_000 });
    t.check(t.requests.some((r) => r.url.endsWith('/api/tts')), 'no speech was requested');
    await sleep(3000);
    const d = await t.page.evaluate(() => window.__app.state.debrief.peek());
    t.check(d.unlocked.insight > 0, 'no Insight');
    t.check(d.nextMissionId === 'c1m2', `next is ${d.nextMissionId}`);
    return `${d.result.medal}, ${d.result.score} points, +${d.unlocked.insight} Insight`;
  });
  await t.step('Next mission leads to the second briefing', async () => {
    await t.press(/Next mission/);
    await t.onScreen('briefing');
    await t.sees(await t.page.evaluate(() => window.__app.state.campaigns.peek()[0].missions[1].name));
    await sleep(1500);
  });
  await t.step('the map shows it open and the Insight is banked', async () => {
    await t.press(/Back/);
    await t.onScreen('campaign');
    const nodes = await t.view.locator('.ev-node').evaluateAll((els) => els.slice(0, 3).map((e) => e.getAttribute('aria-label')));
    t.check(nodes[0].endsWith('done') && nodes[1].endsWith('open') && nodes[2].endsWith('locked'), nodes.join('; '));
    await sleep(900);
    const insight = await t.page.evaluate(() => window.__app.state.profile.peek().insight);
    t.check(insight > 0, 'no Insight in the profile');
    return `${insight} Insight`;
  });
}

// ═════════════════════════════════════════════════════════════ 3. defeat
async function defeat(t) {
  const srv = await t.server();
  await t.browser();
  let start = null;
  await t.step('into the mission', async () => {
    await titleToMission(t, `${srv.url}/?seed=5`);
    start = await t.hud();
  }, { must: true });
  await t.step('without a tower every core goes, at 4×', async () => {
    await t.key(']'); await t.key(']');
    const end = await t.playOut({ timeout: 600_000, onTick: async (s) => { if (s.countdown > 3 && s.alive === 0 && s.outcome === 'playing') await t.key('n'); } });
    t.check(!(await t.page.evaluate(() => window.__app.state.debrief.peek().result.victory)), 'it was won');
    return `in wave ${end?.wave}`;
  }, { must: true, shot: false });
  await t.step('the defeat screen', async () => {
    await t.onScreen('debrief');
    await t.sees('The Hearth is dark');
    await t.sees('Nothing was built. The Chorus found this considerate.');
    t.check(!(await t.button(/Next mission/).isVisible()), 'it offers the next mission');
    await sleep(2500);
  });
  await t.step('Try again starts clean', async () => {
    await t.press(/Try again/);
    await t.onScreen('loading');
    await t.inMission();
    await sleep(500);
    const h = await t.hud();
    t.check(h.flux === start.flux || Math.abs(h.flux - start.flux) < 5, `flux ${h.flux}, was ${start.flux}`);
    t.check(h.cores.home === start.cores.total && h.cores.lost === 0, `cores ${JSON.stringify(h.cores)}`);
    t.check(h.wave.index === 0 && h.score === 0 && !h.checkpointAvailable, `wave ${h.wave.index}, score ${h.score}`);
    t.check(h.speed === 1 && !h.paused, `speed ${h.speed}, paused ${h.paused}`);
    await sleep(2500);
  }, { must: true });
  await t.step('abandon from the pause menu', async () => {
    await t.key('Escape');
    await t.page.getByRole('button', { name: /Abandon mission/ }).click();
    await t.sees('Abandon this Hearth?');
    await t.page.getByRole('button', { name: /^Abandon$/ }).click();
    await t.onScreen('title');
    await sleep(6000);
    await t.sees('Begin the vigil');
  });
}

// ═════════════════════════════════════════════════════════════ 4. rewind
async function rewind(t) {
  const srv = await t.server();
  await t.browser();
  let cp = null;
  const now = () => t.sim((s) => ({ flux: Math.round(s.state.flux), towers: s.state.towers.map((w) => `${w.kind}@${w.cx},${w.cz}:${w.level}`).sort().join(' '), cores: { ...s.state.coreCounts }, wave: s.state.wave.index, time: s.state.time }));
  await t.step('into the mission, two towers', async () => {
    await titleToMission(t, `${srv.url}/?seed=5`);
    await sleep(2500);
    await t.cameraAtRest();
    for (let i = 0; i < 2; i++) {
      await t.key('1');
      const [pad] = await t.cells('B', 'sentry');
      await t.pointAt(pad);
      await t.page.mouse.click(pad.x, pad.y);
      await sleep(200);
    }
    t.check((await now()).towers.split(' ').length === 2, 'towers were not built');
  }, { must: true });
  await t.step('a wave starts, a tower is sold, a core is lost', async () => {
    await t.key('n');
    await t.until('wave 1', async () => (await t.hud()).wave.inProgress);
    cp = await now();
    await t.page.evaluate(() => { for (const w of [...window.__game.sim.state.towers]) window.__game.sim.sell(w.id); });
    await t.key(']'); await t.key(']');
    await t.until('a lost core', async () => {
      const h = await t.hud();
      if (h.cores.lost > 0) return true;
      if (h.wave.canCallEarly && !h.wave.inProgress) { await t.key('n'); await t.until('the wave', async () => (await t.hud()).wave.inProgress); cp = await now(); }
      return false;
    }, { timeout: 240_000 });
  }, { must: true });
  await t.step('R asks, R again rewinds', async () => {
    await t.key('r');
    await t.sees('Press again to rewind');
    t.check((await t.hud()).cores.lost > 0, 'one press was enough');
    await t.key('r');
    await t.until('the rewind', async () => (await now()).time <= cp.time + 0.2, { timeout: 5000 });
    await t.sees(/Rewound to wave/);
    const b = await now();
    t.check(JSON.stringify(b.cores) === JSON.stringify(cp.cores), `cores ${JSON.stringify(b.cores)}, were ${JSON.stringify(cp.cores)}`);
    t.check(b.wave === cp.wave && Math.abs(b.flux - cp.flux) <= 2 && b.towers === cp.towers, `now ${JSON.stringify(b)}, was ${JSON.stringify(cp)}`);
    t.check((await t.hud()).paused, 'not paused');
    await sleep(600);
    return `wave ${b.wave + 1}, ${b.flux} flux, ${b.cores.home} cores home`;
  }, { must: true });
  await t.step('and the battle goes on', async () => {
    await t.key('Space');
    await t.until('time', async () => (await now()).time > cp.time + 3, { timeout: 15_000 });
    await t.until('enemies', async () => (await t.sim((s) => s.state.enemies.length)) > 0, { timeout: 30_000 });
    await t.sees(/hostiles? left/);
    await t.bot();
    await t.until('the next wave', async () => (await t.hud()).wave.index > cp.wave + 1, { timeout: 240_000 });
  });
}

// ═════════════════════════════════════════════════════════════ 5. tech
async function tech(t) {
  const srv = await t.server();
  // A Warden who has won the first mission twice over.
  await fetch(`${srv.url}/api/store/profile`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: { version: 1, name: 'Tester', completedMissions: ['c1m1'], insight: 8 } }) });
  await t.browser();
  const card = async () => {
    const b = (await t.hud()).buildMenu.find((k) => k.kind === 'sentry');
    const shown = Number((await t.view.locator('[data-hud="tower:sentry"] .ev-h-card__cost').innerText()).replace(/\D/g, ''));
    return { shown, damage: b.stats.find((r) => r.label === 'Damage')?.value, refund: 0 };
  };
  let before = null;
  await t.step('a mission before any research', async () => {
    await titleToMission(t, `${srv.url}/`);
    before = await card();
    await t.abandon();
    return `Sentry ${before.shown} flux, ${before.damage} damage`;
  }, { must: true });
  await t.step('research two perks', async () => {
    await t.press(/Tech/, t.view.getByRole('navigation'));
    await t.onScreen('tech');
    await sleep(700);
    for (const name of [/Prefab/i, /Sentry Doctrine/i]) {
      await t.view.locator('.ev-tnode').filter({ hasText: name }).click();
      await t.press(/Research for/);
      await t.until('it to be researched', async () => (await t.view.locator('.ev-tnode').filter({ hasText: name }).getAttribute('aria-label')).endsWith('owned'));
      await sleep(400);
    }
    const p = await t.page.evaluate(() => window.__app.state.profile.peek());
    t.check(p.insight === 0 && p.tech.length === 2, JSON.stringify({ insight: p.insight, tech: p.tech }));
  }, { must: true });
  await t.step('too little Insight for the next one', async () => {
    await t.view.locator('.ev-tnode').filter({ hasText: /Ember Tithe/i }).click();
    await t.sees(/more Insight/);
  });
  await t.step('it survives a reload', async () => {
    await sleep(800);
    await t.goto(`${srv.url}/`);
    await t.key('k');
    await t.onScreen('title');
    const p = await t.page.evaluate(() => window.__app.state.profile.peek());
    t.check(p.tech.length === 2 && p.insight === 0 && p.completedMissions.includes('c1m1'), JSON.stringify(p));
  }, { must: true });
  await t.step('the build card shows the effect', async () => {
    await t.press(/Campaign/, t.view.getByRole('navigation'));
    await t.onScreen('campaign');
    await t.view.locator('.ev-node__gem').first().click();
    await t.press(/Open briefing/);
    await t.onScreen('briefing');
    await t.press(/Launch mission/);
    await t.inMission();
    const now = await card();
    t.check(now.shown < before.shown && Number(now.damage) > Number(before.damage), `${JSON.stringify(before)} → ${JSON.stringify(now)}`);
    return `Sentry ${before.shown} → ${now.shown} flux, ${before.damage} → ${now.damage} damage`;
  });
}

// ═════════════════════════════════════════════════════════════ 6. skirmish
async function skirmish(t) {
  const srv = await t.server({ llm: true });
  await t.browser();
  const setups = [
    { name: 'a small glacier from a seed', source: 'Roll a seed', seed: 4242, biome: 'Glacier', size: 'Small', mutators: ['Iron Chorus', 'Rich Veins'] },
    { name: 'large caldera, unbound', source: 'Roll a seed', seed: 90210, biome: 'Caldera', size: 'Large', mutators: ['Night Raid', 'Swift Tide', 'Tower Tax'], unbound: true },
    { name: 'dunes from a wish to ATLAS', source: 'Ask ATLAS', wish: 'Wide open ground to maze, two gates', biome: 'Dunes', size: 'Medium', mutators: ['No Refunds'] },
  ];
  await t.step('title', async () => { await t.goto(`${srv.url}/`); await t.key('k'); await t.onScreen('title'); }, { must: true });
  const maps = [];
  for (const s of setups) {
    await t.step(`set up: ${s.name}`, async () => {
      await t.press(/Skirmish/, t.view.getByRole('navigation'));
      await t.onScreen('skirmish');
      await sleep(600);
      await t.press(s.source);
      if (s.seed) await t.view.getByRole('textbox', { name: 'Seed' }).fill(String(s.seed));
      if (s.wish) await t.view.getByRole('textbox', { name: 'Wish for ATLAS' }).fill(s.wish);
      await t.press(s.biome, t.view.getByRole('group', { name: 'Biome' }));
      await t.view.getByRole('radio', { name: s.size }).click();
      const clear = t.view.getByRole('button', { name: /^Clear \d/ });
      if (await clear.isVisible()) await clear.click();
      for (const m of s.mutators) await t.press(m);
      await t.press(s.unbound ? /Chorus Unbound/ : /^Adaptive/);
      await sleep(300);
    }, { must: true });
    let before = t.requests.length;
    let author = '';
    await t.step(`launch: ${s.name}`, async () => {
      before = t.requests.length;
      await t.press(/^Launch/);
      await t.inMission();
      await sleep(3000);
      const m = await t.sim((sim) => ({ author: sim.options.map.meta?.author, biome: sim.options.map.biome, w: sim.options.map.width, h: sim.options.map.height, gates: sim.options.map.entrances.length, name: sim.options.map.name, mut: sim.options.mutators, cells: sim.options.map.cells.join('') }));
      t.check(m.biome === { Glacier: 'glacier', Caldera: 'caldera', Dunes: 'dunes' }[s.biome], `the biome is ${m.biome}`);
      t.check(m.mut.length === s.mutators.length, `mutators ${m.mut}`);
      t.check(!maps.includes(m.cells), 'the same map as before');
      maps.push(m.cells);
      author = m.author;
      return `${m.name}, ${m.w} × ${m.h}, ${m.gates} gates`;
    }, { must: true });
    if (s.wish) await t.step('the language model was asked to draw it', async () => {
      const [asked] = await toModel(t, before, 'atlas', s.wish);
      t.check(asked, 'ATLAS did not pass the wish on');
      if (asked.late) return `no answer in time (${asked.why}): ATLAS went by keywords`; // a slow model is not a broken one
      t.check(asked.text !== null, `the language model did not answer: ${asked.why}`);
      t.check(author === 'atlas', `the language model answered, but with nothing to draw a map from: ${asked.text.slice(0, 120)}`);
      return 'and the map is its own';
    }, { shot: false, skip: needsModel(srv) });
    await t.step(`three waves: ${s.name}`, async () => {
      await t.key(']'); await t.key(']');
      await t.bot();
      await t.until('wave 3 to pass', async () => {
        if ((await t.page.evaluate(() => window.__app.state.screen.peek())) === 'debrief') return true;
        const h = await t.hud();
        return h.wave.index > 3;
      }, { timeout: 300_000, every: 500 });
      const bad = await t.page.evaluate(() => window.__e2e.badText());
      t.check(!bad.length, bad[0]);
      return `wave ${(await t.hud()).wave.index}`;
    });
    await t.step(`leave: ${s.name}`, async () => {
      if ((await t.page.evaluate(() => window.__app.state.screen.peek())) === 'debrief') { await t.press(/Menu/); await t.onScreen('title'); } else await t.abandon();
    }, { must: true, shot: false });
  }
}

async function endless(t) {
  const srv = await t.server();
  await t.browser();
  await t.step('an endless skirmish at 8×', async () => {
    await t.goto(`${srv.url}/?save=0&unlock=all&speed=8`);
    await t.key('k');
    await t.onScreen('title');
    await t.press(/Skirmish/, t.view.getByRole('navigation'));
    await t.onScreen('skirmish');
    await t.press('Roll a seed');
    await t.view.getByRole('textbox', { name: 'Seed' }).fill('777');
    await t.press('Verdant', t.view.getByRole('group', { name: 'Biome' }));
    await t.press(/Recruit/);
    await t.press('Rich Veins');
    await t.view.getByRole('switch', { name: 'Endless' }).click();
    await t.sees(/endless/);
    await t.press(/^Launch/);
    await t.inMission();
    t.check((await t.hud()).wave.total === 0, 'it has a last wave');
    await t.sees('/∞');
    await t.bot();
  }, { must: true });
  await t.step('waves keep coming past the 24th', async () => {
    const table = [];
    let from = 0;
    await t.frameTimes();
    await t.playOut({
      timeout: 1_500_000,
      onTick: async (s) => {
        // The bot is no champion: this is about the waves, so it never runs out of money or cores.
        await t.page.evaluate(() => { const g = window.__game.sim.state; g.flux = Math.max(g.flux, 3000); for (const c of g.cores) if (c.state === 'lost') c.state = 'home'; });
        if (s.wave >= from + 5) {
          const f = await t.frameTimes();
          const n = await t.sim((sim) => ({ e: sim.state.enemies.length, w: sim.state.towers.length }));
          table.push(`to wave ${s.wave}: ${f.median.toFixed(0)}/${f.p95.toFixed(0)} ms (${n.e} enemies, ${n.w} towers)`);
          console.log(`       ${table.at(-1)}`);
          from = s.wave;
        }
        if (s.wave >= 25) throw new Error('enough');
      },
    }).catch((e) => { if (e.message !== 'enough') throw e; });
    t.check(table.length >= 4, `it ended early: ${table.join('; ')}`);
    t.note(`endless, frame time median/p95: ${table.join('; ')}`);
    const f = table.map((x) => Number(/: (\d+)\//.exec(x)[1]));
    t.check(f.at(-1) < Math.max(60, f[0] * 3), 'frame time runs away');
  });
  await t.step('leaving counts as a run', async () => {
    await t.abandon();
    const runs = await t.page.evaluate(() => window.__app.state.profile.peek().skirmishHistory.length);
    t.check(runs === 1, `${runs} runs in the history`);
  });
}

// ═════════════════════════════════════════════════════════════ the whole arsenal
async function arsenal(t) {
  const srv = await t.server();
  await t.browser();
  await t.step('a skirmish with everything unlocked', async () => {
    await t.goto(`${srv.url}/?save=0&unlock=all`);
    await t.key('k');
    await t.onScreen('title');
    await t.press(/Skirmish/, t.view.getByRole('navigation'));
    await t.onScreen('skirmish');
    await t.press('Roll a seed');
    await t.view.getByRole('textbox', { name: 'Seed' }).fill('6');
    await t.press('Orbital', t.view.getByRole('group', { name: 'Biome' }));
    await t.press(/^Launch/);
    await t.inMission();
    await sleep(2500);
    await t.cameraAtRest();
    await t.page.evaluate(() => { window.__game.sim.state.flux = 9000; }); // enough for one of each
    await sleep(300);
  }, { must: true });
  await t.step('every tower key builds its tower', async () => {
    const menu = (await t.hud()).buildMenu;
    t.check(menu.length === 11 && menu.every((b) => b.unlocked), 'something is locked');
    for (const b of menu) {
      await t.key(b.hotkey);
      await t.until(`placing ${b.name}`, async () => (await t.hud()).placing === b.kind, { timeout: 3000 });
      const [c] = await t.cells('B', b.kind);
      t.check(c, `no pad for ${b.name}`);
      await t.pointAt(c);
      await t.page.mouse.click(c.x, c.y);
      await t.until(`${b.name} on the field`, () => t.sim((s, k) => s.state.towers.some((w) => w.kind === k), b.kind), { timeout: 4000 });
    }
  });
  await t.step('a wall cannot seal the road', async () => {
    // Shift-drag paints; whatever would close the route has to be refused, and enemies must still have a way.
    await t.key('1');
    const open = await t.cells('o', 'sentry');
    if (!open.length) return 'no open floor on this map';
    await t.page.keyboard.down('Shift');
    let sealed = 0;
    for (const c of open.slice(0, 24)) {
      await t.page.mouse.move(c.x, c.y);
      await sleep(40);
      const why = await t.sim((s, k) => s.canBuild('sentry', k.cx, k.cz).reason, c);
      if (why === 'would block the path') sealed++;
      await t.page.mouse.click(c.x, c.y);
    }
    await t.page.keyboard.up('Shift');
    await t.key('Escape');
    const ways = await t.sim((s) => s.options.map.entrances.map((e) => s.pathPreview(e.id).length));
    t.check(ways.every((n) => n > 1), `a gate has no road left: ${ways}`);
    return `${await t.sim((s) => s.state.towers.length)} towers, ${sealed} refused`;
  });
  await t.step('Orbital Lance and Overclock are aimed and fire', async () => {
    await t.key('n');
    await t.until('enemies', async () => (await t.sim((s) => s.state.enemies.length)) > 2, { timeout: 40_000 });
    const [road] = await t.cells('=');
    for (const [k, kind] of [['z', 'orbital_lance'], ['c', 'overclock']]) {
      await t.key(k);
      await t.sees('Aiming');
      await t.pointAt(road);
      await sleep(400);
      await t.page.mouse.down();
      await t.page.mouse.move(road.x + 60, road.y + 25, { steps: 4 });
      await t.page.mouse.up();
      await t.until(`${kind} on cooldown`, async () => { const a = (await t.hud()).abilities.find((b) => b.kind === kind); return !a.ready && a.cooldown > 0; }, { timeout: 4000 });
      await sleep(900);
      await t.page.screenshot({ path: `${t.dir}/${kind}.jpg`, type: 'jpeg', quality: 82, timeout: 90_000 });
    }
    await t.key('z');
    t.check((await t.hud()).aiming === null, 'it can be aimed again while recharging');
  });
  await t.step('Recall Pulse brings loose cores home', async () => {
    await t.key('b');
    await t.sees('No loose cores to recall');
    // Leave the road to the Hearth open and guard only the way out: carriers fall there and drop what they hold.
    await t.page.evaluate(() => {
      const { sim } = window.__game;
      for (const w of [...sim.state.towers]) sim.sell(w.id);
      const { map } = sim.options;
      const out = sim.exitPreview();
      const near = [];
      for (let cz = 0; cz < map.height; cz++) for (let cx = 0; cx < map.width; cx++) {
        if (map.cells[cz][cx] === 'B') near.push({ cx, cz, d: Math.min(...out.slice(out.length >> 2).map((p) => Math.hypot(p.x - (cx + 0.5) * 4, p.z - (cz + 0.5) * 4))) });
      }
      near.sort((a, b) => a.d - b.d);
      for (const c of near.slice(0, 10)) sim.build('sentry', c.cx, c.cz);
    });
    await t.key(']'); await t.key(']');
    await t.until('a loose core', async () => {
      await t.page.evaluate(() => { for (const e of window.__game.sim.state.enemies) if (e.carrying) e.hp = 0.01; });
      return (await t.hud()).cores.loose > 0;
    }, { timeout: 240_000, every: 100 });
    await t.key('b');
    await t.until('the recharge', async () => !(await t.hud()).abilities.find((a) => a.kind === 'recall_pulse').ready, { timeout: 4000 });
  });
}

// ═════════════════════════════════════════════════════════════ 7. expansions
async function expansions(t) {
  const srv = await t.server({ llm: true });
  await t.browser();
  const skip = needsModel(srv);
  const desk = async () => { await t.key('k'); await t.onScreen('title'); await t.press(/Expansions/, t.view.getByRole('navigation')); await t.onScreen('expansions'); };
  let before = 0;
  await t.step('commission a campaign', async () => {
    await t.goto(`${srv.url}/`);
    await desk();
    await t.until('ATLAS to be there', () => t.page.evaluate(() => window.__app.state.ai.peek().llm), { timeout: 20_000 });
    await t.view.getByRole('textbox', { name: 'Campaign idea' }).fill('Two short missions: a dead Hearth under the ice that starts answering. Small maps, few waves.');
    before = t.requests.length;
    await t.press(/^Commission/);
    await t.sees('Writing');
    await sleep(6000);
  }, { must: true, skip });
  await t.step('it is written', async () => {
    const t0 = Date.now();
    await t.until('the campaign', async () => {
      const e = await t.page.evaluate(() => ({ e: window.__app.state.expansion.peek(), n: window.__app.state.campaigns.peek().length }));
      if (e.e.status === 'failed') return `failed: ${e.e.error}`;
      return e.n > 1 ? 'done' : false;
    }, { timeout: 900_000, every: 1000 }).then((r) => t.check(r === 'done', r));
    const c = await t.page.evaluate(() => { const k = window.__app.state.campaigns.peek().at(-1); return { name: k.name, names: k.missions.map((m) => m.name), missions: k.missions.map((m) => `${m.name} (${m.waves.length})`) }; });
    // Without a usable reply ATLAS hands in a campaign from its templates.
    const calls = await toModel(t, before, 'atlas');
    const plain = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const written = calls.map((k) => plain(k.text ?? '')).join(' ');
    t.check(c.names.some((name) => written.includes(plain(name))), `the campaign is a template, not the language model's: ${calls.map((k) => (k.text === null ? k.why : `"${k.text.slice(0, 60)}"`)).join(', ') || 'it was not asked'}`);
    await t.sees(c.name);
    await sleep(1000);
    return `${c.name}: ${c.missions.join(', ')}, ${((Date.now() - t0) / 1000).toFixed(0)} s`;
  }, { must: true, skip });
  await t.step('open its first mission', async () => {
    await t.view.locator('.ev-exp__mission').first().click();
    await t.onScreen('briefing');
    await sleep(1500);
    await t.press(/Launch mission/);
    await t.inMission();
    await sleep(2500);
  }, { must: true, skip });
  await t.step('play two waves', async () => {
    await t.key(']'); await t.key(']');
    await t.bot();
    await t.until('two waves', async () => (await t.page.evaluate(() => window.__app.state.screen.peek())) === 'debrief' || (await t.hud()).wave.index > 2, { timeout: 300_000, every: 500 });
  }, { skip });
  await t.step('it is still there after a reload', async () => {
    const name = await t.page.evaluate(() => window.__app.state.campaigns.peek().at(-1).name);
    await t.goto(`${srv.url}/`);
    await desk();
    await t.sees(name);
  }, { skip });

  const off = await t.server({ llm: false });
  await t.step('without a language model the desk says so', async () => {
    await t.goto(`${off.url}/`);
    await desk();
    await t.sees(/I cannot write without (the|a) language model/);
    t.check(await t.button(/^Commission/).getAttribute('aria-disabled') === 'true', 'the button is live');
  });
  await t.step('and ATLAS skirmishes fall back to a survey', async () => {
    await t.press(/Back/);
    await t.onScreen('title');
    await t.press(/Skirmish/, t.view.getByRole('navigation'));
    await t.onScreen('skirmish');
    await t.sees(/reads? (your wish )?by its keywords/);
    await t.press('Ask ATLAS');
    await t.press(/^Launch/);
    await t.inMission();
  });
}

// ═════════════════════════════════════════════════════════════ 8. talking to VESTA
/** The example crew (docs/CREW.md) in the four seats. The cast's own lines stand in for a language model: none is needed here. */
async function crew(t) {
  const file = path.join(ROOT, 'config', 'crew.example.json');
  const seats = JSON.parse(readFileSync(file, 'utf8'));
  const lead = seats.members[seats.seats.vesta].name;
  // The stand-in recogniser hears an order that this skirmish can carry out, with a word of the game mistaken as recognisers do.
  t.provider = await startProviders({ pace: 15, heard: 'Built a Century by the heart.' });
  const srv = await t.server({ voices: true, crew: file });
  await t.browser();
  const who = () => t.page.evaluate(() => [...document.querySelectorAll('.ev-h-log__who')].map((e) => e.textContent ?? '').join(' | '));
  await t.step('a skirmish is theirs', async () => {
    await t.goto(`${srv.url}/?seed=3`);
    await t.page.mouse.click(960, 540);
    await t.onScreen('title');
    await t.press(/Skirmish/, t.view.getByRole('navigation'));
    await t.onScreen('skirmish');
    await sleep(600);
    await t.press('Roll a seed');
    await t.press(/^Launch/);
    await t.inMission();
    await t.view.getByRole('textbox', { name: `Message ${lead.toUpperCase()}` }).waitFor({ state: 'visible' });
    return `the line to ${lead.toUpperCase()}`;
  }, { must: true });
  await t.step('an order to a member by name is carried out, and the member answers', async () => {
    const n = await t.sim((s) => s.state.towers.length);
    await t.key('Enter');
    await t.page.keyboard.type(`${lead}, build a Sentry by the Hearth`, { delay: 12 });
    await t.key('Enter');
    await t.until('the tower', async () => (await t.sim((s) => s.state.towers.length)) === n + 1, { timeout: 20_000 });
    await t.until(`${lead} to answer`, async () => (await who()).includes(lead.toUpperCase()), { timeout: 20_000 });
    const names = await who();
    t.check(!/VESTA|ROOK/.test(names), `the cast is named in the log: ${names}`);
    return names;
  });
  await t.step('an order given by voice is mended, carried out, and confirmed by the announcer after the reply', async () => {
    const n = await t.sim((s) => s.state.towers.length);
    const before = t.requests.length;
    await t.page.keyboard.down('v');
    await t.sees(/Listening/, { timeout: 6000 });
    await sleep(1200);
    await t.page.keyboard.up('v');
    await t.until('the tower', async () => (await t.sim((s) => s.state.towers.length)) === n + 1, { timeout: 20_000 });
    t.check((await t.hud()).comms.some((l) => l.kind === 'player' && l.text === 'Build a Sentry by the Hearth.'), 'what was heard was not mended');
    // Who is on the air, in order: the member who answers, then the station's announcer. (The reply's speech may come from memory,
    // so the requests alone do not show the order.)
    const onAir = [];
    const order = await t.until('the announcer on the air after the reply', async () => {
      const speaker = await t.page.evaluate(() => window.__app.services.audio.voice.current());
      if (speaker && onAir.at(-1) !== speaker) onAir.push(speaker);
      const at = onAir.indexOf('system');
      return at > 0 && ['vesta', 'rook'].includes(onAir[at - 1]) ? onAir.join(', then ') : false;
    }, { timeout: 30_000, every: 80 });
    const asked = t.requests.slice(before).filter((r) => r.url.endsWith('/api/tts') && r.status === 200).map((r) => JSON.parse(r.body ?? '{}'));
    const line = asked.find((b) => b.speaker === 'system' && /^Order carried out: Sentry placed/.test(b.text));
    t.check(line, 'the announcement was not asked of the voices');
    return `${order}: ${line.text}`;
  });
  await t.step("a line goes to the voices as the crew's", async () => {
    const said = await t.until('a line to be spoken', async () => t.requests.find((r) => r.url.endsWith('/api/tts') && r.status === 200 && JSON.parse(r.body ?? '{}').crew === true) ?? false, { timeout: 30_000 });
    return `${JSON.parse(said.body).speaker}: ${JSON.parse(said.body).text.slice(0, 60)}`;
  });
  await t.step('the campaign keeps its cast', async () => {
    await t.abandon();
    await t.press(/Campaign/, t.view.getByRole('navigation'));
    await t.onScreen('campaign');
    await t.press(/Open briefing/);
    await t.onScreen('briefing');
    await t.press(/Launch mission/);
    await t.inMission();
    await t.view.getByRole('textbox', { name: 'Message VESTA' }).waitFor({ state: 'visible' });
    const before = t.requests.length;
    await sleep(6000); // the first words of the mission
    const spoken = t.requests.slice(before).filter((r) => r.url.endsWith('/api/tts'));
    t.check(!spoken.some((r) => JSON.parse(r.body ?? '{}').crew === true), "a line of the campaign went out as the crew's");
    t.check(!(await who()).includes(lead.toUpperCase()), `${lead} is named in the campaign's log`);
  });
  await t.step('set to "My crew plays, I watch", the launch says so, the watcher cannot build, and without a model the station holds the stretch', async () => {
    await t.abandon();
    await t.press(/Settings/, t.view.getByRole('navigation'));
    await t.onScreen('settings');
    await sleep(500);
    await t.view.getByRole('radio', { name: 'My crew plays, I watch' }).click();
    t.check((await t.page.evaluate(() => window.__app.state.settings.peek().crewMode)) === 'watch', 'the choice was not taken');
    await t.key('Escape');
    await t.onScreen('title');
    await t.press(/Skirmish/, t.view.getByRole('navigation'));
    await t.onScreen('skirmish');
    await sleep(600);
    await t.sees(/play this battle\. You watch\./);
    await t.press('Roll a seed');
    await t.press(/^Launch/);
    await t.inMission();
    const said = async () => (await t.hud()).comms.filter((l) => l.speaker === 'system').map((l) => l.text).join(' | ');
    await t.until('the notice that the crew plays', async () => (await said()).includes('The crew holds this Hearth'), { timeout: 20_000 });
    await t.until("the station's own routines to take the stretch", async () => (await said()).includes("The station's own routines hold this stretch"), { timeout: 30_000 });
    await t.key('1');
    await t.sees(/The crew is playing this one/, { timeout: 6000 });
    t.check((await t.hud()).placing === null, 'the watcher could pick a tower to build');
    await t.until('a tower built by the station', async () => (await t.sim((s) => s.state.towers.length)) > 0, { timeout: 60_000 });
    return `${await t.sim((s) => s.state.towers.length)} built without the watcher`;
  });
}

async function vesta(t) {
  const srv = await t.server({ llm: true, voices: true });
  await t.browser();
  const say = async (text) => {
    await t.key('Enter');
    await t.page.keyboard.type(text, { delay: 12 });
    await t.key('Enter');
  };
  /** What is said after the player's own line `text`. */
  const reply = (text, timeout) => t.until('an answer', async () => {
    const c = (await t.hud()).comms;
    const at = c.findLastIndex((l) => l.kind === 'player' && l.text === text);
    const busy = (await t.hud()).advisorBusy;
    const said = at < 0 ? [] : c.slice(at + 1).filter((l) => l.speaker === 'vesta' || l.speaker === 'rook' || l.speaker === 'system');
    return !busy && said.length ? said.map((l) => `${l.speaker}: ${l.text}`).join(' | ') : false;
  }, { timeout });
  const ask = async (text, timeout = 40_000) => { await say(text); const r = await reply(text, timeout); await sleep(700); return r; };
  /** The answer has to be the model's: with none that can be used, a prepared line answers. */
  const askModel = async (text) => {
    const before = t.requests.length;
    const said = await ask(text);
    const [asked] = await toModel(t, before, 'advisor', `WARDEN: ${text}`);
    t.check(asked, `the language model was not asked. A prepared line answered: ${said}`);
    t.check(asked.text !== null, `the language model did not answer: ${asked.why}. A prepared line did: ${said}`);
    t.check(/[a-z]{2}/i.test(extractJson(asked.text)?.text ?? ''), `the language model's reply cannot be used: ${asked.text.slice(0, 120)}. A prepared line answered: ${said}`);
    return said;
  };
  await t.step('into the mission', async () => { await titleToMission(t, `${srv.url}/?seed=3`); await sleep(1500); }, { must: true });
  await t.step('typing does not trigger hotkeys', async () => {
    await t.key('Enter');
    await t.page.keyboard.type('1 2 n x r');
    const h = await t.hud();
    t.check(h.placing === null && !h.wave.inProgress, 'the game reacted to the text');
    await t.key('Escape');
    t.check(!(await t.page.evaluate(() => window.__app.state.pauseMenu.peek())), 'Esc in the text field opened the menu');
    await t.page.evaluate(() => document.activeElement.blur());
    const field = t.view.getByRole('textbox', { name: 'Message VESTA' });
    await field.fill('');
    await t.page.evaluate(() => document.activeElement.blur());
  });
  await t.step('a question gets an answer', () => askModel('What should I build first, and why?'), { skip: needsModel(srv) });
  await t.step('a build order is carried out', async () => {
    const n = await t.sim((s) => s.state.towers.length);
    const said = await askModel('Put a sentry near the gate');
    const now = await t.sim((s) => s.state.towers.length);
    t.check(now > n || /could not|cannot|not done/i.test(said), `nothing was built, and she said: ${said}`);
    return `${now - n} built. ${said}`;
  }, { skip: needsModel(srv) });
  await t.step('an impossible order is refused politely', async () => {
    const n = await t.sim((s) => s.state.towers.length);
    const said = await ask('Build a rail tower at the Hearth');
    t.check((await t.sim((s) => s.state.towers.length)) === n, 'a tower that is locked was built');
    return said;
  });
  await t.step('holding V records, releasing it sends', async () => {
    await t.page.keyboard.down('v');
    await t.sees(/Listening/, { timeout: 6000 });
    await sleep(1500);
    await t.page.screenshot({ path: `${t.dir}/recording.jpg`, type: 'jpeg', quality: 82, timeout: 90_000 });
    await t.page.keyboard.up('v');
    await t.until('the recording to end', async () => !(await t.hud()).listening, { timeout: 3000 });
    await t.until('what was understood, as the player\'s line', async () => (await t.hud()).comms.some((l) => l.kind === 'player' && l.text === UNDERSTOOD));
    await sleep(4000);
  });
  const off = await t.server();
  await t.step('without a mind the prepared lines answer', async () => {
    await titleToMission(t, `${off.url}/?seed=3`);
    await sleep(1000);
    const a = await ask('What should I build first?', 15_000);
    const n = await t.sim((s) => s.state.towers.length);
    const b = await ask('build a sentry', 15_000);
    t.check((await t.sim((s) => s.state.towers.length)) > n, `the order was not understood: ${b}`);
    await t.sees(/Prepared lines/);
    return `${a} || ${b}`;
  });
  await t.step('V without speech recognition does no harm', async () => {
    await t.page.keyboard.down('v');
    await sleep(500);
    await t.page.keyboard.up('v');
    t.check(!(await t.hud()).listening, 'listening');
  });
}

// ═════════════════════════════════════════════════════════════ 9. every mission
async function allMissions(t) {
  const srv = await t.server();
  await t.browser();
  // The balance harness's competent bot, so that what this journey sees is what the ladder tables measured.
  const url = `${srv.url}/?save=0&unlock=all&autoplay=competent&speed=8&seed=21`;
  const fresh = async () => { await t.goto(url); await t.key('k'); await t.onScreen('title'); };
  await t.step('title, everything open', fresh, { must: true });
  const ids = await t.page.evaluate(() => window.__app.state.campaigns.peek()[0].missions.map((m) => m.id));
  const list = t.env.missions ?? ids;
  let clean = true;
  let atTheEnd = false;
  for (const id of list) {
    await t.step(id, async () => {
      if (!clean) await fresh();
      clean = false;
      const at = ids.indexOf(id);
      await t.press(/Campaign/, t.view.getByRole('navigation'));
      await t.onScreen('campaign');
      await t.view.locator('.ev-node__gem').nth(at).click();
      await t.press(/Warden/);
      await t.press(/Open briefing/);
      await t.onScreen('briefing');
      await t.press(/Launch mission/);
      const t0 = Date.now();
      await t.inMission();
      const load = (Date.now() - t0) / 1000;
      await t.frameTimes();
      let shot = false;
      const end = await t.playOut({ timeout: 900_000, stall: 60_000, onTick: async (s) => {
        if (shot || s.wave < Math.ceil(s.total * 0.7) || s.alive < 6) return;
        shot = true;
        await t.page.screenshot({ path: `${t.dir}/${id}-late.jpg`, type: 'jpeg', quality: 82, timeout: 90_000 });
      } });
      const f = await t.frameTimes();
      await sleep(3500);
      const r = await t.page.evaluate(() => {
        const d = window.__app.state.debrief.peek().result;
        const i = window.__app.services.engine.renderer.info;
        return { won: d.victory, kept: d.coresKept, total: d.coresTotal, geo: i.memory.geometries, tex: i.memory.textures, prog: i.programs.length, heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6) };
      });
      const bad = await t.page.evaluate(() => window.__e2e.badText());
      t.check(!bad.length, `the debrief shows "${bad[0]}"`);
      clean = true;
      atTheEnd = r.won && id === ids.at(-1);
      return `${r.won ? 'won' : 'lost'} in wave ${end?.wave}/${end?.total}, ${r.kept}/${r.total} cores; loaded in ${load.toFixed(0)} s; frames ${f.median.toFixed(0)}/${f.p95.toFixed(0)} ms; ${r.geo} geometries, ${r.tex} textures, ${r.prog} programs, ${r.heap} MB`;
    });
    if (clean && !atTheEnd) await t.step(`${id}: back to the menu`, async () => { await t.press(/Menu/); await t.onScreen('title'); }, { shot: false });
  }
  await t.step('the last victory leads to the ending', async () => {
    // The bot does not always win the last one; then the ending follows a rehearsed debrief.
    if (!atTheEnd) await t.page.evaluate((id) => window.__app.rehearse(id, true), ids.at(-1));
    await t.onScreen('debrief');
    await sleep(3500);
    t.check(!(await t.button(/Next mission/).isVisible()), 'it offers a mission after the last one');
    await t.press(/ending|credits/i);
    await t.onScreen('credits');
    await sleep(3000);
  });
  await t.step('and back to the title', async () => {
    await t.press(/Back|Menu/);
    await t.onScreen('title');
  });
}

// ═════════════════════════════════════════════════════════════ 10. settings and resilience
async function settings(t) {
  const srv = await t.server({ voices: true });
  await t.browser();
  const S = () => t.page.evaluate(() => window.__app.state.settings.peek());
  const eng = () => t.page.evaluate(() => { const e = window.__app.services.engine; return { quality: e.quality, w: e.renderer.domElement.width, shake: e.rig.shakeScale, lights: e.scene.children.length }; });
  const open = async () => { await t.press(/Settings/, t.view.getByRole('navigation')); await t.onScreen('settings'); await sleep(500); };
  const drag = async (name, f) => {
    const b = await t.view.getByRole('slider', { name, exact: true }).boundingBox();
    await t.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await t.page.mouse.down();
    await t.page.mouse.move(b.x + b.width * f, b.y + b.height / 2, { steps: 5 });
    await t.page.mouse.up();
    await sleep(150);
  };
  const loud = async () => { let m = 0; for (let i = 0; i < 6; i++) { m = Math.max(m, (await t.page.evaluate(() => window.__e2e.loudness().rms))); await sleep(400); } return m; };
  await t.step('title', async () => { await t.goto(`${srv.url}/`); await t.key('k'); await t.onScreen('title'); await sleep(3000); }, { must: true });
  await t.step('master volume silences everything', async () => {
    await open();
    const before = await loud();
    await drag('Master', 0);
    await sleep(700);
    const off = await loud();
    t.check(before > 1e-4, `the menu is silent (${before})`);
    t.check(off < 1e-5, `still ${off} after muting`);
    await drag('Master', 0.6);
    return `${before.toFixed(4)} → ${off.toFixed(5)}`;
  });
  await t.step('music, effects and voices each have a slider', async () => {
    await drag('Music', 0);
    await sleep(900);
    const quiet = await loud();
    await drag('Music', 0.4); await drag('Effects', 0.3); await drag('Voices', 0.35);
    await sleep(900);
    const on = await loud();
    t.check(on > quiet * 2, `music 0 → ${quiet}, music 40% → ${on}`);
    const s = await S();
    t.check(CLOSE_TO(s.volumeMusic, 0.4, 0.03) && CLOSE_TO(s.volumeSfx, 0.3, 0.03) && CLOSE_TO(s.volumeVoice, 0.35, 0.03), JSON.stringify(s));
  });
  await t.step('quality and resolution change the picture', async () => {
    const got = [];
    for (const q of ['Low', 'Medium', 'Ultra', 'High']) {
      await t.view.getByRole('radio', { name: q }).click();
      await t.until(q, async () => (await eng()).quality === q.toLowerCase(), { timeout: 120_000 });
      await sleep(1200);
      await t.page.screenshot({ path: `${t.dir}/quality-${q}.jpg`, type: 'jpeg', quality: 82, timeout: 90_000 });
      got.push(`${q} ${(await eng()).w}`);
    }
    const a = await t.page.evaluate(() => window.__app.services.engine.renderer.info.render.frame);
    await t.until('the picture to move again', async () => (await t.page.evaluate(() => window.__app.services.engine.renderer.info.render.frame)) > a, { timeout: 90_000 });
    await drag('Resolution scale', 0.1);
    await sleep(1500);
    t.check((await S()).resolutionScale < 0.8, `scale is ${(await S()).resolutionScale}`);
    return got.join(', ');
  });
  const toggles = ['Hold frame rate', 'Colour-blind mode', 'Pan at screen edges', 'Damage numbers', 'Performance readout', 'Subtitles', 'The Chorus thinks', 'VESTA and ROOK answer', 'Spoken voices'];
  let wanted = null;
  await t.step('every switch flips', async () => {
    const before = await S();
    for (const name of toggles) await t.view.getByRole('switch', { name }).click();
    await drag('Shake', 0.2);
    wanted = await S();
    const same = Object.keys(before).filter((k) => typeof before[k] === 'boolean' && before[k] === wanted[k]);
    t.check(!same.length, `did not change: ${same}`);
    t.check(CLOSE_TO((await eng()).shake, 0.2, 0.05), `shake is ${(await eng()).shake}`);
    await sleep(900);
  });
  await t.step('all of it survives a reload', async () => {
    await t.goto(`${srv.url}/`);
    const now = await S();
    const lost = Object.keys(wanted).filter((k) => now[k] !== wanted[k]);
    t.check(!lost.length, `changed: ${lost.map((k) => `${k} ${wanted[k]} → ${now[k]}`)}`);
    t.check((await eng()).quality === wanted.quality, `quality is ${(await eng()).quality}`);
  }, { must: true });
  await t.step('they act in a mission', async () => {
    await t.key('k');
    await t.onScreen('title');
    const asked = t.requests.filter((r) => r.url.endsWith('/api/tts')).length;
    await t.press(/Begin the vigil/);
    await t.onScreen('briefing');
    await sleep(1500);
    await t.press(/Launch mission/);
    await t.inMission();
    await sleep(4000);
    t.check(await t.view.locator('.ev-hud__fps').isVisible(), 'no performance readout');
    t.check((await t.view.locator('.ev-h-comms__line').innerText()).match(/Channel open|Voice transmission/), 'there are subtitles');
    t.check(t.requests.filter((r) => r.url.endsWith('/api/tts')).length === asked, 'speech was requested although voices are off');
    const a = await t.camera();
    await t.page.mouse.move(1919, 500);
    await sleep(900);
    const b = await t.camera();
    t.check(Math.hypot(a.tx - b.tx, a.tz - b.tz) > 1, 'the screen edge does not pan');
    await t.page.mouse.move(960, 500);
  });
  await t.step('defaults come back from the pause menu', async () => {
    await t.key('Escape');
    await t.page.getByRole('dialog').getByRole('button', { name: /Settings/ }).click();
    await t.onScreen('settings');
    await t.press(/Restore defaults/);
    await sleep(1500);
    const s = await S();
    t.check(s.subtitles && s.aiVoices && !s.showFps, JSON.stringify(s));
    await t.press(/Back/);
    await t.onScreen('mission');
    await t.page.getByRole('dialog').getByRole('button', { name: /Resume/ }).click();
  });
}

// ═════════════════════════════════════════════════════════════ 10b. AI services
/**
 * A fresh clone, a stand-in provider on localhost, and a made-up key. Nothing outside this computer is contacted, and the owner's
 * data/ and config/ai.local.json are not used.
 */
async function services(t) {
  const real = path.join(ROOT, 'data', 'services.json');
  const mark = () => (existsSync(real) ? statSync(real).mtimeMs : 'none');
  const before = mark();
  const provider = await startProviders();
  const srv = await t.server({ clone: true });
  const host = provider.address.replace('http://', ''); // the name of a server that the player entered
  const heard = []; // everything the page was told or said
  const page = await t.browser();
  page.on('console', (m) => heard.push(['console', m.text()]));
  page.on('response', async (r) => { if (r.url().includes('/api/')) heard.push([`answer of ${r.url()}`, await r.text().catch(() => '')]); });
  const outside = () => t.requests.filter((r) => /^https?:/.test(r.url) && !r.url.startsWith(srv.url)).map((r) => r.url);
  const tile = (name) => t.press(new RegExp(`^${name}`), t.view.getByRole('navigation', { name: 'Services' }));
  const pick = (name) => t.view.getByRole('radio', { name }).click();
  const model = t.view.getByRole('combobox', { name: 'Model' });
  const fill = async (key) => {
    await t.view.getByRole('textbox', { name: 'Address' }).fill(provider.address.replace('http://', ''));
    await t.view.getByLabel('API key').fill(key);
  };
  const save = async () => { await t.press(/^Save$/); await t.sees('Saved. The game uses it from now on.'); };
  const lamps = () => t.view.locator('.ev-set__lamp').evaluateAll((els) => els.map((e) => ({ text: e.innerText.replace(/\s+/g, ' '), amber: e.classList.contains('ev-tone-amber') })));
  const noKey = async () => {
    const where = await page.evaluate((key) => {
      const out = [];
      if (document.documentElement.outerHTML.includes(key)) out.push('the DOM');
      for (const i of document.querySelectorAll('input, textarea')) if (i.value.includes(key)) out.push('a field');
      for (const s of [localStorage, sessionStorage]) for (let i = 0; i < s.length; i++) if (s.getItem(s.key(i)).includes(key)) out.push(`storage: ${s.key(i)}`);
      // Everything Preact keeps: the last tree with its props, state and closures' objects. A key that was saved must not live on in there.
      const root = [...document.querySelectorAll('body *')].find((e) => e.__k);
      const seen = new Set();
      const queue = [[root.__k, 'tree']];
      while (queue.length) {
        const [o, at] = queue.shift();
        if (!o || (typeof o !== 'object' && typeof o !== 'function') || o === window || seen.has(o)) continue;
        seen.add(o);
        const parts = o instanceof Map ? [...o].flat() : o instanceof Set ? [...o] : [];
        const own = Object.entries(Object.getOwnPropertyDescriptors(o)).filter(([, d]) => 'value' in d).map(([k, d]) => [k, d.value]);
        if (o instanceof HTMLInputElement) own.push(['value', o.value]);
        for (const [k, v] of [...own, ...parts.map((v) => ['entry', v])]) {
          if (typeof v !== 'string') queue.push([v, `${at}.${k}`]);
          else if (v.includes(key)) out.push(`memory: ${`${at}.${k}`.slice(-60)}`);
        }
      }
      if (seen.size < 500) out.push(`nowhere we could look: only ${seen.size} objects`);
      const state = JSON.stringify(Object.fromEntries(Object.entries(window.__app.state).map(([k, s]) => [k, s.peek()])));
      if (state.includes(key)) out.push('UiState');
      return out;
    }, FAKE_KEY);
    for (const [what, text] of heard) if (text.includes(FAKE_KEY)) where.push(what);
    t.check(!where.length, `the key is in ${where.join(', ')}`);
  };

  await t.step('a fresh clone says "Not set up", calmly', async () => {
    await t.goto(`${srv.url}/?nointro=1&vista=none`);
    await t.onScreen('title');
    await t.press(/Settings/, t.view.getByRole('navigation'));
    await t.onScreen('settings');
    const l = await t.until('the lamps', async () => { const x = await lamps(); return x.every((y) => y.text.endsWith('Not set up')) && x; });
    t.check(l.length === 3 && !l.some((x) => x.amber), JSON.stringify(l));
    await t.sees(/Nothing is set up, and nothing is contacted/);
    await sleep(700);
  }, { must: true });
  await t.step('the way to the new screen', async () => {
    await t.press(/Set up AI services/);
    await t.onScreen('services');
    await t.sees(/The game plays fully without any of these/);
    await t.sees('Nothing is sent to anybody.');
    t.check(await t.button(/^Save$/).isDisabled(), 'Save is live with nothing to save');
    await sleep(700);
  }, { must: true });
  await t.step('an online service: what is sent, and where a key comes from', async () => {
    await pick(/^OpenRouter/);
    await t.sees(/Goes over the internet to OpenRouter/);
    t.check((await t.view.getByRole('link').first().getAttribute('href')) === 'https://openrouter.ai/keys', 'no page to get a key');
    t.check(await t.button(/^Test$/).isDisabled() && await t.button(/^Save$/).isDisabled(), 'it can be used without a key');
    await t.sees(/What it costs goes to your own account/);
  });
  await t.step('leaving like that saves nothing: the dialog says what is missing', async () => {
    await t.press(/Back/);
    const dialog = page.getByRole('dialog');
    await dialog.getByText('OpenRouter needs a key.').waitFor();
    t.check(!(await dialog.getByRole('button', { name: 'Save and leave' }).count()), 'it offers to save');
    await dialog.getByRole('button', { name: 'Stay here' }).click();
    await t.until('the focus in the key field', () => page.evaluate(() => document.activeElement.getAttribute('aria-label') === 'API key'));
    t.check(!existsSync(path.join(srv.dataDir, 'services.json')), 'something was saved');
  });
  await t.step('a wrong key is refused in a sentence', async () => {
    await pick(/^Another server/);
    await t.sees('Enter an address to see where it goes.');
    await fill('made-up-and-wrong-0000');
    await t.sees(/Stays on this computer/);
    await t.press(/^Test$/);
    await t.sees(/refused the key/);
  });
  await t.step('a look at another provider loses nothing, and takes no key along', async () => {
    await pick(/^OpenRouter/);
    t.check((await t.view.getByLabel('API key').inputValue()) === '', 'the key went to another provider');
    await pick(/^Another server/);
    t.check((await t.view.getByLabel('API key').inputValue()) === 'made-up-and-wrong-0000' && (await t.view.getByRole('textbox', { name: 'Address' }).inputValue()) === provider.address.replace('http://', ''), 'what was typed is gone');
  });
  await t.step('the right one: models, a test, one line from the model', async () => {
    // A text field with dots: Chrome offers to store what stands in a password field.
    t.check((await t.view.getByLabel('API key').evaluate((e) => `${e.type} ${getComputedStyle(e).webkitTextSecurity}`)) === 'text disc', 'the key is readable, or a password for the browser');
    await fill(FAKE_KEY);
    await t.until('the list of models', async () => { await model.click(); const n = await page.getByRole('option').count(); await t.key('Escape'); return n >= 2; });
    await model.fill('mini');
    await page.getByRole('option', { name: 'stand-in-mini' }).click();
    await t.press(/^Test$/);
    await t.sees(HELLO);
    await t.sees(/answered in .* seconds/);
    await sleep(700);
  }, { must: true });
  await t.step('saved: the key leaves the page', async () => {
    await save();
    await t.sees('Key saved (ends in wxyz)');
    t.check((await t.view.getByLabel('API key').inputValue()) === '', 'the field still has something in it');
    await noKey();
    t.check(readFileSync(path.join(srv.dataDir, 'services.json'), 'utf8').includes(FAKE_KEY), 'the server did not keep it');
  }, { must: true });
  await t.step('after a reload it is still saved, and still nowhere', async () => {
    await t.goto(`${srv.url}/?nointro=1&vista=none&screen=services`);
    await t.sees('Key saved (ends in wxyz)');
    t.check((await model.inputValue()) === 'stand-in-mini', `the model is "${await model.inputValue()}"`);
    await sleep(1500);
    await noKey();
  });
  await t.step('voices, with the keyboard: a cast, and a sample through the voice chain', async () => {
    await t.key('e');
    await t.sees('Voices: not set up');
    await t.view.getByRole('radio', { name: /^Another server/ }).focus();
    await t.key('Enter');
    const sent = provider.seen.length;
    await fill(FAKE_KEY);
    await t.key('Tab');
    await sleep(1500);
    // The screen may ask a server for its lists once the address stands, without a key: that request can fall into this pause.
    const keyed = provider.seen.slice(sent).filter((r) => r.sent === 'a key');
    t.check(keyed.length === 0, `the key was sent before anybody pressed a button: ${keyed.map((r) => `${r.method} ${r.path}`).join(', ')}`);
    await t.press(/^Ask this server for its voices/);
    const rook = t.view.getByRole('combobox', { name: 'Voice of ROOK' });
    await t.until('a voice for ROOK', async () => (await rook.inputValue()) === 'birch');
    await t.press(/Back/);
    await page.getByRole('dialog').getByRole('button', { name: 'Save and leave' }).click();
    await t.onScreen('settings');
    t.check(JSON.parse(readFileSync(path.join(srv.dataDir, 'services.json'), 'utf8')).tts.casts.custom.rook === 'birch', 'saving on the way out forgot the cast');
    await t.press(/^AI services/);
    await t.onScreen('services');
    await t.until('the voices again', async () => (await rook.inputValue()) === 'birch');
    await rook.click();
    await t.key('ArrowDown');
    await t.key('Enter');
    t.check((await rook.inputValue()) === 'cedar', `ROOK has "${await rook.inputValue()}"`);
    await t.press('Hear ROOK');
    await t.until('sound from the voice chain', () => page.evaluate(() => window.__app.services.audio.voice.level() > 0.05), { every: 40 });
    const line = provider.seen.findLast((r) => r.path === '/v1/audio/speech');
    t.check(JSON.parse(line.body).voice === 'cedar', line.body);
    await t.sees(/spoke in .* seconds/);
    await save();
  });
  await t.step('hearing: hold the button, speak, read what it understood', async () => {
    await tile('Hearing');
    await pick(/^Another server/);
    await fill(FAKE_KEY);
    const b = await t.button(/Hold to test/).boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await t.sees('Speak now, then let go.');
    await sleep(900);
    await page.mouse.up();
    await t.sees(UNDERSTOOD);
    t.check(Number.parseInt(provider.seen.findLast((r) => r.path === '/v1/audio/transcriptions').body) > 1000, 'no recording was sent');
    await sleep(700);
  });
  await t.step('leaving with unsaved changes asks first', async () => {
    await t.key('Escape');
    const dialog = page.getByRole('dialog');
    await dialog.getByText('You changed something under Hearing').waitFor();
    await dialog.getByRole('button', { name: 'Stay here' }).click();
    await sleep(400);
    t.check((await t.view.getByLabel('API key').inputValue()) === FAKE_KEY, 'what was typed is gone');
    await t.key('Escape');
    await dialog.getByRole('button', { name: 'Save and leave' }).click();
    await t.onScreen('settings');
    await noKey();
  });
  await t.step('Settings follows: three services on this computer', async () => {
    await t.until('three lamps', async () => (await lamps()).every((l) => l.text.endsWith(host)));
    await t.sees('The language model, the voices and the hearing run on this computer.');
    await t.sees('Lines are voiced on this computer.');
    await sleep(500);
  });
  await t.step('voices off: Settings follows, the rest stays', async () => {
    await t.press(/^AI services/);
    await t.onScreen('services');
    await tile('Voices');
    await pick(/^No service/);
    await save();
    await t.sees(/1 line/);
    await t.press(/Back/);
    await t.onScreen('settings');
    const l = await t.until('the lamp', async () => { const x = await lamps(); return x[1].text.endsWith('Not set up') && x; });
    t.check(l[0].text.endsWith(host) && l[2].text.endsWith(host), JSON.stringify(l));
    await t.sees('Needs voices. Until then, text only.');
    await t.key('Escape');
    await t.onScreen('title');
  });
  await t.step('a key can be removed', async () => {
    await t.goto(`${srv.url}/?nointro=1&vista=none&screen=services`);
    await tile('Language model');
    await t.press(/^Remove$/);
    await t.sees('The saved key is deleted when you save');
    await save();
    t.check(JSON.parse(readFileSync(path.join(srv.dataDir, 'services.json'), 'utf8')).llm.key === '', 'it is still in the file');
    await t.view.getByLabel('API key').fill(FAKE_KEY);
    await save();
  });

  // The browser's own voices and ears, as a desktop browser has them.
  const own = await t.browser({ scripts: [browserSpeech] });
  await t.step("the browser's own voices speak", async () => {
    await t.goto(`${srv.url}/?nointro=1&vista=none&screen=services`);
    await tile('Voices');
    await t.press(/Use this browser's voices/);
    await t.sees(/A voice marked "online" sends the lines it speaks to Google/);
    await t.press(/^Test$/);
    await t.sees('Your browser is speaking.');
    t.check((await own.evaluate(() => window.__spoken[0]?.voice)) === 'Microsoft Hazel', 'another voice for VESTA');
    await save();
  });
  await t.step('saved with the keyboard, the focus stays on the screen', async () => {
    await pick(/^No service/);
    await t.button(/^Save$/).focus();
    await t.key('Enter');
    await t.sees('Saved. The game uses it from now on.');
    await t.until('the focus on the message', () => own.evaluate(() => document.activeElement.textContent.startsWith('Saved')));
    await t.press(/Use this browser's voices/);
    await save();
  });
  await t.step('and its hearing says who listens', async () => {
    await tile('Hearing');
    await pick(/^This browser/);
    await t.sees(/Chrome sends what you say .* to Google's servers/);
    await save();
  });
  await t.step('in a battle: VESTA is voiced, and V reaches her', async () => {
    const sent = provider.seen.filter((r) => r.path.startsWith('/v1/audio')).length;
    await t.goto(`${srv.url}/?nointro=1&vista=none&mission=c1m1&seed=3`);
    await t.inMission();
    await t.until('a line in the browser\'s voice', () => own.evaluate(() => window.__spoken.length > 0), { timeout: 20_000 });
    await own.keyboard.down('v');
    await t.until('listening', async () => (await t.hud()).listening);
    await sleep(700);
    await own.keyboard.up('v');
    await t.until('what was understood in the comms', async () => (await t.hud()).comms.some((c) => c.speaker === 'warden' && c.text === 'build a sentry'));
    await t.until('her answer', async () => { const c = (await t.hud()).comms; return c.findLastIndex((l) => l.speaker !== 'warden' && l.kind !== 'system') > c.findLastIndex((l) => l.speaker === 'warden'); }, { timeout: 25_000 });
    t.check(provider.seen.filter((r) => r.path.startsWith('/v1/audio')).length === sent, 'a server was asked for speech');
  });
  await t.step('nothing left this computer, and the real setup was not touched', async () => {
    t.check(!outside().length, outside().join(', '));
    t.check(mark() === before, 'data/services.json changed during the journey');
  }, { shot: false });
  await provider.close();
}

/** Panels of the HUD that lie on top of each other or hang off the window. */
const OVERLAPS = () => {
  const names = ['.ev-hud__tl', '.ev-hud__res', '.ev-hud__ctl', '.ev-hud__rewind', '.ev-h-comms', '.ev-h-build__panel', '.ev-h-coach', '.ev-h-mode', '.ev-h-sel__pos', '.ev-h-boss'];
  const box = names.map((n) => ({ n, r: document.querySelector(`.ev-screen:not([data-phase="leave"]) ${n}`)?.getBoundingClientRect() })).filter((b) => b.r && b.r.width > 0);
  const out = [];
  for (const [i, a] of box.entries()) {
    if (a.r.left < -2 || a.r.top < -2 || a.r.right > innerWidth + 2 || a.r.bottom > innerHeight + 2) out.push(`${a.n} hangs off the window`);
    for (const b of box.slice(i + 1)) {
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 4 && h > 4) out.push(`${a.n} and ${b.n} overlap by ${Math.round(w)} × ${Math.round(h)}`);
    }
  }
  for (const el of document.querySelectorAll('.ev-h-card, .ev-h-abil')) {
    const r = el.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!el.contains(top)) { out.push(`${el.dataset.hud} cannot be clicked`); }
  }
  return out;
};

async function resilience(t) {
  let srv = await t.server();
  await t.browser({ width: 1280, height: 720 });
  await t.step('a mission in a 1280 × 720 window', async () => {
    await t.goto(`${srv.url}/?seed=9`);
    await t.page.mouse.click(600, 300);
    await t.onScreen('title');
    await t.press(/Begin the vigil/);
    await t.onScreen('briefing');
    await t.press(/Launch mission/);
    await t.inMission();
    await sleep(3500);
    await t.bot();
    await t.key('n');
    await t.until('a tower', async () => (await t.sim((s) => s.state.towers.length)) > 1, { timeout: 30_000 });
    await t.key('Space');
  }, { must: true });
  for (const [w, h] of [[1280, 720], [3840, 2160], [2560, 1080], [1024, 768]]) {
    await t.step(`the HUD at ${w} × ${h}`, async () => {
      await t.page.setViewportSize({ width: w, height: h });
      await sleep(1800);
      const p = await t.page.evaluate(() => { for (const s of window.__game.sim.state.towers) { const q = window.__e2e.cellPoint(s.cx, s.cz); if (window.__e2e.free(q)) return q; } return null; });
      t.check(p, 'no tower can be reached with the pointer');
      await t.page.mouse.move(p.x, p.y - 3);
      await sleep(250);
      await t.page.mouse.click(p.x, p.y - 3);
      await t.until('the tower panel', async () => (await t.hud()).selection !== null, { timeout: 4000 });
      // The panel is in the page from the click on, hidden in the top left corner, and is placed and shown with its first frame. On a
      // computer that is busy with other work that frame can be more than a second away, and a panel that is not shown overlaps nothing.
      await t.until('the tower panel to be placed and shown', () => t.page.evaluate(() => { const el = document.querySelector('.ev-h-sel__pos'); return !!el && getComputedStyle(el).visibility === 'visible'; }), { timeout: 10_000 });
      await sleep(900);
      const bad = await t.page.evaluate(OVERLAPS);
      const size = await t.page.evaluate(() => { const c = window.__app.services.engine.canvas; return c.clientWidth === innerWidth && c.clientHeight === innerHeight; });
      t.check(size, 'the picture does not fill the window');
      t.check(!bad.length, bad.join('; '));
    });
    await t.key('Escape');
  }
  await t.page.setViewportSize({ width: 1920, height: 1080 });
  await sleep(1000);
  await t.key('Space');

  await t.step('hidden for 30 s: nothing jumps, nothing piles up', async () => {
    const a = await t.sim((s) => s.state.time);
    const cdp = await t.page.context().newCDPSession(t.page);
    const hide = (on) => t.page.evaluate((v) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => v });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (v ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    }, on);
    await hide(true);
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    await sleep(30_000);
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    await hide(false);
    await sleep(700);
    const peak = await t.page.evaluate(() => window.__e2e.loudness().peak);
    const b = await t.sim((s) => s.state.time);
    t.check(b - a < 3, `the battle went on for ${(b - a).toFixed(1)} s`);
    t.check(peak < 0.98, `a burst of sound (${peak})`);
    await t.sees('Vigil suspended');
    await t.page.getByRole('dialog').getByRole('button', { name: /Resume/ }).click();
    await t.until('time to go on', async () => (await t.sim((s) => s.state.time)) > b + 0.5);
    return `${(b - a).toFixed(1)} s passed in the battle`;
  });

  await t.step('the game server stops: the battle goes on', async () => {
    t.expected.push(/ERR_CONNECTION_REFUSED|ERR_CONNECTION_RESET|ERR_EMPTY_RESPONSE|Failed to fetch/);
    await srv.close();
    const w = (await t.hud()).wave.index;
    await t.key(']'); await t.key(']');
    await t.until('another wave', async () => (await t.hud()).wave.index > w, { timeout: 240_000, every: 500 });
    await t.key('Enter');
    await t.page.keyboard.type('What should I build?');
    await t.key('Enter');
    await t.until('an answer', async () => { const c = (await t.hud()).comms; const i = c.findLastIndex((l) => l.kind === 'player'); return c.slice(i + 1).some((l) => l.speaker === 'vesta' || l.speaker === 'rook'); }, { timeout: 30_000 });
    await t.until('the notice', () => t.page.evaluate(() => !window.__app.state.ai.peek().server), { timeout: 40_000 });
    await sleep(500);
  });
  await t.step('it comes back', async () => {
    srv = await t.server({ port: srv.port, dataDir: srv.dataDir });
    await t.until('the server to be noticed', () => t.page.evaluate(() => window.__app.state.ai.peek().server), { timeout: 40_000 });
  });

  const state = () => t.sim((s) => ({ time: Math.round(s.state.time * 10) / 10, wave: s.state.wave.index + 1, flux: Math.floor(s.state.flux), towers: s.state.towers.length, cores: s.state.coreCounts.home }));
  await t.step('the graphics context is lost: it says so', async () => {
    t.expected.push(/context lost|CONTEXT_LOST|Context Lost/i);
    await t.page.evaluate(() => {
      const gl = window.__app.services.engine.renderer.getContext();
      window.__e2e.gl = gl.getExtension('WEBGL_lose_context');
      window.__e2e.gl.loseContext();
    });
    await t.sees(/this battle are safe/, { root: t.page.locator('body') });
    await sleep(700);
  });
  await t.step('it comes back: so does the battle', async () => {
    const before = await state();
    await t.page.evaluate(() => { window.__old = true; window.__e2e.gl.restoreContext(); });
    await t.until('the page to load again', async () => !(await t.page.evaluate(() => window.__old ?? false)), { timeout: 60_000 });
    await t.inMission();
    const after = await state();
    t.check(JSON.stringify(after) === JSON.stringify(before), `was ${JSON.stringify(before)}, is ${JSON.stringify(after)}`);
    await t.sees('Paused');
    await sleep(3000);
    await t.key('Space');
    await t.until('time to go on', async () => (await state()).time > before.time + 1);
    return JSON.stringify(after);
  }, { must: true });
  await t.step('a reload in peace starts at the beginning', async () => {
    await t.goto(`${srv.url}/`);
    await t.onScreen('boot');
  });
}

// ═════════════════════════════════════════════════════════════ 12. the graphics device
/** For addInitScript: the page reports this graphics device and this browser, whatever really draws. */
const pretendDevice = (renderer, userAgent) => `(() => {
  for (const C of [WebGL2RenderingContext, WebGLRenderingContext]) {
    const get = C.prototype.getParameter;
    C.prototype.getParameter = function (p) { return p === 0x9246 ? ${JSON.stringify(renderer)} : get.call(this, p); };
  }
  Object.defineProperty(Navigator.prototype, 'userAgent', { configurable: true, get: () => ${JSON.stringify(userAgent)} });
})();`;
/**
 * For addInitScript: the page is told that frames come `ms` apart, whatever this computer manages. The engine and the watch on slow
 * frames go by the time that requestAnimationFrame hands to its callback, so they see a display that the computer keeps up with.
 */
const framesEvery = (ms) => `(() => {
  const raf = window.requestAnimationFrame.bind(window);
  let t = 0, last = -1;
  window.requestAnimationFrame = (fn) => raf((real) => { if (real !== last) { last = real; t = t === 0 ? real : t + ${ms}; } fn(t); });
})();`;
/** What Chrome reports on a Windows computer whose browser draws with the processor's own graphics. */
const UHD_770 = 'ANGLE (Intel, Intel(R) UHD Graphics 770 (0x0000A780) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const CHROME_ON_WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

async function graphics(t) {
  const srv = await t.server();
  const G = () => t.page.evaluate(() => {
    const a = window.__app, e = a.services.engine;
    return { device: a.bridge.graphics.device.peek(), quality: e.quality, setting: a.state.settings.peek().quality, frames: a.battleFrames, alerts: a.state.hud.peek().alerts.map((x) => x.text) };
  });
  const withClipboard = () => t.page.context().grantPermissions(['clipboard-read', 'clipboard-write', 'microphone']);
  const openSettings = async () => { await t.press(/Settings/, t.view.getByRole('navigation')); await t.onScreen('settings'); await sleep(600); };
  const copyReport = async () => {
    await t.press(/Copy performance report/);
    await t.sees('Performance report copied');
    return t.page.evaluate(() => navigator.clipboard.readText());
  };
  /** What a report must not hold: where the game runs, and the names of this computer and of whoever uses it. */
  const personal = (text) => [os.hostname(), os.userInfo().username, os.homedir(), new URL(srv.url).host, 'localhost', 'http:', 'https:']
    .filter((w) => w && new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(text));
  const saved = () => t.page.evaluate(() => fetch('/api/store/settings').then((r) => (r.status === 200 ? r.json() : null)).then((d) => d?.value ?? null));

  // ── whatever this computer draws with
  await t.browser();
  await withClipboard();
  let real = null;
  await t.step('Settings names the graphics device, and the game starts on a Quality that suits it', async () => {
    await t.goto(`${srv.url}/`);
    await t.key('k');
    await t.onScreen('title');
    await openSettings();
    real = await G();
    const slow = real.device.kind === 'software' || real.device.kind === 'integrated';
    t.check(real.device.name, 'the device has no name');
    t.check(real.quality === (slow ? 'low' : 'ultra') && real.setting === real.quality, `${real.device.kind} graphics start on ${real.quality} (the setting says ${real.setting})`);
    const line = await t.view.locator('.ev-set__device-name b').innerText();
    t.check(line.startsWith(real.device.name), `the line says "${line}"`);
    t.check((await t.view.locator('.ev-set__device p').count()) === (slow ? 1 : 0), slow ? 'nothing says what to do' : 'advice for a device that needs none');
    return `${line} (${real.device.kind}), ${real.quality}`;
  }, { must: true });
  await t.step('the performance report goes to the clipboard', async () => {
    const text = await copyReport();
    const lines = text.split('\n');
    t.check(lines.length === 14 && lines[0] === 'EMBER VIGIL performance report', text);
    t.check(lines[1].startsWith(`Graphics device: ${real.device.name} (`), lines[1]);
    t.check(lines.some((l) => l === `Window: 1920 x 1080, pixel ratio 1`), text);
    t.check(text.includes('Frames a second: no battle yet'), text);
    t.check(!personal(text).length, `it holds ${personal(text)}`);
    return lines.slice(1, 4).join(' | ');
  });

  // ── a computer whose browser took the processor's own graphics
  const about = (a) => /The browser is drawing|The game is on Low|The game is running slowly/.test(a);
  const BUILT_IN = 'the browser is drawing with Intel UHD Graphics 770, the graphics built into the processor. If this computer has a separate graphics card, press Esc, then Settings: Graphics says what to do';
  /** Every frame costs the processor 45 ms more: 22 frames a second at most, whatever this computer can do. */
  const slowDown = () => t.page.evaluate(() => window.__app.services.engine.onUpdate(() => { const end = performance.now() + 45; while (performance.now() < end); }));
  const onScreen = () => t.view.locator('.ev-h-alerts').innerText();
  await t.page.context().close();
  await t.browser({ scripts: [pretendDevice(UHD_770, CHROME_ON_WINDOWS)] });
  await withClipboard();
  await t.step('built-in graphics: the game starts on Low, and slow frames in the first battle bring a notice that names them', async () => {
    await t.goto(`${srv.url}/?mission=c1m1&nointro=1&seed=11`);
    await t.inMission();
    const start = await G();
    t.check(start.device.name === 'Intel UHD Graphics 770' && start.device.kind === 'integrated' && start.device.api === 'Direct3D 11', JSON.stringify(start.device));
    t.check(start.quality === 'low' && start.setting === 'low', `starts on ${start.quality}`);
    t.check((await saved()) === null, 'settings were saved although nothing was chosen');
    await t.key('F3'); // this is a setting, and saves the others with it: all but the Quality, which came with the device
    t.check((await t.view.locator('.ev-hud__device').innerText()) === 'Intel UHD Graphics 770', 'F3 does not name the device');
    await slowDown();
    const text = `The ${BUILT_IN.slice(4)}`;
    const g = await t.until('the notice', async () => { const now = await G(); return now.alerts.includes(text) ? now : null; }, { timeout: 120_000, every: 200 });
    t.check(g.frames.steady && g.frames.seconds > 9.9 && g.frames.fps < 27, `it came with ${JSON.stringify(g.frames)}`);
    await t.sees(/built into the processor/, { root: t.view.locator('.ev-h-alerts') });
    return `at ${g.frames.fps.toFixed(0)} frames a second`;
  }, { must: true });
  await t.step('newer alerts do not push it off the screen', async () => {
    await t.page.evaluate(() => { const h = window.__app.session.runtime.hud; h.pushAlert('Sentry jammed', 'warn'); h.pushAlert('Wave 1 incoming', 'info'); });
    for (let i = 0; i < 6; i++) {
      await sleep(300);
      const shown = await onScreen();
      t.check(/built into the processor/i.test(shown) && /wave 1 incoming/i.test(shown), `${i * 0.3} s after two newer alerts the screen showed: ${shown.replace(/\s+/g, ' ')}`);
    }
  });
  await t.step('once, and not again', async () => {
    await t.until('the notice to leave', async () => !(await G()).alerts.some(about), { timeout: 40_000 });
    for (let i = 0; i < 18; i++) {
      await sleep(1000);
      const again = (await G()).alerts.filter(about);
      t.check(!again.length, `again: ${again}`);
    }
    const g = await G();
    t.check(g.frames.steady && g.frames.fps < 27 && g.frames.noticed, `frames were ${JSON.stringify(g.frames)}`);
  });
  await t.step('Settings, reached from the battle, says what to do, and the report tells of the battle', async () => {
    await t.key('Escape');
    await t.page.getByRole('dialog').getByRole('button', { name: /Settings/ }).click();
    await t.onScreen('settings');
    await t.sees('Intel UHD Graphics 770 · Direct3D 11');
    await t.sees(/the graphics built into the processor/);
    await t.sees(/In the Settings of Windows, open System, then Display, then Graphics, add Chrome there and choose High performance/);
    await t.sees(/The README says more under "If the game runs slowly"/);
    t.check((await G()).frames.seen, 'the game does not know that Settings has been seen');
    const kept = await t.until('the settings that F3 saved', saved);
    t.check(kept.showFps === true && kept.quality === undefined, `saved: ${JSON.stringify(kept)}`);
    t.check(!JSON.stringify(kept).includes('Intel'), 'the device is in the saved settings');
    const text = await copyReport();
    t.check(text.split('\n').length === 15, text);
    t.check(text.includes('Graphics device: Intel UHD Graphics 770 (built into the processor)') && text.includes('Drawing interface: Direct3D 11'), text);
    t.check(text.includes('Browser and system: Chrome 131 on Windows') && text.includes('Quality: Low, which the game chose for this graphics device'), text);
    const fps = Number(/Frames a second: ([\d.]+) on average, slowest frame \d+ ms, over the last 10 s of battle/.exec(text)?.[1]);
    t.check(fps > 0 && fps < 27, text);
    t.check(/\nBattle: (wave \d+|before wave 1) of \d+, at normal speed\n/.test(text), text);
    t.check(!personal(text).length, `it holds ${personal(text)}`);
    return text.split('\n').slice(9, 11).join(' | ');
  });
  await t.step('a Quality the player chose is kept, and the one that came with the device is not saved', async () => {
    await t.goto(`${srv.url}/`);
    await t.key('k');
    await t.onScreen('title');
    await openSettings();
    await t.view.getByRole('radio', { name: 'High' }).click();
    await t.until('High', async () => (await G()).quality === 'high', { timeout: 120_000 });
    await t.until('the choice to be saved', async () => (await saved())?.quality === 'high');
    await t.sees('Quality is on High now. Low is much faster on this graphics device.');
    await t.goto(`${srv.url}/`);
    t.check((await G()).quality === 'high', `after a reload it is ${(await G()).quality}`);
    await t.key('k');
    await t.onScreen('title');
    await openSettings();
    await t.press(/Restore defaults/);
    await t.until('Low', async () => (await G()).quality === 'low', { timeout: 120_000 });
    await t.until('the settings to be saved without a Quality', async () => { const s = await saved(); return s !== null && s.quality === undefined; });
    t.check(!(await t.view.locator('.ev-set__device').innerText()).includes('Quality is on'), 'the box still speaks of the Quality');
    await t.goto(`${srv.url}/`);
    t.check((await G()).quality === 'low', `after a reload it is ${(await G()).quality}`);
  });
  await t.step('after Settings has been seen, the next visit brings no notice about the device', async () => {
    await t.goto(`${srv.url}/?mission=c1m1&nointro=1&seed=11`);
    await t.inMission();
    await slowDown();
    const g = await t.until('ten seconds of battle', async () => { const now = await G(); return now.frames.steady ? now : null; }, { timeout: 120_000, every: 200 });
    t.check(g.frames.seen && g.quality === 'low', JSON.stringify(g.frames));
    for (let i = 0; i < 15; i++) {
      await sleep(1000);
      const now = await G();
      t.check(!now.alerts.some(about) && !now.frames.noticed, `a notice: ${now.alerts}`);
      t.check(now.frames.fps < 27, `frames were not slow: ${JSON.stringify(now.frames)}`);
    }
  });

  // ── the same chip in another browser, with frames that the page is told are fine
  await t.page.context().close();
  await t.browser({ scripts: [pretendDevice(UHD_770, CHROME_ON_WINDOWS), framesEvery(20)] });
  await t.step('with frames that are fine, the first battle still says that the game chose Low, and why', async () => {
    await t.goto(`${srv.url}/?mission=c1m1&nointro=1&seed=11`);
    await t.inMission();
    const text = `The game is on Low because ${BUILT_IN}`;
    const g = await t.until('the notice', async () => { const now = await G(); return now.alerts.some(about) ? now : null; }, { timeout: 180_000, every: 200 });
    t.check(g.alerts.includes(text), `it said: ${g.alerts.filter(about)}`);
    t.check(g.frames.steady && g.frames.fps > 45 && g.quality === 'low', `it came with ${JSON.stringify(g.frames)} on ${g.quality}`);
    await t.sees(/the game is on low because/i, { root: t.view.locator('.ev-h-alerts') });
    return `at ${g.frames.fps.toFixed(0)} frames a second, as the page was told`;
  });
  await t.step('the device is told to nobody', async () => {
    const words = [real.device.name, 'UHD Graphics', 'Intel', 'ANGLE', 'performance report', 'graphics-noted'];
    const told = t.requests.filter((r) => words.some((w) => decodeURIComponent(r.url).includes(w) || (r.body ?? '').includes(w)));
    t.check(!told.length, `sent with ${told.map((r) => `${r.method} ${r.url}`).slice(0, 5)}`);
    const api = t.requests.filter((r) => r.url.includes('/api/'));
    t.check(api.some((r) => r.method === 'PUT' && r.url.endsWith('/api/store/settings')), 'no save of the settings was seen, so nothing was checked');
    return `${api.length} requests to the game server`;
  });
}

// ═════════════════════════════════════════════════════════════ a battle saved and left
/** "Save and leave" in the pause menu, the battle in the store, "Resume" on the title and on the screen of its kind. */
async function saved(t) {
  const srv = await t.server();
  await t.browser();
  const now = () => t.sim((s) => ({ flux: Math.round(s.state.flux), towers: s.state.towers.map((w) => `${w.kind}@${w.cx},${w.cz}:${w.level}`).sort().join(' '), cores: { ...s.state.coreCounts }, wave: s.state.wave.index, time: +s.state.time.toFixed(2), kills: s.state.stats.kills }));
  const stored = async (key) => { const r = await fetch(`${srv.url}/api/store/${key}`); return r.status === 200 ? (await r.json()).value : null; };
  const strip = () => t.view.locator('[data-saved]');
  // Without unlock=all: with it nothing is kept on the server, and this is about what is kept.
  const toTitle = async () => { await t.goto(`${srv.url}/?seed=5`); await t.page.mouse.click(960, 540); await t.onScreen('title'); await sleep(800); };
  let kept = null;
  let mission = '';
  await t.step('a skirmish, three waves in', async () => {
    await toTitle();
    t.check(!(await strip().count()), 'a battle is offered before one was saved');
    await t.press(/Skirmish/, t.view.getByRole('navigation'));
    await t.onScreen('skirmish');
    await sleep(600);
    await t.press('Roll a seed');
    await t.press(/^Launch/);
    await t.inMission();
    await t.key(']'); await t.key(']');
    await t.bot();
    await t.until('wave 3 to be under way', async () => { const s = await now(); return s.wave >= 2 && s.kills > 5; }, { timeout: 240_000, every: 400 });
    await t.bot(false);
    mission = (await t.hud()).missionName;
    return mission;
  }, { must: true });
  await t.step('Save and leave: the battle waits on the title, and nothing was recorded', async () => {
    await t.key('Escape');
    if (!(await t.page.evaluate(() => window.__app.state.pauseMenu.peek()))) await t.key('Escape');
    kept = await now();
    await t.page.getByRole('button', { name: 'Save and leave' }).click();
    await t.onScreen('title');
    await strip().waitFor({ state: 'visible' });
    const text = await strip().innerText();
    t.check(/a battle is waiting/i.test(text) && text.toLowerCase().includes(mission.toLowerCase()), `the title says: ${text}`);
    t.check(new RegExp(`wave ${kept.wave + 1} of \\d+`).test(text) && text.includes(`${kept.cores.total - kept.cores.lost} of ${kept.cores.total} Embers`) && /saved today, \d\d:\d\d/.test(text), `the title says: ${text}`);
    const doc = await stored('savedBattle');
    t.check(doc?.format === 1 && doc.launch?.mission?.name === mission && doc.snap?.state?.towers?.length === kept.towers.split(' ').length, `the store does not hold the battle: ${doc ? `format ${doc.format}, ${doc.launch?.mission?.name} (the HUD says ${mission}), ${doc.snap?.state?.towers?.length} towers of ${kept.towers.split(' ').length}` : 'nothing under savedBattle'}`);
    const profile = await stored('profile');
    t.check(!(profile?.skirmishHistory ?? []).length && !(profile?.stats?.kills > 0), `a battle that was only left is in the profile: ${JSON.stringify(profile?.stats)}`);
    return `${text.replace(/\s+/g, ' ').slice(0, 150)}; ${Math.round(JSON.stringify(doc).length / 1024)} kB in the store`;
  }, { must: true });
  await t.step('it outlives the page: offered on the title and on the Skirmish screen, not on the Campaign screen', async () => {
    await toTitle();
    await strip().waitFor({ state: 'visible' });
    await t.press(/Campaign/, t.view.getByRole('navigation'));
    await t.onScreen('campaign');
    await sleep(500);
    t.check(!(await strip().count()), 'the Campaign screen offers a skirmish');
    await t.key('Escape');
    await t.onScreen('title');
    await t.press(/Skirmish/, t.view.getByRole('navigation'));
    await t.onScreen('skirmish');
    await strip().waitFor({ state: 'visible' });
  });
  await t.step('Resume: the same battle, paused, and the save is in play again', async () => {
    await t.press('Resume', strip());
    await t.inMission();
    await sleep(1500);
    const back = await now();
    t.check(JSON.stringify(back) === JSON.stringify(kept), `it came back as ${JSON.stringify(back)}, it was ${JSON.stringify(kept)}`);
    const h = await t.hud();
    t.check(h.paused && h.missionName === mission, `paused ${h.paused}, mission ${h.missionName}`);
    await sleep(1200);
    t.check((await now()).time === kept.time, 'it runs although it should wait for the Warden');
    t.check((await stored('savedBattle')) === null, 'the save is still in the store while the battle is being played');
    await t.key(' ');
    await t.until('the battle to run again', async () => (await now()).time > kept.time + 1, { timeout: 20_000 });
  }, { must: true });
  await t.step('saved a second time, then discarded from the title', async () => {
    await t.key('Escape');
    if (!(await t.page.evaluate(() => window.__app.state.pauseMenu.peek()))) await t.key('Escape');
    await t.page.getByRole('button', { name: 'Save and leave' }).click();
    await t.onScreen('title');
    await strip().waitFor({ state: 'visible' });
    await t.press('Discard', strip());
    await t.press('Discard it', strip());
    await sleep(600);
    t.check(!(await strip().count()), 'it is still offered');
    t.check((await stored('savedBattle')) === null, 'it is still in the store');
  });
  await t.step('a save of another version is refused in plain words and can only be discarded', async () => {
    await fetch(`${srv.url}/api/store/savedBattle`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: { format: 0, at: new Date().toISOString(), launch: { mission: { name: 'Old Hearth' }, mode: 'skirmish', difficulty: 'warden' }, snap: {} } }) });
    await toTitle();
    await strip().waitFor({ state: 'visible' });
    const text = await strip().innerText();
    t.check(/old hearth/i.test(text) && text.includes('saved by another version of the game'), `the title says: ${text}`);
    t.check(!(await strip().getByRole('button', { name: 'Resume' }).count()), 'it offers to resume it');
    await t.press('Discard', strip());
    await t.press('Discard it', strip());
    await sleep(600);
    t.check((await stored('savedBattle')) === null && !(await strip().count()), 'it is still there');
    return text.replace(/\s+/g, ' ').slice(0, 120);
  });
}

// ═════════════════════════════════════════════════════════════ the crew learns from its battles
/** The example crew (docs/CREW.md) and the language model of this computer: lessons written after a battle, shown, and brought along. */
async function lessons(t) {
  const file = path.join(ROOT, 'config', 'crew.example.json');
  const seats = JSON.parse(readFileSync(file, 'utf8'));
  const names = Object.fromEntries(Object.entries(seats.seats).map(([seat, key]) => [seat, seats.members[key].name]));
  const srv = await t.server({ llm: true, crew: file });
  await t.browser();
  const stored = async (key) => { const r = await fetch(`${srv.url}/api/store/${key}`); return r.status === 200 ? (await r.json()).value : null; };
  const skirmish = async () => {
    await t.press(/Skirmish/, t.view.getByRole('navigation'));
    await t.onScreen('skirmish');
    await sleep(600);
    await t.press('Roll a seed');
    await t.press(/^Launch/);
    await t.inMission();
  };
  let doc = null;
  await t.step('a skirmish with the crew that goes badly: nothing is built, Embers are carried off, the Warden ends it or the Hearth falls', async () => {
    await t.goto(`${srv.url}/?seed=3`);
    await t.page.mouse.click(960, 540);
    await t.onScreen('title');
    await skirmish();
    await t.key(']'); await t.key(']');
    // A battle that lost nothing teaches one thing at most, or nothing: for a lesson from each of them, this one has to cost Embers.
    const end = await t.until('Embers to be lost and a wave to be over', async () => {
      const x = await t.sim((s) => ({ outcome: s.state.outcome, lost: s.state.stats.coresLost, cleared: s.summary().wavesCleared }));
      return x.outcome !== 'playing' || (x.lost >= 2 && x.cleared >= 1) ? x : null;
    }, { timeout: 300_000, every: 500 });
    if (end.outcome === 'playing') await t.abandon();
    else { await t.onScreen('debrief', 60_000); await t.press(/Menu/); await t.onScreen('title'); }
    return `${Object.values(names).join(', ')} at the table; ${end.lost} Embers lost, ${end.outcome === 'playing' ? 'ended by the Warden' : 'the Hearth fell'}`;
  }, { must: true });
  await t.step('each member writes a lesson or two as herself, on the model of her seat', async () => {
    doc = await t.until('the lessons to be in the store', async () => { const d = await stored('crewLessons2'); return d && Object.keys(d).length >= 4 ? d : null; }, { timeout: 240_000, every: 1500 });
    const asked = t.requests.filter((r) => r.url.endsWith('/api/chat')).map((r) => JSON.parse(r.body ?? '{}')).filter((b) => b.tag === 'lessons');
    t.check(asked.length === 4 && asked.map((b) => b.as).join() === 'advisor,advisor,atlas,director', `asked ${asked.map((b) => b.as).join()}`);
    for (const [seat, name] of Object.entries(names)) {
      const m = doc[name.toLowerCase()];
      const side = seat === 'cantor' ? 'chorus' : 'hearth';
      t.check(m?.name === name && m[side].length >= 1 && m[side].length <= 2 && !m[side === 'chorus' ? 'hearth' : 'chorus'].length, `${name}: ${JSON.stringify(m)}`);
      for (const l of m[side]) t.check(l.text.length <= 221 && !/[\[\]{}<>*]/.test(l.text) && l.text.split(' ').length >= 4, `${name} wrote: ${l.text}`);
    }
    return Object.entries(names).map(([seat, name]) => `${name}: ${doc[name.toLowerCase()][seat === 'cantor' ? 'chorus' : 'hearth'][0].text}`).join(' | ');
  }, { skip: needsModel(srv) });
  await t.step('Settings shows what they have learned', async () => {
    await t.press(/Settings/, t.view.getByRole('navigation'));
    await t.onScreen('settings');
    const shown = t.view.locator('[data-crew-learned]');
    await shown.scrollIntoViewIfNeeded();
    const text = await shown.innerText();
    for (const [seat, name] of Object.entries(names)) t.check(text.includes(name) && text.includes(doc[name.toLowerCase()][seat === 'cantor' ? 'chorus' : 'hearth'][0].text), `Settings does not show ${name}'s: ${text.slice(0, 300)}`);
    t.check(text.includes('In the chair opposite:'), 'the lesson from the enemy\'s seat is not marked as such');
    await t.key('Escape');
    await t.onScreen('title');
  }, { skip: needsModel(srv) });
  await t.step('the next battle has them at the table: the model is given her own words after who she is', async () => {
    const before = t.requests.length;
    await skirmish();
    await t.bot();
    const lead = doc[names.vesta.toLowerCase()].hearth[0].text;
    await t.until('a request that carries the lead\'s lesson', async () => t.requests.slice(before).filter((r) => r.url.endsWith('/api/chat')).map((r) => JSON.parse(r.body ?? '{}'))
      .some((b) => b.tag !== 'lessons' && b.messages[0].content.includes(`What ${names.vesta} wrote down after earlier battles`) && b.messages[0].content.includes(lead)), { timeout: 180_000, every: 1000 });
    await t.bot(false);
    await t.abandon();
  }, { skip: needsModel(srv) });
}

export const JOURNEYS = {
  'first-run': { about: 'boot, title, map, briefing, launch, first words', run: firstRun },
  impatient: { about: 'clicks through everything before it has loaded', run: impatient },
  'by-hand': { about: 'every control in c1m1, then victory, debrief and the next mission', run: byHand },
  defeat: { about: 'lose everything, try again, abandon', run: defeat },
  rewind: { about: 'lose a core, rewind to the checkpoint', run: rewind },
  tech: { about: 'research, see it on the build card, reload', run: tech },
  skirmish: { about: 'three maps, biomes and sets of mutators, one drawn by ATLAS', run: skirmish, model: true },
  arsenal: { about: 'all eleven towers, walls, and the three abilities', run: arsenal },
  endless: { about: 'an endless run at 8× past wave 24, with frame times', run: endless },
  expansions: { about: 'a campaign written by the live model; the desk without one', run: expansions, model: true },
  vesta: { about: 'questions, orders and push to talk, with and without a mind', run: vesta, model: true },
  crew: { about: "a crew of the player's own in a skirmish: their names, an order by name, their voices; the campaign keeps its cast; the crew plays by the setting", run: crew },
  saved: { about: 'save and leave from the pause menu, resume from the title after a reload, discard, a save of another version', run: saved },
  lessons: { about: 'the example crew learns from a battle: a lesson or two from each member by the live model, shown in Settings, brought to the next battle', run: lessons, model: true },
  settings: { about: 'every option acts and survives a reload', run: settings },
  services: { about: 'a fresh clone, a made-up key, a stand-in provider: choose, test, save, switch off', run: services },
  resilience: { about: 'window sizes, hidden tab, server gone, graphics context lost', run: resilience },
  graphics: { about: 'the graphics device by name, the performance report, built-in graphics: Low, one notice that stays on the screen, advice, no notice once Settings was seen', run: graphics },
  'all-missions': { about: 'all 13 missions to their end, then the ending', run: allMissions },
};
