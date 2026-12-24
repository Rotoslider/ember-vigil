/** Briefing: the crew talks you through the mission as live comms, beside the map, new intel and rules. */
import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { DAMAGE_TYPES } from '../../core/types';
import type { EnemyDef, EnemyKind, TowerKind } from '../../core/types';
import { DIFFICULTY, ENEMIES, TOWERS } from '../../data';
import { Badge, Button, KeyHint, Panel, Portrait, ScreenShell, ScrollArea, Tooltip, TypeText } from '../components';
import { DamageIcon, EnemyIcon, Icon, MedalIcon, TowerIcon } from '../icons';
import { cx, fmtInt, onFrame, useBridge, useHotkey } from '../lib';
import { SPEAKERS } from '../theme';
import { BIOME, DIFF_TONE, MapPreview, Planet, biomeStyle, cap, usePrimaryKey, useSpatialNav } from './parts';
import './briefing.css';

function weakness(e: EnemyDef): string {
  const w = DAMAGE_TYPES.filter((t) => (e.resist[t] ?? 1) > 1.05);
  return w.length ? `Weak to ${w.join(', ')}` : e.flying ? 'Flies over the maze' : 'No clear weakness';
}
const NewTower = ({ kind }: { kind: TowerKind }): VNode => {
  const t = TOWERS[kind];
  return (
    <div class="ev-intel" style={{ '--c': t.color }}>
      <span class="ev-intel__icon"><TowerIcon kind={kind} size={3} /></span>
      <span class="ev-col ev-gap-1 ev-grow"><b>{t.name}</b><small>{t.role}</small></span>
      <span class="ev-intel__cost"><Icon name="flux" />{t.levels[0].cost}</span>
      {t.damageType && <DamageIcon type={t.damageType} size={1.25} class="ev-intel__type" />}
    </div>
  );
};
const NewEnemy = ({ kind }: { kind: EnemyKind }): VNode => {
  const e = ENEMIES[kind];
  return (
    <div class="ev-intel ev-intel--foe" style={{ '--c': 'var(--violet-400)' }}>
      <span class="ev-intel__icon"><EnemyIcon kind={kind} size={3} /></span>
      <span class="ev-col ev-gap-1 ev-grow"><b>{e.name}</b><small>{weakness(e)}</small></span>
    </div>
  );
};

