import { describe, expect, it } from 'vitest';
import type { AiClient } from '../../core/ai';
import type { CampaignDef, MissionResult, Profile, SkirmishConfig } from '../../core/types';
import { DEFAULT_SETTINGS } from '../../core/types';
import { MISSION_SCRIPTS, STARTING_CODEX } from '../../content';
import { TECH } from '../../data';
import { USUAL_HULL, validateMap } from '../../mapgen';
import type { MissionLaunch, MissionOutcome } from '../types';
import { briefingFor, buildCoreCampaign, findMission, isUnlocked, nextOpenMission, paceOf } from './campaign';
import { askedMissions, createExpansion, factsOf, loadExpansions, loadJob, saveExpansion, saveJob, withExpansion } from './expansions';
import { readParams } from './params';
import { menuMusic } from './quiet';
import { STATES } from '../../audio/music/data';
import { memoryStore, newProfile, sanitizeProfile, sanitizeSettings } from './persist';
import { applyOutcome, buyTech, finalDebrief, mergeProfiles } from './progress';
import { challengeCode, dailyChallenge, readChallengeCode } from '../../data';
import { cleanConfig, forecast, resolveSkirmish, skirmishEnemies } from './skirmish';

const offline = (): AiClient => ({
  status: () => Promise.resolve({ server: false, llm: false, tts: false, stt: false }),
  chat: () => Promise.resolve(null), tts: () => Promise.resolve(null), stt: () => Promise.resolve(null), store: memoryStore(),
});
const core: CampaignDef = buildCoreCampaign();
const config: SkirmishConfig = { mapSource: 'procedural', seed: 7, biome: 'glacier', size: 'small', waves: 12, difficulty: 'veteran', mutators: ['iron_chorus', 'nonsense'], directorMode: 'unbound' };

function played(id: string, over: Partial<MissionResult> = {}, reason: MissionOutcome['reason'] = 'victory'): { launch: MissionLaunch; outcome: MissionOutcome } {
  const mission = core.missions.find((m) => m.id === id) ?? core.missions[0];
  const result: MissionResult = {
    missionId: mission.id, difficulty: 'warden', victory: reason === 'victory', coresKept: 8, coresTotal: 10, score: 1000, medal: reason === 'victory' ? 'silver' : 'none',
    timeSec: 100, kills: 50, fluxEarned: 900, towersBuilt: 6, wavesCleared: 8, date: '2026-12-23T00:00:00.000Z', ...over,
  };
  return {
    launch: { mission, difficulty: 'warden', mode: 'campaign', campaignId: 'main', seed: 1, mutators: [], waveCount: mission.waves.length },
    outcome: { reason, result, debrief: { result, mission: { id: mission.id, name: mission.name }, lines: [], chorusLog: [], nemesisNote: null, unlocked: { towers: [], abilities: [], insight: result.victory ? 4 : 0 }, nextMissionId: 'c1m2', towerStats: [] } },
  };
}

