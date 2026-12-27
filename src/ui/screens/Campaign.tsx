/** Campaign: sector map of five worlds with mission stations along the route, chapter strip, and a mission card. */
import type { VNode } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { DIFFICULTIES } from '../../core/types';
import type { CampaignDef, Medal } from '../../core/types';
import { Badge, Button, Panel, ScreenShell, StatRow } from '../components';
import { Icon, MedalIcon } from '../icons';
import { cx, fmtInt, fmtRoman, fmtTime, useBridge } from '../lib';
import { DIFFICULTY, insightReward } from '../../data';
import { BIOME, DIFF_LIST, DIFF_TONE, MapPreview, Planet, bestMedal, biomeStyle, chooseDifficulty, currentDifficulty, menuMemory, missionBiome, missionStatus, nextMissionOf, openingOf, usePrimaryKey, useSpatialNav, SavedBattle } from './parts';
import type { MissionStatus } from './parts';
import './campaign.css';

/** Map space is 1000 × 520; chapters alternate low / high along the sector. */
const MW = 1000;
const MH = 520;
interface Node { id: string; index: number; chapter: number; x: number; y: number; status: MissionStatus; medal: Medal }

function layout(c: CampaignDef): { x: number; y: number }[] {
  const n = c.chapters.length;
  return c.chapters.map((_, i) => ({ x: n === 1 ? MW / 2 : 112 + (i * (MW - 224)) / (n - 1), y: i % 2 ? 160 : 355 }));
}

