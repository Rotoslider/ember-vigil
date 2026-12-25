/**
 * A music bed for the edit: the game's own music without anything else, small picture, fast to record.
 *   --set state=menu|briefing|build|combat|crisis|boss|victory   --set biome=verdant   --set intensity=0.5   --set sec=90
 */
export const options = { name: 'music', size: '640x360', ai: 'none', maxMinutes: 15 };

export default async function (s) {
  const { state = 'menu', biome = 'verdant', intensity = 0.5, sec = 90 } = s.set;
  await s.open('/?save=0&screen=title&vista=none');
  await s.ready();
  await s.settings({ volumeSfx: 0, volumeVoice: 0, volumeMusic: 1, volumeMaster: 0.8 });
  await s.eval(([state, biome, k]) => { const { music } = window.__app.services.audio; music.setBiome(biome); music.setState(state); music.setIntensity(k); }, [state, biome, Number(intensity)]);
  await s.wait(state === 'menu' ? 1 : 4);
  await s.record(`music-${state}`);
  await s.wait(Number(sec));
  await s.cut();
}
