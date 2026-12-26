/**
 * first-watch: start-up and play. Clips from scenes/first-watch/ and videos/scripts/terminal/, all in videos/raw/first-watch.
 *   node tools/record/edit.mjs tools/record/edits/first-watch.mjs [--draft]        EV_CLIPS=folder: cut other takes
 */
import path from 'node:path';
import { readFileSync } from 'node:fs';

const clipsIn = process.env.EV_CLIPS ?? 'videos/raw/first-watch';
const json = (n) => JSON.parse(readFileSync(path.resolve(clipsIn, `${n}.json`), 'utf8'));
const marks = Object.fromEntries(['fw-menus', 'fw-mission', 'fw-tech', 'fw-later', 'fw-skirmish', 'fw-vigil'].map((n) => [n, json(n).marks]));
const [menus, play, tech, skir] = ['fw-menus', 'fw-mission', 'fw-tech', 'fw-skirmish'].map((n) => marks[n]);
/** Camera moves over a screen that stands still: keys at marks of the clip. */
const pan = (from, keys) => keys.map(([t, x, y, zoom]) => ({ t: Math.max(0, t - from), x, y, zoom }));

// VESTA announces the flood herself; ROOK's remark comes when she has finished
const said = json('fw-mission-log').voices;
const after = said.findIndex(([t, v]) => t > play.wave7 - 3 && v.startsWith('vesta'));
const flood = Math.max(play.wave7 + 1, (after >= 0 && said[after + 1] && said[after][0] < play.wave7 + 6 ? said[after + 1][0] : play.wave7) + 0.6);

/** When ROOK and ATLAS begin their lines of the debrief. */
const [rook, atlas] = ['rook line 1', 'atlas line 2'].map((v) => said.find((k) => k[1] === v)[0]);

const setIn = menus.settings + 0.45, debIn = play.debrief + 0.25, techIn = 0.15, skirIn = 0.3;
/** The end card, once the crew is quiet and the interface has gone (its mark is called `end`, which the edit reads as the end of a clip). */
const endCard = +(marks['fw-vigil'].end - marks['fw-vigil'].t0 + 1.8).toFixed(3);
const four = (at, end) => ({ kind: 'key', keys: ['4×'], label: 'speed', at: `play:${at}`, sec: play[end] - play[at] + 0.1, y: 0.17 });

