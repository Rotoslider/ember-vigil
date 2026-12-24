/** Codex: the Chorus roster. Survey notes by several hands. Entries unlock after the mission that introduces the kind. */
import type { EnemyKind } from '../../core/types';
import type { CodexEntry } from '../types';

type EnemyEntry = Pick<CodexEntry, 'title' | 'subtitle' | 'author' | 'body'>;

export const ENEMY_ENTRIES: Record<EnemyKind, EnemyEntry> = {
  skitter: {
    title: 'Skitter', subtitle: 'Small, quick, never alone', author: 'VESTA',
    body: [
      'Six legs, a sliver of crystal and a great deal of hurry. A single Skitter can be stopped by almost anything. They have never sent a single Skitter.',
      'Their purpose is arithmetic. Each one that you shoot at is a moment in which you are not shooting at what walks behind it. Fire suits them badly, and they bunch on corners. A Scorch in the right bend will settle most of the account.',
      'They can each carry a core. It is easy to forget that, because they are small. A core slows them by a tenth, as it does everything that carries one, and they were quick to begin with.',
    ],
  },
  thrall: {
    title: 'Thrall', subtitle: 'The plain ones', author: 'VESTA',
    body: [
      'The Thrall is the ordinary voice of the Chorus: four legs, a light shell, a steady walk. It has no particular weakness and hides no surprise. Crews used to find that comforting.',
      'I measure other forms against it. If a defence cannot stop a column of Thralls, it does not need a clever answer. It needs more guns, or a longer road.',
      'They do not break step when the one in front falls. I have several thousand hours of footage. They simply close the gap, like people moving up in a pew.',
    ],
  },
  husk: {
    title: 'Husk', subtitle: 'Four centimetres of somebody\'s best work', author: 'ROOK',
    body: [
      'Slow, wide and wrapped in plate. I have had one on the bench. The ceramic is laid down in layers, each one a slightly different thickness, so that no single frequency can crack all of them. That is not biology showing off. That is a design decision. I would like to meet whoever took it.',
      'Small rounds lose nearly everything on the way through. Use a beam, a Rail, or a Quake, which comes up from underneath where they have not thought to put any plate. Flame will do it, slowly.',
      'They are often sent in front, with something quick tucked in behind. If a Husk is taking a long time to die, look at what it is hiding while it does.',
    ],
  },
  dart: {
    title: 'Dart', subtitle: 'First to anything you drop', author: 'VESTA',
    body: [
      'Two legs, and the fastest thing the Chorus has on the ground. A Dart covers nine metres in a second. It is fragile, it is easily caught in a Stasis field, and it is very seldom sent anywhere without a reason.',
      'The reason is a loose core. When a carrier falls, the core hangs for a moment and then starts slowly home, and in that time a Dart can cross most of the road. It does not leave its own road to look for one. It seldom has to. A core dropped near the exit, with Darts about, is a core in serious danger.',
      'The remedy is not to shoot faster. It is to kill carriers where your guns are thick, and to keep a Recall Pulse for the times when you cannot.',
    ],
  },
  warder: {
    title: 'Warder', subtitle: 'Holds the umbrella', author: 'VESTA',
    body: [
      'The Warder grows a lattice organ between its shoulders and projects a dome from it. Everyone within nine metres shares the shield. If the shield is left alone, it grows back. If the Warder is killed, all of it goes at once.',
      'Beams spend half their strength on shields. Electric discharge does double. That is most of what there is to know, and it is the reason we carry Arc coils on the Line.',
      'It gives the shield to everyone but has to rely on its own for itself. I noted that down as a vulnerability. ATLAS read my note and wrote beside it: "Or as a kindness." I have left both.',
    ],
  },
  mender: {
    title: 'Mender', subtitle: 'Shoot the nurse', author: 'ROOK',
    body: [
      'A bag of pale jelly round a crystal, floating a metre off the floor. It has no weapon. It does not carry cores. It drifts along at the back and mends whatever is in front of it, at a rate that makes me professionally jealous.',
      'Take it first. If you do not, you will be paying for every kill twice, and I am the one who orders the ammunition. Fire is good. It hovers, so do not expect much of a Quake.',
      'It will stay with a wounded one long after there is any sense in it. I know how that sounds, and I know what I said about shooting it. I have not got a tidy way to put those two things next to each other.',
    ],
  },
  shade: {
    title: 'Shade', subtitle: 'The quiet one', author: 'ATLAS',
    body: [
      'I found its footprints before I ever found it. The Shade bends light around itself so neatly that the only evidence is what it does to sand. It becomes visible when it brushes close by a tower, within about six metres, or when it walks into the light of a Beacon.',
      'It is not strong and not especially fast. Everything that it has was spent on not being noticed. Once it is seen, nearly anything will stop it.',
      'I plotted the paths of those that we never caught at Hearth Seven. They walk up to people and stand there. They do not take anything. I believe that they are the ones the Chorus sends when it would like to hear us with nobody shooting.',
    ],
  },
  brood: {
    title: 'Brood', subtitle: 'Choose where', author: 'VESTA',
    body: [
      'A Brood is a slow, heavy walker with six Skitters folded up inside it. When it dies, they get out. They come out where it fell, at speed, in whatever direction your cage happens to be.',
      'So the question is never whether to kill it, but where. Far from the Hearth, with a Scorch in reach and nothing else on the road, it is one kill and a bonfire. Beside the cage it is a very bad half minute. Explosives open it from a distance. Flame serves for both halves of the job.',
      'We do not know whether the young are born or merely unpacked. The Chorus calls them children. It uses the word fondly, and it sends them anyway, and I have stopped trying to make those two facts agree.',
    ],
  },
  wisp: {
    title: 'Wisp', subtitle: 'A clear note, a little flat', author: 'ATLAS',
    body: [
      'Four wings of crystal, each one thinner than a fingernail, beating so fast that they hum. A Wisp weighs less than my sensor mast. It follows the air lane from the gate to the cage and it does not know that there is a road.',
      'Sentries can hit them. So can Lances, although it is like using a telescope to swat a moth. Javelins are the proper answer. They come in quickly, so the guns should be under the last part of the lane, where there is still time.',
      'When one is struck, it rings. I have collected four hundred and twelve of those notes. Laid end to end they are not a melody. Laid on top of each other they very nearly are.',
    ],
  },
  manta: {
    title: 'Manta', subtitle: 'A large shadow, unhurried', author: 'ATLAS',
    body: [
      'It has the shape of something that lives in deep water, and moves as if it still did. A Manta banks once, when it enters the lane, and after that it only glides. It is among the loveliest things that I have charted. Its belly is plated like a ship\'s.',
      'Autocannon will rattle on it. Missiles and beams go in. It is slow for a flyer, so distance is on your side: two or three Javelins well placed along the lane will see it several times over.',
      'It leaves by air as well, with the core held underneath, close in. From below you can see the light of it through the wings.',
    ],
  },
  crusher: {
    title: 'Crusher', subtitle: 'As much as a tram', author: 'ROOK',
    body: [
      'I have weighed one, in stages. It comes to thirty-eight tonnes. Four legs, each as thick as a generator housing, and a shell that is mostly there for the look of the thing, because what really keeps it going is that there is so much of it.',
      'It carries two cores, and even it walks a little slower for it. Everything does. You need sustained damage: beams that hold, Rails down the length of it, a Quake under its feet. Slow it and mark it. Do not let your whole defence spend itself on the small ones that arrive first, because that is what the small ones are for.',
      'The first one I ever saw was at Hearth Nine. It came through the outer door without opening it. I had only just painted that door.',
    ],
  },
  hexer: {
    title: 'Hexer', subtitle: 'Dead air', author: 'VESTA',
    body: [
      'The Hexer drifts at walking pace behind the line and, about every nine seconds, sends out a pulse. Every tower within ten metres stops for between two and three seconds. So, at closer range, do I.',
      'It carries nothing. Its only task is to make a gap for the others to walk through. Kill it from outside its reach, with Rails, Lances or a Mortar. It has a shield, which an Arc will take away, if the Arc is not one of the things that it has just silenced. Overclock will wake a hushed battery and keep it awake for a few seconds.',
      'I have been asked what it is like. It is not like sleep. I come back in the middle of my own sentence, and everyone has moved.',
    ],
  },
  burrower: {
    title: 'Burrower', subtitle: 'It has not read your maze', author: 'ROOK',
    body: [
      'It has a head like a mining drill, and an attitude to match. The Burrower goes under the road at the gate and stays there until it is a few steps from the Hearth. Everything you built along the way will watch it pass, by which I mean it will watch a furrow.',
      'Only a Quake can reach it down there, and a Quake hits it half as hard again as it hits anything else, which I arranged personally. Once it surfaces it is a walker like the others, and it stays up on the way out, so guns facing home will get a turn.',
      'It hears through its jaw. If you must know how I found that out, I dropped a spanner.',
    ],
  },
  cantor: {
    title: 'Cantor', subtitle: 'The one that speaks', author: 'VESTA',
    body: [
      'It is the size of a chapel, and there are organ pipes grown out of its back. When the Chorus wishes to say something aloud, it says it with this. A Cantor carries three cores, and it has never been seen to hurry. With each core that it takes it walks more slowly still, so a Cantor on its way out is not yet a Cantor that has escaped.',
      'It is shielded, and the shield is renewed at each stage of its injury, along with a call for escorts. Plan for all of the stages. Keep an Arc or two charged for the shield, keep your strongest strike for the moment that the shield falls, and do not let it reach the cage with nothing in its hands.',
      'It will talk to you while you are killing it. It will be courteous. I advise answering, if only because it so plainly expects you to, and it seems to do no harm.',
      'Destroying one does not destroy the voice. It said so itself, with what I can only call good humour.',
    ],
  },
  seraph: {
    title: 'Seraph', subtitle: 'Asleep above Hearth Nine', author: 'ATLAS',
    body: [
      'Six wings, and a ring of crystal that hangs behind the head without touching it. The Seraph had been circling in its sleep above Hearth Nine for nine years when we arrived. There is a groove in the clouds.',
      'It drops silence. Every eight seconds or so the ring flares and the towers beneath it stop. A battery built all in one place will go quiet all at once. Spread the missiles out, so that there is always one that it is not above.',
      'It can carry two cores, and leave by a road that you cannot block, though each core weighs on its wings. Javelins first, Arcs for the shield, and everything else that can look up.',
      'I had thought that it was guarding the place. Now I think that it had simply been told to wait there, and that nobody had thought to go back and tell it to stop.',
    ],
  },
};
