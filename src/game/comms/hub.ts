/**
 * What the director and comms modules share for one mission: the only VoiceDirector, the Advisor, and
 * the intel the Warden currently has. Created by whichever module comes first, freed by the last.
 */
import { Advisor, VOICE_PRIORITY, VoiceDirector, type AdvisorLineMeta, type SpeakOptions, type SpeakOutcome } from '../../ai';
import { BarkPicker, CANTOR_SPEAKS_FROM_INDEX, type BarkSituation, type BarkSpeaker } from '../../content';
import type { DialogueLine, EnemyKind } from '../../core/types';
import type { CommsEntry } from '../../core/ui';
import { ENEMY_KINDS } from '../../core/types';
import type { PreviewEntry } from '../../director';
import type { MissionLaunch, MissionRuntime } from '../types';

export type LineKind = Extract<CommsEntry['kind'], 'line' | 'taunt' | 'intel'>;
/** Above taunts, below story: an alert cuts chatter but never drops a scripted line. */
export const ALERT_PRIORITY = 2.5;
/**
 * A line written a moment ago has no speech yet. A short one is fetched whole: one take, as the Test button and the recorded
 * lines are. Sentence by sentence it is two or three takes with a seam between them, twice the requests at a voice server
 * that speaks one line at a time, and a first sentence of three words that the expressive engine says badly. Only a long
 * line is worth cutting up, so that its first sentence is heard sooner.
 */
const WHOLE_LINE_CHARS = 170;
export const bySentence = (text: string): boolean => text.length > WHOLE_LINE_CHARS;
/** How long a line that was written a moment ago waits for its speech before it is only shown: a whole line takes 3 to 6 s to make. */
const LIVE_WAIT_MS = 9000;
/** An answer to the Warden is waited for. */
const REPLY_WAIT_MS = 16_000;
/**
 * The station's announcer, after an order given by voice: behind the character's reply and before any chatter, and below an
 * alert, which cuts it and takes its place in the queue. A grave line is never held up by an announcement.
 */
export const ANNOUNCE_PRIORITY = 2.2;

export interface SayOptions extends SpeakOptions {
  kind?: LineKind;
  /** The Advisor wrote it, so it already knows. */
  fromAdvisor?: boolean;
  /** Show the text in the log even if the line is never spoken. */
  always?: boolean;
  /** The text is in the log already. */
  shown?: boolean;
}

/** The Cantor keeps silent in the first missions of the shipped campaign. */
export const isCantorMuted = (l: MissionLaunch): boolean => l.mode === 'campaign' && l.mission.index < CANTOR_SPEAKS_FROM_INDEX;

export class CommsHub {
  readonly voice: VoiceDirector;
  readonly advisor: Advisor;
  readonly cantorMuted: boolean;
  /** Next wave as the Warden sees it (blurred), and VESTA's line about it. */
  preview: PreviewEntry[] = [];
  intel: { wave: number; line: DialogueLine } | null = null;
  /** Lets the comms module veto advisor lines a scripted beat already covers. */
  filter: ((meta: AdvisorLineMeta) => boolean) | null = null;
  users = 0;
  /** Lines from before a silence() are forgotten, not logged. */
  private era = 0;
  /** Story lines queued or being spoken. */
  private stories = 0;
  private replies = 0;
  private readonly picker = new BarkPicker();
  private readonly meta = new Map<string, SayOptions>();
  private current: { id: number; priority: number } | null = null;
  private listening = false;

  constructor(private readonly rt: MissionRuntime) {
    const { services, launch } = rt;
    const s = services.settings();
    this.cantorMuted = isCantorMuted(launch);
    this.voice = new VoiceDirector({
      client: services.ai, audio: services.audio, voices: s.aiVoices,
      onSubtitle: (sub) => {
        const m = this.meta.get(`${sub.speaker}|${sub.text}`);
        this.current = { id: sub.id, priority: m?.priority ?? VOICE_PRIORITY.comms };
        if (!m?.fromAdvisor) this.advisor.noteSpeech(sub.text);
        if (!m?.shown) rt.hud.pushComms({ speaker: sub.speaker, text: sub.text, kind: m?.kind ?? 'line' });
        rt.hud.setSpeaking(sub.speaker, sub.text);
      },
      onSubtitleEnd: (id) => {
        if (this.current?.id !== id) return;
        this.current = null;
        rt.hud.setSpeaking(null);
      },
    });
    this.advisor = new Advisor(services.ai, {
      useLlm: s.aiAdvisor, crewPlays: launch.crewPlays === true,
      onLine: (line, meta) => {
        if (this.filter && !this.filter(meta)) return;
        const urgent = meta.priority >= 3;
        const fresh = meta.source === 'llm';
        void this.say(line, { priority: urgent ? ALERT_PRIORITY : VOICE_PRIORITY.comms, interrupt: urgent, maxWaitMs: 6000, fromAdvisor: true, live: fresh && bySentence(line.text), ...(fresh ? { ttsWaitMs: LIVE_WAIT_MS } : {}) });
      },
    });
    this.advisor.reset(knownKinds(services.profile().codex));
    if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', this.updateHold);
    this.updateHold();
  }

