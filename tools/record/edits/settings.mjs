/**
 * The cut of the "settings" video (script: videos/scripts/settings.md). Clips from tools/record/scenes/settings, in videos/raw/settings.
 * EV_CLIPS=videos/raw/settings/draft cuts the small drafts; EV_PART=T01-T15 cuts only a stretch, to look at it.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const raw = process.env.EV_CLIPS ?? 'videos/raw/settings';
const sides = new Map();
/** Seconds of a moment of a clip: a number, or 'mark', 'mark+1.2'. */
function at(src, v) {
  if (typeof v === 'number') return v;
  if (process.env.EV_PART && !existsSync(path.join(raw, `${src}.json`))) return 0; // not filmed yet, and perhaps not in this stretch
  if (!sides.has(src)) sides.set(src, JSON.parse(readFileSync(path.join(raw, `${src}.json`), 'utf8')).marks);
  const [, name, plus] = /^(.*?)([+-][\d.]+)?$/.exec(v), t = sides.get(src)[name];
  if (t === undefined && process.env.EV_PART) return 0;
  if (t === undefined) throw new Error(`${src} has no mark ${name}`);
  return t + Number(plus ?? 0);
}
const shots = [], lines = [], captions = [];
let now = null;
/** A new shot: `len` seconds of the finished video from `from` in the clip. More pieces of the same shot: piece(). */
function shot(id, src, from, len, o = {}) {
  now = { id, parts: [] };
  shots.push(now);
  piece(src, from, len, o);
}
function piece(src, from, len, o = {}) {
  // A menu hardly moves by itself: a slow push of three per cent keeps the picture alive.
  if (/^c(03|13|14)/.test(src) && o.crop && !Array.isArray(o.crop) && !o.layers) o = { ...o, crop: [{ t: 0, ...o.crop, zoom: o.crop.zoom / 1.03 }, { t: len, ...o.crop }] };
  const a = at(src, from), over = o.into?.sec ?? 0;
  const layers = o.layers?.map((l) => ({ ...l, in: l.in === 'same' ? 'same' : at(l.src, l.in) }));
  const split = o.split && { ...o.split, ...(o.split.in === undefined ? {} : { in: at(o.split.src, o.split.in) }) };
  now.parts.push({ src, id: now.parts.length ? `${now.id}.${now.parts.length + 1}` : now.id, in: a, out: a + (len + over) * (o.speed ?? 1), ...o, ...(layers ? { layers } : {}), ...(split ? { split } : {}) });
}
const say = (id, plus = 0.2) => lines.push({ id, shot: now.id, plus });
const cap = (kind, plus, sec, o) => captions.push({ kind, shot: now.id, plus, sec, ...o });
const lower = (plus, sec, title, o = {}) => cap('lower', plus, sec, { title, size: 0.8, ...o });
const text = (plus, sec, t, o = {}) => cap('caption', plus, sec, { text: t, ...o });
const key = (plus, sec, keys, label, o = {}) => cap('key', plus, sec, { keys, label, ...o });
const HUD = { y: 0.122 }, /* below the game's own notices, above the enlarged badge */ KEYS = { y: 0.18 }, // the key hints stay below the button for the checkpoint
  bed = { mute: true };
const wipe = (sec) => ({ type: 'wiperight', sec });
const hold = (c, ...more) => [{ t: 0, ...c }, ...more];
/** The insets of the Settings screen over a battle. */
const inset = (mark, crop, from, to) => ({ src: 'c03', in: mark, crop, box: [0.022, 0.68, 0.46, 0.14], from, to });

