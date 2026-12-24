/** The tower panel: floats beside the selected tower with a leader line, or docks right when it is off-screen. */
import type { CSSProperties, VNode } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { Button, IconButton, Keycap, Meter, Panel, SegmentedControl, StatRow } from '../components';
import { Icon, TARGETING_LABEL, TargetingIcon, TowerIcon } from '../icons';
import type { IconName } from '../icons';
import { cx, fmtCompact, fmtInt, fmtMark, onFrame, useBridge } from '../lib';
import { runAction, upgradeState } from './keys';
import { armed, useHud } from './local';
import { placePanel } from './place';
import type { Box, Side } from './place';

const BUSY = {
  building: { label: 'Constructing', tone: 'cyan' },
  upgrading: { label: 'Upgrading', tone: 'amber' },
  jammed: { label: 'Jammed', tone: 'red' },
} as const;

const STAT_ICON: [RegExp, IconName][] = [
  [/damage|dps|burn/i, 'damage'], [/rate|interval|salvo/i, 'rate'], [/range|leash/i, 'range'], [/splash|radius/i, 'splash'], [/slow|charge|time/i, 'clock'],
  [/pierce/i, 'move'], [/chain/i, 'link'], [/drone/i, 'air'], [/mark/i, 'crosshair'], [/bounty/i, 'bounty'], [/type/i, 'info'],
];
const statIcon = (label: string): IconName => STAT_ICON.find(([re]) => re.test(label))?.[1] ?? 'dot';

function Actions(): VNode | null {
  const bridge = useBridge();
  const s = useHud((h) => h.selection && {
    id: h.selection.towerId, level: h.selection.level, cost: h.selection.upgradeCost, sell: h.selection.sellValue, up: upgradeState(h.selection, h.flux),
  });
  if (!s) return null;
  const confirming = armed.value === `sell:${s.id}`;
  return (
    <div class="ev-h-sel__act">
      <div class="ev-row ev-gap-2">
        <span class="ev-grow" data-hud="upgrade">
          {s.cost == null
            ? <div class="ev-h-sel__max"><Icon name="star" />Maximum mark</div>
            : (
              <Button block variant="primary" tone="amber" icon={<Icon name="upgrade" />} keycap="U" disabled={!s.up.ok} onClick={() => runAction(bridge, { do: 'upgrade' }, true)}>
                Upgrade<span class="ev-h-sel__price"><Icon name="flux" />{fmtInt(s.cost)}</span>
              </Button>
            )}
        </span>
        <Button variant="danger" class={cx('ev-h-sel__sell', confirming && 'is-confirm')} icon={<Icon name="sell" />} keycap="X" onClick={() => runAction(bridge, { do: 'sell' }, true)}>
          {confirming ? 'Confirm' : `+${fmtInt(s.sell)}`}
        </Button>
      </div>
      <span class={cx('ev-h-sel__why', confirming && 'is-warn')}>{confirming ? `Sell this ${fmtMark(s.level)} for ${fmtInt(s.sell)} flux? Press again.` : s.cost != null ? s.up.reason ?? `Next: ${fmtMark(s.level + 1)}` : 'No further upgrades'}</span>
    </div>
  );
}

function Body(): VNode | null {
  const { commands: cmd } = useBridge();
  const s = useHud((h) => {
    if (!h.selection) return null;
    const { screen: _screen, upgradeCost: _u, canUpgrade: _c, sellValue: _v, ...rest } = h.selection;
    return { ...rest, damage: Math.round(rest.damage), progress: Math.round(rest.progress * 100) / 100, color: h.buildMenu.find((b) => b.kind === rest.kind)?.color ?? '#52dcff' };
  });
  if (!s) return null;
  const busy = s.busy ? BUSY[s.busy] : null;
  return (
    <Panel key={s.towerId} variant="glass" cut="md" pad="none" glow scan class={cx('ev-h-sel', s.busy === 'jammed' && 'is-jammed')} reveal={0} revealFrom="up" tone={s.busy === 'jammed' ? 'red' : 'cyan'}
      style={{ '--slot': s.color } as CSSProperties}>
      <div class="ev-h-sel__head">
        <span class="ev-h-sel__emblem ev-cb"><TowerIcon kind={s.kind} /></span>
        <div class="ev-h-sel__id">
          <span class="ev-h-sel__name">{s.name}</span>
          <span class="ev-h-sel__marks" aria-label={fmtMark(s.level)}>{[0, 1, 2].map((i) => <i key={i} class={cx(i <= s.level && 'is-on')} />)}<b>{fmtMark(s.level)}</b></span>
        </div>
        <IconButton variant="ghost" size="sm" icon={<Icon name="close" />} label="Deselect" tooltip={false} sound="back" onClick={cmd.deselect} />
      </div>
      {busy && (
        <div class="ev-h-sel__busy">
          <Meter value={s.progress} striped={s.busy !== 'jammed'} pulse={s.busy === 'jammed'} tone={busy.tone} label={busy.label} valueText={`${Math.round(s.progress * 100)}%`} />
        </div>
      )}
      <div class="ev-h-sel__tally">
        <span><small>Kills</small><b class="ev-t-num">{fmtInt(s.kills)}</b></span>
        <span><small>Damage dealt</small><b class="ev-t-num">{fmtCompact(s.damage)}</b></span>
      </div>
      <div class="ev-h-sel__stats">
        {s.stats.map((r) => <StatRow key={r.label} icon={<Icon name={statIcon(r.label)} />} label={r.label} value={r.value} next={r.next} dense />)}
      </div>
      {s.targetingModes.length > 1 && (
        <div class="ev-h-sel__target">
          <span class="ev-row ev-between"><span class="ev-t-label">Target <b>{TARGETING_LABEL[s.targeting]}</b></span><Keycap k="T" size="sm" /></span>
          <SegmentedControl block size="sm" aria-label="Targeting" value={s.targeting} onChange={cmd.setTargeting}
            options={s.targetingModes.map((m) => ({ value: m, icon: <TargetingIcon mode={m} />, 'aria-label': TARGETING_LABEL[m] }))} />
        </div>
      )}
      <Actions />
    </Panel>
  );
}

