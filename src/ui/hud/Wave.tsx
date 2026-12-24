/** Top-left: the wave tracker (timeline + progress) and the next-wave intel panel. */
import type { CSSProperties, VNode } from 'preact';
import { useRef } from 'preact/hooks';
import type { HudWave } from '../../core/ui';
import { Badge, Button, Meter, Panel, RadialMeter, Tooltip, TooltipCard } from '../components';
import { EnemyIcon, Icon, SpeakerIcon } from '../icons';
import { cx, fmtCountdown, fmtInt, useBridge } from '../lib';
import { enemyIntel } from './intel';
import { runAction } from './keys';
import { useHud } from './local';

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Full length of a bar: what the bridge says, else the largest value seen while `key` stays the same. */
function useFull(key: string, value: number, given: number | undefined): number {
  const ref = useRef({ key, peak: value });
  if (ref.current.key !== key) ref.current = { key, peak: value };
  ref.current.peak = Math.max(ref.current.peak, value);
  return Math.max(given && given > 0 ? given : ref.current.peak, value, 1e-6);
}

/** Waves to draw on the strip: all of them, or a sliding window for long and endless missions. */
export function waveWindow(index: number, total: number, size = 16): { from: number; to: number } {
  if (total > 0 && total <= size) return { from: 1, to: total };
  const last = total > 0 ? total : Infinity;
  const from = Math.max(1, Math.min(index - Math.floor(size / 3), last - size + 1));
  return { from, to: from + size - 1 };
}

function Timeline({ w, progress }: { w: HudWave; progress: number }): VNode {
  const { from, to } = waveWindow(w.index, w.total);
  const cells: VNode[] = [];
  for (let n = from; n <= to; n++) {
    const now = n === w.index && w.inProgress;
    const done = n < w.index || (n === w.index && !w.inProgress);
    const next = !w.inProgress && n === w.index + 1;
    cells.push(<i key={n} class={cx(done && 'is-done', now && 'is-now', next && 'is-next')} style={now ? ({ '--p': String(progress) } as CSSProperties) : undefined} />);
  }
  return <div class={cx('ev-h-tl', w.total === 0 && 'is-endless')}>{cells}</div>;
}

export function WaveTracker(): VNode {
  const w = useHud((h) => ({ ...h.wave, countdown: 0, countdownTotal: 0, earlyBonus: 0 }));
  const size = useFull(`${w.index}:${w.inProgress}`, w.enemiesRemaining, w.waveSize);
  const progress = w.inProgress ? 1 - w.enemiesRemaining / size : 0;
  const waiting = Math.max(0, w.enemiesRemaining - w.enemiesAlive);
  return (
    <Panel variant="thin" tone="violet" cut="md" corners="diag" pad="none" class="ev-h-wave" reveal={0} revealFrom="down">
      <div class="ev-h-wave__row">
        <div class="ev-h-wave__no">
          <span class="ev-t-label ev-t-tone">Wave</span>
          <span class="ev-t-num">{w.index}<i>/{w.total || '∞'}</i></span>
        </div>
        <div class="ev-h-wave__info">
          <div class="ev-row ev-between">
            {w.inProgress
              ? <span class="ev-h-wave__left"><b class="ev-t-num">{fmtInt(w.enemiesRemaining)}</b> {w.enemiesRemaining === 1 ? 'hostile' : 'hostiles'} left</span>
              : <span class="ev-h-wave__left ev-t-dim">{w.index === 0 ? 'Prepare your defences' : 'Field clear'}</span>}
            {w.inProgress && waiting > 0 && <span class="ev-h-wave__field">{fmtInt(w.enemiesAlive)} on field</span>}
          </div>
          <Timeline w={w} progress={progress} />
        </div>
      </div>
    </Panel>
  );
}

function Countdown({ index }: { index: number }): VNode {
  // tenths while it is close, whole seconds otherwise: at most ten renders a second
  const cd = useHud((h) => (h.wave.countdown < 10 ? Math.round(h.wave.countdown * 10) / 10 : Math.ceil(h.wave.countdown)));
  const total = useHud((h) => h.wave.countdownTotal);
  const full = useFull(String(index), cd, total);
  const soon = cd <= 5;
  return (
    <RadialMeter value={cd / full} size={4.5} thickness={0.25} tone={soon ? 'red' : 'amber'} class={cx('ev-h-next__ring', soon && 'is-soon')}>
      <div class="ev-h-next__cd"><b class="ev-t-num">{fmtCountdown(cd)}</b><small>sec</small></div>
    </RadialMeter>
  );
}

