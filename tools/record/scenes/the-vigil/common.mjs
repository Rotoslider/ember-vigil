/** What the scenes of the-vigil share: the battlefield alone, a clock to film by, and moves of constant speed. */

/** A mission with nothing on top, no music and no voices (the video has its own). `builds`: [[kind, cx, cz], …], placed at mission clock 4.0. */
export async function mission(s, id, { extra = '', builds = [] } = {}) {
  await s.open(`/?save=0&unlock=all&mission=${id}&nointro=1&background=1&seed=7${extra}`);
  await s.ready();
  await s.settings({ volumeMusic: 0, volumeVoice: 0, volumeSfx: 0.8, volumeMaster: 0.8, aiVoices: false, showDamageNumbers: false, quality: 'ultra', resolutionScale: 1 });
  await s.hud(false, 0);
  s.showPointer(false);
  if (builds.length) {
    await until(s, 4);
    const ok = await s.eval((b) => b.map(([k, x, z]) => window.__game.sim.build(k, x, z)), builds);
    s.log(`    built ${JSON.stringify(ok)} at ${await clock(s)}`);
  }
}
/** The pages of the workshop (dev/zoo.html, dev/mission.html) know nothing of the recorder: give it the two names it asks for. */
export async function range(s, url) {
  await s.open(url);
  await s.until(() => window.__ready === true && window.__dev?.sim, { timeout: 900, what: 'the range' });
  await s.eval(() => {
    const d = window.__dev;
    window.__app ??= { services: { engine: d.engine, audio: d.audio } };
    window.__game ??= { sim: d.sim, world: d.world, view: d.view };
    d.engine.cameraRig.setBounds(-1e4, -1e4, 1e4, 1e4);
    d.audio.setVolumes?.({ master: 0.8, sfx: 0.8, music: 0, voice: 0 });
    void d.audio.resume?.();
  });
  await s.prepare();
}
let rolling = false;
export const stop = async (s) => { rolling = false; return s.cut(); };
export const clock = (s) => s.sim((g) => g.state.time);
/** To mission clock `t`: at 8x and coarse while it is far, then picture by picture. */
export async function until(s, t) {
  const now = await clock(s);
  if (t - now > 8 && !rolling) await s.fast(() => s.until((k) => window.__game.sim.state.time >= k, { arg: t - 2.5, every: 1, timeout: 1e4 }));
  await s.until((k) => window.__game.sim.state.time >= k, { arg: t, every: 1, timeout: 1e4 });
}
/** Film until stop(); the clock at the first picture goes into the sidecar as a mark called clock=…, so that the edit can cut by mission time. */
export async function roll(s, name) {
  await s.record(name);
  rolling = true;
  s.mark(`clock=${(await clock(s)).toFixed(3)}`);
}
/** From one framing to another at constant speed (or `ease`), beside the script. */
export const glide = (s, from, to, sec, ease = 'linear') => s.eval(([a, b, t, ease]) => window.__cam.path([{ t: 0, ...a }, { t, ...a, ...b }], { ease }), [from, to, sec, ease]);
export const at = (x, y, z) => ({ x, y, z });
/** Only the takes named with --set only=a+b, or all. */
export const wanted = (s, id) => !s.set.only || s.set.only.split('+').includes(id);
/** The aperture of the camera: close to the Embers the usual one (1) shows nothing but white. For close shots only; the light itself is the game's. */
export const aperture = (s, k) => s.eval((k) => { const e = window.__app.services.engine; e.toS.exposure = e.fromS.exposure = k; }, k);
/**
 * No strobing: the small bolts that lash at a carried core each throw a flash of light as strong as a real strike, three to four a second, over half
 * of a close picture (cores.ts calls them "a short bolt, no flash light"). Keeps the bolts, leaves out their flash. `danger`: how much of the red
 * surge over the whole picture stays when a core is lost.
 */
export const calm = (s, danger = 1) => s.eval((danger) => {
  const g = window.__game, v = window.__dev?.vfx ?? g.view.ctx.vfx, strike = v.lightning, lights = v.lights;
  if (!lights?.flash) throw new Error('no lights to calm');
  v.lightning = function (a, b, o) {
    if ((o?.width ?? 0.16) >= 0.05) return strike.call(this, a, b, o);
    const flash = lights.flash;
    lights.flash = () => {};
    try { strike.call(this, a, b, o); } finally { lights.flash = flash; }
  };
  const fx = window.__app.services.engine.postfx, set = fx.setDanger;
  if (danger < 1) fx.setDanger = function (k) { set.call(this, k * danger); };
}, danger);
/** The rings round the Embers turn at `k` of their pace: from close by their glints would flicker over half of the picture. */
export const drowsy = (s, k) => s.eval((k) => { const v = window.__game.view, frame = v.frame; v.frame = function (events, f) { return frame.call(this, events, { ...f, gameDt: f.gameDt * k }); }; }, k);
/**
 * Lights that burn without a tremble, for the length of a take: the lamp in every Ember and in the cage quivers three to five times a second, and there are more of
 * them than the graphics card may light at once, so that from close by half of the picture flickered. `flash`: how much of a single burst of light stays (0 to 1);
 * below 1 the deck lamps also do not stutter when a core goes.
 */
export const steady = (s, flash = 1) => s.eval((flash) => {
  const g = window.__game, v = window.__dev?.vfx ?? g.view.ctx.vfx, L = v.lights, fx = window.__app.services.engine.postfx;
  if (!L?.attach || !L.flicker) throw new Error('no lights to steady');
  L.flicker.fill(0);
  const attach = L.attach; L.attach = function (...a) { a[8] = 0; return attach.apply(this, a); };
  if (flash >= 1) return;
  const burst = L.flash, screen = fx.flash, pulse = fx.pulse;
  L.flash = function (...a) { a[6] *= flash; return burst.apply(this, a); };
  fx.flash = function (c, k, t) { return screen.call(this, c, k * flash, t); };
  fx.pulse = function (k) { return pulse.call(this, k * flash); };
  let shown = null;
  for (const w of new Set([g.world, g.view.ctx.world].filter(Boolean))) { const set = w.setPower; w.setPower = function (k) { shown = shown === null ? k : shown + (k - shown) * 0.03; return set.call(this, shown); }; }
}, flash);
/**
 * No beat: every Ember in the cage throws a star of rays twice a second, and all of them in the same picture, because their effects start together. From close by the
 * whole cage pulsed. Leaves out the star, and puts the rest (halo, glint, flames) out of step from Ember to Ember.
 */
export const unbeat = (s) => s.eval(() => {
  const g = window.__game, v = window.__dev?.vfx ?? g.view.ctx.vfx, fx = v.fx?.get('core_idle'), star = fx?.emitters.find((e) => e.def.p.sprite === 'star');
  if (!star || !v.inst) throw new Error('no beat to take out');
  star.rate = 0;
  let n = 0;
  for (const I of v.inst) if (I.active && I.fx === fx) { n++; for (let k = 0; k < fx.rate.length; k++) I.acc[k] = (n * 0.618 + k * 0.37) % 1; }
  if (!n) throw new Error('no Ember is burning yet');
  return n;
});
