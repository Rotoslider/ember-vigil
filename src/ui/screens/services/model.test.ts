import { describe, expect, it } from 'vitest';
import { hostReach } from '../../../../server/net';
import type { AiStatus, ServicesConfig, ServiceSettings } from '../../../core/ai';
import { createMockServices } from '../../dev/mockServices';
import { TypedKeys, aheadOf, builtinHearingLine, changeOf, draftOf, draftOne, forgets, isAddress, isDirty, keyPageOf, keyState, lackOf, lampOf, mayAsk, nameOf, originOf, pick, presetOf, sentLine, slotOf, usageLine, whereIs, whereOf, whereSummary } from './model';

const load = async (variant: string): Promise<ServicesConfig> => {
  const r = await createMockServices(variant, () => undefined).read();
  if (!r?.ok) throw new Error('no config');
  return r.config;
};

describe('what is saved', () => {
  it('nothing, while nothing was changed', async () => {
    for (const v of ['default', 'unset', 'online']) {
      const c = await load(v);
      for (const s of ['llm', 'tts', 'stt'] as const) expect(changeOf(s, c, draftOf(s, c)), `${v} ${s}`).toEqual({});
    }
  });
  it('only what differs, and the key only when it was typed or removed', async () => {
    const c = await load('online');
    const d = draftOf('llm', c);
    expect(changeOf('llm', c, { ...d, model: 'other' })).toEqual({ model: 'other' });
    const keys = new TypedKeys();
    const typed = keys.set(slotOf('llm', d.provider), ' "abc" ');
    expect(changeOf('llm', c, { ...d, typed }, undefined, keys)).toEqual({ key: 'abc' });
    expect(changeOf('llm', c, { ...d, typed })).toEqual({ key: '' }); // different from what is saved, but only a request gets the text
    expect(changeOf('llm', c, { ...d, dropKey: true })).toEqual({ key: null });
    const home = presetOf(c, 'llm', 'lmstudio')!;
    expect(changeOf('llm', c, { ...d, ...pick(home, c.llm) })).toEqual({ provider: 'lmstudio' });
    expect(changeOf('llm', c, { ...d, ...pick(home, c.llm), address: '192.168.1.9:1234' })).toEqual({ provider: 'lmstudio', address: '192.168.1.9:1234' });
    expect(changeOf('llm', c, { ...d, ...pick(presetOf(c, 'llm', 'off')!, c.llm) })).toEqual({ provider: 'off' });
  });
  it('a character of its own: added whole, changed in part, taken back with null', async () => {
    const c = await load('online');
    const d = draftOf('llm', c);
    const own = pick(presetOf(c, 'llm', 'custom')!, null);
    expect(changeOf('llm', c, { ...d, roles: { ...d.roles, director: { ...own, address: 'box:1' } } })).toEqual({ roles: { director: { provider: 'custom', address: 'box:1', model: '' } } });
    expect(changeOf('llm', c, { ...d, roles: { ...d.roles, atlas: { ...d.roles.atlas!, model: 'x' } } })).toEqual({ roles: { atlas: { model: 'x' } } });
    expect(changeOf('llm', c, { ...d, roles: { ...d.roles, atlas: null } })).toEqual({ roles: { atlas: null } });
  });
  it('sends the voices that were found along with a new provider, but never by themselves', async () => {
    const c = await load('unset');
    const d = draftOf('tts', c);
    const found = { vesta: 'a', rook: 'b', atlas: 'c', cantor: 'd', system: 'e' };
    expect(changeOf('tts', c, d, found)).toEqual({});
    const mine = { ...d, ...pick(presetOf(c, 'tts', 'custom')!, c.tts), address: 'localhost:1', cast: { rook: 'z' } };
    expect(changeOf('tts', c, mine, found).cast).toEqual({ ...found, rook: 'z' });
    expect(isDirty('tts', c, mine)).toBe(true);
  });
});

