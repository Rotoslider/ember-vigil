/**
 * SFX player: positional model, voice budget with priority stealing, per-id instance caps,
 * machine-gun guards, density compensation, loop virtualisation and game-speed scaling.
 */
import type { SfxCueHandle, SfxLoopHandle } from '../core/engine';
import type { Vec3 } from '../core/types';
import type { SoundBank } from './bank';
import type { Mixer } from './mixer';
import { SFX_DEFS, type SfxDef } from './sfx/index';

export const MAX_ONESHOT_VOICES = 64;
export const MAX_LOOP_VOICES = 24;
const INAUDIBLE = 0.004;
/** Hard-panned effects are tiring on headphones: the far ear keeps about a quarter of the level. */
const MAX_PAN = 0.65;

export interface PlayOpts { pos?: Vec3; gain?: number; pitch?: number }
export interface CueOpts extends PlayOpts { until: number }

/** A one-shot that has to be over at a moment of the battle. */
interface Cue {
  id: string;
  opts: PlayOpts;
  /** Game seconds to that moment, counted from `since` (context time) at the current game speed. */
  left: number;
  since: number;
  shot: OneShot | null;
}

interface Spatial { gain: number; pan: number; cutoff: number; wet: number }

interface OneShot {
  def: SfxDef;
  src: AudioBufferSourceNode;
  gain: GainNode;
  nodes: AudioNode[];
  start: number;
  dur: number;
  level: number;
  dead: boolean;
}

class LoopVoice implements SfxLoopHandle {
  src: AudioBufferSourceNode | null = null;
  gainNode: GainNode | null = null;
  pan: StereoPannerNode | null = null;
  lp: BiquadFilterNode | null = null;
  send: GainNode | null = null;
  pos: Vec3 | null;
  userGain: number;
  userPitch: number;
  stopped = false;
  /** Effective gain after the spatial model (for ranking). */
  level = 0;
  readonly jitter = 1 + (Math.random() * 2 - 1) * 0.015;

  constructor(private readonly player: SfxPlayer, readonly def: SfxDef, opts: PlayOpts) {
    this.pos = opts.pos ? { ...opts.pos } : null;
    this.userGain = opts.gain ?? 1;
    this.userPitch = opts.pitch ?? 1;
  }
  stop(fadeSec = 0.15): void {
    if (this.stopped) return;
    this.stopped = true;
    this.player.releaseLoop(this, fadeSec);
  }
  setPosition(p: Vec3): void {
    if (!this.pos) this.pos = { x: p.x, y: p.y, z: p.z };
    else {
      this.pos.x = p.x;
      this.pos.y = p.y;
      this.pos.z = p.z;
    }
  }
  setGain(v: number): void {
    this.userGain = Math.max(0, v);
  }
  setPitch(v: number): void {
    this.userPitch = Math.max(0.05, v);
  }
}

export class SfxPlayer {
  private readonly ctx: BaseAudioContext;
  private readonly shots: OneShot[] = [];
  private readonly loops: LoopVoice[] = [];
  private cues: Cue[] = [];
  private readonly lastTrigger = new Map<string, number>();
  private readonly warned = new Set<string>();
  // listener
  private hasListener = false;
  private readonly focus = { x: 0, y: 0, z: 0 };
  private readonly right = { x: 1, y: 0, z: 0 };
  private camDist = 60;
  // game speed
  private gameSpeed = 1;
  private speedRate = 1;
  private paused = false;
  /** The battle is over but its scene still stands behind the debrief: tower and creature loops stay silent. */
  private hushed = false;
  /** Counters for the dev page / tests. */
  readonly stats = { played: 0, dropped: 0, stolen: 0, culled: 0 };

  constructor(private readonly mixer: Mixer, private readonly bank: SoundBank) {
    this.ctx = mixer.ctx;
  }

  get activeOneShots(): number {
    return this.shots.length;
  }
  get activeLoops(): number {
    let n = 0;
    for (const l of this.loops) if (l.src) n++;
    return n;
  }
  get totalLoops(): number {
    return this.loops.length;
  }

