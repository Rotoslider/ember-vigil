/** What is at risk: base power, danger, alarms, the big core moments, the end of the battle, music and the listener. */
import * as THREE from 'three';
import type { MusicState, SfxLoopHandle } from '../../core/engine';
import { clamp, clamp01, damp } from '../../core/util';
import { ENEMIES } from '../../data';
import type { SimEvent } from '../../sim';
import type { FrameInfo, ViewContext } from '../types';
import { stateColors } from '../shared/palette';
import { COLOR, shakeAt, type FeedbackPart, type Schedule } from './shared';
import type { WorldFx } from './worldFx';

/** Seconds a calmer music state must hold before the score relaxes into it (escalations are immediate). */
const MUSIC_HOLD = 4;
const MUSIC_RANK: Partial<Record<MusicState, number>> = { build: 0, combat: 1, crisis: 2, boss: 3 };

export class Stakes implements FeedbackPart {
  private power = 1;
  private dip = 0;
  private danger = 0;
  private dangerGoal = 0;
  private worst = 0;
  private alarm: SfxLoopHandle | null = null;
  private pingIn = 0;
  private music: MusicState | null = null;
  private calmFor = 0;
  private intensity = 0;
  private speed = -1;
  private ended = false;
  private exitDist = 60;
  private readonly worstPos = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(private readonly ctx: ViewContext, private readonly world: WorldFx, private readonly later: Schedule) {}

  /** Alarm waves; orange in colour-blind mode. */
  private get red(): string {
    return stateColors(this.ctx.settings).danger;
  }

  init(): void {
    const { sim, audio, world } = this.ctx;
    audio.music.setBiome(sim.options.map.biome);
    this.exitDist = Infinity;
    const h = world.anchors.hearth;
    for (const e of Object.values(world.anchors.exits)) this.exitDist = Math.min(this.exitDist, Math.hypot(e.x - h.x, e.z - h.z));
    if (!Number.isFinite(this.exitDist)) this.exitDist = 60;
    this.resync();
  }

  onEvent(e: SimEvent): void {
    switch (e.type) {
      case 'coreGrabbed':
        this.ctx.engine.postfx.pulse(e.from === 'hearth' ? 0.35 : 0.15);
        if (e.from === 'hearth') {
          this.dip = Math.max(this.dip, 0.35);
          this.ctx.vfx.shockwave(this.ctx.world.anchors.hearth, 9, { color: this.red, duration: 0.7, distortion: 0.8 });
          shakeAt(this.ctx, e.x, e.z, 0.18);
        }
        break;
      case 'coreLost':
        this.coreLost(e.exitId, e.x, e.y, e.z, e.remaining);
        break;
      case 'coreReturned':
        this.coreReturned(e.home);
        break;
      case 'gameOver':
        if (e.outcome === 'victory') this.victory();
        else this.defeat();
        break;
      default:
    }
  }

  private coreLost(exitId: string, x: number, y: number, z: number, remaining: number): void {
    const { engine, audio, vfx, world } = this.ctx;
    const last = remaining <= 1;
    // The red stays at the edges of the screen: the player has to see the core go, not a colour.
    engine.postfx.flash(this.ctx.settings.colorblind ? this.red : '#ff2030', 0.07, 0.3);
    this.danger = 1;
    engine.postfx.pulse(last ? 0.8 : 0.9);
    engine.cameraRig.shake(last ? 0.35 : 0.45); // felt wherever the player is looking
    this.dip = 1; // the base browns out before settling at its new, lower level
    this.world.surge(exitId, 2);
    this.p.set(x, y, z);
    const at = this.p.clone();
    const hearth = world.anchors.hearth;
    vfx.shockwave(at, 18, { color: this.red, duration: 1.2, distortion: 2 });
    vfx.lightning(at.clone().setY(y + 7), at, { color: this.red, width: 0.35, branches: 5, duration: 0.6 });
    world.impulse(at, 22, 1.4);
    // Slow double thud, like a heart: at the gate, then answered at the Hearth.
    audio.sfx('quake_slam', { pitch: 0.5, gain: 1.3 });
    this.later.after(0.55, () => {
      audio.sfx('quake_slam', { pitch: 0.42, gain: 1.1 });
      vfx.shockwave(hearth, 14, { color: this.red, duration: 1.4, distortion: 1 });
      engine.postfx.pulse(0.5);
    });
  }

