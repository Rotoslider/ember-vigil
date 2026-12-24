/**
 * Generative adaptive score. A 16th-note sequencer reads the data in ./data.ts and plays the Band:
 *  - state (menu / build / combat / crisis / boss …) picks mood, tempo range, groove and arrangement;
 *  - intensity 0–1 adds/removes layers, picks pattern tiers, drives tempo and brightness;
 *  - biome picks key, mode, progression, instruments and kit;
 *  - threat (cores in danger) fades in the Chorus motif, sung against the harmony;
 *  - transitions are bar-aligned (riser + fill into the bar line, impact on it); victory/defeat
 *    cut in on the next beat with a composed stinger and then settle into their own loop.
 * Runs on any BaseAudioContext: real-time via `start()`, offline by calling `scheduleUntil()` once.
 */
import type { MusicState } from '../../core/engine';
import { Rng, clamp, clamp01, lerp, smoothstep } from '../../core/util';
import { CHORUS_MOTIF } from '../sfx/chorus';
import { Band, type LayerName } from './band';
import {
  BASS, BIOMES_MUSIC, CHORD_TONES, GROOVES, STATES, STATE_ENERGY, STINGERS, THEME_A, THEME_B, THEME_RIFF,
  type BiomePalette, type Chord, type StateScore, type ThemeNote,
} from './data';

const VEL: Record<string, number> = { X: 1, x: 0.78, o: 0.5, '-': 0.28 };
const OST_RHYTHM = 'x.xxx.xxx.xxx.xx';
const OST_TONES = [0, 0, 2, 0, 1, 0, 2, 1];
const LOOKAHEAD = 0.25;

export interface MusicInfo {
  state: MusicState;
  biome: string;
  bar: number;
  step: number;
  tempo: number;
  chord: string;
  intensity: number;
  threat: number;
  layers: string[];
}

export class MusicEngine {
  readonly band: Band;
  private state: MusicState = 'silent';
  private pendingState: MusicState | null = null;
  private biome = 'verdant';
  private pendingBiome: string | null = null;
  private pal: BiomePalette = BIOMES_MUSIC.verdant;
  private score: StateScore = STATES.silent;
  private intensity = 0.3;
  private threat = 0;
  private speed = 1;
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly rng: Rng;
  // transport
  private bar = 0;
  private step = 0;
  private nextTime = 0;
  private barStart = 0;
  private tempo = 90;
  private stepDur = 60 / 90 / 4;
  // per-bar harmony / arrangement
  private chord: Chord = [0, 'm'];
  private tones: readonly number[] = [0, 3, 7];
  private ladder: number[] = [];
  private arp: readonly number[] = BIOMES_MUSIC.verdant.arps[0];
  private readonly on: Record<LayerName, boolean> = { pad: false, bass: false, arp: false, ost: false, lead: false, brass: false, choir: false, drums: false };
  private chorusLevel = 0;
  private fill = false;
  private stingerBars = 0;
  private motifIndex = 0;
  private leadNotes = new Map<number, ThemeNote>();
  private leadCycle = 0;
  private prevLead: number | undefined;

  constructor(
    private readonly ctx: BaseAudioContext,
    out: { dry: AudioNode; verb: AudioNode },
    drumBuffer: (id: string) => AudioBuffer | null,
    seed = 0x51ced,
  ) {
    this.band = new Band(ctx, out, drumBuffer);
    this.rng = new Rng(seed);
  }

