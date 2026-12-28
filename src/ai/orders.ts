/**
 * Orders: strict validation of advisor commands, and two readers of the Warden's own words. plainOrder() takes a message only when
 * every word of it is accounted for, and then it is the order: a language model may fill in what the words leave open, and adds
 * nothing. parseOrder() goes by keywords, for when there is no model.
 */
import type { AdvisorCommand } from '../core/ai';
import { ABILITY_KINDS, ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import type { AbilityKind, TowerKind } from '../core/types';
import { ABILITIES, ENEMIES, TOWERS } from '../data';
import type { DigestTower, GameDigest } from './digest';
import { areaOf, locate, placeName, resolveNear, towersAt } from './digest';
import { many } from './nemesis';
import { compass, finite, isObject, oneOf, plain } from './text';

export const MAX_COMMANDS = 4;
const SPEEDS = [1, 2, 4];

export interface CheckedCommands {
  commands: AdvisorCommand[];
  /** Player-readable reasons for commands that were dropped, e.g. "a Rail costs 300 flux and we have 120". */
  refused: string[];
}

/** Questions never spend flux: "what should I build?" must not build anything. */
const ADDRESS = /^(?:(?:hey|hi|hello|ok(?:ay)?|yes|no|well|so|and|but|now|then|please|vesta|rook|tell me|remind me)\b[\s,.!:-]*)+/i;
/** "If we have enough flux, build a Rail": an order, and the game checks the flux anyway. */
const IF_FLUX = /^if (?:we|i) (?:have(?: got)?(?: (?:enough|the|that much))?(?: (?:flux|money|funds))?|can afford (?:it|one|that|them))(?: for (?:it|that|one|them))?[\s,]+(?:then\s+)?/i;
const ASKS_FIRST = /^(?:\w+,\s+)?(?:what|which|where|why|how|when|who|whose|should|shall|if(?! (?:possible|you (?:can|please)|we can)\b))\b|\b(?:should|shall) (?:i|we)\b/i;
/** "Can you build a Rail?" is an order, "can you see the Rail?" is not. */
const POLITE_ORDER = /(?:^(?:can|could|would|will)|,\s*(?:please\s+)?(?:can|could|will)) you\b(?! (?:tell|explain|describe|remind|say|think|advise|recommend|suggest|rather|prefer|see|hear|afford|still|ever|even)\b)/i;
/**
 * "Can I have another Sentry at the Hearth?", "Could we put a Scorch by the gate?", "Can we pause for a moment?": asking for a thing,
 * or for the clock to be stopped, is ordering it. "Can we afford a Rail?" and "Can we upgrade the Sentry?" are questions.
 */
const POLITE_WE = /^(?:can|could|may|might) (?:i|we)(?: please)? (?:have|get|put|pause|unpause|resume|continue|speed (?:this|it|things|up)|slow (?:this|it|things|down)|go (?:faster|slower))\b/i;
/** "Upgrade the Lance, ok?" */
const POLITE_TAG = /[\s,](?:please|ok(?:ay)?|all ?right|would you)\s*\?$/i;
/** "Have the Sentry hold fire" is not a question; "have we lost a core" is. */
const ASKING = /^(?:\w+,\s+)?(?:does|did|is|are|am|was|were|any|can|could|will|would|may|might|must|do (?:i|we|you|they|the|any|these|those)|has (?:i|we|you|they|it|the|any|this|that|these|those)|have (?:i|we|you|they))\b/i;
const ORDER_VERB = 'build|place|put|make|drop|add|upgrade|improve|sell|scrap|dismantle|salvage|recycle|refund|remove|get rid|take down|tear down|fire|use|activate|pause|resume|start|send|call|speed|slow|focus|show';
const IMPERATIVE = new RegExp(`^(?:(?:just|first|quickly|go ahead and|let['’]?s)\\s+)*(?:${ORDER_VERB})\\b`, 'i');
const lead = (sentence: string): string => sentence.trim().replace(ADDRESS, '').replace(IF_FLUX, '');

function asks(sentence: string): boolean {
  const t = lead(sentence);
  if (ASKS_FIRST.test(t)) return true;
  if (POLITE_ORDER.test(t) || POLITE_WE.test(t) || POLITE_TAG.test(t)) return false;
  return ASKING.test(t) || /\?[!?"')]*$/.test(t);
}

/** What is left to obey: next to a question, only sentences that are plainly orders ("Build a Sentry. What else do we need?"). */
function orderPart(text: string): string {
  const all = text.split(/(?<=[.!?…])\s+|\n+/).filter((s) => s.trim());
  if (!all.some(asks)) return text;
  return all.filter((s) => { const t = lead(s); return !asks(s) && (IMPERATIVE.test(t) || POLITE_ORDER.test(t) || POLITE_WE.test(t)); }).join(' ');
}

export function isQuestion(text: string): boolean {
  return orderPart(text).trim() === '' && text.trim() !== '';
}

/** What a Warden may order that there is no command for: "Cancel that", "Move the Scorch", "Set the Sentry to the strongest". */
const NO_COMMAND = /^(?:(?:just|first|quickly|go ahead and|let['’]?s)\s+)*(?:cancel|undo|abort|revert|move|relocate|shift|swap|replace|exchange|set|change|switch|target|aim|tell|rotate|repair|rewind|restart|open|close|give|let|turn|stop)\b/i;

/** "I want a Scorch at the Hearth", "We need another Lance". Not "I want to thank you for the Scorch". */
const WISH = /^(?:i|we) (?:want|need|would like|['’]d like)\b(?! to\b)/i;

/** A message that begins with what to do or what is wanted: "Build a Sentry by the gate", "ROOK, could you upgrade the Lance?", "Cancel that", "I want a Scorch at the Hearth". */
export function isOrder(text: string): boolean {
  const t = lead(text);
  return !isQuestion(text) && (IMPERATIVE.test(t) || POLITE_ORDER.test(t) || POLITE_WE.test(t) || NO_COMMAND.test(t) || WISH.test(t));
}

/** Thanks and praise: "Thanks, both", "Well played", "Good, that Sentry will make a difference". Not "Good. Now build a Sentry". */
const THANKS = /^(?:thanks|thank you|cheers|much obliged|good|great|nice|lovely|perfect|excellent|brilliant|splendid|wonderful|marvellous|well done|well played|nicely done|not bad|that will do|that is better|that helps)\b/i;
export function isRemark(text: string): boolean {
  const t = THANKS.test(text.trim()) ? text.trim() : text.trim().replace(ADDRESS, '');
  if (!THANKS.test(t) || isQuestion(text)) return false;
  // Nothing in it goes on to an order: "Good, do it", "Great, now the other one", "Thanks, another one there".
  if (/\b(?:now|next|then|also|too|and|but|another|one more|more|again|same|the other|do it|do that|do so|go ahead|go on|yes)\b/i.test(t.replace(THANKS, ''))) return false;
  return t.split(/[,.;:!]+/).slice(1).every((part) => {
    const s = part.trim().replace(ADDRESS, '');
    return !(IMPERATIVE.test(s) || POLITE_ORDER.test(s) || POLITE_WE.test(s) || NO_COMMAND.test(s) || WISH.test(s));
  });
}

/** A message about where to look: "Show me what the Lance is doing". "Focus fire on the thieves" is not one. */
const LOOKS = /\b(?:show|look|see|view|camera|where|find|zoom|watch|take me|go to|jump to|centre|center|focus on|focus the (?:camera|view))\b/i;
export const isLook = (text: string): boolean => LOOKS.test(text);

const anyOf = (words: readonly string[]): string => words.map((w) => w.toLowerCase()).join('|');
const TOWER_ONE = `(?:${anyOf([...TOWER_KINDS, ...TOWER_KINDS.map((k) => TOWERS[k].name)])})`;
const TOWER_WORD = `(?:${anyOf([...TOWER_KINDS, ...TOWER_KINDS.map((k) => TOWERS[k].name)])}|sentrie)(?:e?s)?`;
const ENEMY_WORD = `(?:${anyOf([...ENEMY_KINDS, ...ENEMY_KINDS.map((k) => ENEMIES[k].name)])}|enemy|enemie|flyer|boss|thief|thieve|carrier)(?:e?s)?`;

const SURE = String.raw`(?! (?:wait|hesitate|worry|panic|forget|have|let|mind)\b)`;
/** Whatever follows is what the Warden does not want. */
const DO_NOT = new RegExp(String.raw`\b(?:do not|don['’]?t|never|no more|no need|stop (?:\w+ing|the)|not (?:to|yet|now|another|the|that|this|an?))\b${SURE}`, 'i');
const NO_SALE = new RegExp(String.raw`\b(?:do not|must not|\w+n['’]t|dont|cant|wont|cannot|never|not|no more|no need|stop|without|instead of|rather than)\b${SURE}`, 'gi');
/** A sale that is thought about, not ordered: "I would sell the Scorch if I were you", "we may have to sell it", "maybe sell the Lance". */
const HEDGE = /\b(?:(?:i|we|you|they|one) (?:would|could|might|may|should|can)\b(?! (?:like|love|appreciate)\b)|maybe\b|perhaps\b|possibly\b|suppose\b|(?:have|has|had|ought|tempted|going|about|planning|thinking|think|consider|considering|wonder|wondering)\b[^,;:]*\b(?:to|of|about|whether|if)\b|if\b)[^,;:]*$/i;

/** Words that only ever mean a sale, and words that are also said of enemies. */
const SALE = /\b(?:(sell|scrap|dismantle|salvage|recycle|refund)|remove|get rid(?: of)?|take down|tear down)\b/gi;

interface Sale {
  /** The word can only mean a sale. */
  plain: boolean;
  /** What is to be sold, as said: "the scorch". */
  object: string;
  /** What was said before it: "The Lance is useless, sell it". */
  before: string;
  /** The order without the sale. */
  others: string;
}

/**
 * Selling is the one order that cannot be taken back, so the Warden's own words must ask for it. "Take down that
 * Husk" and "never sell the Lance" do not, and neither does "I would sell the Lance if I were you": those are `hedged`.
 */
function saleWords(request: string): { asked: Sale[]; hedged: boolean } {
  const t = orderPart(request).toLowerCase();
  const asked: Sale[] = [];
  let hedged = false;
  for (const m of t.matchAll(SALE)) {
    const before = t.slice(0, m.index).split(/[.!?…]\s/).pop() ?? '';
    const no = [...before.matchAll(NO_SALE)].pop();
    if (no) {
      const since = before.slice(no.index + no[0].length);
      // "It does not hit anything, sell it" is over at the comma. "Do not, ever, sell it" is not, unless the "not"
      // has had its verb: "Do not sell the Lance, sell the Scorch".
      const told = /^(?:never|do not|don['’]?t|must not|mustn['’]t)$/.test(no[0]) && !/\b(?:i|we|they|you|it)\s+$/.test(before.slice(0, no.index));
      const over = new RegExp(`${told ? `\\b(?:${ORDER_VERB})\\b.*` : ''}(?:[,;:]|\\bbut\\b)`);
      if (!over.test(since) || /\b(?:or|nor|and)\s*$/.test(since)) continue;
    }
    const after = t.slice(m.index + m[0].length);
    const [object] = after.split(/[,;:.!?…]|\b(?:and|then|but|with|using|by|near|at|before|so|because|for|on|in|to|if|when)\b/);
    const first = new RegExp(`\\b(?:(${ENEMY_WORD})|${TOWER_WORD})\\b`).exec(object);
    if (first?.[1]) continue;
    if (HEDGE.test(before.split(/[,;:]/).pop() ?? '')) { hedged = true; continue; }
    const next = /(?:[,;:.!?…]|\b(?:and|then|but)\b)([\s\S]*)$/.exec(after.slice(object.length))?.[1] ?? '';
    asked.push({ plain: !!m[1], object: object.trim(), before: t.slice(0, m.index), others: `${t.slice(0, m.index)} ${next}` });
  }
  return { asked, hedged };
}
const sales = (request: string): Sale[] => saleWords(request).asked;
/** The Warden spoke of selling without ordering it. The tower is asked about, not sold. */
export const hedgedSale = (request: string): boolean => { const w = saleWords(request); return w.hedged && !w.asked.length; };

/**
 * "every Sentry", "the sentries", "both lances". `loosely`: also "them", "those" and "these", which say several without saying
 * which. That is enough for an upgrade ("upgrade them"), and not for a sale.
 */
export function namesSeveral(request: string, kind: string, loosely = false): boolean {
  const names = [kind, kindOf(kind) ? name(kindOf(kind)!) : kind].map((w) => w.toLowerCase());
  // "One of the Sentries", "two of them": a part, not all of them.
  const t = request.replace(PART_OF, ' ');
  return /\b(all|every|both|each)\b/i.test(t) || (loosely && /\b(?:them|those|these)\b/i.test(t)) || names.some((w) => new RegExp(`\\b${w.replace(/y$/, '(?:y|ie)')}e?s\\b`, 'i').test(t));
}
const PART_OF = /\b(?:one|two|three|four|\d+|either|any|some|none|a couple|a few)\s+of\s+(?:(?:the|my|our|those|these)\s+)?\w+/gi;

/** "Both", "the two by the gate", "two of them": how many towers an upgrade or a sale is for, where the Warden gave the number. */
export function numberSaid(request: string): number | undefined {
  const t = request.toLowerCase();
  if (/\bboth\b|\b(?:the|those|these|them|my|our|other|all) two\b|\btwo of (?:them|those|these|the|my|our)\b|\bthe pair\b|\b(?:upgrade|improve|sell|scrap|dismantle) two\b/.test(t)) return 2;
  return /\b(?:the|those|these|them|my|our|other|all) three\b|\bthree of (?:them|those|these|the|my|our)\b|\b(?:upgrade|improve|sell|scrap|dismantle) three\b/.test(t) ? 3 : undefined;
}
const NUMBER_WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

const DIR = '(?:north|south|east|west|north[ -]?east|north[ -]?west|south[ -]?east|south[ -]?west)(?:ern)?';
/** A gate or the Hearth as the Warden may name it. What that is on this map is for locate(). */
const SPOT = `(?:the |our )?(?:(?:${DIR} )?(?:gate|entrance)(?: [a-z0-9])?|hearth|cores?|cage|base|centre|center)`;
const PREP = '(?:near|by|at|around|beside|close to|next to|on|in front of|outside|behind)';
/** Where a tower may be built: a gate, the Hearth, or beside a tower. */
const SITE = `(?:${SPOT}|(?:the |that |my |our |an? )?${TOWER_WORD}(?: ${PREP} ${SPOT})?)`;
const placeIn = (words: string): string | undefined => /\b(?:near|by|at|around|beside|close to|next to|on)\s+(?:the\s+)?([a-z0-9 -]{2,40})/.exec(words)?.[1];
/** "by the east gate" straight after the tower it tells apart. */
const spotAfter = (rest: string): string | undefined => new RegExp(`^\\s*${PREP} (${SPOT})(?![a-z0-9])`).exec(rest)?.[1];

/** Every way of saying where: "by", "to the left of", "between", "covering". What follows may be a place. */
const WHERE = String.raw`(?:near|by|at|around|beside|close to|next to|on|in front of|in between|inside|outside|behind|between|in|along|past|beyond|opposite|towards?|facing|covering|(?:(?:to|on) the )?(?:left|right|north|south|east|west|front|back|rear) of)`;
/** Ground the game has no name for. A compass word here is one that locate() found no gate for. */
const NO_SUCH_SPOT = /\b(?:left|right|front|back|rear|top|bottom|middle|sides?|corner|edge|flank|high ground|hill|ridge|bend|choke ?point|bridge|road|path|wall|exit|spawn|gates|entrances|north|south|east|west|northern|southern|eastern|western|north[ -]?east(?:ern)?|north[ -]?west(?:ern)?|south[ -]?east(?:ern)?|south[ -]?west(?:ern)?)\b/;
/** "The other gate", "that corner", "the same spot": a place from the talk before, which a model may know. */
const SPOKEN_OF = /\b(?:other|same|that|this|there|here|first|second|third|last|next|far|nearest|closest|opposite|it|them)\b/;

/**
 * The places the Warden's words name: `areas` by the gate or the Hearth they are told by, each with the words for it; `unknown` when
 * a place is named that is not on this map ("on the left", "between the gates", "by the south gate" where there is none), with
 * the words for it.
 */
function sitesIn(words: string, d: GameDigest): { areas: Map<string, string>; landmarks: Set<string>; unknown: string } {
  const areas = new Map<string, string>();
  /** The areas that were named themselves, not by a tower that stands there. */
  const landmarks = new Set<string>();
  let unknown = '';
  const re = new RegExp(`\\b(${WHERE})\\s+((?:(?!\\b${WHERE}\\s)[a-z0-9' -])+)`, 'g');
  for (const m of words.matchAll(re)) {
    const parts = m[2].split(/\b(?:and|then|but|or)\b/).map((s) => s.trim().replace(/^(?:the|that|this|my|our|an?) /, '')).filter(Boolean);
    for (const part of parts.slice(0, /between/.test(m[1]) ? 2 : 1)) {
      const at = locate(part, d);
      if (at) {
        areas.set(areaOf(d, at.at), part.slice(0, 40));
        if (locate(part, { ...d, towers: [] })) landmarks.add(areaOf(d, at.at));
      } else if (NO_SUCH_SPOT.test(part) && !SPOKEN_OF.test(part)) unknown ||= part;
    }
  }
  return { areas, landmarks, unknown };
}

/** Why a place cannot be built at: two gates fit the words ("the gate", "the north gate" with one to the northwest and one to the northeast), or none does. */
function noPlace(near: string, d: GameDigest): string {
  if (!/\b(?:gate|entrance)\b/.test(near) || d.entrances.length < 2) return 'I do not know that place';
  const dir = new RegExp(`\\b${DIR}\\b`).exec(near)?.[0].replace(/[ -]|ern$/g, '');
  return !dir || d.entrances.filter((e) => compass(e.x - d.hearth.x, e.z - d.hearth.z).includes(dir)).length > 1 ? 'I need to know which gate' : 'I do not know that place';
}

/** What kind of order the words are, by their verbs. A command of a kind that the words do not name is not part of the order. */
const B_ANY = 'build|construct|buy';
const B_NEW = 'place|put|add|drop|set up|get|give|make|have';
const COUNT = '(?:a|an|another|one|one more|a second|a new|an extra|two|three|2|3|a pair of|two more|three more|two new|three new|another two|another three)';
/** Words that plainly make a message an order of one kind: only then is a command of another kind held to be outside it. */
/** A new tower: "build", "a Sentry", "two more Scorches". */
const NEW_TOWER = `\\b(?:${B_ANY}|deploy|erect|plant)\\b|\\b${COUNT} (?:[a-z-]+ )?${TOWER_WORD}\\b|\\b(?:more|second|third|extra|new) ${TOWER_WORD}\\b`;
const PLAINLY = {
  // ... or a tower and its place, with nothing before it: "ok, Sentry by the Hearth".
  build: new RegExp(`${NEW_TOWER}|^(?:(?:ok(?:ay)?|yes|well|so|and|now|then|also|just|first|please|quickly|right|fine|vesta|rook)[\\s,]+)*${TOWER_ONE} ${PREP}\\b`),
  upgrade: /\b(?:upgrad\w*|improv\w*|level(?:ling)? up)\b/,
  ability: /\b(?:orbital|overclock|recall|pulse)\b/,
  wave: /\bnext wave\b|\b(?:send|call|bring|start)\b[^.,;]*\bwave\b/,
  speed: /\b(?:pause|unpause|resume|speed|faster|slower)\b/,
} as const;
/** Words that may go with an order of that kind, beside the plain ones: "then go", "hit them with the big laser", "bring the cores back". */
const FAMILY = {
  build: PLAINLY.build,
  upgrade: /\b(?:upgrad\w*|improv\w*|level(?:ling)? up|boost|enhance|strengthen|reinforce|max(?: out)?|better|stronger|harder|mk|mark)\b/,
  ability: /\b(?:orbital|overclock|recall|pulse|strike|laser|beam|ability|abilities|cores?)\b/,
  wave: /\b(?:waves?|send|bring|call|next|start|begin|skip|go)\b/,
  speed: /\b(?:speed|pause|unpause|resume|faster|slower|slow|fast|quick|quicker|hold|freeze|continue|normal|double|triple|half|stop|wait|go|carry on|time)\b/,
} as const;
type Family = keyof typeof FAMILY;
const FAMILY_OF: Partial<Record<string, Family>> = { build: 'build', upgrade: 'upgrade', ability: 'ability', nextwave: 'wave', speed: 'speed', pause: 'speed' };

/** Speeds the game does not have. */
const NO_SUCH_SPEED = /\b(?:half|quarter|triple|treble|three times|3 ?x|0\.5 ?x?|ten times|10 ?x)\b/;
/** Moving and swapping: there is no command for either, and a new tower in place of it is not what was asked. */
const MOVES = /\b(?:move|relocate|shift|reposition|swap|replace|exchange|trade|switch|convert)\b/;

/**
 * "Upgrade the Scorch" with two of them that could be meant: the order does not say which, and the game would choose. "A Scorch"
 * leaves the choice to us. The same for "Put a Javelin beside the Scorch" with Scorches at two places.
 */
export function oneOfSeveral(c: AdvisorCommand, d: GameDigest, request: string): boolean {
  if (c.cmd === 'build') {
    const beside = c.near && !locate(c.near, { ...d, towers: [] }) ? locate(c.near, d) : null;
    const kind = beside ? d.towers.find((t) => t.x === beside.at.x && t.z === beside.at.z)?.kind : undefined;
    // Only where the Warden named that tower as the place. Two at the same gate are one place.
    if (!kind || !new RegExp(`\\b${PREP} (?:(?:the|that|my|our|an?) )?(?:${kind}|${name(kind).toLowerCase()})\\b`, 'i').test(request)) return false;
    return new Set(d.towers.filter((t) => t.kind === kind).map((t) => placeName(d, t))).size > 1;
  }
  if ((c.cmd !== 'upgrade' && c.cmd !== 'sell') || c.which !== 'kind' || !c.tower || namesSeveral(request, c.tower, c.cmd === 'upgrade')) return false;
  // "A Scorch", "one of the Scorches": the choice is left to us.
  const words = [c.tower, kindOf(c.tower) ? name(kindOf(c.tower)!) : c.tower].map((w) => w.toLowerCase());
  const any = new RegExp(`\\b(?:an?|any|one|another)\\s+(?:${words.join('|')})\\b|\\b(?:one|any|either) of (?:(?:the|my|our|those|these) )?(?:(?:${words.map((w) => w.replace(/y$/, '(?:y|ie)')).join('|')})e?s|them)\\b`, 'i').test(request);
  return !any && d.towers.filter((t) => t.kind === c.tower && (c.cmd === 'sell' || t.level < 2)).length > 1;
}

/** The question for it: "Which Scorch shall I upgrade, Warden? The one by the Hearth, or the one by the gate?" */
export function whichOne(c: AdvisorCommand, d: GameDigest, alone = true): string {
  const beside = c.cmd === 'build' && c.near ? locate(c.near, d) : null;
  const kind = c.cmd === 'upgrade' || c.cmd === 'sell' ? kindFor(c, d) : beside ? d.towers.find((t) => t.x === beside.at.x && t.z === beside.at.z)?.kind : undefined;
  if (!kind) return 'Which tower, Warden?';
  const mine = d.towers.filter((t) => t.kind === kind && (c.cmd !== 'upgrade' || t.level < 2));
  const places = [...new Set(mine.map((t) => placeName(d, t)))];
  const ask = `Which ${name(kind)} shall I ${c.cmd === 'build' ? 'build beside' : c.cmd}${alone ? ', Warden' : ''}?`;
  if (c.cmd === 'build' ? places.length > 3 : places.length < mine.length || mine.length > 3) {
    // Two at the same gate cannot be told apart in words: the Warden can point.
    return c.cmd === 'build' ? `${ask} Name the gate it stands at.` : `${ask} We have ${mine.length}. Select one and say: ${c.cmd} this one.`;
  }
  return `${ask} The one ${places.slice(0, -1).join(', the one ')}, or the one ${places[places.length - 1]}?`;
}

/** The one tower an upgrade or a sale is for, if it is for one. */
export function towerOf(c: AdvisorCommand, d: GameDigest): number | undefined {
  if (c.cmd !== 'upgrade' && c.cmd !== 'sell') return undefined;
  if (c.which === 'id') return c.id;
  if (c.which === 'selected') return d.selectedTowerId ?? undefined;
  const mine = c.which === 'kind' ? d.towers.filter((t) => t.kind === c.tower) : [];
  return mine.length === 1 ? mine[0].id : undefined;
}

/** The kind of tower an upgrade or a sale is for, where it is for one kind. */
function kindFor(c: AdvisorCommand, d: GameDigest): TowerKind | undefined {
  if (c.cmd !== 'upgrade' && c.cmd !== 'sell') return undefined;
  return c.which === 'kind' ? kindOf(c.tower) : d.towers.find((t) => t.id === towerOf(c, d))?.kind;
}

/**
 * "Upgrade the Scorch" answered with upgrades for two Scorches by their numbers: more towers of a kind than the Warden named.
 * Returns those commands. "Upgrade the Scorch by the Hearth and the Scorch by the gate" names two.
 */
export function moreThanNamed(commands: readonly AdvisorCommand[], d: GameDigest, request: string): AdvisorCommand[] {
  const out: AdvisorCommand[] = [];
  for (const cmd of ['upgrade', 'sell'] as const) for (const k of TOWER_KINDS) {
    const mine = commands.filter((c) => c.cmd === cmd && c.which !== 'kind' && c.which !== 'all' && kindFor(c, d) === k);
    const said = (request.toLowerCase().match(new RegExp(`\\b(?:${k}|${name(k).toLowerCase()})\\b`, 'g')) ?? []).length;
    if (said > 0 && mine.length > said && !namesSeveral(request, k)) out.push(...mine);
  }
  return out;
}

/** "Sentries" -> "Sentry"; oneOf() handles a plain s. */
const singular = (v: unknown): unknown => (typeof v === 'string' ? v.replace(/ies\b/i, 'y') : v);
const kindOf = (v: unknown): TowerKind | undefined =>
  oneOf(singular(v), TOWER_KINDS) ?? (typeof v === 'string' ? TOWER_KINDS.find((k) => TOWERS[k].name.toLowerCase() === v.trim().toLowerCase()) : undefined);
/** The kind of tower that a command names: "Sentries", "scorch". */
export const towerKind = (v: unknown): TowerKind | undefined => kindOf(v);
/** A word that TOWER_WORD matched: "scorches". */
const kindOfWord = (w: string): TowerKind | undefined => kindOf(w) ?? kindOf(w.replace(/es$/, ''));
const isSeveral = (w: string): boolean => !TOWER_KINDS.some((k) => k === w || TOWERS[k].name.toLowerCase() === w);
/** "Upgrade both", "upgrade them", "upgrade those two": the towers just spoken of. After an order that built them, the game knows which. */
export const upgradesThem = (text: string): boolean =>
  /^(?:upgrade|improve|level up) (?:both|them|those|these|them both|both of them|(?:the|those|these) (?:two|three|pair)|all three)(?: of them)?$/.test(text.toLowerCase().replace(/[.!]+$/, '').trim().replace(HEAD, '').replace(TAIL, '').trim());
/** A message that leans on what was said before and names nothing itself: "same again", "do it", "another one there". */
export const leans = (text: string): boolean => !kindIn(text) && !new RegExp(`\\b(?:${ORDER_VERB})\\b`, 'i').test(text)
  && /\b(?:same|again|another|one more|once more|the other|do it|do that|do so|as before|like before|repeat|yes|go ahead|go on)\b/i.test(text);
/** The kind of tower that a place names, if it names one: "the quake", "scorch". */
const kindIn = (words: string): TowerKind | undefined => {
  const m = new RegExp(`\\b(${TOWER_WORD})\\b`).exec(words.toLowerCase());
  return m ? kindOfWord(m[1]) : undefined;
};

function cellOf(v: unknown): { x: number; z: number } | undefined {
  if (!isObject(v)) return undefined;
  const x = finite(v.x);
  const z = finite(v.z);
  return x !== undefined && z !== undefined && x >= 0 && z >= 0 && x < 200 && z < 200 ? { x: Math.round(x), z: Math.round(z) } : undefined;
}

const name = (k: TowerKind): string => TOWERS[k].name;
const a = (s: string): string => `${/^[aeiou]/i.test(s) ? 'an' : 'a'} ${s}`;

/**
 * "Upgrade this one", and a command for another tower than the one that is selected: the Warden pointed, the model went by what was
 * said before. With no tower selected the words point at nothing, and no tower is chosen in their place.
 * Only where nothing else says which tower: "that one by the northeast gate" and "this Lance" are not the tower that is selected,
 * and "not this one" does not point at it.
 */
export function missesSelected(c: AdvisorCommand, d: GameDigest, request: string): boolean {
  if (c.cmd !== 'upgrade' && c.cmd !== 'sell') return false;
  const t = request.toLowerCase();
  if (!/\bthis (?:one|tower)\b|\bthe selected\b/.test(t) || new RegExp(`\\b(?:${TOWER_WORD})\\b|\\b${PREP} ${SPOT}(?![a-z0-9])`).test(t)) return false;
  if (/\b(?:not|except|but|other than|instead of|rather than)\s+(?:this|the selected)\b/.test(t)) return false;
  const chosen = d.towers.find((x) => x.id === d.selectedTowerId);
  return c.which !== 'selected' && !(chosen && c.which === 'id' && c.id === chosen.id);
}

/** A reason that is a question to the Warden, not a refusal: where the model has asked already, its question stands. */
export const ASKS = /^I need to know|^no tower is selected|^I will not sell everything|^I do not know that place/;

export interface CheckOptions {
  /** The commands are the game's own reading of the Warden's words, so they are checked against the field and not against the words again. */
  own?: boolean;
  /** What the commands would do if they were ordered, for an offer: "Shall I build a Sentry near the Hearth, Warden?" */
  offer?: boolean;
  /** The orders are a crew's own and the crew may sell (src/ai/council.ts): a sale among them needs no words of the Warden's. */
  sells?: boolean;
}

/**
 * Any JSON to commands the game can execute as they stand. `request` is what the Warden said; `earlier`, the order the Warden is
 * answering a question about ("Sell the Scorch" - "Which one?" - "The one by the Hearth"), whose words count for a sale.
 * A model's commands are held against the words: a kind of order they do not name, a place they do not name, a tower that they
 * name as standing, more towers than the number they give.
 */
export function checkCommands(raw: unknown, d: GameDigest, request: string, earlier = '', { own = false, offer = false, sells = false }: CheckOptions = {}): CheckedCommands {
  const commands: AdvisorCommand[] = [];
  let refused: string[] = [];
  /** Reasons that belong to the upgrades and to the sales, which go with them if those are not carried out after all. */
  const theirs = { upgrade: new Set<string>(), sell: new Set<string>() };
  const list = Array.isArray(raw) ? raw : isObject(raw) ? [raw] : [];
  const asking = !offer && isQuestion(request);
  const words = orderPart(request).toLowerCase();
  const sale = (said: string): boolean => sales(said).some((x) => x.plain || !/\b(?:them|those|these|everything|everyone)\b/.test(x.object));
  const mayBeSale = offer || sells || sale(request) || (earlier !== '' && sale(earlier));
  /** The kinds of order the words name. Where they name none plainly ("yes", "go ahead", "the other one too"), it is left to the model. */
  const kinds = Object.keys(FAMILY) as Family[];
  const said = own || offer || !kinds.some((f) => PLAINLY[f].test(words)) ? [] : kinds.filter((f) => FAMILY[f].test(words));
  const sites = offer ? { areas: new Map<string, string>(), landmarks: new Set<string>(), unknown: '' } : sitesIn(words, d);
  const swap = !own && !offer && !mayBeSale && MOVES.test(words) && !new RegExp(`\\b(?:${B_ANY})\\b`).test(words);
  /** "Upgrade everything", "all of them": every tower is meant. "Upgrade them" does not say that. */
  const everySaid = /\b(?:all|every|everything|each|the lot|whole|entire)\b/.test(words);
  const everything = everySaid || !/\b(?:them|those|these|both|two|three|it|that|this|one)\b/.test(words);
  /**
   * The new towers the words name, and how many of each: "a Scorch", "two Sentries", "sentry". A tower that is named as standing
   * ("next to the Sentry") is none. Where the words name new towers, a model builds those and no others; where they name none
   * ("another one there"), the kind is the model's to know.
   */
  const quota = new Map<TowerKind, number>();
  if (!own && !offer) {
    const said = words.replace(/orbital lance/g, ' ');
    for (const m of said.matchAll(new RegExp(`\\b${TOWER_WORD}\\b`, 'g'))) {
      const kind = kindOfWord(m[0]);
      const before = said.slice(Math.max(0, m.index - 40), m.index);
      if (!kind || /\b(?:the|this|that|my|our|your|those|these|its|which|what|no|any|every|each|all|both)\s+(?:[a-z-]+\s+)?$/.test(before)) continue;
      const count = new RegExp(`\\b(${COUNT})\\s+(?:[a-z-]+\\s+)?$`).exec(before)?.[1];
      quota.set(kind, (quota.get(kind) ?? 0) + (count ? howMany(count) : isSeveral(m[0]) ? MAX_COMMANDS : 1));
      // "... and one at the other gate", "... and two more by the Hearth": more of the tower just named.
      for (const more of said.slice(m.index + m[0].length).split(new RegExp(`\\b${TOWER_WORD}\\b`))[0].matchAll(/(?:\band|\bthen|\bplus|,)\s+(one|another|one more|two|two more|three|three more|a second|a third)(?=\s+(?:at|by|near|beside|next|on|in|behind|there|here|too|as well)\b|\s*$)/g)) {
        quota.set(kind, (quota.get(kind) ?? 0) + howMany(more[1]));
      }
    }
  }
  /** Kinds of the towers a sale was sent for that the Warden's words do not ask for. */
  const unasked = new Set<TowerKind | undefined>();
  /** Kinds of the towers that were to be built, whatever became of the command. */
  const wanted = new Set<TowerKind>();
  let purse = d.flux;
  /** Towers this order sells; their refund pays for the rest of it. */
  const sold = new Set<number>();
  let short = false;
  /** Towers that the upgrades and the sales are for, to hold against "both" and "the two". */
  const aimed = { upgrade: 0, sell: 0 };
  /** An upgrade or a sale whose tower could not be told. */
  const vague = { upgrade: false, sell: false };
  const bank = (): string => `${Math.floor(purse)}${sold.size ? ' with the sale' : ''}`;
  const the = (t: DigestTower): string => `the ${name(t.kind)} ${placeName(d, t)}`;
  /** The gate or the Hearth that a `near` lies at; for a tower that an earlier command of this order builds, that tower's. */
  const areaNear = (near: string): string | undefined => {
    const at = locate(near, d);
    if (at) return areaOf(d, at.at);
    const first = commands.find((c) => c.cmd === 'build' && c.tower === kindIn(near));
    return first?.cmd === 'build' && first.near ? areaNear(first.near) : undefined;
  };

  type Aim = { which: 'selected' | 'all' | 'kind' | 'id'; tower?: TowerKind; id?: number; hits: DigestTower[]; each?: boolean };
  const targets = (o: Record<string, unknown>, upgrade = false): Aim | string => {
    const id = finite(o.id);
    const tower = kindOf(o.tower);
    // "The Scorch by the Hearth", as the game's own readers pass it on: the one that stands there, and no other. "Both Lances at
    // the east gate", "everything by the Hearth": those that stand there, each by its number.
    const at = plain(o.at, 60);
    if (at) {
      const one = towersAt(at, tower, d);
      if (!one) return 'I do not know that place';
      // "Both Lances at the east gate", with one "by" that gate and one "on the road from" it: where the number says so, the place
      // is all that the report tells by that gate or by the Hearth.
      const count = finite(o.count);
      const wide = d.towers.filter((t) => (!tower || t.kind === tower) && areaOf(d, t) === one.name);
      const where = o.several === true && count !== undefined && one.hits.length !== count && wide.length === count ? { name: one.name, hits: wide } : one;
      const what = tower ? name(tower) : 'tower';
      const n = where.hits.length;
      if (o.several === true) {
        if (!n) return `there is no ${what} by ${where.name}`;
        if (count !== undefined && count !== n) return `there ${n === 1 ? 'is' : 'are'} ${NUMBER_WORD[n] ?? n} ${n === 1 ? what : tower ? many(tower) : 'towers'} by ${where.name}, not ${NUMBER_WORD[count] ?? count}`;
        return { which: 'id', hits: where.hits, each: true };
      }
      if (n === 1) return { which: 'id', id: where.hits[0].id, hits: where.hits };
      return n ? `I need to know which of the ${n} ${tower ? many(tower) : 'towers'} by ${where.name}` : `there is no ${what} by ${where.name}`;
    }
    let which = oneOf(o.which, ['selected', 'all', 'kind', 'id', 'latest', 'oldest'] as const);
    if (which === 'latest' || which === 'oldest') {
      // "That one you just built", "the oldest one": by the order in which the towers were built, which their numbers keep.
      const inOrder = d.towers.filter((t) => !tower || t.kind === tower).sort((x, y) => (which === 'latest' ? y.id - x.id : x.id - y.id));
      return inOrder.length ? { which: 'id', id: inOrder[0].id, hits: [inOrder[0]] } : tower ? `we have no ${name(tower)}` : 'there is no tower on the field';
    }
    // "All" with a kind is all of that kind, not every tower, unless every tower is what the Warden said.
    if (which === 'all' && tower && !(everySaid && !kindIn(words))) which = 'kind';
    if (which === undefined) which = id !== undefined ? 'id' : tower ? 'kind' : undefined;
    // A kind with the number of one tower of that kind ("that one you just built"): the model means that tower.
    if (which === 'kind' && tower && !namesSeveral(request, tower, upgrade) && d.towers.some((t) => t.id === id && t.kind === tower)) which = 'id';
    if (which === undefined) return 'I need to know which tower';
    // "Upgrade them" is not "upgrade everything": which towers is not said.
    if (which === 'all') return own || offer || everything ? { which, hits: d.towers } : 'I need to know which towers';
    if (which === 'id') {
      // "the Javelin" with an id that is not a Javelin's: the name is the Warden's word, the number is the model's.
      const hit = d.towers.find((t) => t.id === id && (!tower || t.kind === tower));
      if (hit) return { which, id: hit.id, hits: [hit] };
      const named = d.towers.filter((t) => t.kind === tower);
      if (named.length === 1) return { which, id: named[0].id, hits: named };
      // A number that is no tower's and no kind with it ("that one you just built", miscounted): which tower is meant is not known.
      if (!named.length || !tower) return tower ? `we have no ${name(tower)}` : 'I need to know which tower';
      // Several of the kind and a number that is none of them: say which ones there are, where their places tell them apart.
      const places = [...new Set(named.map((t) => placeName(d, t)))];
      return places.length === named.length && named.length <= 3 ? `I need to know which ${name(tower)}, the one ${places.slice(0, -1).join(', the one ')} or the one ${places[places.length - 1]}` : 'I need to know which tower';
    }
    if (which === 'kind') {
      if (!tower) return 'I need to know which tower';
      const hits = d.towers.filter((t) => t.kind === tower);
      return hits.length ? { which, tower, hits } : `we have no ${name(tower)}`;
    }
    const hit = d.towers.find((t) => t.id === d.selectedTowerId);
    // "This Sentry" with a Lance selected, or with nothing: the Sentry it is, by its name.
    if (tower && hit?.kind !== tower) {
      const hits = d.towers.filter((t) => t.kind === tower);
      return hits.length ? { which: 'kind', tower, hits } : `we have no ${name(tower)}`;
    }
    return hit ? { which: 'selected', hits: [hit] } : 'no tower is selected';
  };
  /** The kinds of tower the words name, without those they rule out ("the Lance, not the Sentry"), and whether they rule out the one selected ("not this one"). */
  const ruledOut = [...words.matchAll(new RegExp(`\\b(?:not|except|but not|instead of|rather than)\\s+(?:(?:the|that|this|my|our|an?)\\s+)?(${TOWER_WORD})\\b`, 'g'))].map((m) => kindOfWord(m[1]));
  const namedKinds = TOWER_KINDS.filter((k) => new RegExp(`\\b(?:${k}|${name(k).toLowerCase()}${k === 'sentry' ? '|sentrie' : ''})(?:e?s)?\\b`).test(words.replace(/orbital lance/g, ' ')) && !ruledOut.includes(k));
  const notSelected = /\b(?:not|except|but not|instead of|rather than)\s+(?:this|the selected)\b/.test(words);
  /**
   * A model's upgrade or sale is for a tower the words can mean: of a kind they name, if they name one ("not this one, the Scorch"
   * is not the Sentry), not one they rule out, and standing where they say it stands ("the one on the left", "that one there by
   * the Hearth").
   */
  const elsewhere = (t: Aim): string | null => {
    if (own || offer) return null;
    if (t.hits.some((x) => ruledOut.includes(x.kind) || (notSelected && x.id === d.selectedTowerId))) return 'I need to know which tower';
    if (new RegExp(NEW_TOWER).test(words)) return null;
    if (namedKinds.length && !t.hits.some((x) => namedKinds.includes(x.kind))) return 'I need to know which tower';
    if (sites.unknown) return noPlace(sites.unknown, d);
    return sites.landmarks.size && t.hits.some((x) => !sites.landmarks.has(areaOf(d, x))) ? 'I need to know which tower' : null;
  };

  const read = (o: Record<string, unknown>) => oneOf(o.cmd ?? o.command ?? o.action, ['build', 'upgrade', 'sell', 'ability', 'speed', 'pause', 'nextwave', 'focus'] as const);
  // Sales first: they pay for what is built.
  const steps = list.slice(0, 12).filter(isObject).map((o) => ({ o, cmd: read(o) })).sort((x, y) => Number(y.cmd === 'sell') - Number(x.cmd === 'sell'));
  let over = false;
  for (const { o, cmd } of steps) {
    if (cmd === undefined || (asking && cmd !== 'focus')) continue;
    // A look is for words about looking. "Tell the Lance to go for the big ones" does not move the view, nor change what is selected.
    if (cmd === 'focus' && !offer && !isLook(request)) continue;
    if (cmd === 'build' && kindOf(o.tower)) wanted.add(kindOf(o.tower)!);
    // "Put a Sentry on the left", answered with an upgrade: not the kind of order that was given.
    const family = FAMILY_OF[cmd];
    if (family && said.length && !said.includes(family)) continue;
    // "Upgrade everything", sent once for each tower, is one order.
    if ((cmd === 'upgrade' || cmd === 'sell') && o.which === 'all' && commands.some((c) => c.cmd === cmd && c.which === 'all')) continue;
    if (commands.length >= MAX_COMMANDS) { over = true; continue; }

    if (cmd === 'build') {
      const tower = kindOf(o.tower);
      const offered = d.allowedTowers.find((t) => t.kind === tower);
      if (!tower) { refused.push('I do not know that tower'); continue; }
      if (swap) { refused.push(`a tower cannot be ${/\b(?:move|relocate|shift|reposition)\b/.test(words) ? 'moved' : 'swapped'}, only sold and built again`); continue; }
      // "Ok, a Scorch then", answered with a Sentry, or with two Scorches: not the tower, or not the number, that was named.
      if (quota.size && !unasked.has(tower)) {
        const left = quota.get(tower) ?? 0;
        if (left <= 0) continue;
        quota.set(tower, left - 1);
      }
      if (!offered) { refused.push(`${a(name(tower))} is not available here`); continue; }
      let near = plain(o.near, 40).toLowerCase();
      // The Warden named a place that is not on this map: nothing is built somewhere else. A tower whose own place is named and
      // on the map goes there ("a Lance at the north gate and one at the south gate" with no south gate).
      if (sites.unknown && !(near && sites.areas.has(areaNear(near) ?? ''))) { refused.push(noPlace(sites.unknown, d)); continue; }
      // "A Quake by the gate and a Stasis next to it": beside the tower that this order builds first.
      const fresh = near !== '' && commands.some((c) => c.cmd === 'build' && c.tower === kindIn(near)) && !d.towers.some((t) => t.kind === kindIn(near));
      if (near && !fresh && resolveNear(near, d) === null) {
        // A place only the model thought of is dropped.
        if (own || placeIn(words)) { refused.push(noPlace(near, d)); continue; }
        near = '';
      }
      // Where the Warden named the ground, that is where it goes: a model's other place gives way.
      if (!own && sites.areas.size && !sites.areas.has(near ? areaNear(near) ?? '' : '')) {
        if (sites.areas.size > 1) { refused.push('I need to know where'); continue; }
        near = [...sites.areas.values()][0];
      }
      if (offered.cost > purse) { short = true; refused.push(`${a(name(tower))} costs ${offered.cost} flux and we have ${bank()}`); continue; }
      const cell = cellOf(o.cell);
      purse -= offered.cost;
      commands.push({ cmd: 'build', tower, ...(near ? { near } : {}), ...(cell && !near ? { cell } : {}) });
    } else if (cmd === 'upgrade') {
      const t = targets(o, true);
      if (typeof t === 'string') { vague.upgrade = true; refused.push(t); theirs.upgrade.add(t); continue; }
      const off = elsewhere(t);
      if (off) { vague.upgrade = true; refused.push(off); theirs.upgrade.add(off); continue; }
      // "Upgrade the Sentries", sent once for each of them, is one order.
      if (t.which === 'kind' && commands.some((c) => c.cmd === 'upgrade' && c.which === 'kind' && c.tower === t.tower)) continue;
      aimed.upgrade += t.hits.length;
      for (const x of t.each ? t.hits.map((h): Aim => ({ which: 'id', id: h.id, hits: [h] })) : [t]) {
        const due = x.hits.filter((h) => h.level < 2);
        const no = (why: string): void => { refused.push(why); theirs.upgrade.add(why); };
        if (!due.length) { no(x.hits.length > 1 ? 'those are fully upgraded' : `${the(x.hits[0])} is fully upgraded`); continue; }
        const open = due.filter((h) => !h.busy);
        if (!open.length) { no(`${due.length > 1 ? 'those are' : `${the(due[0])} is`} still being ${due[0].busy === 'building' ? 'built' : 'upgraded'}`); continue; }
        const costs = open.map((h) => h.upgradeCost ?? TOWERS[h.kind].levels[h.level + 1 as 1 | 2].cost);
        const least = Math.min(...costs);
        if (least > purse) { short = true; no(`the upgrade costs ${least} flux and we have ${bank()}`); continue; }
        if (commands.length >= MAX_COMMANDS) { over = true; continue; }
        // "Upgrade both Sentries" with flux for one: one is upgraded, and the reply must not speak for the other.
        const all = x.which === 'all' || (x.which === 'kind' && !!x.tower && namesSeveral(request, x.tower, true));
        const sum = all ? costs.reduce((p, q) => p + q, 0) : least;
        if (sum > purse) refused.push('there is not enough flux for all of them');
        purse -= Math.min(sum, purse);
        commands.push({ cmd: 'upgrade', which: x.which, ...(x.tower ? { tower: x.tower } : {}), ...(x.id !== undefined ? { id: x.id } : {}) });
      }
    } else if (cmd === 'sell') {
      const t = targets(o);
      if (!mayBeSale) {
        // A tower that is not there is the reason, whatever else was wrong with the order.
        if (typeof t === 'string' && /^we have no |^there is no /.test(t)) refused.push(t);
        else if (typeof t === 'string' || !t.hits.length) unasked.add(undefined);
        else for (const x of t.hits) unasked.add(x.kind);
        continue;
      }
      if (typeof t === 'string') { vague.sell = true; refused.push(t); theirs.sell.add(t); continue; }
      if (t.which === 'all') { refused.push('I will not sell everything at once'); continue; }
      const off = elsewhere(t);
      if (off) { vague.sell = true; refused.push(off); theirs.sell.add(off); continue; }
      if (t.which === 'kind' && commands.some((c) => c.cmd === 'sell' && c.which === 'kind' && c.tower === t.tower)) continue;
      aimed.sell += t.hits.length;
      for (const x of t.each ? t.hits.map((h): Aim => ({ which: 'id', id: h.id, hits: [h] })) : [t]) {
        if (x.which === 'all') continue;
        if (commands.length >= MAX_COMMANDS) { over = true; continue; }
        // The executor sells the weakest one unless the Warden said several.
        const going = x.hits.filter((h) => !sold.has(h.id)).sort((p, q) => p.damage - q.damage);
        for (const h of x.which === 'kind' && x.tower && !namesSeveral(request, x.tower) ? going.slice(0, 1) : going) {
          sold.add(h.id);
          purse += h.sellValue ?? 0;
        }
        commands.push({ cmd: 'sell', which: x.which, ...(x.tower ? { tower: x.tower } : {}), ...(x.id !== undefined ? { id: x.id } : {}) });
      }
    } else if (cmd === 'ability') {
      const kind = oneOf(o.ability ?? o.kind, ABILITY_KINDS);
      const state = d.abilities.find((x) => x.kind === kind);
      if (!kind || !state) { refused.push(kind ? `${ABILITIES[kind].name} is not available here` : 'I do not know that ability'); continue; }
      if (!state.ready) { refused.push(`${ABILITIES[kind].name} needs another ${Math.ceil(state.cooldown)} seconds`); continue; }
      // The reply is written before the order is carried out: what cannot hit anything is refused here, not afterwards.
      if (kind === 'orbital_lance' && !d.wave.enemiesAlive) { refused.push('there is nothing in sight to strike'); continue; }
      const cell = cellOf(o.cell);
      commands.push({ cmd: 'ability', ability: kind, ...(cell ? { cell } : {}) });
    } else if (cmd === 'speed') {
      const v = finite(o.value ?? o.speed);
      if (v === undefined || v < 0) continue;
      // "Half speed" and "triple speed" are not among the speeds, and the nearest one is not what was asked.
      if ((v !== 0 && !SPEEDS.includes(v)) || (!own && NO_SUCH_SPEED.test(words))) { refused.push('the game runs at normal, double or four times speed'); continue; }
      commands.push(v === 0 ? { cmd: 'pause' } : { cmd: 'speed', value: v });
    } else if (cmd === 'pause') commands.push({ cmd: 'pause' });
    else if (cmd === 'nextwave') {
      if (d.wave.inProgress) refused.push('this wave is still running');
      else commands.push({ cmd: 'nextWave' });
    } else {
      // The report calls them gates, so models write "gate". A "threat" with a gate for its id is that gate, where the Warden spoke of
      // a gate or nothing is on the field ("show me the other gate", "show me the leak").
      const gate = String(o.id ?? '').toLowerCase().replace(/^gate\s+/, '');
      const atGate = o.what === 'threat' && gate !== '' && d.entrances.some((x) => x.id.toLowerCase() === gate) && (/\b(?:gate|entrance)\b/i.test(request) || !d.wave.enemiesAlive);
      const what = oneOf(o.what === 'gate' || atGate ? 'entrance' : o.what, ['hearth', 'entrance', 'tower', 'threat'] as const);
      if (!what) continue;
      if (what === 'entrance') {
        const want = atGate ? gate : String(o.id ?? '').toLowerCase();
        const e = d.entrances.find((x) => x.id.toLowerCase() === want) ?? (want ? undefined : d.entrances[0]);
        const at = e ?? resolveNear(want, d);
        const hit = e ?? d.entrances.find((x) => at && x.x === at.x && x.z === at.z);
        if (hit) commands.push({ cmd: 'focus', what, id: hit.id });
        else if (!asking) refused.push(d.entrances.length > 1 ? 'I need to know which gate' : 'there is no such gate');
      } else if (what === 'tower') {
        const kind = kindOf(o.tower ?? o.id);
        const t = d.towers.find((x) => x.id === finite(o.id) && (!kind || x.kind === kind)) ?? d.towers.find((x) => x.kind === kind);
        // A "tower" that is a gate by its id ("gate B"): the gate is what is shown.
        const e = t || kind || gate === '' ? undefined : d.entrances.find((x) => x.id.toLowerCase() === gate);
        if (t) commands.push({ cmd: 'focus', what, id: t.id });
        else if (e) commands.push({ cmd: 'focus', what: 'entrance', id: e.id });
        else if (!asking) refused.push(kind ? `we have no ${name(kind)}` : 'there is no such tower');
      } else commands.push({ cmd: 'focus', what });
    }
  }
  // "Sell everything" as six sales: four are carried out, and the reply must not speak for the other two.
  if (over) refused.push(`I can take ${MAX_COMMANDS} orders at a time`);
  // "Upgrade both" with four Sentries to choose from: the number is the Warden's, and no other number of towers is touched.
  const number = numberSaid(words);
  const group = aimed.upgrade && aimed.sell ? null : aimed.upgrade ? 'upgrade' : aimed.sell ? 'sell' : null;
  let kept = commands;
  // One of the two that could not be told is not two either: "both of them, upgrade" with one number that is no tower's.
  if (number !== undefined && group && (aimed[group] !== number || vague[group])) {
    const kinds = [...new Set(commands.filter((c) => c.cmd === group).map((c) => kindFor(c, d)))];
    const kind = kinds.length === 1 ? kinds[0] : undefined;
    const have = kind ? d.towers.filter((t) => t.kind === kind).length : d.towers.length;
    kept = commands.filter((c) => c.cmd !== group);
    refused = [`I need to know which ${NUMBER_WORD[number]}${aimed[group] > number ? ` of the ${have} ${kind ? many(kind) : 'towers'}` : ''}`, ...refused.filter((r) => !theirs[group].has(r))];
    sold.clear();
  }
  // "Sell the Lance and build a Rail": without the Rail, the sale would only cost us the Lance.
  const inVain = sold.size > 0 && short && !kept.some((c) => c.cmd === 'build' || c.cmd === 'upgrade');
  // A sale the Warden's words do not ask for is not carried out. With a new tower of the same kind it was a move ("Place the Sentry
  // somewhere better"), and the second half alone would be a second Sentry: neither is done.
  const moved = (c: AdvisorCommand): boolean => c.cmd === 'build' && unasked.has(kindOf(c.tower));
  const seen = new Set<string>();
  // Several identical builds are deliberate ("two sentries"); anything else is a stutter.
  const unique = kept.filter((c) => !(inVain && c.cmd === 'sell') && !moved(c)).filter((c) => c.cmd === 'build' || (!seen.has(JSON.stringify(c)) && seen.add(JSON.stringify(c))));
  if ([...wanted].some((k) => unasked.has(k))) refused.push('a tower cannot be moved, only sold and built again');
  // Beside what is carried out, the Warden is told that nothing was sold.
  else if (unasked.size && (unique.length || !refused.length)) refused.push('I sell nothing unless you say sell');
  return { commands: unique, refused: [...new Set(refused)] };
}

/** Reflex orders that must not wait for a language model. The whole message has to be the order. */
export function quickOrder(text: string): AdvisorCommand[] | null {
  const t = text.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(vesta|rook|please|now|the|game)\b/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(pause|hold|freeze|time out)$/.test(t)) return [{ cmd: 'pause' }];
  if (/^((send|call|start|bring)( on)? )?(next|new) wave$|^(send|bring) (them|it)( in| on)?$/.test(t)) return [{ cmd: 'nextWave' }];
  const speed = /^(?:(?:set )?speed |go )?(?:to )?(1|2|4|normal|double|full)(?: ?x| times)?(?: speed)?$/.exec(t);
  if (speed && t !== '1' && t !== '2' && t !== '4') return [{ cmd: 'speed', value: { normal: 1, double: 2, full: 4 }[speed[1]] ?? Number(speed[1]) }];
  if (/^(resume|unpause|continue)$/.test(t)) return [{ cmd: 'speed', value: 1 }];
  if (/^(faster|speed up)$/.test(t)) return [{ cmd: 'speed', value: 2 }];
  if (/^(slower|slow down)$/.test(t)) return [{ cmd: 'speed', value: 1 }];
  // "Show me the Javelin": where to look is said in full, and looking costs nothing. checkCommands() finds the gate or the tower.
  const look = text.includes('?') ? undefined : /^(?:show(?: me)?|focus(?: on)?|look at|take me to) (.+)$/.exec(t)?.[1];
  if (!look) return null;
  if (/^(hearth|cores?)$/.test(look)) return [{ cmd: 'focus', what: 'hearth' }];
  if (/^(?:(?:biggest|worst|main|nearest) )?(?:threat|enemy|boss|thief)$/.test(look)) return [{ cmd: 'focus', what: 'threat' }];
  if (/^(?:[a-z]+ ){0,2}(?:gate|entrance)(?: [a-z0-9])?$/.test(look)) return [{ cmd: 'focus', what: 'entrance', id: look }];
  const tower = look.replace(/ (?:tower|turret|gun)$/, '');
  return kindOf(tower) ? [{ cmd: 'focus', what: 'tower', id: tower }] : null;
}

/** "Build", "construct" and "buy" can only mean a new tower. The others do so with "a", "another" or a number: "put the Scorch closer" does not. */
/** A wish is an order in so many words only with its place: "I want a Scorch at the Hearth". "We need another Lance" may be a remark. */
const B_WISH = 'i want|i need|we need|we want|i would like';
const howMany = (count: string | undefined): number => (/two|2|pair/.test(count ?? '') ? 2 : /three|3/.test(count ?? '') ? 3 : 1);
const builds = (kind: TowerKind, count: string | undefined, near: string | undefined): Record<string, unknown>[] =>
  Array.from({ length: howMany(count) }, () => ({ cmd: 'build', tower: kind, ...(near ? { near: near.replace(/^(?:the|that|my|our|an?) /, '') } : {}) }));

/** "Can I", "could we": the asking for a thing that is an order (POLITE_WE). */
const MAY_I = /\b(?:can|could|may|might) (?:i|we)\b/;
const HEAD = /^(?:(?:hey|hi|hello|ok(?:ay)?|yes|well|so|and|now|then|also|just|first|please|quickly|vesta|rook|go ahead and|let['’]?s|(?:can|could|would|will) you(?: please)?|(?:can|could|may|might) (?:i|we)(?: please)?)\b[\s,:-]*)+/;
const TAIL = /(?:[\s,]+(?:please|now|then|quick|quickly|right away|right now|at once|immediately|for me|for us|for (?:a|one) (?:moment|second|minute|bit|while)|thanks|thank you|too|as well|again|ok(?:ay)?|all ?right|would you|will you|vesta|rook|warden|if (?:we|i) (?:can afford (?:it|one|that|them)|have (?:the|enough) (?:flux|money|funds))))+$/;
/** Pointing, which the game can follow. "It" and "that one" may be the tower just spoken of, which only a model knows. */
const POINTED = /^(?:this|this (?:one|tower|turret|gun)|(?:the )?selected(?: one| tower)?)$/;
const EVERYTHING = /^(?:everything|all|the lot|all of (?:them|it)|(?:all|every|each)(?: of)?(?: the| our| my)? (?:towers?|turrets?|guns?))$/;
const TWO = '(?:two|three|2|3)';
const TARGET = new RegExp(`^(?:(?<all>all|both|every|each)(?: of)? )?(?:(?<det>the|my|our|that|this|those|these|an?|one|any) )?(?:(?<n>${TWO}) )?(?<tower>${TOWER_WORD})(?: ${PREP} (?<at>${SPOT}))?$`);
const THE_ONE_AT = new RegExp(`^(?:(?:the|that|this) )?(?:one|tower|turret|gun) ${PREP} (${SPOT})$`);
/** "The two by the northeast gate", "both towers at the Hearth", "the ones by the gate", "everything by the Hearth". */
const THE_ONES_AT = new RegExp(`^(?:(?:the|those|these|all) )?(?:(?<n>${TWO}|both)(?: (?:ones|towers|turrets|guns))?|ones|towers|turrets|guns) ${PREP} (?<at>${SPOT})$`);
const ALL_AT = new RegExp(`^(?:everything|all|(?:all|every|each)(?: of)?(?: the| our| my)? (?:towers?|turrets?|guns?)) ${PREP} (${SPOT})$`);
/** "That one you just built", "the Scorch we just placed", "the newest one": the tower that was built last. */
const BUILT = '(?:built|placed|put up|put down|bought|made|set up)';
const JUST_BUILT = new RegExp(`^(?:the|that) (?:one|tower|turret|gun|(${TOWER_ONE})) (?:that )?(?:you|we|i) (?:have )?just ${BUILT}$`);
const NEWEST = new RegExp(`^(?:the|that) (?:last|latest|newest) (?:one|tower|turret|gun|(${TOWER_ONE}))(?: (?:that )?(?:you|we|i) ${BUILT})?$`);
/** "The oldest one", "the first Sentry we built": the tower that was built first of those that stand. */
const OLDEST = new RegExp(`^(?:the|that) (?:oldest|first) (?:one|tower|turret|gun|(${TOWER_ONE}))(?: (?:that )?(?:you|we|i) ${BUILT})?$`);
const BUILD = new RegExp(`^(?:(?<any>${B_ANY})(?: me| us)?|(?<wish>${B_WISH})|(?:${B_NEW})(?: me| us)?(?: down| up)?) (?:(?<count>${COUNT}) |(?<the>(?:the|that|this) ))?(?<tower>${TOWER_WORD})(?: ${PREP} (?<site>${SITE}))?$`);
/** "... and a Scorch", "... and a Stasis next to it", "... and two Sentries there": the place may be the tower or the ground just named. */
const AND_BUILD = new RegExp(`^(${COUNT}) (${TOWER_WORD})(?: ${PREP} (${SITE}|it|that one|that|them|the same (?:place|spot))| (there))?$`);
/** "Sentry by the Hearth", "Lance next to the Scorch": a tower and its place are an order to build it. */
const TERSE = new RegExp(`^(${TOWER_ONE}) ${PREP} (${SITE})$`);
const ABILITY = /^(?:fire|use|activate|launch|trigger|call(?: in| down)?) (?:the |an? |our )?(orbital lance|orbital strike|orbital|overclock|recall pulse|recall|pulse)$/;

/** The tower an upgrade or a sale names, as fields of a raw command. Null when the words are not a tower named in full. */
function targetOf(words: string): Record<string, unknown> | null {
  if (POINTED.test(words)) return { which: 'selected' };
  if (EVERYTHING.test(words)) return { which: 'all' };
  const one = THE_ONE_AT.exec(words);
  if (one) return { at: one[1] };
  const ones = THE_ONES_AT.exec(words)?.groups;
  if (ones) return { at: ones.at, several: true, ...(ones.n ? { count: /three|3/.test(ones.n) ? 3 : 2 } : {}) };
  const all = ALL_AT.exec(words);
  if (all) return { at: all[1], several: true };
  const just = JUST_BUILT.exec(words) ?? NEWEST.exec(words);
  if (just) { const kind = kindOf(just[1]); return { which: 'latest', ...(kind ? { tower: kind } : {}) }; }
  const first = OLDEST.exec(words);
  if (first) { const kind = kindOf(first[1]); return { which: 'oldest', ...(kind ? { tower: kind } : {}) }; }
  const m = TARGET.exec(words)?.groups;
  const kind = m ? kindOfWord(m.tower) : undefined;
  if (!m || !kind) return null;
  const count = m.n ? (/three|3/.test(m.n) ? 3 : 2) : m.all === 'both' ? 2 : undefined;
  // "The Sentries by the gate", "both Lances at the east gate": those that stand there.
  if (m.at && (m.all || m.n || isSeveral(m.tower))) return { which: 'kind', tower: kind, at: m.at, several: true, ...(count ? { count } : {}) };
  // "This Sentry" is the Sentry that is selected, if one is.
  return { which: m.det === 'this' && !m.at ? 'selected' : 'kind', tower: kind, ...(m.at ? { at: m.at } : {}) };
}

/**
 * The order in so many words, as raw commands for checkCommands(): "Build a Sentry by the gate", "Could you upgrade the Lance?",
 * "Two Sentries by the Hearth", "Can I have a Scorch at the gate?", "Sentry by the Hearth and a Stasis next to it". "Sell the Scorch,
 * then build two Sentries where it stood" is not one. Null unless every part of the message is an order this reader knows, with
 * nothing left over: then it is the order, whatever a model makes of it.
 * `answering`: the Warden is answering a question, so words without a verb are not an order of their own.
 */
export function plainOrder(text: string, answering = false): Record<string, unknown>[] | null {
  const quick = quickOrder(text);
  if (quick) return quick as Record<string, unknown>[];
  if (isQuestion(text)) return null;
  const out: Record<string, unknown>[] = [];
  let verb: 'build' | 'upgrade' | 'sell' | null = null;
  /** The last tower ordered and its place, for "... and a Stasis next to it". */
  let last: { kind: TowerKind; site?: string } | null = null;
  /** Builds that wait for their place: "a Sentry and a Scorch by the gate" puts both by the gate. */
  let open: number[] = [];
  /** A wish or a polite question is an order only with its place. */
  const wishes: number[] = [];
  /** `joined`: the clause goes on from the build before it and names a place ("... and a Scorch by the gate"), which is that one's too. */
  const add = (kind: TowerKind, count: string | undefined, site: string | undefined, joined: boolean, wish = false): { kind: TowerKind; site?: string } => {
    const made = builds(kind, count, site);
    const at = made.map((_, i) => out.length + i);
    out.push(...made);
    if (wish) wishes.push(...at);
    if (!joined) open = [];
    if (site) { for (const i of open) out[i].near = made[0].near; open = []; } else open.push(...at);
    return { kind, ...(site ? { site: String(made[0].near) } : {}) };
  };
  let words = orderPart(text).toLowerCase().replace(/[\u2018\u2019]/g, "'").trim();
  const head = HEAD.exec(words)?.[0] ?? '';
  words = head + words.slice(head.length).replace(IF_FLUX, '');
  // "... with a Stasis in front of it" goes on like "... and a Stasis in front of it".
  for (const part of words.split(new RegExp(`\\s*[.!?;,]+\\s*(?:and\\s+)?(?:then\\s+)?|\\s+and\\s+(?:then\\s+)?|\\s+then\\s+(?=\\S)|\\s+with\\s+(?=${COUNT} ${TOWER_WORD}\\b)`))) {
    const polite = MAY_I.test(HEAD.exec(part.trim())?.[0] ?? '');
    const clause = part.trim().replace(HEAD, '').replace(TAIL, '').replace(/\s+/g, ' ').trim();
    if (!clause) continue;
    // "No, ...", "Not this one, ...": a correction orders nothing by itself. After an order it takes that order back.
    if (/^(?:no|not (?:this|that|it)(?: one| tower)?)$/.test(clause)) { if (out.length) return null; continue; }
    const reflex = quickOrder(clause);
    if (reflex) { out.push(...(reflex as Record<string, unknown>[])); verb = null; open = []; continue; }
    const b = BUILD.exec(clause)?.groups;
    if (b) {
      const kind = kindOfWord(b.tower);
      // "Put the Scorch closer to the gate" is about a tower that stands.
      if (!kind || (!b.any && !b.count)) return null;
      last = add(kind, b.count, b.site, false, !!b.wish || polite);
      verb = 'build';
      continue;
    }
    const did = /^(upgrade|improve|level up|sell|scrap|dismantle|salvage|recycle) (.+)$/.exec(clause);
    // "Could I get the Sentry upgraded?"
    const got = did ? null : /^(?:have|get) (.+) (?:upgraded|improved)$/.exec(clause);
    if (did || got) {
      const target = targetOf(did ? did[2] : got![1]);
      if (!target) return null;
      verb = got || /^(?:upgrade|improve|level up)$/.test(did![1]) ? 'upgrade' : 'sell';
      out.push({ cmd: verb, ...target });
      open = [];
      continue;
    }
    const power = ABILITY.exec(clause)?.[1] ?? (clause === 'overclock' ? 'overclock' : /^recall (?:the |our |all )?cores?$/.test(clause) ? 'recall' : undefined);
    if (power) { out.push({ cmd: 'ability', ability: /orbital/.test(power) ? 'orbital_lance' : power === 'overclock' ? 'overclock' : 'recall_pulse' }); verb = null; open = []; continue; }
    // "... and the Scorch", "... and a Sentry at the northeast gate": the verb is the one before. With no verb before it, "Two Sentries
    // by the Hearth" and "Sentry by the Hearth" are orders to build, unless they answer a question ("Which towers?").
    const first = verb === null && !out.length && !answering;
    const joined = verb === 'build';
    const more = joined || first ? AND_BUILD.exec(clause) : null;
    const kind = more ? kindOfWord(more[2]) : undefined;
    if (more && kind) {
      const said = more[3] ?? more[4];
      const back = last as { kind: TowerKind; site?: string } | null;
      // "Next to it" is beside the tower just ordered: on its ground if that was named. "There" is that ground.
      const site = !said || !/^(?:it|that one|that|them|the same (?:place|spot)|there)$/.test(said) ? said
        : !joined || !back ? null : back.site ?? (/^(?:it|that one|that|them)$/.test(said) ? back.kind : null);
      if (site === null || (first && !site)) return null;
      // Only a place that this clause names itself is the place of the tower before it too.
      last = add(kind, more[1], site, joined && site === said);
      verb = 'build';
      continue;
    }
    const terse = joined || first ? TERSE.exec(clause) : null;
    const brief = terse ? kindOfWord(terse[1]) : undefined;
    if (terse && brief) { last = add(brief, undefined, terse[2], joined); verb = 'build'; continue; }
    const target = verb === 'upgrade' || verb === 'sell' ? targetOf(clause) : null;
    if (target && verb) { out.push({ cmd: verb, ...target }); continue; }
    return null;
  }
  if (wishes.some((i) => !out[i].near)) return null;
  return out.length ? out : null;
}

/** Keyword reading of an order, as raw commands for checkCommands(). */
export function parseOrder(text: string, d: GameDigest): unknown[] {
  const sure = plainOrder(text);
  if (sure) return sure;
  /** What an upgrade or a sale is for: the tower named, with the gate it stands at if that is said; everything; the tower pointed at. */
  const aim = (words: string): Record<string, unknown> => {
    const m = new RegExp(`\\b(${TOWER_WORD})\\b(.*)$`).exec(words);
    const kind = m ? kindOfWord(m[1]) : undefined;
    if (m && kind) {
      const at = isSeveral(m[1]) ? undefined : spotAfter(m[2]);
      return { which: 'kind', tower: kind, ...(at ? { at } : {}) };
    }
    if (/\b(all|everything|every)\b/.test(words)) return { which: 'all' };
    const at = new RegExp(`\\b(?:one|tower|turret|gun) ${PREP} (${SPOT})(?![a-z0-9])`).exec(words)?.[1];
    if (at) return { at };
    return /\b(?:them|those|these|both)\b/.test(words) ? {} : { which: 'selected' };
  };
  const sale = sales(text)[0];
  if (sale) {
    const kind = kindIn(sale.object) ?? (/^it\b/.test(sale.object) ? kindIn(sale.before) : undefined);
    const thing = sale.object.replace(/\b(?:now|please|right|away|immediately|quickly|again|off|the|my|our)\b/g, ' ').replace(/\s+/g, ' ').trim();
    // "That one by the northeast gate" is the tower at that gate, not the one that is selected.
    const at = spotAfter(text.toLowerCase().split(sale.object).pop() ?? '');
    const pointed = !at && /^(?:it|selected|(?:(?:this|that) )?(?:selected )?(?:one|tower|turret|gun)|this|that)$/.test(thing) && (sale.plain || !/^(?:it|this|that|that one)$/.test(thing));
    const target = kind
      ? (/\b(?:this|that|selected)\b/.test(sale.object) && d.towers.some((x) => x.id === d.selectedTowerId && x.kind === kind) ? { which: 'selected' } : { which: 'kind', tower: kind, ...(at ? { at } : {}) })
      : at && /^(?:(?:this|that) )?(?:one|tower|turret|gun)$/.test(thing) ? { at }
        : pointed ? { which: 'selected' }
          : /\b(?:all|everything|every)\b/.test(sale.object) && (sale.plain || /\b(?:tower|turret|gun)s?\b/.test(sale.object)) ? { which: 'all' } : {};
    // A plain "sell" without a tower gets asked which one; "get rid of those!" was not about a tower at all.
    if (sale.plain || Object.keys(target).length) return [{ cmd: 'sell', ...target }, ...parseOrder(sale.others, d)];
  }
  // A sale that is only thought about ("we may have to sell the Lance") orders nothing, and nothing else is read into it.
  if (hedgedSale(text)) return [];

  // Only what comes before a "do not" is wanted.
  const t = orderPart(text).toLowerCase().split(/(?<=[.!?…])\s+/).map((s) => s.split(DO_NOT)[0]).join(' ');
  const abilities: [RegExp, AbilityKind][] = [[/orbital|lance strike/, 'orbital_lance'], [/overclock/, 'overclock'], [/recall|pulse/, 'recall_pulse']];
  const up = /\b(?:upgrade|improve|level up)\b(.*)$/.exec(t);
  if (up) return [{ cmd: 'upgrade', ...aim(up[1]) }];
  const kind = kindIn(t);
  const hit = abilities.find(([re]) => re.test(t));
  if (hit && (/\b(fire|use|activate|call|launch|trigger)\b/.test(t) || !kind)) return [{ cmd: 'ability', ability: hit[1] }];
  // A new tower is what follows the verb, and its place what follows the tower: "Build a Scorch near the Sentry" is a Scorch.
  const b = new RegExp(`\\b(?:(${B_ANY})(?: me| us)?|(?:${B_NEW}|need|want|would like)(?: me| us)?(?: down| up)?) (?:(${COUNT}) |((?:the|that|this|my|our) ))?(${TOWER_WORD})\\b(.*)$`).exec(t);
  const built = b && (b[1] || (b[2] && !b[3])) ? kindOfWord(b[4]) : undefined;
  if (b && built) return builds(built, b[2], new RegExp(`^\\s*${PREP} (${SITE})(?![a-z0-9])`).exec(b[5])?.[1]);
  // Telegraphic: "place sentry by the north gate", "add scorch". Nothing may follow the tower but its place.
  const terse = new RegExp(`^(?:place|put|add|set up|get|give)(?: me| us)?(?: down| up)? (${TOWER_WORD})(?: ${PREP} (${SITE}))?$`).exec(t.trim().replace(/[.!]+$/, '').replace(HEAD, '').replace(TAIL, '').trim());
  const brief = terse ? kindOfWord(terse[1]) : undefined;
  if (terse && brief) return builds(brief, undefined, terse[2]);
  if (/\b(show|focus on|look at|take me)\b/.test(t)) {
    if (/hearth|core/.test(t)) return [{ cmd: 'focus', what: 'hearth' }];
    if (/gate|entrance/.test(t)) return [{ cmd: 'focus', what: 'entrance', id: placeIn(t) ?? t }];
    if (kind) return [{ cmd: 'focus', what: 'tower', tower: kind }];
    if (/enem|threat|boss|carrier/.test(t)) return [{ cmd: 'focus', what: 'threat' }];
  }
  return [];
}

/** "Building a Sentry near the north gate" for replies written without the LLM. A place is named as the game knows it, or not at all. */
export function describeCommand(c: AdvisorCommand, d: GameDigest, request = ''): string {
  const one = (id: number | undefined): string => {
    const t = d.towers.find((x) => x.id === id);
    return t ? `the ${name(t.kind)} ${placeName(d, t)}` : 'that tower';
  };
  const group = (w: { cmd: string; which: string; tower?: string; id?: number }): string =>
    w.which === 'all' ? 'everything we can afford' : w.which === 'id' ? one(w.id)
      : w.which === 'selected' ? one(d.selectedTowerId ?? undefined)
        : (() => { const k = kindOf(w.tower); const n = d.towers.filter((t) => t.kind === k).length; return k ? `the ${n > 1 && namesSeveral(request, k, w.cmd === 'upgrade') ? many(k) : name(k)}` : 'those'; })();
  switch (c.cmd) {
    case 'build': { const where = c.near ? locate(c.near, d)?.name : undefined; return `Building ${a(kindOf(c.tower) ? name(kindOf(c.tower)!) : c.tower)}${where ? ` near ${where}` : ''}`; }
    case 'upgrade': return `Upgrading ${group(c)}`;
    case 'sell': return `Selling ${group(c)}`;
    case 'ability': { const k = oneOf(c.ability, ABILITY_KINDS); return `${k ? ABILITIES[k].name : c.ability} away`; }
    case 'speed': return c.value === 1 ? 'Normal speed' : `Running at ${c.value === 2 ? 'double' : 'four times'} speed`;
    case 'pause': return 'Holding';
    case 'nextWave': return 'Letting the next wave in';
    case 'focus': return 'On your screen';
  }
}

/** The game's own words for a list of commands, one sentence for each thing done: "Building 2 Sentries near the Hearth", "Upgrading the Lance". */
export function describeCommands(commands: readonly AdvisorCommand[], d: GameDigest, request = ''): string[] {
  const lines = new Map<string, { n: number; c: AdvisorCommand }>();
  /** Towers that this order builds, so that "next to it" can be said: "Building a Stasis near the Quake". */
  const fresh: DigestTower[] = [];
  for (const c of commands) {
    const text = describeCommand(c, fresh.length ? { ...d, towers: [...d.towers, ...fresh] } : d, request);
    lines.set(text, { n: (lines.get(text)?.n ?? 0) + 1, c });
    const kind = c.cmd === 'build' ? kindOf(c.tower) : undefined;
    if (kind) fresh.push({ id: -1 - fresh.length, kind, level: 0, x: -99, z: -99, kills: 0, damage: 0 });
  }
  return [...lines].map(([text, { n, c }]) => {
    const kind = c.cmd === 'build' ? kindOf(c.tower) : kindFor(c, d);
    if (n < 2 || !kind) return text;
    // Two of a kind at one place: "the Sentry by the gate" twice is "2 Sentries by the gate".
    return c.cmd === 'build' ? text.replace(`Building ${a(name(kind))}`, `Building ${n} ${many(kind)}`) : text.replace(`the ${name(kind)}`, `${n} ${many(kind)}`);
  });
}

// ------------------------------------------------------------------------------ what a reply says against what is done

/** Words that say a thing is done or under way, by the command that would do it. "Well placed" and "placing the order" are ROOK's idioms. */
const SAYS: Record<'build' | 'upgrade' | 'sell' | 'set' | 'undo' | 'pause' | 'resume' | 'wave', RegExp> = {
  build: /\b(?<!well )plac(?:ed|ing)\b(?! the order)|\b(?:planted|mounted|built|building|rebuilt|rebuilding|going up|goes up)\b|\b(?:is|are) (?:up(?! to\b)|in position)\b/i,
  upgrade: /\bupgrad(?:ed|ing)\b/i,
  sell: /\b(?:sold|selling|scrapp(?:ed|ing)|dismantl(?:ed|ing))\b/i,
  set: /\bset to\b|\b(?:priority|targeting|focus)(?: is)? set\b|\balready set\b/i,
  // There is no command for any of these, so they are never what was done.
  undo: /\b(?:cancell?ed|undone|reverted|relocated|swapped|rewound)\b|\bmoved (?:it|the|that|them|both)\b/i,
  pause: /\bpaus(?:ed|ing)\b/i,
  resume: /\b(?:unpaus(?:ed|ing)|resum(?:ed|ing))\b/i,
  wave: /\bwave (?:is )?(?:called|released|sent)\b|\bcalling (?:in )?the next wave\b|\b(?:letting|sending|bringing) (?:the next wave|them) (?:in|on)\b/i,
};
const named = (text: string): TowerKind[] => {
  const t = text.toLowerCase().replace(/orbital lance/g, ' ');
  return TOWER_KINDS.filter((k) => new RegExp(`\\b(?:${k}|${name(k).toLowerCase()}${k === 'sentry' ? '|sentrie' : ''})(?:e?s)?\\b`).test(t));
};

/** The reply names towers, and not the kind this upgrade or sale is for: "The Scorch is gone" beside the sale of a Sentry. */
export function speaksOfAnother(text: string, c: AdvisorCommand, d: GameDigest): boolean {
  const kind = kindFor(c, d);
  const towers = named(text);
  return !!kind && towers.length > 0 && !towers.includes(kind);
}

/** Where the reply says a tower is built, it names one that is not being built: "Lance is up by the north gate" beside a Rail. */
function buildsAnother(told: string, commands: readonly AdvisorCommand[]): boolean {
  const kinds = commands.flatMap((c) => (c.cmd === 'build' ? [kindOf(c.tower)] : []));
  return kinds.length > 0 && told.split(/(?<=[.!?])\s+/).some((s) => { const towers = named(s); return SAYS.build.test(s) && towers.length > 0 && !towers.some((k) => kinds.includes(k)); });
}

/** The gates and the Hearth that a reply names, and whether it names ground the game has no name for ("on the left", "between the gates"). */
function placesNamed(text: string, d: GameDigest): { areas: Set<string>; other: boolean } {
  const t = text.toLowerCase();
  const areas = new Set<string>();
  let other = /\b(?:on|to|at|in) the (?:left|right|front|back|rear|middle|far side|near side)\b|\bbetween the (?:gates|entrances)\b|\b(?:left|right) (?:side|flank)\b|\bhigh ground\b/.test(t);
  if (/\bhearth\b/.test(t)) areas.add('the Hearth');
  for (const m of t.matchAll(new RegExp(`\\b(?:${DIR} )?(?:gate|entrance)\\b(?: [a-z0-9]\\b)?`, 'g'))) {
    const at = locate(m[0], { ...d, towers: [] }) ?? locate(m[0].replace(/ [a-z0-9]$/, ''), { ...d, towers: [] });
    if (at) areas.add(at.name);
    else other = true;
  }
  return { areas, other };
}

/**
 * The reply puts what is done at another place than where it is done: "Sentry is up on the left" for one by the Hearth, "The Scorch
 * by the Hearth is sold" for the one by the gate. Each command is held against the sentences that speak of it; a reply that names
 * no place says nothing wrong.
 */
export function speaksOfAnotherPlace(text: string, commands: readonly AdvisorCommand[], d: GameDigest): boolean {
  const all = text.split(/(?<=[.!?])\s+/).filter((x) => !x.trim().endsWith('?'));
  return commands.some((c, i) => {
    if (c.cmd !== 'build' && c.cmd !== 'upgrade' && c.cmd !== 'sell') return false;
    const kind = c.cmd === 'build' ? kindOf(c.tower) : kindFor(c, d);
    const about = all.filter((x) => SAYS[c.cmd].test(x) || (kind && named(x).includes(kind)));
    const said = placesNamed((about.length ? about : all).join(' '), d);
    if (c.cmd === 'build') {
      if (said.other) return true;
      // Beside a tower that this order builds first, it stands where that one does.
      const first = c.near && !locate(c.near, d) ? commands.slice(0, i).find((x) => x.cmd === 'build' && x.tower === kindIn(c.near ?? '')) : undefined;
      const near = first?.cmd === 'build' ? first.near : c.near;
      const at = near ? locate(near, d) : null;
      return said.areas.size > 0 && !(at && said.areas.has(areaOf(d, at.at)));
    }
    const tower = d.towers.find((t) => t.id === towerOf(c, d));
    return !!tower && said.areas.size > 0 && !said.areas.has(areaOf(d, tower));
  });
}

/** How many towers the upgrades or the sales among these commands are for. */
function towersFor(cmd: 'upgrade' | 'sell', commands: readonly AdvisorCommand[], d: GameDigest, request: string): number {
  let n = 0;
  for (const c of commands) {
    if (c.cmd !== cmd) continue;
    const fit = (t: DigestTower): boolean => cmd === 'sell' || (t.level < 2 && !t.busy);
    if (c.which === 'all') n += d.towers.filter(fit).length;
    else if (c.which === 'kind' && c.tower && namesSeveral(request, c.tower, cmd === 'upgrade')) n += d.towers.filter((t) => t.kind === c.tower && fit(t)).length;
    else n++;
  }
  return n;
}
const NUMBERS = /\b(both|two|three|four|five|six|seven|eight|nine|ten)\b(?! (?:hundred|thousand|flux|seconds?|waves?|cores?|gates?))/i;

/** "All six upgraded" beside four upgrades, "Both Scorches planted" beside one: the number in the reply is not the number done. */
function speaksOfAnotherNumber(told: string, commands: readonly AdvisorCommand[], d: GameDigest, request: string): boolean {
  const done = { build: commands.filter((c) => c.cmd === 'build').length, upgrade: towersFor('upgrade', commands, d, request), sell: towersFor('sell', commands, d, request) };
  return told.split(/(?<=[.!?])\s+/).some((s) => {
    const m = NUMBERS.exec(s);
    const n = m ? (m[1].toLowerCase() === 'both' ? 2 : NUMBER_WORD.indexOf(m[1].toLowerCase())) : 0;
    // "Sentries going up" beside one Sentry: several are said, and one is done.
    const several = new RegExp(`\\b${TOWER_WORD}\\b`, 'gi').exec(s) !== null && [...s.toLowerCase().matchAll(new RegExp(`\\b${TOWER_WORD}\\b`, 'g'))].some((w) => isSeveral(w[0]));
    return (['build', 'upgrade', 'sell'] as const).some((cmd) => done[cmd] > 0 && SAYS[cmd].test(s) && ((n > 0 && done[cmd] !== n) || (several && done[cmd] === 1)));
  });
}

/** "I will call the next wave once this one is cleared", beside a wave that is called now: a deed is promised for later and done at once. */
const LATER = /\b(?:i|we) (?:will|shall) (?:call|send|upgrade|build|sell|place|fire|do (?:it|that|so)|queue|hold the order)\b[^.!?]*\b(?:once|when|after|as soon as|the moment|later)\b/i;
/** "Speed set to triple" beside four times: the speed in the reply is not the one that is set. */
const SPEED_WORD: Record<number, RegExp> = { 1: /\b(?:normal|1 ?x)\b/i, 2: /\b(?:double|twice|two times|2 ?x)\b/i, 4: /\b(?:four times|quadruple|4 ?x|full)\b/i };
function speaksOfAnotherSpeed(told: string, commands: readonly AdvisorCommand[]): boolean {
  const set = commands.flatMap((c) => (c.cmd === 'speed' ? [c.value] : []));
  if (!set.length) return false;
  const about = told.split(/(?<=[.!?])\s+/).filter((x) => /\b(?:speed|clock)\b/i.test(x)).join(' ');
  return NO_SUCH_SPEED.test(about.toLowerCase()) || [1, 2, 4].some((v) => !set.includes(v) && SPEED_WORD[v].test(about));
}

/** "I cannot upgrade it yet" beside an upgrade that will run. */
const DENIES: Record<'build' | 'upgrade' | 'sell', RegExp> = {
  build: /\b(?:cannot|could not|will not|unable to|not able to) (?:build|place|afford)\b/i,
  upgrade: /\b(?:cannot|could not|will not|unable to|not able to) upgrade\b/i,
  sell: /\b(?:cannot|could not|will not|unable to|not able to) sell\b/i,
};
/** What a reply beside nothing but a look must not say: "I have it focused on the heaviest threat", "The Lance is now prioritising the carrier". */
const AIMS = /\b(?:focus(?:ed|ing)? (?:on|fire)|prioriti[sz]\w*|priority|targeting|will (?:now )?(?:target|shoot|engage|aim at|hold fire|go for|favou?r))\b/i;
/** A model that sent a look for an order that is not about looking has taken the order for something it cannot do: this is what it then says. */
export const claimsAim = (text: string): boolean => AIMS.test(text.split(/(?<=[.!?])\s+/).filter((x) => !x.trim().endsWith('?') && !NOT_SO.test(x) && !/\b(?:no|nor|without)\b/i.test(x)).join(' '));

/**
 * Whether a reply may stand beside the commands that will run: it speaks of no building, upgrade, sale, setting or undoing that is
 * not among them, denies none that is, names no other tower, place or number than theirs, and beside a look alone it does not say
 * that a tower was told what to shoot.
 */
export function fits(text: string, commands: readonly AdvisorCommand[], d: GameDigest, request: string): boolean {
  const has = (cmd: AdvisorCommand['cmd']): boolean => commands.some((c) => c.cmd === cmd);
  // What the reply asks is not what it says is done: "Sentry is up. Which Scorch are we upgrading?"
  const told = text.split(/(?<=[.!?])\s+/).filter((x) => !x.trim().endsWith('?')).join(' ');
  // Beside a look alone the reply is an answer or a description ("It is upgraded and busy"), unless it says what a tower was told to do.
  if (commands.length > 0 && commands.every((c) => c.cmd === 'focus')) return !(AIMS.test(told) || SAYS.set.test(told) || SAYS.undo.test(told));
  if ((SAYS.build.test(told) && !has('build')) || (SAYS.upgrade.test(told) && !has('upgrade')) || (SAYS.sell.test(told) && !has('sell')) || (SAYS.set.test(told) && !has('speed')) || SAYS.undo.test(told)
    || (SAYS.pause.test(told) && !has('pause')) || (SAYS.resume.test(told) && !has('speed')) || (SAYS.wave.test(told) && !has('nextWave'))) return false;
  if ((['build', 'upgrade', 'sell'] as const).some((cmd) => has(cmd) && DENIES[cmd].test(text))) return false;
  if (commands.some((c) => speaksOfAnother(text, c, d)) || buildsAnother(told, commands) || LATER.test(told)) return false;
  return !speaksOfAnotherPlace(told, commands, d) && !speaksOfAnotherNumber(told, commands, d, request) && !speaksOfAnotherSpeed(told, commands);
}

/**
 * What a reply with no command behind it must not say: that a thing is built, upgraded, sold, set or fired. Sentence by sentence:
 * "Nothing was built", "They are bolted down once placed" and "Confirm and I will do it" say no such thing.
 */
/** "The Scorch", "both", and also "Scorch towers" (seen in the page: "Both Scorch towers sold." with nothing sold). */
const SUBJECT = `(?:${TOWER_WORD}(?: (?:towers?|turrets?|guns?))?|towers?|turrets?|guns?|it|they|both)`;
/** One tower, for what is said of its state: "They are planted and stay put" is about towers in general. */
const ONE = `(?:${anyOf([...TOWER_KINDS, ...TOWER_KINDS.map((k) => TOWERS[k].name)])}|tower|turret|gun)`;
/** "Upgrading the Scorch will sharpen its burn", "Moving it costs flux" and "Upgrading it may help" say what a deed would do, not that it is done. */
const WOULD = String.raw`(?![^.,;]*\b(?:will|would|could|can|may|might|should|costs?|runs|means|takes|leaves|gives|is|adds|helps?|wastes|trades|buys)\b)`;
/** "I recommend placing a Scorch", "worth upgrading it": advice, and what is going on anyway ("is still upgrading"). */
const ADVISED = String.raw`(?<!\b(?:recommend|suggest|consider|advise|worth|try|about|of|by|for|from|without|before|after|than|is|are|was|were|be|been|keep|still|already|currently|mean|means) )`;
/** "The Scorch by the Hearth", without running on into "can be upgraded" or "was sold on your last order". */
const WHERE_IT_IS = String.raw`(?: ${PREP} (?:(?!\b(?:can|could|may|might|will|would|should|must|cannot|not|never|be|been|being|was|were|is|are|has|have|had)\b)[a-z ]){3,30}?)?`;
/** What a reply says is done to the field: built, upgraded, sold, undone. */
const DONE: RegExp[] = [
  /^(?:already )?(?:done|built|placed|upgraded|sold|on it|right away)\b/i,
  new RegExp(String.raw`^(?:already )?(?:building|placing|upgrading|selling)\b${WOULD}`, 'i'),
  new RegExp(String.raw`^(?:cancell?ed|undone|reverted|moved|relocated|rewound|restarted|cancell?ing|undoing|moving|relocating|rewinding|restarting)\b${WOULD}`, 'i'),
  /\b(?<!well |fully )(?:done|upgraded|sold|placed|built)[,.]? warden\b/i,
  // "Sentry is upgraded and ready." Not "The Scorch is built short-range by design".
  new RegExp(`\\b${ONE}${WHERE_IT_IS} (?:is|has been) (?:now |already )?(?:placed|built(?! (?:short|long|for|to|like|as|of)\\b)|upgraded|sold|up(?! to\\b)|set|in position|mounted|planted|gone)\\b`, 'i'),
  new RegExp(`\\b${SUBJECT} (?:up|standing) ${PREP} `, 'i'),
  new RegExp(`\\b(?:placed|planted|mounted|going up|goes up|built) ${PREP} `, 'i'),
  new RegExp(`(?:^|[,;] )(?:(?:the|that|both|all|every|each|selected|an?|another|one|two|three|four|five|six) )*${SUBJECT}${WHERE_IT_IS} (?:upgraded|sold|placed|built)\\b`, 'i'),
  // "Upgrading the Sentry now." Not "Upgrading the Scorch will sharpen its burn", which is what an upgrade would do.
  new RegExp(String.raw`${ADVISED}\b(?:placing|building|upgrading|selling) (?:it|them|now|both|one|two|the|a|an|that)\b${WOULD}`, 'i'),
];
/** What a reply says is set, switched or shown: after a reply has begun by declining, these are part of the explanation ("I can focus the view on it"). */
const SET: RegExp[] = [
  /\bflux (?:spent|gone)\b(?! on\b)/i,
  /\bset to\b|\b(?:priority|priorities|targeting|focus)(?: is| has been)? (?:set|adjusted|changed|updated|switched|locked)\b|\balready set\b/i,
  /\bwill (?:now )?(?:prioriti[sz]e|track priority)\b|\b(?:is|are) now (?:prioriti[sz]ing|targeting|focus(?:s)?ed on)\b|\bhave (?:it|them) focus(?:s)?ed on\b|\b(?:towers|guns) focus(?:s)?ed on\b/i,
  // The clock and the waves: "Paused.", "I will double the clock now", "Speed is at four times", "Next wave called in".
  /^(?:paused|pausing|resumed|resuming|unpaused)\b|\b(?:game|clock|battle|time|field) (?:is )?(?:now )?(?:paused|stopped|frozen|resumed)\b/i,
  /\b(?:speed|clock)(?: is)? (?:now )?(?:doubled|quadrupled|halved|at (?:double|four|normal|half|two|1|2|4))\b|\b(?:will|shall) (?:now )?(?:double|halve|quadruple|pause|stop|slow|speed up) (?:the )?(?:clock|speed|time|game)\b|\b(?:doubling|halving|quadrupling|slowing|speeding up) (?:the )?(?:clock|speed|time|game)\b|\brunning at (?:double|four times|normal|half)\b/i,
  /\bwave(?: \w+)? (?:is )?(?:called|released|sent)\b|\bcalling (?:in )?the next wave\b|\b(?:letting|sending|bringing) (?:the next wave|them) (?:in|on)\b/i,
  /\b(?:orbital lance|overclock|recall pulse|pulse|strike)(?: is)? (?:away|fired|launched|engaged)\b/i,
  /^(?:camera|view) on\b|\b(?:camera|view) (?:is (?:now )?on|moved|shifted)\b|\b(?:focus(?:s)?ing on|shifting (?:focus|the view)|showing you)\b|\bon your screen\b/i,
];
/**
 * A yes to an order there is no command for: "Understood, Warden. The Sentry will hold fire until you give the word." Not "Noted.
 * The Scorch will be there when you decide", nor "They will hold position".
 */
const WILL_DO = new RegExp(`^(?:understood|noted|acknowledged|very well|as you wish|certainly|of course|aye)\\b[^.!?]*[.!?] (?:the |that |both |all )?${SUBJECT}${WHERE_IT_IS} will\\b(?! (?:be(?! (?:upgraded|sold|built|placed|moved|set|scrapped|swapped)\\b)|stay|remain|stand|sit|wait|still|keep|continue|not|cost|need|take|hold (?:position|steady|as|where))\\b)`, 'i');
/** Sentences that say what is not so, or why nothing is done: "Nothing was built", "The Lance is already fully upgraded, Warden", "It is still being built". */
const NOT_SO = /^(?:nothing|none|no|not|never)\b|\b(?:not|never|cannot|no longer|once|if|would|unless|until|still|fully upgraded|at its limit|there (?:is|are) no|(?:can|could|may|might|should) be|(?:was|were|had been) already)\b/i;
/** A reply that offers and waits: "Every tower sold. Confirm and I will clear them", "Say the word and I will spend it". Not "Nothing further to confirm". */
const OFFERS = /(?:^|[.!?,;] ?)(?:please )?confirm\b|\b(?:if|once|when) you confirm\b|\bsay the word\b|\bno command\b/i;
/**
 * A reply that begins by declining: "I cannot move towers, Warden. They are planted and stay put." What it goes on to say may still
 * be a claim: "There is no Stasis on the field to sell. Sentry is upgraded and ready."
 */
const DECLINES = /^(?:(?:i|we) )?(?:cannot|can not|could not|do not|will not|am not|are not)\b|^(?:no|not|nothing|none|never|there is no|that is not)\b/i;
export function claimsDeed(text: string): boolean {
  // "Every tower sold. Confirm and I will clear them" is an offer all through. "Lance placed at the gate. Shall I put the second one
  // there?" is a claim and a question.
  if (OFFERS.test(text)) return false;
  const declines = DECLINES.test(text);
  if (!declines && WILL_DO.test(text)) return true;
  // Sentence by sentence, and not what is asked: "Where do you want it placed, Warden?" After a decline, only what is said to be
  // done to the field counts, and not what was so already ("That tower is already gone").
  return text.split(/(?<=[.!?])\s+/).slice(declines ? 1 : 0).some((s) => !s.trim().endsWith('?') && !/\bshall i\b/i.test(s) && !NOT_SO.test(s)
    && (declines ? !/\balready\b/i.test(s) && DONE.some((re) => re.test(s)) : [...DONE, ...SET].some((re) => re.test(s))));
}

/** The reply says that a tower has no upgrade left: "The Lance is fully upgraded", "No further upgrade available for it". */
const AT_LIMIT = /\bfully upgraded\b|\bat its limit\b|\bat maximum\b|\bno (?:further|more|second) upgrades?\b|\bas sharp as it gets\b/i;
/**
 * A refusal that the game can check: the reply says a tower is at its limit, and every tower of the kinds it names is. Then "Already
 * done, Warden. The Lance is fully upgraded" is the true reason, not a claim.
 */
export function atLimit(text: string, d: GameDigest): boolean {
  const kinds = named(text);
  return AT_LIMIT.test(text) && kinds.length > 0 && kinds.every((k) => d.towers.some((t) => t.kind === k) && d.towers.every((t) => t.kind !== k || t.level >= 2));
}

/**
 * The narrower claim, for an answer to a question: that the thing is being done now ("Building it now", "Placing it by the Hearth",
 * "Rail going up by the gate", "I will double the clock now"). What is going on anyway is not one ("Two Sentries by the gate, both
 * upgrading to Mk II"), nor is "Already done, Warden. The Sentry is upgraded", which may be the true answer to "Should I upgrade
 * the Sentry?".
 */
const DOING = new RegExp(String.raw`^(?:(?:i am|we are|now) )?(?:placing|building|upgrading|selling)(?: (?:it|them|both|one|two|that|this|(?:the|an?|another|two|three|both) [a-z ]{1,40}?))?(?: (?:now|right away|at once))?(?: ${PREP} [a-z ]{2,40}?)?(?: now)?$`, 'i');
const NOW: RegExp[] = [
  /^(?:done|on it|right away)\b/i,
  /(?<!\b(?:is|are|was|were|be|been|still|already) )\b(?:going|goes) up\b/i,
  /\b(?:i|we) (?:will|shall) (?:now )?(?:build|place|upgrade|sell) (?:it|them|both|one|that)\b|\b(?:i|we) (?:will|shall) (?:now )?(?:double|halve|quadruple|pause) (?:the )?(?:clock|speed|game)\b/i,
];
export function claimsNow(text: string): boolean {
  if (DECLINES.test(text) || OFFERS.test(text)) return false;
  return text.split(/(?<=[.!?])\s+/).some((s) => !s.trim().endsWith('?') && !/\bshall i\b/i.test(s) && !NOT_SO.test(s)
    && (NOW.some((re) => re.test(s)) || s.replace(/[.!]+$/, '').split(/[,;:] /).some((clause) => DOING.test(clause.trim()))));
}
