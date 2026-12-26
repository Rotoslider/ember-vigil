/** Top edge: resources (flux, Ember cores, score) in the centre, time controls on the right. */
import type { VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { HudState } from '../../core/ui';
import { renderScaleNow } from '../../render/governor';
import { Badge, Button, IconButton, Keycap, NumberTicker, Panel, SegmentedControl, Tooltip, TooltipCard } from '../components';
import { Icon, SpeedIcon } from '../icons';
import { cx, fmtInt, fmtPct, fmtSigned, fmtTime, useBridge } from '../lib';
import { corePips, runAction, speedChoices } from './keys';
import type { CoreState } from './keys';
import { armed, useHud } from './local';

// ───────────────────────────────────────────────────────────── flux
/** Gains and costs that arrive close together merge into one floating "+42" / "−180". */
function FluxDelta({ flux }: { flux: number }): VNode | null {
  const prev = useRef(flux);
  const acc = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [pop, setPop] = useState<{ id: number; amount: number } | null>(null);
  useEffect(() => {
    acc.current += flux - prev.current;
    prev.current = flux;
    if (acc.current === 0) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const amount = Math.round(acc.current);
      acc.current = 0;
      if (amount !== 0) setPop((p) => ({ id: (p?.id ?? 0) + 1, amount }));
    }, 140);
  }, [flux]);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!pop) return null;
  return <span key={pop.id} class={cx('ev-h-flux__delta', pop.amount < 0 && 'is-cost')}>{fmtSigned(pop.amount)}</span>;
}

function Flux(): VNode {
  const { flux, rate } = useHud((h) => ({ flux: h.flux, rate: h.interestRate }));
  return (
    <Tooltip placement="bottom" tone="amber" content={<TooltipCard title="Flux" tone="amber" icon={<Icon name="flux" />}>Banked flux earns interest while cores are home. A stolen core costs you income.</TooltipCard>}>
      <div class="ev-h-flux ev-tone-amber ev-hit">
        <span class="ev-h-flux__gem"><Icon name="flux" /></span>
        <div class="ev-col ev-gap-1">
          <span class="ev-t-label">Flux</span>
          <span class="ev-h-flux__num"><NumberTicker value={flux} flash class="ev-t-num" /><FluxDelta flux={flux} /></span>
        </div>
        <span class={cx('ev-h-flux__rate', rate <= 0 && 'is-zero')} title="">
          <Icon name="bounty" />
          <b>+{(rate * 100).toFixed(1)}%</b>
          <small>interest</small>
        </span>
      </div>
    </Tooltip>
  );
}

// ───────────────────────────────────────────────────────────── cores
const CORE_TEXT: Record<CoreState, string> = { home: 'Home', loose: 'Loose — drifting home', carried: 'Carried by the enemy', lost: 'Lost' };
const isOut = (s: CoreState): boolean => s === 'loose' || s === 'carried';

/** One Ember core. State is readable by shape as well as colour (disc / open ring / caged / broken). */
export function CorePip({ state }: { state: CoreState }): VNode {
  return (
    <span class={cx('ev-h-pip', `ev-h-pip--${state}`)}>
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <path class="ev-h-pip__cage" d="M14 1.8 24.6 7.9v12.2L14 26.2 3.4 20.1V7.9z" />
        {state === 'home' && <><circle class="ev-h-pip__halo" cx="14" cy="14" r="8.2" /><circle class="ev-h-pip__sun" cx="14" cy="14" r="5.4" /><circle class="ev-h-pip__hot" cx="14" cy="14" r="2.4" /></>}
        {state === 'loose' && <g class="ev-h-pip__float"><circle class="ev-h-pip__halo" cx="14" cy="14" r="8.2" /><circle class="ev-h-pip__ring" cx="14" cy="14" r="5" /><circle class="ev-h-pip__hot" cx="14" cy="14" r="1.9" /></g>}
        {state === 'carried' && <><circle class="ev-h-pip__halo" cx="14" cy="14" r="8.6" /><path class="ev-h-pip__claw" d="M7.2 17.4 9.4 9.2 14 13l4.6-3.8 2.2 8.2-3.3 3.4h-7z" /><circle class="ev-h-pip__hot" cx="14" cy="16.6" r="1.9" /></>}
        {state === 'lost' && <path class="ev-h-pip__crack" d="M14 6.4v4.2l-3 3.2 5.2 1.6-2.8 3v3.2" />}
      </svg>
    </span>
  );
}

