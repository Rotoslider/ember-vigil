/** Alerts, the danger edge-glow, the paused banner and the pause menu. */
import type { CSSProperties, VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { AlertStack, Button, Keycap, Modal, Toggle } from '../components';
import { Icon } from '../icons';
import { cx, fmtInt, fmtTime, useBridge } from '../lib';
import type { HudAlert, HudState } from '../../core/ui';
import { runAction, urgentCore } from './keys';
import type { HudAction } from './keys';
import { useHud } from './local';

/** For alerts without a `focus`: the text says whether they are about a core. */
export const isCoreAlert = (text: string): boolean => /\bcore\b/i.test(text);

/** What clicking an alert does, or null when it leads nowhere (any more). */
export function alertAction(a: HudAlert | undefined, cores: HudState['cores']): HudAction | null {
  if (!a) return null;
  if (a.focus && a.focus !== 'core') return { do: 'point', x: a.focus.x, z: a.focus.z };
  if (!a.focus && (a.level === 'good' || !isCoreAlert(a.text))) return null;
  const index = urgentCore(cores);
  return index < 0 ? null : { do: 'core', index };
}

/** Alerts on screen at once: the stack stands over the north of the deck. */
export const MAX_ALERTS_SHOWN = 2;

/**
 * The alerts to show, oldest first: the newest ones, except that the latest `danger` alert is never pushed out by lesser
 * ones, and an alert with a time of its own (`held`) is never pushed out at all: it is said once and has to be readable to
 * the end. When both are waiting, those are the two that are shown. `more` counts the rest.
 */
export function visibleAlerts(items: readonly HudAlert[], max = MAX_ALERTS_SHOWN): { shown: HudAlert[]; more: number } {
  const shown = items.slice(-max);
  if (!shown.some((a) => a.level === 'danger')) {
    const urgent = items.findLast((a) => a.level === 'danger');
    if (urgent && shown.length) shown[0] = urgent;
  }
  if (!shown.some((a) => a.held)) {
    const kept = items.findLast((a) => a.held);
    if (kept && shown.length) {
      // the place of the oldest, unless that is the one danger alert on the screen and there is another place to take
      const at = shown.length > 1 && shown[0].level === 'danger' && shown[1].level !== 'danger' ? 1 : 0;
      shown[at] = kept;
      shown.sort((a, b) => items.indexOf(a) - items.indexOf(b));
    }
  }
  return { shown, more: items.length - shown.length };
}

export function Alerts(): VNode {
  const items = useHud((h) => h.alerts);
  const bridge = useBridge();
  const cores = useHud((h) => h.cores);
  const action = (id: number | string): HudAction | null => alertAction(items.find((a) => a.id === id), cores);
  const { shown, more } = visibleAlerts(items);
  return (
    <div class="ev-h-alerts">
      <AlertStack items={shown} max={MAX_ALERTS_SHOWN} canPick={(a) => action(a.id) !== null}
        onPick={(a) => { const act = action(a.id); if (act) runAction(bridge, act); }} pickLabel="Look" />
      {more > 0 && <span class="ev-h-alerts__more ev-t-num" title={`${more} more`}>+{more}</span>}
    </div>
  );
}

/** Red breathing glow at the screen edges while cores are being carried off, and a short pulse of it when one is lost. */
export function DangerGlow(): VNode {
  const c = useHud((h) => ({ carried: h.cores.carried, lost: h.cores.lost, home: h.cores.home, total: h.cores.total }));
  const prev = useRef(c.lost);
  const [flash, setFlash] = useState(0);
  useEffect(() => {
    if (c.lost > prev.current) setFlash((n) => n + 1);
    prev.current = c.lost;
  }, [c.lost]);
  const level = c.carried === 0 ? 0 : Math.min(1, 0.4 + (c.carried / Math.max(1, c.home + c.carried)) * 0.75);
  return (
    <>
      <div class={cx('ev-h-danger', level > 0 && 'is-on', level > 0.7 && 'is-fast')} style={{ '--danger': level.toFixed(2) } as CSSProperties}><i /></div>
      {flash > 0 && <div key={flash} class="ev-h-danger-flash" />}
    </>
  );
}

export function PausedBanner(): VNode | null {
  const { state } = useBridge();
  const paused = useHud((h) => h.paused);
  if (!paused || state.pauseMenu.value) return null;
  return (
    <>
      <div class="ev-h-paused__frame" />
      <div class="ev-h-paused"><Icon name="pause" /><span>Paused</span><small>You can still build</small><Keycap k="Space" size="sm" /></div>
    </>
  );
}

type Confirm = 'restart' | 'quit' | 'rewind' | 'save' | null;
const CONFIRM: Record<Exclude<Confirm, null>, { title: string; text: string; go: string }> = {
  restart: { title: 'Restart the mission?', text: 'Every tower, core and wave so far is discarded.', go: 'Restart' },
  rewind: { title: 'Rewind to the checkpoint?', text: 'The field returns to the start of the wave. Everything since then is undone.', go: 'Rewind' },
  quit: { title: 'Abandon this Hearth?', text: 'The mission ends here and will not be scored.', go: 'Abandon' },
  save: { title: 'Replace the saved battle?', text: 'One battle is kept at a time, and one is saved already. This one takes its place.', go: 'Save and leave' },
};

/** An endless run ends only like this or in defeat, so leaving one that has cleared a wave keeps its score (app/progress.ts). */
export const quitText = (w: Pick<HudState['wave'], 'index' | 'total' | 'inProgress'>): string =>
  w.total === 0 && w.index - (w.inProgress ? 1 : 0) > 0 ? 'The run ends here. Your score is kept.' : CONFIRM.quit.text;

export function PauseMenu(): VNode {
  const { state, commands: cmd } = useBridge();
  // Behind Settings the menu stays open for the way back, but the fading HUD must not keep its scrim over that screen.
  const open = state.pauseMenu.value && state.screen.value === 'mission';
  const [ask, setAsk] = useState<Confirm>(null);
  useEffect(() => {
    if (!open) setAsk(null);
  }, [open]);
  const h = useHud((x) => ({ name: x.missionName, wave: x.wave.index, total: x.wave.total, quit: quitText(x.wave), cores: x.cores, score: x.score, time: Math.floor(x.timeSec), cp: x.checkpointAvailable }));
  const close = (): void => cmd.setPauseMenu(false);
  const go = (): void => {
    if (ask === 'rewind') {
      cmd.rewindCheckpoint();
      close();
    } else if (ask === 'restart') cmd.restartMission();
    else if (ask === 'quit') cmd.quitToMenu();
    else if (ask === 'save') cmd.saveAndLeave();
    setAsk(null);
  };
  const c = ask ? CONFIRM[ask] : null;
  return (
      <Modal open={open} onClose={close} title="Vigil suspended" kicker={h.name} icon={<Icon name="pause" />} width={27} class="ev-h-pmenu">
        <div class="ev-h-pmenu__stats">
          <span><small>Wave</small><b class="ev-t-num">{h.wave}<i>/{h.total || '∞'}</i></b></span>
          <span><small>Cores home</small><b class="ev-t-num">{h.cores.home}<i>/{h.cores.total}</i></b></span>
          <span><small>Score</small><b class="ev-t-num">{fmtInt(h.score)}</b></span>
          <span><small>Time</small><b class="ev-t-num">{fmtTime(h.time)}</b></span>
        </div>
        <div class="ev-col ev-gap-2">
          <Button block size="lg" variant="primary" icon={<Icon name="play" />} keycap="Esc" onClick={close}>Resume</Button>
          <Button block icon={<Icon name="rewind" />} disabled={!h.cp} onClick={() => setAsk('rewind')}>{h.cp ? 'Rewind to checkpoint' : 'No checkpoint yet'}</Button>
          <Button block icon={<Icon name="restart" />} onClick={() => setAsk('restart')}>Restart mission</Button>
          <Button block icon={<Icon name="settings" />} onClick={() => cmd.goto('settings')}>Settings</Button>
          {/* Kept as it stands and taken up again from the title: one at a time, so a second one asks before it replaces the first. */}
          <Button block icon={<Icon name="clock" />} onClick={() => (state.saved.value ? setAsk('save') : cmd.saveAndLeave())}>Save and leave</Button>
          <Button block variant="danger" icon={<Icon name="exit" />} onClick={() => setAsk('quit')}>Abandon mission</Button>
        </div>
        <div class="ev-h-pmenu__foot"><Toggle checked={state.settings.value.showFps} onChange={(showFps) => cmd.updateSettings({ showFps })} label="Performance readout" /><Keycap k="F3" size="sm" /></div>
        {/* nested, so its Esc closes only the question */}
      <Modal open={open && c != null} onClose={() => setAsk(null)} title={c?.title} tone={ask === 'rewind' || ask === 'save' ? 'amber' : 'red'} icon={<Icon name="warning" />} width={26} scrim="dim"
        footer={<><span class="ev-grow" /><Button variant="ghost" keycap="Esc" sound="back" onClick={() => setAsk(null)}>Keep playing</Button><Button variant={ask === 'rewind' || ask === 'save' ? 'primary' : 'danger'} tone={ask === 'rewind' || ask === 'save' ? 'amber' : undefined} onClick={go}>{c?.go}</Button></>}>
        {ask === 'quit' ? h.quit : c?.text}
      </Modal>
      </Modal>
  );
}
