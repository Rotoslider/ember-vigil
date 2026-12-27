/** Comms module: scripted dialogue, live commentary, alerts, questions, orders and push-to-talk. */
import { VOICE_PRIORITY, describeCommands, mendHeard, type AdvisorSituation } from '../../ai';
import { BARKS, enemySeen, towerBuilt, type BarkSituation } from '../../content';
import type { DialogueBeat, DialogueLine, DialogueTrigger, EnemyKind, TowerKind } from '../../core/types';
import { ENEMY_KINDS, TOWER_KINDS } from '../../core/types';
import { ENEMIES, STRATAGEMS, TOWERS } from '../../data';
import type { SimEvent } from '../../sim';
import type { AlertHud } from '../mission';
import type { MissionModule, MissionRuntime } from '../types';
import { BeatRunner, linesInOrder } from './beats';
import { DigestBuilder, canNotice } from './digest';
import { acquireHub, knownKinds, nextTask, releaseHub } from './hub';
import { announcement, executeCommands } from './orders';
import { PushToTalk } from './talk';

/** Real seconds between looks at the battlefield. */
const LOOK_EVERY = 0.6;
/** Loading waits this long for the opening lines' speech; the rest is fetched in the background. */
const PREWARM_WAIT_MS = 5000;
/** After a scripted beat, the Advisor does not mention the same thing for this long (real seconds). */
const COVER_SEC = 15;
const INTEL_AFTER = 7;
/** Real seconds between two alerts about a jammed tower. */
const JAM_ALERT_EVERY = 10;
/** The final words may take this long (the last mission's ending is two slow lines, about 14 s); the
 *  wait ends as soon as nobody is speaking. The session gives modules 22 s. */
const FAREWELL_MS = 20_000;
/** Lines that must be instant even though no script contains them. */
const URGENT: readonly BarkSituation[] = ['firstCoreTaken', 'coreLost', 'lastCore'];

/** Advisor situations a scripted beat makes redundant. */
function coveredBy(t: DialogueTrigger): string[] {
  switch (t.on) {
    case 'missionStart': return ['missionStart'];
    case 'waveStart': return ['waveIncoming', 'airIncoming', 'finalWave', 'earlyCall'];
    case 'waveClear': return ['waveClear', 'waveClearFlawless', 'waveClearCostly'];
    case 'firstCoreTaken': return ['firstCoreTaken', 'coreTaken'];
    case 'coreLost': return ['coreLost', 'lastCore'];
    case 'firstSeen': return [enemySeen(t.kind), ...(ENEMIES[t.kind].size === 'boss' ? ['bossSpawn'] : [])];
    case 'firstKill': return ENEMIES[t.kind].size === 'boss' ? ['bossKilled'] : [];
    case 'towerBuilt': return [towerBuilt(t.kind)];
    case 'bossSpawn': return ['bossSpawn'];
    default: return [];
  }
}

