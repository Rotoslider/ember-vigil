/**
 * the-vigil: mission and lore (videos/scripts/the-vigil.md). Clips from scenes/the-vigil, narration from scripts/the-vigil.json through voicechain.mjs.
 *   VIGIL_RAW=videos/raw/the-vigil/draft   where the clips are
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const RAW = process.env.VIGIL_RAW ?? 'videos/raw/the-vigil/full';
const side = (src) => JSON.parse(readFileSync(path.join(RAW, `${src}.json`), 'utf8'));
/** Second of the clip at which the mission clock shows `t`. */
const byClock = (src, t) => { const m = Object.keys(side(src).marks).find((k) => k.startsWith('clock=')); return t - Number(m.slice(6)); };

// id, clip, where it starts (seconds of the clip, or 'c' + mission clock), length, options
// The times in this file's tables are those of the first cut (and of the shooting script). The second cut opens a second sooner and leaves out 1.3 s before the gate.
const N = (t) => Math.max(0, t - 1 - (t > 36 ? 1.3 : 0));
const SHOTS = [
  ['S01', 'A1', 'c3.1', 11.2],
  ['S02', 'T1', 0, 4.6, { crop: [{ t: 0, x: 0.4935, y: 0.55, zoom: 1.1 }, { t: 5, x: 0.4935, y: 0.55, zoom: 1.17 }], mute: true }],
  ['S03', 'A2', 0.1, 5.2],
  ['S04a', 'N2', 0.1, 1.5], ['S04b', 'N3', 0.1, 1.4], ['S04c', 'N4', 0.1, 1.4], ['S04d', 'N5', 0.1, 1.5],
  ['S05', 'A3', 0, 8.3],
  ['S06', 'G1', 'c29.1', 3.0],
  ['S07', 'Z1', 0.4, 4.4],
  ['S08', 'G2', 'c55.25', 4.5],
  ['S09', 'G2', 'c59.85', 6.05],
  ['S10', 'Z2', 0.4, 2.7],
  ['S11', 'Z4', 0.4, 3.55],
  ['S12', 'Z3', 0.1, 10.8],
  ['S13', 'Z5', 0.1, 4.6],
  ['S14', 'Z6', 0.2, 7.0],
  ['S15', 'Z5', 7.9, 6.4],
  ['S16', 'Z7', 0.2, 9.4],
  ['S17', 'P1', 'c4.9', 1.8],
  ['S18', 'P2', 'c35.1', 1.4],
  ['S19', 'P2', 'c38.4', 2.5],
  ['S20', 'K', 0.5, 4.1],
  ['S21', 'P4', 'c76.6', 4.4],
  ['S22', 'B', 'c64.25', 6.2],
  ['S23', 'B', 'c70.5', 2.8],
  ['S24', 'Z9', 0.2, 2.9],
  ['S25', 'B', 'c74.3', 5.7],
  ['S26', 'G4', 'c68.3', 7.6],
  ['S27', 'A6', 0.4, 5.8],
  ['S28', 'P4', 'c82.0', 1.7],
  ['S29', 'L', 0.5, 1.5],
  ['S30', 'G5', 0.4, 8.7],
  ['S31', 'A5', 0.2, 3.1],
  ['S32', 'Z8', 0.3, 7.6],
  ['S33', 'A4', 0.3, 5.8],
  ['S34a', 'W', 'c15.2', 5.9],
  ['S34b', 'W2', 0.2, 4.4],
  ['S34c', 'W', 'c25.5', 4.25, { fadeOut: 0.004 }],
  ['S34d', 'W', 'c29.75', 2.25, { gain: -7, fadeIn: 0.004 }] /* the wave horn, under "I looked it up." */,
  ['S35', 'M1', 0.4, 4.2, { crop: [{ t: 0, x: 0.45, y: 0.5, zoom: 1 }, { t: 4.4, x: 0.45, y: 0.5, zoom: 1.05 }], mute: true }],
  ['S36', 'C1', 0.3, 6.2],
  ['S37', 'C2', 0.3, 5.6],
  ['S38', 'C3', 0.2, 15.8],
  ['S39', 'C4', 0.3, 7.2],
  ['S40', 'C5', 0.3, 7.6],
  ['S41', 'D1', 0.3, 5.2],
  ['S42', 'D2', 0.3, 7.6],
  ['S43', 'D3', 0.3, 7.2],
  ['S44', 'D4', 0.3, 8.0],
  ['S45', 'T2', 0.5, 13.2, { crop: { x: 0.375, y: 0.5, w: 0.75, h: 1 }, mute: true }],
];
/** The game's sound of a shot against the others, in dB: quiet places up, battles down. */
const GAIN = { A1: 3, A2: 3, A3: 3, A4: 4, A5: 4, A6: 2, L: 4, G1: -1, G5: 4, W: 1, K: -5, Z5: 4, Z6: 4, Z7: 5, Z8: 4, Z9: -5, G4: -6, P4: -4, B: -3, N2: 2, N3: 2, N4: 2, N5: 2, W2: 1, C1: 4, C2: 4, C3: 4, C4: 3, C5: 4, D1: 6, D2: 6, D3: 6, D4: 5 };
const clips = SHOTS.filter(([, src]) => existsSync(path.join(RAW, `${src}.mkv`)) || !process.env.VIGIL_PART).map(([id, src, from, sec, o = {}]) => {
  const a = typeof from === 'string' ? byClock(src, Number(from.slice(1))) : from;
  return { id, src, in: Math.round(a * 60) / 60, out: Math.round(a * 60) / 60 + sec, gain: GAIN[src] ?? 0, fadeIn: 0.05, fadeOut: 0.05, ...o };
});

