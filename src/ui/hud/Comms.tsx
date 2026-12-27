/** Bottom-left: who is talking (living portrait, typed subtitle), the comms log, and the line to VESTA. */
import type { VNode } from 'preact';
import { modelReady } from '../../core/ai';
import { memo } from 'preact/compat';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AiStatus } from '../../core/ai';
import type { CommsEntry } from '../../core/ui';
import { IconButton, Keycap, Panel, Portrait, ScrollArea, TextInput, ThinkingDots, TypeText } from '../components';
import { Icon } from '../icons';
import { cx, fmtTime, useBridge } from '../lib';
import { speakerMeta } from '../theme';
import { isUnset } from '../screens/services/model';
import { logOpen, showTalkHint, talkHint, useHud } from './local';

const isVoiced = (c: CommsEntry): boolean => c.speaker !== 'warden' && c.speaker !== 'system' && c.kind !== 'player' && c.kind !== 'system';

/** The line on the air, or else the newest one spoken by a character: shown big under the name plate instead of in the log. */
export function featuredLine(comms: readonly CommsEntry[], id?: number | null): CommsEntry | null {
  const said = id == null ? undefined : comms.find((c) => c.id === id);
  if (said && isVoiced(said)) return said;
  for (let i = comms.length - 1; i >= 0; i--) if (isVoiced(comms[i])) return comms[i];
  return null;
}

const LogLine = memo(({ c }: { c: CommsEntry }): VNode => {
  const s = speakerMeta(c.speaker);
  return (
    <div class={cx('ev-h-log__line', `ev-h-log__line--${c.kind}`, `ev-tone-${s.tone}`)}>
      {c.kind !== 'system' && (
        <span class="ev-h-log__who">
          {c.kind === 'taunt' && <Icon name="chorus" />}
          {c.kind === 'intel' && <Icon name="eye" />}
          {c.kind === 'player' ? 'You' : s.name}
          {c.kind === 'intel' && <em>Intel</em>}
          <time>{fmtTime(c.time)}</time>
        </span>
      )}
      <span class="ev-h-log__said">{c.text}</span>
    </div>
  );
}, (a, b) => a.c.id === b.c.id && a.c.text === b.c.text);

const whyDeaf = (ai: AiStatus): string => (isUnset(ai, 'stt') ? 'Talking needs a hearing service: Settings, AI services' : `Voice input is offline. You can type to ${speakerMeta('vesta').name} instead`);

function Ask(): VNode {
  const { state, commands: cmd } = useBridge();
  const [text, setText] = useState('');
  const listening = useHud((h) => h.listening);
  const busy = useHud((h) => h.advisorBusy);
  const canTalk = state.ai.value.stt;
  const holding = useRef(false);
  const start = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    if (!canTalk) {
      cmd.uiSound('error');
      showTalkHint();
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    holding.current = true;
    cmd.talk(true);
  };
  const stop = (): void => {
    if (!holding.current) return;
    holding.current = false;
    cmd.talk(false);
  };
  return (
    <div class="ev-h-ask" data-hud="ask">
      {listening
        ? <div class="ev-h-ask__live ev-cb ev-tone-red"><span class="ev-h-ask__bars"><i /><i /><i /><i /><i /><i /><i /></span>Listening — release to send</div>
        : (
          <TextInput block size="sm" value={text} onInput={setText} maxLength={240} aria-label={`Message ${speakerMeta('vesta').name}`} placeholder={busy ? `${speakerMeta('vesta').name} is thinking…` : `Ask ${speakerMeta('vesta').name}, or give an order`}
            onSubmit={(v) => {
              const t = v.trim();
              if (t) {
                cmd.uiSound('confirm');
                cmd.askAdvisor(t);
              }
              setText('');
              (document.activeElement as HTMLElement | null)?.blur();
            }}
            trailing={<Keycap k="Enter" size="sm" />} />
        )}
      <span class="ev-h-ask__mic ev-hit" onPointerDown={start} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
        <IconButton icon={<Icon name={canTalk ? 'mic' : 'micOff'} />} label={canTalk ? 'Hold to talk' : whyDeaf(state.ai.value)} keycap="V" size="sm" sound={false} active={listening} tone={listening ? 'red' : undefined} class={cx(!canTalk && 'is-off')} />
      </span>
    </div>
  );
}

