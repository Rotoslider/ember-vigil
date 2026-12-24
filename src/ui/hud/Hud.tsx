/**
 * HUD — STUB. A compact but working in-mission HUD built only from the design system, so the
 * `mission` screen is usable and shows how to wire signals + commands. The HUD engineer replaces
 * this file (and owns src/ui/hud/**). Layout: top bar (wave · resources · speed), alerts, boss bar,
 * comms (bottom-left), build bar + abilities (bottom-centre), selection (right), pause modal.
 */
import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import type { HudState } from '../../core/ui';
import {
  AlertStack, Badge, Button, IconButton, Keycap, Meter, Modal, NumberTicker, Panel, Portrait, RadialMeter, ScrollArea, SegmentedControl, StatRow,
  TextInput, ThinkingDots, Tooltip, TooltipCard,
} from '../components';
import { AbilityIcon, EnemyIcon, Icon, SpeedIcon, TargetingIcon, TARGETING_LABEL, TowerIcon } from '../icons';
import { cx, fmtCountdown, fmtInt, fmtMark, fmtTime, useBridge, useHotkey } from '../lib';
import { SPEAKERS } from '../theme';
import './hud.css';

function TopBar({ hud }: { hud: HudState }): VNode {
  const { commands: cmd } = useBridge();
  const w = hud.wave;
  const coresAtRisk = hud.cores.loose + hud.cores.carried;
  return (
    <div class="ev-hud__top">
      <Panel variant="thin" cut="md" corners="br" pad="sm" tone="violet" class="ev-hud__wave" reveal={0} revealFrom="down">
        <div class="ev-row ev-gap-3">
          <div class="ev-col ev-gap-0">
            <span class="ev-t-label ev-t-tone">Wave</span>
            <span class="ev-t-num ev-hud__big">{w.index}<span class="ev-t-mute ev-hud__of">/{w.total || '∞'}</span></span>
          </div>
          <i class="ev-vrule" />
          <div class="ev-col ev-gap-1 ev-grow">
            <span class="ev-t-label">{w.inProgress ? `${w.enemiesRemaining} hostiles` : 'Next wave'}</span>
            <div class="ev-row ev-gap-2 ev-hud__preview">
              {w.preview.map((p) => (
                <Tooltip key={p.kind} placement="bottom" tone="violet" content={`${p.count}× ${p.kind}${p.elite ? ' (elite)' : ''}`}>
                  <span class={cx('ev-hud__unit ev-hit', p.elite && 'is-elite')}><EnemyIcon kind={p.kind} /><b>{p.count}</b></span>
                </Tooltip>
              ))}
            </div>
          </div>
          {!w.inProgress && (
            <Button variant="primary" tone="amber" size="sm" keycap="N" disabled={!w.canCallEarly} onClick={cmd.callNextWave}>
              {fmtCountdown(w.countdown)}s · +{w.earlyBonus}
            </Button>
          )}
        </div>
      </Panel>

      <Panel variant="thin" cut="md" corners="bottom" pad="sm" class="ev-hud__res" reveal={1} revealFrom="down">
        <div class="ev-row ev-gap-5">
          <div class="ev-row ev-gap-2 ev-tone-amber">
            <Icon name="flux" class="ev-hud__res-icon ev-t-tone" />
            <div class="ev-col ev-gap-0">
              <span class="ev-t-label">Flux · +{(hud.interestRate * 100).toFixed(1)}%</span>
              <NumberTicker value={hud.flux} flash class="ev-t-num ev-hud__big ev-t-hi" />
            </div>
          </div>
          <i class="ev-vrule" />
          <div class="ev-row ev-gap-2 ev-tone-amber">
            <Icon name="ember" class="ev-hud__res-icon ev-t-tone" />
            <div class="ev-col ev-gap-1">
              <span class="ev-t-label">Cores {hud.cores.home}/{hud.cores.total}{coresAtRisk > 0 && <span class="ev-hud__risk"> · {coresAtRisk} at risk</span>}</span>
              <Meter value={hud.cores.home / hud.cores.total} segments={hud.cores.total} tone={hud.cores.home <= 2 ? 'red' : 'amber'} size="md" pulse={hud.cores.home <= 2} style={{ width: '9rem' }} />
            </div>
          </div>
          <i class="ev-vrule" />
          <div class="ev-col ev-gap-0">
            <span class="ev-t-label">Score</span>
            <NumberTicker value={hud.score} class="ev-t-num ev-hud__mid" />
          </div>
          <div class="ev-col ev-gap-0">
            <span class="ev-t-label">Time</span>
            <span class="ev-t-mono ev-hud__mid">{fmtTime(hud.timeSec)}</span>
          </div>
        </div>
      </Panel>

      <Panel variant="thin" cut="md" corners="bl" pad="sm" class="ev-hud__ctl" reveal={2} revealFrom="down">
        <div class="ev-row ev-gap-2">
          <IconButton icon={<Icon name={hud.paused ? 'play' : 'pause'} />} label={hud.paused ? 'Resume' : 'Pause'} keycap="Space" active={hud.paused} tooltipPlacement="bottom" onClick={cmd.togglePause} />
          <SegmentedControl
            value={hud.speed}
            onChange={cmd.setSpeed}
            options={[1, 2, 4].map((s) => ({ value: s, icon: <SpeedIcon speed={s} />, label: `${s}×` }))}
          />
          <IconButton icon={<Icon name="rewind" />} label="Rewind to checkpoint" disabled={!hud.checkpointAvailable} tooltipPlacement="bottom" onClick={cmd.rewindCheckpoint} />
          <IconButton icon={<Icon name="hearth" />} label="Focus Hearth" keycap="H" tooltipPlacement="bottom" onClick={cmd.focusHearth} />
          <IconButton icon={<Icon name="menu" />} label="Menu" keycap="Esc" tooltipPlacement="bottom" onClick={() => cmd.setPauseMenu(true)} />
        </div>
      </Panel>
    </div>
  );
}