// Take starts in the finished video (the script's cue sheet); speech begins a little after the start of a take.
const CUES = { v01: 1.5, v02: 5.1, v03: 8.7, v04: 17.1, v05: 22.3, v06: 28.1, v08: 37.9, v11: 45, r01: 49.8, v12: 55.3, v09: 62, r02: 72.8, r03: 77.4, r04: 84.4, r05: 90.9, r07: 100.3, v13: 109.5, v14: 114.3, r08: 132, v15: 139.9, v16: 145.2, v17: 152.5, v18: 160.5, a01: 168, a02: 173.8, a03: 179.4, r09: 184.1, a04: 186.7, a05: 190.5, a06: 194.7, a07: 200.9, a08: 206.5, r10: 215.7, v19: 219.4, a09: 222.4, a10: 229.6, v20: 237.3, c01: 242.4, c02: 246.2, c03: 250, a11: 257.4, c04: 267 };
const onset = Object.fromEntries(JSON.parse(readFileSync('videos/scripts/timing/the-vigil/durations.json', 'utf8')).map((d) => [d.id, d.from]));
const lines = Object.entries(CUES).map(([id, t]) => ({ id, at: N(t) + onset[id] - 0.03, gain: { v13: 2.5, v14: 1.5, v15: 2.5, a08: 0.5 }[id] ?? 0 }));

const lower = (at, sec, title, sub, tone) => ({ kind: 'lower', at: N(at), sec, title, sub, tone, size: 1.25 });
const chapter = (at, askAt, end, title, ask) => ({ kind: 'chapter', at: N(at), sec: end - at, title, ask, askAt: askAt - at });
export default {
  name: 'the-vigil', title: 'EMBER VIGIL: your first briefing', size: process.env.VIGIL_SIZE ?? '3840x2160',
  clips,
  captions: [
    lower(1.5, 3.5, 'VESTA', 'Tactical intelligence', 'cyan'),
    lower(72.8, 3.6, 'ROOK', 'Engineering & logistics', 'amber'),
    lower(168, 3.6, 'ATLAS', 'Survey intelligence', 'green'),
    chapter(194.7, 198, 200.4, 'I · Verdant Reach', 'Why are the raids so regular?'),
    chapter(200.9, 204.4, 206, 'II · Glacier Line', 'Who is choosing?'),
    chapter(206.5, 212.5, 214.6, 'III · Dune Sea', 'What happened at Hearth Nine?'),
    chapter(222.4, 227, 229, 'IV · Caldera Forge', 'What becomes of the Embers?'),
    chapter(229.6, 234, 236.4, 'V · Orbital Hearth', 'What is the song for?'),
    { kind: 'lines', at: N(265.8), sec: 12.2, text: ['Free and open source', 'Link in the description'], x: 0.58, y: 0.82 },
  ].filter((c) => !process.env.VIGIL_PART),
  narration: { script: 'the-vigil-comms', lines },
  music: [
    { src: 'videos/raw/the-vigil/music-mixed.wav', at: 0, gain: 2, fadeIn: 0.5, fadeOut: 1.5, loop: false },
    // the morning goes on under the screens, which have no sound of their own
    { src: `${RAW}/A1.wav`, at: N(11.9), until: N(17.1), from: 2, gain: 1, fadeIn: 0.4, fadeOut: 0.5 },
    { src: `${RAW}/W.wav`, at: N(189.9), until: N(194.7), from: 2, gain: 1, fadeIn: 0.4, fadeOut: 0.5 },
  ],
  duck: { music: 8, game: 9 },
  loudness: -14, crf: 21, fadeIn: 0.25, fadeOut: 1.5,
  clipsIn: RAW, outIn: 'videos/final',
};
