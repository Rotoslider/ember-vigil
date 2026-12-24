/** Numeric audio analysis: used by the bank (loudness normalisation), tests and the dev page. */

export interface AudioMetrics {
  /** Seconds. */
  duration: number;
  /** Absolute sample peak (linear, max over channels). */
  peak: number;
  peakDb: number;
  /** RMS over the whole buffer, dBFS. */
  rmsDb: number;
  /** K-weighted-ish RMS of the loudest 400 ms window, dBFS — the bank's loudness measure. */
  loudDb: number;
  /** Power-weighted spectral centroid, Hz. */
  centroid: number;
  /** Fraction of 10 ms frames above −60 dBFS. */
  active: number;
  /** |mean| of the signal (DC offset). */
  dc: number;
  /** RMS of the last 5 ms, dBFS (one-shots must end near silence). */
  tailDb: number;
  /** For loops: jump between last and first sample relative to the RMS sample-to-sample step (≲3 = clean seam). */
  seam: number;
  /** Share of spectral power below 250 Hz / 250–2000 Hz / above 2 kHz (sums to 1). */
  bands: [low: number, mid: number, high: number];
  /** 0–1 inter-channel correlation (1 = mono). */
  corr: number;
}

export const toDb = (v: number): number => (v > 1e-10 ? 20 * Math.log10(v) : -200);
export const fromDb = (db: number): number => Math.pow(10, db / 20);

/** In-place radix-2 FFT. */
export function fft(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

/** Magnitude spectrogram frames (Hann, hop = size/2). Returns power per bin per frame. */
export function spectrogram(x: Float32Array, size = 1024): Float32Array[] {
  const frames: Float32Array[] = [];
  const re = new Float32Array(size);
  const im = new Float32Array(size);
  const hop = size >> 1;
  for (let start = 0; start + size <= Math.max(size, x.length); start += hop) {
    for (let i = 0; i < size; i++) {
      const v = start + i < x.length ? x[start + i] : 0;
      re[i] = v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
      im[i] = 0;
    }
    fft(re, im);
    const p = new Float32Array(size >> 1);
    for (let k = 0; k < p.length; k++) p[k] = re[k] * re[k] + im[k] * im[k];
    frames.push(p);
    if (start + size >= x.length) break;
  }
  return frames;
}

function monoSum(ch: readonly Float32Array[]): Float32Array {
  if (ch.length === 1) return ch[0];
  const out = new Float32Array(ch[0].length);
  for (const c of ch) for (let i = 0; i < out.length; i++) out[i] += c[i] / ch.length;
  return out;
}

/** Loudest-window loudness with a light K-weighting (60 Hz high-pass + ≈+4 dB above 1.5 kHz). */
export function loudness(ch: readonly Float32Array[], sr: number, windowSec = 0.4): number {
  const n = ch[0].length;
  const win = Math.max(1, Math.min(n, Math.round(windowSec * sr)));
  const power = new Float64Array(n);
  const aHp = Math.exp((-2 * Math.PI * 60) / sr);
  const aSh = Math.exp((-2 * Math.PI * 1500) / sr);
  for (const c of ch) {
    let lp1 = 0, lp2 = 0;
    for (let i = 0; i < n; i++) {
      lp1 = c[i] + (lp1 - c[i]) * aHp;
      const hp = c[i] - lp1;
      lp2 = hp + (lp2 - hp) * aSh;
      const y = hp + (hp - lp2) * 0.58;
      power[i] += (y * y) / ch.length;
    }
  }
  let acc = 0;
  for (let i = 0; i < win; i++) acc += power[i];
  let best = acc;
  for (let i = win; i < n; i++) {
    acc += power[i] - power[i - win];
    if (acc > best) best = acc;
  }
  return toDb(Math.sqrt(Math.max(0, best) / win));
}

export function analyze(ch: readonly Float32Array[], sr: number): AudioMetrics {
  const n = ch[0].length;
  let peak = 0, sq = 0, sum = 0;
  for (const c of ch) {
    for (let i = 0; i < n; i++) {
      const v = c[i];
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      sq += v * v;
      sum += v;
    }
  }
  const rms = Math.sqrt(sq / (n * ch.length));
  const mono = monoSum(ch);
  // centroid
  const frames = spectrogram(mono, 2048);
  let num = 0, den = 0;
  const bands: [number, number, number] = [0, 0, 0];
  for (const p of frames) {
    for (let k = 1; k < p.length; k++) {
      const f = (k * sr) / 2048;
      num += p[k] * f;
      den += p[k];
      bands[f < 250 ? 0 : f < 2000 ? 1 : 2] += p[k];
    }
  }
  if (den > 0) for (let b = 0; b < 3; b++) bands[b] /= den;
  let dsq = 0;
  for (let i = 1; i < n; i++) dsq += (mono[i] - mono[i - 1]) ** 2;
  const stepRms = Math.sqrt(dsq / Math.max(1, n - 1));
  // activity
  const hop = Math.round(sr * 0.01);
  let act = 0, total = 0;
  for (let s = 0; s + hop <= n; s += hop) {
    let e = 0;
    for (let i = s; i < s + hop; i++) e += mono[i] * mono[i];
    if (Math.sqrt(e / hop) > 0.001) act++;
    total++;
  }
  const tailN = Math.min(n, Math.round(sr * 0.005));
  let te = 0;
  for (let i = n - tailN; i < n; i++) te += mono[i] * mono[i];
  let corr = 1;
  if (ch.length > 1) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) {
      ab += ch[0][i] * ch[1][i];
      aa += ch[0][i] * ch[0][i];
      bb += ch[1][i] * ch[1][i];
    }
    corr = aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 1;
  }
  return {
    duration: n / sr,
    peak,
    peakDb: toDb(peak),
    rmsDb: toDb(rms),
    loudDb: loudness(ch, sr),
    centroid: den > 0 ? num / den : 0,
    active: total ? act / total : 0,
    dc: Math.abs(sum / (n * ch.length)),
    tailDb: toDb(Math.sqrt(te / tailN)),
    seam: stepRms > 0 ? Math.abs(mono[0] - mono[n - 1]) / stepRms : 0,
    bands,
    corr,
  };
}

