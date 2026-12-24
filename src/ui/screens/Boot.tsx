/** STUB — boot: any key / click continues (the gesture unlocks audio). */
import type { VNode } from 'preact';
import { useEffect } from 'preact/hooks';
import { Badge } from '../components';
import { useBridge } from '../lib';

export function Boot(): VNode {
  const { state, commands: cmd } = useBridge();
  const ai = state.ai.value;
  const go = (): void => { cmd.uiSound('confirm'); cmd.goto('title'); };
  useEffect(() => {
    window.addEventListener('keydown', go, { once: true });
    return () => window.removeEventListener('keydown', go);
  }, []);
  return (
    <div class="ev-boot" onClick={go}>
      <h1 class="ev-t-hero ev-logo ev-reveal ev-reveal--flicker"><em>Ember</em> Vigil</h1>
      <div class="ev-row ev-gap-3">
        {([['LLM', ai.llm], ['TTS', ai.tts], ['STT', ai.stt]] as const).map(([n, ok]) => (
          <Badge key={n} tone={ok ? 'green' : 'amber'} dot>{n} {ok ? 'online' : 'offline — fallback'}</Badge>
        ))}
      </div>
      <span class="ev-t-label ev-anim-breathe">Press any key</span>
    </div>
  );
}
