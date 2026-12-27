/** Debrief: medal ceremony, score, cores, after-action table, and what the Chorus was thinking. */
import type { VNode } from 'preact';
import { useEffect } from 'preact/hooks';
import type { DebriefData } from '../../core/ui';
import { ABILITIES, DIFFICULTY_SCORE_MULT, TOWERS, challengeCode, dailyStreak } from '../../data';
import { Badge, Button, NumberTicker, Panel, Portrait, ScreenShell, ScrollArea, StatRow, TypeText } from '../components';
import { AbilityIcon, Icon, MedalIcon, TowerIcon } from '../icons';
import { cx, fmtCompact, fmtInt, fmtTime, useBridge } from '../lib';
import { MEDAL_COLORS, speakerMeta } from '../theme';
import { DIFF_TONE, EmberField, cap, diffName, menuMemory, useNarration, Incoming, usePrimaryKey, useSpatialNav } from './parts';
import './debrief.css';

const MEDAL_NAME = { none: 'No medal', bronze: 'Bronze vigil', silver: 'Silver vigil', gold: 'Gold vigil' } as const;
const SOURCE = { llm: ['violet', 'Reasoned live'], heuristic: ['steel', 'Instinct'], script: ['steel', 'Rehearsed'] } as const;

function Lines({ d }: { d: DebriefData }): VNode | null {
  const { state, commands: cmd } = useBridge();
  // the first line waits for the medal
  const n = useNarration({ screen: 'debrief', id: d, lines: d.lines, delay: 1500, loop: true });
  const { line } = n;
  if (!line) return null;
  const s = speakerMeta(line.speaker);
  return (
    <button type="button" class={cx('ev-debrief__line ev-hit', `ev-tone-${s.tone}`)} aria-label="Next line"
      onClick={() => { cmd.uiSound('click'); n.next(); }}>
      <Portrait who={line.speaker} size={4.25} level={state.voiceLevel} speaking={n.voiced || n.phase === 'type'} />
      <span class="ev-col ev-gap-1 ev-grow">
        <span class="ev-row ev-gap-3"><span class="ev-t-label ev-t-tone">{s.name}</span>{d.lines.length > 1 && <span class="ev-debrief__of">{n.at + 1} of {d.lines.length}</span>}</span>
        <span class="ev-t-body ev-t-bright">{n.phase === 'read' ? line.text : n.phase === 'type' ? <TypeText key={n.key} text={line.text} cps={n.cps} onDone={n.onTyped} /> : <Incoming on={n.incoming} />}</span>
      </span>
    </button>
  );
}