  // ───────────────────────────────────────────── public controls
  setState(s: MusicState): void {
    if (s === this.state && !this.pendingState) return;
    if (s === this.state) {
      this.pendingState = null;
      return;
    }
    if (s === 'silent') {
      this.pendingState = null;
      this.state = 'silent';
      this.score = STATES.silent;
      this.running = false;
      this.band.setMaster(0, this.ctx.currentTime, 0.5);
      return;
    }
    this.pendingState = s;
    if (!this.running) {
      this.running = true;
      this.step = 0;
      this.bar = 0;
      this.nextTime = this.ctx.currentTime + 0.08;
      this.band.setMaster(1, this.ctx.currentTime, 0.3);
      return;
    }
    // announce an upward transition: riser that lands on the bar line + a fill in the last beat
    const up = STATE_ENERGY[s] - STATE_ENERGY[this.state];
    if (up > 0 && s !== 'victory' && s !== 'defeat') {
      const now = this.ctx.currentTime;
      const barEnd = this.barStart + 16 * this.stepDur;
      const lead = barEnd - now;
      if (lead > 0.45) {
        const start = Math.max(now + 0.02, barEnd - 2);
        this.band.drum(start, 'riser', 0.75, 1, 2 - (barEnd - start));
        this.fill = true;
      }
    }
  }
  setIntensity(v: number): void {
    this.intensity = clamp01(v);
    if (this.running) this.band.setBright(this.brightness(), this.ctx.currentTime);
  }
  setBiome(b: string): void {
    const key = BIOMES_MUSIC[b] ? b : 'verdant';
    if (key === this.biome && !this.pendingBiome) return;
    this.pendingBiome = key;
  }
  /** 0–1: how threatened the cores are. Fades in the Chorus motif on top of any state. */
  setThreat(v: number): void {
    this.threat = clamp01(v);
  }
  /** Game speed multiplier: nudges the tempo (2× ≈ +5 %, 4× ≈ +10 %). */
  setSpeed(mult: number): void {
    this.speed = mult > 0 ? mult : 1;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 40);
  }
  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
  private tick(): void {
    // background tabs throttle timers to 1 Hz: schedule further ahead there
    const hidden = typeof document !== 'undefined' && document.hidden;
    this.scheduleUntil(this.ctx.currentTime + (hidden ? 1.6 : LOOKAHEAD));
  }

  info(): MusicInfo {
    return {
      state: this.state, biome: this.biome, bar: this.bar, step: this.step, tempo: Math.round(this.tempo * 10) / 10,
      chord: `${this.chord[0]}${this.chord[1]}`, intensity: this.intensity, threat: this.chorusLevel,
      layers: (Object.keys(this.on) as LayerName[]).filter((k) => this.on[k]),
    };
  }

  // ───────────────────────────────────────────── sequencer
  scheduleUntil(until: number): void {
    if (!this.running) return;
    if (this.nextTime < this.ctx.currentTime - 0.2) {
      // fell behind (tab was suspended): restart the bar from now rather than bursting stale notes
      this.nextTime = this.ctx.currentTime + 0.05;
      this.step = 0;
    }
    while (this.running && this.nextTime < until) {
      if (this.step === 0) this.onBar(this.nextTime);
      this.onStep(this.step, this.nextTime);
      this.nextTime += this.stepDur;
      this.step = (this.step + 1) % 16;
      if (this.step === 0) this.bar++;
      else if (this.step % 4 === 0 && (this.pendingState === 'victory' || this.pendingState === 'defeat')) this.step = 0; // stingers cut in on the beat
    }
  }

  private brightness(): number {
    return clamp01(0.22 + this.intensity * 0.62 + (this.score.mood === 'battle' ? 0.08 : 0));
  }

  private onBar(t: number): void {
    let changed = false;
    const band = this.band;
    if (this.pendingBiome) {
      this.biome = this.pendingBiome;
      this.pal = BIOMES_MUSIC[this.biome];
      this.pendingBiome = null;
      changed = true;
    }
    if (this.pendingState) {
      const prev = this.state;
      this.state = this.pendingState;
      this.pendingState = null;
      this.score = STATES[this.state];
      this.bar = 0;
      this.leadCycle = 0;
      this.leadNotes.clear();
      this.prevLead = undefined;
      changed = true;
      const up = STATE_ENERGY[this.state] - STATE_ENERGY[prev];
      this.stingerBars = 0;
      if (this.state === 'victory' || this.state === 'defeat') this.stingerBars = STINGERS[this.state].bars;
      else if (up > 0 && prev !== 'silent') {
        band.drum(t, 'impact', Math.min(1, 0.45 + 0.13 * up));
        if (STATE_ENERGY[this.state] >= 4) band.drum(t, 'crash', 0.7);
      } else if (up < 0) band.bell(t, this.pal.tonic + 36, 0.35);
    }
    this.barStart = t;
    this.fill = false;
    const sc = this.score;
    const pal = this.pal;

    // tempo: follows intensity, changes only on bar lines, slews gently inside a state
    let target = lerp(sc.tempo[0], sc.tempo[1], this.intensity) + pal.tempo;
    target *= 1 + 0.05 * Math.log2(clamp(this.speed, 0.5, 8));
    this.tempo = changed ? target : this.tempo + clamp(target - this.tempo, -5, 5);
    this.stepDur = 60 / this.tempo / 4;
    const barDur = this.stepDur * 16;
    band.setDelay(this.stepDur * 3, t);
    band.setBright(this.brightness(), t);

    // harmony
    const prog = pal.prog[sc.mood];
    this.chord = prog[this.bar % prog.length];
    const [root, q] = this.chord;
    this.tones = CHORD_TONES[q];
    const base = pal.tonic + 24 + root - (root > 8 ? 12 : 0);
    this.ladder = [];
    for (let o = 0; o < 2; o++) for (const x of this.tones.slice(0, 3)) this.ladder.push(base + x + 12 * o);

    // arrangement: which layers are in (with a little hysteresis so a wobbling intensity doesn't flap)
    const stinger = this.bar < this.stingerBars;
    const fadeTc = changed ? 0.22 : 0.8;
    const want = (name: Exclude<LayerName, 'choir'>): boolean => this.intensity >= sc.enter[name] - (this.on[name] ? 0.06 : 0);
    for (const name of ['pad', 'bass', 'arp', 'ost', 'lead', 'brass', 'drums'] as const) {
      this.on[name] = !stinger && want(name);
      band.setLayer(name, stinger ? (name === 'bass' || name === 'ost' ? 0 : 1) : this.on[name] ? sc.level : 0, t, fadeTc);
    }
    const autoThreat = this.state === 'combat' ? smoothstep(0.72, 1, this.intensity) * 0.35 : 0;
    this.chorusLevel = clamp01(Math.max(sc.chorus, this.threat, autoThreat));
    this.on.choir = this.chorusLevel > 0.04;
    band.setLayer('choir', stinger ? 1 : this.chorusLevel * (0.55 + 0.45 * this.chorusLevel), t, stinger ? 0.1 : 1.2);
    band.setMaster(1, t, 0.3);

    if (stinger) {
      if (this.bar === 0) this.playStinger(t);
      return;
    }

    if (this.on.pad) {
      const voicing = this.tones.map((x) => pal.tonic + 12 + ((root + x) % 12)).sort((a, b) => a - b);
      voicing.push(voicing[0] + 12);
      if (this.tones.length <= 3) voicing.push(voicing[1] + 12);
      band.pad(t, barDur * 1.02, voicing, pal.pad, 0.9);
    }
    if (this.on.brass && this.bar % 2 === 0) {
      const r = pal.tonic + 12 + root - (root > 6 ? 12 : 0);
      band.brass(t, barDur * 2 * 0.94, [r, r + 7, r + 12], 0.9);
    }
    if (this.bar % 4 === 0 || changed) this.arp = this.rng.pick(pal.arps);
    if (this.bar % 8 === 7 && this.intensity >= 0.34) this.fill = true;

    // the Chorus motif: one note per bar (two in crisis/boss), cycling against the harmony
    if (this.on.choir) {
      const per = sc.mood === 'dire' && this.state !== 'defeat' ? 2 : 1;
      for (let k = 0; k < per; k++) {
        const semi = CHORUS_MOTIF[this.motifIndex++ % CHORUS_MOTIF.length];
        band.choir(t + (k * barDur) / per, (barDur / per) * 0.96, pal.tonic + 24 + semi, 0.9);
      }
    }

    // lead: 8-bar call & response built from the Vigil theme
    if (this.bar % 8 === 0) {
      this.leadNotes.clear();
      const put = (notes: readonly ThemeNote[], atBar: number, shift = 0): void => {
        for (const n of notes) this.leadNotes.set(atBar * 16 + n[0], [n[0], n[1], n[2] + shift]);
      };
      if (sc.mood === 'calm') put(this.leadCycle % 2 ? THEME_B : THEME_A, 0);
      else {
        put(THEME_RIFF, 0);
        put(THEME_RIFF, 2, 2);
        if (this.intensity > 0.8 || this.leadCycle % 2) put(THEME_RIFF, 6, this.leadCycle % 2 ? 4 : 0);
      }
      this.leadCycle++;
    }
  }

  private degreeToMidi(deg: number): number {
    const scale = this.pal.scale[this.score.mood];
    const pc = this.pal.tonic % 12;
    const base = 72 + pc - (pc > 6 ? 12 : 0);
    return base + scale[((deg % 7) + 7) % 7] + 12 * Math.floor(deg / 7);
  }

  /** Move a note onto the nearest tone of the current chord if one is within a whole step. */
  private snap(midi: number): number {
    const root = this.pal.tonic + this.chord[0];
    let best = midi;
    let bd = 3;
    for (const x of this.tones) {
      const pc = (((root + x - midi) % 12) + 18) % 12 - 6; // signed distance to that pitch class
      if (Math.abs(pc) < bd) {
        bd = Math.abs(pc);
        best = midi + pc;
      }
    }
    return best;
  }

  private onStep(step: number, t0: number): void {
    if (this.bar < this.stingerBars) return;
    const band = this.band;
    const sc = this.score;
    const pal = this.pal;
    const sd = this.stepDur;
    const t = t0 + (step % 2 === 1 ? pal.swing * sd : 0);
    const tier = this.intensity < 0.34 ? 0 : this.intensity < 0.67 ? 1 : 2;
    const human = (): number => 0.92 + this.rng.next() * 0.16;
    const root = this.chord[0];

    if (this.on.drums) {
      const g = GROOVES[sc.groove][tier];
      const kit = pal.kit;
      const inFill = this.fill && step >= 12;
      const hit = (row: string | undefined, id: string, level = 1, rate = 1): boolean => {
        const v = row ? VEL[row[step]] : undefined;
        if (!v) return false;
        band.drum(t, id, v * level * human(), rate);
        return true;
      };
      if (hit(g.kick, kit.kick)) band.pumpAt(t, 0.32);
      if (inFill) {
        const i = step - 12;
        band.drum(t, kit.tom[2 - Math.min(2, i)], 0.6 + 0.12 * i);
        if (i === 3) band.drum(t + sd * 0.5, kit.snare, 0.8);
      } else {
        hit(g.snare, kit.snare);
        hit(g.hat, kit.hat, 0.9, 0.98 + this.rng.next() * 0.04);
        hit(g.open, kit.open, 0.8);
        hit(g.perc, kit.perc, 0.85);
        hit(g.tom, kit.tom[(step * 5 + this.bar) % 3], 0.7);
      }
      hit(g.big, kit.big === 'impact' ? 'taiko' : kit.big, 0.95);
      if (step === 0 && this.bar % 8 === 0 && tier === 2) band.drum(t, 'crash', 0.6);
    }

    if (this.on.bass) {
      const pat = BASS[sc.bass[tier]];
      const c = pat[step];
      if (c !== '.' && c !== '_') {
        let len = 1;
        while (step + len < 16 && pat[step + len] === '_') len++;
        const r = pal.tonic + root - (root > 7 ? 12 : 0);
        band.bass(t, len * sd * 0.92, r + (c === 'f' ? 7 : c === 'o' ? 12 : 0), (c === 'R' ? 1 : 0.85) * human(), c === 'R');
      }
    }

    if (this.on.arp && step % sc.arpDiv === 0) {
      const idx = this.arp[step];
      if (idx >= 0) band.pluck(t, this.ladder[idx % this.ladder.length], (step % 4 === 0 ? 0.85 : 0.6) * human(), pal.pluck, sd * sc.arpDiv * 0.95);
    }

    if (this.on.ost && OST_RHYTHM[step] === 'x') {
      const tone = this.tones[OST_TONES[(step >> 1) % 8] % this.tones.length];
      band.ost(t, pal.tonic + 12 + root + tone - (root > 8 ? 12 : 0), (step % 4 === 0 ? 0.95 : 0.62) * human(), sd * 0.9);
    }

    if (this.on.lead) {
      const n = this.leadNotes.get((this.bar % 8) * 16 + step);
      if (n) {
        let midi = this.degreeToMidi(n[2]);
        if (n[1] >= 6) midi = this.snap(midi);
        band.lead(t, n[1] * sd * 0.94, midi, 0.85 * human(), pal.lead, this.prevLead);
        this.prevLead = midi;
      }
    }
  }

  private playStinger(t: number): void {
    const band = this.band;
    const sd = this.stepDur;
    const base = this.pal.tonic;
    const st = STINGERS[this.state === 'victory' ? 'victory' : 'defeat'];
    for (const e of st.events) {
      const te = t + e.at * sd;
      const v = e.vel ?? 0.9;
      if (e.inst === 'drum') band.drum(te, e.drum === 'big' ? 'taiko' : e.drum === 'kick' ? this.pal.kit.kick : e.drum, v);
      else if (e.inst === 'bell') e.notes.forEach((n, i) => band.bell(te + i * (e.every ?? 0) * sd, base + n, v));
      else if (e.inst === 'brass') band.brass(te, e.len * sd, e.notes.map((n) => base + n), v);
      else if (e.inst === 'pad') band.pad(te, e.len * sd, e.notes.map((n) => base + n), 'lush', v);
      else if (e.inst === 'choir') for (const n of e.notes) band.choir(te, e.len * sd, base + n, v);
      else for (const n of e.notes) band.lead(te, e.len * sd, base + n, v, this.pal.lead === 'glass' ? 'brass' : this.pal.lead);
    }
  }
}
