/** Component gallery: every component and icon, on the mock bridge. /dev/ui.html?screen=gallery&tab=… */
import { render } from 'preact';
import type { ComponentChildren, VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { ABILITY_KINDS, DAMAGE_TYPES, ENEMY_KINDS, TOWER_KINDS } from '../../core/types';
import type { Medal, TargetingMode } from '../../core/types';
import type { UiBridge } from '../../core/ui';
import {
  Badge, Button, Divider, Field, IconButton, KeyHint, Keycap, Meter, Modal, NumberTicker, Panel, Portrait, RadialMeter, ScreenFx, ScreenShell,
  ScrollArea, SectionTitle, SegmentedControl, Select, Slider, Spinner, StatRow, Tabs, TextInput, ThinkingDots, Toaster, ToastStack, Toggle, Tooltip,
  TooltipCard, TypeText, cycleTab, toast,
} from '../components';
import type { TabDef } from '../components';
import {
  AbilityIcon, DamageIcon, EnemyIcon, ICON_NAMES, Icon, MedalIcon, SpeakerIcon, SpeedIcon, TargetingIcon, TARGETING_LABEL, TowerIcon,
} from '../icons';
import { BridgeContext, OverlayContext, useHotkey, useUiState } from '../lib';
import { SPEAKERS, TONES, installTheme } from '../theme';
import type { SpeakerId } from '../theme';
import { MOCK_TOWERS } from './mockData';
import './gallery.css';

type TabId = 'controls' | 'data' | 'icons' | 'portraits' | 'overlays';
const TABS: TabDef<TabId>[] = [
  { id: 'controls', label: 'Controls' }, { id: 'data', label: 'Data' }, { id: 'icons', label: 'Icons', badge: ICON_NAMES.length },
  { id: 'portraits', label: 'Portraits' }, { id: 'overlays', label: 'Overlays' },
];
const MODES: TargetingMode[] = ['first', 'last', 'strong', 'weak', 'carrier', 'near'];
const MEDALS: Medal[] = ['none', 'bronze', 'silver', 'gold'];

function Controls(): VNode {
  const [on, setOn] = useState(true);
  const [vol, setVol] = useState(0.65);
  const [q, setQ] = useState('ultra');
  const [mode, setMode] = useState<TargetingMode>('first');
  const [text, setText] = useState('');
  const quality = ['low', 'medium', 'high', 'ultra'].map((v) => ({ value: v, label: v, hint: v === 'ultra' ? 'RTX' : undefined }));
  return (
    <div class="ev-gal__cols">
      <Panel title="Buttons" kicker="01" reveal={0}>
        <div class="ev-col ev-gap-4">
          <div class="ev-row ev-gap-3 ev-wrap"><Button variant="primary" keycap="Enter">Launch</Button><Button keycap="N">Call wave</Button><Button variant="ghost">Cancel</Button><Button variant="danger" keycap="X">Sell</Button></div>
          <div class="ev-row ev-gap-3 ev-wrap"><Button size="sm">Small</Button><Button>Medium</Button><Button size="lg" variant="primary" tone="amber" icon={<Icon name="play" />}>Large</Button></div>
          <div class="ev-row ev-gap-3 ev-wrap"><Button active>Active</Button><Button disabled>Disabled</Button><Button variant="primary" disabled>Disabled</Button><Button busy>Busy</Button></div>
          <div class="ev-row ev-gap-3 ev-wrap">{TONES.map((t) => <Button key={t} size="sm" tone={t}>{t}</Button>)}</div>
          <div class="ev-row ev-gap-3">
            <IconButton icon={<Icon name="pause" />} label="Pause" keycap="P" /><IconButton icon={<Icon name="settings" />} label="Settings" active />
            <IconButton icon={<Icon name="mic" />} label="Talk" variant="primary" /><IconButton icon={<Icon name="sell" />} label="Sell" variant="danger" />
            <IconButton icon={<Icon name="codex" />} label="Codex" badge={3} /><IconButton icon={<Icon name="close" />} label="Close" variant="ghost" />
          </div>
          <Divider label="Keycaps" />
          <div class="ev-row ev-gap-3 ev-wrap"><Keycap k="Q" /><Keycap k="Space" /><Keycap k="shift+R" /><Keycap k="LMB" /><Keycap k="Esc" pressed /><KeyHint k="T" label="Targeting" /></div>
        </div>
      </Panel>
      <Panel title="Inputs" kicker="02" reveal={1}>
        <div class="ev-col ev-gap-4">
          <Field label="Voices" hint="Local TTS"><Toggle checked={on} onChange={setOn} showState aria-label="Voices" /></Field>
          <Field label="Locked"><Toggle checked={false} disabled onChange={() => undefined} aria-label="Locked" /></Field>
          <Field label="Volume"><Slider value={vol} min={0} max={1} step={0.01} ticks={10} format={(v) => `${Math.round(v * 100)}%`} onChange={setVol} /></Field>
          <Field label="Flux"><Slider value={vol * 100} tone="amber" min={0} max={100} onChange={(v) => setVol(v / 100)} /></Field>
          <Field label="Quality"><Select value={q} onChange={setQ} options={quality} /></Field>
          <Field label="Targeting"><SegmentedControl size="sm" value={mode} onChange={setMode} options={MODES.map((m) => ({ value: m, icon: <TargetingIcon mode={m} />, 'aria-label': TARGETING_LABEL[m] }))} /></Field>
          <TextInput block value={text} onInput={setText} icon={<Icon name="voice" />} placeholder="Ask VESTA…" trailing={<Keycap k="Enter" size="sm" />} />
          <TextInput block rows={3} value={text} onInput={setText} placeholder="A wish for ATLAS…" />
        </div>
      </Panel>
      <div class="ev-col ev-gap-4">
        <Panel title="Glass" kicker="03" icon={<Icon name="shield" />} reveal={2} scan actions={<Badge tone="green" dot pulse>Live</Badge>} footer={<span class="ev-t-body-sm ev-t-dim">Footer slot</span>}>
          <Panel variant="inset" cut="sm" pad="sm">Inset well</Panel>
        </Panel>
        <Panel variant="thin" tone="amber" cut="sm" pad="sm" glow reveal={3}>Thin · amber · glow</Panel>
        <Panel variant="solid" tone="violet" cut="lg" title="Solid" reveal={4}>Near-opaque</Panel>
        <Panel variant="bare" tone="red" corners="all" pad="sm" reveal={5}>Bare · all corners</Panel>
      </div>
    </div>
  );
}

function DataTab(): VNode {
  const [n, setN] = useState(12480);
  useEffect(() => {
    const t = setInterval(() => setN((v) => v + Math.round((Math.random() - 0.4) * 900)), 1500);
    return () => clearInterval(t);
  }, []);
  const f = (n % 5000) / 5000;
  return (
    <div class="ev-gal__cols">
      <Panel title="Meters" reveal={0}>
        <div class="ev-col ev-gap-4">
          <Meter value={0.72} label="Hull" valueText="72%" ticks /><Meter value={0.4} secondary={0.7} secondaryTone="cyan" tone="violet" size="lg" label="Seraph" ghost />
          <Meter value={6 / 8} segments={8} tone="amber" label="Cores" valueText="6/8" /><Meter value={f} tone="green" striped label="Survey" />
          <Meter value={0} indeterminate label="Listening" /><Meter value={0.18} tone="red" pulse label="Critical" size="xs" />
          <div class="ev-row ev-gap-4">
            <RadialMeter value={f} size={4}><span class="ev-t-num">{Math.round(f * 20)}</span></RadialMeter>
            <RadialMeter value={0.6} size={4} tone="amber" pie><AbilityIcon kind="overclock" size={2} /></RadialMeter>
            <RadialMeter value={0.3} size={4} tone="violet" thickness={0.375}><Icon name="chorus" size={1.75} /></RadialMeter>
          </div>
        </div>
      </Panel>
      <Panel title="Values" reveal={1}>
        <div class="ev-col ev-gap-3">
          <span class="ev-t-display ev-tone-amber ev-t-hi"><NumberTicker value={n} flash /></span>
          <div><StatRow icon={<Icon name="damage" />} label="Damage" value="48" next="72" /><StatRow icon={<Icon name="range" />} label="Range" value="7.5" unit="m" /><StatRow label="Interest" value="+4.1%" tone="amber" dense /></div>
          <div class="ev-row ev-gap-2 ev-wrap">{TONES.map((t) => <Badge key={t} tone={t}>{t}</Badge>)}</div>
          <div class="ev-row ev-gap-2 ev-wrap"><Badge variant="solid" tone="amber">Solid</Badge><Badge variant="outline">Outline</Badge><Badge dot pulse tone="red">Pulse</Badge><Badge size="lg" icon={<Icon name="insight" />} tone="amber">14</Badge></div>
          <div class="ev-row ev-gap-4"><Spinner /><ThinkingDots /><span class="ev-t-mono"><TypeText text="Surveying the northern ridge…" cps={24} /></span></div>
        </div>
      </Panel>
      <Panel title="Type" tone="amber" reveal={2}>
        <div class="ev-col ev-gap-3">
          <span class="ev-t-display">Display 34</span><span class="ev-t-title">Title 18</span><span class="ev-t-heading">Heading 15</span><span class="ev-t-label">Label 12 tracked</span>
          <p class="ev-t-body">Body: a Dart has core three; rail two has the angle.</p><p class="ev-t-body-sm ev-t-dim">Small body, dimmed for secondary copy.</p><span class="ev-t-mono">Mono 0123456789</span>
          <SectionTitle kicker="Chapter 3" aside={<Badge>5 missions</Badge>}>Section title</SectionTitle>
          <ScrollArea style={{ height: '7rem' }}><div class="ev-col ev-gap-2">{Array.from({ length: 14 }, (_, i) => <span key={i} class="ev-t-body-sm">Scroll line {i + 1}</span>)}</div></ScrollArea>
        </div>
      </Panel>
    </div>
  );
}

const Cell = ({ name, children }: { name: string; children: ComponentChildren }): VNode => <div class="ev-gal__icon">{children}<span>{name}</span></div>;

function Icons(): VNode {
  return (
    <div class="ev-col ev-gap-4">
      <div class="ev-cols" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--sp-4)' }}>
        <Panel title="Towers" reveal={0}><div class="ev-gal__icons">{TOWER_KINDS.map((k) => <Cell key={k} name={k}><TowerIcon kind={k} size={3} style={{ color: MOCK_TOWERS[k].color }} /></Cell>)}</div></Panel>
        <Panel title="Chorus" tone="violet" reveal={1}><div class="ev-gal__icons">{ENEMY_KINDS.map((k) => <Cell key={k} name={k}><EnemyIcon kind={k} size={3} /></Cell>)}</div></Panel>
      </div>
      <Panel title="Abilities · damage · targeting · medals · speakers · speed" tone="amber" reveal={2}>
        <div class="ev-gal__icons">
          {ABILITY_KINDS.map((k) => <Cell key={k} name={k}><AbilityIcon kind={k} size={2.5} /></Cell>)}
          {DAMAGE_TYPES.map((k) => <Cell key={k} name={k}><DamageIcon type={k} size={2} /></Cell>)}
          {MODES.map((k) => <Cell key={k} name={k}><TargetingIcon mode={k} size={2} /></Cell>)}
          {MEDALS.map((k) => <Cell key={k} name={k}><MedalIcon medal={k} size={2.5} /></Cell>)}
          {(Object.keys(SPEAKERS) as SpeakerId[]).map((k) => <Cell key={k} name={k}><SpeakerIcon who={k} size={2} /></Cell>)}
          {[1, 2, 4].map((k) => <Cell key={k} name={`${k}×`}><SpeedIcon speed={k} size={2} /></Cell>)}
        </div>
      </Panel>
      <Panel title="Glyphs" tone="steel" reveal={3}><div class="ev-gal__icons ev-gal__icons--sm">{ICON_NAMES.map((n) => <Cell key={n} name={n}><Icon name={n} size={1.5} /></Cell>)}</div></Panel>
    </div>
  );
}

