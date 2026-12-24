/**
 * Voices outside missions: the UI asks for one briefing or debrief line at a time. How long a line may wait for
 * its voice is the screen's decision (src/ui/screens/parts/narration.ts): it calls stop() when it stops waiting,
 * so a voice never joins a line that is already being read.
 */
import type { AiClient } from '../../core/ai';
import type { AudioApi } from '../../core/engine';
import type { DialogueLine } from '../../core/types';
import type { UiState } from '../../core/ui';
import { VOICE_PRIORITY, VoiceDirector } from '../../ai';

export interface Narrator {
  speak(line: DialogueLine, index: number): void;
  stop(): void;
  /** Fetch speech ahead of time; a later call or stopPrewarm() ends the previous one. */
  prewarm(lines: readonly DialogueLine[]): void;
  stopPrewarm(): void;
  setVoices(on: boolean): void;
}

/** Longer than any screen waits. */
const VOICE_WAIT_MS = 60_000;

export function createNarrator(ai: AiClient, audio: AudioApi, state: UiState, voices: boolean): Narrator {
  let index = 0;
  let warm: AbortController | null = null;
  let on = voices;
  const voice = new VoiceDirector({
    client: ai, audio, voices, ttsWaitMs: VOICE_WAIT_MS,
    onSubtitle: (s) => { state.menuSpeaking.value = s.voiced ? { speaker: s.speaker, line: index } : null; },
    onSubtitleEnd: () => { state.menuSpeaking.value = null; },
  });
  return {
    speak(line, i) {
      voice.clear();
      if (!on) return; // the screen shows the text by itself
      index = i;
      void voice.speak(line, { priority: VOICE_PRIORITY.reply });
    },
    stop() {
      voice.clear();
      state.menuSpeaking.value = null;
    },
    prewarm(lines) {
      warm?.abort();
      if (!on || !lines.length) return;
      warm = new AbortController();
      void voice.prewarm(lines, { signal: warm.signal });
    },
    stopPrewarm() { warm?.abort(); },
    setVoices(v) {
      on = v;
      voice.setVoices(v);
      if (!v) voice.clear();
    },
  };
}
