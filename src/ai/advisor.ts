/**
 * VESTA and ROOK: comms from live game state, pre-wave intel, and answers to the Warden.
 *
 * Urgent events use authored barks at once; a language model would be late. Everything else may be
 * written by the LLM and falls back to the same bark pools. One line at a time, with priorities,
 * cooldowns and a single pending slot, so the two never talk over a fight.
 */
import { modelReady, type AdvisorReply, type AiClient } from '../core/ai';
import type { DialogueLine, EnemyKind, Speaker, TowerKind, WaveContext, WavePlan } from '../core/types';
import { Rng, clamp } from '../core/util';
import { BarkPicker, enemySeen, type BarkSituation, type RandomSource } from '../content/barks';
import { ENEMIES, TOWERS } from '../data';
import { previewOf, type PreviewEntry } from '../director';
import { canHitAir, digestText, enemyCount, gateName, idleTower, markName, placeName, weakLane, type GameDigest } from './digest';
import { checkCommands, describeCommand, isQuestion, parseOrder, quickOrder, type CheckedCommands } from './orders';
import { CUE_GUIDE, SPEECH_RULES, WORLD_PRIMER, personaPrompt } from './personas';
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
export type AdvisorSituation = BarkSituation | 'weakLane' | 'towerIdle';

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
}

interface Pending { situation: AdvisorSituation; digest: GameDigest; detail: string; expires: number }

const LINE_WORDS = 26;
const REPLY_WORDS = 48;
const COMMS_SYSTEM = (who: Speaker): string => `${WORLD_PRIMER}

${personaPrompt(who)}

You write one line of radio comms for this character, reacting to the situation.
At most 22 words, one or two sentences. Useful or characterful, never generic. Do not repeat or paraphrase recent lines.
Judge towers only by the report. Do no arithmetic: quote numbers from the report or leave them out. Never suggest anything we cannot afford or build.
${SPEECH_RULES}
${CUE_GUIDE}
Reply with the line only, on one line, starting with the cue in square brackets, like this:
[warm] The road is quiet, Warden.`;

const ASK_SYSTEM = `${WORLD_PRIMER}

${personaPrompt('vesta', 'rook')}

The Warden speaks to you on the radio. Decide who answers: VESTA for tactics, enemies, orders and status; ROOK for tower choice, hardware, cost, upgrades and selling, or when addressed.
Answer in at most 35 words, in character, with the useful fact first. For advice, name one concrete tower and place, and why.
If the Warden gives an order, issue commands for exactly that order and confirm it briefly. If it is a question, commands must be []. Never do more than was asked. If an order cannot be carried out (not enough flux, not available, no such tower), say why and send [].
If it has nothing to do with the mission, answer in one short in-character sentence and turn back to the work.
${SPEECH_RULES}
Do no arithmetic: never say what is left over, what things add up to or what a sale returns. Quote prices and counts from the report or leave numbers out.
Never mention tower ids or JSON.

Reply with one JSON object:
{"speaker": "vesta" | "rook", "cue": "one to three words", "text": "the reply", "commands": []}
Commands:
{"cmd":"build","tower":"<kind>","near":"north gate" | "gate A" | "hearth" | "<tower kind>"}   one per tower
{"cmd":"upgrade","which":"id" | "kind" | "all" | "selected","id":12,"tower":"<kind>"}
{"cmd":"sell","which":"id" | "kind" | "selected","id":12,"tower":"<kind>"}   only when told to sell
{"cmd":"ability","ability":"orbital_lance" | "overclock" | "recall_pulse"}
{"cmd":"speed","value":1 | 2 | 4}  {"cmd":"pause"}  {"cmd":"nextWave"}
{"cmd":"focus","what":"hearth" | "entrance" | "tower" | "threat","id":"gate id or tower id"}
Use "id" with an id from the tower list when the Warden means one particular tower, such as "the Scorch by the north gate".`;

const INTEL_SYSTEM = `${WORLD_PRIMER}

${personaPrompt('vesta')}

You give the pre-wave intel: one line, at most 24 words, saying what is coming and the one thing to have ready. Use the report's names and rough numbers in words. If the report is uncertain, say so in passing. Two kinds at most. Never add numbers together. Only kinds marked as flyers fly.
${SPEECH_RULES}
${CUE_GUIDE}
Reply with the line only, on one line, starting with the cue in square brackets, like this:
[warm] The road is quiet, Warden.`;

