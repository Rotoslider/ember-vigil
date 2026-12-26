import { describe, expect, it } from 'vitest';
import { CODEX } from '../../content/codex';
import { DIFFICULTY, TECH } from '../../data';
import { SAMPLE_MAP_A } from '../../dev/sampleMaps';
import { createSim } from '../../sim';
import { buildCampaign, buildProfile } from '../dev/mockData';
import { bestMedal, chooseDifficulty, codexSet, currentDifficulty, medalCounts, missionBiome, missionStatus, nextMissionOf, openingOf } from './parts/meta';
import { place } from './parts/techLayout';

import { deviceAdvice, deviceLine, isWindows } from './parts/graphics';
import { pace } from './parts/narration';
import type { PaceInput } from './parts/narration';

describe('the graphics device in Settings', () => {
  it('is shown by name, with the drawing interface where it is known', () => {
    expect(deviceLine({ name: 'Intel UHD Graphics 770', api: 'Direct3D 11', kind: 'integrated' })).toBe('Intel UHD Graphics 770 · Direct3D 11');
    expect(deviceLine({ name: 'NVIDIA GeForce GTX 980 or similar', api: '', kind: 'separate' })).toBe('NVIDIA GeForce GTX 980 or similar');
    expect(deviceLine({ name: '', api: '', kind: 'unknown' })).toBe('Not named by the browser');
    expect(deviceLine(null)).toBe('Not known yet');
  });
  it('says what a slow kind means and what to do, in two or three sentences, and nothing for the others', () => {
    const sentences = (t: string | null): number => (t ?? '').split(/(?<=[.])\s+/).filter(Boolean).length;
    expect(deviceAdvice('separate', true)).toBeNull();
    expect(deviceAdvice('unknown', true)).toBeNull();
    const win = deviceAdvice('integrated', true), other = deviceAdvice('integrated', false), soft = deviceAdvice('software', true);
    expect(win).toMatch(/built into the processor/);
    expect(win).toMatch(/System, Display, Graphics/);
    expect(win).toMatch(/High performance/);
    expect(win).toMatch(/start it again/);
    expect(other).toMatch(/built into the processor/);
    expect(other).not.toMatch(/Windows|High performance/);
    expect(soft).toMatch(/without a graphics card/);
    expect(soft).toMatch(/"Use graphics acceleration when available"/);
    expect(deviceAdvice('software', false)).toBe(soft);
    for (const t of [win, other, soft]) {
      expect(sentences(t)).toBeGreaterThanOrEqual(2);
      expect(sentences(t)).toBeLessThanOrEqual(3);
      expect(t).not.toMatch(/!/);
    }
  });
  it('knows Windows by the user agent', () => {
    expect(isWindows('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe(true);
    expect(isWindows('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe(false);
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
