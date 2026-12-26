/** The five postings before their first wave (C1 to C5), and Hearth Three at dusk after its last (D1 to D4).   --set only=C1+C2+C3+C4+C5+D */
import { at, clock, glide, mission, roll, stop, until, wanted } from './common.mjs';
export const options = { name: 'worlds', size: '3840x2160', maxMinutes: 30 };
const C = {
  C1: ['c1m2', 6.8, { at: at(26, 0, 36), distance: 95, pitch: 34, yaw: 0 }, { yaw: 19 }],
  C2: ['c2m1', 6.4, { at: at(50, 0, 34), distance: 95, pitch: 34, yaw: 0 }, { yaw: -17 }],
  C4: ['c4m1', 7.8, { at: at(76, 0, 44), distance: 80, pitch: 28, yaw: 0 }, { yaw: 20 }],
  C5: ['c5m1', 8.2, { at: at(60, 0, 50), distance: 130, pitch: 45, yaw: 0 }, { yaw: 20 }],
};
/** The same Hearth in the same place of the picture, on four worlds: N2 to N5, for "There are thirteen Hearths". */
const SAME = { N2: ['c2m1', 314], N3: ['c3m1', 134], N4: ['c4m1', 314], N5: ['c5m1', 310] };
export default async function (s) {
  for (const [id, [m, yaw]] of Object.entries(SAME)) {
    if (!wanted(s, 'N') && !wanted(s, id)) continue;
    await mission(s, m);
    await until(s, 2.8);
    const h = await s.eval(() => { const h = window.__game.world.anchors.hearth; return { x: h.x, y: h.y + 4, z: h.z }; });
    const a = { at: h, distance: 42, pitch: 15, yaw };
    await s.camera.set(a); await s.wait(0.3);
    await glide(s, a, { distance: 40, yaw: yaw + 7 }, 2);
    await roll(s, id); await s.wait(1.9); await stop(s);
  }
  for (const [id, [m, sec, a, b]] of Object.entries(C)) {
    if (!wanted(s, id)) continue;
    await mission(s, m);
    await until(s, 2.8);
    await glide(s, a, b, sec);
    await roll(s, id); await s.wait(sec - 0.1); await stop(s);
  }
  if (wanted(s, 'C3')) {
    await mission(s, 'c3m1');
    await until(s, 2.8);
    // the station holds the first words, then slides out below; from there on over open sand, never quite still.
    // turned so far left that the rock stack on the face of the cliff at the right (it hangs in the air) stays outside the picture
    const k = (t, z, distance, pitch, yaw) => ({ t, at: at(64, 0, z), distance, pitch, yaw });
    await s.eval((keys) => window.__cam.path(keys, { ease: 'linear' }), [k(0, 47, 97, 34, 16), k(3.4, 32, 93, 32, 20.5), k(8, -48, 82, 18, 22), k(17, -84, 78, 14.5, 24)]);
    await roll(s, 'C3'); await s.wait(16.5); await stop(s);
  }
  if (wanted(s, 'D')) {
    await mission(s, 'c1m3', { extra: '&autoplay=1&speed=8' });
    await s.fast(() => s.until(() => window.__game.sim.state.outcome !== 'playing', { timeout: 2000, every: 2 }));
    s.log(`    ${await s.sim((g) => JSON.stringify([g.state.outcome, g.state.time, g.state.coreCounts]))}`);
    await s.speed(1);
    await s.wait(12);
    const film = async (id, sec, a, b, ease) => { await glide(s, a, b, sec, ease); await s.wait(0.3); await glide(s, a, b, sec, ease); await s.record(id); await s.wait(sec - 0.1); await s.cut(); };
    await film('D1', 5.8, { at: at(26, 1, 42), distance: 34, pitch: 12, yaw: 90 }, { yaw: 82 });
    await film('D2', 8.2, { at: at(6, 1.5, 70), distance: 20, pitch: 8, yaw: 60 }, { distance: 14 });
    await film('D3', 7.8, { at: at(26, 1, 58), distance: 22, pitch: 9, yaw: 90 }, { at: at(44.5, 1, 58) });
    await film('D4', 8.6, { at: at(116, 2.5, 44), distance: 14, pitch: 18, yaw: 285 }, { yaw: 330 });
  }
}
