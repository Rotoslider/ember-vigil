/** Codex: towers, the Chorus and lore. Text from src/content, numbers from src/data; unknown entries stay sealed. */
import type { VNode } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { DAMAGE_TYPES } from '../../core/types';
import type { EnemyDef, EnemyKind, TowerKind } from '../../core/types';
import { CODEX } from '../../content/codex';
import type { CodexEntry } from '../../content/types';
import { ENEMIES, TOWERS, towerPeakDps } from '../../data';
import { Badge, Meter, Panel, Portrait, ScreenShell, ScrollArea, StatRow, Tabs, cycleTab } from '../components';
import type { TabDef } from '../components';
import { DamageIcon, EnemyIcon, Icon, TowerIcon } from '../icons';
import { cx, fmtInt, useBridge, useHotkey } from '../lib';
import { cap, codexSet, useSpatialNav } from './parts';
import './codex.css';

type TabId = CodexEntry['category'];
const TABS: TabDef<TabId>[] = [
  { id: 'tower', label: 'Towers', icon: <Icon name="build" /> },
  { id: 'enemy', label: 'Chorus', icon: <Icon name="chorus" /> },
  { id: 'lore', label: 'Lore', icon: <Icon name="codex" /> },
];
let memory: { tab: TabId; id: Partial<Record<TabId, string>> } = { tab: 'tower', id: {} };

const MAX = (() => {
  const t = Object.values(TOWERS);
  const e = Object.values(ENEMIES).filter((x) => x.size !== 'boss');
  return { range: Math.max(...t.map((x) => x.levels[2].range)), dps: Math.max(...t.map((x) => towerPeakDps(x.kind, 2))), hp: Math.max(...e.map((x) => x.hp)), speed: Math.max(...e.map((x) => x.speed)), armor: Math.max(...e.map((x) => x.armor), 1), shield: Math.max(...e.map((x) => x.shield), 1) };
})();
const num = (n: number): string => (Number.isInteger(n) ? fmtInt(n) : n.toFixed(n < 10 ? 2 : 1).replace(/0$/, ''));

function Glyph({ e, size }: { e: CodexEntry; size: number }): VNode {
  return e.tower ? <TowerIcon kind={e.tower} size={size} /> : e.enemy ? <EnemyIcon kind={e.enemy} size={size} /> : <Icon name="codex" size={size} />;
}

function TowerStats({ kind }: { kind: TowerKind }): VNode {
  const t = TOWERS[kind];
  const row = (label: string, f: (l: number) => string | null): VNode | null => {
    const v = [0, 1, 2].map(f);
    return v.every((x) => x == null) ? null : <tr><th scope="row">{label}</th>{v.map((x, i) => <td key={i}>{x ?? '–'}</td>)}</tr>;
  };
  const L = t.levels;
  return (
    <>
      <div class="ev-row ev-gap-2 ev-wrap">
        {t.damageType ? <Badge size="lg" tone="cyan" icon={<DamageIcon type={t.damageType} />}>{t.damageType}</Badge> : <Badge size="lg" tone="green">Support</Badge>}
        {t.targets.ground && <Badge size="lg" tone="steel" icon={<Icon name="ground" />}>Ground</Badge>}
        {t.targets.air && <Badge size="lg" tone="steel" icon={<Icon name="air" />}>Air</Badge>}
      </div>
      <table class="ev-codex__marks">
        <thead><tr><td /><th scope="col">Mk I</th><th scope="col">Mk II</th><th scope="col">Mk III</th></tr></thead>
        <tbody>
          {row('Cost', (l) => fmtInt(L[l].cost))}
          {row('Damage', (l) => (L[l].damage > 0 ? num(L[l].damage) : null))}
          {row('Reload', (l) => (L[l].fireInterval > 0 && L[l].damage > 0 ? `${num(L[l].fireInterval)} s` : null))}
          {row('Range', (l) => `${num(L[l].range)} m`)}
          {row('Blast', (l) => (L[l].splash ? `${num(L[l].splash ?? 0)} m` : null))}
        </tbody>
      </table>
      {towerPeakDps(kind, 2) > 0 && <Meter size="sm" value={towerPeakDps(kind, 0) / MAX.dps} secondary={towerPeakDps(kind, 2) / MAX.dps} label="Damage per second" valueText={`${num(Math.round(towerPeakDps(kind, 0)))} to ${num(Math.round(towerPeakDps(kind, 2)))}`} />}
      <Meter size="sm" value={L[0].range / MAX.range} secondary={L[2].range / MAX.range} label="Reach" valueText={`${num(L[0].range)} to ${num(L[2].range)} m`} />
    </>
  );
}