const LEFT = { x: 0.2083, y: 0.21, zoom: 2.4 }, SOUND = { x: 0.48, y: 0.31, zoom: 1.85 };
const M1 = { x: 0.80625, y: 0.29236, zoom: 2.7586 }, M2 = { x: 0.80625, y: 0.53542, zoom: 2.7586 };
const COMMS = { x: 0.2, y: 0.8, zoom: 2.5 }, WAVE = { x: 0.2, y: 0.2, zoom: 2.5 };
const A = { x: 0.44, y: 0.47, zoom: 1.7 }, B = { x: 0.84688, y: 0.31701, zoom: 3.2653 }, R3 = { x: 0.84688, y: 0.59757, zoom: 3.2653 };
const V = { x: 0.705, y: 0.51, zoom: 1.7 }, K = { x: 0.575, y: 0.42, zoom: 3.2653 }, L = { x: 0.22344, y: 0.39375, zoom: 2.4242 }, L2 = { x: 0.22344, y: 0.62014, zoom: 2.4242 };
/** The question that is shown: of three takes the one with a short answer that is true of the field. */
const ANSWER = 'answer-3';
const FULL = { x: 0.5, y: 0.5, zoom: 1 };

/** The same w x 2w cut-out twice, usual colours left, colour-blind mode right. */
const pair = (src, x, y, h, from = 'same') => ({ ...bed, crop: { x: x + h / 4, y, zoom: 1 / h }, layers: [{ src, in: from, crop: { x, y, w: h / 2, h }, box: [0.5, 0, 0.5, 1], fade: 0 }] });