export function Comms(): VNode {
  const { state } = useBridge();
  const comms = useHud((h) => h.comms);
  const speaking = useHud((h) => h.speaking);
  const onAir = useHud((h) => h.featured);
  const busy = useHud((h) => h.advisorBusy);
  const subtitles = state.settings.value.subtitles;
  const online = modelReady(state.ai.value, 'advisor');
  const open = logOpen.value;
  const line = featuredLine(comms, onAir);
  const who = speaking ?? line?.speaker ?? 'vesta';
  const s = speakerMeta(who);
  // lines that were already there when the HUD mounted appear complete; new ones type out
  const seen = useRef(comms.length ? comms[comms.length - 1].id : 0);
  const fresh = line != null && line.id > seen.current;
  const live = speaking != null;
  const featured = subtitles && line && line.speaker === who ? line : null;
  const log = featured ? comms.filter((c) => c.id !== featured.id) : comms;
  // hold the finished line for a moment, then let it rest dimmed
  const [rest, setRest] = useState(!fresh);
  useEffect(() => {
    if (live) {
      setRest(false);
      return;
    }
    const t = setTimeout(() => setRest(true), 4000);
    return () => clearTimeout(t);
  }, [live, line?.id]);

  return (
    <Panel variant="glass" tone={s.tone} cut="md" pad="none" class={cx('ev-h-comms', open && 'is-open', live && 'is-live', who === 'cantor' && live && 'is-hostile')} reveal={2} revealFrom="left">
      <div class="ev-h-comms__inner" data-hud-block="">
        <div class="ev-h-comms__top">
          <Portrait who={who} size={5} level={state.voiceLevel} speaking={live} />
          <div class="ev-h-comms__speech">
            <div class="ev-h-comms__plate">
              <span class="ev-h-comms__name">{s.name}</span>
              <span class="ev-h-comms__role">{live ? (who === 'cantor' ? 'Signal intrusion' : 'Live') : s.role}</span>
              {live && <i class="ev-lamp ev-lamp--pulse" />}
              <IconButton variant="ghost" size="sm" class="ev-h-comms__grow" icon={<Icon name={open ? 'chevronDown' : 'chevronUp'} />} label={open ? 'Shorter log' : 'Longer log'} onClick={() => { logOpen.value = !open; }} />
            </div>
            <p class={cx('ev-h-comms__line', featured && `is-${featured.kind}`, rest && 'is-rest')}>
              {featured ? (fresh ? <TypeText key={featured.id} text={featured.text} cps={46} /> : featured.text) : live ? 'Voice transmission' : 'Channel open.'}
            </p>
          </div>
        </div>
        <ScrollArea stickBottom class="ev-h-log" viewClass="ev-h-log__view">
          {log.map((c) => <LogLine key={c.id} c={c} />)}
          {busy && <div class="ev-h-log__line ev-h-log__line--busy ev-tone-cyan"><span class="ev-h-log__who">{speakerMeta('vesta').name}</span><span class="ev-h-log__said">Thinking <ThinkingDots /></span></div>}
        </ScrollArea>
        {!online && (isUnset(state.ai.value, 'llm') ? <div class="ev-h-comms__off ev-h-comms__off--calm"><Icon name="info" />Prepared lines: no language model is set up</div>
          : <div class="ev-h-comms__off ev-tone-amber"><Icon name="offline" />Language model offline. Prepared lines only</div>)}
        {talkHint.value && !state.ai.value.stt && <div class="ev-h-comms__off ev-h-comms__off--hint" role="status"><Icon name="micOff" />{whyDeaf(state.ai.value)}</div>}
        <Ask />
      </div>
    </Panel>
  );
}