/** Pearson correlation of two amplitude envelopes (10 ms RMS frames) — speech-intelligibility proxy. */
export function envelopeCorrelation(a: Float32Array, b: Float32Array, sr: number, lagSearchSec = 0.08): number {
  const hop = Math.round(sr * 0.01);
  const env = (x: Float32Array): Float32Array => {
    const out = new Float32Array(Math.floor(x.length / hop));
    for (let f = 0; f < out.length; f++) {
      let e = 0;
      for (let i = f * hop; i < (f + 1) * hop; i++) e += x[i] * x[i];
      out[f] = Math.sqrt(e / hop);
    }
    return out;
  };
  const ea = env(a), eb = env(b);
  const maxLag = Math.round(lagSearchSec / 0.01);
  let best = -1;
  for (let lag = 0; lag <= maxLag; lag++) {
    const n = Math.min(ea.length, eb.length - lag);
    if (n < 8) break;
    let ma = 0, mb = 0;
    for (let i = 0; i < n; i++) { ma += ea[i]; mb += eb[i + lag]; }
    ma /= n; mb /= n;
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < n; i++) {
      const x = ea[i] - ma, y = eb[i + lag] - mb;
      ab += x * y; aa += x * x; bb += y * y;
    }
    const c = aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : 0;
    if (c > best) best = c;
  }
  return best;
}

