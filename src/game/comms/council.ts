/**
 * The crew plays and the Warden watches (`launch.crewPlays`): wait, decide, run.
 *
 * Between waves nothing is frozen. A wave's end plays out first (the last beam, the death, the reward at the Hearth), then the
 * council decides (src/ai/council.ts) while the world runs on: towers idle, effects finish, cores drift home. What waits is
 * the next wave: its countdown is held (`sim.holdNextWave`) until the council has spoken. At an alarm inside a wave (the
 * first core taken in it, a boss, the last core) the battle itself stands still (`rt.hold`), because it must not run while
 * the lead decides. Either way the game carries out the orders the way it carries out the Warden's (`executeCommands`). Where the council gives no usable answer, the
 * station's own routines (the bot of the balance harness, `rt.autoplay`) play until the next decision, and the log says so:
 * a battle always goes on, and what the crew decided is told apart from what it did not.
 *
 * The watcher keeps the camera, the speed, the pause and the radio. Building, upgrading, selling, abilities and calling a
 * wave are the crew's.
 */
import { Council, VOICE_PRIORITY, type CouncilMoment } from '../../ai';
import type { AdvisorCommand } from '../../core/ai';
import type { DialogueLine } from '../../core/types';
import { ENEMIES } from '../../data';
import type { SimEvent } from '../../sim';
import type { MissionCommands, MissionModule, MissionRuntime } from '../types';
import { DigestBuilder } from './digest';
import { acquireHub, releaseHub } from './hub';
import { executeCommands, type OrderReport } from './orders';

/**
 * Every council line is heard, in turn. A line waits this long for its speech when its turn comes (the battle stands still for
 * it; the voice server makes one line at a time, and three come within seconds of each other), and none is dropped for being late.
 */
const SPEECH_WAIT_MS = 30_000;
/** The stand-still ends when the lines are spoken, and at the latest after this long a line: a voice server that hangs must not hold the battle for ever. */
const PER_LINE_MS = 25_000;
const LONGEST_HOLD_MS = 90_000;
/** Above 2x only the lead is heard, and the battle waits this long for her at most. */
const QUICK_WORDS_MS = 8000;
/**
 * Mission seconds that a wave's end is given before the council starts on the next one: the reward text at the Hearth stays
 * 1.5 s and its second shockwave 1.8 s (src/view/feedback/economy.ts), a beam fades, a death plays. The council's first word
 * then comes two or three seconds later still, when its first answer is there.
 */
export const SETTLE_S = 3;
/** Mission seconds between two alarms: a boss that takes a core at once is one moment, not two. */
const ALARM_GAP = 20;
/** Who plays when the council does not answer. */
const FALLBACK = 'competent';

export interface CouncilTally {
  /** Decisions the council made, and those among them that were alarms. */
  decided: number;
  alarms: number;
  /** Orders of the council that the game carried out. */
  orders: number;
  /** Stretches the station's own routines played because the council gave no usable answer. */
  fallbacks: number;
}

export type CouncilModule = MissionModule & { readonly tally: CouncilTally };

const IDLE: MissionModule = { onEvents() {}, update() {}, resync() {}, dispose() {} };

/** What stands in the way of a tower at the place that was named, not of the tower itself. */
const NO_GROUND = /^no [^:]+: (?:there is no good ground|what it was to stand beside)/;

/**
 * The council's orders through the game's own hands. A Warden's tower is built on the ground that was named or not at all; the
 * council wants the tower more than the spot, and flux in the box defends nothing: a tower that finds no ground where it was
 * ordered goes on the best ground there is, and the log says so.
 */
export function carryOut(commands: readonly AdvisorCommand[], run: (list: AdvisorCommand[]) => OrderReport): { done: string[]; failed: string[]; carried: number } {
  const first = run([...commands]);
  const moved = commands.filter((c) => c.cmd === 'build' && !!c.near && !first.carried.includes(c));
  if (!moved.length || !first.failed.some((t) => NO_GROUND.test(t))) return { done: first.done, failed: first.failed, carried: first.carried.length };
  const second = run(moved.map((c): AdvisorCommand => ({ cmd: 'build', tower: (c as { tower: string }).tower } as AdvisorCommand)));
  return {
    done: [...first.done, ...second.done.map((t) => `${t}, as there was no ground where it was ordered`)],
    failed: [...new Set([...first.failed.filter((t) => !NO_GROUND.test(t)), ...second.failed])],
    carried: first.carried.length + second.carried.length,
  };
}