function trait(a: EnemyDef['abilities'][number]): string {
  switch (a.type) {
    case 'shieldAura': return `Shields allies within ${a.radius} m`;
    case 'heal': return `Heals allies for ${a.hps} hull a second`;
    case 'cloak': return 'Invisible until revealed by a Beacon or at close range';
    case 'spawnOnDeath': return `Bursts into ${a.count} ${ENEMIES[a.kind].name}s when it dies`;
    case 'jamPulse': return `Jams towers within ${a.radius} m for ${a.duration} s`;
    case 'burrow': return 'Tunnels under the maze. Only Quake reaches it there';
    case 'bossPhases': return `${a.phases} phases, calls ${ENEMIES[a.summon].name}s for help`;
    case 'bombard': return `Bombards towers within ${a.radius} m`;
  }
}

function EnemyStats({ kind }: { kind: EnemyKind }): VNode {
  const e = ENEMIES[kind];
  return (
    <>
      <div class="ev-row ev-gap-2 ev-wrap">
        <Badge size="lg" tone="violet">{cap(e.size)}</Badge>
        <Badge size="lg" tone="steel" icon={<Icon name={e.flying ? 'air' : 'ground'} />}>{{ walk: 'Walks', hover: 'Hovers', fly: 'Flies', burrow: 'Burrows' }[e.locomotion]}</Badge>
        <Badge size="lg" tone="amber" icon={<Icon name="bounty" />}>{e.bounty} flux</Badge>
      </div>
      <Meter tone="violet" size="sm" value={e.hp / MAX.hp} label="Hull" valueText={fmtInt(e.hp)} />
      <Meter tone="violet" size="sm" value={e.speed / MAX.speed} label="Speed" valueText={`${num(e.speed)} m/s`} />
      <Meter tone="violet" size="sm" value={e.armor / MAX.armor} label="Armour" valueText={e.armor || 'None'} />
      <Meter tone="violet" size="sm" value={e.shield / MAX.shield} label="Shield" valueText={e.shield ? fmtInt(e.shield) : 'None'} />
      <StatRow label="Cores carried" value={e.carry || 'None'} />
      {e.abilities.map((a) => <p key={a.type} class="ev-codex__trait"><Icon name="elite" />{trait(a)}</p>)}
      <div class="ev-codex__resist">
        {DAMAGE_TYPES.map((t) => {
          const m = e.resist[t] ?? 1;
          return <div key={t} class={m > 1.05 ? 'is-weak' : m < 0.95 ? 'is-strong' : ''}><DamageIcon type={t} size={1.5} /><b>{Math.round(m * 100)}%</b><small>{cap(t)}</small></div>;
        })}
      </div>
    </>
  );
}

