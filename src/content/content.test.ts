import { describe, expect, it } from 'vitest';
import { ABILITY_KINDS, BIOMES, ENEMY_KINDS, TOWER_KINDS, type DialogueLine, type MapDef } from '../core/types';
import { Rng } from '../core/util';
import { TAUNTS } from '../director';
import { ARCHETYPES } from '../mapgen/archetypes';
import {
  BARKS, BARK_SPEAKERS, BOSS_KINDS, BarkPicker, CANTOR_SPEAKS_FROM_INDEX, CHAPTERS, CODEX, CODEX_BY_ID,
  MISSION_SCRIPTS, MISSION_SCRIPTS_BY_ID, SITUATIONS, STARTING_CODEX, TIPS, missionFromScript, pickBark, pickTip,
  speakersFor, unlockedCodex, type BarkSituation,
} from './index';

const CUES = ['urgent', 'dry', 'warm', 'amused', 'grave', 'quiet', 'curious'];
const CONTRACTION = /\b\w+n't\b|\b(I|you|we|they|he|she|it|that|there|what|who|let)'(s|m|re|ve|ll|d)\b/i;

function checkLine(l: DialogueLine, where: string): void {
  expect(l.text.trim(), where).toBe(l.text);
  expect(l.text.length, where).toBeGreaterThan(2);
  expect(l.text.length, `${where}: too long to speak: ${l.text}`).toBeLessThanOrEqual(330);
  expect(l.text, where).not.toMatch(CONTRACTION);
  expect(l.text, where).not.toMatch(/[—–{}[\]]/);
  if (l.cue) expect(CUES, where).toContain(l.cue);
  if (l.speaker === 'cantor' && where !== 'c4m3.dialogue') expect(l.text, where).not.toMatch(/\b(I|me|my)\b/);
}