/** The count that a saved battle brought along, or a new one. Nothing of it is trusted. */
function carriedTally(raw: unknown): CouncilTally {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return { decided: n(r.decided), alarms: n(r.alarms), orders: n(r.orders), fallbacks: n(r.fallbacks) };
}

export function createCouncilModule(rt: MissionRuntime): MissionModule {
  if (!rt.launch.crewPlays) return IDLE;
  const { sim, hud } = rt;
  const hub = acquireHub(rt);
  const council = new Council(rt.services.ai);
  const digests = new DigestBuilder(rt);
  // A battle taken up from a save goes on counting where it stood (`carry` below).
  const tally: CouncilTally = carriedTally(rt.launch.carried?.council);
  // The crew's own hands, taken before the watcher's are tied.
  const hands: Pick<MissionCommands, 'setSpeed' | 'callNextWave' | 'focusHearth'> = {
    setSpeed: () => undefined, callNextWave: rt.commands.callNextWave, focusHearth: () => undefined,
  };
  const watching = (): void => hud.pushAlert('The crew is playing this one. You are watching.', 'info');
  rt.registerCommands({
    selectBuild: (kind) => { if (kind) watching(); }, aimAbility: (kind) => { if (kind) watching(); },
    upgradeSelected: watching, sellSelected: watching, callNextWave: watching,
  });

  /** Counts up whenever what is being decided no longer matters: a rewind, the end, the module going away. */
  let era = 0;
  let abort = new AbortController();
  let deciding = false;
  let over = false;
  let onBot = false;
  let pending: CouncilMoment | null = null;
  /** Mission time before which a council between waves does not start. */
  let notBefore = 0;
  let lastAlarm = -1e9;
  const alarmed = new Set<CouncilMoment>();
  let told = false;
  /** What became of the last orders, for the next council to hear. */
  let notDone: string[] = [];

  const system = (text: string): void => hud.pushComms({ speaker: 'system', text, kind: 'system' });
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  /** A council before the next wave: the wave waits from now on, the council starts once the field has settled. */
  const beforeWave = (settle: number): void => {
    pending = 'build';
    notBefore = rt.time() + settle;
    sim.holdNextWave(true);
  };
  beforeWave(0); // the opening

  const alarm = (moment: CouncilMoment): void => {
    if (alarmed.has(moment) || rt.time() - lastAlarm < ALARM_GAP || pending === 'build') return;
    alarmed.add(moment);
    lastAlarm = rt.time();
    pending = moment;
  };

  const drop = (): void => {
    era++;
    abort.abort();
    abort = new AbortController();
    deciding = false;
    rt.hold(false);
    sim.holdNextWave(false);
  };

  async function decide(moment: CouncilMoment): Promise<void> {
    const mine = ++era;
    deciding = true;
    // An alarm stops the battle. Between waves only the next wave waits.
    const hard = moment !== 'build';
    const wait = (on: boolean): void => (hard ? rt.hold(on) : sim.holdNextWave(on));
    wait(true);
    if (onBot) {
      rt.autoplay(false);
      onBot = false;
    }
    if (!told) {
      told = true;
      system('The crew holds this Hearth. You are watching: the camera, the speed and the radio are yours.');
    }
    hud.pushAlert(moment === 'build' ? 'The crew confers' : 'Alarm: the crew decides', 'info');
    const before = digests.build(hub.preview);
    // At speed, only the lead is heard: three voices a wave would stand the battle still for longer than it runs.
    const quick = rt.services.ui.hud.peek().speed > 2;
    const said: Promise<unknown>[] = [];
    const turn = await council.decide(moment, before, {
      signal: abort.signal, notes: notDone.length ? `Of the last orders the station could not do: ${notDone.join('; ')}.` : '',
      onLine: (line: DialogueLine) => {
        if (mine !== era) return;
        // In the log at once and in the order they were said; the voice follows as it comes free.
        hud.pushComms({ speaker: line.speaker, text: line.text, kind: 'line' });
        // Whole lines, one take each, queued as they come: the next one is fetched while this one is spoken.
        if (!quick || line.speaker === 'vesta') said.push(hub.say(line, { priority: VOICE_PRIORITY.dialogue, shown: true, ttsWaitMs: SPEECH_WAIT_MS }));
      },
    });
    if (mine !== era) return;
    const carry = (list: AdvisorCommand[]): OrderReport => executeCommands(list, {
      sim, digest: digests.build(hub.preview), request: 'Carry out the orders of the council.', commands: hands,
      selectedTowerId: () => 0, selectTower: () => undefined, focusCamera: () => undefined,
    });
    if (!turn) {
      tally.fallbacks++;
      onBot = true;
      rt.autoplay(FALLBACK);
      system("The crew gave no answer that can be used. The station's own routines hold this stretch.");
    } else {
      tally.decided++;
      if (moment !== 'build') tally.alarms++;
      // The wave is called in when they have been heard, not while they still speak: the world is not standing still.
      const callIn = !hard && turn.commands.some((c) => c.cmd === 'nextWave');
      const report = carryOut(callIn ? turn.commands.filter((c) => c.cmd !== 'nextWave') : turn.commands, carry);
      tally.orders += report.carried;
      if (report.done.length) system(`The crew's orders: ${report.done.join('. ')}.`);
      const not = [...turn.refused, ...report.failed];
      notDone = not.slice(0, 4);
      if (not.length) system(`Not done: ${not.slice(0, 3).join('. ')}.`);
      if (!report.done.length && !not.length && !callIn) system('The crew orders nothing for now.');
      // The battle waits until they have been heard, but not for ever.
      await Promise.race([Promise.allSettled(said), sleep(quick ? QUICK_WORDS_MS : Math.min(LONGEST_HOLD_MS, PER_LINE_MS * said.length + 5000))]);
      if (mine !== era) return;
      if (callIn && sim.state.outcome === 'playing' && !sim.state.wave.inProgress) {
        const called = carry([{ cmd: 'nextWave' }]);
        tally.orders += called.carried.length;
        if (called.done.length) system(`The crew's orders: ${called.done.join('. ')}.`);
      }
    }
    deciding = false;
    wait(false);
  }

  const module: CouncilModule = {
    tally,
    onEvents(events: readonly SimEvent[]) {
      digests.onEvents(events);
      for (const e of events) {
        if (e.type === 'gameOver') {
          over = true;
          pending = null;
          drop();
          rt.autoplay(false);
          system(`The crew made ${tally.decided} ${tally.decided === 1 ? 'decision' : 'decisions'} and gave ${tally.orders} ${tally.orders === 1 ? 'order' : 'orders'} that were carried out.${tally.fallbacks ? ` The station's own routines played ${tally.fallbacks} ${tally.fallbacks === 1 ? 'stretch' : 'stretches'}.` : ''}`);
        } else if (e.type === 'waveClear') {
          alarmed.clear();
          // The wave's end plays out first: the council starts when the field has settled, and the next wave waits for it.
          if (sim.state.outcome === 'playing') beforeWave(SETTLE_S);
        } else if (e.type === 'coreGrabbed' && e.from === 'hearth') alarm('firstCoreTaken');
        else if (e.type === 'enemySpawn' && ENEMIES[e.kind].size === 'boss') alarm('bossSpawn');
        else if (e.type === 'coreLost' && e.remaining === 1) alarm('lastCore');
      }
    },
    update() {
      // Not behind the loading screen: the watcher should see the field that is being talked about.
      if (!pending || deciding || over || sim.state.outcome !== 'playing' || rt.services.ui.screen.peek() !== 'mission') return;
      if (pending === 'build' && rt.time() < notBefore) return;
      const moment = pending;
      pending = null;
      void decide(moment);
    },
    resync() {
      // What was decided since the checkpoint did not happen: decide again for the field as it stands now.
      drop();
      alarmed.clear();
      pending = null;
      if (!sim.state.wave.inProgress) beforeWave(0);
    },
    carry: () => ({ council: { ...tally } }),
    dispose() {
      over = true;
      drop();
      releaseHub(rt);
    },
  };
  return module;
}
