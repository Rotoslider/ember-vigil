/**
 * VESTA and ROOK: comms from live game state, pre-wave intel, and answers to the Warden.
 *
 * Urgent events use authored barks at once; a language model would be late. Everything else may be
 * written by the LLM and falls back to the same bark pools. One line at a time, with priorities,
 * cooldowns and a single pending slot, so the two never talk over a fight.
 */
import { modelReady, type AdvisorCommand, type AdvisorReply, type AiClient } from '../core/ai';
import { crewMember, toSeatNames } from '../core/crew';
import type { DialogueLine, EnemyKind, Speaker, TowerKind, WaveContext, WavePlan } from '../core/types';
import { Rng, clamp } from '../core/util';
import { BarkPicker, enemySeen, ownLines, type BarkSituation, type RandomSource } from '../content/barks';
import { ENEMIES, TOWERS } from '../data';
import { previewOf, type PreviewEntry } from '../director';
import { areaOf, canHitAir, digestText, enemyCount, gateName, idleTower, locate, markName, placeName, weakLane, type GameDigest } from './digest';
import { ASKS, atLimit, checkCommands, claimsAim, claimsDeed, claimsNow, leans, numberSaid, towerKind, upgradesThem, describeCommand, describeCommands, fits, hedgedSale, isOrder, isQuestion, isRemark, missesSelected, moreThanNamed, namesSeveral, oneOfSeveral, parseOrder, plainOrder, quickOrder, speaksOfAnother, speaksOfAnotherPlace, towerOf, whichOne, type CheckedCommands } from './orders';
import { CUE_GUIDE, WORLD_PRIMER, persona, personaPrompt, speechRules } from './personas';
import { finite, isObject, oneOf, pct, plain, plural, toLine } from './text';

/** What beats each kind, from the Warden's side. Also the ground truth given to the LLM. */
export const COUNTERS: Record<EnemyKind, { tip: string; towers: readonly TowerKind[] }> = {
  skitter: { tip: 'a swarm; flame and splash', towers: ['scorch', 'quake', 'mortar', 'arc', 'sentry'] },
  thrall: { tip: 'plain infantry; anything works', towers: ['sentry', 'scorch', 'mortar'] },
  husk: { tip: 'heavy plates that Sentries barely scratch; Lance, Rail or Quake', towers: ['lance', 'rail', 'quake'] },
  dart: { tip: 'very fast, first to any loose core on its road; Stasis and quick guns', towers: ['stasis', 'sentry', 'arc'] },
  warder: { tip: 'shields its neighbours; Arc breaks the dome', towers: ['arc', 'scorch', 'rail'] },
  mender: { tip: 'heals the others; kill it first', towers: ['scorch', 'sentry', 'mortar'] },
  shade: { tip: 'cloaked until a Beacon sees it', towers: ['beacon', 'arc', 'scorch'] },
  brood: { tip: 'bursts into Skitters; pop it far from the Hearth, with fire nearby', towers: ['scorch', 'mortar', 'quake'] },
  wisp: { tip: 'light flyer, ignores the road', towers: ['javelin', 'arc', 'sentry'] },
  manta: { tip: 'armoured flyer; Javelin or Lance', towers: ['javelin', 'lance', 'rail'] },
  crusher: { tip: 'enormous, carries two cores; Quake, Lance and Rail, with Stasis to hold it', towers: ['quake', 'lance', 'rail'] },
  hexer: { tip: 'jams nearby towers; outrange it or use Arc', towers: ['arc', 'rail', 'sentry'] },
  burrower: { tip: 'tunnels under every gun; only Quake reaches it below ground', towers: ['quake', 'lance'] },
  cantor: { tip: 'boss with shield phases; Arc for the shield, Quake and Rail for the rest', towers: ['arc', 'quake', 'rail'] },
  seraph: { tip: 'flying boss that silences towers under it; Javelins spread out', towers: ['javelin', 'arc', 'rail'] },
};

/** Situations the Advisor raises itself, on top of the bark situations. */
export type AdvisorSituation = BarkSituation | 'weakLane' | 'towerIdle' | 'tauntHeard';

interface Policy {
  speaker: 'vesta' | 'rook' | null; // null: either
  /** 4 critical, 3 urgent, 2 useful, 1 colour, 0 filler. */
  priority: number;
  /** Seconds before the same situation may be raised again. */
  cooldown: number;
  /** What the LLM is told. Without it the line always comes from the bark pool. */
  brief?: string;
}

const DEFAULT_POLICY: Policy = { speaker: null, priority: 1, cooldown: 45 };
const POLICY: Partial<Record<string, Policy>> = {
  lastCore: { speaker: 'vesta', priority: 4, cooldown: 60 },
  coreLost: { speaker: null, priority: 3, cooldown: 12 },
  bossSpawn: { speaker: 'vesta', priority: 3, cooldown: 30 },
  firstCoreTaken: { speaker: 'vesta', priority: 3, cooldown: 60 },
  coreTaken: { speaker: 'vesta', priority: 3, cooldown: 25 },
  finalWave: { speaker: 'vesta', priority: 2, cooldown: 60, brief: 'The final wave is starting. Say what matters most for it.' },
  waveIncoming: { speaker: null, priority: 1, cooldown: 50, brief: 'A wave is starting. One useful observation about how our defence suits it.' },
  airIncoming: { speaker: 'vesta', priority: 2, cooldown: 50, brief: 'A wave with flyers is starting. Say how ready we are for the sky.' },
  waveClear: { speaker: null, priority: 1, cooldown: 60, brief: 'The wave is over. Comment on what did the work or what to fix.' },
  waveClearFlawless: { speaker: null, priority: 1, cooldown: 90, brief: 'The wave is over and no core left the Hearth. Credit the right tower.' },
  waveClearCostly: { speaker: 'vesta', priority: 2, cooldown: 45, brief: 'The wave is over and it cost us at least one core. Say what to change before the next one.' },
  idleFlux: { speaker: 'rook', priority: 1, cooldown: 120, brief: 'A lot of flux has been sitting unspent. Suggest what it should become.' },
  weakLane: { speaker: 'vesta', priority: 2, cooldown: 150, brief: 'One gate is much weaker than the other. Point it out and suggest a tower we can afford.' },
  towerIdle: { speaker: 'rook', priority: 1, cooldown: 180, brief: 'One tower is doing almost nothing. Complain about it, and say what to do with it.' },
  coreReturned: { speaker: null, priority: 1, cooldown: 60 },
  towerJammed: { speaker: 'rook', priority: 2, cooldown: 45 },
};
const SEEN_POLICY: Policy = { speaker: 'vesta', priority: 2, cooldown: 1e9 };

/**
 * What a crew member is told about a moment for which the cast has only prepared lines. Those lines are the cast's own words,
 * so a member who brought none for the moment is asked instead, where there is time to ask.
 */
const CREW_BRIEF: Partial<Record<string, string>> = {
  missionStart: 'The battle is about to begin; no wave has started. A few words to the Warden before it does, and one thing about this ground.',
  earlyCall: 'The Warden has called the next wave in early.',
  killStreak: 'Many of them died in a few seconds. Say which tower did it, if the report shows it.',
  coreDropped: 'A carrier was killed and the core it held is drifting home.',
  coreReturned: 'A core that was taken has come home to the Hearth.',
  bossKilled: 'The boss is dead.',
  towerUpgraded: 'A tower has just been upgraded.',
  towerMaxed: 'A tower has just reached its last mark.',
  towerSold: 'A tower has just been sold.',
  towerJammed: 'Some of our towers have been jammed and are not firing.',
  placementRefused: 'The Warden tried to build where it would seal the road, which the station does not allow. Say so kindly.',
  notEnoughFlux: 'The Warden tried to buy something we cannot pay for yet.',
  stratagem: 'The Chorus has just played a trick on us.',
  quietMoment: 'Nothing has happened for a while. One remark about the field as it stands.',
  rewind: 'The Warden has turned the clock back to try again from the last checkpoint.',
  tauntHeard: 'Answer in a few words, as across a table in a game with someone you know well: a tease back, never unkind, nothing about what to build, and not a word to the Warden.',
};

