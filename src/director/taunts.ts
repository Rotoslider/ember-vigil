/**
 * The Cantor's lines, keyed by situation. Voice: patient, polite, many-voiced "we"; it admires
 * the Warden, never swears, never shouts. Short enough to be spoken in under ten seconds.
 */
import { hashString } from '../core/util';

export const TAUNTS = {
  opening: [
    'Good evening, Warden. We heard your fire from very far away. May we come in?',
    'We begin softly. It is only courteous to let you hear the melody first.',
    'A new Hearth, a new Warden. We are so pleased to meet you both.',
    'Please, build. We learn so little from an empty field.',
  ],
  generic: [
    'We have all the time you have, Warden, and then a little more.',
    'Another verse. Do stop us if you have heard it.',
    'We are not angry. We would like that to be understood.',
    'You are holding something that belongs in the song. We will ask again.',
    'Every one of us you silence is remembered by the rest. It makes for a full evening.',
    'We listened to the last verse twice. You were very good in it.',
  ],
  kinetic: [
    'So many small, quick stones. We have grown a thicker skin for you.',
    'Your guns speak all at once and say one thing. We have stopped listening.',
    'Rain on a roof, Warden. That is what your bullets have become to us.',
    'You count your shells. We count our plates. Shall we compare?',
  ],
  energy: [
    'You write with light. We have brought something to read it by.',
    'Such steady beams. We would hate to stand in them unveiled.',
    'Your light is lovely, Warden. We have learned to wear it.',
  ],
  thermal: [
    'You keep a warm house. Those who come next do not burn so easily.',
    'Fire was our first teacher. We were attentive students.',
    'We felt the heat at your door, so we have sent those who do not mind it.',
  ],
  explosive: [
    'Your shells land where we were. We find that rather sad.',
    'So much thunder, Warden, and so late. We shall simply walk faster.',
    'You aim at crowds. This time we have not sent you one.',
  ],
  electric: [
    'We have tasted your lightning. The heavier voices hardly noticed.',
    'You pluck our shields like strings. Very well. We come without them.',
    'Your storm leaps from one of us to the next. We will stand further apart.',
  ],
  seismic: [
    'You strike the ground so faithfully. Some of us never touch it.',
    'The earth is yours, Warden. We will use the air just above it.',
    'We felt your hammers and lifted our feet.',
  ],
  noAir: [
    'You look at the ground so diligently. Has no one shown you the sky?',
    'A fine house, Warden. You seem to have forgotten the roof.',
    'We looked for a gun that looks up. We are still looking.',
    'Some of us have wings. It seemed impolite not to mention it.',
  ],
  skyguard: [
    'So many eyes on the clouds. We shall walk, then, and not trouble them.',
    'You have bought the whole sky. We will be content with the floor.',
  ],
  lane: [
    'One gate is a graveyard. The other, we notice, is only a gate.',
    'You have been waiting for us at the wrong door. We did not like to say.',
    'We counted our dead by the road they took. It was very instructive.',
    'So much iron on one side of the house. It must be draughty on the other.',
  ],
  killzone: [
    'There is a place in your maze where we stop singing. We shall find a way around it.',
    'You have built one very good corner. We admire it, and decline it.',
    'We know the spot where you wait for us. We have marked it, with respect.',
  ],
  loose: [
    'You let an Ember roll across the floor, Warden. Our quickest saw it.',
    'You dropped something. Please, do not get up.',
    'A core on the road is an invitation. We have sent the ones who run.',
  ],
  slow: [
    'You ask us to slow down. We asked ourselves, and we would rather not.',
    'Your cold little field holds us like honey. This verse is quicker.',
    'You have stretched our minutes. We shall take them back at a sprint.',
  ],
  stealth: [
    'You did not see the last of us arrive. We thought you should know.',
    'We have sent some quiet voices. You may not notice them at first.',
    'Count us carefully, Warden. Then add a few.',
  ],
  cluster: [
    'Your towers stand so close together. It is easy to hush a choir.',
    'All your best voices in one room. We need only close the door.',
  ],
  keyTower: [
    'One of your machines does all the singing. We would like a word with it.',
    'We have a favourite among your towers. It will be quiet for a moment.',
  ],
  worked: [
    'That last approach pleased us. We hope you will not mind an encore.',
    'Something of ours nearly reached you. We are sending it more company.',
    'You flinched at one of us, Warden. We were taking notes.',
  ],
  memory: [
    'We have met before, you and I. You still build the same way.',
    'We remember the last Hearth. You remember it too, we think.',
    'An old opponent is a kind of friend. We kept your place in the song.',
  ],
  hoard: [
    'You are saving your flux. For whom, Warden? We are already here.',
    'Such a careful purse. We will not tell anyone how it ended.',
  ],
  losing: [
    'You are very good at this. We say so in every voice we have left.',
    'Not one Ember. We confess to a certain admiration, and a certain hunger.',
    'You have given us silence after silence. We are learning from each one.',
  ],
  winning: [
    'It is brighter in here already. Thank you for the Embers.',
    'The ones you lost are singing now. They ask after you.',
    'Fewer lights in your window tonight, Warden. We did not mean to stare.',
  ],
  lastCore: [
    'One Ember. We will carry it so gently you will hardly feel it go.',
    'You have a single light left, and we have so many hands.',
    'Hold it close, Warden. We would, in your place.',
  ],
  boss: [
    'We have asked our loudest voice to attend. Please do stand.',
    'You have earned an audience, Warden. It is coming up the road.',
    'This one does not hurry. It has never needed to.',
  ],
  final: [
    'This is the last verse. Whatever happens, you were wonderful company.',
    'Everything we learned from you, Warden, is walking toward you now.',
    'We are nearly at the end. Would you like to keep the fire, or join it?',
  ],
} as const satisfies Record<string, readonly string[]>;

export type TauntKey = keyof typeof TAUNTS;

/**
 * Deterministic choice that walks through a pool as the mission goes on, so a situation that
 * persists for several waves does not repeat a line until the pool is exhausted.
 */
export function pickTaunt(key: TauntKey, missionId: string, waveIndex: number): string {
  const pool: readonly string[] = TAUNTS[key];
  return pool[(hashString(`${missionId}:${key}`) + Math.max(0, Math.floor(waveIndex) || 0)) % pool.length];
}
