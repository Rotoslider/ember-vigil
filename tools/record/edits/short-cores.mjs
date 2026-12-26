/** The short about the rule. Draft: node tools/record/edit.mjs tools/record/edits/short-cores.mjs --draft */
const raw = 'videos/raw/short-cores', takes = process.env.EV_RAW ? [process.env.EV_RAW] : ['full4', 'full3', 'full2'];
export default {
  name: 'short-cores', title: 'EMBER VIGIL: they come for the cores', size: '1080x1920',
  clips: [
    { src: 'a', in: 0, out: 9 },
    { src: 'b', in: 0, out: 'grab+0.65' },
    { src: 'd', in: 0.1, out: 'home+0.4', gain: -5 },
    { src: 'flood', in: 0, out: 5.2 },
    { src: 'mk1', in: 0.4, out: 1.7 },
    { src: 'mk2', in: 0.8, out: 2.1 },
    { src: 'mk3', in: 0.4, out: 3.3 },
    { src: 'world-dunes', in: 2, out: 4.4 },
    { src: 'world-caldera', in: 0.3, out: 2.7 },
    // the strike itself is half a second of white: from the marked road a dissolve into the fire, so that the brightness does not jump
    { src: 'world-orbital', in: 1.85, out: 3.1, into: { sec: 0.4 } },
    { src: 'world-orbital', id: 'fire', in: 4.15, out: 5 },
    { src: 'boss-take', in: 'cores-1.6', out: 'cores+0.7' },
    { src: 'boss-take', id: 'boss-walk', in: 14.2, out: 16.5 },
    { src: 'boss-fall', in: 'fall-1.3', out: 'fall+3.2', into: { sec: 0.5 } },
    { src: 'e', in: 1, out: 5.6, gain: 0 },
  ],
  captions: [
    { kind: 'punch', at: 0.15, sec: 2.7, text: 'They come for the *cores*' },
    { kind: 'punch', at: 3.2, sec: 1.8, text: 'Kill the *carrier*' },
    { kind: 'punch', at: 'a:fall+0.6', sec: 3, text: 'The core drifts *home*' },
    { kind: 'punch', at: 'b+0.1', sec: 2.15, text: 'Unless another one *grabs it*' },
    { kind: 'punch', at: 'd+0.2', sec: 3, text: 'Ten out. Ten *home*.' },
    { kind: 'punch', at: 'flood+0.3', sec: 3.4, text: '*112* in one wave' },
    { kind: 'punch', at: 'mk1+0.1', sec: 1.15, y: 0.36, size: 1.25, text: 'Mk I' },
    { kind: 'punch', at: 'mk2+0.1', sec: 1.15, y: 0.36, size: 1.25, text: 'Mk II' },
    { kind: 'punch', at: 'mk3+0.1', sec: 2.4, y: 0.36, size: 1.25, text: 'Mk *III*' },
    { kind: 'punch', at: 'world-dunes+0.3', sec: 4.2, text: 'Five *biomes*' },
    // low, and gone before the walk: nothing lies over its bar, its body or the three cores
    { kind: 'punch', at: 'boss-take+0.05', sec: 2.2, y: 0.71, text: 'The boss takes *three*' },
    { kind: 'title', at: 'e+0.3', sec: 4.6, size: 1.5, logo: 24, kicker: 'Free and open source', sub: 'Link in the description' },
  ],
  narration: { script: 'short-cores', lines: [{ id: 'sc-01', at: 0.2 }, { id: 'sc-02', at: 'a:fall+0.5', turns: [3.57] }, { id: 'sc-03', at: 'mk3+0.05' }] },
  music: [
    { src: 'music-combat', at: 0, until: 'boss-fall:fall+0.1', gain: -8, fadeIn: 0.05, fadeOut: 0.25 },
    { src: 'music-combat', from: 23, at: 'boss-fall:fall+1.2', until: 'end', gain: -5, fadeIn: 1, fadeOut: 1.6 },
  ],
  duck: { music: 9, game: 8 },
  loudness: -14, peak: -2.8, crf: 17, fadeOut: 0.5,
  clipsIn: [...takes, 'full'].map((d) => `${raw}/${d}`), outIn: process.env.EV_OUT ?? 'videos/final',
};