/** Real seconds between two answers to the one who plays the other side: banter is the salt, not the meal. */
const RETORT_GAP = 150;
const RETORT_POLICY = (speaker: 'vesta' | 'rook'): Policy => ({ speaker, priority: 1, cooldown: RETORT_GAP });

function crewBrief(s: string): string | undefined {
  if (s.startsWith('enemySeen.')) {
    const kind = s.slice('enemySeen.'.length) as EnemyKind;
    return ENEMIES[kind] ? `The first ${ENEMIES[kind].name} of this battle is in sight. Say what it is and what answers it: ${COUNTERS[kind].tip}.` : undefined;
  }
  if (s.startsWith('towerBuilt.')) {
    const kind = s.slice('towerBuilt.'.length) as TowerKind;
    return TOWERS[kind] ? `The first ${TOWERS[kind].name} of this battle has just been built. One remark on it.` : undefined;
  }
  return CREW_BRIEF[s];
}

const policyOf = (s: string): Policy => POLICY[s] ?? (s.startsWith('enemySeen.') ? SEEN_POLICY : s.startsWith('towerBuilt.') ? { ...DEFAULT_POLICY, speaker: 'rook', cooldown: 120 } : DEFAULT_POLICY);

/** Silence required before a line of this priority, in seconds of real time. */
const GAP = [40, 16, 8, 3, 1.5];
/** How long an event stays worth mentioning while it waits for that silence. */
const FRESH = [0, 5, 8, 6, 8];

export interface AdvisorLineMeta { situation: AdvisorSituation; priority: number; source: 'llm' | 'bark' }

export interface AdvisorOptions {
  /** Receives every line the Advisor decides to say. Send it to the VoiceDirector and the comms log. */
  onLine: (line: DialogueLine, meta: AdvisorLineMeta) => void;
  rng?: RandomSource;
  /** Seconds, real time (speech does not speed up with the game). */
  now?: () => number;
  /** Settings.aiAdvisor. Default true. */
  useLlm?: boolean;
  /** Deadline for comms lines; ask() allows three times as long. Default 5 s. */
  timeoutMs?: number;
  /** The crew plays and the Warden watches (src/ai/council.ts): the lines are those of people doing the work themselves. */
  crewPlays?: boolean;
}

interface Pending { situation: AdvisorSituation; digest: GameDigest; detail: string; expires: number }

const LINE_WORDS = 26;
const REPLY_WORDS = 48;
/** For the lines that are said while the crew plays: nobody is told to build who is only watching. */
const WATCHED = 'Tonight the crew holds the Hearth itself and the Warden only watches. Speak as one of those doing the work: of what we built and what we will do next. Never tell the Warden to build, fix or change anything.';

const COMMS_SYSTEM = (who: Speaker, crewPlays = false): string => `${WORLD_PRIMER}

${personaPrompt(who)}${crewPlays ? `\n${WATCHED}` : ''}

You write one line of radio comms for this character, reacting to the situation.
At most 22 words, one or two sentences. Useful or characterful, never generic. Do not repeat or paraphrase recent lines.
Judge towers only by the report. Do no arithmetic: quote numbers from the report or leave them out. Never suggest anything we cannot afford or build.
${speechRules(who)}
${CUE_GUIDE}
Reply with the line only, on one line, starting with the cue in square brackets, like this:
[warm] The road is quiet, Warden.`;

/** With a crew in the seats, the reply still names the seat: the ids are the game's, the names are theirs. */
const seatNote = (): string => (crewMember('vesta') || crewMember('rook') ? `\n"vesta" is the seat of ${persona('vesta').name}, "rook" the seat of ${persona('rook').name}.` : '');

/** A function, as the two below: who sits in the seats is known when the question comes, not when this file loads. */
const ASK_SYSTEM = (): string => `${WORLD_PRIMER}

${personaPrompt('vesta', 'rook')}

The Warden speaks to you on the radio. Decide who answers: ${persona('vesta').name} for tactics, enemies, orders and status; ${persona('rook').name} for tower choice, hardware, cost, upgrades and selling, or when addressed.
Answer in at most 35 words, in character, with the useful fact first. For advice, name one concrete tower and place, and why.
If the Warden gives an order, issue commands for exactly that order and confirm it briefly. If it is a question, commands must be []. Never do more than was asked. If an order cannot be carried out (not enough flux, not available, no such tower), say why and send [].
If it has nothing to do with the mission, answer in one short in-character sentence and turn back to the work.
${speechRules('vesta', 'rook')}
Do no arithmetic: never say what is left over, what things add up to or what a sale returns. Quote prices and counts from the report or leave numbers out.
Never mention tower ids or JSON.

Reply with one JSON object:
{"speaker": "vesta" | "rook", "cue": "one to three words", "text": "the reply", "commands": []}${seatNote()}
Commands:
{"cmd":"build","tower":"<kind>","near":"north gate" | "gate A" | "hearth" | "<tower kind>"}   one per tower
{"cmd":"upgrade","which":"id" | "kind" | "all" | "selected","id":12,"tower":"<kind>"}
{"cmd":"sell","which":"id" | "kind" | "selected","id":12,"tower":"<kind>"}   only when told to sell
{"cmd":"ability","ability":"orbital_lance" | "overclock" | "recall_pulse"}
{"cmd":"speed","value":1 | 2 | 4}  {"cmd":"pause"}  {"cmd":"nextWave"}
{"cmd":"focus","what":"hearth" | "entrance" | "tower" | "threat","id":"gate id or tower id"}
Use "id" with an id from the tower list when the Warden means one particular tower, such as "the Scorch by the north gate".`;

/** In place of a reply that says "done" with nothing behind it. */
const NOT_DONE = 'Nothing was done, Warden. I can build, upgrade and sell towers, fire an ability, call a wave or show you a place.';
/** In place of an answer to a question, a remark or a bare "yes" that says a thing is done: whatever was done before, this did nothing. */
const NOTHING_NEW = 'Nothing new was done, Warden.';
const AS_AN_ORDER = `${NOTHING_NEW} Give it as an order and I will carry it out.`;
/** The model asks back, or leaves a sale to the Warden: "Selling it leaves us blind to flyers. Your call." */
const LEAVES_IT = /\?|\bconfirm\b|say the word|\byour (?:call|decision|choice)\b|\bif you (?:insist|are sure|are certain)\b/i;
/** The model leaves the deed to the Warden, in a sentence of its own: "Your call, Warden.", "Shall I build it?", "Say the word." */
const UP_TO_YOU = /\byour (?:call|decision|choice)\b|\bsay the word\b|\bshall i\b|\bdo you (?:still )?want\b|\bwould you like\b|\bconfirm and\b|\bif you (?:insist|wish)\b/i;
/** It asks which tower, where the Warden's words have said which: "Which tower are you selecting?" with one selected. */
const ASKS_WHICH = /\bwhich\b|\bselect(?:ed|ing)?\b|\bclearer\b|\bname (?:it|the|one)\b|\bpoint\w*\b/i;
/** "Yes", "do it", "again": words that lean on what was said before and name nothing themselves. */
const BARE = /^(?:(?:yes|yeah|yep|aye|ok(?:ay)?|sure|fine|right|good|go on|go ahead|do it|do that|do so|again|same again|once more|please|confirm|confirmed|and now|now|then|well|so|go|warden|vesta|rook)\b[\s,.!]*)+$/i;
const cmdOf = (o: Record<string, unknown>): string => String(o.cmd ?? o.command ?? o.action ?? '').toLowerCase();
/** A reason as a sentence of its own: "We have no Stasis." */
const sentence = (why: string): string => `${why.charAt(0).toUpperCase()}${why.slice(1)}.`;
/** In place of a "done" for the first words of a battle that lean on words before them: "same again" after a restart. */
const NOTHING_BEFORE = 'There is no order before this one to go by, Warden. Say what you want done.';
/** A yes to "Shall I sell the Lance?": "yes", "go ahead", "confirm", "that one". */
const AGREES = /^(?:(?:hey|well|so|and|now|then|vesta|rook)\b[\s,.!]*)*(?:yes|yeah|yep|aye|ok(?:ay)?|sure|fine|right|correct|confirm(?:ed)?|affirmative|please|do it|do that|do so|go ahead|go on|that one|the same|again)\b/i;
/** The game's own question before a sale. */
const CONFIRM = / Say it once more to confirm\.$/;
/** When nothing was understood: an empty message, or a model that was asked and did not answer. */
const SAY_AGAIN = 'I did not catch that, Warden. Say it again?';