/** Follows `hud.selection.screen` every frame, straight in the DOM (no re-render). */
export function Selection(): VNode | null {
  const { state } = useBridge();
  const id = useHud((h) => h.selection?.towerId ?? null);
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const dot = useRef<SVGCircleElement>(null);

  useEffect(() => {
    if (id == null) return;
    const el = box.current;
    const root = el?.parentElement;
    if (!el || !root) return;
    let side: Side | null = null;
    let x = 0;
    let y = 0;
    let first = true;
    let age = 1;
    let obstacles: Box[] = [];
    let rem = 16;
    let vw = 0;
    let vh = 0;
    let pw = 0;
    let ph = 0;
    return onFrame((dt) => {
      age += dt;
      if (age > 0.3) { // layout reads are throttled; the panel follows the tower with transforms only
        age = 0;
        rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        vw = root.clientWidth;
        vh = root.clientHeight;
        pw = el.offsetWidth;
        ph = el.offsetHeight;
        const r0 = root.getBoundingClientRect();
        obstacles = [...root.querySelectorAll<HTMLElement>('[data-hud-block]')].map((n) => {
          const r = n.getBoundingClientRect();
          return { x: r.left - r0.left, y: r.top - r0.top, w: r.width, h: r.height };
        });
      }
      const a = state.hud.peek().selection?.screen ?? null;
      const on = a != null && a.x > -rem && a.y > -rem && a.x < vw + rem && a.y < vh + rem;
      const m = rem * 1.5;
      let tx = vw - pw - m;
      let ty = Math.max(rem * 9, (vh - ph) * 0.45);
      if (on) {
        const p = placePanel({ anchor: a, w: pw, h: ph, bounds: { x: m, y: rem * 6.5, w: vw - m * 2, h: vh - rem * 7.5 }, gap: rem * 5, obstacles, side });
        side = p.side;
        tx = p.x;
        ty = p.y;
      } else side = null;
      const k = first ? 1 : 1 - Math.exp(-dt * 16);
      first = false;
      x += (tx - x) * k;
      y += (ty - y) * k;
      if (Math.abs(tx - x) < 0.3) x = tx;
      if (Math.abs(ty - y) < 0.3) y = ty;
      el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      el.style.visibility = 'visible';
      if (line.current && dot.current) {
        const toRight = x + pw / 2 > (a?.x ?? 0);
        const ex = toRight ? x : x + pw;
        const ey = Math.max(y + rem * 1.9, Math.min(y + ph - rem * 1.9, a?.y ?? 0));
        const show = on && Math.abs(ex - a.x) > rem * 1.2;
        line.current.style.display = dot.current.style.display = show ? '' : 'none';
        if (show) {
          const s = toRight ? 1 : -1;
          line.current.setAttribute('d', `M${a.x + s * rem * 0.4} ${a.y}L${ex - s * rem * 1.1} ${ey}L${ex} ${ey}`);
          dot.current.setAttribute('cx', String(a.x));
          dot.current.setAttribute('cy', String(a.y));
          dot.current.setAttribute('r', String(rem * 0.28));
        }
      }
    });
  }, [id, state]);

  if (id == null) return null;
  return (
    <>
      <svg class="ev-h-sel__leader" aria-hidden="true"><path ref={line} /><circle ref={dot} /></svg>
      <div class="ev-h-sel__pos" ref={box} style={{ visibility: 'hidden' }}><Body /></div>
    </>
  );
}