export default {
  name: 'first-watch',
  title: 'EMBER VIGIL: from start-up to the first victory',
  size: '2560x1440',
  clipsIn, outIn: 'videos/final',
  clips: [
    { src: 'fw-mission', id: 'cold', in: 'lift-1', out: 'lift+8.1', fadeOut: 0.25 },
    { src: 'fw-mission', id: 'hang', in: 'lift+8.1', out: 'lift+9.9', mute: true, into: { sec: 0.4 } }, // silent: ATLAS would begin a sentence here
    { src: 'fw-terminal', id: 'term', in: 0.3, out: 7.5, into: { sec: 0.4 } },
    { src: 'fw-menus', id: 'boot', in: 0, out: setIn },
    { src: 'fw-menus', id: 'set', in: setIn, out: 'settings-out', crop: pan(setIn, [[setIn, 0.5, 0.5, 1], [setIn + 1.5, 0.316, 0.42, 1.6], [setIn + 5.6, 0.316, 0.42, 1.6], [setIn + 7.2, 0.5, 0.5, 1]]) },
    { src: 'fw-menus', id: 'camp', in: 'settings-out+0.05', out: 'skip' },
    { src: 'fw-menus', id: 'brief', in: 'line4-0.05', out: 'launch+0.3' },
    { src: 'fw-mission', id: 'play', in: 0, out: debIn },
    { src: 'fw-mission', id: 'deb', in: debIn, out: 'menu+0.75', into: { sec: 0.4 }, crop: pan(debIn, [
      // whole; the medal, the score and the hardware report, with the headline cleanly above the frame; close on "New in the stores" as ROOK signs out the Stasis emitter; whole for ATLAS
      [debIn, 0.5, 0.5, 1], [debIn + 5, 0.5, 0.5, 1], [debIn + 7, 0.35, 0.437, 1.5], [rook - 1.6, 0.35, 0.437, 1.5], [rook + 0.2, 0.4635, 0.7797, 2.27], [atlas - 1.4, 0.4635, 0.7797, 2.27], [atlas + 0.4, 0.5, 0.5, 1], [play.menu + 0.75, 0.5, 0.5, 1.025]]) },
    { src: 'fw-tech', id: 'tech', in: techIn, out: 'tech-out', into: { type: 'fadeblack', sec: 0.8 }, crop: pan(techIn, [
      [techIn, 0.5, 0.5, 1], [tech.prefab - 1.2, 0.5, 0.5, 1], [tech.prefab + 1.2, 0.26, 0.342, 2.04], [tech.researched - 2.1, 0.26, 0.342, 2.04], [tech.researched - 0.7, 0.5, 0.5, 1], [tech.researched + 0.9, 0.5, 0.5, 1], [tech['tech-out'], 0.5, 0.5, 1.025]]) },
    { src: 'fw-later', id: 'audience', in: 'wave16+1.6', out: 'wave16+10.4', into: { sec: 0.5 } },
    { src: 'fw-later', id: 'cantor', in: 'cantor+13.5', out: 'phase1+3.2', into: { sec: 0.4 } },
    { src: 'fw-later', id: 'cores', in: 'cores-7', out: 'cores+6.5', into: { sec: 0.4 } },
    { src: 'fw-later', id: 'long', in: 106, out: 129.2, speed: 4 },
    { src: 'fw-later', id: 'strike', in: 129.2, out: 136, into: { sec: 0.4 } },
    { src: 'fw-later', id: 'long2', in: 150, out: 174, speed: 4, into: { type: 'fadeblack', sec: 0.9 } },
    { src: 'fw-later', id: 'last', in: 'fall-7', out: 'fall+3.85', fadeOut: 0.7, into: { type: 'fadeblack', sec: 0.7 } },
    { src: 'fw-skirmish', id: 'skir', in: skirIn, out: 'launch+0.3', crop: pan(skirIn, [
      // first the world and the rules, then the rules and the mutators: always whole columns
      [skirIn, 0.5, 0.5, 1], [skir.skirmish + 0.6, 0.5, 0.5, 1], [skir.skirmish + 2.4, 0.3475, 0.59, 1.49], [skir.typed + 1, 0.3475, 0.59, 1.49], [skir.typed + 2.8, 0.694, 0.421, 1.634],
      [skir.mutators - 1.6, 0.694, 0.421, 1.634], [skir.mutators, 0.694, 0.545, 1.634], [skir.launch - 1.4, 0.694, 0.545, 1.634], [skir.launch - 0.2, 0.5, 0.5, 1]]) },
    { src: 'fw-skirmish', id: 'world', in: 't0', out: Math.min(skir.leave, (json('fw-skirmish-log').voices.filter(([, v]) => v !== '(quiet)')[1]?.[0] ?? 99) - 0.1), into: { sec: 0.5 } },
    { src: 'fw-vigil', id: 'daily', in: 'skirmish-0.25', out: 't0' },
    { src: 'fw-vigil', id: 'vigil', in: 't0', out: 'end+14.2' },
  ],
  captions: [
    { kind: 'lower', at: 'cold+5', sec: 3.6, kicker: 'Ember Vigil', title: 'From start-up to the first victory', y: 0.29 },
    { kind: 'caption', at: 'term+3.6', sec: 3.3, text: 'First time: npm install, then npm run build' },
    { kind: 'caption', at: 'set+7.1', sec: 3.7, text: 'There is a separate video about the settings', x: 0.46, y: 0.932 },
    { kind: 'caption', at: 'camp:skip-0.9', sec: 3.2, text: 'Space skips to the next line', x: 0.15, y: 0.85 },
    { kind: 'key', at: 'play:shift+0.4', sec: 4, keys: ['Shift'], label: 'keep placing' },
    four('fast1', 'slow1'), four('fast2', 'slow2'), four('fast3', 'slow3'),
    { kind: 'key', at: 'play:upgrade+0.8', sec: 4, keys: ['U'], label: 'upgrade', y: 0.17 },
    four('fast4', 'slow4'),
    { kind: 'caption', at: 'play:wave7+0.8', sec: 4.2, text: 'VESTA’s forecast is an estimate', y: 0.15 },
    { kind: 'lower', at: 'audience+1', sec: 6, kicker: 'Mission 6 of 13', title: 'An Audience', sub: 'Glacier Line', y: 0.6 },
    { kind: 'key', at: 'cantor:lance1', sec: 4, keys: ['Z'], label: 'Orbital Lance' },
    { kind: 'caption', at: 'cores:cores+0.6', sec: 5.6, text: 'It carries three cores. Each one slows it.', y: 0.7 },
    { kind: 'key', at: 'long', sec: 23.2 / 4, keys: ['4×'], label: 'speed', y: 0.17 },
    { kind: 'key', at: 'long2+0.2', sec: 24 / 4 - 1.1, keys: ['4×'], label: 'speed', y: 0.17 },
    { kind: 'caption', at: 'last+0.6', sec: 3.4, text: 'Half a minute later', x: 0.15, y: 0.8 },
    { kind: 'caption', at: 'skir:mutators-0.2', sec: 4, text: 'Generated maps · 14 mutators · endless mode', x: 0.245, y: 0.87 },
    { kind: 'title', at: `vigil+${endCard}`, sec: 12.4, logo: 44, kicker: 'Free and open source', sub: 'Link in the description' },
  ],
  narration: { script: 'first-watch', lines: [
    { id: 'fw-01', at: 'term+0.4' },
    { id: 'fw-02', at: 'set+1' },
    { id: 'fw-03', at: 'camp:campaign+0.7' },
    { id: 'fw-09', at: `play+${flood.toFixed(3)}` },
    { id: 'fw-04', at: 'tech:tech+0.5' },
    { id: 'fw-05', at: 'audience+0.5' },
    { id: 'fw-10', at: 'cantor+0.8' },
    { id: 'fw-06', at: 'skir:skirmish+0.4' },
    { id: 'fw-07', at: 'daily+0.9' },
    { id: 'fw-08', at: `vigil+${(endCard + 1.4).toFixed(3)}` },
  ] },
  music: [{ src: 'music-menu', at: 'hang-0.2', until: 'boot+1.5', gain: -9, fadeIn: 0.8, fadeOut: 1.5 }],
  duck: { music: 13, game: 10 },
  peak: -2.6,
  fadeOut: 1.2, fadeOutSound: 2,
};