const INTEL_SYSTEM = (crewPlays = false): string => `${WORLD_PRIMER}

${personaPrompt('vesta')}${crewPlays ? `\n${WATCHED}` : ''}

You give the pre-wave intel: one line, at most 24 words, saying what is coming and the one thing to have ready. Use the report's names and rough numbers in words. If the report is uncertain, say so in passing. Two kinds at most. Never add numbers together. Only kinds marked as flyers fly.
${speechRules('vesta')}
${CUE_GUIDE}
Reply with the line only, on one line, starting with the cue in square brackets, like this:
[warm] The road is quiet, Warden.`;

export class Advisor {
  private readonly rng: RandomSource;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private useLlm: boolean;
  private barks = new BarkPicker();
  /** How often a crew member's own line had its turn, by situation: it alternates with the model. */
  private ownTurns = new Map<string, number>();
  private prev: GameDigest | null = null;
  private readonly seen = new Set<EnemyKind>();
  private readonly lastRaised = new Map<string, number>();
  private lastSpoke = -1e9;
  private lastPriority = -1;
  private lastRetort = -1e9;
  private pending: Pending | null = null;
  private inFlight: { abort: AbortController; priority: number } | null = null;
  private readonly recent: string[] = [];
  /** The last exchanges with the Warden, as they were answered: who spoke, and the commands that went to the game. */
  /** `said`: the Warden's words as they were, where a crew member was called by name (`q` has the seat's name there). */
  private history: { q: string; said?: string; reply: AdvisorReply }[] = [];
  /** The order the Warden is being asked about, in the Warden's words: "Sell the Scorch", while "Which one?" is unanswered. */
  private open = '';
  private lostAtWaveStart = 0;
  private takenThisWave = false;
  private everTaken = false;
  private richSince = -1;
  private generation = 0;

  constructor(private readonly client: AiClient, private readonly opts: AdvisorOptions) {
    this.rng = opts.rng ?? { next: Math.random };
    this.now = opts.now ?? (() => performance.now() / 1000);
    this.useLlm = opts.useLlm ?? true;
    this.timeoutMs = opts.timeoutMs ?? 5000;
  }

  setUseLlm(on: boolean): void {
    this.useLlm = on;
  }

  /** New mission: forget everything said and seen. `known` = kinds the Warden has met before. */
  reset(known: readonly EnemyKind[] = []): void {
    this.generation++;
    this.inFlight?.abort.abort();
    this.inFlight = null;
    this.barks = new BarkPicker();
    this.ownTurns.clear();
    this.prev = null;
    this.seen.clear();
    for (const k of known) this.seen.add(k);
    this.lastRaised.clear();
    this.lastSpoke = -1e9;
    this.lastRetort = -1e9;
    this.lastPriority = -1;
    this.pending = null;
    this.recent.length = 0;
    this.history = [];
    this.open = '';
    this.takenThisWave = false;
    this.everTaken = false;
    this.richSince = -1;
  }

  /** Tell the Advisor that something else was spoken (scripted dialogue, a taunt), so it leaves room. */
  noteSpeech(text?: string): void {
    this.lastSpoke = this.now();
    this.lastPriority = 2;
    if (text) this.remember(text);
  }

  // ------------------------------------------------------------------------------ live comms

  /** Feed a snapshot once or twice per second. Finds what changed and maybe says something. */
  update(d: GameDigest): void {
    const p = this.prev;
    this.prev = d;
    if (p && p.missionId === d.missionId && d.timeSec >= p.timeSec) this.detect(p, d);
    else {
      this.lostAtWaveStart = d.cores.lost;
      for (const k of Object.keys(d.enemies) as EnemyKind[]) this.seen.add(k);
    }
    this.flush();
  }

  /**
   * The one who plays the other side has just spoken to the crew over the radio. One of the others may answer, now and then: banter
   * between people who know each other. Only where a member of the player's own crew holds that seat (the Cantor is not answered),
   * never more often than every RETORT_GAP seconds, never while something graver is waiting, being written or has just been said.
   * The answer is a line of the lowest priority that speaks at all, so an alert cuts it. True when an answer is on its way.
   */
  retort(taunt: string): boolean {
    const enemy = crewMember('cantor');
    const d = this.prev;
    const t = this.now();
    const able = (['vesta', 'rook'] as const).filter((s) => crewMember(s));
    if (!enemy || !d || !able.length || t - this.lastRetort < RETORT_GAP) return false;
    if (this.inFlight || (this.pending && policyOf(this.pending.situation).priority >= 2) || (this.lastPriority >= 3 && t - this.lastSpoke < GAP[1] / 2)) return false;
    const speaker = able[this.rng.next() < 0.6 ? 0 : able.length - 1];
    if (!this.useLlm && !ownLines('tauntHeard', speaker)) return false;
    this.lastRetort = t;
    void this.compose({ situation: 'tauntHeard', digest: d, detail: `${enemy.name}, who plays the other side tonight, has just said over the radio: "${plain(taunt, 200)}"`, expires: t + 8 }, RETORT_POLICY(speaker));
    return true;
  }

  /** Raise a situation the digest cannot show (a stratagem, a refused placement, a boss phase...). */
  notify(situation: AdvisorSituation, d: GameDigest, detail = ''): void {
    this.raise(situation, d, detail);
    this.flush();
  }

  private detect(p: GameDigest, d: GameDigest): void {
    const c = d.cores;
    const was = p.cores;
    const left = c.total - c.lost;
    // Cores first: they matter most and raise() keeps the highest priority.
    if (c.lost > was.lost) {
      if (left === 1) this.raise('lastCore', d);
      else if (left > 1) this.raise('coreLost', d);
    }
    if (c.carried > was.carried) {
      this.raise(this.everTaken ? 'coreTaken' : 'firstCoreTaken', d);
      this.everTaken = this.takenThisWave = true;
    } else if (c.home > was.home && c.lost === was.lost) this.raise('coreReturned', d);

    for (const [k, n] of Object.entries(d.enemies) as [EnemyKind, number][]) {
      if (n > 0 && !this.seen.has(k)) {
        this.seen.add(k);
        if (ENEMIES[k].size === 'boss') this.raise('bossSpawn', d, k);
        else this.raise(enemySeen(k), d);
      }
    }

    if (!p.wave.inProgress && d.wave.inProgress) {
      this.takenThisWave = false;
      this.lostAtWaveStart = c.lost;
      const air = p.preview.some((e) => ENEMIES[e.kind].flying);
      const last = d.wave.total > 0 && d.wave.index >= d.wave.total - 1;
      const what = p.preview.length ? `Our intel on it: ${p.preview.map(enemyCount).join(', ')}.` : '';
      this.raise(last ? 'finalWave' : air ? 'airIncoming' : 'waveIncoming', d, what);
    }
    if (p.wave.inProgress && !d.wave.inProgress && left > 0 && !(d.wave.total > 0 && d.wave.index >= d.wave.total)) {
      const lost = c.lost - this.lostAtWaveStart;
      const best = [...d.towers].sort((a, b) => b.damage - a.damage)[0];
      const credit = best && best.damage > 0 ? `Hardest working tower: ${TOWERS[best.kind].name} ${placeName(d, best)}.` : '';
      this.raise(lost > 0 ? 'waveClearCostly' : this.takenThisWave ? 'waveClear' : 'waveClearFlawless', d, `${lost > 0 ? `${plural(lost, 'core')} lost in it. ` : ''}${credit}`);
    }

    // Slow observations, only in the calm between waves, once the wave-clear line has had its turn.
    const affordable = d.allowedTowers.length ? Math.max(...d.allowedTowers.map((t) => t.cost)) : Infinity;
    if (d.flux > Math.max(400, affordable * 1.6)) {
      if (this.richSince < 0) this.richSince = d.timeSec;
      else if (d.timeSec - this.richSince > 40) this.raise('idleFlux', d, `${Math.floor(d.flux)} flux has been idle for a while.`);
    } else this.richSince = -1;
    if (!d.wave.inProgress && !p.wave.inProgress && d.wave.countdown > 5) {
      const lane = weakLane(d);
      if (lane) this.raise('weakLane', d, `Last wave got ${pct(lane.pressure)} of the way from ${gateName(d, lane.id)}.`);
      const idle = idleTower(d);
      if (idle) this.raise('towerIdle', d, `The ${TOWERS[idle.kind].name} ${markName(idle.level)} ${placeName(d, idle)} has ${plural(idle.kills, 'kill')} and ${Math.round(idle.damage)} damage in total.${idle.sellValue === 0 ? ' Towers cannot be sold in this battle.' : ''}`);
    }
  }