describe('campaign', () => {
  it('has 13 missions in 5 chapters of 3+3+3+3+1', () => {
    expect(CHAPTERS.map((c) => c.missions.length)).toEqual([3, 3, 3, 3, 1]);
    expect(CHAPTERS.map((c) => c.biome)).toEqual([...BIOMES]);
    expect(MISSION_SCRIPTS.map((m) => m.id)).toEqual(CHAPTERS.flatMap((c) => c.missions));
    MISSION_SCRIPTS.forEach((m, i) => {
      expect(m.index).toBe(i);
      expect(m.id).toMatch(new RegExp(`^c${m.chapter}m\\d$`));
    });
  });

  it('unlocks everything exactly once, by the finale', () => {
    const towers = ['sentry', 'scorch', ...MISSION_SCRIPTS.flatMap((m) => m.unlocks?.towers ?? [])];
    expect([...towers].sort()).toEqual([...TOWER_KINDS].sort());
    expect(MISSION_SCRIPTS.flatMap((m) => m.unlocks?.abilities ?? []).sort()).toEqual([...ABILITY_KINDS].sort());
    const introduced = MISSION_SCRIPTS.flatMap((m) => m.waveBrief.introduces);
    expect([...introduced].sort()).toEqual([...ENEMY_KINDS].sort());
    const last = MISSION_SCRIPTS[12];
    expect([...last.allowedTowers].sort()).toEqual([...TOWER_KINDS].sort());
    expect([...last.allowedAbilities].sort()).toEqual([...ABILITY_KINDS].sort());
    expect([...last.allowedEnemies].sort()).toEqual([...ENEMY_KINDS].sort());
    expect(MISSION_SCRIPTS[0].allowedTowers).toEqual(['sentry', 'scorch']);
    expect(MISSION_SCRIPTS[0].allowedEnemies).toEqual(['skitter', 'thrall']);
  });

  it('places bosses and director modes as designed', () => {
    const bosses = Object.fromEntries(
      MISSION_SCRIPTS.map((m) => [m.id, m.allowedEnemies.filter((k) => BOSS_KINDS.includes(k))]).filter(([, b]) => b.length),
    );
    expect(bosses).toEqual({ c2m3: ['cantor'], c3m3: ['seraph'], c4m3: ['cantor'], c5m1: ['cantor', 'seraph'] });
    for (const m of MISSION_SCRIPTS) {
      expect(m.directorMode).toBe(m.chapter === 1 ? 'script' : m.chapter === 5 ? 'unbound' : 'adaptive');
      expect(m.waveBrief.bossWaves.length > 0).toBe(m.id in bosses);
    }
  });

  it.each(MISSION_SCRIPTS.map((m) => [m.id, m] as const))('%s is complete and its triggers can fire', (id, m) => {
    expect(m.briefing.length).toBeGreaterThanOrEqual(4);
    expect(m.briefing.length).toBeLessThanOrEqual(7);
    expect(m.debriefWin.length).toBeGreaterThan(0);
    expect(m.debriefLoss.length).toBeGreaterThan(0);
    expect(m.dialogue.length).toBeGreaterThanOrEqual(5);
    expect(m.dialogue.length).toBeLessThanOrEqual(10);
    expect(m.startFlux).toBeGreaterThanOrEqual(400);
    expect(m.interWaveTime).toBeGreaterThanOrEqual(15);
    expect(m.insightReward).toBeGreaterThan(0);
    expect(ARCHETYPES).toContain(m.mapBrief.archetype);
    expect(m.mapBrief.entrances).toBeGreaterThanOrEqual(1);
    expect(m.mapBrief.exits).toBeGreaterThanOrEqual(1);
    const flies = m.allowedEnemies.some((k) => k === 'wisp' || k === 'manta' || k === 'seraph');
    if (flies) expect(m.mapBrief.airLanes).toBeGreaterThan(0);

    const waves = m.waveBrief.count;
    const seen = new Set<string>();
    const last = { waveStart: waves - 1, waveClear: waves - 2 }; // clearing the final wave is 'victory'
    for (const { trigger: t, lines } of m.dialogue) {
      const key = JSON.stringify(t);
      expect(seen.has(key), `duplicate trigger ${key}`).toBe(false);
      seen.add(key);
      expect(lines.length).toBeGreaterThan(0);
      lines.forEach((l) => checkLine(l, `${id}.dialogue`));
      if (t.on === 'waveStart' || t.on === 'waveClear') {
        expect(t.wave).toBeGreaterThanOrEqual(0);
        expect(t.wave, key).toBeLessThanOrEqual(last[t.on]);
      }
      if (t.on === 'firstSeen' || t.on === 'firstKill') expect(m.allowedEnemies, key).toContain(t.kind);
      if (t.on === 'towerBuilt') expect(m.allowedTowers, key).toContain(t.kind);
      if (t.on === 'bossSpawn') expect(m.waveBrief.bossWaves.length).toBeGreaterThan(0);
      if (t.on === 'coreLost' && t.remaining !== undefined) {
        expect(t.remaining).toBeGreaterThan(0);
        expect(t.remaining).toBeLessThan(m.mapBrief.cores);
      }
    }
    for (const w of m.waveBrief.bossWaves) expect(w).toBeLessThan(waves);
    let prev = 0;
    for (const e of m.envEvents ?? []) {
      expect(e.wave).toBeGreaterThan(prev);
      expect(e.wave).toBeLessThan(waves);
      expect(e.transition).toBeGreaterThan(0);
      prev = e.wave;
    }
    [...m.briefing, ...m.debriefWin, ...m.debriefLoss].forEach((l) => checkLine(l, `${id}.brief`));
  });

  it('keeps the Cantor silent until the end of chapter 1', () => {
    for (const m of MISSION_SCRIPTS.slice(0, CANTOR_SPEAKS_FROM_INDEX)) {
      const spoken = [...m.briefing, ...m.debriefWin, ...m.debriefLoss, ...m.dialogue.flatMap((b) => b.lines)]
        .filter((l) => l.speaker === 'cantor').map((l) => l.text);
      expect(spoken).toEqual(m.id === 'c1m3' ? ['Good evening, Warden.'] : []);
    }
  });

  it('missionFromScript drops the briefs and moves env onto the map', () => {
    const map: MapDef = {
      id: 'x', name: 'x', biome: 'verdant', width: 1, height: 1, cells: ['H'], entrances: [], exits: [],
      hearth: { x: 0, z: 0 }, coreCount: 10, env: { sky: 'night' },
    };
    const def = missionFromScript(MISSION_SCRIPTS_BY_ID.c1m1, map, []);
    expect(def.map.env?.sky).toBe('clear');
    expect(map.env?.sky).toBe('night');
    // a hand-drawn map keeps its own look, without leftovers of the script's
    expect(missionFromScript(MISSION_SCRIPTS_BY_ID.c4m1, map, [], true).map.env).toEqual({ sky: 'night' });
    for (const k of ['mapBrief', 'waveBrief', 'env', 'bosses']) expect(k in def).toBe(false);
  });
});

