import { describe, expect, it } from 'vitest';
import { extractJson } from '../src/ai/client';
import { mergeConfig } from './config';
import { cacheControl, resolveStatic } from './static';
import { engineText, fileToKey, keyToFile, stripReasoning, ttsCacheKey } from './text';

describe('store filenames', () => {
  it('round-trips any key and never leaves the directory', () => {
    for (const key of ['profile', 'maps/atlas-01', '../../etc/passwd', '..', 'C:\\x', 'nemesis.v2', 'Ünïcode 星', '%2e%2e', 'a\0b']) {
      const file = keyToFile(key);
      expect(file).toMatch(/^[a-z0-9_%A-F-]+\.json$/);
      expect(fileToKey(file!)).toBe(key);
    }
  });
  it('keeps keys apart that differ only in case', () => {
    expect(keyToFile('Map')!.toLowerCase()).not.toBe(keyToFile('map')!.toLowerCase());
  });
  it('refuses empty and oversized keys, and ignores foreign files', () => {
    expect(keyToFile('')).toBeNull();
    expect(keyToFile('x'.repeat(201))).toBeNull();
    expect(fileToKey('profile.json.1234.tmp')).toBeNull();
    expect(fileToKey('Not Ours.json')).toBeNull();
  });
});

describe('tts text', () => {
  it('has a distinct cache key per engine, voice and text', () => {
    const keys = [ttsCacheKey('plain', 'a', 'x'), ttsCacheKey('expressive', 'a', 'x'), ttsCacheKey('plain', 'b', 'x'), ttsCacheKey('plain', 'a', 'y')];
    expect(new Set(keys).size).toBe(4);
    expect(keys[0]).toMatch(/^[0-9a-f]{40}$/);
    expect(ttsCacheKey('plain', 'a', 'x')).toBe(keys[0]);
  });
  it('gives cues to the expressive engine only', () => {
    expect(engineText('expressive', ' Hold  the line. ', '[urgent]')).toBe('[urgent] Hold the line.');
    expect(engineText('expressive', 'Hold.', 'very calm and slow')).toBe('[very calm and] Hold.');
    expect(engineText('expressive', '[amused] Hold.', 'urgent')).toBe('[amused] Hold.');
    expect(engineText('plain', '[amused] Hold [pause] , now.', 'urgent')).toBe('Hold, now.');
  });
});

describe('stripReasoning', () => {
  it('removes closed, headless and unfinished blocks', () => {
    expect(stripReasoning('<think>hmm</think>\nYes.')).toBe('Yes.');
    expect(stripReasoning('hmm\n</think>Yes.')).toBe('Yes.');
    expect(stripReasoning('<think>hmm')).toBe('');
    expect(stripReasoning('Yes.')).toBe('Yes.');
  });
});

describe('extractJson', () => {
  it('finds the object in fences and prose', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! {"a":{"b":"} \\" {"}} Hope it helps {x}')).toEqual({ a: { b: '} " {' } });
    expect(extractJson('Use {placeholders} like so: {"a":1}')).toEqual({ a: 1 });
    expect(extractJson('<think>{"a":0}</think>{"a":1}')).toEqual({ a: 1 });
  });
  it('repairs common slips without touching strings', () => {
    expect(extractJson('{"a":[1,2,],// note\n"b":"x,}//",}')).toEqual({ a: [1, 2], b: 'x,}//' });
    expect(extractJson('{"a":"line\nbreak"}')).toEqual({ a: 'line\nbreak' });
  });
  it('gives up rather than returning a fragment', () => {
    expect(extractJson('{"waves":[{"kind":"drone"}')).toBeUndefined();
    expect(extractJson('{"waves": oops {"kind":"drone"}}')).toBeUndefined();
    expect(extractJson('no json')).toBeUndefined();
  });
});

describe('static files', () => {
  it('confines paths to the root', () => {
    expect(resolveStatic('/srv/dist', '/models/a.glb')).toBe('/srv/dist/models/a.glb');
    for (const p of ['/../secret', '/%2e%2e/secret', '/..%2fdist-old/x', '/%', '/a%00b']) expect(resolveStatic('/srv/dist', p)).toBeNull();
  });
  it('marks only hashed bundles immutable', () => {
    expect(cacheControl('/assets/index-Ab3_x9Zq.js')).toContain('immutable');
    expect(cacheControl('/models/tower.glb')).toBe('no-cache');
  });
});

it('mergeConfig overlays deeply and ignores wrong types', () => {
  expect(mergeConfig({ a: { b: 1, c: 'x' }, d: 2 }, { a: { b: 5, c: 7 }, d: 'no' })).toEqual({ a: { b: 5, c: 'x' }, d: 2 });
});