  private raise(situation: AdvisorSituation, digest: GameDigest, detail = ''): void {
    const policy = policyOf(situation);
    const t = this.now();
    if (t - (this.lastRaised.get(situation) ?? -1e9) < policy.cooldown) return;
    if (this.pending && t < this.pending.expires && policyOf(this.pending.situation).priority >= policy.priority) return;
    this.pending = { situation, digest, detail, expires: t + FRESH[policy.priority] };
  }

  private flush(): void {
    const p = this.pending;
    if (!p) return;
    const t = this.now();
    const policy = policyOf(p.situation);
    if (this.inFlight) {
      if (policy.priority <= this.inFlight.priority) return void (t >= p.expires && (this.pending = null));
      this.inFlight.abort.abort();
      this.inFlight = null;
    }
    // A graver line may follow a lighter one closely.
    const gap = policy.priority > this.lastPriority ? GAP[policy.priority] / 2 : GAP[policy.priority];
    if (t - this.lastSpoke < gap) {
      if (t >= p.expires) this.pending = null;
      return;
    }
    this.pending = null;
    this.lastRaised.set(p.situation, t);
    void this.compose(p, policy);
  }

  private async compose(p: Pending, policy: Policy): Promise<void> {
    const speaker = policy.speaker ?? (this.rng.next() < 0.6 ? 'vesta' : 'rook');
    const emit = (line: DialogueLine, source: AdvisorLineMeta['source']): void => {
      this.lastSpoke = this.now();
      this.lastPriority = policy.priority;
      this.remember(line.text);
      this.opts.onLine(line, { situation: p.situation, priority: policy.priority, source });
    };
    const bark = (): DialogueLine | null => this.fallbackLine(p, speaker);
    // A crew member (src/core/crew.ts) says a line of their own where they brought one: always when there is no time to ask the
    // model, and every other time where there is. Where they brought none, the model is asked as them, also for the moments
    // that otherwise have only prepared lines: those are the cast's words. A grave moment never waits.
    const member = crewMember(speaker);
    const own = !!member && !!ownLines(p.situation, speaker);
    const brief = policy.brief ?? (member && !own && policy.priority < 3 ? crewBrief(p.situation) : undefined);
    const turns = own ? this.ownTurns.get(p.situation) ?? 0 : 0;
    if (own) this.ownTurns.set(p.situation, turns + 1);
    if (!brief || !this.useLlm || (own && turns % 2 === 0)) {
      const line = bark();
      if (line) emit(line, 'bark');
      return;
    }
    const job = { abort: new AbortController(), priority: policy.priority };
    this.inFlight = job;
    let line: DialogueLine | null = null;
    try {
      if (modelReady(await this.client.status(), 'advisor') && this.inFlight === job) {
        const reply = await this.client.chat({
          messages: [
            { role: 'system', content: COMMS_SYSTEM(speaker, this.opts.crewPlays) },
            { role: 'user', content: `${digestText(p.digest)}\n${this.hint(p.digest)}\n${this.recentText()}\nSITUATION: ${brief} ${p.detail}` },
          ],
          maxTokens: 120, temperature: 0.8, timeoutMs: this.timeoutMs, tag: 'advisor', signal: job.abort.signal,
        });
        line = reply && toLine(reply.text, speaker, LINE_WORDS);
      }
    } catch {
      line = null;
    }
    if (this.inFlight !== job) return; // overtaken by something graver, or a new mission
    this.inFlight = null;
    if (line && !this.recent.includes(line.text)) emit(line, 'llm');
    else {
      const b = bark();
      if (b) emit(b, 'bark');
    }
  }

  private fallbackLine(p: Pending, speaker: 'vesta' | 'rook'): DialogueLine | null {
    // A line that a crew member brought for this moment comes before anything the game has ready, also for the two moments below.
    if (ownLines(p.situation, speaker)) {
      const mine = this.barks.pick(p.situation as BarkSituation, speaker, this.rng);
      if (mine) return mine;
    }
    if (p.situation === 'tauntHeard') return null; // nothing is prepared for it: an answer is the member's own or the model's, or none
    if (p.situation === 'weakLane') {
      const lane = weakLane(p.digest);
      const where = lane ? gateName(p.digest, lane.id) : 'the far gate';
      const lines = [
        `They are getting much further from ${where} than anywhere else. I would put the next tower there.`,
        `Most of our trouble comes by ${where}. It wants one more gun, Warden.`,
        `I keep looking at ${where}. So do they.`,
      ];
      return { speaker: 'vesta', text: lines[Math.floor(this.rng.next() * lines.length)] };
    }
    if (p.situation === 'towerIdle') {
      const t = idleTower(p.digest);
      if (!t) return null;
      const what = `The ${TOWERS[t.kind].name} ${placeName(p.digest, t)}`;
      // Under No Refunds the sale is worth nothing, because there is none.
      const stuck = t.sellValue === 0;
      const lines = [
        `${what} has done next to nothing. ${stuck ? 'We cannot sell it, so we had better find it some work.' : 'We could have most of our money back.'}`,
        `${what} is mostly furniture. ${stuck ? 'It is also staying.' : 'Move it or upgrade it.'}`,
        `${what} has the best view and the worst record on the platform.`,
      ];
      return { speaker: 'rook', text: lines[Math.floor(this.rng.next() * lines.length)], cue: 'dry' };
    }
    const s = p.situation as BarkSituation;
    // Each boss has lines of its own: what is true of a walker is not true of a Seraph.
    const own = s === 'bossSpawn' && p.detail ? this.barks.pick(enemySeen(p.detail as EnemyKind), speaker, this.rng) : null;
    if (own) return own;
    return this.barks.pick(s, speaker, this.rng) ?? this.barks.pick(s, null, this.rng, ['cantor', 'atlas']);
  }

  // ------------------------------------------------------------------------------ intel