function Cores(): VNode {
  const c = useHud((h) => h.cores);
  const bridge = useBridge();
  const list = corePips(c);
  return (
    <div class="ev-h-cores ev-tone-amber">
      <div class="ev-row ev-gap-2 ev-h-cores__head">
        <span class="ev-t-label">Ember cores</span>
        <span class={cx('ev-h-cores__count', c.home <= Math.max(1, c.total * 0.25) && 'is-low')}>{c.home}<i>/{c.total}</i></span>
        {c.carried > 0 && <span class="ev-h-cores__tag ev-tone-red">{c.carried} taken</span>}
        {c.loose > 0 && <span class="ev-h-cores__tag ev-tone-amber">{c.loose} loose</span>}
        {c.lost > 0 && c.carried === 0 && c.loose === 0 && <span class="ev-h-cores__tag ev-tone-steel">{c.lost} lost</span>}
      </div>
      <div class={cx('ev-h-cores__row', list.length > 12 && 'is-many')}>
        {list.map((s, i) => (
          <Tooltip key={`${i}-${s}`} placement="bottom" tone={s === 'carried' ? 'red' : 'amber'} content={isOut(s) ? <span>{CORE_TEXT[s]}<br />Click to look</span> : CORE_TEXT[s]}>
            {isOut(s)
              ? <button type="button" class="ev-hit ev-h-pipbtn" aria-label={`${CORE_TEXT[s]}. Look at it`} onClick={() => runAction(bridge, { do: 'core', index: i })}><CorePip state={s} /></button>
              : <span class="ev-hit"><CorePip state={s} /></span>}
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

export function Resources(): VNode {
  const { score, time } = useHud((h) => ({ score: h.score, time: Math.floor(h.timeSec) }));
  return (
    <Panel variant="thin" cut="lg" corners="bottom" pad="none" class="ev-hud__res" reveal={1} revealFrom="down">
      <div class="ev-row ev-hud__res-row">
        <Flux />
        <i class="ev-vrule" />
        <Cores />
        <i class="ev-vrule" />
        <div class="ev-hud__score">
          <span class="ev-t-label">Score</span>
          <NumberTicker value={score} class="ev-t-num" />
          <span class="ev-t-label">Time</span>
          <span class="ev-t-mono">{fmtTime(time)}</span>
        </div>
      </div>
    </Panel>
  );
}

// ───────────────────────────────────────────────────────────── time controls
export function Controls(): VNode {
  const bridge = useBridge();
  const { commands: cmd } = bridge;
  const h = useHud((x: HudState) => ({ paused: x.paused, speed: x.speed, cp: x.checkpointAvailable, name: x.missionName, lost: x.cores.lost, placingLast: x.buildMenu.some((b) => b.hotkey === '-') }));
  const rewindArmed = armed.value === 'rewind';
  return (
    <div class="ev-hud__ctl-col">
      <Panel variant="thin" cut="md" corners="diag-alt" pad="none" class="ev-hud__ctl" reveal={2} revealFrom="down">
        <div class="ev-row ev-gap-2 ev-hud__ctl-row">
          <IconButton icon={<Icon name={h.paused ? 'play' : 'pause'} />} label={h.paused ? 'Resume' : 'Pause'} keycap="Space" tone={h.paused ? 'amber' : undefined} active={h.paused} tooltipPlacement="bottom" onClick={() => runAction(bridge, { do: 'pause' }, true)} />
          <Tooltip placement="bottom" content={<span class="ev-row ev-gap-2">Game speed <Keycap k="[" size="sm" /><Keycap k="]" size="sm" /></span>}>
            <span>
              <SegmentedControl aria-label="Game speed" value={h.speed} onChange={cmd.setSpeed} options={speedChoices(h.speed).map((s) => ({ value: s, icon: <SpeedIcon speed={s} />, label: `${s}×` }))} />
            </span>
          </Tooltip>
          <IconButton icon={<Icon name="hearth" />} label="Focus the Hearth" keycap="H" tooltipPlacement="bottom" onClick={() => runAction(bridge, { do: 'hearth' }, true)} />
          <IconButton icon={<Icon name="menu" />} label="Menu" keycap="Esc" tooltipPlacement="bottom" onClick={() => cmd.setPauseMenu(true)} />
        </div>
      </Panel>
      <div class="ev-hud__sub">
        <span class="ev-hud__mission">{h.name}</span>
        {bridge.state.settings.value.showFps && <Fps />}
      </div>
      {bridge.state.settings.value.showFps && <Device />}
      {h.cp && (
        <div class={cx('ev-hud__rewind', (h.lost > 0 || rewindArmed) && 'is-urgent')}>
          <Button size="sm" variant={rewindArmed ? 'primary' : 'secondary'} tone={rewindArmed || h.lost > 0 ? 'amber' : undefined} icon={<Icon name="rewind" />} keycap="R"
            tooltip={rewindArmed ? undefined : 'Return to the start of the wave. Everything since then is undone.'} tooltipPlacement="left"
            onClick={() => runAction(bridge, { do: 'rewind' }, true)}>
            {rewindArmed ? 'Press again to rewind' : 'Rewind to checkpoint'}
          </Button>
        </div>
      )}
    </div>
  );
}

/** The graphics device, under the numbers. It takes the width of the controls and never adds to it: a long name is cut short. */
function Device(): VNode | null {
  const name = useBridge().graphics?.device.value?.name;
  return name ? <span class="ev-hud__device" title={name}>{name}</span> : null;
}

function Fps(): VNode {
  const fps = useHud((h) => h.fps), scale = useHud(() => renderScaleNow()); // looked up with every HUD update
  // below ten a decimal: a frame every five seconds is 0.2, not 0
  return <Badge tone={fps >= 55 ? 'green' : fps >= 30 ? 'amber' : 'red'} class="ev-hud__fps">{fps < 9.95 ? fps.toFixed(1) : fmtInt(fps)} fps{scale < 0.995 && ` · ${fmtPct(scale)} res`}</Badge>;
}
