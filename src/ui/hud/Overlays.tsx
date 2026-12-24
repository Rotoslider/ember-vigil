/** Alerts, the danger edge-glow, the paused banner and the pause menu. */
import type { CSSProperties, VNode } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { AlertStack, Button, Keycap, Modal, Toggle } from '../components';
import { Icon } from '../icons';
import { cx, fmtInt, fmtTime, useBridge } from '../lib';
import { runAction, urgentCore } from './keys';
import { useHud } from './local';

/** Alerts carry no target, only text: these are the ones about a core. */
export const isCoreAlert = (text: string): boolean => /\bcore\b/i.test(text);

export function Alerts(): VNode {
  const items = useHud((h) => h.alerts);
  const bridge = useBridge();
  const target = useHud((h) => urgentCore(h.cores));
  return <AlertStack items={items} max={4} class="ev-hud__alert-stack" canPick={(a) => target >= 0 && a.level !== 'good' && isCoreAlert(String(a.text))}
    onPick={() => runAction(bridge, { do: 'core', index: target })} pickLabel="Look" />;
}

/** Red breathing glow at the screen edges while cores are being carried off, and a hard flash when one is lost. */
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

type Confirm = 'restart' | 'quit' | 'rewind' | null;
const CONFIRM: Record<Exclude<Confirm, null>, { title: string; text: string; go: string }> = {
  restart: { title: 'Restart the mission?', text: 'Every tower, core and wave so far is discarded.', go: 'Restart' },
  rewind: { title: 'Rewind to the checkpoint?', text: 'The field returns to the start of the wave. Everything since then is undone.', go: 'Rewind' },
  quit: { title: 'Abandon this Hearth?', text: 'The mission ends here and will not be scored.', go: 'Abandon' },
};

export function PauseMenu(): VNode {
  const { state, commands: cmd } = useBridge();
  const open = state.pauseMenu.value;
  const [ask, setAsk] = useState<Confirm>(null);
  useEffect(() => {
    if (!open) setAsk(null);
  }, [open]);
  const h = useHud((x) => ({ name: x.missionName, wave: x.wave.index, total: x.wave.total, cores: x.cores, score: x.score, time: Math.floor(x.timeSec), cp: x.checkpointAvailable }));
  const close = (): void => cmd.setPauseMenu(false);
  const go = (): void => {
    if (ask === 'rewind') {
      cmd.rewindCheckpoint();
      close();
    } else if (ask === 'restart') cmd.restartMission();
    else if (ask === 'quit') cmd.quitToMenu();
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
          <Button block variant="danger" icon={<Icon name="exit" />} onClick={() => setAsk('quit')}>Abandon mission</Button>
        </div>
        <div class="ev-h-pmenu__foot"><Toggle checked={state.settings.value.showFps} onChange={(showFps) => cmd.updateSettings({ showFps })} label="Performance readout" /><Keycap k="F3" size="sm" /></div>
        {/* nested, so its Esc closes only the question */}
      <Modal open={open && c != null} onClose={() => setAsk(null)} title={c?.title} tone={ask === 'rewind' ? 'amber' : 'red'} icon={<Icon name="warning" />} width={26} scrim="dim"
        footer={<><span class="ev-grow" /><Button variant="ghost" keycap="Esc" sound="back" onClick={() => setAsk(null)}>Keep playing</Button><Button variant={ask === 'rewind' ? 'primary' : 'danger'} tone={ask === 'rewind' ? 'amber' : undefined} onClick={go}>{c?.go}</Button></>}>
        {c?.text}
      </Modal>
      </Modal>
  );
}