function Portraits(): VNode {
  const { voiceLevel } = useUiState();
  const cast: SpeakerId[] = ['vesta', 'rook', 'atlas', 'cantor'];
  return (
    <div class="ev-col ev-gap-4">
      <Panel title="Speaking" reveal={0}><div class="ev-gal__portraits">{cast.map((w) => <Portrait key={w} who={w} size={15} level={0.75} label />)}</div></Panel>
      <Panel title="Idle · live voice level · small" tone="steel" reveal={1}>
        <div class="ev-row ev-gap-5 ev-end">
          {cast.map((w) => <Portrait key={w} who={w} size={8} speaking={false} />)}
          {(['system', 'warden'] as const).map((w) => <Portrait key={w} who={w} size={8} level={voiceLevel} />)}
          {cast.map((w) => <Portrait key={w} who={w} size={3} level={voiceLevel} />)}
        </div>
      </Panel>
    </div>
  );
}

function Overlays(): VNode {
  const [open, setOpen] = useState(false);
  return (
    <div class="ev-gal__cols">
      <Panel title="Modal & toasts" reveal={0}>
        <div class="ev-col ev-gap-3"><Button onClick={() => setOpen(true)}>Open modal</Button><Button tone="amber" onClick={() => toast('Core three is loose', { title: 'Hearth', level: 'warn' })}>Toast</Button></div>
        <Modal open={open} onClose={() => setOpen(false)} title="Abandon the vigil?" kicker="Mission 11" icon={<Icon name="warning" />} tone="amber"
          footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Stay</Button><Button variant="danger" onClick={() => setOpen(false)}>Abandon</Button></>}>
          <p class="ev-t-body">Progress since the last checkpoint is lost.</p>
        </Modal>
      </Panel>
      <Panel title="Alert stack" reveal={1}>
        <ToastStack align="start" items={[{ id: 1, text: 'Core taken — south lane', level: 'danger' }, { id: 2, text: 'Insufficient flux', level: 'warn' }, { id: 3, text: 'New contact: Shade', level: 'info' }, { id: 4, text: 'Core recovered', level: 'good' }]} />
      </Panel>
      <Panel title="Tooltips" reveal={2}>
        <div class="ev-row ev-gap-5" style={{ paddingTop: '1rem', paddingBottom: '13rem' }}>
          <Tooltip open placement="bottom-start" content={<TooltipCard title="Rail Mk II" kicker="Line pierce" icon={<TowerIcon kind="rail" />} keycap="5" aside={<><Icon name="flux" />320</>} footer="Hold Shift to place several"><StatRow dense label="Damage" value="180" /><StatRow dense label="Range" value="14" unit="m" /></TooltipCard>}><Button>Rich card</Button></Tooltip>
          <Tooltip content="Simple text tip" placement="top" open><Button size="sm">Simple</Button></Tooltip>
        </div>
      </Panel>
    </div>
  );
}

