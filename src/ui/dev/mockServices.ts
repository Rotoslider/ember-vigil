/**
 * A stand-in for the AI services desk: every provider answers after a moment, nothing leaves the page. Variants (?state=…):
 *   default: everything at home · unset: a fresh clone · online: paid providers with keys · locked: fixed by the environment
 *   refused: every test fails · elsewhere: opened from another computer · old: no such endpoints
 */
import type { AiStatus, ServicePreset, ServicesConfig, ServiceSettings, ServiceStatus, ServiceTestResult, UsageCount } from '../../core/ai';
import type { Speaker } from '../../core/types';
import type { ServicesDesk } from '../../core/ui';
import { PRESETS } from '../../../server/presets';

const presets: ServicePreset[] = Object.values(PRESETS).flat().filter((p) => !p.rare).map(({ id, service, kind, group, label, description, note, address, addressEditable, key, keyPage, model, defaultModel }) => ({ id, service, kind, group, label, description, note, address, addressEditable, key, keyPage, model, defaultModel }));
const none = { vesta: '', rook: '', atlas: '', cantor: '', system: '' };
const of = (service: string, id: string, extra: Partial<ServiceSettings> = {}): ServiceSettings => {
  const p = presets.find((x) => x.service === service && x.id === id)!;
  return { provider: id, label: p.label, where: p.kind === 'off' ? null : p.kind === 'browser' ? 'browser' : p.group === 'online' ? 'internet' : 'computer', address: p.address, model: p.defaultModel ?? '', keySet: false, ...extra };
};
const used = (x: Partial<UsageCount>): UsageCount => ({ calls: 0, failures: 0, tokensIn: 0, tokensOut: 0, characters: 0, seconds: 0, ...x });

function initial(variant: string): ServicesConfig {
  const online = variant === 'online' || variant === 'refused';
  const unset = variant === 'unset' || variant === 'fresh';
  const key = { keySet: true, keyEnd: '4f2a' };
  return {
    llm: {
      ...(unset ? of('llm', 'off') : online ? of('llm', 'openrouter', { ...key, model: 'vendor/quick-mini' }) : of('llm', 'lmstudio', { address: 'http://192.168.1.20:1234/v1', where: 'network' })),
      roles: { advisor: null, director: null, memory: null, atlas: online ? of('llm', 'anthropic', { ...key, model: 'claude-large' }) : null },
    },
    tts: { ...(unset ? of('tts', 'off') : online ? of('tts', 'elevenlabs', key) : of('tts', 'kokoro')), cast: online ? PRESETS.tts.find((p) => p.id === 'elevenlabs')!.cast! : unset ? none : PRESETS.tts.find((p) => p.id === 'kokoro')!.cast!, prepareAhead: !online },
    stt: unset ? of('stt', 'off') : online ? of('stt', 'groq', key) : of('stt', 'browser'),
    presets,
    locked: variant === 'locked' ? [{ field: 'llm.provider', env: 'EV_LLM_URL' }, { field: 'llm.address', env: 'EV_LLM_URL' }] : [],
    usage: unset ? { run: { llm: {}, tts: {}, stt: {} }, total: { llm: {}, tts: {}, stt: {} } } : {
      run: { llm: { x: used({ calls: 42, tokensIn: 61240, tokensOut: 5310, failures: 1 }) }, tts: { x: used({ calls: 63, characters: 5120 }) }, stt: { x: used({ calls: 3, seconds: 14 }) } },
      total: { llm: { x: used({ calls: 918, tokensIn: 1304220, tokensOut: 102800, failures: 7 }) }, tts: { x: used({ calls: 1240, characters: 99140 }) }, stt: { x: used({ calls: 37, seconds: 190 }) } },
    },
  };
}

const status = (s: ServiceSettings): ServiceStatus => ({ provider: s.provider, label: s.label, where: s.where, state: s.where ? 'ready' : 'off' });
export function mockAi(variant: string): AiStatus {
  const c = initial(variant);
  const on = c.llm.where !== null;
  return { server: true, llm: on, tts: on, stt: on, ...(on ? { model: c.llm.model || 'vendor/medium', voices: ['a', 'b'] } : {}), services: { llm: status(c.llm), tts: status(c.tts), stt: status(c.stt) } };
}

