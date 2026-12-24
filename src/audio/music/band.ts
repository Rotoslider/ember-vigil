/**
 * The band: WebAudio synth voices for the score (pads, bass, plucks, spiccato ostinato, lead, low
 * brass, the Chorus choir, FM bells) plus the sampled-from-our-own-synthesis drum kit, each on its own
 * layer bus with sends to a tempo-synced ping-pong delay and the hall reverb.
 * Works on any BaseAudioContext (real-time or offline).
 */
import type { LeadStyle, PadStyle, PluckStyle } from './data';

export type LayerName = 'pad' | 'bass' | 'arp' | 'ost' | 'lead' | 'brass' | 'choir' | 'drums';
export const LAYERS: readonly LayerName[] = ['pad', 'bass', 'arp', 'ost', 'lead', 'brass', 'choir', 'drums'];

/** Static mix of the layers (before the per-state fades). */
const BASE: Record<LayerName, number> = { pad: 0.34, bass: 0.5, arp: 0.3, ost: 0.3, lead: 0.3, brass: 0.36, choir: 0.42, drums: 0.9 };
const VERB: Record<LayerName, number> = { pad: 0.35, bass: 0.03, arp: 0.3, ost: 0.22, lead: 0.4, brass: 0.4, choir: 0.75, drums: 0.1 };

const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

export class Band {
  readonly layers = {} as Record<LayerName, GainNode>;
  private readonly inputs = {} as Record<LayerName, GainNode>;
  private readonly tone: BiquadFilterNode;
  private readonly pump: GainNode;
  private readonly delayIn: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly master: GainNode;
  private readonly verbOut: GainNode;
  private readonly waves = new Map<string, PeriodicWave>();
  private bright = 0.5;

  constructor(
    private readonly ctx: BaseAudioContext,
    out: { dry: AudioNode; verb: AudioNode },
    private readonly drumBuffer: (id: string) => AudioBuffer | null,
  ) {
    const g = (v = 1): GainNode => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    const sum = g();
    const bus = ctx.createDynamicsCompressor();
    bus.threshold.value = -14;
    bus.knee.value = 12;
    bus.ratio.value = 2.2;
    bus.attack.value = 0.02;
    bus.release.value = 0.25;
    this.master = g(0);
    sum.connect(bus).connect(g(Math.pow(10, (0.6 * -14 * (1 - 1 / 2.2)) / 20))).connect(this.master).connect(out.dry);
    const verb = g();
    this.verbOut = g(0);
    verb.connect(this.verbOut).connect(out.verb);

    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 6000;
    this.tone.Q.value = 0.6;
    this.tone.connect(sum);
    this.pump = g();
    this.pump.connect(this.tone);

    // ping-pong delay
    this.delayIn = g();
    this.delayL = ctx.createDelay(1.5);
    this.delayR = ctx.createDelay(1.5);
    const fb = g(0.36);
    const damp = ctx.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 3200;
    const panL = ctx.createStereoPanner();
    panL.pan.value = -0.65;
    const panR = ctx.createStereoPanner();
    panR.pan.value = 0.65;
    this.delayIn.connect(this.delayL);
    this.delayL.connect(panL).connect(sum);
    this.delayL.connect(this.delayR);
    this.delayR.connect(panR).connect(sum);
    this.delayR.connect(damp).connect(fb).connect(this.delayL);
    this.setDelay(0.3);

    const drive = ctx.createWaveShaper();
    const curve = new Float32Array(new ArrayBuffer(1025 * 4));
    for (let i = 0; i < 1025; i++) curve[i] = Math.tanh(((i / 512) - 1) * 2.2) / Math.tanh(2.2);
    drive.curve = curve;
    drive.oversample = '2x';
    drive.connect(this.pump);

    for (const name of LAYERS) {
      const input = g();
      const level = g(0);
      input.connect(level);
      this.inputs[name] = input;
      this.layers[name] = level;
      if (name === 'pad' || name === 'ost' || name === 'brass') level.connect(this.pump);
      else if (name === 'bass') level.connect(drive);
      else if (name === 'arp') level.connect(this.tone);
      else level.connect(sum);
      level.connect(g(VERB[name])).connect(verb);
    }
    this.inputs.arp.connect(g(0.5)).connect(this.delayIn);
    this.inputs.lead.connect(g(0.4)).connect(this.delayIn);
    this.inputs.choir.connect(g(0.2)).connect(this.delayIn);
  }