export function Debrief(): VNode {
  const { state, commands: cmd } = useBridge();
  const d = state.debrief.value;
  useSpatialNav();
  useEffect(() => { if (d?.result.victory) menuMemory.missionId = null; }, [d]); // the map moves on to the next open mission
  const canNext = !!d?.result.victory && !!d.nextMissionId;
  const finale = !!d?.result.victory && !d.nextMissionId && state.campaigns.value.find((c) => c.origin === 'core')?.missions.at(-1)?.id === d.mission.id;
  const onward = canNext || finale;
  usePrimaryKey(() => { cmd.uiSound('confirm'); if (onward) cmd.nextMission(); else cmd.restartMission(); }, !!d);
  if (!d) return <ScreenShell title="Debrief" onBack={cmd.quitToMenu} backLabel="Menu" />;
  const r = d.result;
  const win = r.victory;
  const perfect = win && r.coresKept === r.coresTotal;
  const mc = MEDAL_COLORS[r.medal];
  const rows = d.towerStats.filter((t) => t.built > 0).sort((a, b) => b.damage - a.damage);
  const max = Math.max(1, ...rows.map((t) => t.damage));
  const sum = Math.max(1, rows.reduce((s, t) => s + t.damage, 0));
  const code = r.skirmish && !r.skirmish.daily ? challengeCode(r.skirmish) : null;
  const streak = r.skirmish?.daily && win ? dailyStreak(state.profile.value.best) : 0;
  const unlocks = d.unlocked.towers.length + d.unlocked.abilities.length > 0;
  return (
    <ScreenShell class={cx('ev-debrief', win ? 'is-win' : 'is-loss')} tone={win ? 'amber' : 'red'} veil="heavy" onBack={cmd.quitToMenu} backLabel="Menu"
      kicker={<>After action <i class="ev-debrief__sep" /> {d.mission.name}</>}
      title={<span class="ev-debrief__title">{win ? (perfect ? 'Every light holds' : 'The Ember holds') : 'The Hearth is dark'}</span>}
      aside={<div class="ev-row ev-gap-3"><Badge size="lg" tone={DIFF_TONE[r.difficulty]}>{diffName(r.difficulty)}</Badge><Badge size="lg" tone="steel" icon={<Icon name="clock" />}>{fmtTime(r.timeSec)}</Badge></div>}
      actions={<>
        {r.skirmish && <Button variant="secondary" size="lg" icon={<Icon name="skirmish" />} onClick={() => cmd.goto('skirmish')}>New skirmish</Button>}
        <Button variant={onward ? 'secondary' : 'primary'} tone={onward ? undefined : win ? 'amber' : 'red'} size="lg" icon={<Icon name="restart" />} keycap={onward ? undefined : 'Enter'} onClick={cmd.restartMission}>{win ? 'Play again' : 'Try again'}</Button>
        {onward && <Button variant="primary" tone="amber" size="lg" keycap="Enter" iconRight={<Icon name="forward" />} onClick={cmd.nextMission}>{finale ? 'To the ending' : 'Next mission'}</Button>}
      </>}>
      {win ? <EmberField count={60} burst={260} burstDelay={1.05} ox={0.155} oy={0.29} />
        : <EmberField count={34} color="120,120,130" hot="170,150,150" />}
      <div class="ev-cols ev-debrief__grid">
        {/* ceremony */}
        <section class="ev-debrief__stage">
          <div class="ev-debrief__medal" style={{ '--mh': mc.hi, '--mb': mc.base, '--ml': mc.lo }}>
            <i class="ev-debrief__rays" /><i class="ev-debrief__ring" /><i class="ev-debrief__ring ev-debrief__ring--b" />
            {win ? <MedalIcon medal={r.medal} size={13} class="ev-debrief__icon" /> : <Icon name="hearth" size={10.5} class="ev-debrief__icon ev-debrief__icon--dark" />}
          </div>
          <span class="ev-debrief__medalname" style={{ color: win ? mc.hi : undefined }}>{win ? MEDAL_NAME[r.medal] : 'All Embers taken'}</span>
          <div class="ev-debrief__score"><NumberTicker value={r.score} from={0} duration={2600} /></div>
          <span class="ev-t-label">Score</span>
          <div class="ev-debrief__cores" role="img" aria-label={`${r.coresKept} of ${r.coresTotal} cores kept`}>
            {Array.from({ length: r.coresTotal }, (_, i) => <i key={i} class={i < r.coresKept ? 'is-on' : ''} style={{ '--i': i }} />)}
          </div>
          <span class="ev-t-body"><b class="ev-t-bright">{r.coresKept} of {r.coresTotal}</b> cores in the housing</span>
          <Panel class="ev-debrief__break" variant="inset" tone="amber" cut="sm" pad="sm">
            <StatRow dense label="Waves cleared" value={fmtInt(r.wavesCleared)} />
            <StatRow dense label="Chorus silenced" value={fmtInt(r.kills)} />
            <StatRow dense label="Flux earned" value={fmtInt(r.fluxEarned)} />
            <StatRow dense label="Towers raised" value={fmtInt(r.towersBuilt)} />
            <StatRow dense label="Difficulty bonus" value={`×${DIFFICULTY_SCORE_MULT[r.difficulty].toFixed(2)}`} />
            {code && <StatRow dense label="Challenge code" value={<span class="ev-t-mono">{code}</span>} />}
            {streak > 0 && <StatRow dense label="Vigils in a row" value={fmtInt(streak)} />}
            <StatRow dense tone="amber" label="Insight gained" icon={<Icon name="insight" />} value={<span class="ev-t-hi">+{d.unlocked.insight}</span>} />
          </Panel>
        </section>

        {/* hardware */}
        <div class="ev-col ev-gap-4 ev-debrief__mid">
          <Lines d={d} />
          <Panel title="Hardware report" kicker="Filed by ROOK" icon={<Icon name="build" />} reveal={6} class="ev-grow" pad="none">
            <ScrollArea>
              <div class="ev-debrief__thead"><span>Tower</span><span>Damage</span><span>Share</span><span>Kills</span></div>
              {rows.length === 0 && <p class="ev-t-body ev-debrief__none">Nothing was built. The Chorus found this considerate.</p>}
              {rows.map((t, i) => (
                <div key={t.kind} class="ev-debrief__tower" style={{ '--c': TOWERS[t.kind].color, '--i': i, '--w': t.damage / max }}>
                  <TowerIcon kind={t.kind} size={2.125} />
                  <span class="ev-debrief__tname"><b>{TOWERS[t.kind].name}</b><small>×{t.built}</small></span>
                  {t.damage > 0 || TOWERS[t.kind].damageType ? <>
                    <span class="ev-t-num">{fmtCompact(t.damage)}</span><span class="ev-t-num ev-t-dim">{Math.round((t.damage / sum) * 100)}%</span><span class="ev-t-num">{fmtInt(t.kills)}</span>
                  </> : <span class="ev-debrief__support">Support</span>}
                  <i class="ev-debrief__bar" />
                </div>
              ))}
            </ScrollArea>
          </Panel>
          {unlocks && (
            <Panel title="New in the stores" tone="green" icon={<Icon name="unlock" />} reveal={8} glow scan>
              <div class="ev-row ev-gap-5 ev-wrap">
                {d.unlocked.towers.map((k) => <div key={k} class="ev-debrief__unlock"><TowerIcon kind={k} size={3} style={{ color: TOWERS[k].color }} /><span><b>{TOWERS[k].name}</b><small>{TOWERS[k].role}</small></span></div>)}
                {d.unlocked.abilities.map((k) => <div key={k} class="ev-debrief__unlock"><AbilityIcon kind={k} size={3} /><span><b>{ABILITIES[k].name}</b><small>Warden ability</small></span></div>)}
              </div>
            </Panel>
          )}
        </div>

        {/* the other side */}
        <Panel tone="violet" kicker="Intercepted" title="What the Chorus was thinking" icon={<Icon name="chorus" />} reveal={9} pad="none" class="ev-debrief__chorus"
          footer={d.nemesisNote ? (
            <div class="ev-debrief__note">
              <Portrait who="cantor" size={4} level={state.voiceLevel} speaking={state.menuSpeaking.value?.speaker === 'cantor'} />
              <div class="ev-col ev-gap-1 ev-grow"><span class="ev-t-label ev-t-hi">It will remember this</span><p>{d.nemesisNote}</p></div>
            </div>
          ) : undefined}>
          <ScrollArea>
            {d.chorusLog.length === 0 && <p class="ev-t-body ev-debrief__none">No signal was recovered from this battle.</p>}
            <ol class="ev-debrief__log">
              {d.chorusLog.map((c, i) => (
                <li key={`${c.wave}-${i}`} class="ev-reveal ev-reveal--right" style={{ '--i': i + 14 }}>
                  <span class="ev-debrief__wave ev-t-num">{c.wave}</span>
                  <div class="ev-col ev-gap-1">
                    <span class="ev-debrief__intent">{cap(c.intent)}</span>
                    <p>{c.reasoning}</p>
                    <span class={cx('ev-debrief__src', c.source === 'llm' && 'is-llm')}>{c.source === 'llm' && <Icon name="ai" />}{SOURCE[c.source][1]}</span>
                  </div>
                </li>
              ))}
            </ol>
          </ScrollArea>
        </Panel>
      </div>
    </ScreenShell>
  );
}