  private coreReturned(home: number): void {
    const { vfx, engine, audio, world, sim } = this.ctx;
    const h = world.anchors.hearth;
    vfx.shockwave(h, 11, { color: COLOR.gold, duration: 0.8, distortion: 0.5 });
    const cc = sim.state.coreCounts;
    if (home < cc.total - cc.lost) return;
    // The last loose ember is back: everyone breathes out.
    engine.postfx.flash('#ffc060', 0.1, 0.8);
    vfx.shockwave(h, 26, { color: COLOR.amber, duration: 1.5, distortion: 0.4 });
    this.later.after(0.2, () => audio.sfx('core_return', { pitch: 1.33, gain: 0.7 }));
  }

  private victory(): void {
    const { vfx, engine, audio, world, sim } = this.ctx;
    this.ended = true;
    this.stopAlarm();
    this.setMusic('victory');
    const h = world.anchors.hearth.clone();
    engine.postfx.flash('#ffe0a0', 0.4, 1.4);
    engine.postfx.pulse(0.8);
    for (let i = 0; i < 5; i++) {
      this.later.after(i * 0.38, () => {
        vfx.shockwave(h, 14 + i * 13, { color: i % 2 ? COLOR.cyan : COLOR.gold, duration: 1.4 + i * 0.25, distortion: 0.8 });
        world.impulse(h, 16 + i * 14, 0.9);
      });
    }
    const kept = sim.state.cores.filter((c) => c.state !== 'lost');
    kept.forEach((c, i) => this.later.after(0.5 + i * 0.24, () => {
      const s = world.anchors.coreSlots[c.slot] ?? h;
      vfx.burst('core_return', s, { scale: 1.1 });
      audio.sfx('core_return', { pos: s, pitch: 1 + i * 0.06 });
    }));
    for (const e of sim.options.map.entrances) {
      const at = this.world.portalPos(e.id);
      if (at) this.later.after(1.2, () => vfx.burst('shield_break', at, { scale: 1.8, color: COLOR.magenta }));
    }
  }

  /** The mission turns the camera to the exit where the last core left; the Hearth answers from afar a moment later. */
  private defeat(): void {
    const { vfx, engine, audio, world } = this.ctx;
    this.ended = true;
    this.stopAlarm();
    this.setMusic('defeat');
    const h = world.anchors.hearth.clone();
    this.danger = 1; // one beat of the red vignette, fading out over the next second or two
    vfx.burst('core_lost', h, { scale: 1.6 });
    this.later.after(0.7, () => {
      audio.sfx('explosion_large', { pos: h, pitch: 0.55, gain: 1.2 });
      vfx.shockwave(h, 40, { color: this.red, duration: 2.4, distortion: 1 });
      world.impulse(h, 40, 1.6);
      engine.cameraRig.shake(0.25);
    });
  }

  update(f: FrameInfo): void {
    const { engine, audio, sim, world } = this.ctx;
    const st = sim.state;
    // ── power: what is still on the map
    const cc = st.coreCounts;
    const goal = st.outcome === 'defeat' ? 0 : cc.total > 0 ? (cc.total - cc.lost) / cc.total : 1;
    this.power = damp(this.power, goal, 1.6, f.dt);
    if (this.dip > 0) this.dip = Math.max(0, this.dip - f.dt * 0.9);
    const flicker = this.dip > 0 ? 1 - this.dip * (0.55 + 0.35 * Math.sin(engine.elapsed * 41) * Math.sin(engine.elapsed * 17)) : 1;
    const shown = clamp01(this.power * flicker);
    world.setPower(shown);
    this.world.setPower(shown);
    engine.postfx.setPowerLoss((1 - this.power) * 0.85);

    this.assessDanger();
    this.danger = damp(this.danger, this.dangerGoal, this.dangerGoal > this.danger ? 3 : 1.2, f.dt);
    engine.postfx.setDanger(this.danger < 0.01 ? 0 : this.danger);
    this.updateAlarm(f);
    this.updateMusic(f);

    // ── listener and time
    const cam = engine.camera;
    cam.getWorldDirection(this.fwd);
    this.up.setFromMatrixColumn(cam.matrixWorld, 1);
    audio.setListener(cam.position, this.fwd, this.up);
    const speed = f.paused ? 0 : f.speed;
    if (speed !== this.speed) {
      this.speed = speed;
      audio.setGameSpeed(speed);
    }
  }

