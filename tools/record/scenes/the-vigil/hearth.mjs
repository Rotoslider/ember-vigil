/**
 * Hearth One ("First Light"): A empty at first light, G nobody defending, W the gate, P two towers, B four Sentries on the exit road.
 * Z the cage from close by: Z5 to Z8, A5 the whole cage, G5 the same cage with two cores left, N1 the road seen through the gate.
 *   --set only=A+L+A2+G+G4+G5+W+N1+P+B+Z
 */
import { aperture, at, calm, clock, drowsy, glide, mission, roll, steady, stop, unbeat, until, wanted } from './common.mjs';
export const options = { name: 'hearth', size: '3840x2160', maxMinutes: 20 };

/** The cage at arm's length, between two of its pillars: G5 with most of its cores gone, A5 with all of them. */
const CAGE = { at: at(44, 3, 52), distance: 8.4, pitch: 16 };

export default async function (s) {
  if (wanted(s, 'A')) {
    await mission(s, 'c1m1');
    await steady(s);
    // past the lamp post, with the gate over the shoulder of the cage
    const a1 = [{ at: at(44, 3, 52), distance: 22, pitch: 24, yaw: 68 }, { yaw: 108 }, 13];
    await until(s, 3); await glide(s, ...a1);
    await roll(s, 'A1'); await until(s, 15.9); await stop(s);
    await glide(s, { at: at(48, 0, 32), distance: 150, pitch: 85, yaw: 0 }, { yaw: 13 }, 7);
    await s.wait(0.3);
    await glide(s, { at: at(48, 0, 32), distance: 150, pitch: 85, yaw: 0 }, { yaw: 13 }, 7);
    await roll(s, 'A4'); await s.wait(6.6); await stop(s);
  }
  if (wanted(s, 'L')) {
    // nobody about: the station from the side, and the lamps along the empty road
    await mission(s, 'c1m1');
    await until(s, 2.8);
    const a = { at: at(40, 0, 36), distance: 72, pitch: 24, yaw: 24 };
    await glide(s, a, { at: at(48, 0, 34), distance: 66, yaw: 33 }, 7);
    await roll(s, 'A6'); await s.wait(6.6); await stop(s);
    const b = { at: at(73, 1.6, 50), distance: 12, pitch: 7, yaw: 100 };
    await s.camera.set(b); await s.wait(0.3);
    await glide(s, b, { at: at(67, 1.6, 50), yaw: 97 }, 3);
    await roll(s, 'L'); await s.wait(2.6); await stop(s);
  }
  if (wanted(s, 'A2')) {
    await mission(s, 'c1m1');
    await until(s, 2.8);
    const a = { at: at(44, 2.5, 52), distance: 15, pitch: 58, yaw: 30 };
    await s.eval((a) => window.__cam.path([{ t: 0, ...a }, { t: 5.6, ...a, yaw: 51 }], { ease: 'linear' }), a);
    await roll(s, 'A2'); await s.wait(5.5); await stop(s);
    // starts where the first piece ended, and lifts off
    await s.eval((a) => window.__cam.path([{ t: 0, ...a, yaw: 51 }, { t: 9.3, ...a, distance: 120, pitch: 40, yaw: 30 }], { ease: 'smooth' }), a);
    await roll(s, 'A3'); await s.wait(10); await stop(s);
  }
  if (wanted(s, 'G')) {
    await mission(s, 'c1m1');
    await calm(s, 0.35);
    await steady(s, 0.15);
    await until(s, 28.8);
    await glide(s, { at: at(8, 1.8, 10), distance: 13, pitch: 9, yaw: 121 }, { yaw: 115 }, 3.6);
    await roll(s, 'G1'); await until(s, 32.4); await stop(s);
    await until(s, 54.4);
    const first = await s.sim((g) => g.state.enemies.slice().sort((a, b) => a.id - b.id)[0].id);
    // ahead of the first one as it comes, then from its other side as it climbs to the cage
    const on = { at: { enemy: first, up: 1.1 }, distance: 6, pitch: 14 };
    const by = (from, to, sec) => s.eval(([on, from, to, sec]) => window.__cam.path([{ t: 0, ...on, yaw: from }, { t: sec, ...on, yaw: to }], { ease: 'linear', lag: 0.12 }), [on, from, to, sec]);
    await by(60, 92, 2.9);
    await until(s, 55.2);
    await roll(s, 'G2'); await until(s, 57.85);
    // from above, so that the crates beside the road stay below them
    on.distance = 9; on.pitch = 38;
    await by(140, 152, 2.2); await until(s, 59.8);
    s.mark('cage');
    await glide(s, { at: at(44, 2.5, 52), distance: 16, pitch: 18, yaw: 150 }, { yaw: 132 }, 6.2);
    await until(s, 65.9); await stop(s);
    await calm(s, 0.3); // on top of the 0.35 above
    // two carriers are enough: each core that is lost is a thunderbolt and a red ring over half of the picture
    await until(s, 67);
    s.log(`    left on the road: ${JSON.stringify(await s.sim((g) => {
      const st = g.state, runs = st.enemies.filter((e) => e.carrying).sort((a, b) => b.x - a.x);
      for (const e of st.enemies.slice()) if (e !== runs[0] && e !== runs[2]) {
        for (const c of st.cores) if (c.state === 'carried' && c.carrierId === e.id) { c.state = 'home'; c.carrierId = 0; }
        st.enemies.splice(st.enemies.indexOf(e), 1);
      }
      return runs.map((e) => [e.id, +e.x.toFixed(1), +e.z.toFixed(1)]);
    }))}`);
    await s.eval(() => window.__game.view.resync());
    await until(s, 67.9);
    await glide(s, { at: at(82, 1, 50), distance: 14.6, pitch: 16, yaw: 130 }, { distance: 13.6, yaw: 125 }, 8.4);
    await roll(s, 'G4'); await until(s, 76.2); await stop(s);
    s.log(`    cores ${JSON.stringify(await s.sim((g) => g.state.coreCounts))}`);
  }
  if (wanted(s, 'G5')) {
    // the next group is thinned to three before it arrives, so that two of the ten cores stay
    await mission(s, 'c1m1');
    await calm(s, 0.35);
    await steady(s, 0.15);
    await until(s, 95);
    await s.sim(() => { const es = window.__game.sim.state.enemies; while (es.length > 3) es.pop(); window.__game.view.resync(); });
    await s.fast(() => s.until(() => {
      const g = window.__game.sim.state, c = g.coreCounts;
      if (c.home <= 2) for (let i = g.enemies.length - 1; i >= 0; i--) if (!g.enemies[i].carrying) g.enemies.splice(i, 1);
      return c.home <= 2 && c.carried + c.loose === 0;
    }, { every: 1, timeout: 1e4 }));
    s.log(`    cores ${JSON.stringify(await s.sim((g) => [g.state.coreCounts, g.state.enemies.length]))} at ${await clock(s)}`);
    await aperture(s, 0.6);
    await s.wait(3);
    await glide(s, { ...CAGE, yaw: 106 }, { yaw: 133 }, 9.3);
    await roll(s, 'G5'); await s.wait(9.2); await stop(s);
  }
  if (wanted(s, 'W')) {
    await mission(s, 'c1m1');
    await until(s, 14.8);
    const a = { at: at(3.7, 1.5, 10), distance: 18, pitch: 4, yaw: 90 };
    await s.eval((a) => window.__cam.path([{ t: 0, ...a }, { t: 15.2, ...a, distance: 10 }], { ease: 'crane' }), a);
    await roll(s, 'W'); await until(s, 32.4); await stop(s);
  }
  if (wanted(s, 'N1')) {
    // what the visitors see: through the empty gate, down the empty road
    await mission(s, 'c1m1');
    await until(s, 19);
    const a = { at: at(16, 1.5, 10), distance: 26, pitch: 9, yaw: 270 };
    await s.camera.set(a); await s.wait(0.3);
    await glide(s, a, { distance: 24.4, yaw: 265 }, 5.2);
    await roll(s, 'W2'); await s.wait(5); await stop(s);
  }
  if (wanted(s, 'Z')) {
    await mission(s, 'c1m1');
    await until(s, 3);
    await drowsy(s, 0.35);
    await steady(s);
    s.log(`    Embers out of step: ${await unbeat(s)}`);
    const film = async (id, sec, keys, k) => { await aperture(s, k); await s.camera.set(keys[0]); await s.wait(0.6); await s.eval((keys) => window.__cam.path(keys, { ease: 'linear' }), keys); await s.record(id); await s.wait(sec); await s.cut(); };
    await film('A5', 3.9, [{ t: 0, ...CAGE, yaw: 133 }, { t: 4, ...CAGE, yaw: 145 }], 0.6);
    const in5 = { at: at(44, 3.2, 52), distance: 7.5, pitch: 18 };
    await film('Z5', 14.4, [{ t: 0, ...in5, yaw: 97 }, { t: 14.5, ...in5, yaw: 184 }], 0.5);
    const in6 = { at: at(44.58, 3.07, 49.83), distance: 1.4, pitch: 13 };
    await film('Z6', 7.5, [{ t: 0, ...in6, yaw: 208 }, { t: 7.6, ...in6, distance: 1.3, yaw: 238 }], 0.42);
    const in7 = { at: at(44, 3, 52), distance: 15, pitch: 17 };
    await film('Z7', 10, [{ t: 0, ...in7, yaw: 162 }, { t: 8.6, ...in7, distance: 4.5, yaw: 179 }, { t: 10.4, ...in7, distance: 4.3, yaw: 181 }], 0.5);
    // back out, and the aperture opens again on the way
    const in8 = { at: at(44, 3, 52), distance: 4.5, pitch: 16, yaw: 181 };
    await aperture(s, 0.5); await s.camera.set(in8); await s.wait(0.6);
    await s.eval((a) => window.__cam.path([{ t: 0, ...a }, { t: 8.2, ...a, distance: 21, pitch: 26, yaw: 196 }], { ease: 'crane' }), in8);
    await s.record('Z8'); await s.over(8.1, (k) => aperture(s, 0.5 + 0.5 * k * k * (3 - 2 * k))); await s.cut();
  }
  if (wanted(s, 'P')) {
    await mission(s, 'c1m1', { builds: [['sentry', 11, 1], ['scorch', 11, 3]] });
    await until(s, 4.6);
    await glide(s, { at: at(46, 1.5, 10), distance: 16, pitch: 22, yaw: 33 }, { yaw: 38 }, 2.8);
    await roll(s, 'P1'); await until(s, 7.1); await stop(s);
    await until(s, 34.8);
    await glide(s, { at: at(40, 1, 10), distance: 30, pitch: 22, yaw: 74 }, { distance: 28.5, yaw: 77 }, 3);
    await roll(s, 'P2'); await until(s, 37.6);
    await glide(s, { at: at(42, 1.5, 10), distance: 18.4, pitch: 20, yaw: 78 }, { distance: 17.4, yaw: 82 }, 4.2);
    await until(s, 41.6); await stop(s);
    await until(s, 76.2);
    await glide(s, { at: at(38, 1, 10), distance: 41, pitch: 34, yaw: 58 }, { distance: 38, yaw: 63 }, 5.2);
    await roll(s, 'P4'); await until(s, 81.3);
    await glide(s, { at: at(42, 1.5, 10), distance: 18, pitch: 20, yaw: 79 }, { yaw: 82 }, 3);
    await until(s, 84.2); await stop(s);
  }
  if (wanted(s, 'B')) {
    await mission(s, 'c1m1', { builds: [['sentry', 19, 11], ['sentry', 20, 11], ['sentry', 17, 13], ['sentry', 18, 13]] });
    await aperture(s, 0.55);
    await calm(s, 0.35);
    await steady(s, 0.4);
    await until(s, 63.8);
    // up the road, past the two Sentries on the left, clear of the lamp
    await glide(s, { at: at(63, 1.5, 50), distance: 16.5, pitch: 17, yaw: 92 }, { distance: 15.2, yaw: 86 }, 6.8);
    await roll(s, 'B'); await until(s, 70.48);
    await glide(s, { at: at(56.5, 1.6, 50.5), distance: 17, pitch: 13, yaw: 36 }, { at: at(55, 1.6, 50.5) }, 3.4);
    await until(s, 73.5);
    await glide(s, { at: at(52.5, 2, 51), distance: 17.5, pitch: 14, yaw: 44 }, { at: at(48.5, 2.2, 51.5), distance: 16, yaw: 52 }, 9.2);
    await until(s, 82.2); await stop(s);
    s.log(`    cores ${JSON.stringify(await s.sim((g) => g.state.coreCounts))} at ${await clock(s)}`);
  }
}