describe('the key', () => {
  it('counts only for the address it was entered for', async () => {
    const c = await load('online');
    const p = presetOf(c, 'llm', 'custom')!;
    const saved: ServiceSettings = { provider: 'custom', label: 'x', where: 'internet', address: 'https://a.example/v1', model: '', keySet: true };
    const d = { ...draftOne(saved), address: 'https://a.example/other' };
    expect(keyState(p, d, saved)).toBe('saved');
    expect(keyState(p, { ...d, address: 'https://b.example/v1' }, saved)).toBe('optional');
    expect(keyState(p, { ...d, dropKey: true }, saved)).toBe('optional');
    expect(keyState(presetOf(c, 'llm', 'openai')!, pick(presetOf(c, 'llm', 'openai')!, saved), saved)).toBe('missing');
    expect(keyState(p, d, null, { draft: d, saved })).toBe('shared');
  });
});

describe('typed keys', () => {
  it('stay with their provider, and are gone when they are forgotten', () => {
    const keys = new TypedKeys();
    const first = keys.set('llm//custom', 'aaaa');
    expect(keys.set('llm//custom', 'bbbb')).not.toBe(first); // the lists are asked for again
    keys.set('tts//custom', 'cccc');
    expect([keys.get('llm//custom'), keys.get('llm//openai'), keys.get('tts//custom')]).toEqual(['bbbb', '', 'cccc']);
    keys.forget('llm/');
    expect([keys.get('llm//custom'), keys.get('tts//custom')]).toEqual(['', 'cccc']);
    keys.forget();
    expect(JSON.stringify([...(keys as unknown as { held: Map<string, string> }).held])).toBe('[]');
    expect(keys.set('llm//custom', '   ')).toBe(0);
  });
  it('do not go to an address nobody has confirmed, only to a fixed one', async () => {
    const c = await load('unset');
    const custom = presetOf(c, 'llm', 'custom')!;
    const openai = presetOf(c, 'llm', 'openai')!;
    const d = { ...pick(custom, null), address: '127.0.0.1:81', typed: 1 };
    expect(mayAsk(custom, d, 'typed')).toBe(false);
    expect(mayAsk(custom, { ...d, agreed: originOf(d.address) }, 'typed')).toBe(true);
    expect(mayAsk(custom, { ...d, agreed: originOf('127.0.0.1:82') }, 'typed')).toBe(false);
    expect(mayAsk(custom, { ...d, typed: 0 }, 'optional')).toBe(true);
    expect(mayAsk(custom, { ...d, typed: 0, typing: true }, 'optional')).toBe(false);
    expect(mayAsk(openai, { ...pick(openai, null), typed: 1 }, 'typed')).toBe(true);
    // A character that borrows the main model's typed key.
    expect(mayAsk(custom, { ...d, typed: 0 }, 'shared', { preset: custom, draft: d })).toBe(false);
  });
  it('an address elsewhere costs the saved key, and the screen knows', () => {
    const saved: ServiceSettings = { provider: 'custom', label: 'x', where: 'internet', address: 'https://a.example/v1', model: '', keySet: true };
    const d = draftOne(saved);
    expect([forgets(d, saved), forgets({ ...d, address: 'https://a.example/other' }, saved), forgets({ ...d, address: 'https://b.example' }, saved), forgets({ ...d, provider: 'openai' }, saved), forgets({ ...d, address: '' }, saved)]).toEqual([false, false, true, true, false]);
  });
});

