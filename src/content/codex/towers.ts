/** Codex: the eleven towers. Filed by ROOK, who built them, with other hands in the margins. */
import type { TowerKind } from '../../core/types';
import type { CodexEntry } from '../types';

type TowerEntry = Pick<CodexEntry, 'title' | 'subtitle' | 'body'> & { author?: string };

export const TOWER_ENTRIES: Record<TowerKind, TowerEntry> = {
  sentry: {
    title: 'Sentry', subtitle: 'The one you can afford',
    body: [
      'Twin autocannon on a swivel ring. It shoots at whatever is nearest to being a problem, on the ground or off it, and it does so four times a second until somebody tells it to stop. I have built over two thousand of them. No two squeak in quite the same place.',
      'Every round is small. Against anything soft, that hardly matters, because there will be another one along directly. Against armour it matters a great deal: each round pays the plate\'s toll separately, and most of them cannot. If a Husk is walking through your fire as if it were weather, the gun is not broken. You have brought the wrong gun.',
      'Give a Sentry a long straight to look down. It is not there to win. It is there so that nothing gets through while you are saving up for the thing that will. By Mark Three it has four barrels and something close to a personality.',
    ],
  },
  scorch: {
    title: 'Scorch', subtitle: 'Plasma applicator, short range',
    body: [
      'A pressure vessel, a nozzle and a bad idea, properly maintained. The Scorch lays a cone of burning plasma over everything in front of it at once, and what it touches goes on burning after it has walked away. Plates do not count for much. Heat does not queue.',
      'Its reach is poor. It cannot look up. Put one on a long straight and it will spend its life watching things arrive. Put it on the inside of a tight bend, where a crowd has to slow, bunch and turn, and it will pay for itself before lunch.',
      'It is the only thing I build that people warm their hands on. There is a sign. Nobody has ever read the sign.',
    ],
  },
  lance: {
    title: 'Lance', subtitle: 'A short temper with a long fuse',
    body: [
      'Seven lenses in a gimbal fork, focused on one point. The beam starts at a respectable heat and climbs for as long as it holds the same target, up to about two and a half times where it began. If the target dies, ducks out of range or is swapped for another, it begins again from cold.',
      'So the art is in giving it something worth finishing. Husks. Crushers. Anything that walks slowly toward you and expects to be all right. Swarms are wasted on it, and so is it on swarms. A Stasis field nearby buys it the seconds that it needs.',
      'Armour does nothing to a beam. Shields do: half of the energy goes nowhere useful until they are down. Bring an Arc, let the coil open the door, then let the Lance walk in.',
    ],
  },
  stasis: {
    title: 'Stasis', subtitle: 'It makes things late',
    body: [
      'Three arms around a suspended ring, turning slowly. Inside the field, everything belonging to the Chorus takes longer to happen: walking, flying, running away with your property. It does no damage of any kind. I have had complaints about that from people who had not read the word "stasis".',
      'Think of it as a multiplier. A stretch of road inside the field is a longer road, and every gun that covers it gets those extra seconds free. Overlapping two fields does not make anything slower. The stronger one wins and the other one hums along.',
      'The very large forms shrug off about half of the effect. Half is still half.',
    ],
  },
  rail: {
    title: 'Rail', subtitle: 'It goes through things. Several, if they queue',
    body: [
      'Two rails, a bank of capacitors, a slug about the size of a loaf. It fires once every three seconds or so and it turns like a door in a bank vault. In exchange, the slug does not stop at the first thing it hits, and armour ends up as a sort of rumour.',
      'Point it along the road and not across it. A Rail looking down twenty metres of straight will go through three of them with one shot, and through eight by Mark Three. The same Rail looking at the road from the side will hit one Thrall, very hard, which is poor value and also slightly embarrassing for the Thrall.',
      'By Mark Three it ignores plate altogether. I built that one in a week without sleeping, which for me is all of them, but it felt longer.',
    ],
  },
  quake: {
    title: 'Quake', subtitle: 'A very large hammer',
    body: [
      'A piston, a frame and a plate. It picks the hammer up and it puts the hammer down, and everything on foot within ten metres feels it and loses a step. It does not aim. It does not need to.',
      'It is the only tower that can touch a Burrower on its way in. Everything else has to wait politely for the thing to surface beside your cage, by which point politeness is no longer the issue. One Quake near the Hearth. Always. I will not be taking questions.',
      'It is useless against flyers and nearly useless against anything that hovers. Do not store glass near it. Do not store anything near it that you have feelings about.',
    ],
  },
  mortar: {
    title: 'Mortar', subtitle: 'Enormous range, no manners up close',
    body: [
      'The Mortar throws a shell of bottled plasma most of the way across the map. The shell is in the air for a second or two. This gives the target time to move, and it gives you time to wonder whether you should have built a Stasis. You should have.',
      'There is a dead circle around it, ten metres in every direction, where it cannot drop a shell at all. Keep it well back from the road and let something shorter-tempered deal with visitors.',
      'It is at its best on slow, thick crowds, and there is nothing better for opening a Brood at a civilised distance. It does not do Darts. By the time the shell lands, a Dart is a memory.',
    ],
  },
  javelin: {
    title: 'Javelin', subtitle: 'For things that have started looking down on you',
    body: [
      'A box of missiles and a dish that spins. It locks several flyers at once, gives each of them a missile, and reloads while they think about it. It will not fire at anything on the ground. That is the design, and it says so on the side in letters as tall as my patience.',
      'Mark Three will condescend to shoot at walkers, at a bit over half strength. Consider it a favour.',
      'Flyers do not use the road, so do not put it by the road. Look up where the air lane runs, find the last third of it, and build there. If nothing has flown at you yet, build one anyway. The Chorus notices when you have forgotten the roof.',
    ],
  },
  arc: {
    title: 'Arc', subtitle: 'Stores it up, lets it out',
    body: [
      'Stacked rings on a ceramic post, with a set of spheres going round it for reasons that take a whiteboard. When nothing is happening, the Arc banks charge. When something finally does happen, it spends the lot: lightning, jumping from one body to the next to the next.',
      'Electricity does double to shields. A Warder and its friends, standing close together under one dome, are more or less what it was drawn for. Once the bank is empty it can only fire as fast as it charges, which is ordinary. Space your fights out and it is never ordinary.',
      'It will also make every screen within twenty metres wobble. VESTA says that this is her least favourite tower. She says it very calmly.',
    ],
  },
  beacon: {
    title: 'Beacon', subtitle: 'The only tower that ever improved a neighbourhood',
    body: [
      'A mast, a dish, a ring of soft gold light. The Beacon does five things and none of them is shooting. It strips the cloak from anything that walks into the light. It marks targets, so that everything else hits them harder. It lends some extra range to the towers right beside it. It pays you a little more for whatever dies in view. And VESTA listens through it, so each of the first three gives her a clearer reading of the next wave.',
      'I do not know where the money comes from. I built it, I have read the circuit twice, and I do not know. I have decided to be grateful.',
      'Two Beacons on one spot are a waste of a Beacon. Two Beacons whose circles just overlap are a road with no dark places in it. Shades live in the dark places.',
    ],
  },
  dronebay: {
    title: 'Drone Bay', subtitle: 'Two pilots, no licences',
    body: [
      'A hatch, a pad and, to begin with, two small drones with four fans each. They patrol a wide circle, they go after anything that is carrying a core, and when one of ours is loose on the road they pick it up and tow it home at twice the speed it would manage alone. By the end of the upgrade path there are four of them and it is three times the speed.',
      'They are not heavy fighters. If you are relying on drones to stop the wave, then something has gone wrong earlier. What they do is turn a core that was nearly lost into one that was nearly lost for only eleven seconds.',
      'They do not have any capacity for affection. I have checked the firmware. They do line up on the edge of the pad when I walk past, and I have not been able to find the line of code for that.',
    ],
  },
};
