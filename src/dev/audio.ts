/**
 * Audio lab (/dev/audio.html): audition every sfx, drive the adaptive score, test the voice chains, watch the
 * meters, and run the offline numeric checks. Automation: `window.__dev.audio.*` (see README in src/audio).
 */
import type { MusicState, SfxLoopHandle } from '../core/engine';
import type { Speaker } from '../core/types';
import { SFX_DEFS, SFX_IDS, analyze, createAudio, renderSfx, spectrogram, type AudioMetrics } from '../audio/index';
import { masterCalibration, renderMusicOffline, renderVoiceOffline, stressOffline } from '../audio/offline';
import * as report from '../audio/report';

const TTS_BRIDGE = 'http://192.168.1.20:8004/v1/audio/speech';
const STATES: MusicState[] = ['silent', 'menu', 'briefing', 'build', 'combat', 'crisis', 'boss', 'victory', 'defeat'];
const BIOMES = ['verdant', 'glacier', 'dunes', 'caldera', 'orbital'];
const SPEAKERS: Speaker[] = ['vesta', 'rook', 'atlas', 'cantor', 'system'];
const LINE = 'Warden, the Chorus is moving on the eastern ramp. Hold the line, and keep the cores burning.';

const audio = createAudio();
const volumes = { master: 0.8, sfx: 0.8, music: 0.55, voice: 1 };
audio.setVolumes(volumes);

// ───────────────────────────────────────────── tiny DOM helpers
const style = document.createElement('style');
style.textContent = `
  :root{color-scheme:dark} body{margin:0;padding:20px;background:#0c0f13;color:#cfd6dd;font:13px/1.45 system-ui,sans-serif}
  h1{font-size:18px;margin:0 0 12px;color:#ffb066} h2{font-size:12px;margin:0 0 8px;color:#8fa0b0;letter-spacing:.04em}
  .cols{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(320px,1fr);gap:16px;align-items:start}
  section{background:#141a21;border:1px solid #232c36;border-radius:6px;padding:12px;margin-bottom:12px}
  button{background:#1e2731;color:inherit;border:1px solid #33404d;border-radius:4px;padding:4px 8px;margin:0 4px 4px 0;font:inherit;cursor:pointer}
  button:hover{background:#2a3643} button.on{background:#7a3f12;border-color:#ff9a4a;color:#fff}
  label{display:grid;grid-template-columns:110px 1fr 40px;gap:8px;align-items:center;margin:3px 0} input[type=range]{width:100%}
  canvas{width:100%;height:110px;display:block;background:#090c10;border-radius:4px} pre{margin:0;white-space:pre-wrap;font-size:12px;color:#9fb0bf}
  textarea{width:100%;box-sizing:border-box;background:#0c1116;color:inherit;border:1px solid #33404d;border-radius:4px;padding:6px;font:inherit}`;
document.head.append(style);
function el<K extends keyof HTMLElementTagNameMap>(tag: K, parent: Element, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  parent.append(e);
  return e;
}
function section(parent: Element, title: string): HTMLElement {
  const s = el('section', parent);
  el('h2', s, title);
  return s;
}
function button(parent: Element, text: string, fn: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = el('button', parent, text);
  b.onclick = () => {
    void audio.resume().then(() => fn(b));
  };
  return b;
}
function slider(parent: Element, name: string, value: number, fn: (v: number) => void, max = 1): void {
  const l = el('label', parent);
  el('span', l, name);
  const i = el('input', l);
  i.type = 'range';
  i.min = '0';
  i.max = String(max);
  i.step = '0.01';
  i.value = String(value);
  const out = el('span', l, value.toFixed(2));
  i.oninput = () => {
    out.textContent = Number(i.value).toFixed(2);
    fn(Number(i.value));
  };
}
/** Buttons where exactly one is lit. */
function radio(parent: Element, names: readonly string[], initial: string, fn: (v: string) => void): void {
  const all = names.map((n) =>
    button(parent, n, (b) => {
      for (const x of all) x.classList.toggle('on', x === b);
      fn(n);
    }),
  );
  for (const b of all) b.classList.toggle('on', b.textContent === initial);
}

// ───────────────────────────────────────────── layout
el('h1', document.body, 'Ember Vigil: audio lab');
const cols = el('div', document.body);
cols.className = 'cols';
const left = el('div', cols);
const right = el('div', cols);