describe('what is missing before a save', () => {
  it('is named, for the service and for a character with a model of its own', async () => {
    const c = await load('unset');
    const lack = (service: 'llm' | 'tts' | 'stt', id: string, x = {}, has = {}): string | undefined => lackOf(service, c, { ...draftOf(service, c), ...pick(presetOf(c, service, id)!, null), ...x }, has)?.text;
    expect(lack('llm', 'off')).toBeUndefined();
    expect(lack('llm', 'lmstudio')).toBeUndefined();
    expect(lack('llm', 'openrouter')).toBe('OpenRouter needs a key.');
    expect(lack('llm', 'openai', { typed: 1 })).toBe('Pick a model from the list.');
    expect(lack('llm', 'openai', { typed: 1, model: 'gpt-6-luna' })).toBeUndefined();
    expect(lack('tts', 'elevenlabs', { typed: 1, model: '' })).toBeUndefined(); // it has a usual one
    expect(lack('tts', 'custom')).toBe('Enter the address of the server.');
    expect(lack('tts', 'custom', { address: 'my computer' })).toMatch(/not an address/);
    const key = ['q7Zk29LmXw4Tb81', 'RnVd06YcHs35JpGfA'].join(''); // made up for the tests; written in parts so that secret scanners do not take it for a real key
    expect(lack('llm', 'custom', { address: 'box:1', model: key })).toMatch(/looks like a key/);
    expect(lack('llm', 'custom', { address: 'box:1', model: key, listed: true })).toBeUndefined();
    expect(lack('llm', 'custom', { address: key })).toMatch(/looks like a key/);
    expect(lack('tts', 'browser', {}, { voices: 0 })).toBe('This browser has no voices.');
    expect(lack('tts', 'browser', {}, { voices: 2 })).toBeUndefined();
    expect(lack('stt', 'browser', {}, { hearing: false })).toMatch(/cannot understand speech/);
    expect(lack('llm', 'lmstudio', { roles: { ...draftOf('llm', c).roles, atlas: pick(presetOf(c, 'llm', 'openai')!, null) } })).toBe('ATLAS: OpenAI needs a key.');
  });
});

describe('lines prepared ahead', () => {
  it('follow the address until the player decides, and are saved as the switch shows them', async () => {
    const c = await load('unset'); // on, as for programs at home
    const d = { ...draftOf('tts', c), ...pick(presetOf(c, 'tts', 'custom')!, null), address: 'https://voices.example/v1' };
    expect([aheadOf(c, d), changeOf('tts', c, d).prepareAhead]).toEqual([false, false]);
    expect(aheadOf(c, { ...d, address: '192.168.1.9:8880' })).toBe(true);
    expect(changeOf('tts', c, { ...d, prepareAhead: true })).not.toHaveProperty('prepareAhead');
    const kokoro = await load('default');
    expect(isDirty('tts', kokoro, draftOf('tts', kokoro))).toBe(false);
  });
});

