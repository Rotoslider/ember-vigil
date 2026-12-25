/** The test reel: every tool once. Clips from scenes boot, battle, flight, vertical and music, recorded with --out videos/test/raw. */
export default {
  name: 'reel',
  title: 'Ember Vigil test reel',
  size: '2560x1440',
  clipsIn: 'videos/test/raw',
  outIn: 'videos/test',
  clips: [
    { id: 'card', card: 'title', logo: 44, sub: 'Test reel', sec: 3.2, cut: true, into: { sec: 0.6 } },
    { src: 'boot', in: 'title-0.6', out: 'title+4', into: { sec: 0.5 }, gain: -2 },
    { src: 'battle', in: 'first tower-0.4', out: 'second tower+0.2', layers: [{ src: 'vertical', in: 1, from: 0.8, to: 3.2, box: [0.76, 0.3, 0.16, 0.5] }] },
    { src: 'battle', id: 'fight', in: 'fight+4', out: 'fight+9', into: { sec: 0.6 } },
    { src: 'flight', into: { sec: 0.6 } },
    { src: 'vertical', fit: 'blur', in: 0, out: 5 },
  ],
  captions: [
    { kind: 'lower', at: 'battle+0.3', sec: 3, kicker: 'Mission 1', title: 'First Light', y: 0.42 },
    { kind: 'caption', at: 'line:vigil+0', sec: 7, who: 'vesta', text: 'This is Hearth Nine. Ten Ember cores, one Warden, and a road that leads straight to them.' },
  ],
  narration: { script: 'reel', lines: [{ id: 'vigil', at: 'flight+1.2' }] },
  music: [{ src: 'music-combat', at: 0, until: 'end', gain: -9, fadeIn: 0.6, fadeOut: 2 }],
  duck: { music: 13, game: 10 },
  fadeOut: 0.8,
};
