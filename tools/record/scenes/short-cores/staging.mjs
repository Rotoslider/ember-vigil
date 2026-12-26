/** The two battles of short-cores on First Light, played by a hand inside the page that acts on the tick (the interface is off, nothing is seen of it). */

/** Four Sentries on the exit road and nothing else; waves 1 to 4. */
export async function openRule(s) {
  await s.open('/?save=0&nointro=1&mission=c1m1&diff=warden&seed=11');
  await s.ready();
  await s.hud(false, 0);
  s.showPointer(false);
  await s.settings({ volumeVoice: 0, volumeMusic: 0, quality: 'ultra' });
  // The staging hand: builds at its times, calls wave 1 at 20 s and the next three 8 s after the field is clear.
  await s.eval(() => {
    const { sim } = window.__game, st = sim.state, todo = [[6, 20, 11], [9, 19, 11], [12, 21, 13], [15, 18, 13]];
    let clear = 0;
    const hand = () => {
      if (todo.length && st.time >= todo[0][0]) { const [, x, z] = todo.shift(); if (!sim.build('sentry', x, z)) window.__problem = `no Sentry on ${x},${z}`; }
      const w = st.wave;
      if (w.inProgress) clear = 0; else clear ||= st.time;
      if (!w.inProgress && w.index < 3 && (w.index < 0 ? st.time >= 20 : st.time >= clear + 8)) sim.callNextWave();
      requestAnimationFrame(hand);
    };
    hand();
  });
}

/** The plan of the long video, by game seconds. */
const PLAN = [
  [6, 'build', 'sentry', 11, 3], [9.5, 'build', 'sentry', 9, 8], [13, 'build', 'sentry', 20, 11], [20, 'wave'], [43, 'wave'], [60, 'build', 'sentry', 21, 13],
  [64, 'wave'], [111, 'wave'], [161, 'wave'], [233, 'up', 9, 8], [236, 'up', 20, 11], [239, 'up', 21, 13], [251, 'build', 'scorch', 6, 7], [263, 'up', 6, 7],
  [326, 'wave'], [375, 'up', 6, 7], [380, 'up', 9, 8], [384, 'build', 'sentry', 12, 5], [390, 'wave'],
];

export async function openPlan(s) {
  await s.open('/?save=0&nointro=1&mission=c1m1&diff=warden&seed=11');
  await s.ready();
  await s.hud(false, 0);
  s.showPointer(false);
  await s.settings({ volumeVoice: 0, volumeMusic: 0, quality: 'ultra' });
  await s.eval((plan) => {
    const { sim } = window.__game;
    window.__said = [];
    const hand = () => {
      while (plan.length && sim.state.time >= plan[0][0]) {
        const [t, what, a, b, c] = plan.shift();
        const ok = what === 'build' ? sim.build(a, b, c) : what === 'up' ? sim.upgrade(sim.towerAt(a, b)) : sim.callNextWave();
        if (!ok) window.__said.push(`${t}: ${what} ${a ?? ''} ${b ?? ''} ${c ?? ''} was refused`);
      }
      requestAnimationFrame(hand);
    };
    hand();
  }, PLAN);
}

/**
 * The Cantor on the Glacier, played by the bot until it is `near` metres from the cage; then the bot stops and the towers round the cage and its way
 * out are sold. Nothing shoots at it from here on: the picture has its real colours instead of the hit flash, and no shields, beams or domes cover it.
 */
export async function bossAtTheCage(s) {
  await s.open(`/?save=0&unlock=all&nointro=1&mission=c2m3&diff=warden&seed=${s.set.seed ?? 9}&autoplay=competent`);
  await s.ready();
  await s.hud(false, 0);
  s.showPointer(false);
  await s.settings({ volumeVoice: 0, volumeMusic: 0, quality: 'ultra' });
  const say = async (what) => s.log(`    ${what}: ${JSON.stringify(await s.sim((g) => { const b = g.state.enemies.find((e) => e.kind === 'cantor'); return { t: +g.state.time.toFixed(1), cores: g.state.cores.map((c) => c.state[0]).join(''), enemies: g.state.enemies.length, towers: g.state.towers.length, boss: b && { hp: Math.round(b.hp), shield: Math.round(b.shield), cell: [+(b.x / 4).toFixed(1), +(b.z / 4).toFixed(1)], heading: Math.round(b.heading * 57.3), dist: Math.round(b.goalDist), carries: b.carrying } }; }))}`);
  await s.fast(() => s.until((d) => { const b = window.__game.sim.state.enemies.find((e) => e.kind === 'cantor'); return b && b.goalDist < d; }, { arg: Number(s.set.near ?? 24), every: 1, timeout: 2400, what: 'the Cantor near the cage' }));
  await s.bot(false);
  await s.eval(() => { const { sim } = window.__game; for (const t of [...sim.state.towers]) sim.sell(t.id); });
  await say('near the cage, the towers are gone');
  await s.wait(2.5);
  return { say, has: (n) => new Function(`return (window.__game.sim.state.enemies.find((e) => e.kind === "cantor")?.carrying ?? 0) >= ${n}`) };
}

/**
 * Softer flashes for a film that is watched on a phone in the dark: the short lights of shots, hits and bolts light the deck with `k` of their
 * strength, those of a carrier's crystals (which turn the whole deck pink twice a second) with an eighth, and the white-out of the lens with `k` too.
 * The effects themselves are drawn as they are.
 */
export const calmLights = (s, k = 1) => s.eval((k) => {
  const { vfx, engine } = window.__game.view.ctx, { lights } = vfx, bolt = vfx.lightning.bind(vfx), flash = lights.flash.bind(lights);
  let now = k;
  lights.flash = (x, y, z, r, g, b, strength, ...rest) => flash(x, y, z, r, g, b, strength * now, ...rest);
  vfx.lightning = (a, b, o) => { now = o?.color === '#ff4fc0' ? 0.12 : k; try { bolt(a, b, o); } finally { now = k; } };
  const { postfx } = engine, screen = postfx.flash.bind(postfx);
  postfx.flash = (c, strength, ...rest) => screen(c, strength * k, ...rest);
}, k);

/** Less glare from cores that are on the road, so that three on one back can be counted: their sparks and light at `idle` of their strength, the bloom of the lens at `bloom`. Call before they are taken. */
export const calmCores = (s, { idle = 0.25, bloom = 0.5 } = {}) => s.eval(({ idle, bloom }) => {
  const { vfx, engine } = window.__game.view.ctx, loop = vfx.loop.bind(vfx);
  vfx.loop = (id, ...a) => {
    const h = loop(id, ...a);
    if (id === 'core_idle' && h?.setIntensity) { const set = h.setIntensity.bind(h); h.setIntensity = (v) => set(v * idle); }
    return h;
  };
  window.__bloom = bloom;
  const { postfx } = engine, was = postfx.setBloom.bind(postfx);
  postfx.setBloom = (v) => was(v * window.__bloom);
  postfx.setBloom(1);
}, { idle, bloom });
