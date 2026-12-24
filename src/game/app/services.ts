/**
 * The desk behind the AI services screen: the server's services client, the voice chain, the microphone, and the browser's own speech.
 * It also keeps the rest of the game in step: after a change the status is asked for again and lines in memory are forgotten.
 */
import type { AiClient, ServicesConfig, ServiceTestResult } from '../../core/ai';
import type { AudioApi } from '../../core/engine';
import type { ServicesDesk, UiState } from '../../core/ui';
import type { GameAiClient } from '../../ai/client';
import { builtinEar, builtinSpeech, castBuiltin, voicesChanged } from '../../ai/voice';
import { PushToTalk } from '../comms/talk';

/** How far music and effects step back while the browser speaks: its voice cannot be routed through the mixer, which does this by itself. */
export const TALK_OVER = { music: 0.55, sfx: 0.74 };

export interface DeskOptions {
  client: GameAiClient;
  /** The client the game uses, with the browser's own speech in its status. */
  ai: AiClient;
  state: UiState;
  /** Null until the audio exists. */
  audio: () => AudioApi | null;
}

export function createDesk({ client, ai, state, audio }: DeskOptions): ServicesDesk & { refresh(): Promise<void> } {
  const { services } = client;
  const useCast = (c: ServicesConfig): void => { builtinSpeech.cast = c.tts.provider === 'browser' ? c.tts.cast : {}; };
  const silence = (): void => {
    builtinSpeech.stop();
    audio()?.voice.stopAll();
  };
  return {
    ...services,
    /** Which browser voices the player picked. Only this computer may ask; elsewhere the browser's defaults speak. */
    async refresh() {
      const r = await services.read();
      if (r?.ok) useCast(r.config);
    },
    async save(change) {
      const r = await services.save(change);
      if (!r?.ok) return r;
      useCast(r.config);
      builtinEar.cancel();
      if (change.tts) voicesChanged();
      // The status asks the provider, which may take seconds: the screen does not wait for it.
      void ai.status().then((s) => { state.ai.value = s; });
      return r;
    },
    async play(data, speaker) {
      const a = audio();
      if (!a) return;
      await a.resume().catch(() => undefined);
      silence();
      await a.voice.play(data, speaker, { interrupt: true }).done;
    },
    silence,
    async builtinVoices() {
      const voices = await builtinSpeech.voices();
      return { voices, cast: castBuiltin(voices) };
    },
    async sayBuiltin(text, speaker, voice) {
      const t0 = performance.now();
      silence();
      const ok = await builtinSpeech.say(text, speaker, voice).started;
      return { ok, message: ok ? 'Your browser is speaking.' : builtinSpeech.problem || 'The browser did not speak.', ms: Math.round(performance.now() - t0) };
    },
    async builtinHearing() {
      return { available: builtinEar.available, staysHere: await builtinEar.staysHere() };
    },
    hear({ builtin, draft, onListening }) {
      silence();
      let give!: (r: ServiceTestResult) => void;
      const result = new Promise<ServiceTestResult>((r) => { give = r; });
      let opened = false;
      let released = 0;
      const since = (): number => Math.round(performance.now() - (released || performance.now()));
      const failed = (message: string): void => { builtinEar.cancel(); give({ ok: false, message, ms: since() }); };
      const talk = new PushToTalk({
        sttReady: () => Promise.resolve(true),
        async stt(blob) {
          if (!builtin) {
            give(await services.test({ service: 'stt', ...(draft ? { draft } : {}), audio: blob }));
            return '';
          }
          const text = await builtinEar.finish();
          give(text === null ? { ok: false, message: builtinEar.problem, ms: since() }
            : { ok: true, message: text ? 'Your browser understood you.' : 'Your browser heard no words. Speak a little longer.', transcript: text, ms: since() });
          return '';
        },
        onListening(on) {
          if (!on) return;
          opened = true;
          onListening?.();
        },
        onText: () => undefined,
        onError: failed, // after an answer this changes nothing: a promise resolves once
      });
      if (builtin) builtinEar.start();
      void talk.start();
      return {
        stop() {
          released = performance.now();
          if (builtin) builtinEar.release();
          talk.stop();
          // Let go while the browser was still asking for the microphone.
          if (!opened) failed('The microphone was not open yet. Hold the button, wait for the light, then speak.');
          return result;
        },
      };
    },
  };
}