  // ───────────────────────────────────────────── mix controls
  setMaster(v: number, t: number, tc = 0.4): void {
    this.master.gain.setTargetAtTime(v, t, tc);
    this.verbOut.gain.setTargetAtTime(v, t, tc);
  }
  setLayer(name: LayerName, level: number, t: number, tc = 0.6): void {
    this.layers[name].gain.setTargetAtTime(Math.max(0, level) * BASE[name], t, tc);
  }
  /** 0–1 global brightness: opens the tone filter and every voice's own filter. */
  setBright(b: number, t: number): void {
    this.bright = Math.max(0, Math.min(1, b));
    this.tone.frequency.setTargetAtTime(1700 * Math.pow(10, this.bright), t, 0.4);
  }
  setDelay(sec: number, t = this.ctx.currentTime): void {
    const d = Math.min(1.4, Math.max(0.05, sec));
    this.delayL.delayTime.setTargetAtTime(d, t, 0.2);
    this.delayR.delayTime.setTargetAtTime(d, t, 0.2);
  }
  /** Side-chain style duck of pad / bass / ostinato on a kick. */
  pumpAt(t: number, depth: number): void {
    const p = this.pump.gain;
    // from wherever the last pump has recovered to: snapping back to 1 first is a small step (a click)
    p.setTargetAtTime(1 - depth, t, 0.006);
    p.setTargetAtTime(1, t + 0.02, 0.07);
  }

  // ───────────────────────────────────────────── helpers
  private osc(type: OscillatorType | PeriodicWave, midi: number, cents: number, t: number, stop: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    if (typeof type === 'string') o.type = type as OscillatorType;
    else o.setPeriodicWave(type);
    o.frequency.value = mtof(midi);
    o.detune.value = cents;
    o.start(t);
    o.stop(stop);
    return o;
  }
  private amp(t: number, attack: number, peak: number, sustain: number, decayTc: number, end: number, releaseTc: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    if (sustain !== peak) g.gain.setTargetAtTime(sustain, t + attack, decayTc);
    g.gain.setTargetAtTime(0, Math.max(end, t + attack + 0.005), releaseTc);
    return g;
  }
  private lpf(freq: number, q = 0.8): BiquadFilterNode {
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = Math.min(18000, freq);
    f.Q.value = q;
    return f;
  }
  private vibrato(target: OscillatorNode[], t: number, stop: number, rate: number, cents: number, delay: number): void {
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = rate;
    const depth = this.ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.setTargetAtTime(cents, t + delay, 0.15);
    lfo.connect(depth);
    for (const o of target) depth.connect(o.detune);
    lfo.start(t);
    lfo.stop(stop);
  }
  /** Formant-shaped periodic wave (cached per note): vowels for the choir, a nasal reed. */
  private wave(kind: 'ah' | 'oo' | 'reed', midi: number): PeriodicWave {
    const key = `${kind}:${midi}`;
    let w = this.waves.get(key);
    if (w) return w;
    const f0 = mtof(midi);
    const n = Math.max(8, Math.min(96, Math.floor(11000 / f0)));
    const real = new Float32Array(new ArrayBuffer((n + 1) * 4));
    const imag = new Float32Array(new ArrayBuffer((n + 1) * 4));
    const formants: [number, number, number][] =
      kind === 'ah' ? [[700, 110, 1], [1150, 130, 0.6], [2700, 180, 0.3]] : kind === 'oo' ? [[330, 90, 1], [780, 110, 0.4], [2500, 180, 0.1]] : [[1300, 300, 1], [2900, 400, 0.3]];
    for (let k = 1; k <= n; k++) {
      const f = k * f0;
      let a = kind === 'reed' ? (k % 2 ? 0.5 : 0.12) : 0.03;
      for (const [F, B, G] of formants) a += G * Math.exp(-0.5 * ((f - F) / B) ** 2);
      imag[k] = a / Math.sqrt(k);
    }
    w = this.ctx.createPeriodicWave(real, imag);
    this.waves.set(key, w);
    return w;
  }