describe('campaign', () => {
  it('gives every script a legal map that honours its brief', () => {
    expect(core.missions).toHaveLength(MISSION_SCRIPTS.length);
    for (const [i, m] of core.missions.entries()) {
      const brief = MISSION_SCRIPTS[i].mapBrief;
      expect(validateMap(m.map).errors, m.id).toEqual([]);
      expect([m.map.entrances.length, m.map.exits.length, m.map.airLanes?.length ?? 0], m.id).toEqual([brief.entrances, brief.exits, brief.airLanes]);
      expect(m.map.coreCount, m.id).toBe(brief.cores);
      expect(m.waves, m.id).toHaveLength(MISSION_SCRIPTS[i].waveBrief.count);
      const gates = new Set([...m.map.entrances.map((e) => e.id), ...(m.map.airLanes ?? []).map((l) => l.id)]);
      for (const g of m.waves.flatMap((w) => w.groups)) {
        expect(gates.has(g.entrance), `${m.id} ${g.entrance}`).toBe(true);
        expect(m.allowedEnemies).toContain(g.kind);
      }
    }
  });
  it('is the same campaign every time', () => {
    expect(buildCoreCampaign()).toEqual(core);
  });
  it('leaves caldera fog to the biome', () => {
    const caldera = core.missions.filter((m) => m.map.biome === 'caldera');
    expect(caldera.length).toBeGreaterThan(0);
    for (const m of caldera) {
      expect(m.map.env?.fogDensity).toBeUndefined();
      for (const e of m.envEvents ?? []) expect(e.env.fogDensity).toBeUndefined();
    }
  });
  it('uses authored content only while it is valid', () => {
    const map = core.missions[2].map;
    const waves = core.missions[2].waves;
    expect(buildCoreCampaign({ c1m3: { map, waves } }).missions[2].map.id).toBe(map.id);
    const broken = buildCoreCampaign({ c1m3: { map: { ...map, entrances: [] }, waves } }).missions[2];
    expect(validateMap(broken.map).ok).toBe(true);
  });
  it('opens missions one after the other', () => {
    const p = newProfile();
    const at = (id: string) => findMission([core], id)!;
    expect(isUnlocked(at('c1m1'), p)).toBe(true);
    expect(isUnlocked(at('c1m2'), p)).toBe(false);
    p.completedMissions.push('c1m1');
    expect(isUnlocked(at('c1m2'), p)).toBe(true);
    expect(nextOpenMission(core, p)?.id).toBe('c1m2');
    expect(findMission([core], 'nope')).toBeNull();
  });
  it('briefs only what is new', () => {
    const b = briefingFor(findMission([core], 'c1m2')!, 'warden', newProfile());
    expect(b.newTowers).toEqual(['stasis']);
    expect(b.newEnemies).toEqual(['dart']);
  });
  it('reads the pace from the first word', () => {
    expect([paceOf('gentle, with one sharp edge'), paceOf('standard to hard'), paceOf('hard, uneven')]).toEqual(['gentle', 'standard', 'brutal']);
  });
});

