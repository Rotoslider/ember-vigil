/** Loading-screen tips. Mechanics are checked against src/data; keep them true when the numbers move. */
import type { Tip } from './types';

const m = (text: string): Tip => ({ text, kind: 'mechanic' });
const f = (text: string, speaker?: Tip['speaker']): Tip => (speaker ? { text, kind: 'flavour', speaker } : { text, kind: 'flavour' });

export const TIPS: readonly Tip[] = [
  m('Banked flux earns interest, and the rate depends on how many cores are safe at the Hearth. Protecting the cage pays.'),
  m('Interest is only paid on the first 2,500 flux you hold. Beyond that, spend it.'),
  m('A core is not lost until it reaches an exit. Build something that covers the way out.'),
  m('When a carrier dies, its core hangs for a moment and then drifts home along the road. Keep the road clear.'),
  m('Any enemy with a free hand will grab a loose core as it passes.'),
  m('Towers on open floor block movement. Make the walk longer, but you can never seal it completely.'),
  m('Calling the next wave early pays bonus flux for every second you skip.'),
  m('Clearing a wave without losing a core pays a quarter more.'),
  m('Selling a tower returns 75% of what you put into it, upgrades included.'),
  m('Sentry rounds are small, and armor takes its cut from each one. Bring something heavier for Husks.'),
  m('A Scorch belongs on the inside of a bend, where a crowd slows down and bunches up.'),
  m('A Lance grows hotter the longer it holds one target. Give it something big and slow.'),
  m('Slows do not stack. Two Stasis fields on one spot are one field and a spare.'),
  m('A Rail slug passes through several bodies. Aim it along the road, not across it.'),
  m('Only a Quake can hit a Burrower while it is underground. Keep one near the Hearth.'),
  m('Mortars cannot fire at anything close to them. Set them well back from the road.'),
  m('Javelins ignore the ground entirely until Mark III.'),
  m('An Arc banks charges while nothing is happening. It is at its best at the start of a fight.'),
  m('Electric damage is doubled against shields. Energy damage is halved.'),
  m('A Beacon reveals cloaked enemies, marks everything in its light and adds range to the towers right next to it.'),
  m('Drones chase core carriers and tow loose cores home at two to three times the usual speed.'),
  m('Flyers ignore the maze and follow the air lanes. Look for the lanes before you need to.'),
  m('Recall Pulse sends every loose core home at once. It does nothing for a core that is being carried.'),
  m('Overclock shakes off jamming and blocks it while it lasts.'),
  m('Orbital Lance hits flyers as well as walkers. Line it up along a straight stretch of road.'),
  m('Kill the Warder and everyone near it loses their shield. Kill the Mender and wounds stay open.'),
  m('A Brood releases six Skitters where it falls. Choose the place.'),
  m('The Chorus watches what you build. Lean on one kind of tower and expect a reply.'),
  m('You can rewind to the start of a wave. The Chorus will not mention it. It may wonder.'),
  m('Ask VESTA anything, in text or out loud. She can also carry out orders: "upgrade the rails" will do.'),
  m('Gold means every core kept. Silver needs at least six in ten.'),
  m('Some skirmishes surge every fifth wave and rest after it. Others only build. The form tells you which to expect.'),
  m('The harder the difficulty, the less clearly VESTA reads the next wave. Working Beacons sharpen her hearing.'),
  f('Any Hearth will tell you its lights are on. It is not a report. It is a welcome.', 'vesta'),
  f('There are nine thousand bolts in a standard platform. I have a favourite. I am not telling you which.', 'rook'),
  f('If you stand by the cage and hum, the cores hum back. I am told that this is not useful.', 'atlas'),
  f('You will want to rest now. So do we, between verses.', 'cantor'),
  f('Penrose has never lost its street lamps. Nobody there has ever asked how.', 'vesta'),
  f('If it moves and it should not, shoot it. If it does not move and it should, call me.', 'rook'),
  f('The Chorus pauses before every raid. Nobody has decided yet what the pause is for.', 'atlas'),
  f('Notice on the cage door: PLEASE DO NOT NAME THE CORES. Below it, in another hand: TOO LATE.'),
  f('Standing orders list three duties for a Warden. There is no Four.'),
  f('The mail arrives at four in the morning. It is always four in the morning somewhere.', 'rook'),
];

/** A tip different from `previous` (its text). */
export function pickTip(rng: { next(): number }, previous?: string): Tip {
  const pool = TIPS.filter((t) => t.text !== previous);
  return pool[Math.min(pool.length - 1, Math.floor(rng.next() * pool.length))];
}
