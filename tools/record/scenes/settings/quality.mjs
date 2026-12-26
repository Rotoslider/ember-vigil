/** C04, C05, C06: the same slow turn round the Hearth at every quality level, and a close view at three resolutions. --set only=low+medium+… */
export const options = { name: 'quality', size: '2560x1440', ai: 'none', maxMinutes: 3 };
const ORBIT = { at: 'hearth', distance: 30, pitch: 20, fov: 40 }, yaw = (t) => -26 + (40 * t) / 26;
const CLOSE = { at: 'hearth', distance: 16, pitch: 14, fov: 40 };
/** Close to the ground: metres out from the Hearth, yaw, distance, pitch, height of the point looked at. */
const GROUND = { a: [16, -10, 14, 12, 0], b: [18, 20, 12, 18, -2], c: [14, -30, 18, 8, 1], d: [20, 10, 10, 25, -3] };
export default async function (s) {
  const only = (s.set.only ?? 'low+medium+high+ultra+later+rs050+rs100+rs200').split('+');
  const load = async (patch) => {
    await s.open('/?nointro=1&screen=title&vista=none'); await s.ready(); await s.settings({ holdFrameRate: true, resolutionScale: 1, ...patch }); await s.wait(1);
    await s.open('/?nointro=1&mission=c1m1&seed=3'); await s.ready(); await s.screen('mission');
    await s.wait(5); await s.pause(true); await s.hud(false, 0); s.showPointer(false);
    const q = await s.eval(() => window.__app.services.engine.quality);
    if (q !== patch.quality) throw new Error(`the level is ${q}, not ${patch.quality}`);
  };
  const turn = async (name, from, to) => {
    await s.camera.set({ ...ORBIT, yaw: yaw(from) }); await s.wait(0.5); await s.record(name);
    await s.camera.path([{ t: 0, ...ORBIT, yaw: yaw(from) }, { t: to - from, yaw: yaw(to) }], { ease: 'linear' }); await s.cut();
  };
  const short = s.set.short ? 1 : 0;
  const span = { low: [0, 18.6], medium: [10, 14.2], high: [12.4, 16.2], ultra: [0, 26] };
  for (const q of ['low', 'medium', 'high', 'ultra']) if (only.includes(q)) { await load({ quality: q }); await turn(`q-${q}`, span[q][0], short ? span[q][0] + 0.3 : span[q][1]); }
  if (only.includes('later')) {
    await load({ quality: 'low' });
    await s.settings({ quality: 'ultra' }); await s.until(() => window.__app.services.engine.quality === 'ultra'); await s.wait(2);
    await s.until(() => window.__app.services.engine.raf !== 0, { what: 'the picture to move again' }); await s.wait(3);
    await turn('q-later', 18.2, short ? 18.5 : 22.6);
  }
  if (only.includes('ground')) for (const q of ['low', 'ultra']) { // the opening: close to the ground, where the two levels differ most
    await load({ quality: q });
    const h = await s.eval(() => { const a = window.__game.world.anchors.hearth; return { x: a.x, y: a.y, z: a.z }; }); s.log(`  hearth ${JSON.stringify(h)}`);
    for (const v of (s.set.views ?? 'a').split('+')) {
      const [out, yaw, distance, pitch, up] = GROUND[v], a = (yaw * Math.PI) / 180, at = { x: h.x + out * Math.sin(a), y: up, z: h.z + out * Math.cos(a) };
      const k = { at, distance, pitch, fov: 42, yaw: yaw - 5 };
      await s.camera.set(k); await s.wait(0.5); await s.record(`ground-${v}-${q}`);
      await s.camera.path([{ t: 0, ...k }, { t: short ? 0.4 : 10, yaw: yaw + 7, distance: distance * 0.9 }], { ease: 'linear' }); await s.cut();
    }
  }
  for (const [n, v, sec] of [['rs050', 0.5, 6.4], ['rs100', 1, 6.4], ['rs200', 2, 10]]) if (only.includes(n)) {
    await load({ quality: 'ultra', resolutionScale: v });
    const y = (t) => -8 + 0.12 * t;
    await s.camera.set({ ...CLOSE, yaw: y(0) }); await s.wait(0.5); await s.record(n);
    const d = short ? 0.3 : sec;
    await s.camera.path([{ t: 0, ...CLOSE, yaw: y(0) }, { t: d, yaw: y(d) }], { ease: 'linear' }); await s.cut();
  }
}
