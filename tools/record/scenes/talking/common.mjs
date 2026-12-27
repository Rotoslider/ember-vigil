/**
 * What the scenes of the "talking" video share: the battles, typing to VESTA, holding V, waiting for her answer.
 * The microphone stand-in and the sentences spoken into it lie with the script (videos/scripts/talking-tools).
 */
import { micStandIn, say as hold } from '../../../../videos/scripts/talking-tools/say.scene.mjs';

export { micStandIn };
export const FIRST = '/?save=0&nointro=1&mission=c1m1&diff=warden&seed=11';
export const SKIRMISH = '/?save=0&unlock=all&nointro=1&skirmish=1&biome=dunes&size=small&waves=10&diff=warden&seed=21';

const lastId = (s) => s.eval(() => window.__app.state.hud.peek().comms.at(-1)?.id ?? 0);
export const silent = (s) => s.until(() => window.__app.state.hud.peek().speaking === null && !window.__app.state.hud.peek().advisorBusy, { every: 1, timeout: 60, what: 'silence' });

/** Intel that would confuse the lesson: a gate the map does not have by that name… */
export const GATE = /north|south|east|west/i;
/** …or an empty field, where towers stand in the picture. */
export const EMPTY = /north|south|east|west|no tower|nothing|first|place|yet|build (?:something|quickly|now)|will need a/i;
/** A fresh battle, off camera, until the crew have said their opening lines. `not`: intel that reads like this is asked for again in a new battle. */
export async function battle(s, url, { not, ...o } = {}) {
  for (let i = 1; ; i++) {
    await fresh(s, url, o);
    const said = await s.eval(() => window.__app.state.hud.peek().comms.find((c) => c.kind === 'intel')?.text ?? '');
    if (!not?.test(said)) return;
    if (i >= 7) throw new Error(`not this take: "${said}"`);
    s.log(`  another battle, the intel was: ${said}`);
  }
}
async function fresh(s, url, { voices = false, seen = true } = {}) {
  await s.open(url);
  await s.ready();
  await s.screen('mission');
  await s.settings({ volumeVoice: voices ? 1 : 0 });
  s.showPointer(false);
  await s.placePointer([0.52, 0.62]);
  if (seen) await s.until(() => window.__app.state.hud.peek().comms.some((c) => c.kind === 'intel'), { timeout: 60, what: 'the intel line' });
  await silent(s);
}
/** Towers through the sim, off camera, and wait until they stand. */
export async function stand(s, ...list) {
  for (const [kind, x, z] of list) await s.eval(([k, a, b]) => { window.__game.sim.build(k, a, b); }, [kind, x, z]);
  await s.until(() => window.__game.sim.state.towers.every((t) => t.state !== 'building' && t.state !== 'upgrading'), { timeout: 30, what: 'the towers' });
}
/** No wave walks in while somebody is typing (off camera, before a clip). */
export const holdWave = (s, sec = 90) => s.eval((n) => { const w = window.__game.sim.state.wave; if (!w.inProgress) w.countdown = n; }, sec);

/** Enter, the words, Enter. Marks `open<n>`, `send<n>`. */
export async function type(s, words, { n = '', before = 0.25, after = 0.4, perSecond = 15 } = {}) {
  const id = await lastId(s);
  s.mark(`open${n}`);
  await s.key('Enter');
  await s.wait(before);
  await s.type(words, { perSecond });
  await s.wait(after);
  s.mark(`send${n}`);
  await s.key('Enter');
  return id;
}
/** The answer: marks `text<n>`, and with `voice` also `voice<n>` and `said<n>`. */
export async function answer(s, id, { n = '', voice = false } = {}) {
  await s.until((i) => { const h = window.__app.state.hud.peek(); return !h.advisorBusy && h.comms.some((c) => c.id > i && (c.speaker === 'vesta' || c.speaker === 'rook')); }, { arg: id, every: 1, timeout: 30, what: 'an answer' });
  s.mark(`text${n}`);
  if (voice) {
    await s.until(() => window.__app.state.hud.peek().speaking !== null, { every: 1, timeout: 40, what: 'a voice' });
    s.mark(`voice${n}`);
    await silent(s);
    s.mark(`said${n}`);
  }
}
export const ask = async (s, words, o = {}) => { const id = await type(s, words, o); await answer(s, id, o); return id; };
export const say = hold;

/** Silence that lasts: nobody speaks for `sec` seconds, so that a remark that is still to come has been made before the clip. */
export async function calm(s, sec = 4) {
  for (let t = s.time; s.time - t < sec;) { if (await s.eval(() => window.__app.state.hud.peek().speaking !== null)) t = s.time + 1 / 60; await s.wait(0.1); }
}
/** Beside the clip: marks `talk<n>-<who>` and `hush<n>` where a voice of the game begins and ends, so that the edit can keep the narration off them. */
export function watch(s) {
  let on = true;
  const h = s.spawn(async () => {
    let was = null, n = 0;
    while (on) { const who = await s.eval(() => window.__app.state.hud.peek().speaking); if (who !== was) { if (was) s.mark(`hush${n}`); if (who) s.mark(`talk${++n}-${who}`); was = who; } await s.tick(); }
  });
  return async () => { on = false; await s.join(h); };
}
/** The last thing one of them said must read like this, or the take is of no use. */
export async function must(s, re, not) {
  const t = await s.eval(() => window.__app.state.hud.peek().comms.filter((c) => c.speaker === 'vesta' || c.speaker === 'rook').at(-1).text);
  if (!re.test(t) || not?.test(t)) throw new Error(`not this take: "${t}"`);
}

/** What was said, done and stands, for the log of the take. */
export async function report(s, name) {
  const r = await s.eval(() => {
    const g = window.__game.sim.state;
    return { comms: window.__app.state.hud.peek().comms.slice(-14).map((c) => `${c.kind}/${c.speaker ?? '-'}: ${c.text}`), flux: Math.floor(g.flux), wave: `${g.wave.index} ${g.wave.inProgress ? 'running' : 'waiting'}`, cores: g.coreCounts, towers: g.towers.map((t) => `${t.kind} Mk${t.level + 1} (${t.cx},${t.cz}) ${t.state} ${t.kills} kills ${Math.round(t.damage ?? 0)} dmg`) };
  });
  s.log(`  ${name}: ${JSON.stringify(r, null, 1)}`);
}
/** Film the clips asked for with --set clip=a+b (default: all), each named with --set take=2 as `a-2`. */
export async function film(s, clips) {
  const wanted = s.set.clip ? s.set.clip.split('+') : Object.keys(clips);
  for (const c of wanted) {
    if (!clips[c]) throw new Error(`no clip ${c}; there are ${Object.keys(clips).join(', ')}`);
    await clips[c](s, s.set.take ? `${c}-${s.set.take}` : c);
  }
}
