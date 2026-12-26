/**
 * first-watch, the later mission: the last wave of "An Audience" (Glacier Line). The built-in player holds waves 1 to 15 off camera;
 * the boss wave is played by hand, with the comms panel hidden and the voices off (its lines belong to the story of chapter 2).
 *
 *   npm run record -- tools/record/scenes/first-watch/fw-later.mjs --no-build --out videos/raw/first-watch
 */
import path from 'node:path';
import { writeJson } from '../../lib/util.mjs';

export const options = { name: 'fw-later', size: '2560x1440', ai: 'voices', maxMinutes: 45 };

export default async function (s) {
  await s.open(`/?save=0&unlock=all&nointro=1&mission=c2m3&diff=warden&seed=${s.set.seed ?? 9}&autoplay=competent&background=1`);
  await s.ready();
  await s.eval(() => { const st = document.createElement('style'); st.textContent = '.ev-h-comms{visibility:hidden}'; document.head.append(st); });
  await s.settings({ volumeVoice: 0 });
  await s.fast(() => s.until(() => window.__game.sim.state.wave.index >= 15 && window.__game.sim.state.wave.inProgress, { every: 2, timeout: 900, what: 'wave 16' }));
  const about = () => s.sim((g) => ({ time: g.state.time, wave: g.state.wave.index, cores: g.state.coreCounts, flux: Math.round(g.state.flux), towers: g.state.towers.map((t) => `${t.kind}${t.level}`).sort().join(' ') }));
  s.log(`    ${JSON.stringify(await about())}`);
  await s.bot(false);
  await s.waitGame(4);
  await s.key('r');
  await s.wait(0.4);
  await s.key('r');
  await s.wait(1.5);
  s.log(`    after the rewind ${JSON.stringify(await about())} paused ${await s.eval(() => window.__app.state.hud.peek().paused)} abilities ${await s.eval(() => JSON.stringify(window.__app.state.hud.peek().abilities.map((a) => [a.kind, a.cooldown ?? a.ready])))}`);
  await s.camera.set({ at: 'hearth', distance: 112, pitch: 48, yaw: 0 });
  s.showPointer(true);
  await s.placePointer([0.62, 0.86]);
  await s.wait(0.5);
  await s.record('fw-later');
  if (await s.eval(() => window.__app.state.hud.peek().paused)) await s.key('Space');
  s.mark('wave16');
  const t0 = s.time;
  s.camera.orbit({ at: 'hearth', distance: 104, pitch: 48, speed: 3, blend: 2 });
  const events = [];
  let watching = true;
  const boss = () => s.sim((g) => { const e = g.state.enemies.find((k) => k.kind === 'cantor'); return e ? { x: e.x, y: e.y, z: e.z, hp: e.hp / e.maxHp, shield: e.shield, heading: e.heading, carrying: e.carrying, phase: e.phase, cell: [Math.floor(e.x / 4), Math.floor(e.z / 4)] } : null; });
  const watch = s.spawn(async () => {
    let was = null, seen = false;
    const note = (l) => { s.mark(l); events.push([l, Math.round((s.time - t0) * 10) / 10]); s.log(`    +${(s.time - t0).toFixed(1)}  ${l} ${JSON.stringify(b)}`); };
    let b = null;
    while (watching) {
      b = await boss();
      const c = await s.sim((g) => ({ ...g.state.coreCounts, outcome: g.state.outcome }));
      if (b && !seen) { seen = true; note('cantor'); }
      if (b && was) {
        if (b.shield <= 0 && was.shield > 0 && !events.some((e) => e[0] === `shield${b.phase}`)) note(`shield${b.phase}`);
        if (b.phase > was.phase) note(`phase${b.phase}`);
        if (b.carrying > was.carrying) note('cores');
      }
      if (!b && seen && was) note('fall');
      if (c.lost && !events.some((e) => e[0] === 'LOST')) note('LOST');
      if (c.outcome !== 'playing' && !events.some((e) => e[0] === 'outcome')) { note('outcome'); }
      was = b;
      await s.tick(); await s.tick();
    }
  });
  // the hand: Orbital Lance whenever the shield is down, upgrades as the bank allows
  const hand = s.spawn(async () => {
    let strikes = 0, rest = 0;
    while (watching) {
      for (let i = 0; i < 6; i++) await s.tick();
      const b = await boss();
      const ready = await s.eval(() => { const a = window.__app.state.hud.peek().abilities.find((k) => k.kind === 'orbital_lance'); return a && a.unlocked !== false && (a.cooldownLeft ?? a.cooldown ?? 0) <= 0; });
      if (b && b.shield <= 0 && b.phase < 3 && ready) {
        s.mark(`lance${++strikes}`);
        const ahead = (m, o) => ({ world: [o.x + Math.sin(o.heading) * m, o.y + 0.2, o.z + Math.cos(o.heading) * m] });
        await s.key('z');
        await s.move(ahead(5, b), { dur: 0.7 });
        const n = (await boss()) ?? b;
        await s.move(ahead(4, n), { dur: 0.12 });
        await s.down();
        await s.wait(0.08);
        await s.move(ahead(20, n), { dur: 0.55, arc: 0.01 });
        await s.wait(0.1);
        await s.up();
        await s.wait(0.5);
        s.log(`    strike at ${JSON.stringify(n)}`);
        await s.move([0.66, 0.86], { dur: 1.1 });
        continue;
      }
      if (b && s.time > rest) {
        rest = s.time + 5;
        const t = await s.sim((g) => { const f = g.state.flux; return f >= 370 ? g.state.towers.find((k) => k.kind === 'rail' && k.level === 0) ?? null : f >= 320 ? g.state.towers.find((k) => k.kind === 'arc' && k.level === 0) ?? null : null; });
        const p = t ? await s.eval((c) => { const q = window.__where({ cell: c, up: 1.2 }); return q && q.x > 0 && q.y > 0 && q.x < innerWidth && q.y < innerHeight && document.elementFromPoint(q.x, q.y) === document.getElementById('game') ? q : null; }, [t.cx, t.cz]) : null;
        if (p) { await s.click({ cell: [t.cx, t.cz], up: 1.2 }, { dur: 0.6 }); await s.wait(0.2); if (await s.eval(() => window.__app.state.hud.peek().selection !== null)) await s.key('u'); await s.wait(0.5); if (await s.eval(() => window.__app.state.hud.peek().selection !== null)) await s.key('Escape'); await s.move([0.66, 0.86], { dur: 0.8 }); }
      }
    }
  });
  await s.until(() => window.__game.sim.state.enemies.some((e) => e.kind === 'cantor'), { every: 1, timeout: 60, what: 'the Cantor' });
  await s.wait(6);
  s.camera.follow({ enemy: 'cantor' }, { distance: 46, pitch: 40, lag: 0.8, blend: 3.5 });
  // near the court: the cage and the Cantor in one picture
  await s.until(() => { const g = window.__game.sim.state, e = g.enemies.find((k) => k.kind === 'cantor'); return !e || (e.x < 58 && e.z < 74); }, { every: 2, timeout: 200, what: 'the Cantor at the court' });
  s.mark('court');
  await s.camera.to({ at: 'hearth', distance: 42, pitch: 40 }, 3);
  await s.until(() => (window.__game.sim.state.enemies.find((k) => k.kind === 'cantor')?.carrying ?? 9) > 0, { every: 1, timeout: 60, what: 'the cores taken' });
  await s.wait(6);
  s.camera.orbit({ at: { enemy: 'cantor' }, distance: 78, pitch: 46, speed: 4, blend: 3 });
  await s.until(() => ((e) => !e || e.hp / e.maxHp < 0.14)(window.__game.sim.state.enemies.find((k) => k.kind === 'cantor')), { every: 2, timeout: 300, what: 'the last stretch' });
  s.mark('last');
  s.camera.follow({ enemy: 'cantor' }, { distance: 34, pitch: 40, lag: 0.6, blend: 3 });
  await s.until(() => !window.__game.sim.state.enemies.some((k) => k.kind === 'cantor'), { every: 1, timeout: 200, what: 'the fall' });
  // the three cores it carried hang where it fell: the camera goes to them while the burst dies down
  await s.wait(0.9);
  const loose = await s.sim((g) => g.state.cores.findIndex((c) => c.state !== 'home'));
  s.camera.follow({ core: Math.max(0, loose) }, { distance: 20, pitch: 36, lag: 0.5, blend: 2.2 });
  await s.until(() => window.__app.state.screen.peek() !== 'mission', { every: 1, timeout: 7, what: 'the debrief' }).catch(() => undefined);
  watching = false;
  await s.join(watch, hand);
  s.log(`    ${JSON.stringify(await about())}`);
  const dir = path.dirname(s.stage.take.file);
  await s.cut();
  writeJson(path.join(dir, 'fw-later-log.json'), { events });
}