export function Campaign(): VNode {
  const { state, commands: cmd } = useBridge();
  const c = state.campaigns.value.find((x) => x.origin === 'core');
  const prof = state.profile.value;
  const [diff, setDiffState] = useState(() => currentDifficulty(prof));
  const [sel, setSelState] = useState<string | null>(() => menuMemory.missionId ?? nextMissionOf(c, prof)?.id ?? null);
  const setSel = (id: string): void => { menuMemory.missionId = id; setSelState(id); };
  const setDiff = (d: typeof diff): void => { chooseDifficulty(d); setDiffState(d); };
  useEffect(() => { if (!sel && c) setSelState(nextMissionOf(c, prof)?.id ?? null); }, [c]);
  useSpatialNav();

  const anchors = useMemo(() => (c ? layout(c) : []), [c]);
  const nodes = useMemo<Node[]>(() => {
    if (!c) return [];
    return c.chapters.flatMap((ch, ci) => ch.missions.map((id, k) => {
      const n = ch.missions.length;
      const index = c.missions.findIndex((m) => m.id === id);
      const up = ci % 2 ? 1 : -1;
      return {
        id, index, chapter: ci,
        x: anchors[ci].x + (k - (n - 1) / 2) * (n > 3 ? 240 / n : 80),
        y: anchors[ci].y + up * ((k - (n - 1) / 2) * 38) + (n > 2 && k > 0 && k < n - 1 ? 8 : 0),
        status: missionStatus(c, prof, index), medal: bestMedal(prof, id),
      };
    })).filter((n) => n.index >= 0);
  }, [c, prof, anchors]);

  const node = nodes.find((n) => n.id === sel) ?? nodes[0];
  const m = node && c ? c.missions[node.index] : null;
  const open = node?.status !== 'locked';
  const biome = c && m ? missionBiome(c, m) : 'verdant';
  const best = m ? prof.best[`${m.id}:${diff}`] : undefined;
  const brief = (): void => { if (m && open) cmd.openBriefing(m.id, diff); };
  usePrimaryKey(() => { cmd.uiSound('confirm'); brief(); }, !!m && open);
  const def = DIFF_LIST.find((d) => d.id === diff) ?? DIFF_LIST[1];

  // the archive opens a moment after the menus do
  if (!state.campaigns.value.length) return <ScreenShell title="Campaign" onBack={() => cmd.goto('title')}><Panel class="ev-camp__empty" title="Opening the mission archive"><p class="ev-t-body">One moment, Warden.</p></Panel></ScreenShell>;
  if (!c || !c.missions.length) {
    return <ScreenShell title="Campaign" onBack={() => cmd.goto('title')}><Panel class="ev-camp__empty" title="No campaign data"><p class="ev-t-body">The mission archive did not load. Return to the menu and try again.</p></Panel></ScreenShell>;
  }
  const seg = (a: Node, b: Node): string => {
    const mx = (a.x + b.x) / 2;
    return a.chapter === b.chapter ? `M${a.x} ${a.y}L${b.x} ${b.y}` : `M${a.x} ${a.y}C${mx} ${a.y} ${mx} ${b.y} ${b.x} ${b.y}`;
  };
  return (
    <ScreenShell class="ev-camp" title={c.name} kicker="Campaign" subtitle={c.blurb} veil="heavy" onBack={() => cmd.goto('title')} aside={<SavedBattle only="campaign" />}
      actions={<Button variant="primary" tone="amber" size="lg" keycap="Enter" iconRight={<Icon name="forward" />} disabled={!open} onClick={brief}>Open briefing</Button>}>
      <div class="ev-cols ev-camp__grid">
        <div class="ev-col ev-gap-4">
          <div class="ev-camp__map ev-reveal ev-reveal--fade">
            {c.chapters.map((ch, i) => (
              <div key={ch.id} class={cx('ev-camp__world', node?.chapter === i && 'is-on', nodes.find((n) => n.chapter === i)?.status === 'locked' && 'is-locked')}
                style={{ left: `${(anchors[i].x / MW) * 100}%`, top: `${(anchors[i].y / MH) * 100}%`, ...biomeStyle(ch.biome) }}>
                <i class="ev-camp__orbit" /><Planet biome={ch.biome} size={22} />
              </div>
            ))}
            <svg class="ev-camp__route" viewBox={`0 0 ${MW} ${MH}`} preserveAspectRatio="none" aria-hidden="true">
              {nodes.slice(1).map((n, i) => {
                const lit = n.status !== 'locked';
                return <g key={n.id}><path d={seg(nodes[i], n)} class={cx('ev-camp__seg', lit && 'is-lit')} />{lit && <path d={seg(nodes[i], n)} class="ev-camp__flow" />}</g>;
              })}
            </svg>
            {nodes.map((n, i) => (
              <button key={n.id} type="button" class={cx('ev-node ev-hit', `is-${n.status}`, n.id === node?.id && 'is-sel')} data-nav-first={n.id === node?.id ? '' : undefined}
                style={{ left: `${(n.x / MW) * 100}%`, top: `${(n.y / MH) * 100}%`, '--i': i, ...biomeStyle(c.chapters[n.chapter].biome) }}
                aria-label={`${c.missions[n.index].name}, ${n.status}`} onPointerEnter={() => cmd.uiSound('hover')}
                onClick={() => { cmd.uiSound('click'); setSel(n.id); }} onDblClick={() => { if (n.status !== 'locked') cmd.openBriefing(n.id, diff); }}>
                <span class="ev-node__gem"><i />{n.status === 'locked' ? <Icon name="lock" size={0.9} /> : <b>{n.index + 1}</b>}</span>
                <span class="ev-node__name">{c.missions[n.index].name}</span>
                {n.medal !== 'none' && <MedalIcon medal={n.medal} size={1.375} class="ev-node__medal" />}
              </button>
            ))}
          </div>
          <div class="ev-camp__chapters">
            {c.chapters.map((ch, i) => {
              const list = nodes.filter((n) => n.chapter === i);
              const done = list.filter((n) => n.status === 'done').length;
              const locked = list[0]?.status === 'locked';
              return (
                <button key={ch.id} type="button" class={cx('ev-chapter ev-hit', node?.chapter === i && 'is-on', locked && 'is-locked')} style={biomeStyle(ch.biome)}
                  onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); const t = list.find((n) => n.status === 'open') ?? list[0]; if (t) setSel(t.id); }}>
                  <span class="ev-chapter__no">{fmtRoman(ch.id)}</span>
                  <span class="ev-col ev-gap-2 ev-grow"><b>{ch.name}</b><span class="ev-chapter__pips">{list.map((n) => <i key={n.id} class={`is-${n.status}`} />)}<small>{locked ? 'Locked' : `${done} of ${list.length}`}</small></span></span>
                </button>
              );
            })}
          </div>
        </div>

        {m && node && (
          <Panel class="ev-camp__card" pad="none" reveal={2} revealFrom="right" style={biomeStyle(biome)}>
            <div class="ev-camp__head">
              <MapPreview key={m.id} map={m.map} class="ev-camp__preview" />
              <span class="ev-camp__tag">{BIOME[biome].name}</span>
            </div>
            <div class="ev-camp__body">
              <span class="ev-t-label ev-camp__bio">Chapter {fmtRoman(m.chapter)}, mission {m.index + 1}</span>
              <h2 class="ev-t-display">{m.name}</h2>
              <p class="ev-t-body">{m.subtitle ?? c.chapters[node.chapter].blurb}</p>
              <div class="ev-camp__facts">
                {m.waves.length > 0 && <span><Icon name="wave" /><b>{m.waves.length}</b> waves</span>}
                <span><Icon name="ember" /><b>{openingOf(m, diff, prof.tech).cores}</b> cores</span>
                <span><Icon name="insight" /><b>{insightReward({ base: m.insightReward, medal: 'gold', difficulty: diff, firstClear: !best?.victory })}</b> Insight for gold</span>
              </div>
              <div class="ev-camp__medals" role="group" aria-label="Difficulty">
                {DIFFICULTIES.map((d) => (
                  <button key={d} type="button" aria-pressed={d === diff} class={cx('ev-hit', `ev-tone-${DIFF_TONE[d]}`, d === diff && 'is-on')}
                    onPointerEnter={() => cmd.uiSound('hover')} onClick={() => { cmd.uiSound('click'); setDiff(d); }}>
                    <MedalIcon medal={prof.best[`${m.id}:${d}`]?.medal ?? 'none'} size={2.5} /><span>{DIFFICULTY[d].name}</span>
                  </button>
                ))}
              </div>
              <p class="ev-t-body-sm ev-camp__diff">{def.description}</p>
              <div class="ev-camp__best">
                {!open ? <Badge tone="steel" size="lg" icon={<Icon name="lock" />}>Win {c.missions[node.index - 1]?.name ?? 'the previous mission'} first</Badge>
                  : best ? <>
                    <StatRow dense label="Best score" value={fmtInt(best.score)} tone="amber" /><StatRow dense label="Cores kept" value={`${best.coresKept} of ${best.coresTotal}`} /><StatRow dense label="Time" value={fmtTime(best.timeSec)} />
                  </> : <span class="ev-t-body-sm ev-t-mute">No record on {def.name} yet.</span>}
              </div>
            </div>
          </Panel>
        )}
      </div>
    </ScreenShell>
  );
}
