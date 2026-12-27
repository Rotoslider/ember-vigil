/**
 * The cut of the "talking" video (script: videos/scripts/talking.md, as changed for the game of 26 December). Clips from tools/record/scenes/talking,
 * in videos/raw/talking. EV_CLIPS=videos/raw/talking/draft cuts the small drafts; EV_PART=S01-S15 only a stretch.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const raw = process.env.EV_CLIPS ?? 'videos/raw/talking';
/** Takes that are used where the first was not the good one: clip -> file. */
const TAKE = process.env.EV_CLIPS ? {} : JSON.parse(readFileSync('tools/record/edits/talking.takes.json', 'utf8'));
const file = (c) => TAKE[c] ?? c;
const sides = new Map();
const side = (c) => { if (!sides.has(c)) sides.set(c, JSON.parse(readFileSync(path.join(raw, `${file(c)}.json`), 'utf8'))); return sides.get(c); };
/** Seconds of a moment of a clip: a number, or 'mark', 'mark+1.2'. */
function at(c, v) {
  if (typeof v === 'number') return v;
  const [, name, plus] = /^(.*?)([+-][\d.]+)?$/.exec(v), t = side(c).marks[name];
  if (t === undefined) throw new Error(`${c} has no mark ${name}`);
  return t + Number(plus ?? 0);
}
const span = (c, a, b) => at(c, b) - at(c, a);
const shots = [], lines = [], captions = [];
let now = null;
/** A new shot: `len` seconds from `from` in the clip; piece() adds to it. `now.len` is how long the shot is so far. */
function shot(id, c, from, len, o = {}) { now = { id, parts: [], len: 0 }; shots.push(now); piece(c, from, len, o); }
function piece(c, from, len, o = {}) {
  const a = Math.max(0, at(c, from));
  if (a + len > side(c).seconds + 0.02) throw new Error(`${now.id}: ${c} has ${side(c).seconds.toFixed(1)} s, wanted to ${(a + len).toFixed(1)}`);
  if (o.crop === C) o = { ...o, crop: [{ t: 0, ...C }, { t: len, ...C, y: 0.795, zoom: 2.5 + Math.min(0.055, 0.006 * len) }] }; // a slow push: the panel hardly moves by itself
  const layers = o.layers?.map((l) => ({ src: file(c), ...l }));
  now.parts.push({ ...o, src: file(c), id: now.parts.length ? `${now.id}.${now.parts.length + 1}` : now.id, in: a, out: a + len, ...(layers ? { layers } : {}) });
  now.len += len;
}
const say = (id, plus) => lines.push({ id, shot: now.id, plus });
const cap = (kind, plus, sec, o) => captions.push({ kind, shot: now.id, plus, sec, ...o });
const text = (plus, sec, t, o = {}) => cap('caption', plus, sec, { text: t, ...o });
const key = (plus, sec, keys, label, o = {}) => cap('key', plus, sec, { keys, label, y: 0.2, ...o });

const C = { x: 0.2, y: 0.8, zoom: 2.5 }, FULL = { x: 0.5, y: 0.5, zoom: 1 };
/** The gate of First Light and the panel of the tower beside it. */
const PANEL = { x: 0.35, y: 0.3, zoom: 1.68 };
const M1 = { x: 0.80625, y: 0.29236, zoom: 2.7586 }, A1 = { x: 0.21, y: 0.4, zoom: 2.4 };
/** From one cut-out to another: stay until `t`, be there after `sec`. */
const go = (a, b, t, sec = 1) => [{ t: 0, ...a }, { t, ...a }, { t: t + sec, ...b }];
const LOGCUT = { x: 0.1192, y: 0.8885, w: 0.2085, h: 0.0803 };
const LOG = (from = 0) => ({ layers: [{ in: 'same', crop: LOGCUT, box: [0.462, 0.58, 0.525, 0.205], from }] });
const LOGL = (from = 0) => ({ layers: [{ in: 'same', crop: LOGCUT, box: [0.03, 0.365, 0.525, 0.205], from }] });
const TOP = { y: 0.07 }, FL = { x: 0.78, y: 0.2 }, DS = { x: 0.43, y: 0.72 }, OVER = { x: 0.725, y: 0.505 }, UNDER = { x: 0.43, y: 0.6 };
const QUIET = 'Voices off here, so that VESTA can explain';
/** Names on the map of the later battle, where the thing stands. */
const NW = { x: 0.262, y: 0.125, size: 0.85 }, NE = { x: 0.86, y: 0.265, size: 0.85 }, OUT = { x: 0.645, y: 0.1, size: 0.85 };
const SENTRY = { x: 0.33, y: 0.12, size: 0.75 };
const NOTE = { x: 0.78, y: 0.62, size: 0.7 };