export function Briefing(): VNode {
  const { state, commands: cmd } = useBridge();
  const b = state.briefing.value;
  const lines = b?.mission.briefing ?? [];
  const [at, setAt] = useState(0);
  const [typed, setTyped] = useState(false);
  const last = at >= lines.length - 1;
  const text = lines[at]?.text ?? '';
  const mid = b?.mission.id;
  useEffect(() => { setAt(0); setTyped(false); }, [mid]);
  const next = (): void => {
    if (!typed) { setTyped(true); return; } // first press completes the line
    if (last) return;
    setTyped(false);
    setAt(at + 1);
  };
  // Move on by itself once the line has had time to be read AND the voice has been quiet for a moment.
  useEffect(() => {
    if (last || !lines.length) return;
    const start = performance.now();
    let spoke = start;
    let fired = false; // frames keep coming until the re-render lands: never advance twice
    const min = 1600 + text.length * 52;
    return onFrame(() => {
      const now = performance.now();
      if (state.voiceLevel.peek() > 0.02) spoke = now;
      const t = now - start;
      if (fired || t < min || (now - spoke < 900 && t < min + 14000)) return;
      fired = true;
      setTyped(false);
      setAt((n) => Math.min(n + 1, lines.length - 1));
    });
  }, [at, last, text, lines.length]);
  const launch = (): void => { if (b) cmd.startMission(b.mission.id, b.difficulty); };
  useSpatialNav();
  usePrimaryKey(() => { cmd.uiSound('confirm'); launch(); }, !!b);
  useHotkey('Space', () => { cmd.uiSound('click'); next(); });
  const isCore = state.campaigns.value.some((c) => c.origin === 'core' && c.missions.some((m) => m.id === mid));
  const back = (): void => cmd.goto(isCore ? 'campaign' : 'expansions');
  if (!b) return <ScreenShell title="Briefing" onBack={() => cmd.goto('campaign')} />;
  const m = b.mission;
  const biome = m.map.biome;
  const line = lines[at];
  const sp = line ? SPEAKERS[line.speaker] : SPEAKERS.system;
  const muts = (m.mutators ?? []).map((id) => state.mutators.value.find((x) => x.id === id) ?? { id, name: cap(id), description: '' });
  const intel = b.newTowers.length + b.newEnemies.length > 0;
  const def = DIFFICULTY[b.difficulty];
  return (
    <ScreenShell class="ev-brief" title={m.name} kicker="Mission briefing" subtitle={m.subtitle} onBack={back}
      hints={!last && <KeyHint k="Space" label="Next line" />}
      actions={<Button variant="primary" tone="amber" size="lg" keycap="Enter" icon={<Icon name="play" />} onClick={launch}>Launch mission</Button>}>
      <div class="ev-brief__planet" style={biomeStyle(biome)}><Planet biome={biome} size={62} /></div>
      <div class="ev-cols ev-brief__grid" style={biomeStyle(biome)}>
        <section class="ev-brief__comms">
          {line && (
            <button type="button" class={cx('ev-brief__live ev-hit', `ev-tone-${sp.tone}`)} aria-label="Next line" onClick={() => { cmd.uiSound('click'); next(); }}>
              <Portrait key={line.speaker} who={line.speaker} size={13} level={state.voiceLevel} class="ev-brief__face" />
              <span class="ev-brief__speech">
                <span class="ev-brief__who"><b>{sp.name}</b><small>{sp.role}</small></span>
                <span class={cx('ev-brief__text', text.length > 210 && 'is-long')}>{typed ? text : <TypeText key={at} text={text} cps={48} onDone={() => setTyped(true)} />}</span>
              </span>
              {!last && typed && <span class="ev-brief__more"><Icon name="forward" /></span>}
            </button>
          )}
          {at > 0 && <Panel class="ev-brief__log" variant="thin" title="Earlier" icon={<Icon name="voice" />} pad="none" reveal={0}
            actions={<span class="ev-t-body-sm ev-t-mute">{Math.min(at + 1, lines.length)} of {lines.length}</span>}>
            <ScrollArea stickBottom>
              {lines.slice(0, at).map((l, i) => (
                <div key={i} class={cx('ev-brief__past', `ev-tone-${SPEAKERS[l.speaker].tone}`)}>
                  <span>{SPEAKERS[l.speaker].name}</span><p>{l.text}</p>
                </div>
              ))}
            </ScrollArea>
          </Panel>}
        </section>

        <div class="ev-col ev-gap-4 ev-brief__side">
          <Panel pad="none" reveal={2} revealFrom="right" class="ev-brief__map">
            <MapPreview map={m.map} />
            <div class="ev-brief__facts">
              <span><b class="ev-brief__bio">{BIOME[biome].name}</b>{m.map.name && m.map.name !== m.name ? m.map.name : 'Survey map'}</span>
              {m.waves.length > 0 && <span><b>{m.waves.length}</b>waves</span>}
              <span><b>{Math.max(1, m.map.coreCount + def.coreDelta)}</b>cores</span>
              <span><b>{fmtInt(m.startFlux * def.startFlux)}</b>flux</span>
              <span><b>{m.map.entrances.length}</b>{m.map.entrances.length === 1 ? 'gate' : 'gates'}</span>
            </div>
          </Panel>
          {intel && (
            <Panel title="New this mission" tone="amber" icon={<Icon name="info" />} reveal={3} revealFrom="right" pad="none" class="ev-brief__intel">
              <ScrollArea>
                {b.newTowers.map((k) => <NewTower key={k} kind={k} />)}
                {b.newEnemies.map((k) => <NewEnemy key={k} kind={k} />)}
              </ScrollArea>
            </Panel>
          )}
          <Panel variant="thin" reveal={4} revealFrom="right" pad="md" tone={DIFF_TONE[b.difficulty]}>
            <div class="ev-row ev-gap-4">
              <div class="ev-col ev-gap-1 ev-grow">
                <span class={`ev-brief__diff ev-tone-${DIFF_TONE[b.difficulty]}`}>{def.name}</span>
                <span class="ev-t-body-sm">{b.best ? <>Best score {fmtInt(b.best.score)}, {b.best.coresKept} of {b.best.coresTotal} cores</> : 'No record yet'}</span>
              </div>
              <MedalIcon medal={b.best?.medal ?? 'none'} size={2.75} />
            </div>
            {muts.length > 0 && <div class="ev-row ev-gap-2 ev-wrap ev-brief__muts">{muts.map((x) => <Tooltip key={x.id} content={x.description}><Badge tone="violet" size="lg" icon={<Icon name="mutator" />}>{x.name}</Badge></Tooltip>)}</div>}
          </Panel>
        </div>
      </div>
    </ScreenShell>
  );
}
