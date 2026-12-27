import { describe, expect, it } from 'vitest';
import { CODEX } from '../../content/codex';
import { DIFFICULTY, TECH } from '../../data';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { createSim } from '../../sim';
import { buildCampaign, buildProfile } from '../dev/mockData';
import { bestMedal, chooseDifficulty, codexSet, currentDifficulty, medalCounts, missionBiome, missionStatus, nextMissionOf, openingOf } from './parts/meta';
import { place } from './parts/techLayout';

import { ADVICE_MORE, deviceAdvice, deviceLine, qualityAdvice, whereAmI } from './parts/graphics';
import { pace } from './parts/narration';
import { savedFacts, whenSaved } from './parts/saved';
import type { PaceInput } from './parts/narration';

describe('the graphics device in Settings', () => {
  it('is shown by name, with the drawing interface where it is known', () => {
    expect(deviceLine({ name: 'Intel UHD Graphics 770', api: 'Direct3D 11', kind: 'integrated' })).toBe('Intel UHD Graphics 770 · Direct3D 11');
    expect(deviceLine({ name: 'NVIDIA GeForce GTX 980 or similar', api: '', kind: 'separate' })).toBe('NVIDIA GeForce GTX 980 or similar');
    expect(deviceLine({ name: '', api: '', kind: 'unknown' })).toBe('Not named by the browser');
    expect(deviceLine(null)).toBe('Not known yet');
  });
  const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const EDGE_WIN = `${CHROME_WIN} Edg/131.0.2903.86`;
  const FIREFOX_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
  const CHROME_LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
  const CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15';
  const sentences = (t: string | null): number => (t ?? '').split(/(?<=[.])\s+/).filter(Boolean).length;

  it('knows the system and the browser by the user agent', () => {
    expect(whereAmI(CHROME_WIN)).toEqual({ system: 'windows', browser: 'Chrome', chromium: true });
    expect(whereAmI(EDGE_WIN)).toEqual({ system: 'windows', browser: 'Edge', chromium: true });
    expect(whereAmI(FIREFOX_WIN)).toEqual({ system: 'windows', browser: 'Firefox', chromium: false });
    expect(whereAmI(CHROME_LINUX)).toEqual({ system: 'linux', browser: 'Chrome', chromium: true });
    expect(whereAmI(FIREFOX_LINUX)).toEqual({ system: 'linux', browser: 'Firefox', chromium: false });
    expect(whereAmI(CHROME_MAC)).toEqual({ system: 'other', browser: 'Chrome', chromium: true });
    expect(whereAmI(SAFARI)).toEqual({ system: 'other', browser: 'the browser', chromium: false });
    expect(whereAmI('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36').system).toBe('other');
    expect(whereAmI('')).toEqual({ system: 'other', browser: 'the browser', chromium: false });
  });

  it('says nothing under a separate card or a device it cannot place', () => {
    for (const ua of [CHROME_WIN, CHROME_LINUX, SAFARI]) {
      expect(deviceAdvice('separate', whereAmI(ua))).toBeNull();
      expect(deviceAdvice('unknown', whereAmI(ua))).toBeNull();
    }
  });

  it('under built-in graphics on Windows, leads through the Settings of Windows, which are not the game\'s', () => {
    const win = deviceAdvice('integrated', whereAmI(CHROME_WIN));
    expect(win).toMatch(/built into the processor/);
    expect(win).toMatch(/Many laptops have both/);
    expect(win).toMatch(/In the Settings of Windows, open System, then Display, then Graphics, add Chrome there and choose High performance/);
    expect(win).toMatch(/close every window of the browser and start it again/);
    // the browser by its own name: that is what stands in the list of Windows
    expect(deviceAdvice('integrated', whereAmI(EDGE_WIN))).toMatch(/add Edge there/);
    expect(deviceAdvice('integrated', whereAmI(FIREFOX_WIN))).toMatch(/add Firefox there/);
  });

  it('under built-in graphics elsewhere, has something a laptop with Linux can do', () => {
    const linux = deviceAdvice('integrated', whereAmI(CHROME_LINUX)), mac = deviceAdvice('integrated', whereAmI(CHROME_MAC));
    for (const t of [linux, mac]) {
      expect(t).toMatch(/built into the processor/);
      expect(t).toMatch(/the browser is not using it/);
      expect(t).toMatch(/monitor's cable goes into the graphics card/);
      expect(t).not.toMatch(/Windows|High performance/);
    }
    expect(linux).toMatch(/On a laptop, many Linux desktops offer "Launch using Discrete Graphics Card" when you right-click the browser's icon/);
    expect(mac).not.toMatch(/Linux|laptop/);
  });

  it('without a graphics card, names the switch only where the browser has it under that name', () => {
    for (const ua of [CHROME_WIN, EDGE_WIN, CHROME_LINUX, CHROME_MAC]) {
      const soft = deviceAdvice('software', whereAmI(ua));
      expect(soft).toMatch(/without a graphics card/);
      expect(soft).toMatch(/under System, switch on "Use graphics acceleration when available"/);
    }
    for (const ua of [FIREFOX_WIN, FIREFOX_LINUX, SAFARI]) {
      const soft = deviceAdvice('software', whereAmI(ua));
      expect(soft).toMatch(/without a graphics card/);
      expect(soft).not.toMatch(/under System|"Use graphics acceleration when available"/); // Chrome's and Edge's, not theirs
      expect(soft).toMatch(/graphics acceleration or hardware acceleration/);
      expect(soft).toMatch(/made for Chrome and Edge/);
    }
  });

  it('keeps every text short and plain', () => {
    for (const ua of [CHROME_WIN, EDGE_WIN, FIREFOX_WIN, CHROME_LINUX, FIREFOX_LINUX, CHROME_MAC, SAFARI]) for (const kind of ['integrated', 'software'] as const) {
      const t = deviceAdvice(kind, whereAmI(ua));
      expect(sentences(t)).toBeGreaterThanOrEqual(3);
      expect(sentences(t)).toBeLessThanOrEqual(4);
      expect(t).not.toMatch(/!|GPU|iGPU|dGPU|integrated|discrete g|driver/);
      expect(t).toMatch(/start it again|cable/);
    }
    expect(ADVICE_MORE).toBe('The README says more under "If the game runs slowly".');
  });

  it('says that the Quality is too much for such a device, where it is above Low', () => {
    // a document saved by the version before this one names Ultra, chosen or not, and it is kept: the notice in a battle names the chip only
    expect(qualityAdvice('integrated', 'ultra')).toBe('Quality is on Ultra now. Low is much faster on this graphics device.');
    expect(qualityAdvice('software', 'high')).toBe('Quality is on High now. Low is much faster on this graphics device.');
    expect(qualityAdvice('integrated', 'medium')).toMatch(/^Quality is on Medium now/);
    expect(qualityAdvice('integrated', 'low')).toBeNull();
    expect(qualityAdvice('software', 'low')).toBeNull();
    for (const q of ['low', 'medium', 'high', 'ultra'] as const) {
      expect(qualityAdvice('separate', q)).toBeNull();
      expect(qualityAdvice('unknown', q)).toBeNull();
    }
  });
});

describe('a battle that was saved and left', () => {
  const now = new Date(2026, 11, 27, 14, 30);
  const saved = { mission: 'Sporefall Arbor', mode: 'skirmish' as const, difficulty: 'warden' as const, wave: 12, waves: 15, embersKept: 6, embersTotal: 8, timeSec: 1085, savedAt: new Date(2026, 11, 27, 11, 54).toISOString() };

  it('is told in one line: what it is, how far it had got and when it was saved', () => {
    expect(savedFacts(saved, now)).toBe('Skirmish · Warden · wave 12 of 15 · 6 of 8 Embers · 18 min in · saved today, 11:54');
    expect(savedFacts({ ...saved, mode: 'campaign', wave: 0, timeSec: 12 }, now)).toBe('Campaign · Warden · before the first wave · 6 of 8 Embers · 1 min in · saved today, 11:54');
    expect(savedFacts({ ...saved, mode: 'expansion', waves: 0, savedAt: '' }, now)).toBe('Expansion · Warden · wave 12, endless · 6 of 8 Embers · 18 min in');
  });

  it('names the day by how long ago it was', () => {
    expect(whenSaved(new Date(2026, 11, 27, 0, 5).toISOString(), now)).toBe('today, 00:05');
    expect(whenSaved(new Date(2026, 11, 26, 21, 5).toISOString(), now)).toBe('yesterday, 21:05');
    expect(whenSaved(new Date(2026, 11, 20, 9, 16).toISOString(), now)).toBe('20 December, 09:16');
    expect(whenSaved(new Date(2025, 11, 31, 9, 16).toISOString(), now)).toBe('31 December 2025, 09:16');
    expect(whenSaved('never', now)).toBe('');
  });
});

describe('narration pace', () => {
  const p = (x: Partial<PaceInput>): ReturnType<typeof pace> => pace({ phase: 'read', expect: true, speaking: false, heard: false, missed: false, sinceAsk: 0, sincePhase: 0, sinceVoice: 1e6, chars: 100, last: false, ...x });
  it('holds the text for the voice, but not for long', () => {
    expect(p({ phase: 'wait', sinceAsk: 300 })).toBeNull();
    expect(p({ phase: 'wait', sinceAsk: 300, speaking: true })).toBe('type');
    expect(p({ phase: 'wait', sinceAsk: 7000 })).toBeNull();
    expect(p({ phase: 'wait', sinceAsk: 8100 })).toBe('mute');
    expect(p({ phase: 'wait', sinceAsk: 3100, missed: true })).toBe('mute');
    expect(p({ phase: 'wait', expect: false })).toBe('mute');
  });
  it('never moves on while someone speaks, and soon after they stop', () => {
    expect(p({ speaking: true, heard: true, sincePhase: 1e6, sinceAsk: 1e6 })).toBeNull();
    expect(p({ heard: true, sinceVoice: 200 })).toBeNull();
    expect(p({ heard: true, sinceVoice: 900 })).toBe('next');
    expect(p({ phase: 'type', heard: true })).toBe('finish');
  });
  it('gives a silent line time to be read', () => {
    expect(p({ expect: false, sincePhase: 2000 })).toBeNull();
    expect(p({ expect: false, sincePhase: 4000 })).toBe('next');
    expect(p({ sincePhase: 4000, sinceAsk: 5000 })).toBe('next');
    expect(p({ expect: false, sincePhase: 1e6, last: true })).toBeNull();
  });
});

const c = buildCampaign();
const mid = buildProfile(c);
const fresh = buildProfile(c, true);

describe('campaign progress', () => {
  it('opens only the first mission on a new profile', () => {
    expect(c.missions.map((_, i) => missionStatus(c, fresh, i)).filter((s) => s !== 'locked')).toEqual(['open']);
    expect(nextMissionOf(c, fresh)?.id).toBe('c1m1');
  });
  it('continues after the last win and stays on the finale once everything is done', () => {
    expect(nextMissionOf(c, mid)?.id).toBe('c3m1');
    expect(missionStatus(c, mid, 6)).toBe('open');
    expect(missionStatus(c, mid, 7)).toBe('locked');
    const all = { ...mid, completedMissions: c.missions.map((m) => m.id) };
    expect(nextMissionOf(c, all)?.id).toBe(c.missions[c.missions.length - 1].id);
    expect(nextMissionOf(undefined, mid)).toBeNull();
  });
  it('reports medals and biomes', () => {
    expect(bestMedal(mid, 'c1m1')).toBe('gold');
    expect(bestMedal(mid, 'c5m2')).toBe('none');
    expect(medalCounts(mid)).toEqual({ gold: 3, silver: 3, bronze: 1 });
    expect(missionBiome(c, c.missions[3])).toBe('glacier');
  });
});

describe('what a mission opens with', () => {
  const m = { ...c.missions[0], mutators: undefined };
  const base = { cores: m.map.coreCount, flux: m.startFlux };
  it('counts difficulty, research and mutators like the sim', () => {
    expect(openingOf(m, 'warden', [])).toEqual({ cores: Math.max(1, base.cores + DIFFICULTY.warden.coreDelta), flux: Math.round(base.flux * DIFFICULTY.warden.startFlux) });
    const plain = openingOf(m, 'warden', []);
    expect(openingOf(m, 'warden', ['hrt_ember_tithe', 'hrt_spare_ember'])).toEqual({ cores: plain.cores + 1, flux: plain.flux + 50 });
    expect(openingOf({ ...m, mutators: ['rich_veins'] }, 'warden', []).flux).toBe(plain.flux + 200);
  });
  it('agrees with the battle itself', () => {
    const tech = ['hrt_ember_tithe', 'hrt_spare_ember'];
    const mission = { ...m, map: SAMPLE_MAP_A, startFlux: 500, mutators: ['rich_veins'] };
    for (const difficulty of ['recruit', 'nightmare'] as const) {
      const { state } = createSim({
        map: mission.map, difficulty, startFlux: mission.startFlux, mutators: mission.mutators, tech, seed: 1,
        waveCount: 1, interWaveTime: 20, allowedTowers: ['sentry'], allowedAbilities: [],
      });
      expect(openingOf(mission, difficulty, tech)).toEqual({ cores: state.coreCounts.total, flux: state.flux });
    }
  });
});

describe('difficulty', () => {
  it('starts from the latest recorded mission, not from a vigil, until the player picks one', () => {
    const r = { ...Object.values(mid.best)[0] };
    const p = { ...fresh, best: {
      a: { ...r, missionId: 'c1m1', difficulty: 'nightmare' as const, date: '2026-12-01T00:00:00.000Z' },
      b: { ...r, missionId: 'c1m2', difficulty: 'recruit' as const, date: '2026-12-02T00:00:00.000Z' },
      v: { ...r, missionId: 'daily-2026-12-03', difficulty: 'veteran' as const, date: '2026-12-03T00:00:00.000Z' },
    } };
    expect(currentDifficulty({ ...fresh, best: {} })).toBe('warden');
    expect(currentDifficulty(p)).toBe('recruit');
    chooseDifficulty('veteran');
    expect(currentDifficulty(p)).toBe('veteran');
  });
});

describe('codex', () => {
  it('accepts both id styles', () => {
    const s = codexSet(['tower:sentry', 'enemy.husk']);
    expect(s.has('tower.sentry') && s.has('enemy.husk')).toBe(true);
    expect(CODEX.some((e) => e.id === 'tower.sentry')).toBe(true);
  });
});

describe('tech layout', () => {
  it('places every node below its prerequisites without overlaps', () => {
    for (const b of ['ordnance', 'engineering', 'hearth', 'command']) {
      const list = TECH.filter((t) => t.branch === b);
      const nodes = place(list);
      expect(nodes).toHaveLength(list.length);
      const row = new Map(nodes.map((n) => [n.t.id, n.row]));
      for (const n of nodes) for (const r of n.t.requires ?? []) expect(row.get(r)).toBeLessThan(n.row);
      expect(new Set(nodes.map((n) => `${n.row}:${n.x}`)).size).toBe(nodes.length);
    }
  });
  it('survives a dependency cycle', () => {
    const t = (id: string, requires: string[]) => ({ ...TECH[0], id, requires });
    expect(place([t('a', ['b']), t('b', ['a'])])).toHaveLength(2);
  });
});
