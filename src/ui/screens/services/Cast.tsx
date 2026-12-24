/** Voices: who speaks with what, and a button to hear each. */
import type { VNode } from 'preact';
import type { ServicePreset, VoiceList } from '../../../core/ai';
import type { Speaker } from '../../../core/types';
import { ComboBox, IconButton, Portrait } from '../../components';
import type { ComboOption } from '../../components';
import { Icon } from '../../icons';
import { useBridge } from '../../lib';
import { SPEAKERS } from '../../theme';
import { CAST } from './model';

/** What each says when the player presses Hear. */
export const SAMPLE: Record<Speaker, { text: string; cue?: string }> = {
  vesta: { text: 'The lights are on, Warden. All ten cores are home.', cue: 'calm' },
  rook: { text: 'Everything is bolted down. I checked twice, which is once more than usual.', cue: 'dry' },
  atlas: { text: 'I have found somewhere interesting. You should see the clouds.', cue: 'curious' },
  cantor: { text: 'Such careful walls, Warden. We have learned to sing through them.', cue: 'quiet' },
  system: { text: 'Hearth station. Self-test complete.' },
};
const ROLE: Record<Speaker, string> = { vesta: 'Your adviser', rook: 'The engineer', atlas: 'The surveyor', cantor: 'The enemy', system: 'Announcements' };

export interface CastProps {
  preset: ServicePreset;
  /** The voice of each character as things stand. */
  cast: Record<Speaker, string>;
  options: ComboOption[];
  /** Null while it is on its way. */
  list: Pick<VoiceList, 'ok' | 'message'> | null;
  busy: boolean;
  hearing: Speaker | null;
  onPick: (who: Speaker, voice: string) => void;
  onHear: (who: Speaker) => void;
}

export function Cast(p: CastProps): VNode {
  const { state } = useBridge();
  const free = !p.options.length;
  return (
    <div class="ev-svc__cast" role="group" aria-label="Who speaks with which voice">
      {CAST.map((who) => (
        <div key={who} class={`ev-svc__actor ev-tone-${SPEAKERS[who].tone}`}>
          <Portrait who={who} size={3.5} level={state.voiceLevel} speaking={p.hearing === who} />
          <div class="ev-svc__name"><b>{SPEAKERS[who].name}</b><small>{ROLE[who]}</small></div>
          <ComboBox class="ev-grow" strict={!free} busy={p.busy} tone={SPEAKERS[who].tone} options={p.options} value={p.cast[who]} aria-label={`Voice of ${SPEAKERS[who].name}`}
            placeholder={p.busy ? 'Asking for the voices…' : free ? 'Name of a voice' : 'Pick a voice'} onChange={(v) => p.onPick(who, v)} />
          <IconButton icon={<Icon name={p.hearing === who ? 'voice' : 'play'} />} label={`Hear ${SPEAKERS[who].name}`} active={p.hearing === who} disabled={!p.cast[who]} onClick={() => p.onHear(who)} />
        </div>
      ))}
      {p.list && !p.list.ok && <p class="ev-svc__page ev-svc__page--bad"><Icon name="warning" /><span>{p.list.message}</span></p>}
    </div>
  );
}
