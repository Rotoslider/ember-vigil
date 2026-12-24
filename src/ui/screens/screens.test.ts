import { describe, expect, it } from 'vitest';
import { CODEX } from '../../content/codex';
import { TECH } from '../../data';
import { buildCampaign, buildProfile } from '../dev/mockData';
import { bestMedal, codexSet, medalCounts, missionBiome, missionStatus, nextMissionOf } from './parts/meta';
import { place } from './parts/techLayout';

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