  // ───────────────────────────────────────────── voices
  pad(t: number, dur: number, midis: readonly number[], style: PadStyle, vel = 1): void {
    const attack = { warm: 0.7, glass: 0.9, drone: 1, dark: 0.8, lush: 0.6 }[style];
    const cut = { warm: 900, glass: 2600, drone: 700, dark: 520, lush: 1300 }[style] * (0.7 + this.bright * 1.7);
    const stop = t + dur + 2.6;
    const g = this.amp(t, Math.min(attack, dur * 0.6), vel, vel, 1, t + dur, 0.55);
    const f = this.lpf(cut, style === 'drone' ? 2.2 : 0.8);
    f.connect(g).connect(this.inputs.pad);
    const per = 0.5 / Math.sqrt(midis.length);
    const add = (type: OscillatorType, midi: number, cents: number, level: number): void => {
      const o = this.osc(type, midi, cents + (Math.random() * 4 - 2), t, stop);
      const og = this.ctx.createGain();
      og.gain.value = level * per;
      o.connect(og).connect(f);
    };
    for (const m of midis) {
      if (style === 'warm') { add('sawtooth', m, -6, 0.5); add('sawtooth', m, 6, 0.5); }
      else if (style === 'glass') { add('triangle', m, -4, 0.8); add('sine', m + 12, 5, 0.35); }
      else if (style === 'drone') { add('sawtooth', m, -5, 0.5); add('square', m, 5, 0.3); }
      else if (style === 'dark') { add('sawtooth', m, -8, 0.5); add('square', m - 12, 0, 0.3); }
      else { add('sawtooth', m, -12, 0.36); add('sawtooth', m, 0, 0.36); add('sawtooth', m, 12, 0.36); }
    }
  }

  bass(t: number, dur: number, midi: number, vel: number, accent: boolean): void {
    const end = t + dur;
    const stop = end + 0.25;
    const f = this.lpf(200, 2.4);
    const peak = (520 + 2600 * this.bright) * (accent ? 1.5 : 1);
    f.frequency.setValueAtTime(200, t);
    f.frequency.linearRampToValueAtTime(peak, t + 0.012);
    f.frequency.setTargetAtTime(260 + 500 * this.bright, t + 0.012, 0.09);
    const g = this.amp(t, 0.005, vel, vel * 0.8, 0.08, end, 0.03);
    f.connect(g).connect(this.inputs.bass);
    const a = this.osc('sawtooth', midi, 0, t, stop);
    const b = this.osc('square', midi - 12, 0, t, stop);
    const bg = this.ctx.createGain();
    bg.gain.value = 0.55;
    a.connect(f);
    b.connect(bg).connect(f);
  }