export function Codex(): VNode {
  const { state, commands: cmd } = useBridge();
  const prof = state.profile.value;
  const known = useMemo(() => {
    const s = codexSet(prof.codex);
    for (const t of prof.unlockedTowers) s.add(`tower.${t}`);
    // profiles written before the content module used short lore ids
    for (const k of ['vigil', 'chorus']) if (s.has(`lore.${k}`)) s.add(`lore.the_${k}`);
    if (s.has('lore.ember')) s.add('lore.embers');
    return s;
  }, [prof]);
  const [tab, setTabS] = useState<TabId>(memory.tab);
  const list = CODEX.filter((e) => e.category === tab);
  const firstKnown = (t: TabId): string => (CODEX.find((e) => e.category === t && known.has(e.id)) ?? CODEX.find((e) => e.category === t))?.id ?? '';
  const [id, setIdS] = useState<string>(() => memory.id[memory.tab] ?? firstKnown(memory.tab));
  const setTab = (t: TabId): void => { setTabS(t); setIdS(memory.id[t] ?? firstKnown(t)); memory = { ...memory, tab: t }; };
  const setId = (v: string): void => { setIdS(v); memory = { tab, id: { ...memory.id, [tab]: v } }; };
  const e = list.find((x) => x.id === id) ?? list[0];
  const open = !!e && known.has(e.id);
  const tone = tab === 'enemy' ? 'violet' : tab === 'lore' ? 'amber' : 'cyan';
  const color = e?.tower ? TOWERS[e.tower].color : tab === 'enemy' ? 'var(--violet-400)' : 'var(--amber-400)';
  const found = list.filter((x) => known.has(x.id)).length;
  useHotkey('q', () => setTab(cycleTab(TABS, tab, -1)));
  useHotkey('e', () => setTab(cycleTab(TABS, tab, 1)));
  useSpatialNav();
  useEffect(() => { document.querySelector('.ev-entry.is-on')?.scrollIntoView({ block: 'nearest' }); }, [id]);
  return (
    <ScreenShell class="ev-codex" title="Codex" kicker="The archive" tone={tone} veil="heavy" onBack={() => cmd.goto('title')} aside={<Tabs tabs={TABS} active={tab} onChange={setTab} keys={['Q', 'E']} tone={tone} />}>
      <div class="ev-cols ev-codex__grid">
        <Panel key={tab} pad="none" tone={tone} reveal={0} title={{ tower: 'Hardware', enemy: 'Field sightings', lore: 'Papers' }[tab]} actions={<span class="ev-t-body-sm">{found} of {list.length}</span>}>
          <ScrollArea>
            <div class="ev-codex__list">
              {list.map((x) => {
                const k = known.has(x.id);
                return (
                  <button key={x.id} type="button" class={cx('ev-entry ev-hit', x.id === e?.id && 'is-on', !k && 'is-sealed')} style={{ '--c': x.tower ? TOWERS[x.tower].color : color }} data-nav-first={x.id === e?.id ? '' : undefined}
                    onPointerEnter={() => cmd.uiSound('hover')} onFocus={() => setId(x.id)} onClick={() => { cmd.uiSound('click'); setId(x.id); }}>
                    {k ? <Glyph e={x} size={2.25} /> : <Icon name="lock" size={1.375} />}
                    <span><b>{k ? x.title : 'Not recorded'}</b>{k && <small>{x.subtitle}</small>}</span>
                  </button>
                );
              })}
            </div>
          </ScrollArea>
        </Panel>

        {e && open ? (
          <section key={e.id} class={cx('ev-codex__page', tab === 'lore' && 'is-lore')} style={{ '--c': color }}>
            {tab !== 'lore' && (
              <div class="ev-codex__stage ev-reveal ev-reveal--fade">
                <i class="ev-codex__beam" /><i class="ev-codex__disc" /><i class="ev-codex__disc ev-codex__disc--b" />
                <Glyph e={e} size={15} />
              </div>
            )}
            <Panel class="ev-codex__text" tone={tone} variant="glass" pad="none" reveal={1}>
              <ScrollArea>
                <article>
                  <h2>{e.title}</h2>
                  <p class="ev-codex__sub">{e.subtitle}</p>
                  {e.body.map((p, i) => <p key={i} class="ev-codex__p">{p}</p>)}
                  <footer>{(['ROOK', 'VESTA', 'ATLAS'] as const).filter((n) => e.author === n).map((n) => <Portrait key={n} who={n.toLowerCase() as 'rook'} size={3} level={0} />)}<span>{['ROOK', 'VESTA', 'ATLAS'].includes(e.author) ? `Filed by ${e.author}` : e.author}</span></footer>
                </article>
              </ScrollArea>
            </Panel>
          </section>
        ) : (
          <section class="ev-codex__sealed"><Icon name="lock" size={5} /><b>Not recorded yet</b><p>{tab === 'tower' ? 'Win missions to receive this pattern from the stores.' : tab === 'enemy' ? 'Win the mission where it first appears, and it will be filed here.' : 'Hold more Hearths and the paper will turn up.'}</p></section>
        )}

        {e && open && tab !== 'lore' && (
          <Panel key={`s${e.id}`} class="ev-codex__stats" tone={tone} title="Specification" icon={<Icon name="info" />} reveal={2} revealFrom="right" pad="none">
            <ScrollArea><div class="ev-col ev-gap-4 ev-codex__statpad">{e.tower ? <TowerStats kind={e.tower} /> : e.enemy ? <EnemyStats kind={e.enemy} /> : null}</div></ScrollArea>
          </Panel>
        )}
      </div>
    </ScreenShell>
  );
}