// ───────────────────────────────────────────── ROOK: picture
const ORB = { ultra: 0, low: 0, medium: 10, high: 12.4, later: 18.2 }; // second of the turn at which each take begins
shot('T01', 'ground-a-low', 0, 4.4, { ...bed, split: { src: 'ground-a-ultra', in: 0, at: 0.5 }, into: wipe(1.2) }); piece('ground-a-ultra', 4.4, 4, bed); say('r01', 0.6);
lower(0, 4.3, 'Low', { kicker: 'EMBER VIGIL · Settings', size: 1 }); lower(0, 4.3, 'Ultra', { kicker: 'The same place', size: 1, x: 0.54 }); lower(5.4, 2.8, 'Ultra', { kicker: 'EMBER VIGIL · Settings', size: 1 });
shot('T02', 'c01', 'hover-0.9', 3.2); say('r02', 0.4); lower(0.1, 1.5, 'Main menu · Settings', { y: 0.86 });
shot('T03', 'c02', 'esc-0.4', 2.6, { crop: hold(FULL, { t: 0.5, ...FULL }, { t: 1.6, ...FULL, zoom: 1.35 }) }); key(0.3, 2.2, 'Esc', 'Settings');
shot('T04', 'c03', 'open', 6.6, { crop: hold(FULL, { t: 0.7, ...FULL }, { t: 2.2, x: 0.33, y: 0.34, zoom: 1.5 }, { t: 6.6, x: 0.66, y: 0.36, zoom: 1.5 }) }); say('r36', 1.6);
text(0.4, 2.9, 'Picture and controls · Sound: ROOK', { x: 0.62, y: 0.05 }); text(3.5, 2.8, 'Minds: VESTA', { x: 0.62, y: 0.05 });
shot('T05', 'c03', 'quality', 5.4, { crop: LEFT }); say('r03');
shot('T06', 'q-low', 8.4, 10, { ...bed, split: { src: 'q-ultra', in: 8.4, at: 0.5 }, crop: hold(FULL, { t: 3.5, ...FULL }, { t: 5.3, x: 0.5, y: 0.75, zoom: 2 }, { t: 6.9, x: 0.5, y: 0.75, zoom: 2 }, { t: 8.6, x: 0.5, y: 0.62, zoom: 1.3 }) }); say('r04', 0.3);
text(0.2, 9.6, 'Left: LOW · Right: ULTRA', { y: 0.05 });
lower(1.1, 2.6, '80% of the resolution', { kicker: 'Low' }); lower(3.8, 3.2, 'No ambient occlusion, no light shafts', { kicker: 'Low' }); lower(7.1, 2.8, 'A quarter of the undergrowth', { kicker: 'Low' });
const MID = { x: 0.67, y: 0.72, zoom: 1.5 };
shot('T07', 'q-low', 10, 0.3, { ...bed, crop: MID, into: wipe(1.2) }); piece('q-medium', 10.3 - ORB.medium, 2.3, { ...bed, crop: MID, into: wipe(1.2) }); piece('q-high', 12.6 - ORB.high, 2.0, { ...bed, crop: MID, into: wipe(1.2) }); piece('q-ultra', 14.6, 4, { ...bed, crop: MID }); say('r06', 3.2);
lower(0.9, 2.4, 'Medium', { sub: 'Half the undergrowth, softer occlusion', size: 1.05 }); lower(3.35, 2.1, 'High', { sub: 'Full occlusion, 4 shadow cascades', size: 1.05 }); lower(5.5, 3, 'Ultra', { sub: '4096 shadow maps, all of the undergrowth', size: 1.05 });
shot('T08', 'fight', 0.2, 8.6); say('r07', 0.3); text(0.3, 3.9, 'RTX PRO 6000 Max-Q · 2560×1440 · Ultra: 60 a second', HUD); text(4.4, 4.1, 'RTX 4000 Ada · 3440×1440 · Ultra: 35 to 60 a second', HUD);
shot('T09', 'fight', 8.8, 2.3); say('r08', 0.3); text(0.2, 2.0, 'Slower cards were not measured', HUD);
const BADGE = { x: 0.925, y: 0.091, w: 0.135, h: 0.034 }, BADGEBOX = [0.6, 0.2, 0.37, 0.1];
piece('slow', 'f3+0.8', 4.2, { layers: [{ src: 'slow', in: 'same', crop: BADGE, box: BADGEBOX, from: 0.3 }] }); text(2.5, 3.9, 'F3 · green from 55 · amber from 30 · red below', HUD); text(2.5, 3.9, 'A slower graphics card, simulated', { y: 0.81 });
shot('T10', 'change', 0, 4.6); say('r09', 0.3); text(1.9, 2.6, 'The wait while the shaders are rebuilt is cut out here', { y: 0.74 }); // above the game's own hint
shot('T11', 'q-later', 18.4 - ORB.later, 3.8, pair('q-ultra', 0.62, 0.75, 0.5, 18.4)); text(0.1, 3.6, 'Left: switched to Ultra in the mission · Right: loaded on Ultra', { y: 0.05 });
shot('T12', 'c03', 'scale', 4.3, { crop: { ...LEFT, y: 0.29 } }); say('r10');
const PIPES = { x: 0.72, y: 0.8, zoom: 3 }, third = (src, box) => ({ src, in: 'same', crop: { x: 0.72, y: 0.8, w: 0.1111, h: 0.3333 }, box, fade: 0 });
shot('T13', 'rs100', 0, 5.6, { ...bed, crop: PIPES, into: { sec: 0.4 }, layers: [third('rs050', [0, 0, 0.3333, 1]), third('rs200', [0.6667, 0, 0.3333, 1])] }); say('r11', 0.3);
piece('rs200', 5.6, 3.9, { ...bed, crop: hold({ x: 0.55, y: 0.55, zoom: 1.12 }, { t: 3.9, ...FULL }) }); text(0.2, 5.2, 'Left 50% · Middle 100% · Right 200% · magnified three times', { y: 0.05 }); text(5.9, 3.5, '200%: four times the pixels to draw');
shot('T14', 'c03', 'hold', 4, { crop: { ...LEFT, y: 0.4 } }); say('r12');
const live = (from, to) => ({ layers: [{ src: from, in: 'same', crop: BADGE, box: BADGEBOX, from: to }] });
shot('T15', 'slow', 0, 15.9, live('slow', 0.9)); say('r14', 0.3); say('r13', 6.9); key(0.6, 3.2, 'F3', 'Performance readout'); text(1.2, 14.5, 'A slower graphics card, simulated', { y: 0.81 }); text(6.9, 8.7, '4% a step · never below 70%', HUD);
piece('slow-back', 'down 88-0.3', 5.1, live('slow-back', 0)); say('r15', 15.9); text(16.1, 4.7, 'No gain after four steps: full resolution returns', HUD); text(16.1, 4.7, 'Simulated: a computer whose processor is the slow part', { y: 0.81 });
// ───────────────────────────────────────────── ROOK: colours, camera, keys
shot('T16', 'c03', 'colour', 3.2, { crop: hold(FULL, { t: 3.2, ...FULL, zoom: 1.05 }) }); say('r16'); lower(0.4, 2.6, 'Colour-blind mode', { x: 0.37, y: 0.74 });
// the same cut-out twice: a carried and a loose core, and the row of cores in the top bar, on both sides
shot('T17', 'c8-usual-wide', 6.4, 3.4, { ...bed, layers: ['usual', 'on'].map((m, i) => ({ src: `c8-${m}-wide`, in: 'same', crop: { x: 0.625, y: 0.45, w: 0.45, h: 0.9 }, box: [i / 2, 0, 0.5, 1], fade: 0 })) }); text(0.1, 3.2, 'Left: usual colours · Right: colour-blind mode', HUD);
/** The row of core icons in the top bar: usual colours above, colour-blind mode below. */
const CB = (n) => `c8-${n}`, LOOSE = { x: 0.71, y: 0.55, h: 0.42 };
const ICONS = (x, y, w) => ['usual', 'on'].map((m, i) => ({ src: CB(`${m}-wide`), in: 'same', crop: { x, y, w, h: w / 2 }, box: [0, i / 2, 1, 0.5], fade: 0 }));
shot('T18', CB('usual-wide'), 0.4, 3.3, { ...bed, crop: { x: 0.587, y: 0.1, zoom: 9.09 }, layers: ICONS(0.587, 0.0355, 0.11) }); say('r17', 0.1); text(0.1, 3.1, 'A carried core: red · in colour-blind mode orange', { y: 0.475 });
shot('T19', 'c9-usual-loose', 0.3, 2.7, pair('c9-on-loose', LOOSE.x, LOOSE.y, LOOSE.h)); text(0.1, 2.5, 'A loose core: amber · white');
shot('T20', CB('usual-wide'), 3.9, 6, { ...bed, crop: { x: 0.529, y: 0.125, zoom: 4 }, layers: ICONS(0.529, 0.0625, 0.25) }); say('r18', 0.3); text(0.3, 5.4, 'At home · loose · taken: the same shapes', { y: 0.45 });
const LINE = (y) => ({ x: 0.185, y, w: 0.3, h: 0.07 });
shot('T21', 'lance-100', 'fire-1.2', 5.4, { layers: [inset('shake', LINE(0.661), 3.2, 5.4)] }); say('r19', 3); text(0.2, 5, 'Shake 100%', HUD);
piece('lance-0', 'fire-0.4', 3.6, { layers: [inset('shake+2', LINE(0.661), 0, 1.2)] }); text(5.6, 3.2, 'Shake 0%', HUD);
shot('T22', 'edge', 'right-0.5', 4.8, { layers: [inset('edge', LINE(0.728), 0.2, 2.2)] }); say('r20'); text(0.2, 4.4, 'Pan at screen edges · off by default', HUD);
shot('T23', 'numbers-1', 0.1, 4.4, { crop: { x: 0.5, y: 0.47, zoom: 1.35 }, layers: [inset('numbers', LINE(0.795), 0.2, 2.4)] }); piece('numbers', 5.35, 2.6, { crop: { x: 0.55, y: 0.47, zoom: 2 } }); say('r21', 0.3); text(0.2, 6.6, 'Damage numbers · off by default', HUD);
piece('c03', 'readout-1.05', 3.4, { crop: { ...LEFT, y: 0.79 } }); say('r22', 7); text(7, 3.3, 'The same badge as F3', { x: 0.5, y: 0.65 });
shot('T24', 'keys-camera', 0, 8.4); say('r23'); key(0.9, 3.4, ['W', 'A', 'S', 'D'], 'move', KEYS); key(4.4, 1.9, ['Q', 'E'], 'turn', KEYS); key(6.4, 1.9, 'Wheel', 'zoom', KEYS);
shot('T25', 'keys-pause', 'space-0.5', 9.6); say('r24', 0.3); key(0.4, 3.2, 'Space', 'pause', KEYS); key(4.4, 4.4, ['[', ']'], 'speed', KEYS);
shot('T26', 'c13b', 0.2, 10.8, { crop: { x: 0.85, y: 0.645, zoom: 3.4 } }); say('r25', 0.4); say('r26', 4.55);
// ───────────────────────────────────────────── ROOK: sound
shot('T27', 'c03', 'faders', 6.2, { crop: SOUND }); say('r27');
shot('T28', 'c03', 'music', 6.4, { crop: SOUND }); say('r28');
say('r29', 5.1);
shot('T29', 'subs-on', 'speaks 2-2.1', at('subs-on', 'quiet 2') - at('subs-on', 'speaks 2') + 2.3 || 6.2, { crop: COMMS }); text(0.2, 6, 'Subtitles on', { y: 0.12 });
// from where the opening flight of the camera has ended; a quiet stretch between the two transmissions is left out
shot('T30', 'subs-off', 1.6, 2.25, { crop: COMMS }); piece('subs-off', 'chevron-2.45', 2.35, { crop: COMMS }); piece('subs-off', 'chevron-0.1', 3.4, { crop: hold(COMMS, { t: 0.7, ...COMMS }, { t: 1.7, x: 0.32, y: 0.68, zoom: 1.56 }) }); say('r30'); say('r31', 4.8); text(0.2, 4.3, 'Subtitles off', { y: 0.12 }); text(4.8, 3, 'Comms log', { y: 0.12 });
shot('T31', 'c03', 'defaults', 3.3, { crop: hold(FULL, { t: 3.3, ...FULL, zoom: 1.05 }) }); say('r32');
shot('T32', 'c03', 'reset', 9.9, { crop: hold(FULL, { t: 1.2, ...FULL }, { t: 2.6, x: 0.485, y: 0.5, zoom: 2 }, { t: 9.9, x: 0.485, y: 0.5, zoom: 2.05 }) }); say('r33', 0.3);
shot('T33', 'c03', 'minds', 4.2, { crop: hold(FULL, { t: 1, ...FULL }, { t: 3.4, ...M1 }) }); say('r34', 0.4);
// ───────────────────────────────────────────── VESTA: minds
shot('T34', 'c14a', 'lamps', 3.4, { crop: M1 }); piece('answer-1', 'text+0.6', 5, { ...bed, crop: COMMS }); say('v01', 0.3); text(3.7, 4.4, 'ROOK, answering a question in his own words', HUD);
shot('T35', 'c14a', 'nothing', 9.1, { crop: hold(M1, { t: 3.3, ...M1, zoom: 2.68 }, { t: 4.5, ...M2, zoom: 2.68 }, { t: 9.1, ...M2 }) }); say('v02', 0.3); say('v03', 4.4);
shot('T36', 'c14a', 'setup', 7.2, { crop: hold(FULL, { t: 1.2, ...FULL }, { t: 2.6, x: 0.2942, y: 0.4, zoom: 1.7 }, { t: 7.2, x: 0.2703, y: 0.376, zoom: 1.85 }) }); say('v04', 0.5); lower(2.5, 4.4, 'AI services · optional', { x: 0.03, y: 0.84, tone: 'cyan' });
shot('T37', 'composing', 'reading-1.3', 3, { crop: WAVE, gain: -12 }); say('v05', 0.3); text(0.2, 2.8, 'The next wave, written against what you built', { y: 0.78 });
shot('T38', ANSWER, 'ask-0.4', 3.8, { crop: COMMS, gain: -8 }); key(0.2, 3, 'Enter', 'ask', HUD);
shot('T39', ANSWER, 'voice-0.2', at(ANSWER, 'quiet') - at(ANSWER, 'voice') + 0.7 || 8.3, { crop: hold(COMMS, { t: 5, ...COMMS }, { t: 7.8, ...FULL }) }); text(0.4, 5, 'A live answer, about this battle', HUD);
shot('T40', 'c14a', 'lmstudio-1', 7, { crop: hold(FULL, { t: 0.2, ...FULL }, { t: 1, ...A }, { t: 3.2, ...A, zoom: 1.75 }, { t: 7, x: 0.545, y: 0.44, zoom: 2.4 }) }); say('v06', 0.6);
shot('T41', 'c14a', 'sent', 8.6, { crop: B }); say('v08', 0.3);
shot('T42', 'c14a', 'test', 7.6, { crop: V }); say('v07', 0.3); text(0.3, 7, 'Recording: a stand-in program on this computer answers', { size: 0.85, x: 0.7, y: 0.66 });
shot('T43', 'c14a', 'online', 1.9, { crop: L2 }); say('v09', 0.4); piece('c14a', 'amber', 5.5, { crop: hold(FULL, { t: 0.5, ...FULL }, { t: 2, ...B, zoom: 2.6 }, { t: 5.5, ...B, zoom: 2.7 }) }); lower(0.05, 1.8, 'An online provider', { kicker: 'Your own key', y: 0.72, tone: 'cyan' }); // on the empty side of the list, gone before the screen opens up
shot('T44', 'c14a', 'key field', 4, { crop: V }); say('v11', 0.3); piece('c14a', 'limit-0.9', 3.1, { crop: B });
shot('T45', 'c14a', 'fifty', 6.2, { crop: { ...B, y: 0.42 } }); say('v12', 0.3); text(0.3, 5.7, "The game's own example · prices change", { size: 0.85 });
shot('T46', 'c14a', 'adults', 4.6, { crop: { ...V, y: 0.4 } }); say('v29', 0.3); piece('c14a', 'fold-0.9', 5.5, { crop: R3 }); say('v31', 4.7);
shot('T47', 'c14a', 'server', 1.2, { crop: L2 }); piece('c14a', 'pasted-0.4', 1.1, { crop: V }); piece('c14a', 'key-0.2', 5.4, { crop: V }); piece('c14a', 'ask+2.2', 1.1, { crop: V }); piece('c14a', 'test 2+0.5', 1.2, { crop: V }); piece('c14a', 'save 2+0.35', 0.9, { crop: V }); say('v13', 2.4); text(1.3, 9.4, 'Recording: a made-up key, sent to a stand-in on this computer', { size: 0.85, x: 0.7, y: 0.66 });
shot('T48', 'c14a', 'kept', 10.6, { crop: hold(V, { t: 0.4, ...V }, { t: 2.4, ...K }, { t: 10.6, ...K, zoom: K.zoom * 1.05 }) }); say('v14', 0.3); say('v15', 6.8);
shot('T49', 'c14b', 'voices', 1.4, { crop: L }); piece('c14b', 'voices on+0.2', 5.8, { crop: hold(FULL, { t: 3, ...FULL }, { t: 4.6, x: 0.45, y: 0.33, zoom: 1.7 }) }); say('v16', 0.4);
shot('T50', 'c14b', 'voice server', 5, { crop: V }); say('v30', 0.3); text(1.7, 3.1, "Recording: a stand-in on this computer, with the game's own voices", { size: 0.72, x: 0.27, y: 0.82 });
shot('T51', 'c14b', 'cast', at('c14b', 'rook speaks') - at('c14b', 'cast') + 6 || 13.6, { crop: V }); say('v17', 0.3);
shot('T52', 'c14b', 'sent voices', 3.2, { crop: B }); say('v18', 0.3);
shot('T53', 'c14b', 'ahead', 7.4, { crop: V }); say('v26', 0.3);
shot('T54', 'c14b', 'eleven', 1.4, { crop: L2 }); piece('c14b', 'ahead off-0.8', 7.3, { crop: R3 }); say('v28', 0.8);
shot('T55', 'mic', 'tip-0.9', 4.4, { crop: COMMS, gain: -4 }); say('v19', 0.3); key(0.8, 3.4, 'V', 'hold to talk', HUD);
shot('T56', 'c14b', 'hearing', 1.2, { crop: L }); piece('c14b', 'hearing on+0.2', 6, { crop: hold(FULL, { t: 0.6, ...FULL }, { t: 2.2, x: 0.6, y: 0.4, zoom: 2 }, { t: 6, x: 0.6, y: 0.4, zoom: 2.08 }) }); say('v20', 0.3);
shot('T57', 'c14b', 'whisper', 1.4, { crop: L }); piece('c14b', 'whisper on+0.4', 6.6, { crop: hold({ ...V, y: 0.4 }, { t: 1, ...V, y: 0.4 }, { t: 2.6, ...B }, { t: 6.6, ...B, zoom: 3.35 }) }); say('v21', 0.5);
shot('T58', 'c14b', 'count', 8, { crop: hold({ x: 0.22, y: 0.8, zoom: 2.5 }, { t: 1.8, x: 0.24, y: 0.8, zoom: 2.5 }, { t: 6.4, x: 0.76, y: 0.8, zoom: 2.5 }, { t: 8, x: 0.78, y: 0.8, zoom: 2.5 }) }); say('v22', 0.3);
shot('T59', 'c14b', 'settings+0.35', 5.2, { crop: M1 }); say('v23', 0.3);
shot('T60', 'c14b', 'switches+0.42', 9.6, { crop: hold(M1, { t: 1, ...M2 }, { t: 9.6, ...M2, zoom: M2.zoom * 1.06 }) }); say('v27', 0.2); text(7.2, 2.3, 'Off here, and nothing you set up is lost', { y: 0.86 });
shot('T61', 'nothing', 1, 11); say('v24', 0.3); text(0.3, 9.8, 'Nothing set up: written lines, a scripted enemy, the whole campaign', HUD);
shot('T62', 'q-ultra', 15.6, 5.4, bed); say('r35', 0.4);
shot('T63', 'q-ultra', 21, 5, bed); cap('title', 0.1, 5.2, { logo: 34, size: 1.35, sub: 'Free and open source · link in the description', scrim: 0.9 });