// sfx
let pan = 0, dist = 0;
const sfxPos = (): { x: number; y: number; z: number } => ({ x: pan * 60, y: 0, z: -dist * 200 });
audio.setListener({ x: 0, y: 60, z: 35 }, { x: 0, y: -60, z: -35 }, { x: 0, y: 1, z: 0 });
const spec = document.createElement('canvas');
spec.width = 900;
spec.height = 110;
const specInfo = document.createElement('pre');
const loops = new Map<string, SfxLoopHandle>();
function drawSpectrogram(id: string): void {
  const r = renderSfx(id, 0);
  const frames = spectrogram(r.channels[0], 1024);
  const g = spec.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, spec.width, spec.height);
  const w = spec.width / frames.length;
  frames.forEach((f, x) => {
    for (let y = 0; y < spec.height; y++) {
      const hz = 40 * Math.pow(500, y / spec.height); // log axis 40 Hz – 20 kHz
      const bin = Math.min(f.length - 1, Math.round((hz / (r.sampleRate / 2)) * f.length));
      const v = Math.max(0, Math.min(1, (20 * Math.log10(f[bin] + 1e-7) + 100) / 90));
      if (v <= 0) continue;
      g.fillStyle = `hsl(${30 - 20 * (1 - v)} 90% ${v * 60}%)`;
      g.fillRect(x * w, spec.height - 1 - y, Math.ceil(w), 1);
    }
  });
  const m = analyze(r.channels, r.sampleRate);
  specInfo.textContent = `${id}: ${m.duration.toFixed(2)} s, peak ${m.peakDb.toFixed(1)} dBFS, loudness ${m.loudDb.toFixed(1)} dBFS, centroid ${Math.round(m.centroid)} Hz`;
}
for (const cat of ['tower', 'impact', 'chorus', 'core', 'world', 'ui'] as const) {
  const s = section(left, `${cat} (loops toggle)`);
  for (const id of SFX_IDS.filter((i) => SFX_DEFS[i].cat === cat)) {
    button(s, id, (b) => {
      drawSpectrogram(id);
      if (!SFX_DEFS[id].loop) return audio.sfx(id, { pos: sfxPos() });
      const h = loops.get(id);
      if (h) {
        h.stop(0.3);
        loops.delete(id);
      } else loops.set(id, audio.loop(id, { pos: sfxPos() }));
      b.classList.toggle('on', loops.has(id));
    });
  }
}
const place = section(left, 'Sound position');
slider(place, 'left / right', 0.5, (v) => { pan = v * 2 - 1; for (const h of loops.values()) h.setPosition(sfxPos()); });
slider(place, 'distance', 0, (v) => { dist = v; for (const h of loops.values()) h.setPosition(sfxPos()); });

// output
const meterBox = section(right, 'Output');
const scope = el('canvas', meterBox);
scope.width = 600;
scope.height = 110;
const status = el('pre', meterBox);
const specBox = section(right, 'Last sound (40 Hz to 20 kHz)');
specBox.append(spec, specInfo);

// music
const mus = section(right, 'Music');
radio(mus, STATES, 'silent', (s) => audio.music.setState(s as MusicState));
el('div', mus);
radio(mus, BIOMES, 'verdant', (b) => audio.music.setBiome(b));
slider(mus, 'intensity', 0.3, (v) => audio.music.setIntensity(v));
slider(mus, 'core threat', 0, (v) => audio.music.setThreat(v));

// voice
const voiceBox = section(right, 'Voice chain');
const lineInput = el('textarea', voiceBox, LINE);
const voiceStatus = document.createElement('pre');
/** Bridge directly (needs CORS there), then the game server's proxy, then a synthetic babble so the chain always has input. */
async function fetchLine(text: string, speaker: Speaker): Promise<{ wav: ArrayBuffer; source: string }> {
  const attempts: [string, string, unknown][] = [
    ['game server', '/api/tts', { text, speaker }],
    ['TTS bridge', TTS_BRIDGE, { input: text, voice: 'sophie' }],
  ];
  for (const [source, url, body] of attempts) {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20000) });
      if (r.ok) return { wav: await r.arrayBuffer(), source };
    } catch {
      /* try the next source */
    }
  }
  return { wav: babbleWav(), source: 'synthetic babble (no TTS reachable)' };
}
for (const s of SPEAKERS) {
  button(voiceBox, s, () => {
    voiceStatus.textContent = 'fetching…';
    void fetchLine(lineInput.value, s).then(({ wav, source }) => {
      voiceStatus.textContent = `source: ${source}`;
      return audio.voice.play(wav, s).done;
    });
  });
}
button(voiceBox, 'stop voices', () => audio.voice.stopAll());
voiceBox.append(voiceStatus);