export async function createCommsModule(rt: MissionRuntime): Promise<MissionModule> {
  const { sim, launch, services } = rt;
  const hud = rt.hud as AlertHud;
  const { mission } = launch;
  const { ui, ai } = services;
  const hub = acquireHub(rt);
  const { voice, advisor } = hub;
  const digests = new DigestBuilder(rt);
  const runner = new BeatRunner(mission.dialogue);
  const known = new Set<EnemyKind>(knownKinds(services.profile().codex));
  const builtKinds = new Set<TowerKind>();
  const covered = new Map<string, number>();
  const stop = new AbortController();

  let clock = 0;
  let look = 0;
  let begun = false;
  let over = false;
  let intelAt = -1;
  let intelTold = -1;
  let busy = 0;
  let jamAlertAt = 0;

  hub.filter = (meta) => !over && (covered.get(meta.situation) ?? -1) < clock;

  const digest = (): ReturnType<DigestBuilder['build']> => digests.build(hub.preview);
  const notify = (s: AdvisorSituation, detail = ''): void => { if (!over) advisor.notify(s, digest(), detail); };
  const setBusy = (d: number): void => { busy = Math.max(0, busy + d); hud.setAdvisorBusy(busy > 0); };

  function play(beats: readonly DialogueBeat[]): boolean {
    for (const b of beats) {
      for (const s of coveredBy(b.trigger)) covered.set(s, clock + COVER_SEC);
      hub.story(b.lines);
    }
    return beats.length > 0;
  }

  /** Put into another state before our first frame: the battle began on another page and goes on here (app/rescue.ts). */
  function resume(): void {
    begun = true;
    const { stats } = sim.state;
    runner.resume(sim.state);
    for (const k of ENEMY_KINDS) if (stats.byEnemy[k].spawned > 0) known.add(k);
    for (const k of TOWER_KINDS) if (stats.byTower[k].built > 0) builtKinds.add(k);
    advisor.reset([...known]);
  }

  // ─────────────────────────────────────────────── what happens on the field
  /** Enemies count as seen when the player can see them (or their furrow), not when they spawn. */
  function lookForNew(): void {
    let last: EnemyKind | null = null;
    for (const e of sim.state.enemies) {
      if (e.kind === last || !canNotice(e)) continue;
      last = e.kind;
      play(runner.seen(e.kind));
      if (known.has(e.kind)) continue;
      known.add(e.kind);
      if (ENEMIES[e.kind].size !== 'boss') hud.pushAlert(`New contact: ${ENEMIES[e.kind].name}`, 'info', { x: e.x, z: e.z });
    }
  }

  function onEvent(e: SimEvent): void {
    if (e.type === 'gameOver') hub.silence(); // the verdict does not wait behind chatter
    const scripted = play(runner.match(e));
    switch (e.type) {
      case 'coreGrabbed': hud.pushAlert('Core taken', 'warn', 'core'); break;
      case 'coreDropped': hud.pushAlert('Core dropped', 'info', 'core'); break;
      case 'coreLost': hud.pushAlert(e.remaining > 0 ? `Core lost, ${e.remaining} left` : 'The last core is lost', 'danger', 'core'); break;
      case 'enemySpawn':
        if (ENEMIES[e.kind].size === 'boss') hud.pushAlert(`${ENEMIES[e.kind].name} has entered the field`, 'danger', { x: e.x, z: e.z });
        break;
      case 'stratagem': {
        // Storms and hexes warn first; the others only have a start.
        const warned = e.kind === 'emp_storm' || e.kind === 'tower_hex' || e.kind === 'burrow_strike';
        if (e.phase !== (warned ? 'warn' : 'start')) break;
        // Enrage is everywhere at once; the others happen somewhere.
        hud.pushAlert(`Stratagem: ${STRATAGEMS[e.kind].name}`, 'warn', e.kind === 'enrage' ? undefined : { x: e.x, z: e.z });
        notify('stratagem');
        break;
      }
      case 'waveStart':
        intelAt = -1;
        if (e.early) notify('earlyCall');
        break;
      case 'waveClear': intelAt = clock + INTEL_AFTER; break;
      case 'towerReady':
        if (e.level === 0 && !builtKinds.has(e.kind)) { builtKinds.add(e.kind); notify(towerBuilt(e.kind)); }
        else if (e.level > 0) notify(e.level === 2 ? 'towerMaxed' : 'towerUpgraded');
        break;
      case 'towerJammed': {
        notify('towerJammed');
        // Storms and hexes have announced themselves. Hexers jam tower after tower: one alert covers a spell of it.
        const t = e.source === 'hexer' || e.source === 'seraph' ? sim.state.towers.find((k) => k.id === e.id) : undefined;
        if (!t || clock < jamAlertAt) break;
        jamAlertAt = clock + JAM_ALERT_EVERY;
        hud.pushAlert(`${TOWERS[t.kind].name} jammed`, 'warn', { x: t.x, z: t.z });
        break;
      }
      case 'bossPhase': notify('bossPhase'); break;
      case 'enemyDeath': if (ENEMIES[e.kind].size === 'boss') notify('bossKilled'); break;
      case 'abilityUsed': notify(e.kind === 'orbital_lance' ? 'orbitalLance' : e.kind === 'overclock' ? 'overclock' : 'recallPulse'); break;
      case 'gameOver': {
        over = true;
        talk.dispose();
        if (scripted) break;
        const line = hub.bark(e.outcome === 'defeat' ? 'defeat' : e.coresKept >= e.coresTotal ? 'victoryFlawless' : 'victory');
        if (line) hub.story([line]);
        break;
      }
      default: break;
    }
  }

  /** VESTA reads out the intel in the calm between two waves, when nobody else has anything to say. */
  function tellIntel(): void {
    intelAt = -1;
    const w = sim.state.wave;
    const intel = hub.intel;
    const speed = Math.max(1, ui.hud.peek().speed);
    if (w.inProgress || !intel || intel.wave !== w.index + 1 || intelTold === intel.wave || w.countdown / speed < 8 || !hub.quiet) return;
    intelTold = intel.wave;
    void hub.say(intel.line, { kind: 'intel', priority: VOICE_PRIORITY.ambient, maxWaitMs: 4000 });
  }

  // ─────────────────────────────────────────────── the Warden speaks
  let chain: Promise<void> = Promise.resolve();
  /** Counts rewinds. */
  let timeline = 0;

  /** What "this one" and "now" meant when the Warden spoke. The answer comes seconds later. */
  interface Moment { selected: number; timeline: number }
  const moment = (): Moment => ({ selected: rt.selectedTowerId(), timeline });
  let spoken: Moment | null = null;

  async function converse(text: string, at: Moment, byVoice = false): Promise<void> {
    if (over || stop.signal.aborted) return;
    const scene = (): ReturnType<typeof digest> => ({ ...digest(), selectedTowerId: at.selected || null });
    const reply = at.timeline === timeline ? await advisor.ask(text, scene()) : null;
    if (over || stop.signal.aborted) return;
    if (!reply || at.timeline !== timeline) {
      // Towers of the abandoned timeline are gone and their ids may be in use again.
      hud.pushComms({ speaker: 'system', text: `Undone by the rewind: "${text}"`, kind: 'system' });
      return;
    }
    let line: DialogueLine = { speaker: reply.speaker, text: reply.text, ...(reply.cue ? { cue: reply.cue } : {}) };
    let confirmed = '';
    if (reply.commands.length) {
      const before = scene();
      const report = executeCommands(reply.commands, {
        sim, digest: before, request: text, commands: rt.commands,
        selectedTowerId: () => at.selected, selectTower: (id) => rt.selectTower(id), focusCamera: (p) => rt.focusCamera(p),
      });
      if (report.done.length) {
        hud.pushComms({ speaker: 'system', text: `Order carried out: ${report.done.join('. ')}.`, kind: 'system' });
        confirmed = announcement(report.done, report.failed);
      }
      if (report.failed.length) {
        // The reply was written as if all of it had worked: the game says what was done, and what was not.
        if (report.done.length) {
          hud.pushComms({ speaker: 'system', text: `Not done: ${report.failed.join('. ')}.`, kind: 'system' });
          line = { speaker: reply.speaker, text: `${describeCommands(report.carried, before, text).join('. ')}, Warden. The rest was not done: ${report.failed[0]}.` };
        } else line = { speaker: reply.speaker, text: `I could not do that, Warden: ${report.failed[0]}.` };
        advisor.amend(reply, line.text, report.carried);
      }
    }
    hub.answer(line);
    // An order that was given by voice is confirmed by voice: the station's announcer says so after the reply. A typed
    // order has its line in the log, where the Warden is looking anyway.
    if (byVoice && confirmed) hub.announce(confirmed);
  }

  function askAdvisor(raw: string, at = moment(), byVoice = false): void {
    const text = raw.trim().slice(0, 400);
    if (!text) return;
    hud.pushComms({ speaker: 'warden', text, kind: 'player' });
    if (over) return;
    setBusy(1);
    chain = chain.then(() => converse(text, at, byVoice)).catch((e) => {
      console.error('[comms] order failed', e);
      hud.pushComms({ speaker: 'system', text: 'The channel broke up. Say again.', kind: 'system' });
    }).finally(() => setBusy(-1));
  }

  const talk = new PushToTalk({
    stt: (audio) => ai.stt(audio),
    sttReady: async () => (await ai.status()).stt,
    onListening(on) {
      hud.setListening(on);
      hub.setListening(on); // she stops talking when you start
      if (!on) spoken = moment();
    },
    // What the recogniser wrote for the game's own words is mended first: "a Century" was a Sentry.
    onText: (text) => askAdvisor(mendHeard(text), spoken ?? undefined, true),
    onError(message) {
      hud.pushAlert(message, 'warn');
      hud.pushComms({ speaker: 'system', text: message, kind: 'system' });
    },
    onBusy: (on) => setBusy(on ? 1 : -1),
  });

  rt.registerCommands({
    askAdvisor: (text) => askAdvisor(text),
    talk(on) {
      if (!on) talk.stop();
      else if (!over) void talk.start();
    },
  });

  // ─────────────────────────────────────────────── speech for the script, fetched before it is needed
  const script = linesInOrder(mission.dialogue);
  const bosses = ENEMY_KINDS.filter((k) => ENEMIES[k].size === 'boss' && (!mission.allowedEnemies.length || mission.allowedEnemies.includes(k)));
  const urgent = [...URGENT, ...bosses.map(enemySeen)].flatMap((s) => [...(BARKS[s].vesta ?? [])]);
  const opening = script.slice(0, 4);
  const first = voice.prewarm(opening, { signal: stop.signal, urgent: true });
  void first.then((n) => { if (n || !opening.length) void hub.warm([...script.slice(4), ...urgent, ...mission.debriefWin, ...mission.debriefLoss], stop.signal); });
  let bootTimer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([first, new Promise((r) => { bootTimer = setTimeout(r, PREWARM_WAIT_MS); })]);
  clearTimeout(bootTimer);

  return {
    onEvents(events) {
      digests.onEvents(events);
      if (over) return;
      for (const e of events) onEvent(e);
    },
    update(dt) {
      clock += dt;
      hub.applySettings(); // also behind the Settings screen
      if (over || ui.screen.peek() !== 'mission') return;
      if (!begun) {
        begun = true;
        intelAt = clock + INTEL_AFTER;
        if (!play(runner.start())) notify('missionStart');
      }
      if ((look -= dt) > 0) return;
      look = LOOK_EVERY;
      lookForNew();
      if (!ui.pauseMenu.peek()) advisor.update(digest());
      if (intelAt >= 0 && clock >= intelAt) tellIntel();
    },
    resync() {
      timeline++;
      // Whatever was being said belongs to the timeline that was undone.
      hub.silence();
      advisor.forget();
      covered.clear();
      intelAt = -1;
      intelTold = -1;
      if (begun) notify('rewind');
      else resume();
    },
    async onEnd() {
      stop.abort();
      await nextTask(); // the session calls this before it hands us gameOver, which queues the last words
      over = true;
      await hub.settle(FAREWELL_MS);
      hub.silence(); // the debrief has its own voice
    },
    dispose() {
      over = true;
      stop.abort();
      talk.dispose();
      hud.setListening(false);
      hud.setAdvisorBusy(false);
      releaseHub(rt);
    },
  };
}