describe('where it goes', () => {
  it('agrees with the server about every kind of address', () => {
    for (const a of ['localhost', '127.0.0.1', '127.9.9.9', '[::1]', 'x.localhost', '10.1.2.3', '192.168.1.20', '172.16.0.1', '172.32.0.1', '169.254.1.1', '100.64.0.1', '8.8.8.8', '[fd00::1]', '[fe80::1]', '[2001:db8::1]', 'nas', 'box.local', 'box.home.arpa', 'api.example.com']) {
      expect(whereIs(`http://${a}:1234/v1`), a).toBe(hostReach(a));
      expect(whereIs(`${a}:1234`), a).toBe(hostReach(a));
    }
  });
  it('names who gets what', async () => {
    const c = await load('unset');
    const line = (service: 'llm' | 'tts' | 'stt', id: string, x = {}): string => { const p = presetOf(c, service, id)!; return sentLine(service, p, { ...pick(p, null), ...x }); };
    expect(line('llm', 'lmstudio')).toMatch(/^Stays on this computer/);
    expect(line('llm', 'lmstudio', { address: '192.168.1.20:1234' })).toMatch(/your own network and goes to 192\.168\.1\.20:1234/);
    expect(line('llm', 'openai')).toMatch(/over the internet to OpenAI/);
    expect(line('llm', 'ollama', { model: 'big:cloud' })).toMatch(/over the internet to Ollama/);
    expect(line('stt', 'custom', { address: 'https://ears.example/v1' })).toMatch(/to ears\.example/);
    const off = presetOf(c, 'llm', 'off')!;
    expect(whereOf(off, pick(off, null))).toBeNull();
  });
  it('says nothing about half an address', async () => {
    const p = presetOf(await load('unset'), 'tts', 'custom')!;
    for (const address of ['', ' ', 'my computer', '127.0.0.1:89210', 'http//127.0.0.1:8921', 'http:/box', 'ftp://box']) {
      expect(isAddress(address), address).toBe(false);
      expect(sentLine('tts', p, { ...pick(p, null), address }), address).toBe('Enter an address to see where it goes.');
      expect(nameOf(p, { address })).toBe('this server');
    }
    for (const address of ['nas', 'box:1234', '192.168.1.20:1234', 'https://example.com/v1', 'http://[::1]:80']) expect(isAddress(address), address).toBe(true);
    expect(nameOf(p, { address: 'http://127.0.0.1:8921/v1' })).toBe('127.0.0.1:8921');
  });
  it('links only to safe pages', async () => {
    const p = presetOf(await load('unset'), 'llm', 'openai')!;
    expect(keyPageOf(p)).toBe(p.keyPage);
    for (const keyPage of ['javascript:alert(1)', 'http://platform.example/keys', undefined]) expect(keyPageOf({ ...p, keyPage })).toBeNull();
  });
  it('says whose servers hear a browser', () => {
    expect(builtinHearingLine('Mozilla/5.0 Chrome/150 Safari/537', false)).toContain("Google's servers");
    expect(builtinHearingLine('Mozilla/5.0 Chrome/150 Safari/537 Edg/150', false)).toContain("Microsoft's servers");
    expect(builtinHearingLine('Mozilla/5.0 Firefox/162', true)).toContain('Nothing you say is sent');
  });
});

describe('the rest of the interface', () => {
  const s = (where: 'computer' | 'network' | 'internet' | 'browser' | null, label: string, state?: 'down') => ({ provider: 'x', label, where, state: state ?? (where ? 'ready' as const : 'off' as const) });
  const ai = (services: AiStatus['services']): AiStatus => ({ server: true, llm: false, tts: false, stt: false, services });
  it('follows the real setup', () => {
    expect(whereSummary(ai({ llm: s(null, 'Off'), tts: s(null, 'Off'), stt: s(null, 'Off') }))).toMatch(/^Nothing is set up/);
    expect(whereSummary(ai({ llm: s('network', 'LM Studio'), tts: s('network', 'Kokoro'), stt: s('browser', 'b') }))).toBe('The language model and the voices run on your own network. The hearing runs in your browser.');
    expect(whereSummary(ai({ llm: { ...s(null, 'Off'), roles: { atlas: { provider: 'openai', label: 'OpenAI', where: 'internet' } } }, tts: s(null, 'Off'), stt: s(null, 'Off') }))).toBe('The model of some characters runs online at OpenAI.');
  });
  it('a service that was never chosen is no fault', () => {
    const a = ai({ llm: s(null, 'Off'), tts: s('internet', 'ElevenLabs', 'down'), stt: s('browser', 'Yours') });
    expect(lampOf(a, 'llm')).toEqual({ state: 'off', text: 'Not set up' });
    expect(lampOf(a, 'tts')).toEqual({ state: 'down', text: 'ElevenLabs: not answering' });
    expect(lampOf({ server: false, llm: false, tts: false, stt: false }, 'llm').text).toBe('No game server');
  });
  it('counts in plain words', () => {
    const u = { calls: 1, failures: 0, tokensIn: 1234, tokensOut: 5, characters: 0, seconds: 2.4 };
    expect(usageLine('llm', u)).toBe('1 request, 1,234 tokens sent, 5 received');
    expect(usageLine('stt', { ...u, calls: 2, failures: 1 })).toBe('2 recordings, 1 failed, 2 seconds');
    expect(usageLine('tts', { ...u, calls: 0 })).toBe('nothing');
  });
});