// ───────────────────────────────────────────── what it is, and what helps
// close on the panel while V is held, out again as the fire comes down
const f1 = span('lance', 'v-down', 'fired') - 0.45;
shot('S01', 'lance', 'v-down+0.45', f1 + 6.4, { crop: go(C, FULL, f1 - 1.1, 1.3) }); say('t01', f1 + 0.7);
key(0.1, 2.5, 'V', 'hold to talk', TOP); text(0.1, f1 - 0.6, 'Hold V and say: "Fire the Orbital Lance."', TOP); cap('lower', f1 + 1.7, 4.5, { kicker: 'EMBER VIGIL', title: 'Talking to VESTA', y: 0.47 });
shot('S02', 'minds', 0, 11.7, { crop: [{ t: 0, ...M1 }, { t: 11.7, ...M1, zoom: 2.68 }] }); say('t02', 0.4);
text(1, 10.5, 'Settings, Minds · how to set them up: the settings video', { size: 0.8, y: 0.658 });
const b1 = span('none', 'open1', 'send1') + 1.6;
shot('S06', 'none', 'open1-0.3', b1 + 4, { crop: go(C, FULL, b1, 1.2) }); say('t06', 0.3); text(0.3, b1 - 0.3, 'Typed: "build a sentry"', TOP);
{ const t = now.len, q = span('none', 'open2', 'send2') + 1.9; piece('none', 'open2-0.2', q, { crop: C }); say('t07', t + 0.35); text(t + 0.1, q - 0.2, 'Typed: "What is coming next?"', TOP); }
{ const t = now.len; piece('none', 'v-0.4', 3.2, { crop: C }); key(t + 0.3, 2.7, 'V', 'without a hearing service', TOP); }
text(0.3, now.len - 0.5, 'Recorded on a copy with no AI service set up', NOTE);
// ───────────────────────────────────────────── typing, questions, an order
shot('S07', 'open', 'space-0.45', 5.3); say('t08', 0.4); key(0.5, 3.6, 'Space', 'pause');
const s8 = span('open', 'open1', 'send1') + 1.2;
shot('S08', 'open', 'open1-0.6', s8, { crop: C }); say('t09', 0.3); key(0.6, 2.3, 'Enter', 'talk to VESTA', TOP); text(3.1, s8 - 3.1, 'Typed: "What are Skitters?"', TOP);
const s9 = span('open', 'send1', 'said1') + 1.4;
shot('S09', 'open', 'send1+0.6', s9, { crop: go(C, FULL, s9 - 3, 1.6) }); text(0.6, 4.2, 'The text comes first · the voice a moment later', TOP);
const q2 = span('open', 'open2', 'send2'), s10 = span('open', 'open2', 'said2') + 0.9;
const out10 = span('open', 'open2', 'text2') + 6.8, CARDS = { x: 0.2835, y: 0.942, w: 0.076, h: 0.1 };
shot('S10', 'open', 'open2-0.4', s10, { crop: go(C, FULL, out10, 1.4), layers: [{ in: 'same', crop: CARDS, box: [0.68, 0.5, 0.26, 0.34], from: out10 + 1.6 }] }); text(out10 + 1.9, s10 - out10 - 2.1, 'What he means: the Scorch, 150 flux', { x: 0.81, y: 0.43 }); text(0.4, q2 + 1.3, 'Typed: "ROOK, what should I build first?"', TOP); text(q2 + 2, 5, 'Begin with his name, and ROOK answers', TOP);
shot('S11', 'open', 'said2+0.6', span('open', 'said2', 'flux') - 0.6); say('t10', 0.3); text(1, 6.8, 'VESTA: the enemy, tactics, orders, status', { y: 0.2 }); text(1.6, 6.2, 'ROOK: towers, prices, upgrades, sales', { y: 0.262 });
shot('S12', 'open', 'flux', 4.6); say('t11', 0.3);
const q3 = span('open', 'open3', 'send3');
shot('S13', 'open', 'open3-0.4', q3 + 1.3, { crop: C }); text(0.3, q3 + 1, 'Typed: "Do that"', TOP);
piece('open', at('open', 'send3') + 0.9, span('open', 'send3', 'said3') - 0.8, LOG(1));
// by now his remark stands in the log under the line: the inset looks a little higher
shot('S14', 'open', 'receipt', 7.3, { layers: [{ ...LOG().layers[0], crop: { ...LOGCUT, y: 0.8493 } }] }); say('t12', 0.3); text(0.8, 6.3, `${JSON.parse(readFileSync(path.join(raw, 'words.json'), 'utf8')).receipt}`, OVER);
shot('S15', 'open', 'go', span('open', 'go', 'quiet') + 0.15); // to the end of VESTA's remark
key(0.4, 2.7, 'Space', 'resume'); key(span('open', 'go', 'n') - 0.1, 3, 'N', 'call the wave');
// ───────────────────────────────────────────── what she knows
shot('S16', 'status', 'tour', 8.2); say('t13', 0.2);
const q17 = span('status', 'open', 'send'), c17 = span('status', 'open', 'click');
shot('S17', 'status', 'open-0.6', span('status', 'open', 'said') + 2, { crop: [{ t: 0, ...C }, { t: c17 - 0.6, ...C }, { t: c17 + 0.6, ...PANEL }, { t: 20, ...PANEL, zoom: 1.75 }] }); say('t14', 0.6);
text(0.5, q17 + 1.4, 'Typed: "Which tower is doing the most work?"', TOP); text(c17 + 1.6, now.len - c17 - 1.9, "Her figures are the ones in the tower's own panel", { x: 0.5, y: 0.86 });
// ───────────────────────────────────────────── orders
const q18 = span('gates', 'open', 'send') + 3;
shot('S18', 'gates', 0, 2.8); say('t15', 0.3); cap('lower', 0.2, 2.6, { kicker: 'A later battle', title: 'Two gates, one way out', y: 0.47 });
text(0.3, 2.5, 'northwest gate', NW); text(0.5, 2.3, 'northeast gate', NE); text(0.7, 2.1, 'the way out', OUT);
piece('gates', 2.8, q18 + 3.6, { crop: go(C, FULL, span('gates', 'open', 'send') + 1.2, 0.8) }); text(3, span('gates', 'open', 'send') + 1.1, 'Typed: "Put a Lance at the northwest gate"', TOP); text(3.1, span('gates', 'open', 'send') + 1, QUIET, NOTE);
const q19 = at('near', 'open');
shot('S19', 'near', 0, side('near').seconds - 1.2); say('t16', 0.3); text(1.1, q19 - 1.4, '"the northwest gate"', NW); text(2.9, q19 - 3.2, '"the northeast gate"', NE); text(4.9, q19 - 5.2, '"the Hearth"', { x: 0.8, y: 0.52, size: 0.75 }); text(q19, now.len - q19 - 0.2, 'Typed: "Build a Stasis near the Lance"', DS);
const q20 = span('javelin', 'open', 'send');
shot('S20', 'javelin', 'open-0.8', q20 + 2, { crop: C }); say('t17', 0.4); text(0.6, q20 + 1.2, 'Typed: "Build a Javelin by the northeast gate"', TOP);
piece('javelin', at('javelin', 'open') + q20 + 1.2, 6, LOGL()); text(q20 + 2.6, 5, 'The log says where it stands', UNDER);
shot('S21', 'this', 'click-0.8', at('this', 'text') + 4.6); say('t18', 0.3); text(at('this', 'open'), now.len - at('this', 'open') - 0.2, 'Typed: "Upgrade this one"', FL);
const o22 = at('sell', 'open1'), a22 = at('sell', 'send2') - 1.2; // both towers first; the picture is wide again before the answer is sent
shot('S22', 'sell', 0, at('sell', 'text2') + 4.6, { crop: [{ t: 0, ...FULL }, { t: o22 - 0.2, ...FULL }, { t: o22 + 0.7, ...C }, { t: a22, ...C }, { t: a22 + 1, ...FULL }] }); say('t19', 0.4);
text(0.3, o22 - 0.4, 'Two Scorches: one by the gate, one by the Hearth', TOP); text(o22 + 0.1, span('sell', 'open1', 'open2') - 0.2, 'Typed: "Sell the Scorch"', TOP);
text(at('sell', 'open2') + 0.1, span('sell', 'open2', 'text2') + 0.6, 'Typed: "The one by the Hearth"', TOP); text(at('sell', 'text2') + 1.2, 3.2, 'The Scorch by the Hearth is sold', DS);
const q23 = span('two', 'open', 'send');
shot('S22b', 'two', 'open-0.4', q23 + 7.3, { crop: go(C, FULL, q23 + 1.6, 0.9) }); say('t19b', 0.5); text(0.3, q23 + 1.3, 'Typed: "Build a Sentry by the gate and a Scorch by the Hearth"', { y: 0.07, size: 0.85 }); text(q23 + 2.9, 4.1, 'Two orders, one line', FL);
const p = (n) => at('reflex', `open${n}`) - at('reflex', 'open1') + 0.4;
shot('S23', 'reflex', 'open1-0.4', p(4) + 5.6); say('t20', 0.2);
text(0.3, p(2) - 0.5, 'Typed: "pause"', FL); text(p(2), p(3) - p(2) - 0.2, 'Typed: "resume"', FL); text(p(3), p(4) - p(3) - 0.2, 'Typed: "faster"', FL); text(p(4), 5.4, 'Typed: "Send the next wave"', FL);
text(0.3, now.len - 0.5, 'These need no language model', { x: 0.78, y: 0.275, size: 0.7 });
shot('S23b', 'show', 'open-0.3', 7.3); say('t20b', 0.4); text(0.2, 6.9, 'Typed: "Show me the northwest gate"', DS);
// ───────────────────────────────────────────── aloud
shot('S24', 'say', 0, at('say', 'v-down') - 0.5, { crop: [{ t: 0, ...C, zoom: 2.4 }, { t: 7, ...C }] }); say('t21', 0.4); text(0.9, now.len - 1, 'The first time, your browser asks for the microphone: allow it, then hold V again', { y: 0.05 });
const v = (m) => span('say', 'v-down', m) + 0.5, log25 = v('text') + 1.5, len25 = side('say').seconds - at('say', 'v-down') + 0.4;
shot('S25', 'say', 'v-down-0.5', len25, { crop: go(C, FULL, v('text') + 0.1), ...LOG(log25) }); key(0.5, 2.5, 'V', 'hold to talk', TOP); text(0.5, v('text') - 0.6, 'Said aloud: "Put a Sentry near the gate."', { y: 0.07 }); text(0.5, v('text') - 0.6, 'For this recording a prepared sound file stood in for the microphone', NOTE);
text(v('hand') + 0.7, 2.6, 'The new Sentry', SENTRY); text(log25 + 0.5, v('said') - log25 - 0.4, 'Your words, and what was done', OVER);
say('t22', v('said') + 0.6); text(v('said') + 0.9, len25 - v('said') - 1, 'Under "You": what the hearing service made of your words', OVER);
const h = (m) => span('hearse', 'v-down', m) + 0.5;
shot('S27', 'hearse', 'v-down-0.5', 9.8, { crop: C }); say('t23', 4.7); key(0.5, 2.3, 'V', 'hold to talk', TOP); text(0.5, 3.4, 'Said aloud: "Show me the Hearth."', TOP); text(4.2, 5.4, 'Heard: "Show me the hearse."', TOP);
text(4.2, 5.4, 'V talks only while you are not typing · Esc leaves the text field · hold for up to 20 seconds', { ...NOTE, size: 0.65 });
// ───────────────────────────────────────────── what she will not do, and how to tell
const q28 = span('rail', 'open', 'send');
shot('S28', 'rail', 'open-0.4', q28 + 3.4, { crop: C }); say('t24', 0.4); text(0.4, now.len - 0.6, 'Typed: "Build a Rail by the gate"', TOP); text(0.6, q28 + 2, QUIET, NOTE); piece('rail', at('rail', 'cards'), 3);
const q29 = span('poor', 'open', 'send');
shot('S29', 'poor', 'open-0.4', q29 + 3.9, { crop: C }); say('t25', 0.4); text(0.4, now.len - 0.6, 'Typed: "Build a Scorch by the Hearth"', TOP); piece('poor', at('poor', 'flux') + 0.2, 2.6);
shot('S30', 'running', 0, at('running', 'said') + 0.7); say('t26', 0.2); text(0.4, now.len - 0.6, 'Typed: "Send the next wave"', FL);
shot('S31', 'hands', 0, side('hands').seconds - 0.3, { crop: [{ t: 0, ...FULL }, { t: at('hands', 'menu') + 0.2, ...FULL }, { t: at('hands', 'menu') + 1.8, x: 0.5, y: 0.5, zoom: 1.6 }, { t: 9.5, x: 0.5, y: 0.5, zoom: 1.68 }] }); say('t27', 0.3);
key(at('hands', 't') - 0.3, 1.4, 'T', 'targeting', { x: undefined }); text(at('hands', 'rewind') + 0.2, 1.7, 'Rewind: this button, or R twice', { x: 0.86, y: 0.2 }); key(at('hands', 'menu'), now.len - at('hands', 'menu') - 0.2, 'Esc', 'menu: restart, settings');
const q32 = span('mixed', 'open', 'send');
shot('S32', 'mixed', 'open-0.6', at('mixed', 'tower') - at('mixed', 'open') + 0.6 + 5, { crop: [{ t: 0, ...C }, { t: at('mixed', 'tower') - at('mixed', 'open') + 0.5, ...C }, { t: at('mixed', 'tower') - at('mixed', 'open') + 1.6, ...FULL }] });
text(0.5, q32 + 1.4, 'Typed: "Upgrade the Lance and fire the Orbital Lance"', { y: 0.07, size: 0.95 }); say('t28', q32 + 1.9); say('t28b', q32 + 9.9);
text(at('mixed', 'log') - at('mixed', 'open') + 0.9, 3.6, 'Done: in the log', TOP); text(at('mixed', 'line') - at('mixed', 'open') + 0.8, 3.2, 'Not done: with the reason', TOP); text(at('mixed', 'tower') - at('mixed', 'open') + 1.9, 3.4, 'The Lance is Mk II · the Orbital Lance is still ready', DS);
// ───────────────────────────────────────────── who else, the list, the end
shot('S33', 'open', 'rest', 3.9, { crop: C }); say('t29', 0.25);
shot('S34', 'atlas', 0, 7.2, { crop: [{ t: 0, ...A1 }, { t: 7.2, ...A1, zoom: 2.33 }] }); say('t30', 0.5); cap('lower', 0.5, 6.6, { kicker: 'Skirmish', title: 'Ask ATLAS', sub: 'The Cantor does not take questions', y: 0.86 });
const LIST = [['What are Skitters?', 'open', 'text1-0.5'], ['ROOK, what should I build first?', 'open', 'text2-0.2'], ['Do that', 'open', 'space2+0.2'], ['What is coming next?', 'status', 'tour+5.4'], ['Put a Sentry near the gate', 'say', 'said+0.4'], ['Send the next wave', 'reflex', 'send4+0.7'], ['Which tower is doing the most work?', 'status', 'said+0.2'], ['Upgrade this one  (select a tower first)', 'this', 'send+2'], ['How many cores are left?', 'status', 'tour+1.9']];
const END = LIST.length * 2.2 + 5.8;
LIST.forEach(([words, c, m], i) => { const o = { gain: -4 }; // moments in which nobody speaks
  if (i) piece(c, m, 2.2, o); else shot('S35', c, m, 2.2, o); text(i * 2.2, END - i * 2.2 - 0.05, words, { size: 0.8, x: 0.8, y: 0.15 + i * 0.052 }); });