  /**
   * One line before a wave. The model only ever sees what previewOf() lets the Warden know, so a low
   * accuracy cannot leak the plan.
   */
  async intel(ctx: WaveContext, plan: WavePlan, accuracy: number): Promise<DialogueLine> {
    const acc = clamp(finite(accuracy) ?? 1, 0, 1);
    const preview = previewOf(plan, acc, new Rng(ctx.seed ^ 0x1e7e1), ctx);
    const top = [...preview].sort((a, b) => b.count * ENEMIES[b.kind].threat - a.count * ENEMIES[a.kind].threat).slice(0, 4);
    const fallback = intelFallback(top, ctx, acc);
    if (!this.useLlm || !top.length) return fallback;
    try {
      if (!modelReady(await this.client.status(), 'advisor')) return fallback;
      const airReady = [...new Set(ctx.towers.filter(canHitAir).map((t) => TOWERS[t.kind].name))];
      const kinds = [...new Set(ctx.towers.map((t) => TOWERS[t.kind].name))];
      const reply = await this.client.chat({
        messages: [
          { role: 'system', content: INTEL_SYSTEM(this.opts.crewPlays) },
          {
            role: 'user',
            content: `Wave ${ctx.waveIndex + 1}. Report confidence: ${acc >= 0.85 ? 'high' : acc >= 0.5 ? 'fair' : 'poor'}.\nSeen: ${top.map((e) => `${enemyCount(e)} (${ENEMIES[e.kind].flying ? 'flyer' : 'on foot'})`).join(', ')}.\n` +
              `What beats them: ${top.map((e) => `${ENEMIES[e.kind].name}: ${COUNTERS[e.kind].tip}`).join('. ')}.\n` +
              `Our towers: ${kinds.join(', ') || 'none'}. Of these, ${airReady.join(', ') || 'none'} can hit flyers.\n${this.recentText()}`,
          },
        ],
        maxTokens: 120, temperature: 0.7, timeoutMs: this.timeoutMs, tag: 'advisor',
      });
      const line = reply && toLine(reply.text, 'vesta', LINE_WORDS);
      if (!line) return fallback;
      this.remember(line.text);
      return line;
    } catch {
      return fallback;
    }
  }

  // ------------------------------------------------------------------------------ questions and orders

  /** Answer what the Warden typed or said. Always resolves; commands are checked and ready to execute. */
  async ask(text: string, d: GameDigest): Promise<AdvisorReply> {
    const said = plain(text, 400);
    // The readers below know the cast by name: "Mara, sell the Lance" reads "vesta, sell the Lance" to them. The model gets the words as said.
    const q = toSeatNames(said);
    if (!q) return { speaker: 'vesta', text: SAY_AGAIN, commands: [] };
    const generation = this.generation;
    this.noteSpeech();
    const quick = quickOrder(q);
    // "Show me the other gate": the reflex cannot tell which gate, and a model that has the conversation may.
    const lost = !!quick && this.useLlm && quick.some((c) => c.cmd === 'focus' && c.what === 'entrance') && !checkCommands(quick, d, q).commands.length;
    const earlier = this.unanswered(q);
    let reply: AdvisorReply | null = quick && !lost ? this.answer(q, d, quick) : null;
    const model = !reply && this.useLlm ? await this.askLlm(q, d, earlier, said) : 'none';
    if (model !== 'none' && model !== 'silent') reply = model;
    // The keyword reader is for a game without a model. Where a model was asked and did not answer (it timed out, or wrote
    // nothing that can be used), only an order in so many words is carried out, and anything else is asked for again.
    if (!reply && model === 'silent' && !isQuestion(q)) {
      const sure = plainOrder(q);
      reply = sure ? this.answer(q, d, sure) : { speaker: 'vesta', text: SAY_AGAIN, commands: [] };
    }
    reply ??= this.answer(q, d, isQuestion(q) ? [] : parseOrder(q, d));
    if (generation === this.generation) {
      this.noteSpeech(reply.text);
      this.history = [...this.history, said === q ? { q, reply } : { q, said, reply }].slice(-3);
      // A question back leaves the order open, through as many answers as it takes. The answer to the game's own "Shall I sell
      // the Lance?" is an order to sell it, whatever the words were that led to the question.
      this.open = /\?|I need to know/.test(reply.text) && !reply.commands.some((c) => c.cmd === 'sell') ? (CONFIRM.test(reply.text) ? 'sell it' : earlier || q) : '';
    }
    return reply;
  }

  /** The game could not carry out all of an answer (flux went elsewhere, a site was taken): remember what was said and done in its place. */
  amend(reply: AdvisorReply, text: string, commands: AdvisorCommand[]): void {
    this.history = this.history.map((h) => (h.reply === reply ? { ...h, reply: { ...reply, text, commands } } : h));
  }

  /** A rewind: what was ordered since the checkpoint did not happen, and its towers' ids may be in use again. */
  forget(): void {
    this.generation++;
    this.history = [];
    this.open = '';
  }

  /** 'none': there is no model to ask. 'silent': it was asked and gave nothing that can be used. */
  private async askLlm(q: string, d: GameDigest, earlier: string, said = q): Promise<AdvisorReply | 'none' | 'silent'> {
    let asked = false;
    try {
      if (!modelReady(await this.client.status(), 'advisor')) return 'none';
      asked = true;
      const about = (Object.keys(COUNTERS) as EnemyKind[]).filter((k) => q.toLowerCase().includes(k) || d.preview.some((e) => e.kind === k) || d.enemies[k]);
      const facts = about.length ? `\nWhat beats them: ${about.map((k) => `${ENEMIES[k].name}: ${COUNTERS[k].tip}`).join('. ')}.` : '';
      const res = await this.client.chat({
        messages: [
          { role: 'system', content: ASK_SYSTEM() },
          { role: 'user', content: `REPORT\n${digestText(d)}${facts}\n${this.hint(d)}` },
          ...this.history.flatMap((h) => [
            { role: 'user' as const, content: `WARDEN: ${h.said ?? h.q}` },
            { role: 'assistant' as const, content: JSON.stringify({ speaker: h.reply.speaker, text: h.reply.text, commands: h.reply.commands }) },
          ]),
          { role: 'user', content: `WARDEN: ${said}` },
        ],
        json: true, maxTokens: 320, temperature: 0.6, timeoutMs: this.timeoutMs * 3, tag: 'advisor',
      });
      if (!isObject(res?.json)) return 'silent';
      const speaker = oneOf(res.json.speaker, ['vesta', 'rook'] as const) ?? 'vesta';
      const line = toLine(res.json.text, speaker, REPLY_WORDS, res.json.cue);
      if (!line) return 'silent';
      return { ...this.settle(q, d, line, res.json.commands, earlier), speaker };
    } catch {
      return asked ? 'silent' : 'none';
    }
  }