// ───────────────────────────────────────────── a stretch, or all of it
const [from, to] = (process.env.EV_PART ?? `${shots[0].id}-${shots.at(-1).id}`).split('-');
const i0 = shots.findIndex((s) => s.id === from), i1 = shots.findIndex((s) => s.id === (to ?? from));
const kept = shots.slice(i0, i1 + 1), has = new Set(kept.map((s) => s.id));
const beds = [['T01', 'T01', 0.3], ['T06', 'T07', 0.3], ['T11', 'T11', 0.3], ['T13', 'T13', 0.3], ['T17', 'T20', 0.3], ['T62', 'T63', 0.4]];
const last = (id) => shots.find((s) => s.id === id).parts.at(-1).id;
export default {
  name: 'settings', title: 'EMBER VIGIL settings: what each one changes, and why', size: '2560x1440', clipsIn: raw, outIn: 'videos/final',
  clips: kept.flatMap((s) => s.parts),
  captions: captions.filter((c) => has.has(c.shot)).map(({ shot: s, plus, ...c }) => ({ ...c, at: `${s}+${plus}` })),
  narration: { script: 'settings', lines: lines.filter((l) => has.has(l.shot)).map((l) => ({ id: l.id, at: `${l.shot}+${l.plus}` })) },
  music: beds.filter(([a, b]) => has.has(a) && has.has(b)).map(([a, b, fade], i) => ({ src: 'music-build', at: a, until: `${last(b)}:end`, from: (i * 9) % 40, gain: -6, fadeIn: fade, fadeOut: b === 'T63' ? 1.5 : 0.4 })),
  duck: { music: 13, game: 10 }, crf: 19, ...(to === 'T63' || !process.env.EV_PART ? { fadeOut: 0.6, fadeOutSound: 1.2 } : {}),
};