piece('wave', 1, 5.8, { gain: -6 }); say('t31', 0.4); say('t32', END - 4.9); text(19.8, END - 19.9, 'After an order, look for "Order carried out" in the log', { size: 0.8, x: 0.8, y: 0.638 });
shot('S36', 'lance', 'fired+4', 7.9, { gain: -6 }); say('t33', 0.9); cap('title', 0.1, 8.2, { logo: 44, kicker: 'Free and open source', sub: 'Link in the description', scrim: 0.9 });

// ───────────────────────────────────────────── a stretch, or all of it
const [from, to] = (process.env.EV_PART ?? `${shots[0].id}-${shots.at(-1).id}`).split('-');
const kept = shots.slice(shots.findIndex((s) => s.id === from), shots.findIndex((s) => s.id === (to ?? from)) + 1), has = new Set(kept.map((s) => s.id));
if (process.env.EV_SHOW) { let t = 0; for (const s of kept) { console.log(s.id.padEnd(5), t.toFixed(2).padStart(7), s.len.toFixed(2).padStart(6), lines.filter((l) => l.shot === s.id).map((l) => `${l.id}@${(t + l.plus).toFixed(2)}`).join(' ')); t += s.len; } }
export default {
  name: 'talking', title: 'EMBER VIGIL: how to talk to VESTA', size: '2560x1440', clipsIn: raw, outIn: process.env.EV_CLIPS ? 'videos/.work/talking/cut' : 'videos/final',
  clips: kept.flatMap((s) => s.parts),
  captions: captions.filter((c) => has.has(c.shot)).map(({ shot: s, plus, ...c }) => ({ ...c, at: `${s}+${plus}` })),
  narration: { script: 'talking', lines: lines.filter((l) => has.has(l.shot)).map((l) => ({ id: l.id, at: `${l.shot}+${l.plus}` })) },
  duck: { music: 13, game: 10 }, crf: 19, peak: -2.6, ...(has.has('S36') ? { fadeOut: 0.9, fadeOutSound: 1.3 } : {}),
};
