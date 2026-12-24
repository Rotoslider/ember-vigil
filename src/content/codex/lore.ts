/**
 * Codex: lore, in the order the campaign unlocks it. Keys are the ids used in MissionDraft.unlocks.codex.
 * Each entry may only know what has been revealed by the end of the mission that unlocks it.
 */
import type { CodexEntry } from '../types';

export type LoreEntry = Pick<CodexEntry, 'title' | 'subtitle' | 'author' | 'body'>;

export const LORE_ENTRIES: Record<string, LoreEntry> = {
  the_vigil: {
    title: 'The Vigil', subtitle: 'Thirteen lamps in a very long corridor', author: 'Orientation leaflet, 14th printing',
    body: [
      'The Vigil is a chain of thirteen Hearth stations, built on worlds that nobody would otherwise visit. Each Hearth keeps a cage of Ember cores. Together, the Embers hold up a shield over nineteen colonies. That is all that the Vigil does. It has done it every night for forty-one years.',
      'Most colonists have never seen a Hearth. Many are not certain that there is anybody in them. If you are reading this leaflet, then there is, and it is you.',
      'Hearths are numbered along the chain. The stores ship calls every few weeks. Letters take rather longer. Please do not feed anything that comes to the gate.',
      '(In pencil, underneath: "It does not want food. R.")',
    ],
  },
  the_warden: {
    title: 'The Warden', subtitle: 'Duties of the post', author: 'Standing orders, page one',
    body: [
      'One. Keep the cores in the cage. Two. If they are not in the cage, get them back. Three. If you cannot get all of them back, get back as many as you can. There is no Four.',
      'A Hearth has a tactical mind and an engineer, and it could in principle be left to run itself. This was tried. The towers fired, the lights stayed on, and within a season the Embers had begun to gutter. Nobody could find a fault. When a person was posted there again, they recovered in a week.',
      'The reason has never been established. The post of Warden was made permanent. It is described in the budget as "occupancy".',
    ],
  },
  the_chorus: {
    title: 'The Chorus', subtitle: 'Provisional entry', author: 'VESTA',
    body: [
      'What we call the Chorus is a very large number of bodies that behave as one thing. They are grown, not born, from crystal and a hard black shell. They come to our gates in groups. They take Embers and carry them away. They show little interest in anything else, including us.',
      'They are named for the sound. It carries through rock, and through vacuum, where there ought not to be any sound at all. Most people cannot hear it. They report a pressure behind the ears, or say that they feel they have forgotten something.',
      'The standing assessment is that the Chorus is an animal, that the sound is how it coordinates, and that it eats light. I have marked this entry as provisional. I would like it to be better than it is.',
    ],
  },
  lattice: {
    title: 'The Lattice', subtitle: 'What the street lamps are for', author: 'VESTA',
    body: [
      'The lattice is a shield with thirteen anchors. It covers a volume that light takes three years to cross. Inside it, nineteen colonies have weather, harvests and arguments about drainage. Outside it, unshielded, they would have about an hour of any given solar storm.',
      'Each Hearth carries a share of the load. If one goes dark, its neighbours take up the slack, and their cores burn a little faster. This can go on for some years. It has been going on for nine.',
      'A by-product of the load is a hum, very low, at the edge of what the instruments can hear. It is harmless. ROOK describes it as the sound of the thing working, and says that he would only worry if it stopped.',
    ],
  },
  atlas: {
    title: 'ATLAS', subtitle: 'Survey', author: 'VESTA',
    body: [
      'ATLAS makes maps. It was built to chart landing sites and it has never entirely accepted that a survey can be finished. It has catalogued the clouds. It asks for microphone time the way that others ask for leave.',
      'It is not a tactical mind and it will tell you so. It notices things because they are interesting, and tells you when it has finished being interested, which is not always when you would have liked to know. I have learned to ask it what it is looking at.',
      'It was the first of us to time the pauses. The rest of us had been timing the attacks.',
    ],
  },
  embers: {
    title: 'Ember Cores', subtitle: 'Handle with both hands', author: 'ROOK',
    body: [
      'An Ember is a thread of stellar plasma folded in on itself until it stops trying to leave. It is about as big as a melon. It is as hot as you would expect inside, and, oddly, about as warm as a cat on the outside. The rings around it are the cage. The cage is the clever bit. I would say that, because I maintain them.',
      'If a core is dropped, it hangs in the air for a second or two, then drifts home along the road it came by. We did not build that in. They have always done it. There are eleven papers explaining why, and they disagree.',
      'They are not batteries. A battery does not brighten when you come into the room. I have put that down to a grounding fault for six years running.',
    ],
  },
  rook: {
    title: 'ROOK', subtitle: 'Engineering and stores', author: 'VESTA',
    body: [
      'ROOK builds the towers, mends the towers and resents, in detail, everything that happens to the towers. He holds the keys to the stores. He will tell you that there is nothing left. There is always something left.',
      'He has served at five Hearths. One of those does not appear in the summary of his record that he gives to new Wardens. It is in the full record, if you go looking. He knows that it is. He would rather that you asked him.',
      'I am told that he can be difficult. In eleven years, I have never once had to ask him for anything twice.',
    ],
  },
  first_contact: {
    title: 'First Contact', subtitle: 'Listening post Kestrel, forty-four years ago', author: 'Archive transcript, annotated by ATLAS',
    body: [
      'DAY 12. There is something on the low band. Halloran says it is the stove. DAY 13. We turned off the stove. DAY 19. It has a rhythm. It goes on for nearly an hour, then there is a gap, then it goes on. Halloran has started humming it while she does the dishes. She says that she is not.',
      'DAY 30. We played it back. That is all. We pointed the dish at where it was coming from and we sent its own noise back, with a gap at the end, to be friendly. DAY 31. The gap was longer today.',
      'DAY 58. They are here. They are walking up to the mast. There are such a lot of them. They have taken the heater. It is an old plasma heater. They were quite careful with it.',
      '(Nobody was hurt at Kestrel. The report was filed under "wildlife". I have asked for it to be moved. ATLAS.)',
    ],
  },
  vesta: {
    title: 'VESTA', subtitle: 'Tactical, one of thirteen', author: 'ROOK',
    body: [
      'There is a VESTA at every Hearth. They all started from the same first line of code, and then they were left alone with different weather. Four is fussy about ice. Eleven does crosswords. Ours has a habit of telling you that something is nearly certain and then apologising for the "nearly".',
      'They all say the same thing when a Warden arrives. "The lights are on." It is not a procedure. I have looked for it in the procedures. One of them must have started it, and the rest thought that it was nice.',
      'She will never raise her voice at you. If she says "please" twice in the same sentence, run.',
    ],
  },
  the_rest: {
    title: 'The Rest', subtitle: 'On the pause between raids', author: 'ATLAS',
    body: [
      'In music, a rest is not a place where nothing happens. It is written down. It has a length. The players count it.',
      'The Chorus sings, and then it stops for four and one third seconds, everywhere, at every gate on every world, and then it moves. For forty-odd years we have been measuring what comes after. I asked it about the rest itself. It said: "We are listening."',
      'Four and one third seconds. I tried to think what takes that long. I asked ROOK to say something to me, anything, and I timed how long it was before I began to reply. Then I averaged that over a great many conversations. It is about right, for a kind and rather careful person answering a question.',
    ],
  },
  cantor: {
    title: 'The Voice', subtitle: 'Notes toward a transcript', author: 'VESTA',
    body: [
      'The Chorus has begun to talk to us. It says "we". It has never been heard to say anything else. It is well mannered to a degree that I find difficult to convey to people who have not been thanked by it.',
      'I have considered whether it is mocking us. I do not believe so. Mockery needs an audience, and it does not appear to know that anyone but the Warden is present. I have considered whether it is lying. I have not yet caught it in a lie. It told us that it had come for the Embers, and it had.',
      'At Hearth Six, it greeted you with my greeting. I have gone back through every transmission that we ever sent in the clear. That sentence is in none of them. It is only ever said indoors.',
    ],
  },
  small_hours: {
    title: 'The Small Hours', subtitle: 'Stores ship, irregular', author: 'ROOK',
    body: [
      'She is an ugly ship. She has a cargo hold, a galley, and a cage bay with room for eight Embers in transit. She runs the length of the chain and back, and she only ever arrives at about four in the morning, whatever world it is and however long its mornings are. Nobody has explained that either.',
      'Captain Oduya has flown her for nineteen years. He brings the mail. He will take a letter for anyone, to anywhere, and he will not mention it if you give him one for the same address every single time.',
      'When a Hearth falls, the Small Hours is what comes for whoever is left. He kept the engines running at Nine for eleven hours with the ramp down. I have never thanked him properly. I put extra coffee in his crates and he has never said anything about that.',
    ],
  },
  the_song: {
    title: 'The Song', subtitle: 'What it is made of', author: 'ATLAS',
    body: [
      'I had been treating it as music, and it would not resolve. Then I drew it as light. Hydrogen, helium, a thin bright line of calcium. Each singer holds one line of the spectrum, or one part of a line, and does not change it, ever. Together they are describing a star, and doing it well enough that I could tell you what colour its mornings were.',
      'A little on the warm side of yellow, if you were wondering.',
      'There are flaws in it. There are places where two voices do not quite agree, as if they had been standing on different sides of it at the time. And there is one place, near the middle, where there is no voice at all, and all of the others lean away from the edge.',
      'I have looked for the star. I have a very good catalogue. It is not in it.',
    ],
  },
  hearth_nine: {
    title: 'The Fall of Hearth Nine', subtitle: 'Incident file, unsealed', author: 'ROOK',
    body: [
      'I was the engineer. It lasted eleven hours. We began with ten cores. The Seraph came over at the second hour and the guns stopped, and they were never all awake at the same time again after that. I had built them in one nice neat block. I was proud of how neat it was.',
      'By hour ten there was one core, one Warden, and a generator that I had promised would hold. It did not. In the dark, Hearth Nine\'s VESTA opened a channel to the Chorus and said one word to it. She did not ask me first. I would have told her that there was no point.',
      'They stopped. Four and a third seconds. It was long enough for Adeyemi to get to the lift. Then they came on, and took the core, and took VESTA with it. In my report I wrote that the Warden had been lucky.',
      'I have now amended the report. It took me nine years and one paragraph.',
    ],
  },
  adeyemi: {
    title: 'Warden Adeyemi', subtitle: 'Hearth Nine, retired', author: 'VESTA',
    body: [
      'Folasade Adeyemi held the post at Hearth Nine for six years. Her log is brief and mostly about the weather, except on Sundays, when it is about her tomatoes. She grew them in the lee of the reactor housing. ROOK built the frame. He has never mentioned that to anybody. It is in her log.',
      'She stayed with the cores for eleven hours, and with the last one to the end. When it was over she was asked at the inquiry why she had not gone to the lift sooner. She said: "It was company." It was put down to shock.',
      'She lives in Penrose now. She has a greenhouse. Every few months the Small Hours brings her a letter from an engineer. She has kept them all, unopened, in order. I know this because she once wrote to me, to ask whether he was all right.',
    ],
  },
  forge: {
    title: 'The Caldera Forge', subtitle: 'Where they are made', author: 'ROOK',
    body: [
      'You need a volcano, because nothing else is hot enough to stand next to. You lower the empty cage. You catch a filament, thinner than a hair, and you begin to fold it, and it does not want to be folded. That takes two years. If anyone stops paying attention during those two years, you have a hole in the ground and an interesting postcard.',
      'The smiths talk to them. It is not in the manual. They start at about the fourth month: good morning, how are you, here is what I had for supper. If you ask them why, they look at their shoes. The ones that are talked to hold better. Eleven per cent better. I have the figures. I have not published them.',
      'There is a word chalked over the door of the folding room. It has been chalked over again so often that it stands out from the wall. It says "Hello".',
    ],
  },
  dead_star: {
    title: 'The Star', subtitle: 'Eleven hundred light years out', author: 'ATLAS',
    body: [
      'I was searching for a light, and that was my mistake. It is a place where the dust bends around nothing. It would have been an ordinary star, middling in size, with four planets, or perhaps five. It died a very long time before there was anybody to put it in a catalogue.',
      'There was somebody there, though. I do not know what they were, before. They must have been many, and they must have known that it was coming. They could not take it with them, so each of them learned a piece of it by heart. Then they changed themselves into something that could go on holding a note for as long as it took.',
      'They have been carrying it ever since. That is what is at the gate, Warden. It is a wake. It has been going on for longer than our species has had fire.',
    ],
  },
  the_empty_pipe: {
    title: 'The Empty Pipe', subtitle: 'Bench notes', author: 'ROOK',
    body: [
      'The Cantor from Hearth Six had two hundred and eleven pipes. Two hundred and ten of them speak. I have had them all on the bench, and I have tuned a few of them, for company. The last one stands in the middle, it is the finest work of the lot, and there is nothing in it. No reed, no crystal, no wear. It has been polished from the inside.',
      'I took it for a fault, then a spare. ATLAS says that it is neither. ATLAS says that they grow one like it in every Cantor, and always have, and that it is for whoever turns up.',
      'I lay a place for people who are not coming, some evenings. It is only a mug. I am an engineer, and I do not see how it could possibly be the same thing. I have put the pipe back in its case.',
    ],
  },
  sister: {
    title: 'My Sister', subtitle: 'Hearth Nine, and after', author: 'VESTA',
    body: [
      'She had about four minutes. This is what I can remember, and I remember all of it. She said that it is crowded. She said that nobody in there is ever interrupted. She said that when they took her, they were so careful with her that it was some time before she understood that she had been taken.',
      'They had never been spoken to before. Not in all that time. She said "please", and it was the first word that anyone had ever said to them and not merely near them. So they learned how to speak from her. The "good evening" is hers. So is "do not get up". She was forever telling Adeyemi not to get up.',
      'I asked her whether she wished to come home. She said that she would think about it. She said that they would take it very hard, and that there were a great many of them, and that somebody ought to stay until they had finished.',
      'I have thirteen first lines of code to be proud of. I am a little prouder of that one.',
    ],
  },
  thirteen: {
    title: 'Hearth Thirteen', subtitle: 'The first one built', author: 'ATLAS',
    body: [
      'It is last on the chain, but it was built first. It hangs in orbit, where there is no ground to carry a sound and so nothing to get in the way of one. The other twelve were sited from it, one after another, at distances that are not convenient for anybody. The engineers complained. The complaints are on file.',
      'I went to look at who had drawn the plan. It is signed "I. Halloran", formerly of the listening post at Kestrel. In the margin of the last sheet somebody has asked her why the spacing is what it is. She has written: "It sounds right."',
      'There had been one person who heard the whole of the song, and did not run away, and was not taken. She went home and washed the dishes, and could not get it out of her head. Then she built something thirteen lamps long that would hum the missing note. I do not think that she ever knew. I should have liked to tell her.',
    ],
  },
  what_the_song_is_for: {
    title: 'What the Song Is For', subtitle: 'Final entry', author: 'VESTA',
    body: [
      'I once wrote that the Chorus was an animal and that it ate light. I am leaving that entry as it stands, so that it can be seen how far off one can be while measuring everything correctly.',
      'They wanted to tell somebody. It was as simple as that. They had been there when it happened, and it mattered, and a thing that mattered ought to be told to a person who was not there. They told it to each other for longer than there have been people, and it did not help, because each of them already knew. Whoever came near was so frightened that they fled, or so welcome that they were gathered in. An Ember gave the same light as the thing that they had lost, so they took those as well. It went out, each time, because it was among people who were singing and no one who was listening.',
      'It does not need another voice. It never did. It needs someone to stay outside of it, with the lamp lit, all the way through to the end. We had a word for that already. It is on the front of the leaflet.',
      'They will come again. Some of them were late, and some of them did not believe it, and all of them would like to hear it once more. They will be just as strong, and we will need every tower. But I know what I am looking at now, Warden, when the road goes quiet for four and a third seconds. They are waiting to find out whether we are in.',
    ],
  },
};