function Comms({ hud }: { hud: HudState }): VNode {
  const { state, commands: cmd } = useBridge();
  const [text, setText] = useState('');
  const who = hud.speaking ?? 'vesta';
  return (
    <Panel variant="glass" tone={SPEAKERS[who].tone} cut="md" pad="none" class="ev-hud__comms" reveal={3} revealFrom="left"
      kicker="Comms" title={SPEAKERS[who].name} icon={<Portrait who={who} size={2.75} level={state.voiceLevel} speaking={hud.speaking != null} />}
      actions={hud.advisorBusy ? <Badge tone="cyan" pulse>Thinking</Badge> : hud.speaking ? <Badge tone={SPEAKERS[who].tone} pulse>Live</Badge> : undefined}>
      <ScrollArea stickBottom class="ev-hud__log">
        {hud.comms.map((c) => (
          <div key={c.id} class={cx('ev-hud__line', `ev-hud__line--${c.kind}`, `ev-tone-${SPEAKERS[c.speaker].tone}`)}>
            <span class="ev-hud__who">{SPEAKERS[c.speaker].name}</span>
            <span class="ev-hud__said">{c.text}</span>
          </div>
        ))}
        {hud.advisorBusy && <div class="ev-hud__line ev-tone-cyan"><span class="ev-hud__who">VESTA</span><ThinkingDots /></div>}
      </ScrollArea>
      <div class="ev-hud__ask">
        <TextInput block size="sm" value={text} onInput={setText} placeholder="Ask VESTA, or give an order…" icon={<Icon name="voice" />}
          onSubmit={(v) => { cmd.askAdvisor(v); setText(''); }}
          trailing={<Keycap k="Enter" size="sm" />} />
        <IconButton icon={<Icon name="mic" />} label="Push to talk" keycap="V" size="sm" active={hud.listening} tone={hud.listening ? 'red' : undefined} onClick={() => cmd.talk(!hud.listening)} />
      </div>
    </Panel>
  );
}

function BuildBar({ hud }: { hud: HudState }): VNode {
  const { commands: cmd } = useBridge();
  return (
    <Panel variant="glass" cut="lg" corners="top" pad="sm" class="ev-hud__build" reveal={4}>
      <div class="ev-row ev-gap-3">
        <div class="ev-row ev-gap-1">
          {hud.buildMenu.map((b) => (
            <Tooltip key={b.kind} content={<TooltipCard title={b.name} kicker={b.role} keycap={b.hotkey} icon={<TowerIcon kind={b.kind} />} aside={<><Icon name="flux" />{b.cost}</>}>{b.unlocked ? 'Click, then place on a pad or open floor.' : 'Locked — unlock in the campaign.'}</TooltipCard>}>
              <button
                type="button"
                class={cx('ev-hud__slot ev-cb ev-hit', hud.placing === b.kind && 'is-active', !b.affordable && 'is-poor', !b.unlocked && 'is-locked')}
                style={{ '--slot': b.color }}
                disabled={!b.unlocked}
                onClick={() => { cmd.uiSound(b.affordable ? 'click' : 'error'); cmd.selectBuild(hud.placing === b.kind ? null : b.kind); }}
              >
                <span class="ev-hud__slot-key">{b.hotkey}</span>
                {b.unlocked ? <TowerIcon kind={b.kind} class="ev-hud__slot-icon" /> : <Icon name="lock" class="ev-hud__slot-icon" />}
                <span class="ev-hud__slot-cost">{b.unlocked ? b.cost : '—'}</span>
              </button>
            </Tooltip>
          ))}
        </div>
        <i class="ev-vrule" />
        <div class="ev-row ev-gap-2">
          {hud.abilities.map((a) => (
            <Tooltip key={a.kind} content={<TooltipCard title={a.name} kicker="Warden ability" keycap={a.hotkey} tone="amber" icon={<AbilityIcon kind={a.kind} />}>{a.description}</TooltipCard>}>
              <button type="button" class={cx('ev-hud__ability ev-hit ev-tone-amber', hud.aiming === a.kind && 'is-active', !a.ready && 'is-cooling', !a.unlocked && 'is-locked')} disabled={!a.unlocked}
                onClick={() => { cmd.uiSound(a.ready ? 'click' : 'error'); cmd.aimAbility(a.kind); }}>
                <RadialMeter value={a.unlocked ? 1 - a.cooldown / a.cooldownTotal : 0} size={3.25} tone="amber" pie>
                  {a.unlocked ? <AbilityIcon kind={a.kind} size={1.625} /> : <Icon name="lock" size={1.25} />}
                </RadialMeter>
                <span class="ev-hud__ability-key">{a.ready || !a.unlocked ? a.hotkey : Math.ceil(a.cooldown)}</span>
              </button>
            </Tooltip>
          ))}
        </div>
      </div>
    </Panel>
  );
}