  /**
   * The order the Warden is still being asked about: "Sell the Scorch" - "Which one?" - "The one by the Hearth". The answer is part
   * of that order, so its words count for what may be sold. A "no", a question, or a new order, is not an answer.
   */
  private unanswered(q: string): string {
    // Nor is a sale that is only thought about ("we may have to sell it") an answer to "Shall I sell it?", nor a remark ("the
    // Scorch looks lonely"): the answer to that question is a yes.
    if (!this.open || isOrder(q) || isQuestion(q) || hedgedSale(q)) return '';
    const last = this.history[this.history.length - 1];
    if (last && CONFIRM.test(last.reply.text) && !AGREES.test(q)) return '';
    return /^(?:no|nope|not|never|cancel|stop|wait|leave|forget)\b[\s,.!]*(?:warden[\s,.!]*)?$|\b(?:do not|don['’]?t|never mind|cancel|forget it|leave it)\b/i.test(q) ? '' : this.open;
  }

  /**
   * What is done and what is said, from the model's reply and the Warden's own words. The reply was written before its commands were
   * checked, and the model does not always send the command it speaks of: the words must never say what will not happen, and nothing
   * must happen that the Warden did not ask for. `raw`: the model's commands as it sent them. `earlier`: see unanswered().
   */
  private settle(q: string, d: GameDigest, line: DialogueLine, raw: unknown, earlier: string): AdvisorReply {
    const asking = isQuestion(q);
    const sent = (Array.isArray(raw) ? raw : isObject(raw) ? [raw] : []).filter(isObject);
    const last = this.history[this.history.length - 1];
    // A sale cannot be taken back. Where the model and the Warden's words do not agree on it, the Warden is asked first, by the
    // tower's name, and saying it again is enough.
    const confirm = (c: AdvisorCommand): string => `Shall I sell ${describeCommand(c, d, q).replace(/^Selling /, '')}, Warden? Say it once more to confirm.`;
    const twice = (c: AdvisorCommand): boolean => !!last && !last.reply.commands.some((x) => x.cmd === 'sell')
      && (last.reply.text.endsWith(confirm(c)) || (last.reply.text.includes('?') && last.q.toLowerCase() === q.toLowerCase()));

    if (asking || isRemark(q)) {
      // Questions, thanks and remarks change nothing on the field. At most the view moves, where the words ask where a thing is.
      const { commands } = asking ? checkCommands(raw, d, q, earlier) : { commands: [] };
      const acted = sent.some((o) => /build|upgrade|sell|ability|speed|pause|wave/.test(cmdOf(o)));
      // The model took it for an order and wrote as if it were carried out ("Can we get a Lance?" - "Building it now"). What it would
      // do is offered, not done and not confirmed; an answer that speaks of what was done before stands. A reply to thanks that
      // came with commands was written for them, whatever it says.
      // Advice stands beside a command that is not carried out ("A Sentry by the Hearth would help"); so does a question.
      const advises = /\b(?:would|could|should|might|suggest|recommend|consider|advise)\b|\?/i.test(line.text) && !claimsDeed(line.text);
      if (!(asking ? (acted ? !advises : claimsNow(line.text)) : acted)) return { ...line, commands };
      const would = asking && acted ? checkCommands(raw, d, q, earlier, { offer: true }) : { commands: [], refused: [] };
      const offered = would.commands.filter((c) => c.cmd === 'build' || c.cmd === 'upgrade' || c.cmd === 'sell');
      const selling = offered.filter((c) => c.cmd === 'sell');
      const text = offered.length === 1 && selling.length === 1 && towerOf(selling[0], d) !== undefined ? confirm(selling[0])
        : offered.length && !selling.length ? `Shall I ${describeCommands(offered, d, q).map((x) => x.replace(/^Building/, 'build').replace(/^Upgrading/, 'upgrade')).join(' and ')}, Warden?`
          : '';
      if (!text && would.refused.length) return { ...this.refusal(would.refused), commands };
      return { speaker: line.speaker, text: text || (asking ? AS_AN_ORDER : NOTHING_NEW), commands };
    }

    const model = checkCommands(raw, d, q, earlier);
    /** What a command comes to, so that two ways of writing the same thing are the same: the towers an upgrade or a sale is for, the tower and the ground of a build. */
    const key = (c: AdvisorCommand): string[] => {
      if (c.cmd === 'build') return [`build:${c.tower}:${c.near ? locate(c.near, d)?.name ?? c.near : ''}`];
      if (c.cmd !== 'upgrade' && c.cmd !== 'sell') return [JSON.stringify(c)];
      const one = towerOf(c, d);
      if (one !== undefined) return [`${c.cmd}#${one}`];
      const all = c.which === 'all' || (c.which === 'kind' && !!c.tower && namesSeveral(q, c.tower, c.cmd === 'upgrade'));
      return all ? d.towers.filter((t) => (c.which === 'all' || t.kind === c.tower) && (c.cmd === 'sell' || t.level < 2)).map((t) => `${c.cmd}#${t.id}`) : [`${c.cmd}:${c.tower ?? ''}`];
    };
    const same = (x: readonly AdvisorCommand[], y: readonly AdvisorCommand[]): boolean => x.flatMap(key).sort().join('|') === y.flatMap(key).sort().join('|');
    /** The model sent nothing but a look, for words that are not about looking: it took the order for something there is no command for. */
    const looked = sent.length > 0 && sent.every((o) => cmdOf(o) === 'focus') && !model.commands.length;
    /** The model sent commands of another kind than the words name, and none of them is carried out: its reply was written for them. */
    const beside = sent.some((o) => /build|upgrade|sell|ability|speed|pause|wave/.test(cmdOf(o))) && !model.commands.length && !model.refused.length;
    // The order as the game reads it by itself, when every word of it is an order it knows: "Build a Sentry by the Hearth". Or
    // "upgrade both" straight after the order that built two.
    const own = plainOrder(q, earlier !== '') ?? this.justBuilt(q, d);
    let { commands, refused } = model;
    let question = '';
    if (own) {
      // The Warden's words are the order, carried out as they read or refused for the true reason. The model fills in what they leave
      // open and adds nothing: no second tower, no upgrade beside a build, no other place.
      const mine = checkCommands(this.refine(own, sent, d, q), d, q, earlier, { own: true });
      /** The towers the model would have sold, whatever the words allow. */
      const theirs = checkCommands(sent.filter((o) => /sell/.test(cmdOf(o))), d, q, earlier, { offer: true }).commands;
      for (const c of mine.commands) {
        if (c.cmd !== 'sell' || towerOf(c, d) === undefined || twice(c)) continue;
        const tower = d.towers.find((t) => t.id === towerOf(c, d));
        /** The model's sale is for this tower, or for one of its kind with no word on which. */
        const fitsIt = (m: AdvisorCommand): boolean => m.cmd === 'sell' && (towerOf(m, d) === tower?.id || (towerOf(m, d) === undefined && m.which === 'kind' && m.tower === tower?.kind));
        if (theirs.some(fitsIt)) continue;
        // One tower, by its name and place or by pointing, and the model did not send that sale. It is sold on the Warden's words
        // unless the model read them otherwise (a sale of another tower, talk of another tower), put the sale to the Warden ("Are
        // you certain?"), or part of the order cannot be done: then the game asks.
        const otherwise = theirs.some((m) => m.cmd === 'sell' && !fitsIt(m)) || speaksOfAnother(line.text, c, d) || (LEAVES_IT.test(line.text) && !ASKS_WHICH.test(line.text));
        if (otherwise || mine.refused.length) return { speaker: line.speaker, text: `${mine.refused.length ? `${sentence(mine.refused[0])} ` : ''}${confirm(c)}`, commands: [] };
      }
      if (!same(mine.commands, model.commands)) commands = mine.commands;
      refused = mine.refused;
    } else if (commands.some((c) => c.cmd !== 'focus') && UP_TO_YOU.test(line.text)
      && !line.text.split(/(?<=[.!?])\s+/).some((x) => !UP_TO_YOU.test(x) && !x.trim().endsWith('?') && claimsDeed(x))) {
      // Words the game cannot read by itself, and a model that sends commands while its reply leaves the deed to the Warden ("A
      // Sentry by the gate, one hundred flux. Your call."): nothing is done on that, and the reply stands as the question it is.
      return { ...line, commands: commands.filter((c) => c.cmd === 'focus') };
    } else if (commands.length) {
      // The model's reading of words the game cannot read by itself. Where they point ("Upgrade this one before the wave is here")
      // and the model's upgrade or sale is for another tower, the pointing decides; with nothing selected, no tower is taken.
      let list: unknown[] = commands;
      const why: string[] = [];
      for (const cmd of ['upgrade', 'sell'] as const) {
        const theirs = commands.filter((c) => c.cmd === cmd);
        if (theirs.length !== 1 || !missesSelected(theirs[0], d, q)) continue;
        const mine = checkCommands([{ cmd, which: 'selected' }], d, q, earlier, { own: true });
        const meant = mine.commands.length ? towerOf(mine.commands[0], d) : undefined;
        const other = towerOf(theirs[0], d);
        const none = mine.refused.filter((r) => /^no tower is selected$|is fully upgraded$|is still being (?:built|upgraded)$/.test(r));
        if (meant !== undefined && meant !== other) {
          // Two readings of a sale, for two towers: neither is sold until the Warden has said it again.
          const held = cmd === 'sell' && other !== undefined && !twice(mine.commands[0]);
          if (held) question = confirm(mine.commands[0]);
          list = list.flatMap((c) => (c === theirs[0] ? (held ? [] : mine.commands) : [c]));
        } else if (meant === undefined && none.length) {
          list = list.filter((c) => c !== theirs[0]);
          why.push(...none);
        }
      }
      if (list.length !== commands.length || list.some((c, i) => c !== commands[i])) {
        const again = checkCommands(list, d, q, earlier);
        commands = again.commands;
        refused = [...new Set([...refused, ...why, ...again.refused])];
      }
      // A sale that the reply puts on another tower or at another place ("The Scorch by the Hearth is sold" for the one by the gate):
      // the model and its own words do not agree on which tower, and none is sold until the Warden has said which.
      const unsure = commands.filter((c) => c.cmd === 'sell' && towerOf(c, d) !== undefined && !twice(c) && (speaksOfAnother(line.text, c, d) || speaksOfAnotherPlace(line.text, [c], d)));
      if (unsure.length) {
        question ||= confirm(unsure[0]);
        commands = commands.filter((c) => !unsure.includes(c));
      }
    }
    // "Same again", "do it", as the first words of a battle or the first after a rewind: there is nothing before them, and what a
    // model makes of them was not ordered (seen in the page after a restart: a Scorch and a Sentry for "same again").
    const adrift = !own && !this.history.length && earlier === '' && leans(q) && commands.some((c) => c.cmd !== 'focus');
    if (adrift) commands = commands.filter((c) => c.cmd === 'focus');
    // "I would sell the Lance if I were you": no order to sell. The tower the model would sell is asked about.
    if (!own && !commands.length && !question && hedgedSale(q)) {
      const would = checkCommands(sent.filter((o) => /sell/.test(cmdOf(o))), d, q, earlier, { offer: true }).commands.filter((c) => c.cmd === 'sell' && towerOf(c, d) !== undefined);
      if (would.length === 1) return { speaker: line.speaker, text: confirm(would[0]), commands: [] };
    }
    // The answer to "Shall I sell the Sentry by the Hearth?" sells that tower and no other.
    const asked = earlier !== '' && last ? /Shall I sell .+, Warden\? Say it once more to confirm\.$/.exec(last.reply.text)?.[0] : undefined;
    if (asked && commands.some((c) => c.cmd === 'sell' && confirm(c) !== asked)) {
      commands = commands.filter((c) => c.cmd !== 'sell' || confirm(c) === asked);
      question = asked;
    }
    // "Upgrade the Scorch" with two of them and nothing to say which, or with a command for each of them: neither is chosen. The rest
    // of the order is carried out.
    const extra = moreThanNamed(commands, d, q);
    const open = commands.filter((c) => oneOfSeveral(c, d, q) || extra.includes(c));
    commands = commands.filter((c) => !open.includes(c));
    const ask = open.length ? whichOne(open[0], d, !commands.length) : question;

    if (!commands.length) {
      // Where the game itself would have to ask, the model's own question stands: a question, not "The Scorch is sold. What next?".
      if (!question && (ask || (refused.length > 0 && refused.every((r) => ASKS.test(r)))) && line.text.includes('?') && !claimsDeed(line.text)) return { ...line, commands: [] };
      if (ask) return { speaker: line.speaker, text: ask, commands: [] };
      if (refused.length) return this.refusal(refused);
      if (adrift) return line.text.includes('?') && !claimsDeed(line.text) ? { ...line, commands: [] } : { speaker: line.speaker, text: NOTHING_BEFORE, commands: [] };
      // No command, whatever the words were: what the model declined or asked stands, what it says is done does not. The keyword
      // reader may know why nothing can be done ("no tower is selected"); it is not obeyed here.
      // "Already done, Warden. The Lance is fully upgraded" is the true reason, where the report says so too.
      if ((claimsDeed(line.text) && !atLimit(line.text, d)) || (looked && claimsAim(line.text)) || (beside && !own && !line.text.includes('?'))) {
        const loose = checkCommands(parseOrder(q, d), d, q, earlier, { own: true });
        return !loose.commands.length && loose.refused.length ? this.refusal(loose.refused) : { speaker: line.speaker, text: BARE.test(q) && earlier === '' ? NOTHING_NEW : NOT_DONE, commands: [] };
      }
      return { ...line, commands: [] };
    }
    // The model's words stay where they fit what will run. Where that is not what the model sent, they stay only if they began with a
    // plain yes. Its own question stands where it asks what the game would ask: "Rail is up. Which Scorch are we upgrading?"
    const ours = !same(commands, model.commands);
    const yes = /^(building|upgrading|selling|placing|done|right away|on it)\b/i.test(line.text);
    const itAsks = ask !== '' && !question && !ours && line.text.includes('?');
    if (refused.length || (ask && !itAsks) || (ours && !yes) || !fits(line.text, commands, d, q)) return this.partly({ commands, refused }, d, q, ask);
    return { ...line, commands };
  }

  /**
   * "Upgrade both", "upgrade them", "upgrade those two", straight after an order that built two or three towers of one kind and
   * nothing else: those are the towers meant, the newest of their kind, each by its number. Null where the number said is not the
   * number built, or the order before was any other.
   */
  private justBuilt(q: string, d: GameDigest): Record<string, unknown>[] | null {
    const before = this.history[this.history.length - 1]?.reply.commands ?? [];
    const kind = before[0]?.cmd === 'build' ? towerKind(before[0].tower) : undefined;
    if (!upgradesThem(q) || before.length < 2 || !kind || before.some((c) => c.cmd !== 'build' || towerKind(c.tower) !== kind)) return null;
    if ((numberSaid(q) ?? before.length) !== before.length) return null;
    const newest = d.towers.filter((t) => t.kind === kind).sort((x, y) => y.id - x.id).slice(0, before.length);
    return newest.length === before.length ? newest.reverse().map((t) => ({ cmd: 'upgrade', which: 'id', id: t.id })) : null;
  }

  /**
   * The Warden's order in so many words, with what it leaves open filled in from the model's commands: where a tower goes that was
   * ordered without a place, which of two gates "the gate" is, which of several towers of the kind named. Nothing is added to it.
   */
  private refine(own: Record<string, unknown>[], sent: Record<string, unknown>[], d: GameDigest, q: string): Record<string, unknown>[] {
    const used = new Set<unknown>();
    const site = (m: Record<string, unknown>): { name: string; gate: boolean } | null => {
      const at = typeof m.near === 'string' ? locate(m.near.toLowerCase(), d) : null;
      return at ? { name: at.name, gate: d.entrances.some((e) => e.x === at.at.x && e.z === at.at.z) } : null;
    };
    return own.flatMap((o): Record<string, unknown>[] => {
      // "The two by the northeast gate" with three towers there: the model may know which two, if it names two that stand there.
      if ((o.cmd === 'upgrade' || o.cmd === 'sell') && o.several === true && typeof o.count === 'number' && typeof o.at === 'string' && !checkCommands([o], d, q, '', { own: true }).commands.length) {
        const area = locate(o.at, { ...d, towers: [] })?.name;
        const theirs = sent.filter((m) => cmdOf(m) === o.cmd && m.which !== 'all').map((m) => d.towers.find((t) => t.id === finite(m.id)));
        const fit = theirs.every((t) => !!t && areaOf(d, t) === area && (!o.tower || t.kind === o.tower)) && new Set(theirs).size === o.count;
        return fit ? theirs.map((t) => ({ cmd: o.cmd, which: 'id', id: t!.id })) : [o];
      }
      // "Show me the other gate": the reflex cannot tell which gate, and a model that has the conversation may.
      if (o.cmd === 'focus' && o.what === 'entrance' && !checkCommands([o], d, q, '', { own: true }).commands.length) return [sent.find((m) => cmdOf(m) === 'focus') ?? o];
      if (o.cmd === 'build') {
        const near = typeof o.near === 'string' ? o.near : '';
        const gate = near !== '' && /\b(?:gate|entrance)\b/.test(near) && !locate(near, d);
        if (near && !gate) return [o];
        const all = sent.filter((m) => cmdOf(m) === 'build' && towerKind(m.tower) === o.tower);
        // "By the gate" with two gates: the model may know which one, if it names one gate and no other, and sends as many towers
        // as were ordered. One for each gate is not a choice.
        const theirs = all.filter((m) => !used.has(m) && (gate ? site(m)?.gate : site(m)));
        if (!theirs.length || (gate && (all.length !== own.filter((x) => x.cmd === 'build' && x.tower === o.tower).length || new Set(theirs.map((m) => site(m)?.name)).size > 1))) return [o];
        used.add(theirs[0]);
        return [{ ...o, near: plain(theirs[0].near, 40).toLowerCase() }];
      }
      if ((o.cmd === 'upgrade' || o.cmd === 'sell') && o.which === 'kind' && o.at === undefined && typeof o.tower === 'string' && !namesSeveral(q, o.tower, o.cmd === 'upgrade')) {
        const mine = d.towers.filter((t) => t.kind === o.tower);
        // "Upgrade the Scorch" with two of them: the model may know which one, if it names one by its number or as the one selected.
        const theirs = sent.filter((m) => cmdOf(m) === o.cmd && m.which !== 'all' && (m.which === 'selected' ? mine.some((t) => t.id === d.selectedTowerId) : mine.some((t) => t.id === finite(m.id))));
        if (mine.length < 2 || theirs.length !== 1 || used.has(theirs[0])) return [o];
        used.add(theirs[0]);
        return [theirs[0].which === 'selected' ? { cmd: o.cmd, which: 'selected' } : { cmd: o.cmd, which: 'id', id: finite(theirs[0].id) }];
      }
      return [o];
    });
  }

  private refusal(why: string[]): AdvisorReply {
    return { speaker: 'vesta', text: `I cannot do that, Warden: ${why.slice(0, 2).join(', and ')}.`, commands: [] };
  }

  /** Says exactly what will be done, what will not, and what the Warden has to say first. */
  private partly({ commands, refused }: CheckedCommands, d: GameDigest, q: string, ask = ''): AdvisorReply {
    const said = describeCommands(commands, d, q).join('. ');
    return { speaker: 'vesta', text: `${said}, Warden.${refused.length ? ` The rest will have to wait: ${refused[0]}.` : ''}${ask ? ` ${ask}` : ''}`, commands };
  }

  /** Reply without a language model. */
  private answer(q: string, d: GameDigest, raw: unknown[]): AdvisorReply {
    const checked = checkCommands(raw, d, q, '', { own: true });
    const { refused } = checked;
    if (checked.commands.length) return this.partly(checked, d, q);
    if (refused.length) return this.refusal(refused);
    const t = q.toLowerCase();
    if (/\bcores?\b|\bstatus\b|how are we|report/.test(t)) {
      const c = d.cores;
      return { speaker: 'vesta', text: `${plural(c.home, 'core')} at the Hearth, ${c.loose + c.carried} adrift, ${c.lost} lost. We have ${Math.floor(d.flux)} flux and ${plural(d.towers.length, 'tower')}.`, commands: [] };
    }
    const kind = (Object.keys(COUNTERS) as EnemyKind[]).find((k) => t.includes(k));
    if (kind) return { speaker: 'vesta', text: `${ENEMIES[kind].name}: ${COUNTERS[kind].tip}.`, commands: [] };
    if (/\bnext|coming|expect|wave\b/.test(t) && !/build|should/.test(t)) {
      return { speaker: 'vesta', text: d.preview.length ? `I read ${d.preview.slice(0, 3).map(enemyCount).join(', ')} in the next group.` : 'I have nothing on the next group yet.', commands: [] };
    }
    const r = recommend(d);
    return { speaker: 'rook', text: r ? r.text : 'Spend a little, save a little. That is all I have without looking at the drawings.', cue: 'dry', commands: [] };
  }

  // ------------------------------------------------------------------------------ helpers

  private hint(d: GameDigest): string {
    const r = recommend(d);
    return r ? `Staff suggestion: ${r.text}` : '';
  }

  private remember(text: string): void {
    this.recent.push(text);
    if (this.recent.length > 8) this.recent.shift();
  }

  private recentText(): string {
    return this.recent.length ? `RECENT LINES (do not repeat)\n${this.recent.slice(-6).map((s) => `- ${s}`).join('\n')}` : '';
  }
}

/** The next tower worth buying, by simple rules. Used offline and to keep the LLM's advice sane. */
export function recommend(d: GameDigest): { tower: TowerKind; text: string } | null {
  const buy = (list: readonly TowerKind[]): { kind: TowerKind; cost: number } | undefined =>
    list.map((k) => d.allowedTowers.find((t) => t.kind === k)).find((t) => t && t.cost <= d.flux);
  const lane = weakLane(d);
  const where = lane ? ` near ${gateName(d, lane.id)}` : '';
  const line = (t: { kind: TowerKind; cost: number } | undefined, why: string): { tower: TowerKind; text: string } | null =>
    t ? { tower: t.kind, text: `A ${TOWERS[t.kind].name}${where}, for ${t.cost} flux. ${why}` } : null;
  const save = (list: readonly TowerKind[], why: string): { tower: TowerKind; text: string } | null => {
    const t = list.map((k) => d.allowedTowers.find((x) => x.kind === k)).find((x) => x);
    return t ? { tower: t.kind, text: `Save for a ${TOWERS[t.kind].name}, ${t.cost} flux. ${why}` } : null;
  };
  const air = d.preview.find((e) => ENEMIES[e.kind].flying);
  if (air && d.towers.filter(canHitAir).length < 3) {
    const why = `${ENEMIES[air.kind].name}s are coming and very little of ours looks up.`;
    const r = line(buy(COUNTERS[air.kind].towers), why) ?? save(COUNTERS[air.kind].towers, why);
    if (r) return r;
  }
  const threat = [...d.preview].sort((a, b) => b.count * ENEMIES[b.kind].threat - a.count * ENEMIES[a.kind].threat);
  for (const e of threat) {
    const counters = COUNTERS[e.kind].towers;
    if (d.towers.filter((t) => counters.includes(t.kind)).length >= 3) continue;
    const r = line(buy(counters), `It suits the ${ENEMIES[e.kind].name}s on the way.`);
    if (r) return r;
  }
  // Nothing we can pay for helps, and nothing we own does: better to wait than to buy the wrong gun.
  for (const e of threat) {
    const counters = COUNTERS[e.kind].towers;
    const r = d.towers.some((t) => counters.includes(t.kind)) ? null : save(counters, `It suits the ${ENEMIES[e.kind].name}s on the way.`);
    if (r) return r;
  }
  const any = line(buy(['sentry', 'scorch', 'arc', 'lance']), 'More guns on the longest stretch of road never hurt.');
  if (any) return any;
  return null;
}

function intelFallback(top: PreviewEntry[], ctx: WaveContext, accuracy: number): DialogueLine {
  if (!top.length) return { speaker: 'vesta', text: 'I have nothing on the next group, Warden. Assume the worst and build for it.' };
  const e = top[0];
  const sure = accuracy >= 0.85 ? 'I read' : accuracy >= 0.5 ? 'It looks like' : 'The picture is poor, but I think I see';
  const list = top.slice(0, 2).map(enemyCount).join(' and ');
  const air = top.some((x) => ENEMIES[x.kind].flying) && !ctx.towers.some(canHitAir);
  const tip = air ? 'Nothing we have can reach the sky' : `${ENEMIES[e.kind].name}: ${COUNTERS[e.kind].tip}`;
  return { speaker: 'vesta', text: `${sure} ${list} in the next group. ${tip}.`, ...(air ? { cue: 'urgent' } : {}) };
}