describe('persistence', () => {
  it('joins progress made without the server to the saved profile, once', () => {
    const win = (p: Profile, id: string, over: Partial<MissionResult> = {}): Profile => { const { launch, outcome } = played(id, over); return applyOutcome(p, launch, outcome); };
    const server = win(win(newProfile(), 'c1m1', { score: 500 }), 'c1m2');
    const mine = win(newProfile(), 'c1m1', { score: 900 });
    const both = mergeProfiles(server, mine);
    expect(both.completedMissions).toEqual(['c1m1', 'c1m2']);
    expect(both.best['c1m1:warden'].score).toBe(900);
    expect(both.insight).toBe(server.insight);
    expect(mergeProfiles(both, mine)).toEqual(both);
    expect(mergeProfiles(server, newProfile())).toEqual(sanitizeProfile(server));
  });
  it('survives rubbish', () => {
    for (const v of [null, 7, 'x', [], { version: 'a', best: 3, tech: [1, 'nope'], skirmishHistory: [{}, null], insight: NaN }]) {
      expect(sanitizeProfile(v)).toEqual(newProfile());
    }
    expect(sanitizeSettings({ quality: 'cinema', volumeMusic: 9, subtitles: 'yes' })).toEqual({ ...DEFAULT_SETTINGS, volumeMusic: 1 });
  });
  it('starts with the starting codex and migrates old ids', () => {
    expect(newProfile().codex).toEqual(STARTING_CODEX);
    expect(sanitizeProfile({ codex: ['enemy:husk'] }).codex).toContain('enemy.husk');
  });
  it('re-applies unlocks of missions already won', () => {
    const p = sanitizeProfile({ version: 1, completedMissions: ['c1m1'] });
    expect(p.unlockedTowers).toContain('stasis');
    expect(p.unlockedAbilities).toContain('recall_pulse');
  });
  it('round-trips', () => {
    const { launch, outcome } = played('c1m1');
    const p = applyOutcome(newProfile(), launch, outcome);
    expect(sanitizeProfile(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });
});

describe('results', () => {
  it('records a victory with its unlocks, without touching the old profile', () => {
    const before = newProfile();
    const { launch, outcome } = played('c1m1');
    const p = applyOutcome(before, launch, outcome);
    expect(p.completedMissions).toEqual(['c1m1']);
    expect(p.unlockedTowers).toContain('stasis');
    expect(p.codex).toContain('enemy.thrall');
    expect(p.insight).toBe(4);
    expect(p.stats).toMatchObject({ kills: 50, battles: 1, victories: 1, coresLost: 2 });
    expect(before).toEqual(newProfile());
  });
  it('keeps the better result', () => {
    const won = played('c1m1', { score: 500 });
    const lost = played('c1m1', { score: 9000 }, 'defeat');
    const p = applyOutcome(applyOutcome(newProfile(), won.launch, won.outcome), lost.launch, lost.outcome);
    expect(p.best['c1m1:warden'].score).toBe(500);
    expect(p.stats.defeats).toBe(1);
  });
  it('does not call leaving a defeat, but keeps an endless run', () => {
    const { launch, outcome } = played('c1m1', {}, 'quit');
    const p = applyOutcome(newProfile(), launch, outcome);
    expect(p.best).toEqual({});
    expect(p.stats.battles).toBeUndefined();
    const endless = applyOutcome(newProfile(), { ...launch, mode: 'skirmish', campaignId: null, waveCount: 0 }, outcome);
    expect(endless.skirmishHistory).toHaveLength(1);
    expect(endless.stats.bestEndlessWave).toBe(8);
  });
  it('offers the next mission after a defeat only if it was open', () => {
    const { outcome } = played('c1m1', {}, 'defeat');
    expect(finalDebrief(outcome.debrief, newProfile()).nextMissionId).toBeNull();
    expect(finalDebrief(outcome.debrief, { ...newProfile(), completedMissions: ['c1m1'] }).nextMissionId).toBe('c1m2');
  });
  it('sells tech once, in order, for Insight', () => {
    const first = TECH.find((t) => !t.requires)!;
    const second = TECH.find((t) => t.requires?.includes(first.id))!;
    const rich: Profile = { ...newProfile(), insight: first.cost + second.cost };
    expect(buyTech(newProfile(), first.id)).toBeNull();
    expect(buyTech(rich, second.id)).toBeNull();
    const one = buyTech(rich, first.id)!;
    expect(one.insight).toBe(second.cost);
    expect(buyTech(one, first.id)).toBeNull();
    expect(buyTech(one, second.id)?.insight).toBe(0);
  });
});

describe('skirmish', () => {
  it('is playable for a new Warden and repeatable', async () => {
    const a = await resolveSkirmish(config, newProfile(), offline());
    const b = await resolveSkirmish(config, newProfile(), offline()); // only the closing lines may differ: barks avoid repeating
    expect([b.mission.map, b.mission.waves]).toEqual([a.mission.map, a.mission.waves]);
    expect(a.mutators).toEqual(['iron_chorus']);
    expect(a.mission.map.biome).toBe('glacier');
    expect(a.mission.waves).toHaveLength(12);
    expect(a.mission.allowedTowers).toContain('javelin');
    expect(a.mission.allowedEnemies).not.toContain('shade');
    expect(a.mission.debriefWin.length).toBeGreaterThan(0);
  });
  it('falls back to a procedural map when ATLAS is away, and says so', async () => {
    const log: string[] = [];
    const a = await resolveSkirmish({ ...config, mapSource: 'atlas', prompt: 'two entrances' }, newProfile(), offline(), (l) => log.push(l));
    expect(validateMap(a.mission.map).ok).toBe(true);
    expect(log.length).toBeGreaterThan(1);
  });
  it('supports endless and odd input', async () => {
    const a = await resolveSkirmish({ ...config, waves: 0, biome: 'random' }, newProfile(), offline());
    expect(a.waveCount).toBe(0);
    expect(a.mission.waves.length).toBeGreaterThan(0);
    expect(cleanConfig({ ...config, seed: NaN, waves: 1e9, size: 'huge' as never })).toMatchObject({ seed: 1, waves: 100, size: 'medium' });
    expect(skirmishEnemies(['beacon', 'quake'], 8)).toEqual(expect.arrayContaining(['shade', 'burrower']));
  });
});

describe('playing it again', () => {
  it('a code brings back the very same battle', async () => {
    const cfg = cleanConfig({ ...config, biome: 'random', seed: 4_000_000_001 });
    const again = readChallengeCode(` ${challengeCode(cfg)!.toLowerCase().replace(/-/g, ' ')} `)!;
    expect(cleanConfig(again)).toEqual(cfg);
    const [a, b] = await Promise.all([cfg, again].map((c) => resolveSkirmish(c, newProfile(), offline())));
    expect([b.mission.map, b.mission.waves, b.effects]).toEqual([a.mission.map, a.mission.waves, a.effects]);
  });
  it('a day has one vigil, and its best score is kept', async () => {
    const run = await resolveSkirmish({ ...config, seed: 1, daily: '2026-12-24' }, newProfile(), offline());
    expect(run.skirmish).toEqual(cleanConfig(dailyChallenge('2026-12-24')));
    expect(run.mission.id).toBe('daily-2026-12-24');
    const { outcome } = played('c1m1', { missionId: run.mission.id, score: 500 });
    let p = applyOutcome(newProfile(), run, outcome);
    p = applyOutcome(p, run, { ...outcome, result: { ...outcome.result, score: 300 } });
    expect(p.best['daily-2026-12-24:warden'].score).toBe(500);
    const kept = sanitizeProfile(JSON.parse(JSON.stringify(p)));
    expect(kept.skirmishHistory.map((r) => r.skirmish)).toEqual([run.skirmish, run.skirmish]);
  });
  it('the forecast shows the battle that will be launched', async () => {
    const f = forecast(config, newProfile());
    const run = await resolveSkirmish(config, newProfile(), offline());
    expect(f.map).toEqual(run.mission.map);
    expect(f.kinds).toEqual(run.mission.allowedEnemies);
    expect(f.ground!.hull * f.arsenal).toBeCloseTo(run.effects!.enemyHpMult / USUAL_HULL, 1);
    expect(f.arsenal).toBeLessThan(0.6);
    const owned: Profile = { ...newProfile(), unlockedTowers: ['arc', 'rail'], unlockedAbilities: ['orbital_lance'] };
    expect(forecast(config, owned).arsenal).toBe(1);
    expect(forecast({ ...config, mapSource: 'atlas' }, newProfile()).map).toBeNull();
  });
  it('sends different casts for different seeds, and flyers where there is an air lane', async () => {
    const casts = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const { mission: m } = await resolveSkirmish({ ...config, seed, waves: 20 }, newProfile(), offline());
      casts.add(m.allowedEnemies.join());
      expect(m.waves.at(-1)!.groups.some((g) => g.kind === 'cantor'), `seed ${seed}`).toBe(true);
      if (m.map.airLanes?.length) expect(m.waves.some((w) => w.groups.some((g) => g.kind === 'wisp' || g.kind === 'manta')), `seed ${seed}`).toBe(true);
    }
    expect(casts.size).toBeGreaterThan(5);
  });
});

describe('expansions', () => {
  it('hears how many missions are asked for', () => {
    expect(askedMissions('Four missions on a frozen moon.')).toBe(4);
    expect(askedMissions('I want 3 short missions, all at night')).toBe(3);
    expect(askedMissions('A convoy, hunted. Mission control is silent.')).toBeUndefined();
  });

  it('puts a finished one first among the expansions, as a reload would', () => {
    const camp = (id: string, origin: CampaignDef['origin']): CampaignDef => ({ id, name: id, blurb: '', chapters: [], missions: [], origin });
    const list = [camp('core', 'core'), camp('new', 'atlas'), camp('old', 'atlas')];
    expect(withExpansion(list, camp('fresh', 'atlas')).map((x) => x.id)).toEqual(['core', 'fresh', 'new', 'old']);
    expect(withExpansion(list, camp('old', 'atlas')).map((x) => x.id)).toEqual(['core', 'old', 'new']);
  });

  it('writes, saves and lists a playable campaign without the LLM', async () => {
    const ai = offline();
    const progress: number[] = [];
    const c = await createExpansion(ai, 'a frozen moon', { onLog: () => undefined, onProgress: (f) => progress.push(f) });
    expect(c.origin).toBe('atlas');
    expect(c.chapters.flatMap((ch) => ch.missions)).toEqual(c.missions.map((m) => m.id));
    for (const m of c.missions) expect(validateMap(m.map).errors).toEqual([]);
    const last = c.missions.at(-1)!;
    expect(last.waves.at(-1)!.groups.some((g) => g.kind === 'cantor')).toBe(true);
    const facts = factsOf({ lead: 'swarm', rhythm: 'surges' }, last.map, last.waves);
    expect(facts.ground).toContain(last.map.entrances.length === 1 ? 'One gate' : `${last.map.entrances.length} gates`);
    expect(facts.attack).toContain(`Cantor in wave ${last.waves.length}`);
    expect(progress.at(-1)).toBeCloseTo(1);
    expect(await saveExpansion(ai, c)).toBe(true);
    await ai.store.set('expansions/broken', { campaign: { id: 'x' } });
    expect((await loadExpansions(ai)).map((x) => x.id)).toEqual([c.id]);
    // the commission itself survives a reload, and only as something to try again
    expect(await loadJob(ai)).toBeNull();
    await saveJob(ai, { status: 'writing', progress: 0.4, log: ['a'], error: null, prompt: 'a frozen moon' });
    expect(await loadJob(ai)).toMatchObject({ status: 'failed', prompt: 'a frozen moon', log: ['a'] });
    await saveJob(ai, { status: 'failed', progress: 0.4, log: [], error: 'lost', prompt: 'a frozen moon' });
    expect(await loadJob(ai)).toMatchObject({ status: 'failed', error: 'lost' });
    expect((await loadExpansions(ai)).map((x) => x.id)).toEqual([c.id]);
    await saveJob(ai, null);
    expect(await loadJob(ai)).toBeNull();
  });
});

describe('music in the menus', () => {
  it('forgets the battle and is lively enough for the theme', () => {
    const now = { state: 'crisis', intensity: 0.1, threat: 0.58 };
    menuMusic({ setState: (v) => { now.state = v; }, setIntensity: (v) => { now.intensity = v; }, setThreat: (v) => { now.threat = v; }, setBiome() {} }, 'menu');
    expect(now).toMatchObject({ state: 'menu', threat: 0 });
    expect(now.intensity).toBeGreaterThanOrEqual(STATES.menu.enter.lead);
  });
});

describe('params', () => {
  it('reads quick starts and ignores nonsense', () => {
    expect(readParams('?mission=c1m1&diff=veteran&speed=4')).toMatchObject({ mission: 'c1m1', difficulty: 'veteran', speed: 4, save: true });
    expect(readParams('?skirmish=1&seed=5&biome=dunes&waves=0&diff=x').skirmish).toMatchObject({ seed: 5, biome: 'dunes', waves: 0, difficulty: 'warden' });
    expect(readParams('?screen=nowhere&seed=abc')).toMatchObject({ screen: null, seed: null });
  });
});