export class Advisor {
  private readonly rng: RandomSource;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private useLlm: boolean;
  private barks = new BarkPicker();
  private prev: GameDigest | null = null;
  private readonly seen = new Set<EnemyKind>();
  private readonly lastRaised = new Map<string, number>();
  private lastSpoke = -1e9;
  private lastPriority = -1;
  private pending: Pending | null = null;
  private inFlight: { abort: AbortController; priority: number } | null = null;
  private readonly recent: string[] = [];
  private history: { q: string; a: string }[] = [];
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
    this.prev = null;
    this.seen.clear();
    for (const k of known) this.seen.add(k);
    this.lastRaised.clear();
    this.lastSpoke = -1e9;
    this.lastPriority = -1;
    this.pending = null;
    this.recent.length = 0;
    this.history = [];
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
    if (!policy.brief || !this.useLlm) {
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
            { role: 'system', content: COMMS_SYSTEM(speaker) },
            { role: 'user', content: `${digestText(p.digest)}\n${this.hint(p.digest)}\n${this.recentText()}\nSITUATION: ${policy.brief} ${p.detail}` },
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
          { role: 'system', content: INTEL_SYSTEM },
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
    const q = plain(text, 400);
    if (!q) return { speaker: 'vesta', text: 'I did not catch that, Warden. Say it again?', commands: [] };
    const generation = this.generation;
    this.noteSpeech();
    const quick = quickOrder(q);
    let reply: AdvisorReply | null = quick ? this.answer(q, d, quick) : null;
    if (!reply && this.useLlm) reply = await this.askLlm(q, d);
    reply ??= this.answer(q, d, isQuestion(q) ? [] : parseOrder(q, d));
    if (generation === this.generation) {
      this.noteSpeech(reply.text);
      this.history = [...this.history, { q, a: reply.text }].slice(-3);
    }
    return reply;
  }

  private async askLlm(q: string, d: GameDigest): Promise<AdvisorReply | null> {
    try {
      if (!modelReady(await this.client.status(), 'advisor')) return null;
      const about = (Object.keys(COUNTERS) as EnemyKind[]).filter((k) => q.toLowerCase().includes(k) || d.preview.some((e) => e.kind === k) || d.enemies[k]);
      const facts = about.length ? `\nWhat beats them: ${about.map((k) => `${ENEMIES[k].name}: ${COUNTERS[k].tip}`).join('. ')}.` : '';
      const res = await this.client.chat({
        messages: [
          { role: 'system', content: ASK_SYSTEM },
          { role: 'user', content: `REPORT\n${digestText(d)}${facts}\n${this.hint(d)}` },
          ...this.history.flatMap((h) => [
            { role: 'user' as const, content: `WARDEN: ${h.q}` },
            { role: 'assistant' as const, content: JSON.stringify({ speaker: 'vesta', text: h.a, commands: [] }) },
          ]),
          { role: 'user', content: `WARDEN: ${q}` },
        ],
        json: true, maxTokens: 320, temperature: 0.6, timeoutMs: this.timeoutMs * 3, tag: 'advisor',
      });
      if (!isObject(res?.json)) return null;
      const speaker = oneOf(res.json.speaker, ['vesta', 'rook'] as const) ?? 'vesta';
      const line = toLine(res.json.text, speaker, REPLY_WORDS, res.json.cue);
      if (!line) return null;
      let checked = checkCommands(res.json.commands, d, q);
      const claims = /^(building|upgrading|selling|placing|done|right away|on it)\b/i.test(line.text);
      if (!checked.commands.length && !checked.refused.length && claims && !isQuestion(q)) {
        checked = checkCommands(parseOrder(q, d), d, q);
        // A sale cannot be taken back: "on it" is not enough, the model must have understood one too.
        if (!/\bsell|\bsold|\bscrap/i.test(line.text) && checked.commands.some((c) => c.cmd === 'sell')) checked = { commands: [], refused: ['I need to know which tower to sell'] };
      }
      // The reply was written before the order was checked: never confirm what will not happen.
      if (checked.refused.length && !checked.commands.length) return { ...this.refusal(checked.refused), speaker };
      if (checked.refused.length) return { ...this.partly(checked, d, q), speaker };
      return { ...line, commands: checked.commands };
    } catch {
      return null;
    }
  }

  private refusal(why: string[]): AdvisorReply {
    return { speaker: 'vesta', text: `I cannot do that, Warden: ${why.slice(0, 2).join(', and ')}.`, commands: [] };
  }

  /** Says exactly what will be done, and what will not. */
  private partly({ commands, refused }: CheckedCommands, d: GameDigest, q: string): AdvisorReply {
    const said = [...new Set(commands.map((c) => describeCommand(c, d, q)))].slice(0, 2).join('. ');
    return { speaker: 'vesta', text: `${said}, Warden.${refused.length ? ` The rest will have to wait: ${refused[0]}.` : ''}`, commands };
  }

  /** Reply without a language model. */
  private answer(q: string, d: GameDigest, raw: unknown[]): AdvisorReply {
    const checked = checkCommands(raw, d, q);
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
