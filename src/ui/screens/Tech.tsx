/** Tech: four branches laid out as real dependency trees. Select a node, read it, research it with Insight. */
import type { VNode } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import type { TechDef } from '../../core/types';
import { Badge, Button, NumberTicker, ScreenShell } from '../components';
import { Icon } from '../icons';
import type { IconName } from '../icons';
import { cx, useBridge } from '../lib';
import type { Tone } from '../theme';
import { usePrimaryKey, useSpatialNav } from './parts';
import { place } from './parts/techLayout';
import type { Placed } from './parts/techLayout';
import './tech.css';

const BRANCH: { id: TechDef['branch']; name: string; line: string; icon: IconName; tone: Tone }[] = [
  { id: 'ordnance', name: 'Ordnance', line: 'Hit harder', icon: 'crosshair', tone: 'red' },
  { id: 'engineering', name: 'Engineering', line: 'Build cheaper', icon: 'build', tone: 'cyan' },
  { id: 'hearth', name: 'Hearth', line: 'Keep the light', icon: 'ember', tone: 'amber' },
  { id: 'command', name: 'Command', line: 'Act faster', icon: 'chorus', tone: 'green' },
];
type NodeState = 'owned' | 'ready' | 'poor' | 'locked';

export function Tech(): VNode {
  const { state, commands: cmd } = useBridge();
  const prof = state.profile.value;
  const tech = state.tech.value;
  const trees = useMemo(() => BRANCH.map((b) => ({ ...b, nodes: place(tech.filter((t) => t.branch === b.id)) })), [tech]);
  const stateOf = (t: TechDef): NodeState => prof.tech.includes(t.id) ? 'owned' : !(t.requires ?? []).every((r) => prof.tech.includes(r)) ? 'locked' : prof.insight < t.cost ? 'poor' : 'ready';
  const [picked, setSel] = useState<string | null>(null);
  const [just, setJust] = useState<string | null>(null);
  // the table may arrive after the screen, so always resolve to a node that exists
  const [first] = useState(() => tech.find((t) => stateOf(t) === 'ready')?.id);
  const cur = tech.find((t) => t.id === (picked ?? first)) ?? tech.find((t) => stateOf(t) === 'ready') ?? tech[0] ?? null;
  const sel = cur?.id ?? null;
  const cs = cur ? stateOf(cur) : 'locked';
  const tone = BRANCH.find((b) => b.id === cur?.branch)?.tone ?? 'cyan';
  const missing = (cur?.requires ?? []).filter((r) => !prof.tech.includes(r)).map((r) => tech.find((t) => t.id === r)?.name ?? r);
  const buy = (): void => {
    if (!cur) return;
    if (cs !== 'ready') { cmd.uiSound('error'); return; }
    cmd.uiSound('confirm');
    cmd.buyTech(cur.id);
    setJust(cur.id);
  };
  /** The focus alone selects a node, so pressing it with the keyboard (no click count) is the second step already. */
  const press = (t: TechDef, e: MouseEvent): void => {
    if (e.detail === 0 && t.id === sel && cs === 'ready') { buy(); return; }
    cmd.uiSound('click');
    setSel(t.id);
  };
  useSpatialNav();
  usePrimaryKey(buy);
  return (
    <ScreenShell title="Tech" kicker="Research" veil="heavy" onBack={() => cmd.goto('title')}
      aside={<div class="ev-tech__bank"><Icon name="insight" size={2} /><b class="ev-t-num"><NumberTicker value={prof.insight} flash /></b><span>Insight<small>Earned by holding Hearths</small></span></div>}
      actions={cur && (
        <div class={cx('ev-tech__bar', `ev-tone-${tone}`)}>
          <div class="ev-tech__pick"><b>{cur.name}</b><span>{cur.description}</span></div>
          {cs === 'owned' ? <Badge size="lg" tone="green" icon={<Icon name="check" />}>Researched</Badge>
            : cs === 'locked' ? <Badge size="lg" tone="steel" icon={<Icon name="lock" />}>Needs {missing.join(' and ')}</Badge>
              : <Button variant="primary" tone="amber" size="lg" keycap="Enter" sound={false} disabled={cs === 'poor'} icon={<Icon name="insight" />} onClick={buy}>{cs === 'poor' ? `${cur.cost - prof.insight} more Insight` : `Research for ${cur.cost}`}</Button>}
        </div>
      )}>
      <div class="ev-cols ev-tech__grid">
        {trees.map((b, bi) => {
          const rows = Math.max(1, ...b.nodes.map((n) => n.row + 1));
          const pos = (n: Placed): { x: number; y: number } => ({ x: n.x * 100, y: ((n.row + 0.5) / rows) * 100 });
          const owned = b.nodes.filter((n) => stateOf(n.t) === 'owned').length;
          return (
            <section key={b.id} class={cx('ev-tech__branch ev-reveal', `ev-tone-${b.tone}`)} style={{ '--i': bi }}>
              <header><Icon name={b.icon} size={2.25} /><span><b>{b.name}</b><small>{b.line}</small></span><em>{owned} of {b.nodes.length}</em></header>
              <div class="ev-tech__tree">
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  {b.nodes.flatMap((n) => (n.t.requires ?? []).map((r) => {
                    const p = b.nodes.find((q) => q.t.id === r);
                    if (!p) return null;
                    const a = pos(p);
                    const z = pos(n);
                    const my = z.y - 50 / rows;
                    return <path key={`${r}>${n.t.id}`} d={`M${a.x} ${a.y}V${my}H${z.x}V${z.y}`} class={cx(stateOf(n.t) === 'owned' && 'is-owned', stateOf(p.t) === 'owned' && 'is-live')} />;
                  }))}
                </svg>
                {b.nodes.map((n) => {
                  const s = stateOf(n.t);
                  const p = pos(n);
                  const wide = b.nodes.filter((q) => q.row === n.row).length === 1 && n.x === 0.5;
                  return (
                    <button key={n.t.id} type="button" class={cx('ev-tnode ev-hit', `is-${s}`, n.t.id === sel && 'is-sel', wide && 'is-wide', just === n.t.id && s === 'owned' && 'is-new')}
                      style={{ left: `${p.x}%`, top: `${p.y}%` }} aria-label={`${n.t.name}, ${s}`} data-nav-first={n.t.id === sel ? '' : undefined}
                      onPointerEnter={() => cmd.uiSound('hover')} onFocus={() => setSel(n.t.id)} onClick={(e) => press(n.t, e)} onDblClick={buy}>
                      <span class="ev-tnode__name">{n.t.name}</span>
                      <span class="ev-tnode__desc">{n.t.description}</span>
                      <span class="ev-tnode__foot">{s === 'owned' ? <><Icon name="check" />Researched</> : <><Icon name={s === 'locked' ? 'lock' : 'insight'} />{n.t.cost}{s === 'poor' && <small>{n.t.cost - prof.insight} short</small>}</>}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </ScreenShell>
  );
}
