/** The end card: the title screen on a 64:27 window, of which the edit uses the left 16:9.   Film at --size 5120x2160 */
export const options = { name: 'wide', size: '5120x2160', ai: 'none', maxMinutes: 5 };
export default async function (s) {
  await s.open('/?save=0&screen=title&nointro=1');
  await s.ready();
  await s.screen('title');
  await s.settings({ volumeMusic: 0, volumeVoice: 0 });
  s.showPointer(false);
  await s.wait(Number(s.set.after ?? 5));
  await s.record('T2'); await s.wait(15); await s.cut();
}