function CallEarly(): VNode {
  const bridge = useBridge();
  const bonus = useHud((h) => h.wave.earlyBonus);
  return (
    <Button block variant="primary" tone="amber" size="md" keycap="N" class="ev-h-next__call" sound="confirm" icon={<Icon name="skip" />} onClick={() => runAction(bridge, { do: 'callWave' }, true)}>
      Call wave now{bonus > 0 && <span class="ev-h-next__bonus"><Icon name="flux" />+{fmtInt(bonus)}</span>}
    </Button>
  );
}

export function NextWave(): VNode | null {
  const w = useHud((h) => ({ index: h.wave.index, total: h.wave.total, live: h.wave.inProgress, preview: h.wave.preview, intent: h.wave.intent, call: h.wave.canCallEarly }));
  const next = w.index + 1;
  const final = w.total > 0 && w.index >= w.total;
  if (final && !w.live) return null;
  const units = final ? [] : w.preview;
  const count = units.reduce((n, u) => n + u.count, 0);
  if (!units.length && !w.intent && !w.call) return null;
  return (
    <Panel variant="glass" tone={w.live ? 'violet' : 'amber'} cut="md" pad="none" class={cx('ev-h-next', w.live && 'is-live')} reveal={1} revealFrom="left" key={w.live ? 'live' : 'prep'}>
      <div class="ev-h-next__head">
        {!w.live && <Countdown index={w.index} />}
        <div class="ev-h-next__title">
          <span class="ev-t-label ev-t-tone">{final ? 'Final wave' : w.live ? 'Next up' : 'Incoming'}</span>
          {!final && <span class="ev-t-title">Wave {next}{w.total > 0 && next === w.total && ' · Final'}</span>}
          {!w.live && <span class="ev-h-next__sum">{count > 0 ? `${plural(count, 'contact')} · ${plural(new Set(units.map((u) => u.kind)).size, 'type')}` : 'Composition unknown'}</span>}
        </div>
        {w.live && count > 0 && <Badge tone="violet" variant="outline">{plural(count, 'contact')}</Badge>}
      </div>
      {units.length > 0 && (
        <div class="ev-h-next__units">
          {units.map((u, i) => {
            const e = enemyIntel(u);
            return (
              <Tooltip key={`${u.kind}${u.elite ? '*' : ''}${i}`} placement="right" tone={u.elite ? 'amber' : 'violet'}
                content={<TooltipCard title={e.name} kicker={e.boss ? 'Boss' : u.elite ? 'Elite' : 'Chorus unit'} tone={u.elite ? 'amber' : 'violet'} icon={<EnemyIcon kind={u.kind} />} aside={`×${u.count}`} footer={e.traits.length ? e.traits.join(' · ') : undefined}>{e.description}</TooltipCard>}>
                <span class={cx('ev-h-unit ev-cb ev-hit', u.elite && 'is-elite', e.boss && 'is-boss')} style={{ '--i': String(i) } as CSSProperties}>
                  {u.elite && <Icon name="elite" class="ev-h-unit__crown" />}
                  <EnemyIcon kind={u.kind} class="ev-h-unit__icon" />
                  {(e.boss || e.air) && <Icon name={e.boss ? 'chorus' : 'air'} class="ev-h-unit__tag" />}
                  <b>{u.count}</b>
                </span>
              </Tooltip>
            );
          })}
        </div>
      )}
      {w.intent && <p class="ev-h-next__intent"><SpeakerIcon who="vesta" /><span>{w.intent}</span></p>}
      {w.call && <div class="ev-h-next__foot" data-hud="call"><CallEarly /></div>}
    </Panel>
  );
}

export function BossBar(): VNode | null {
  // whole percents: a value that changes every tick would restart the bar's transitions before they finish
  const b = useHud((h) => {
    if (!h.boss) return null;
    const pct = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
    return { name: h.boss.name, hp: h.boss.hp > 0 ? Math.max(0.01, pct(h.boss.hp)) : 0, shield: pct(h.boss.shield) };
  });
  if (!b) return null;
  return (
    <Panel variant="thin" tone="violet" cut="md" corners="all" pad="none" class="ev-h-boss" reveal={0} revealFrom="down" passthrough glow>
      <div class="ev-h-boss__row">
        <Icon name="chorus" class="ev-h-boss__sigil" />
        <div class="ev-grow">
          <div class="ev-h-boss__head">
            <span class="ev-h-boss__name">{b.name}</span>
            {b.shield > 0.005 && <span class="ev-h-boss__shield"><Icon name="shield" />{Math.round(b.shield * 100)}%</span>}
            <span class="ev-h-boss__hp">{Math.round(b.hp * 100)}%</span>
          </div>
          <Meter value={b.hp} tone="violet" size="lg" ghost />
          <Meter value={b.shield} tone="cyan" size="xs" class="ev-h-boss__sh" />
        </div>
      </div>
    </Panel>
  );
}