// mix
const mix = section(right, 'Mix and game speed');
for (const k of ['master', 'sfx', 'music', 'voice'] as const) {
  slider(mix, k, volumes[k], (v) => {
    volumes[k] = v;
    audio.setVolumes(volumes);
  });
}
radio(mix, ['pause', '1x', '2x', '4x'], '1x', (v) => audio.setGameSpeed(v === 'pause' ? 0 : parseInt(v, 10)));

/** Speech-shaped test signal: pulse train through moving formants, gated into syllables. 16-bit mono WAV. */
function babbleWav(seconds = 3, sr = 24000): ArrayBuffer {
  const n = Math.floor(seconds * sr);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string): void => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const syl = Math.floor(t * 4.5);
    const env = Math.sin(Math.PI * (t * 4.5 - syl)) ** 0.7 * (syl % 6 === 5 ? 0 : 1);
    const f0 = 185 + 25 * Math.sin(t * 2.1);
    phase += f0 / sr;
    const f1 = 350 + 130 * (syl % 4), f2 = 1100 + 350 * ((syl * 3) % 4);
    let x = 0;
    for (let h = 1; h * f0 < 5000; h++) {
      const f = h * f0;
      x += Math.sin(2 * Math.PI * h * phase) * (1 / (1 + ((f - f1) / 90) ** 2) + 0.5 / (1 + ((f - f2) / 130) ** 2) + 0.02);
    }
    v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x * env * 0.3)) * 32767, true);
  }
  return buf;
}

// ───────────────────────────────────────────── live meters
const wave = new Float32Array(new ArrayBuffer(2048 * 4));
function frame(): void {
  requestAnimationFrame(frame);
  audio.mixer.analyser.getFloatTimeDomainData(wave);
  const g = scope.getContext('2d');
  if (g) {
    g.clearRect(0, 0, 600, 110);
    g.strokeStyle = '#ff9a4a';
    g.beginPath();
    for (let i = 0; i < 600; i++) g.lineTo(i, 55 - wave[Math.floor((i / 600) * 2048)] * 54);
    g.stroke();
    g.fillStyle = '#5cc8ff';
    g.fillRect(0, 106, 600 * audio.voice.level(), 4);
  }
  const d = audio.debug();
  const m = d.music;
  status.textContent =
    `context ${d.contextState} @ ${d.sampleRate} Hz   bank ${d.bank.done}/${d.bank.total}   voices ${d.oneShots}   loops ${d.loopsReal}/${d.loopsTotal}   speaking ${d.speaking ?? 'nobody'}\n` +
    `music ${m.state}  ${m.biome}  bar ${m.bar}.${m.step}  ${m.tempo} BPM  chord ${m.chord}  threat ${m.threat.toFixed(2)}\nlayers ${m.layers.join(' ') || 'none'}`;
}
frame();

// ───────────────────────────────────────────── automation (numeric verification)
interface SfxRow { id: string; v: number; loop: boolean; m: AudioMetrics }
function measureAll(ids: readonly string[] = SFX_IDS): SfxRow[] {
  return ids.flatMap((id) => Array.from({ length: SFX_DEFS[id].vars }, (_, v) => ({ id, v, loop: SFX_DEFS[id].loop, m: analyze(renderSfx(id, v).channels, 48000) })));
}
window.__dev = {
  audio: { api: audio, measureAll, renderMusicOffline, renderVoiceOffline, stressOffline, masterCalibration, babbleWav, fetchLine, report },
};
if (new URLSearchParams(location.search).has('report')) {
  // tools/audio-report.mjs: only the offline renders matter, free the live engine
  audio.dispose();
  window.__ready = true;
} else {
  void audio.whenReady().then(() => {
    drawSpectrogram('rail_fire');
    window.__ready = true;
  });
}
