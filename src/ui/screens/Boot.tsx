/** Boot: Vigil OS self-test, then the logo ignites. Any key or click continues (the gesture unlocks audio). */
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cx, useBridge } from '../lib';
import { EmberField, Logo } from './parts';
import { isUnset } from './services/model';
import './boot.css';

export function Boot(): VNode {
  const { state, commands: cmd } = useBridge();
  const ai = state.ai.value;
  const [ready, setReady] = useState(false);
  const left = useRef(false);
  const go = (): void => {
    if (left.current) return;
    left.current = true;
    cmd.uiSound('confirm');
    cmd.goto('title');
  };
  useEffect(() => {
    const key = (e: KeyboardEvent): void => { if (!e.repeat && !['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) go(); };
    window.addEventListener('keydown', key);
    const t = setTimeout(() => setReady(true), 3200);
    return () => { window.removeEventListener('keydown', key); clearTimeout(t); };
  }, []);
  const fallback = 'offline, fallback protocols';
  const calm = (id: 'llm' | 'tts' | 'stt'): boolean => ai[id] || isUnset(ai, id);
  const lines: [string, string, boolean][] = [
    ['Hearth lattice', 'synchronised', true],
    ['Ember containment', 'stable', true],
    ['Tactical mind', ai.llm ? ai.model ?? 'ready' : isUnset(ai, 'llm') ? 'prepared protocols' : fallback, calm('llm')],
    ['Voices', ai.tts ? 'ready' : isUnset(ai, 'tts') ? 'text only' : `${fallback} (text only)`, calm('tts')],
    ['Hearing', ai.stt ? 'ready' : isUnset(ai, 'stt') ? 'typed orders' : 'offline, typed orders only', calm('stt')],
    ['Long-range listening', 'something is singing', true],
  ];
  return (
    <div class="ev-boot ev-hit" onClick={go}>
      <EmberField count={46} burst={150} burstDelay={1.75} oy={0.44} ox={0.503} />
      <div class="ev-boot__logo"><Logo width={44} ignite /></div>
      <div class="ev-boot__log">
        <span class="ev-boot__os">Vigil OS <i>//</i> Hearth station self-test</span>
        <ul>
          {lines.map(([k, v, ok], i) => (
            <li key={k} class={cx('ev-reveal ev-reveal--fade', !ok && 'is-warn', i === lines.length - 1 && 'is-song')} style={{ '--i': i * 5 }}>
              <span>{k}</span><i /><b>{v}</b>
            </li>
          ))}
        </ul>
      </div>
      <div class={cx('ev-boot__go', ready && 'is-on')}>Press any key</div>
    </div>
  );
}
