/**
 * SoundBank: owns the rendered AudioBuffers. All sounds are synthesized in a Worker right after
 * start-up (UI and music kit first); anything requested before it is ready jumps the queue.
 * Falls back to time-sliced main-thread rendering if Workers are unavailable.
 */
import type { BankJob, BankRequest, BankResponse } from './bank.worker';
import type { Speaker } from '../core/types';
import { SFX_DEFS, renderSfx } from './sfx/index';

export class SoundBank {
  private readonly buffers = new Map<string, (AudioBuffer | null)[]>();
  private readonly waiters = new Map<string, (() => void)[]>();
  private readonly lastPick = new Map<string, number>();
  private readonly requested = new Set<string>();
  private worker: Worker | null = null;
  /** Voice lines at the worker, by number. */
  private readonly voices = new Map<number, (channels: Float32Array[] | null) => void>();
  private nextVoice = 1;
  private fallbackQueue: BankJob[] = [];
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private doneCount = 0;
  readonly total: number;

  constructor(private readonly ctx: BaseAudioContext, opts: { worker?: boolean } = {}) {
    let total = 0;
    for (const d of Object.values(SFX_DEFS)) {
      this.buffers.set(d.id, new Array<AudioBuffer | null>(d.vars).fill(null));
      total += d.vars;
    }
    this.total = total;
    if (opts.worker !== false && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./bank.worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = (ev: MessageEvent<BankResponse>) => this.onMessage(ev.data);
        this.worker.onerror = (e) => {
          console.warn('[audio] bank worker failed, rendering on the main thread', e.message);
          this.worker?.terminate();
          this.worker = null;
          this.dropVoices();
          const pending = [...this.requested].map((k) => {
            const [id, v] = k.split('#');
            return { id, v: Number(v) };
          });
          this.requested.clear();
          this.request(pending, false);
        };
      } catch (e) {
        console.warn('[audio] cannot start bank worker', e);
        this.worker = null;
      }
    }
  }

  get progress(): { done: number; total: number } {
    return { done: this.doneCount, total: this.total };
  }

  /** Queue everything, ordered so menus and the music kit are ready first. */
  preloadAll(): void {
    const order = ['ui', 'internal', 'core', 'world', 'tower', 'impact', 'chorus'];
    const defs = Object.values(SFX_DEFS).sort((a, b) => order.indexOf(a.cat) - order.indexOf(b.cat));
    const first: BankJob[] = [];
    const rest: BankJob[] = [];
    for (const d of defs) for (let v = 0; v < d.vars; v++) (v === 0 ? first : rest).push({ id: d.id, v });
    this.request([...first, ...rest], false);
  }

  private request(jobs: BankJob[], urgent: boolean): void {
    const fresh = jobs.filter((j) => {
      const k = `${j.id}#${j.v}`;
      if (this.buffers.get(j.id)?.[j.v]) return false;
      if (this.requested.has(k) && !urgent) return false;
      this.requested.add(k);
      return true;
    });
    if (!fresh.length || this.disposed) return;
    if (this.worker) {
      const msg: BankRequest = { type: 'render', jobs: fresh, urgent };
      this.worker.postMessage(msg);
    } else {
      this.fallbackQueue = urgent ? [...fresh, ...this.fallbackQueue] : [...this.fallbackQueue, ...fresh];
      if (!this.fallbackTimer) this.fallbackTimer = setTimeout(() => this.pumpFallback(), 0);
    }
  }

  private pumpFallback(): void {
    this.fallbackTimer = null;
    const job = this.fallbackQueue.shift();
    if (!job || this.disposed) return;
    if (!this.buffers.get(job.id)?.[job.v]) {
      try {
        const r = renderSfx(job.id, job.v);
        this.onMessage({ type: 'done', id: job.id, v: job.v, sampleRate: r.sampleRate, channels: r.channels });
      } catch (e) {
        console.warn('[audio] render failed', job.id, e);
      }
    }
    if (this.fallbackQueue.length) this.fallbackTimer = setTimeout(() => this.pumpFallback(), 4);
  }

  private onMessage(m: BankResponse): void {
    if (this.disposed) return;
    if (m.type === 'voice') {
      this.voices.get(m.n)?.(m.channels);
      this.voices.delete(m.n);
      return;
    }
    if (m.type === 'error') {
      console.warn(`[audio] sfx "${m.id}" failed to render: ${m.message}`);
      return;
    }
    const slot = this.buffers.get(m.id);
    if (!slot || slot[m.v]) return;
    const buf = this.ctx.createBuffer(m.channels.length, m.channels[0].length, m.sampleRate);
    m.channels.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
    slot[m.v] = buf;
    this.doneCount++;
    const w = this.waiters.get(m.id);
    if (w) {
      this.waiters.delete(m.id);
      for (const fn of w) fn();
    }
  }

  /** prepareVoice() in the worker (0.1 s of work for a line of the Cantor). Null when it cannot: do it on this thread. */
  prepareVoice(mono: Float32Array, sampleRate: number, speaker: Speaker): Promise<Float32Array[] | null> {
    const { worker } = this;
    if (!worker) return Promise.resolve(null);
    return new Promise((resolve) => {
      const n = this.nextVoice++;
      this.voices.set(n, resolve);
      const msg: BankRequest = { type: 'voice', n, mono, sampleRate, speaker };
      worker.postMessage(msg);
    });
  }

  private dropVoices(): void {
    for (const done of this.voices.values()) done(null);
    this.voices.clear();
  }

  /** A random ready variation (never the same one twice in a row when there is a choice), or null. */
  pick(id: string): AudioBuffer | null {
    const slot = this.buffers.get(id);
    if (!slot) return null;
    const ready: number[] = [];
    for (let i = 0; i < slot.length; i++) if (slot[i]) ready.push(i);
    if (!ready.length) {
      this.request([{ id, v: 0 }], true);
      return null;
    }
    const last = this.lastPick.get(id);
    const pool = ready.length > 1 ? ready.filter((i) => i !== last) : ready;
    const v = pool[Math.floor(Math.random() * pool.length)];
    this.lastPick.set(id, v);
    return slot[v];
  }

  /** Render the given ids (all variations) right now on this thread — for OfflineAudioContext tests. */
  renderSync(ids: readonly string[]): void {
    for (const id of ids) {
      const d = SFX_DEFS[id];
      if (!d) continue;
      for (let v = 0; v < d.vars; v++) {
        if (this.buffers.get(id)?.[v]) continue;
        const r = renderSfx(id, v);
        this.onMessage({ type: 'done', id, v, sampleRate: r.sampleRate, channels: r.channels });
      }
    }
  }

  has(id: string): boolean {
    return SFX_DEFS[id] !== undefined;
  }

  /** Resolves when at least one variation of `id` is ready. */
  whenReady(id: string): Promise<void> {
    const slot = this.buffers.get(id);
    if (!slot) return Promise.reject(new Error(`unknown sfx id: ${id}`));
    if (slot.some((b) => b)) return Promise.resolve();
    this.request([{ id, v: 0 }], true);
    return new Promise((res) => {
      const list = this.waiters.get(id) ?? [];
      list.push(res);
      this.waiters.set(id, list);
    });
  }

  dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = null;
    this.dropVoices();
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
    this.buffers.clear();
    this.waiters.clear();
  }
}