  pluck(t: number, midi: number, vel: number, style: PluckStyle, dur = 0.3): void {
    const ctx = this.ctx;
    const out = this.inputs.arp;
    if (style === 'bell') return this.bellTo(out, t, midi, vel, 0.9);
    if (style === 'marimba') {
      const stop = t + 0.7;
      const g = this.amp(t, 0.002, vel, 0, 0.11, t + 0.4, 0.05);
      const a = this.osc('triangle', midi, 0, t, stop);
      const b = this.osc('sine', midi + 24, 3, t, stop);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.5, t);
      bg.gain.setTargetAtTime(0, t, 0.03);
      a.connect(g);
      b.connect(bg).connect(g);
      g.connect(out);
      return;
    }
    const stop = t + dur + 0.5;
    const f = this.lpf(600, style === 'oud' ? 3 : 1.6);
    const top = (style === 'square' ? 2600 : 4200) * (0.6 + this.bright);
    f.frequency.setValueAtTime(top, t);
    f.frequency.setTargetAtTime(500 + 600 * this.bright, t, style === 'oud' ? 0.05 : 0.08);
    const g = this.amp(t, 0.003, vel, 0, style === 'oud' ? 0.14 : 0.1, t + dur, 0.06);
    f.connect(g).connect(out);
    if (style === 'oud') {
      const o = this.osc('sawtooth', midi, 0, t, stop);
      o.detune.setValueAtTime(35, t);
      o.detune.setTargetAtTime(0, t, 0.02);
      o.connect(f);
      this.osc('triangle', midi + 12, 4, t, stop).connect(f);
    } else if (style === 'square') {
      this.osc('square', midi, -5, t, stop).connect(f);
      this.osc('sawtooth', midi, 6, t, stop).connect(f);
    } else {
      this.osc('sawtooth', midi, -9, t, stop).connect(f);
      this.osc('sawtooth', midi, 9, t, stop).connect(f);
    }
  }

  /** Spiccato string ostinato: a short, bright bow stroke. */
  ost(t: number, midi: number, vel: number, len = 0.13): void {
    const stop = t + len + 0.3;
    const f = this.lpf(1300 + 3200 * this.bright, 1.2);
    const g = this.amp(t, 0.006, vel, 0, len * 0.42, t + len, 0.03);
    f.connect(g).connect(this.inputs.ost);
    this.osc('sawtooth', midi, -9, t, stop).connect(f);
    this.osc('sawtooth', midi, 9, t, stop).connect(f);
    const low = this.ctx.createGain();
    low.gain.value = 0.5;
    this.osc('sawtooth', midi - 12, 0, t, stop).connect(low).connect(f);
  }

  lead(t: number, dur: number, midi: number, vel: number, style: LeadStyle, fromMidi?: number): void {
    const out = this.inputs.lead;
    const end = t + dur;
    const stop = end + 0.6;
    const glide = (o: OscillatorNode): OscillatorNode => {
      if (fromMidi !== undefined && fromMidi !== midi) {
        o.frequency.setValueAtTime(mtof(fromMidi), t);
        o.frequency.exponentialRampToValueAtTime(mtof(midi), t + 0.06);
      }
      return o;
    };
    if (style === 'glass') {
      this.bellTo(out, t, midi, vel * 0.8, Math.max(0.8, dur + 0.4));
      const g = this.amp(t, 0.02, vel * 0.5, vel * 0.35, 0.2, end, 0.25);
      const o = this.osc('sine', midi, 0, t, stop);
      this.vibrato([o], t, stop, 4.6, 7, 0.25);
      o.connect(g).connect(out);
      return;
    }
    if (style === 'flute') {
      const g = this.amp(t, 0.06, vel, vel * 0.85, 0.2, end, 0.09);
      const a = glide(this.osc('sine', midi, 0, t, stop));
      const b = glide(this.osc('triangle', midi, 0, t, stop));
      const bg = this.ctx.createGain();
      bg.gain.value = 0.35;
      this.vibrato([a, b], t, stop, 5.1, 9, 0.18);
      a.connect(g);
      b.connect(bg).connect(g);
      g.connect(out);
      return;
    }
    if (style === 'reed') {
      const g = this.amp(t, 0.03, vel * 0.9, vel * 0.8, 0.15, end, 0.07);
      const o = this.osc(this.wave('reed', midi), midi, 0, t, stop);
      o.detune.setValueAtTime(-90, t); // scooped ornament into the note
      o.detune.setTargetAtTime(0, t, 0.035);
      this.vibrato([o], t, stop, 6.2, 16, 0.14);
      const f = this.lpf(2600 + 2400 * this.bright, 1);
      o.connect(f).connect(g).connect(out);
      return;
    }
    const brass = style === 'brass';
    const f = this.lpf(700, brass ? 1.4 : 2.2);
    const top = (brass ? 2400 : 3600) * (0.6 + this.bright * 0.9);
    f.frequency.setValueAtTime(brass ? 500 : top, t);
    f.frequency.linearRampToValueAtTime(top, t + (brass ? 0.07 : 0.01));
    f.frequency.setTargetAtTime(top * 0.6, t + 0.08, 0.25);
    const g = this.amp(t, brass ? 0.045 : 0.012, vel * 0.8, vel * 0.65, 0.2, end, 0.08);
    const a = glide(this.osc('sawtooth', midi, -7, t, stop));
    const b = glide(this.osc('sawtooth', midi, 7, t, stop));
    this.vibrato([a, b], t, stop, 5.4, 8, 0.25);
    a.connect(f);
    b.connect(f);
    f.connect(g).connect(out);
  }

  /** Low brass swell on a chord. */
  brass(t: number, dur: number, midis: readonly number[], vel: number): void {
    const end = t + dur;
    const stop = end + 0.8;
    const f = this.lpf(300, 1);
    const top = 900 + 2200 * this.bright;
    const rise = Math.min(0.35, dur * 0.4);
    f.frequency.setValueAtTime(280, t);
    f.frequency.linearRampToValueAtTime(top, t + rise);
    f.frequency.setTargetAtTime(top * 0.55, t + rise, 0.5);
    const g = this.amp(t, Math.min(0.09, dur * 0.3), vel, vel * 0.8, 0.4, end, 0.12);
    f.connect(g).connect(this.inputs.brass);
    const per = 0.55 / Math.sqrt(midis.length);
    for (const m of midis) {
      for (const c of [-8, 7]) {
        const o = this.osc('sawtooth', m, c, t, stop);
        o.detune.setValueAtTime(c - 40, t); // brass scoop
        o.detune.setTargetAtTime(c, t, 0.03);
        const og = this.ctx.createGain();
        og.gain.value = per;
        o.connect(og).connect(f);
      }
    }
  }

  /** The Chorus: formant voices, slow swell, a crystal bell an octave above. */
  choir(t: number, dur: number, midi: number, vel: number): void {
    const end = t + dur;
    const stop = end + 2;
    const g = this.amp(t, Math.min(0.45, dur * 0.4), vel, vel, 1, end, 0.4);
    g.connect(this.inputs.choir);
    const oscs: OscillatorNode[] = [];
    for (const [kind, cents, level] of [['ah', -9, 0.5], ['oo', 8, 0.5], ['ah', 3, 0.3]] as const) {
      const o = this.osc(this.wave(kind, midi), midi, cents, t, stop);
      const og = this.ctx.createGain();
      og.gain.value = level;
      o.connect(og).connect(g);
      oscs.push(o);
    }
    const low = this.osc(this.wave('oo', midi - 12), midi - 12, 0, t, stop);
    const lg = this.ctx.createGain();
    lg.gain.value = 0.35;
    low.connect(lg).connect(g);
    oscs.push(low);
    this.vibrato(oscs, t, stop, 4.7, 10, 0.3);
    this.bellTo(this.inputs.choir, t + 0.02, midi + 12, vel * 0.22, 1.6, 2.76);
  }

  bell(t: number, midi: number, vel: number): void {
    this.bellTo(this.inputs.arp, t, midi, vel, 1.4);
  }

  private bellTo(out: AudioNode, t: number, midi: number, vel: number, decay: number, ratio = 3.5): void {
    const stop = t + decay * 2.2 + 0.1;
    const f = mtof(midi);
    const car = this.osc('sine', midi, 0, t, stop);
    const mod = this.ctx.createOscillator();
    mod.frequency.value = f * ratio;
    const idx = this.ctx.createGain();
    idx.gain.setValueAtTime(f * (1.2 + this.bright * 1.4), t);
    idx.gain.setTargetAtTime(0, t, decay * 0.22);
    mod.connect(idx).connect(car.frequency);
    mod.start(t);
    mod.stop(stop);
    const g = this.amp(t, 0.002, vel, 0, decay * 0.4, t + decay * 2, 0.05);
    car.connect(g).connect(out);
  }

  /** Kit hit from the bank (`id` without the `drum_` prefix). `offset` starts inside the buffer (risers). */
  drum(t: number, id: string, vel: number, rate = 1, offset = 0): void {
    const buf = this.drumBuffer(`drum_${id}`);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    if (offset > 0) {
      g.gain.setValueAtTime(0, t); // entering a riser half way: no hard edge
      g.gain.linearRampToValueAtTime(vel, t + 0.03);
    } else g.gain.value = vel;
    src.connect(g).connect(this.inputs.drums);
    src.start(t, Math.max(0, offset));
  }
}
