/** The browser's own speech behind the usual paths: VoiceDirector, push-to-talk, status. Voices and recognition are stand-ins. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AiClient, AiStatus } from '../../core/ai';
import { VoiceDirector, builtinEar, builtinSpeech, castBuiltin, utterances, withBuiltinSpeech } from '../../ai/voice';
import type { Subtitle } from '../../ai/voice';

const V = (name: string, lang = 'en-US', localService = true): SpeechSynthesisVoice => ({ name, lang, localService, voiceURI: name, default: false });
const said: { text: string; voice: string }[] = [];
let mute = false;
class Utterance {
  voice: SpeechSynthesisVoice | null = null;
  onstart?: () => void;
  onend?: () => void;
  onerror?: (e: { error: string }) => void;
  constructor(public text: string) {}
}
class Recognizer {
  static error = '';
  static words = 'hold the north gate';
  onresult?: (e: unknown) => void;
  onerror?: (e: { error: string }) => void;
  onend?: () => void;
  start(): void {}
  stop(): void {
    setTimeout(() => {
      if (Recognizer.error) this.onerror?.({ error: Recognizer.error });
      else if (Recognizer.words) this.onresult?.({ results: [Object.assign([{ transcript: Recognizer.words }], { isFinal: true })] });
      this.onend?.();
    }, 20);
  }
  abort(): void { this.onend?.(); }
}

const services = (tts: 'browser' | null, stt: 'browser' | null): AiStatus['services'] => ({
  llm: { provider: 'off', label: 'Off', where: null, state: 'off' },
  tts: { provider: tts ?? 'off', label: 'x', where: tts, state: tts ? 'ready' : 'off' },
  stt: { provider: stt ?? 'off', label: 'x', where: stt, state: stt ? 'ready' : 'off' },
});
const asked = { tts: 0, stt: 0 };
const client = (s: AiStatus['services']): AiClient => withBuiltinSpeech({
  status: () => Promise.resolve({ server: true, llm: false, tts: false, stt: false, services: s }),
  chat: () => Promise.resolve(null),
  tts: () => { asked.tts++; return Promise.resolve(null); },
  stt: () => { asked.stt++; return Promise.resolve('from the server'); },
} as unknown as AiClient);
const audio = { voice: { play: vi.fn(), level: () => 0, current: () => null, stopAll: () => undefined } };

beforeEach(() => {
  said.length = 0;
  mute = false;
  Object.assign(asked, { tts: 0, stt: 0 });
  Object.assign(Recognizer, { error: '', words: 'hold the north gate' });
  let now: Utterance | null = null;
  vi.stubGlobal('SpeechSynthesisUtterance', Utterance);
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => [V('Zira'), V('David'), V('Hazel', 'en-GB'), V('Katja', 'de-DE'), V('Google UK English Female', 'en-GB', false)],
    speak(u: Utterance) {
      if (mute) { setTimeout(() => u.onerror?.({ error: 'not-allowed' }), 5); return; }
      now = u;
      said.push({ text: u.text, voice: u.voice?.name ?? '' });
      setTimeout(() => { if (now === u) { u.onstart?.(); setTimeout(() => { if (now === u) u.onend?.(); }, 400); } }, 5);
    },
    cancel() { const u = now; now = null; u?.onerror?.({ error: 'interrupted' }); },
  });
  vi.stubGlobal('webkitSpeechRecognition', Recognizer);
});
afterEach(() => { builtinSpeech.stop(); builtinEar.cancel(); vi.unstubAllGlobals(); });

describe("the browser's own voices", () => {
  const list = [{ id: 'z', label: 'Zira (en-US)', online: false }, { id: 'd', label: 'David (en-US)', online: false }, { id: 'h', label: 'Hazel (en-GB)', online: false }, { id: 'g', label: 'Google UK English Female (en-GB)', online: true }];
  it('gives every character a voice, and prefers those that stay on this computer', () => {
    const cast = castBuiltin(list);
    expect(cast).toMatchObject({ vesta: 'h', rook: 'd' });
    expect(Object.values(cast)).not.toContain('g');
    expect(castBuiltin([list[3]])).toEqual({ vesta: 'g', rook: 'g', atlas: 'g', cantor: 'g', system: 'g' });
    expect(castBuiltin([]).vesta).toBe('');
  });
  it('speaks in pieces that no voice cuts off', () => {
    const long = `${'word '.repeat(70)}end.`;
    expect(utterances(long).every((p) => p.length <= 200)).toBe(true);
    expect(utterances(long).join(' ')).toBe(long);
  });
  it('speaks the queue with subtitles, one after the other, and asks no server', async () => {
    const shown: Subtitle[] = [];
    const v = new VoiceDirector({ client: client(services('browser', null)), audio, gapMs: 0, onSubtitle: (s) => shown.push(s) });
    const first = v.speak({ speaker: 'vesta', text: 'The lights are all on tonight.' });
    const second = v.speak({ speaker: 'rook', text: 'All bolts are tight again.' });
    await vi.waitFor(() => expect(shown).toHaveLength(1), { timeout: 60_000 });
    expect(v.speaking()).toBe('vesta');
    expect(builtinSpeech.level()).toBeGreaterThan(0);
    expect(await Promise.all([first, second])).toEqual(['voiced', 'voiced']);
    expect(said.map((s) => s.voice)).toEqual(['Hazel', 'David']);
    expect(shown.every((s) => s.voiced)).toBe(true);
    expect(asked.tts).toBe(0);
    expect(audio.voice.play).not.toHaveBeenCalled();
  });
  it('an urgent line cuts off a lesser one', async () => {
    const v = new VoiceDirector({ client: client(services('browser', null)), audio, gapMs: 0 });
    const low = v.speak({ speaker: 'rook', text: 'A long remark about bolts and brackets.' }, { priority: 0 });
    await vi.waitFor(() => expect(builtinSpeech.level()).toBeGreaterThan(0), { timeout: 60_000 });
    const high = v.speak({ speaker: 'vesta', text: 'They have taken a core.' }, { priority: 5, interrupt: true });
    expect([await low, await high]).toEqual(['cut', 'voiced']);
  });
  it('a browser that will not speak leaves a subtitle', async () => {
    mute = true;
    const shown: Subtitle[] = [];
    const v = new VoiceDirector({ client: client(services('browser', null)), audio, onSubtitle: (s) => { shown.push(s); v.skip(); } });
    await v.speak({ speaker: 'vesta', text: 'Nobody hears this line.' });
    expect(shown[0].voiced).toBe(false);
    expect(builtinSpeech.problem).toMatch(/clicked something/);
  });
});

describe("the browser's own ears", () => {
  it('make the status true and answer the recording of push-to-talk', async () => {
    const c = client(services(null, 'browser'));
    expect((await c.status()).stt).toBe(true);
    builtinEar.start();
    await new Promise((r) => setTimeout(r, 5));
    builtinEar.release();
    expect(await c.stt(new Blob())).toBe('hold the north gate');
    expect(asked.stt).toBe(0);
    expect(await c.stt(new Blob())).toBe('from the server'); // nobody was listening
  });
  it('tell silence from failure', async () => {
    Recognizer.words = '';
    builtinEar.start();
    await new Promise((r) => setTimeout(r, 5));
    expect(await builtinEar.finish()).toBe('');
    Recognizer.error = 'network';
    builtinEar.start();
    await new Promise((r) => setTimeout(r, 5));
    expect(await builtinEar.finish()).toBeNull();
    expect(builtinEar.problem).toMatch(/could not reach/);
  });
  it('are missing in a browser without recognition', async () => {
    vi.stubGlobal('webkitSpeechRecognition', undefined);
    const s = await client(services(null, 'browser')).status();
    expect([s.stt, s.services?.stt.state]).toEqual([false, 'down']);
  });
});