// ───────────────────────────────────────────────────────────── broadcast loudness (ITU-R BS.1770-4 / EBU R128)
/** K-weight one channel (high shelf + RLB high-pass, coefficients derived for any sample rate). */
export function kWeight(x: Float32Array, sr: number): Float32Array {
  const biquad = (src: Float32Array, b0: number, b1: number, b2: number, a1: number, a2: number): Float32Array => {
    const out = new Float32Array(src.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < src.length; i++) {
      const v = src[i];
      const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y;
      out[i] = y;
    }
    return out;
  };
  let K = Math.tan((Math.PI * 1681.974450955533) / sr);
  let Q = 0.7071752369554196;
  const Vh = Math.pow(10, 3.999843853973347 / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const s1 = biquad(x, (Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  K = Math.tan((Math.PI * 38.13547087602444) / sr);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  return biquad(s1, 1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
}

export interface Loudness {
  /** Gated integrated loudness, LUFS. */
  integrated: number;
  /** EBU loudness range, LU. */
  range: number;
  /** Loudest 400 ms / 3 s, LUFS. */
  momentaryMax: number;
  shortMax: number;
  /** Momentary loudness every 100 ms. */
  momentary: number[];
}

/** Integrated / short-term / momentary loudness and loudness range. A mono buffer counts as one speaker. */
export function measureLoudness(ch: readonly Float32Array[], sr: number): Loudness {
  const hop = Math.round(sr * 0.1);
  const n = Math.max(1, Math.floor(ch[0].length / hop));
  const cells = new Float64Array(n);
  for (const c of ch) {
    const k = kWeight(c, sr);
    for (let j = 0; j < n; j++) {
      let e = 0;
      const end = Math.min(k.length, (j + 1) * hop);
      for (let i = j * hop; i < end; i++) e += k[i] * k[i];
      cells[j] += e / hop;
    }
  }
  const lufs = (p: number): number => (p > 1e-12 ? -0.691 + 10 * Math.log10(p) : -120);
  const windows = (len: number): number[] => {
    const out: number[] = [];
    const w = Math.min(len, n);
    for (let j = 0; j + w <= n; j++) {
      let e = 0;
      for (let i = j; i < j + w; i++) e += cells[i];
      out.push(e / len);
    }
    return out;
  };
  const mom = windows(4), short = windows(30);
  const mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const loud = mom.filter((p) => lufs(p) > -70);
  const gate = lufs(mean(loud)) - 10;
  const kept = loud.filter((p) => lufs(p) > gate);
  const st = short.filter((p) => lufs(p) > -70);
  const stGate = lufs(mean(st)) - 20;
  const lra = st.map(lufs).filter((v) => v > stGate).sort((a, b) => a - b);
  const at = (q: number): number => lra[Math.min(lra.length - 1, Math.round(q * (lra.length - 1)))];
  return {
    integrated: kept.length ? lufs(mean(kept)) : -120,
    range: lra.length > 1 ? at(0.95) - at(0.1) : 0,
    momentaryMax: lufs(Math.max(0, ...mom)),
    shortMax: lufs(Math.max(0, ...short)),
    momentary: mom.map(lufs),
  };
}

/** Inter-sample peak: 4× oversampling with a 48-tap windowed-sinc interpolator (linear value). */
export function truePeak(ch: readonly Float32Array[]): number {
  const T = 12;
  const fir = [1, 2, 3].map((p) => {
    const h = new Float32Array(T * 2);
    let sum = 0;
    for (let i = 0; i < h.length; i++) {
      const x = i - T + 1 - p / 4;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / T);
      h[i] = (Math.sin(Math.PI * x) / (Math.PI * x)) * w;
      sum += h[i];
    }
    for (let i = 0; i < h.length; i++) h[i] /= sum;
    return h;
  });
  let peak = 0;
  for (const c of ch) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  // only the neighbourhood of high samples can exceed the sample peak
  const floor = peak * 0.6;
  let best = peak;
  for (const c of ch) {
    for (let i = T; i < c.length - T; i++) {
      if (Math.abs(c[i]) < floor && Math.abs(c[i + 1]) < floor) continue;
      for (const h of fir) {
        let v = 0;
        for (let k = 0; k < h.length; k++) v += c[i - T + 1 + k] * h[k];
        if (v < 0) v = -v;
        if (v > best) best = v;
      }
    }
  }
  return best;
}

export interface SpectrumStats {
  centroid: number;
  /** Power shares: below 120 Hz / 120 Hz–2 kHz / 2–8 kHz / above 8 kHz. */
  bands: [number, number, number, number];
  /** Strongest 1/6-octave band inside 2–5 kHz: centre and its share of the total power (narrow harsh peaks). */
  harshHz: number;
  harshShare: number;
  /** dB of that band over the mean of the bands half an octave either side (how much it sticks out). */
  harshProminence: number;
  /** Octave-band levels from 31 Hz to 16 kHz, dB relative to the total. */
  octaves: number[];
}

export function spectrumStats(ch: readonly Float32Array[], sr: number): SpectrumStats {
  const size = 4096;
  const acc = new Float64Array(size / 2);
  for (const c of ch) for (const f of spectrogram(c, size)) for (let k = 0; k < acc.length; k++) acc[k] += f[k];
  const hz = sr / size;
  let total = 0, num = 0;
  const bands: [number, number, number, number] = [0, 0, 0, 0];
  for (let k = 1; k < acc.length; k++) {
    const f = k * hz;
    total += acc[k];
    num += acc[k] * f;
    bands[f < 120 ? 0 : f < 2000 ? 1 : f < 8000 ? 2 : 3] += acc[k];
  }
  const range = (lo: number, hi: number): number => {
    let e = 0;
    for (let k = Math.max(1, Math.ceil(lo / hz)); k < acc.length && k * hz < hi; k++) e += acc[k];
    return e;
  };
  const sixth = (i: number): [number, number] => [1000 * 2 ** ((i - 0.5) / 6), 1000 * 2 ** ((i + 0.5) / 6)];
  let harshHz = 0, harsh = 0, idx = 6;
  for (let i = 6; i <= 14; i++) {
    const e = range(...sixth(i));
    if (e > harsh) { harsh = e; harshHz = 1000 * 2 ** (i / 6); idx = i; }
  }
  const around = [-3, -2, 2, 3].map((d) => range(...sixth(idx + d)));
  const avg = around.reduce((a, b) => a + b, 0) / around.length;
  const t = Math.max(total, 1e-20);
  return {
    centroid: num / t,
    bands: bands.map((b) => b / t) as [number, number, number, number],
    harshHz, harshShare: harsh / t, harshProminence: 10 * Math.log10(Math.max(harsh, 1e-20) / Math.max(avg, 1e-20)),
    octaves: Array.from({ length: 10 }, (_, i) => 10 * Math.log10(Math.max(1e-12, range(31.25 * 2 ** (i - 0.5), 31.25 * 2 ** (i + 0.5)) / t))),
  };
}
