/** short-minds.mp4: a question asked in the middle of a battle, the enemy's own mind, and where both may run. Scenes: scenes/short-minds/. */
const ASK = 'ask-h-8', FOE = 'ask-h-7', BATTLE = 0.215; // BATTLE: how far down the words lie over the battlefield, between the two panels

export default {
  name: 'short-minds',
  title: 'EMBER VIGIL: ask the tower defence anything',
  size: '1080x1920',
  clipsIn: 'videos/raw/short-minds',
  outIn: 'videos/final',
  clips: [
    // From the first letters of the question to the last word of the answer: one piece, no cut, nothing sped up.
    { src: ASK, id: 'ask', in: 'q+0.45', out: 'said+0.4', gain: 1.5 },
    // The same battle, one wave earlier: the last second of the countdown, the gate opens, the Cantor speaks.
    { src: FOE, id: 'foe', in: 'wave-1.5', out: 'taunted+0.12', gain: 1 },
    { src: 'services', in: 0, out: 12.6 },
    { card: 'title', id: 'end', solid: true, cut: true, logo: 25.5, size: 1.42, kicker: 'Free and open source', sub: 'Link in the description', sec: 4 },
  ],
  // VESTA and the Cantor are heard only with what the game wrote in the take. What is laid on in the edit is ROOK's, over the services screen.
  captions: [
    { kind: 'punch', at: 'ask-0.25', sec: 2.4, text: 'Ask *VESTA* anything', size: 0.84, y: BATTLE },
    { kind: 'punch', at: 'ask:text+0.3', sec: 2.8, text: 'A live answer about *this* battle', size: 0.7, y: BATTLE },
    { kind: 'punch', at: 'ask:voice+0.4', sec: 5, text: 'Check it against the *wave panel*', size: 0.7, y: BATTLE },
    { kind: 'punch', at: 'ask:voice+6.2', sec: 3.7, text: 'Now you know what to *build*', size: 0.7, y: BATTLE },
    { kind: 'punch', at: 'foe:wave+0.5', sec: 5.6, text: 'The enemy writes its *next wave* against you', size: 0.62, tone: 'violet', y: 0.185 },
    { kind: 'punch', at: 'line:sm-03a+0', sec: 2.4, text: '*Your* choice', size: 0.64, y: 0.138 },
    { kind: 'punch', at: 'line:sm-03b+0', sec: 1.35, text: 'Your own *computer*', size: 0.64, y: 0.138 },
    { kind: 'punch', at: 'line:sm-03c+0', sec: 3.1, text: 'Your own *key*', size: 0.64, y: 0.138 },
    { kind: 'punch', at: 'line:sm-03d+0', sec: 2.8, text: 'Or *nothing* at all', size: 0.64, y: 0.138 },
  ],
  narration: { script: 'short-minds', lines: [
    // "Your own key." comes with the click that brings up the field for it.
    { id: 'sm-03a', at: 'services+0.25' }, { id: 'sm-03b', at: 'services:local+0.17' }, { id: 'sm-03c', at: 'services:online+0.05' }, { id: 'sm-03d', at: 'services:none+0.1' },
  ] },
  music: [{ src: 'music-combat', at: 'services-0.5', until: 'end', gain: -6, fadeIn: 0.6, fadeOut: 1.6 }],
  duck: { music: 9, game: 4.5 },
  crf: 17,
  fadeOut: 0.4,
};