export function createMockServices(variant: string, onSaved: (c: ServicesConfig) => void): ServicesDesk {
  let config = initial(variant);
  const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const refused = { ok: false as const, code: 'key' as const, message: 'OpenRouter refused the key. Check that the whole key was copied and that it has not been withdrawn.', detail: '401 No auth credentials found', ms: 240 };
  const good = (message: string, ms: number): { ok: true; message: string; ms: number } => ({ ok: true, message, ms });
  const voices = [['bf_emma', 'Emma', 'female, British'], ['am_michael', 'Michael', 'male, American'], ['bm_george', 'George', 'male, British'], ['af_nicole', 'Nicole', 'female, whispering'], ['af_sarah', 'Sarah', 'female, American'],
    ...Object.entries(PRESETS.tts.find((p) => p.id === 'elevenlabs')!.cast!).map(([who, id]) => [id, `Voice for ${who}`, 'stock voice'])].map(([id, label, note]) => ({ id, label, note }));
  const test = async (service: 'llm' | 'tts' | 'stt'): Promise<ServiceTestResult> => {
    await wait(700);
    if (variant === 'refused') return refused;
    if (service === 'llm') return { ...good('LM Studio answered in 1.4 seconds.', 1400), reply: 'Good evening, Warden. The lamps are lit and I am listening.', model: 'vendor/medium' };
    if (service === 'tts') return good('Kokoro spoke in 0.6 seconds.', 600);
    return { ...good('Your browser understood you.', 420), transcript: 'Build a mortar by the north gate.' };
  };
  const builtin = [{ id: 'a', label: 'Hazel (en-GB)', online: false }, { id: 'b', label: 'David (en-US)', online: false }, { id: 'c', label: 'Sonia Online (en-GB)', online: true }];
  return {
    async read() {
      await wait(150);
      if (variant === 'elsewhere') return { ok: false, code: 'not-here', message: 'The AI services can only be changed on the computer that runs the game, at http://127.0.0.1:8787.' };
      if (variant === 'old') return { ok: false, message: 'no such endpoint' };
      return variant === 'offline' ? null : { ok: true, config };
    },
    async save(change) {
      await wait(500);
      if (variant === 'refused') return { ok: false, message: 'A key is only sent over a secure connection.', code: 'https', field: 'llm.key' };
      const next = structuredClone(config);
      for (const s of ['llm', 'tts', 'stt'] as const) {
        const c = change[s];
        if (!c) continue;
        Object.assign(next[s], c.provider ? of(s, c.provider) : {}, c.address !== undefined ? { address: c.address, ...(next[s].provider === 'custom' || c.provider === 'custom' ? { label: c.address.replace(/^https?:\/\/|\/.*$/g, '') } : {}) } : {}, c.model !== undefined ? { model: c.model } : {}, c.key ? { keySet: true, keyEnd: c.key.slice(-4) } : c.key === null ? { keySet: false, keyEnd: undefined } : {});
      }
      if (change.tts?.cast) Object.assign(next.tts.cast, change.tts.cast);
      if (typeof change.tts?.prepareAhead === 'boolean') next.tts.prepareAhead = change.tts.prepareAhead;
      for (const [r, c] of Object.entries(change.llm?.roles ?? {})) next.llm.roles[r as 'atlas'] = c && { ...of('llm', c.provider ?? 'off'), ...(c.model ? { model: c.model } : {}) };
      config = next;
      onSaved(config);
      return { ok: true, config };
    },
    test: (what) => test(what.service),
    async sample() { return test('tts'); },
    async models() {
      await wait(500);
      return variant === 'refused' ? { ...refused, models: [] } : { ...good('3 models.', 300), models: ['vendor/quick-mini', 'vendor/large', 'vendor/medium'].map((id) => ({ id, label: id })), suggested: 'vendor/quick-mini' };
    },
    async voices() {
      await wait(500);
      return variant === 'refused' ? { ...refused, voices: [], cast: config.tts.cast } : { ...good(`${voices.length} voices.`, 300), voices, cast: config.tts.provider === 'elevenlabs' ? config.tts.cast : PRESETS.tts.find((p) => p.id === 'kokoro')!.cast! };
    },
    play: () => wait(2200),
    silence: () => undefined,
    builtinVoices: () => Promise.resolve({ voices: builtin, cast: { vesta: 'a', rook: 'b', atlas: 'a', cantor: 'b', system: 'a' } as Record<Speaker, string> }),
    sayBuiltin: () => Promise.resolve(good('Your browser is speaking.', 120)),
    builtinHearing: () => Promise.resolve({ available: true, staysHere: false }),
    hear({ onListening }) {
      setTimeout(() => onListening?.(), 200);
      return { stop: () => test('stt') };
    },
  };
}