  /** 0 = everything home; loose cores worry, carried ones alarm in proportion to how close to an exit they are. */
  private assessDanger(): void {
    const { sim, world } = this.ctx;
    this.worst = 0;
    if (this.ended) {
      this.dangerGoal = 0;
      return;
    }
    let sum = 0;
    for (const c of sim.state.cores) {
      if (c.state === 'home' || c.state === 'lost') continue;
      const carried = c.state === 'carried';
      let gate = Infinity;
      for (const id in world.anchors.exits) {
        const e = world.anchors.exits[id];
        gate = Math.min(gate, Math.hypot(e.x - c.x, e.z - c.z));
      }
      const near = 1 - clamp01(gate / this.exitDist);
      const d = carried ? 0.38 + 0.62 * near : c.rushing ? 0.08 : 0.16 + 0.24 * near;
      sum += d;
      if (carried && d > this.worst) {
        this.worst = d;
        this.worstPos.set(c.x, c.y, c.z);
      }
    }
    const left = sim.state.coreCounts.total - sim.state.coreCounts.lost;
    this.dangerGoal = sum === 0 ? 0 : clamp01(Math.max(this.worst, 0.15) * 0.8 + (sum / Math.max(1, left)) * 0.5);
  }

  private updateAlarm(f: FrameInfo): void {
    if (this.worst > 0.6) {
      const k = clamp01((this.worst - 0.6) / 0.4);
      this.alarm ??= this.ctx.audio.loop('alarm_core', { gain: 0 });
      this.alarm.setGain(f.paused ? 0 : 0.45 + 0.55 * k);
      this.alarm.setPitch(1 + 0.12 * k);
      if (!f.paused && (this.pingIn -= f.dt) <= 0) {
        this.pingIn = 1.15 - 0.5 * k;
        this.p.copy(this.worstPos);
        this.p.y = this.ctx.world.heightAt(this.p.x, this.p.z) + 0.05;
        this.ctx.vfx.shockwave(this.p, 7 + 4 * k, { color: this.red, duration: 0.9, distortion: 0.2 });
      }
    } else if (this.worst < 0.52) this.stopAlarm();
  }
  private stopAlarm(): void {
    this.alarm?.stop(0.4);
    this.alarm = null;
    this.pingIn = 0;
  }

  private updateMusic(f: FrameInfo): void {
    if (this.ended) return;
    const { sim, audio } = this.ctx;
    const st = sim.state;
    let boss = false;
    let threat = 0;
    let push = 0;
    for (const e of st.enemies) {
      const def = ENEMIES[e.kind];
      if (def.size === 'boss') boss = true;
      threat += def.threat;
      const near = e.mode === 'advance' ? e.progress : 1;
      if (near > push) push = near;
    }
    const cc = st.coreCounts;
    const left = cc.total - cc.lost;
    const crisis = this.worst > 0.62 || (cc.carried > 0 && (cc.carried >= left * 0.5 || left <= 2));
    const want: MusicState = boss ? 'boss' : crisis ? 'crisis' : st.wave.inProgress && st.enemies.length > 0 ? 'combat' : st.wave.inProgress ? (this.music ?? 'combat') : 'build';
    if (this.music === null) this.setMusic(want);
    else if (want !== this.music) {
      const up = (MUSIC_RANK[want] ?? 0) > (MUSIC_RANK[this.music] ?? 0);
      this.calmFor += f.dt;
      if (up || this.calmFor > MUSIC_HOLD) this.setMusic(want);
    } else this.calmFor = 0;

    // Pressure: how much is alive compared with a stiff wave, how deep it got, and what it is holding.
    const target = st.wave.inProgress
      ? clamp01(0.15 + 0.45 * (1 - Math.exp(-threat / 90)) + 0.25 * push * push + 0.35 * this.dangerGoal)
      : clamp01(0.1 + 0.25 * (1 - clamp01(st.wave.countdown / 10)));
    this.intensity = damp(this.intensity, target, 0.8, f.dt);
    audio.music.setIntensity(this.intensity);
    (audio.music as { setThreat?(v: number): void }).setThreat?.(clamp(this.dangerGoal, 0, 1));
  }
  private setMusic(s: MusicState): void {
    this.music = s;
    this.calmFor = 0;
    this.ctx.audio.music.setState(s);
  }

  resync(): void {
    const st = this.ctx.sim.state;
    this.ended = st.outcome !== 'playing';
    this.dip = 0;
    this.danger = 0;
    this.dangerGoal = 0;
    this.stopAlarm();
    this.music = null;
    this.calmFor = 0;
    const cc = st.coreCounts;
    this.power = cc.total > 0 ? (cc.total - cc.lost) / cc.total : 1;
    this.ctx.engine.postfx.setDanger(0);
  }
  dispose(): void {
    this.stopAlarm();
    this.ctx.engine.postfx.setDanger(0);
    this.ctx.engine.postfx.setPowerLoss(0);
  }
}