const VIEWS: Record<TabId, () => VNode> = { controls: Controls, data: DataTab, icons: Icons, portraits: Portraits, overlays: Overlays };

function Gallery({ initial }: { initial: TabId }): VNode {
  const [tab, setTab] = useState(initial);
  useHotkey('q', () => setTab(cycleTab(TABS, tab, -1)));
  useHotkey('e', () => setTab(cycleTab(TABS, tab, 1)));
  const View = VIEWS[tab];
  return (
    <ScreenShell title="Component gallery" kicker="Vigil OS // Design system" aside={<Tabs tabs={TABS} active={tab} onChange={setTab} keys={['Q', 'E']} />}>
      <ScrollArea class="ev-grow"><View key={tab} /></ScrollArea>
    </ScreenShell>
  );
}

function GalleryApp({ bridge, initial }: { bridge: UiBridge; initial: TabId }): VNode {
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  return (
    <BridgeContext.Provider value={bridge}>
      <div class="ev-root ev-tone-cyan">
        {overlay && <OverlayContext.Provider value={overlay}><Gallery initial={initial} /><Toaster /></OverlayContext.Provider>}
        <div class="ev-overlay-root" ref={setOverlay} />
        <ScreenFx />
      </div>
    </BridgeContext.Provider>
  );
}

export function mountGallery(root: HTMLElement, bridge: UiBridge, tab?: string): () => void {
  const uninstall = installTheme();
  root.style.pointerEvents = 'none';
  render(<GalleryApp bridge={bridge} initial={TABS.find((t) => t.id === tab)?.id ?? 'controls'} />, root);
  return () => {
    render(null, root);
    uninstall();
  };
}
