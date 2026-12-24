/**
 * Spoken menus (briefing, debrief): one line at a time, with text, portrait and voice kept together.
 *
 * The hook asks the bridge to voice a line when it appears (`speakLine`) and follows `menuSpeaking`:
 * the text waits a moment for the voice, types at speaking pace while it is heard, and the next line
 * comes once the voice has finished. Without a voice the text sets the pace. It falls silent as soon as its
 * screen is no longer the current one, not on unmount: the outgoing screen lives on for the cross-fade
 * and would cut off the first line of the next one.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { DialogueLine } from '../../../core/types';
import type { Screen } from '../../../core/ui';
import { onFrame, useBridge } from '../../lib';

/** The text waits this long for a voice before it starts by itself. */
const HOLD_MS = 2000;
/** The game layer gives up on speech after 5 s; before that, a silent line may still find its voice. */
const VOICE_LIMIT_MS = 5600;
const AFTER_VOICE_MS = 700;
const CPS_VOICED = 18;
const CPS_SILENT = 48;

export type NarrationPhase = 'wait' | 'type' | 'read';
export interface PaceInput {
  phase: NarrationPhase;
  /** A voice is likely: voices are on and the speech service is up. */
  expect: boolean;
  /** Is this line being heard right now, and has it ever been? */
  speaking: boolean;
  heard: boolean;
  /** ms since the line was requested, since the phase began, and since the voice ended. */
  sinceAsk: number;
  sincePhase: number;
  sinceVoice: number;
  chars: number;
  last: boolean;
}
/** What should happen to the current line now; pure. */
export function pace(p: PaceInput): 'type' | 'finish' | 'next' | null {
  if (p.phase === 'wait') return p.speaking || !p.expect || p.sinceAsk > HOLD_MS ? 'type' : null;
  if (p.speaking) return null;
  if (p.phase === 'type') return p.heard ? 'finish' : null;
  if (p.last) return null;
  if (p.heard) return p.sinceVoice > AFTER_VOICE_MS ? 'next' : null;
  if (p.expect && p.sinceAsk < VOICE_LIMIT_MS) return null;
  return p.sincePhase > 1300 + p.chars * 22 ? 'next' : null;
}

export interface NarrationOptions {
  /** The screen this belongs to: narration stops when another one is showing. */
  screen: Screen;
  /** Identity of the list being read; a new value starts over. */
  id: unknown;
  lines: readonly DialogueLine[];
  /** ms before the first line. */
  delay?: number;
  /** Skipping past the last line starts over (otherwise it only stops the voice). */
  loop?: boolean;
}
export interface Narration {
  at: number;
  line: DialogueLine | undefined;
  last: boolean;
  phase: NarrationPhase;
  /** This line is audible at the moment. */
  voiced: boolean;
  /** Typing speed for TypeText (constant during a line). */
  cps: number;
  /** Remount key for TypeText. */
  key: string;
  onTyped(): void;
  /** Player input: complete the text first, then cut the voice and move on. */
  next(): void;
}

interface State { id: unknown; at: number; run: number; phase: NarrationPhase; cps: number }

export function useNarration({ screen, id, lines, delay = 0, loop = false }: NarrationOptions): Narration {
  const { state, commands: cmd } = useBridge();
  const [raw, setRaw] = useState<State>({ id, at: 0, run: 0, phase: 'wait', cps: CPS_SILENT });
  const st: State = raw.id === id ? raw : { id, at: 0, run: 0, phase: 'wait', cps: CPS_SILENT };
  const now = useRef(st);
  now.current = st;
  const set = (p: Partial<State>): void => { now.current = { ...now.current, ...p }; setRaw(now.current); };
  const at = Math.min(st.at, Math.max(0, lines.length - 1));
  const line = lines[at];
  const last = at >= lines.length - 1;
  const active = state.screen.value === screen && !!line;
  const speaks = state.menuSpeaking.value;
  const voiced = active && speaks?.line === at && speaks.speaker === line?.speaker;
  const go = (to: number): void => set({ at: to, run: now.current.run + 1, phase: 'wait' });

  useEffect(() => {
    if (!active || !line) return;
    const wait = st.at === 0 && st.run === 0 ? delay : 0;
    let asked = 0;
    let phase = now.current.phase;
    let phaseAt = 0;
    let heard = false;
    let voiceAt = 0;
    const born = performance.now();
    return onFrame(() => {
      const t = performance.now();
      if (!asked) {
        if (t - born < wait) return;
        asked = phaseAt = t;
        cmd.speakLine(line, at);
        return; // menuSpeaking may still name the line before
      }
      const cur = now.current;
      if (cur.phase !== phase) { phase = cur.phase; phaseAt = t; }
      const m = state.menuSpeaking.peek();
      const speaking = m?.line === at && m.speaker === line.speaker;
      if (speaking) { heard = true; voiceAt = t; }
      const expect = state.settings.peek().aiVoices && state.ai.peek().tts;
      switch (pace({ phase, expect, speaking, heard, sinceAsk: t - asked, sincePhase: t - phaseAt, sinceVoice: t - voiceAt, chars: line.text.length, last })) {
        case 'type': set({ phase: 'type', cps: speaking ? CPS_VOICED : CPS_SILENT }); break;
        case 'finish': set({ phase: 'read' }); break;
        case 'next': go(at + 1); break;
        case null: break;
      }
    });
  }, [active, id, line, at, st.run]);

  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !active) cmd.stopVoice();
    wasActive.current = active;
  }, [active]);

  return {
    at, line, last, phase: st.phase, voiced, cps: st.cps, key: `${st.run}:${at}`,
    onTyped: () => { if (now.current.phase === 'type') set({ phase: 'read' }); },
    next: () => {
      if (now.current.phase !== 'read') { set({ phase: 'read' }); return; }
      cmd.stopVoice();
      if (!last) go(at + 1);
      else if (loop) go(0);
    },
  };
}