function Selection({ hud }: { hud: HudState }): VNode | null {
  const { commands: cmd } = useBridge();
  const s = hud.selection;
  if (!s) return null;
  return (
    <Panel variant="glass" cut="md" pad="md" glow class="ev-hud__sel" reveal={5} revealFrom="right" scan
      kicker={fmtMark(s.level)} title={s.name} icon={<TowerIcon kind={s.kind} />}
      actions={<IconButton variant="ghost" size="sm" icon={<Icon name="close" />} label="Deselect" tooltip={false} sound="back" onClick={cmd.deselect} />}>
      <div class="ev-col ev-gap-3">
        {s.busy && <Meter value={s.progress} striped={s.busy !== 'jammed'} tone={s.busy === 'jammed' ? 'red' : 'amber'} label={s.busy} valueText={`${Math.round(s.progress * 100)}%`} />}
        <div class="ev-col ev-gap-0">
          {s.stats.map((r) => <StatRow key={r.label} label={r.label} value={r.value} next={r.next} dense />)}
          <StatRow label="Kills" value={fmtInt(s.kills)} dense />
          <StatRow label="Damage dealt" value={fmtInt(s.damage)} dense />
        </div>
        <div class="ev-col ev-gap-1">
          <span class="ev-t-label">Targeting · {TARGETING_LABEL[s.targeting]}</span>
          <SegmentedControl block size="sm" value={s.targeting} onChange={cmd.setTargeting}
            options={s.targetingModes.map((m) => ({ value: m, icon: <TargetingIcon mode={m} />, 'aria-label': TARGETING_LABEL[m] }))} />
        </div>
        <div class="ev-row ev-gap-2">
          <Button class="ev-grow" variant="primary" icon={<Icon name="upgrade" />} keycap="U" disabled={!s.canUpgrade || (s.upgradeCost ?? 0) > hud.flux} onClick={cmd.upgradeSelected}>
            {s.upgradeCost != null ? `Upgrade · ${s.upgradeCost}` : 'Max mark'}
          </Button>
          <Button variant="danger" icon={<Icon name="sell" />} keycap="X" onClick={cmd.sellSelected}>{s.sellValue}</Button>
        </div>
      </div>
    </Panel>
  );
}

export function Hud(): VNode {
  const { state, commands: cmd } = useBridge();
  const hud = state.hud.value;
  const menu = state.pauseMenu.value;
  // Hotkey convention: the game's input layer owns in-mission keys; this stub only binds the UI-level ones.
  useHotkey('Escape', () => cmd.setPauseMenu(true), { enabled: !menu });
  return (
    <div class="ev-hud">
      <TopBar hud={hud} />
      <div class="ev-hud__alerts">
        {hud.boss && (
          <Panel variant="thin" tone="violet" cut="sm" corners="bottom" pad="sm" class="ev-hud__boss" reveal>
            <Meter value={hud.boss.hp} secondary={hud.boss.shield} tone="violet" secondaryTone="cyan" size="lg" ghost ticks label={hud.boss.name} valueText={`${Math.round(hud.boss.hp * 100)}%`} />
          </Panel>
        )}
        <AlertStack items={hud.alerts} />
      </div>
      <Comms hud={hud} />
      <BuildBar hud={hud} />
      <Selection hud={hud} />
      <span class="ev-hud__fps ev-t-micro">{hud.missionName} · {hud.fps} fps</span>
      <Modal open={menu} onClose={() => cmd.setPauseMenu(false)} title="Vigil suspended" kicker={hud.missionName} icon={<Icon name="pause" />} width={26}>
        <div class="ev-col ev-gap-2">
          <Button block variant="primary" keycap="Esc" onClick={() => cmd.setPauseMenu(false)}>Resume</Button>
          <Button block icon={<Icon name="rewind" />} disabled={!hud.checkpointAvailable} onClick={() => { cmd.rewindCheckpoint(); cmd.setPauseMenu(false); }}>Rewind to checkpoint</Button>
          <Button block icon={<Icon name="restart" />} onClick={cmd.restartMission}>Restart mission</Button>
          <Button block icon={<Icon name="settings" />} onClick={() => cmd.goto('settings')}>Settings</Button>
          <Button block variant="danger" icon={<Icon name="exit" />} onClick={cmd.quitToMenu}>Abandon to menu</Button>
        </div>
      </Modal>
    </div>
  );
}
