/** Stills to choose cameras by, second round. --set what=boss|dunes,seeds=4242+4243 */
import { bossAtTheCage, calmCores, calmLights } from './staging.mjs';
export const options = { name: 'sc-look2', size: '540x960', ai: 'none', maxMinutes: 40 };

export default async function (s) {
  const shots = async (label, cams) => {
    await s.pause(true);
    for (const [i, c] of cams.entries()) {
      await s.camera.set(c);
      await s.wait(0.1);
      await s.page.screenshot({ path: `videos/raw/short-cores/look/${label}-${i}.png`, clip: { x: 0, y: 0, width: s.W, height: s.H } });
    }
    s.log(`    ${label}`);
    await s.pause(false);
  };
  const round = (at, distance, pitch) => [0, 45, 90, 135, 180, 225, 270, 315].map((yaw) => ({ at, distance, pitch, yaw }));
  if (s.set.what === 'three') {
    const boss = await bossAtTheCage(s);
    await calmLights(s); await calmCores(s);
    const at = { enemy: 'cantor' };
    await s.until(boss.has(3), { every: 1, timeout: 60, what: 'three cores' });
    await s.wait(2); await boss.say('has three');
    for (const [name, wait] of [['E', 0], ['F', 4]]) {
      await s.wait(wait);
      const h = await s.sim((g) => g.state.enemies.find((e) => e.kind === 'cantor').heading * 57.3);
      for (const b of [1, 0.5, 0.2]) {
        await s.eval((k) => { window.__bloom = k; window.__game.view.ctx.engine.postfx.setBloom(1); }, b);
        await shots(`boss${name}${b}`, [[h, 24, 48], [h, 20, 62], [h + 180, 24, 48], [h + 180, 20, 62], [h + 60, 24, 45]].map(([yaw, distance, pitch]) => ({ at, yaw, distance, pitch })));
      }
    }
    return;
  }
  if (s.set.what === 'boss') {
    const boss = await bossAtTheCage(s);
    const at = { enemy: 'cantor' };
    await shots('bossA', round(at, 30, 28));
    await s.until(boss.has(3), { every: 1, timeout: 60, what: 'three cores' });
    await s.wait(1.5); await boss.say('has three'); await shots('bossB', round(at, 26, 34));
    await s.wait(4); await boss.say('walks'); await shots('bossC', round(at, 26, 34));
    await s.wait(5); await boss.say('walks on'); await shots('bossD', round(at, 24, 50));
    return;
  }
  for (const seed of String(s.set.seeds ?? '4242').split('+')) {
    await s.open(`/?save=0&unlock=all&nointro=1&skirmish=1&biome=dunes&size=medium&waves=15&diff=warden&seed=${seed}&autoplay=competent`);
    await s.ready();
    await s.hud(false, 0);
    await s.settings({ volumeVoice: 0, volumeMusic: 0, quality: 'ultra' });
    for (const wave of [9, 12]) {
      await s.fast(() => s.until((w) => { const { wave, enemies, towers } = window.__game.sim.state; return wave.index >= w - 1 && enemies.length >= 8 && towers.filter((t) => t.targetId).length >= 6; }, { arg: wave, timeout: 1500, every: 1, what: 'a fight' }));
      // the middle between the guns that fire and what they fire at
      const f = await s.sim((g) => { const on = g.state.towers.filter((t) => t.targetId), p = [...on, ...on.map((t) => g.state.enemies.find((e) => e.id === t.targetId)).filter(Boolean)]; return { x: p.reduce((a, b) => a + b.x, 0) / p.length, z: p.reduce((a, b) => a + b.z, 0) / p.length, t: g.state.time, on: on.map((t) => `${t.kind} ${t.cx},${t.cz}`), n: g.state.enemies.length }; });
      s.log(`    ${seed} wave ${wave}: ${JSON.stringify(f)}`);
      await shots(`dunes${seed}-${wave}`, round({ x: f.x, z: f.z }, 34, 38).filter((_, i) => i % 2 === 0));
    }
  }
}
