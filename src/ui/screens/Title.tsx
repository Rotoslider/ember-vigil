/** Title: logotype, main menu, profile summary, AI status, and what the Chorus remembers about you. */
import type { VNode } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { DIFFICULTIES } from '../../core/types';
import type { Screen } from '../../core/ui';
import { dailyId, dayKey } from '../../data';
import { Badge, KeyHint, NumberTicker, Panel, Portrait } from '../components';
import { Icon, MedalIcon } from '../icons';
import type { IconName } from '../icons';
import { cx, fmtCompact, fmtPct, useBridge } from '../lib';
import { BIOME, EmberField, Logo, SavedBattle, biomeStyle, currentDifficulty, medalCounts, missionBiome, nextMissionOf, useSpatialNav } from './parts';
import { isUnset } from './services/model';
import './title.css';

const MENU: [Screen, string, string, IconName][] = [
  ['campaign', 'Campaign', 'Thirteen Hearths, one song', 'campaign'],
  ['skirmish', 'Skirmish', 'A new world every time', 'skirmish'],
  ['expansions', 'Expansions', 'Campaigns written by ATLAS', 'expansion'],
  ['tech', 'Tech', 'Spend Insight on lasting upgrades', 'tech'],
  ['codex', 'Codex', 'Towers, the Chorus, the story so far', 'codex'],
  ['settings', 'Settings', 'Display, sound, intelligence', 'settings'],
  ['credits', 'Credits', 'Who keeps the lamps lit', 'info'],
];

function Memory({ lines }: { lines: string[] }): VNode {
  const { state } = useBridge();
  const [i, setI] = useState(0);
  const k = lines.length ? i % lines.length : 0;
  useEffect(() => {
    if (lines.length < 2) return;
    const t = setTimeout(() => setI((n) => n + 1), Math.max(7000, 2500 + (lines[k]?.length ?? 0) * 50)); // long memories need longer
    return () => clearTimeout(t);
  }, [lines, k]);
  return (
    <Panel class="ev-title__memory" tone="violet" reveal={8} revealFrom="right" kicker="Nemesis" title="The Chorus remembers"
      icon={<Icon name="memory" />} actions={lines.length > 0 && <Badge tone="violet">{lines.length} {lines.length === 1 ? 'memory' : 'memories'}</Badge>}>
      <div class="ev-row ev-gap-4 ev-start">
        <Portrait who="cantor" size={5.5} level={state.voiceLevel} />
        <div class="ev-col ev-gap-3 ev-grow">
          <p key={k} class="ev-title__quote">{lines[k] ?? 'It has not met you yet. It will be listening from the first shot.'}</p>
          {lines.length > 1 && <div class="ev-title__dots">{lines.map((l, n) => <i key={l} class={n === k ? 'is-on' : ''} />)}</div>}
        </div>
      </div>
    </Panel>
  );
}

export function Title(): VNode {
  const { state, commands: cmd } = useBridge();
  const ai = state.ai.value;
  const prof = state.profile.value;
  const job = state.expansion.value;
  const core = state.campaigns.value.find((c) => c.origin === 'core');
  const next = nextMissionOf(core, prof);
  const started = prof.completedMissions.length > 0;
  const biome = next ? missionBiome(core, next) : 'verdant';
  const medals = medalCounts(prof);
  const total = core?.missions.length ?? 0;
  const done = core ? core.missions.filter((m) => prof.completedMissions.includes(m.id)).length : 0;
  const today = dailyId(dayKey());
  const vigil = DIFFICULTIES.some((d) => prof.best[`${today}:${d}`]?.victory);
  const hints: Partial<Record<Screen, string>> = {
    expansions: job.status === 'writing' ? `ATLAS is writing, ${fmtPct(job.progress)}` : undefined,
    skirmish: started && !vigil ? "Today's vigil has not been held" : undefined,
  };
  useSpatialNav();
  const go = (): void => { if (next) cmd.openBriefing(next.id, currentDifficulty(prof)); else cmd.goto('campaign'); };
  return (
    <div class="ev-title">
      <EmberField count={70} />
      <Logo width={33} ignite class="ev-title__logo" />
      <nav class="ev-title__menu" aria-label="Main menu">
        <SavedBattle class="ev-title__saved ev-reveal ev-reveal--left" />
        <button type="button" class="ev-continue ev-hit ev-reveal ev-reveal--left" style={{ '--i': 5, ...biomeStyle(biome) }} data-nav-first
          onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('confirm'); go(); }}>
          <i class="ev-continue__bg" />
          <span class="ev-continue__play"><Icon name="play" size={1.5} /></span>
          <span class="ev-col ev-gap-1 ev-grow">
            <span class="ev-continue__label">{started ? 'Continue campaign' : 'Begin the vigil'}</span>
            {next && <span class="ev-continue__sub">{next.name} <i>·</i> {BIOME[biome].name}{started ? <> <i>·</i> Mission {next.index + 1} of {total}</> : null}</span>}
          </span>
          <Icon name="forward" size={1.5} class="ev-continue__go" />
        </button>
        {MENU.map(([s, label, hint, icon], i) => (
          <button key={s} type="button" class={cx('ev-menuitem ev-hit ev-reveal ev-reveal--left', s === 'expansions' && job.status === 'writing' && 'is-busy')} style={{ '--i': i + 6 }}
            onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); cmd.goto(s); }}>
            <Icon name={icon} size={1.375} />
            <span class="ev-menuitem__label">{label}</span>
            {s === 'skirmish' && hints.skirmish && <Badge tone="amber" dot>Today's vigil</Badge>}
            <span class="ev-menuitem__hint">{hints[s] ?? hint}</span>
          </button>
        ))}
      </nav>

      <div class="ev-title__top">
        <div class="ev-row ev-gap-2 ev-reveal ev-reveal--down" style={{ '--i': 6 }}>
          {([['Mind', 'llm', ai.model], ['Voices', 'tts', undefined], ['Hearing', 'stt', undefined]] as const).map(([n, id, detail]) => (
            <Badge key={n} tone={ai[id] ? 'green' : 'steel'} dot>{n} · {ai[id] ? detail ?? 'ready' : isUnset(ai, id) ? 'not set up' : 'offline'}</Badge>
          ))}
        </div>
        <Panel class="ev-title__profile" variant="thin" reveal={7} revealFrom="right" kicker="Warden on duty" title={prof.name} icon={<Icon name="profile" />}>
          <div class="ev-title__stats">
            {(['gold', 'silver', 'bronze'] as const).map((m) => <div key={m} class="ev-title__medal"><MedalIcon medal={m} size={2.25} /><b class="ev-t-num">{medals[m]}</b></div>)}
            <i class="ev-vrule" />
            <div class="ev-title__stat ev-tone-amber"><b class="ev-t-num ev-t-hi"><NumberTicker value={prof.insight} from={0} duration={1200} /></b><span class="ev-t-label">Insight</span></div>
            <div class="ev-title__stat"><b class="ev-t-num">{done}<small>/{total}</small></b><span class="ev-t-label">Hearths</span></div>
            <div class="ev-title__stat"><b class="ev-t-num">{fmtCompact(prof.stats.kills ?? 0)}</b><span class="ev-t-label">Silenced</span></div>
          </div>
        </Panel>
      </div>
      <Memory lines={state.nemesis.value} />
      <footer class={cx('ev-title__foot', 'ev-reveal ev-reveal--fade')} style={{ '--i': 14 }}>
        <KeyHint k="up" label="" /><KeyHint k="down" label="Navigate" /><KeyHint k="Enter" label="Select" />
      </footer>
    </div>
  );
}