  /** The Warden is speaking into the microphone: chatter stops, and none starts until he is done. */
  setListening(on: boolean): void {
    this.listening = on;
    this.updateHold();
    if (on) this.hush(VOICE_PRIORITY.dialogue);
  }

  /** A hidden page is muted: whatever would be said now waits for the Warden to come back. */
  private readonly updateHold = (): void => {
    const away = typeof document !== 'undefined' && document.hidden && !playsHidden();
    this.voice.hold(away ? Infinity : this.listening ? VOICE_PRIORITY.dialogue : -Infinity);
  };

  /** Queue a line; subtitles and the comms log follow by themselves. */
  async say(line: DialogueLine, o: SayOptions = {}): Promise<SpeakOutcome> {
    const key = `${line.speaker}|${line.text}`;
    const { era } = this;
    this.meta.set(key, o);
    const outcome = await this.voice.speak(line, o);
    if (this.meta.get(key) === o) this.meta.delete(key);
    if (outcome === 'dropped' && o.always && era === this.era) this.rt.hud.pushComms({ speaker: line.speaker, text: line.text, kind: o.kind ?? 'line' });
    return outcome;
  }

  /** Story lines, in order. Queued at once so that nothing of lower priority slips in between. */
  story(lines: readonly DialogueLine[]): void {
    for (const l of lines) {
      this.stories++;
      void this.say(l, { priority: VOICE_PRIORITY.dialogue, always: true }).finally(() => { this.stories--; });
    }
    if (lines.length) this.advisor.noteSpeech();
  }

  /**
   * An answer to the Warden. The text appears at once and the voice follows. Chatter and older answers
   * give way; an interrupt would also drop waiting story lines, so with a story on the air it queues.
   */
  answer(line: DialogueLine): void {
    this.rt.hud.pushComms({ speaker: line.speaker, text: line.text, kind: 'line' });
    const priority = VOICE_PRIORITY.reply + Math.min(0.9, ++this.replies / 1000);
    void this.say(line, { priority, interrupt: this.stories === 0, fromAdvisor: true, shown: true, live: bySentence(line.text), ttsWaitMs: REPLY_WAIT_MS });
  }

  /**
   * The station's own voice ("Announcements" on the cast list) says that an order given by voice was carried out. The text is in
   * the log already. It waits its turn behind the reply for up to half a minute; without a voice service it is only read.
   */
  announce(text: string): void {
    void this.say({ speaker: 'system', text }, { priority: ANNOUNCE_PRIORITY, shown: true, maxWaitMs: 30_000, ttsWaitMs: 10_000 });
  }

  /** Fetch speech that will be needed later, one line at a time, only while nobody waits for a voice (TTS is single-stream). */
  async warm(lines: readonly DialogueLine[], signal: AbortSignal): Promise<void> {
    let missed = 0;
    for (const l of lines) {
      while (!this.quiet && !signal.aborted) await new Promise((r) => setTimeout(r, 400));
      if (signal.aborted || missed >= 3) return;
      missed = (await this.voice.prewarm([l], { signal })) ? 0 : missed + 1;
    }
  }

  /** Cut the line being spoken if it matters less than `below`. */
  private hush(below: number): void {
    if (this.current && this.current.priority < below) this.voice.skip();
  }

  /** Stop talking and forget everything that was waiting. */
  silence(): void {
    this.era++;
    this.voice.clear();
  }

  bark(situation: BarkSituation, speaker: BarkSpeaker | null = null): DialogueLine | null {
    return this.picker.pick(situation, speaker, { next: Math.random }, this.cantorMuted ? ['cantor', 'atlas'] : ['atlas']);
  }

  get quiet(): boolean {
    return this.voice.speaking() === null && this.voice.pending === 0;
  }

  /** Resolves when nobody speaks any more, or after `maxMs`. */
  async settle(maxMs: number): Promise<void> {
    for (let t = 0; t < maxMs && !this.quiet; t += 100) await new Promise((r) => setTimeout(r, 100));
  }

  applySettings(): void {
    const s = this.rt.services.settings();
    this.voice.setVoices(s.aiVoices);
    this.advisor.setUseLlm(s.aiAdvisor);
  }

  dispose(): void {
    this.era++;
    if (typeof document !== 'undefined') document.removeEventListener?.('visibilitychange', this.updateHold);
    this.filter = () => false;
    this.advisor.reset();
    this.voice.dispose();
    this.rt.hud.setSpeaking(null);
  }
}

/** `?background=1`: automation that plays on in a hidden page (app/params.ts). */
const playsHidden = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).get('background') === '1';

/** Enemy kinds the Warden has a codex entry for. */
export function knownKinds(codex: readonly string[]): EnemyKind[] {
  return ENEMY_KINDS.filter((k) => codex.includes(`enemy.${k}`));
}

/** Resolves after the current frame's synchronous work. */
export const nextTask = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const hubs = new WeakMap<MissionRuntime, CommsHub>();

export function acquireHub(rt: MissionRuntime): CommsHub {
  let hub = hubs.get(rt);
  if (!hub) hubs.set(rt, (hub = new CommsHub(rt)));
  hub.users++;
  return hub;
}

export function releaseHub(rt: MissionRuntime): void {
  const hub = hubs.get(rt);
  if (!hub || --hub.users > 0) return;
  hubs.delete(rt);
  hub.dispose();
}