describe('codex', () => {
  it('covers every tower and enemy, with 2 to 4 paragraphs each', () => {
    for (const k of TOWER_KINDS) expect(CODEX_BY_ID[`tower.${k}`]?.tower).toBe(k);
    for (const k of ENEMY_KINDS) expect(CODEX_BY_ID[`enemy.${k}`]?.enemy).toBe(k);
    expect(new Set(CODEX.map((e) => e.id)).size).toBe(CODEX.length);
    for (const e of CODEX) {
      expect(e.body.length, e.id).toBeGreaterThanOrEqual(2);
      expect(e.body.length, e.id).toBeLessThanOrEqual(4);
      for (const p of [...e.body, e.title, e.subtitle, e.author]) {
        expect(p, e.id).not.toMatch(CONTRACTION);
        expect(p, e.id).not.toMatch(/—/);
      }
    }
  });

  it('is granted completely and exactly once over a new game and the campaign', () => {
    const granted = [...STARTING_CODEX, ...MISSION_SCRIPTS.flatMap((m) => m.unlocks?.codex ?? [])];
    expect([...granted].sort()).toEqual(CODEX.map((e) => e.id).sort());
    expect(unlockedCodex(STARTING_CODEX, 'lore')).toHaveLength(3);
  });
});

describe('barks', () => {
  const situations = Object.keys(BARKS) as BarkSituation[];

  it('has 6 to 12 distinct, speakable lines in every pool', () => {
    expect(situations).toHaveLength(Object.keys(SITUATIONS).length + ENEMY_KINDS.length + TOWER_KINDS.length);
    const all = new Set<string>();
    for (const s of situations) {
      expect(speakersFor(s).length, s).toBeGreaterThan(0);
      for (const who of speakersFor(s)) {
        const pool = BARKS[s][who] ?? [];
        expect(pool.length, `${s}:${who}`).toBeGreaterThanOrEqual(6);
        expect(pool.length, `${s}:${who}`).toBeLessThanOrEqual(12);
        for (const l of pool) {
          checkLine(l, `${s}:${who}`);
          expect(l.text.length, l.text).toBeLessThanOrEqual(150);
          expect(all.has(l.text), `duplicate: ${l.text}`).toBe(false);
          all.add(l.text);
        }
      }
    }
  });

  it('keeps "I" out of the stock taunts too: the Chorus says it once, in c4m3', () => {
    for (const text of Object.values(TAUNTS).flat()) expect(text).not.toMatch(/\b(I|me|my)\b/);
  });

  it('does not repeat recent lines, and says nothing when there is no pool', () => {
    const picker = new BarkPicker();
    const rng = new Rng(7);
    let recent: string[] = [];
    for (let i = 0; i < 200; i++) {
      const text = picker.pick('waveClear', 'vesta', rng)!.text;
      expect(recent).not.toContain(text);
      recent = [...recent, text].slice(-4);
    }
    expect(picker.pick('stratagem', 'rook', rng)).toBeNull();
    expect(pickBark('enemySeen.brood', null, rng)?.speaker).toBe('vesta');
    for (let i = 0; i < 50; i++) expect(picker.pick('waveClear', null, rng, ['cantor'])?.speaker).not.toBe('cantor');
    expect(picker.pick('stratagem', null, rng, ['cantor'])).toBeNull();
    expect(picker.pick('waveClear', 'vesta', { next: () => 0.9999999 })).not.toBeNull();
    expect(BARK_SPEAKERS).toHaveLength(4);
  });
});

describe('tips', () => {
  it('has about forty, all different', () => {
    expect(TIPS.length).toBeGreaterThanOrEqual(38);
    expect(new Set(TIPS.map((t) => t.text)).size).toBe(TIPS.length);
    const rng = new Rng(1);
    let prev = pickTip(rng).text;
    for (let i = 0; i < 100; i++) {
      const next = pickTip(rng, prev).text;
      expect(next).not.toBe(prev);
      prev = next;
    }
  });
});