  /** Handles that have not been stopped, by id (leak checks). */
  loopIds(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const l of this.loops) out[l.def.id] = (out[l.def.id] ?? 0) + 1;
    return out;
  }

  // ───────────────────────────────────────────── listener / spatial model
  /**
   * The listener is the camera, but a top-down strategy camera sits 40–150 m above the action, so
   * physical attenuation from the camera would make everything equally faint. Instead we hear from
   * the point the camera looks at: sounds near the screen centre are loud, sounds off-screen fade,
   * panning follows the camera's right vector, and zooming out lowers and widens the whole field.
   */
  setListener(pos: Vec3, forward: Vec3, up: Vec3): void {
    const fl = Math.hypot(forward.x, forward.y, forward.z) || 1;
    const fx = forward.x / fl, fy = forward.y / fl, fz = forward.z / fl;
    let t = 60;
    if (fy < -0.05) t = Math.min(400, Math.max(4, -pos.y / fy));
    this.focus.x = pos.x + fx * t;
    this.focus.y = pos.y + fy * t;
    this.focus.z = pos.z + fz * t;
    this.camDist = t;
    // right = forward × up
    let rx = fy * up.z - fz * up.y, ry = fz * up.x - fx * up.z, rz = fx * up.y - fy * up.x;
    const rl = Math.hypot(rx, ry, rz);
    if (rl > 1e-5) {
      rx /= rl; ry /= rl; rz /= rl;
      this.right.x = rx; this.right.y = ry; this.right.z = rz;
    }
    this.hasListener = true;
  }

  private spatial(pos: Vec3 | null | undefined, range: number, out: Spatial): Spatial {
    if (!pos || !this.hasListener) {
      out.gain = 1; out.pan = 0; out.cutoff = 20000; out.wet = 1;
      return out;
    }
    const dx = pos.x - this.focus.x, dy = pos.y - this.focus.y, dz = pos.z - this.focus.z;
    const d = Math.hypot(dx, dy, dz);
    const reach = range * (0.55 + this.camDist / 90); // zoomed out → you hear a wider area
    const x = d / (reach * 0.58);
    const zoom = Math.min(1.1, Math.max(0.4, 1.18 - this.camDist / 240)); // zoomed out → everything a bit quieter
    out.gain = zoom / (1 + x * x);
    const side = dx * this.right.x + dy * this.right.y + dz * this.right.z;
    out.pan = Math.max(-MAX_PAN, Math.min(MAX_PAN, (side / (this.camDist * 0.6 + 12)) * MAX_PAN));
    const far = Math.min(1, d / (reach * 1.6));
    out.cutoff = 20000 * Math.pow(0.16, far) * (this.camDist > 110 ? 0.8 : 1);
    out.wet = 1 + Math.min(2, d / reach) * 0.8;
    return out;
  }

  // ───────────────────────────────────────────── one-shots
  /** `lead`: end this many seconds from now, skipping the beginning of a longer sound (see cue()). */
  play(id: string, opts: PlayOpts = {}, retry = false, lead = 0): OneShot | null {
    const def = SFX_DEFS[id];
    if (!def) {
      if (!this.warned.has(id)) {
        this.warned.add(id);
        console.warn(`[audio] unknown sfx id "${id}"`);
      }
      return null;
    }
    if (def.loop) {
      if (!this.warned.has(id)) {
        this.warned.add(id);
        console.warn(`[audio] "${id}" is a loop — use audio.loop()`);
      }
      return null;
    }
    const now = this.ctx.currentTime;
    this.sweep(now);
    if (!retry) {
      const last = this.lastTrigger.get(id);
      if (last !== undefined && now - last < def.minGap) {
        this.stats.dropped++;
        return null;
      }
      this.lastTrigger.set(id, now);
    }
    const buffer = this.bank.pick(id);
    if (!buffer) {
      // not rendered yet: important cues play late (≤ 0.6 s), the rest are skipped
      if (def.prio >= 8 && !retry && !lead) {
        const t0 = now;
        void this.bank.whenReady(id).then(() => {
          if (this.ctx.currentTime - t0 < 0.6) this.play(id, opts, true);
        });
      } else this.stats.dropped++;
      return null;
    }
    const sp = this.spatial(def.bus === 'ui' ? null : opts.pos, def.range, SCRATCH);
    let same = 0;
    let oldestSame: OneShot | null = null;
    for (const v of this.shots) {
      if (v.def === def && !v.dead) {
        same++;
        if (!oldestSame || v.start < oldestSame.start) oldestSame = v;
      }
    }
    const jitterDb = (Math.random() * 2 - 1) * def.gainVar;
    const level = (opts.gain ?? 1) * sp.gain * Math.pow(10, jitterDb / 20) / Math.sqrt(1 + same * 0.6);
    if (level < INAUDIBLE) {
      this.stats.culled++;
      return null;
    }
    if (same >= def.max && oldestSame) this.steal(oldestSame);
    const score = def.prio + 3 * Math.min(1, level);
    if (this.liveShots() >= MAX_ONESHOT_VOICES) {
      let victim: OneShot | null = null;
      let vs = Infinity;
      for (const v of this.shots) {
        if (v.dead) continue;
        const age = (now - v.start) / v.dur;
        const s = v.def.prio + 3 * Math.min(1, v.level) - Math.min(2.5, age * 2.5);
        if (s < vs) {
          vs = s;
          victim = v;
        }
      }
      if (!victim || vs >= score) {
        this.stats.dropped++;
        return null;
      }
      this.steal(victim);
    }

    const ctx = this.ctx;
    const rate = (opts.pitch ?? 1) * Math.pow(2, ((Math.random() * 2 - 1) * def.pitchVar) / 12);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = level;
    const skip = lead > 0 ? Math.max(0, buffer.duration - lead * rate) : 0;
    const start = lead > 0 ? now + Math.max(0, lead - buffer.duration / rate) : now;
    if (skip > 0) {
      g.gain.setValueAtTime(0, now); // no click from joining in the middle
      g.gain.linearRampToValueAtTime(level, now + 0.02);
    }
    const nodes: AudioNode[] = [src, g];
    let tail: AudioNode = g;
    src.connect(g);
    const positional = def.bus !== 'ui' && !!opts.pos && this.hasListener;
    if (positional) {
      if (sp.cutoff < 16000) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = sp.cutoff;
        lp.Q.value = 0.5;
        tail.connect(lp);
        tail = lp;
        nodes.push(lp);
      }
      const pan = ctx.createStereoPanner();
      pan.pan.value = sp.pan;
      tail.connect(pan);
      tail = pan;
      nodes.push(pan);
    }
    tail.connect(this.input(def));
    if (def.verb !== 'none' && def.send > 0) {
      const send = ctx.createGain();
      send.gain.value = Math.min(1, def.send * sp.wet);
      tail.connect(send);
      send.connect(this.mixer.sends[def.verb]);
      nodes.push(send);
    }
    const voice: OneShot = { def, src, gain: g, nodes, start, dur: (buffer.duration - skip) / rate, level, dead: false };
    src.onended = () => this.free(voice);
    src.start(start, skip);
    this.shots.push(voice);
    this.stats.played++;
    if (def.dip > 0) this.mixer.dip(def.dip * Math.min(1, level), Math.min(2.2, (buffer.duration - skip) * 0.6));
    return voice;
  }

  /** A one-shot whose last moment falls `until` game seconds from now, whatever the speed does until then. */
  cue(id: string, opts: CueOpts): SfxCueHandle {
    const { until, pos, gain, pitch } = opts;
    const c: Cue = { id, opts: { pos: pos && { x: pos.x, y: pos.y, z: pos.z }, gain, pitch }, left: until, since: this.ctx.currentTime, shot: null };
    const now = c.since;
    this.cues = this.cues.filter((k) => k.left > (now - k.since) * this.gameSpeed);
    if (until <= 0) return NULL_LOOP;
    this.cues.push(c);
    if (this.gameSpeed > 0) c.shot = this.play(id, c.opts, false, until / this.gameSpeed);
    return {
      stop: (fadeSec = 0.08) => {
        const i = this.cues.indexOf(c);
        if (i >= 0) this.cues.splice(i, 1);
        if (c.shot) this.fadeOut(c.shot, fadeSec);
      },
    };
  }

  /** The moments the running cues lead up to have moved: start them again at the matching place. */
  private retime(speed: number): void {
    const now = this.ctx.currentTime;
    this.cues = this.cues.filter((c) => {
      c.left -= (now - c.since) * this.gameSpeed;
      c.since = now;
      if (c.shot) this.fadeOut(c.shot, 0.06);
      c.shot = null;
      return c.left > 0.02;
    });
    this.gameSpeed = speed;
    if (speed > 0) for (const c of this.cues) c.shot = this.play(c.id, c.opts, true, c.left / speed);
  }

  /** Interface, key cue (stays up while the battle dips) or battlefield. */
  private input(def: SfxDef): GainNode {
    if (def.bus === 'ui') return def.prio >= 10 ? this.mixer.stageIn : this.mixer.uiIn;
    return def.dip > 0 || def.cat === 'core' ? this.mixer.cueIn : this.mixer.worldIn;
  }

  /** Drop voices whose buffer has certainly finished (belt and braces next to `onended`). */
  private sweep(now: number): void {
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const v = this.shots[i];
      if (now > v.start + v.dur + 0.1) this.free(v);
    }
  }

  private liveShots(): number {
    let n = 0;
    for (const v of this.shots) if (!v.dead) n++;
    return n;
  }

  private steal(v: OneShot): void {
    if (v.dead) return;
    this.stats.stolen++;
    this.fadeOut(v, 0.04);
  }

  private fadeOut(v: OneShot, sec: number): void {
    if (v.dead) return;
    v.dead = true;
    const t = this.ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0, t, sec / 5);
    try {
      v.src.stop(t + sec);
    } catch {
      /* already stopped */
    }
  }

  private free(v: OneShot): void {
    const i = this.shots.indexOf(v);
    if (i >= 0) this.shots.splice(i, 1);
    for (const n of v.nodes) n.disconnect();
  }

  // ───────────────────────────────────────────── loops
  loop(id: string, opts: PlayOpts = {}): SfxLoopHandle {
    const def = SFX_DEFS[id];
    if (!def || !def.loop) {
      if (!this.warned.has(id)) {
        this.warned.add(id);
        console.warn(`[audio] "${id}" is not a loop sfx`);
      }
      return NULL_LOOP;
    }
    const lv = new LoopVoice(this, def, opts);
    this.loops.push(lv);
    void this.bank.whenReady(id).then(() => this.update());
    this.update();
    return lv;
  }

  releaseLoop(lv: LoopVoice, fadeSec: number): void {
    const i = this.loops.indexOf(lv);
    if (i >= 0) this.loops.splice(i, 1);
    this.silence(lv, Math.max(0.01, fadeSec));
  }

  private silence(lv: LoopVoice, fade: number): void {
    const { src, gainNode, pan, lp, send } = lv;
    if (!src || !gainNode) return;
    const t = this.ctx.currentTime;
    gainNode.gain.cancelScheduledValues(t);
    gainNode.gain.setTargetAtTime(0, t, fade / 3);
    try {
      src.stop(t + fade + 0.05);
    } catch {
      /* already stopped */
    }
    src.onended = () => {
      for (const n of [src, gainNode, pan, lp, send]) n?.disconnect();
    };
    lv.src = null;
    lv.gainNode = null;
    lv.pan = null;
    lv.lp = null;
    lv.send = null;
  }

  private startLoop(lv: LoopVoice, sp: Spatial): void {
    const buffer = this.bank.pick(lv.def.id);
    if (!buffer) return;
    const ctx = this.ctx;
    const def = lv.def;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = 0;
    src.connect(g);
    let tail: AudioNode = g;
    if (lv.pos && def.bus !== 'ui') {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = sp.cutoff;
      lp.Q.value = 0.5;
      const pan = ctx.createStereoPanner();
      pan.pan.value = sp.pan;
      g.connect(lp).connect(pan);
      tail = pan;
      lv.lp = lp;
      lv.pan = pan;
    }
    tail.connect(this.input(def));
    if (def.verb !== 'none' && def.send > 0) {
      const send = ctx.createGain();
      send.gain.value = def.send;
      tail.connect(send);
      send.connect(this.mixer.sends[def.verb]);
      lv.send = send;
    }
    lv.src = src;
    lv.gainNode = g;
    src.start(ctx.currentTime, Math.random() * buffer.duration);
  }

  /** Re-evaluate every loop: spatialise, rank, virtualise the losers. Call ~10×/s. */
  update(): void {
    const t = this.ctx.currentTime;
    const loops = this.loops;
    for (const lv of loops) {
      const sp = this.spatial(lv.pos, lv.def.range, SCRATCH);
      lv.level = lv.userGain * sp.gain;
    }
    // rank: priority first, then loudness; cap per id and globally
    const ranked = loops.slice().sort((a, b) => b.def.prio + 3 * Math.min(1, b.level) - (a.def.prio + 3 * Math.min(1, a.level)));
    const perId = new Map<string, number>();
    let real = 0;
    for (const lv of ranked) {
      const n = perId.get(lv.def.id) ?? 0;
      const frozen = (this.paused && lv.def.timeScaled) || (this.hushed && (lv.def.cat === 'tower' || lv.def.cat === 'chorus'));
      const audible = lv.level >= INAUDIBLE && !frozen;
      const wantReal = audible && n < lv.def.max && real < MAX_LOOP_VOICES;
      if (wantReal) {
        perId.set(lv.def.id, n + 1);
        real++;
        const sp = this.spatial(lv.pos, lv.def.range, SCRATCH);
        if (!lv.src) this.startLoop(lv, sp);
        if (lv.src && lv.gainNode) {
          // several instances of one loop sum: keep the ensemble level steady
          lv.gainNode.gain.setTargetAtTime(lv.level / Math.sqrt(1 + n * 0.5), t, 0.06);
          const rate = lv.userPitch * lv.jitter * (lv.def.timeScaled ? this.speedRate : 1);
          lv.src.playbackRate.setTargetAtTime(rate, t, 0.08);
          lv.pan?.pan.setTargetAtTime(sp.pan, t, 0.08);
          lv.lp?.frequency.setTargetAtTime(sp.cutoff, t, 0.08);
          lv.send?.gain.setTargetAtTime(Math.min(1, lv.def.send * sp.wet), t, 0.1);
        }
      } else if (lv.src) {
        this.silence(lv, this.hushed ? 1.2 : this.paused ? 0.35 : 0.2);
      }
    }
  }

  /** Game speed: 0 = paused (time-driven loops wind down), 1/2/4 = normal / faster. */
  setGameSpeed(speed: number): void {
    if (Math.max(0, speed) !== this.gameSpeed) this.retime(Math.max(0, speed));
    this.paused = speed <= 0;
    if (!this.paused) this.speedRate = Math.min(1.6, Math.max(0.6, 1 + 0.12 * Math.log2(Math.max(0.25, speed))));
    else {
      // tape-stop feel for time-driven loops before they are virtualised
      const t = this.ctx.currentTime;
      for (const lv of this.loops) if (lv.src && lv.def.timeScaled) lv.src.playbackRate.setTargetAtTime(0.4 * lv.userPitch, t, 0.12);
    }
    this.update();
  }

  /** Victory / defeat: fade out what towers and creatures were still doing when the simulation stopped. */
  hushBattle(on: boolean): void {
    if (this.hushed === on) return;
    this.hushed = on;
    this.update();
  }

  /** Everything of the battle. Clicks of the interface are left alone: one of them is usually what ended it. */
  stopAll(fade = 0.1): void {
    this.hushed = false;
    this.cues.length = 0;
    for (const v of this.shots.slice()) if (v.def.cat !== 'ui' || v.def.prio >= 10) this.steal(v);
    for (const lv of this.loops.slice()) {
      lv.stopped = true;
      this.silence(lv, fade);
    }
    this.loops.length = 0;
  }
}

const SCRATCH: Spatial = { gain: 1, pan: 0, cutoff: 20000, wet: 1 };
const NULL_LOOP: SfxLoopHandle = { stop() {}, setPosition() {}, setGain() {}, setPitch() {} };
