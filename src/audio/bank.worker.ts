/** Worker entry: renders SFX variations off the main thread and transfers the PCM back. */
import { renderSfx } from './sfx/index';

export interface BankJob { id: string; v: number }
export type BankRequest = { type: 'render'; jobs: BankJob[]; urgent?: boolean };
export type BankResponse =
  | { type: 'done'; id: string; v: number; sampleRate: number; channels: Float32Array[] }
  | { type: 'error'; id: string; v: number; message: string };

const queue: BankJob[] = [];
let running = false;
/** Minimal worker-scope typing (avoids pulling the WebWorker lib into a DOM project). */
interface WorkerScope {
  postMessage(msg: BankResponse, transfer?: Transferable[]): void;
  onmessage: ((ev: MessageEvent<BankRequest>) => void) | null;
}
const scope = self as unknown as WorkerScope;

function pump(): void {
  const job = queue.shift();
  if (!job) {
    running = false;
    return;
  }
  try {
    const r = renderSfx(job.id, job.v);
    const msg: BankResponse = { type: 'done', id: job.id, v: job.v, sampleRate: r.sampleRate, channels: r.channels };
    scope.postMessage(msg, r.channels.map((c) => c.buffer as ArrayBuffer));
  } catch (e) {
    const msg: BankResponse = { type: 'error', id: job.id, v: job.v, message: String(e) };
    scope.postMessage(msg);
  }
  setTimeout(pump, 0); // yield so urgent requests can jump the queue
}

scope.onmessage = (ev: MessageEvent<BankRequest>): void => {
  const m = ev.data;
  if (m.type !== 'render') return;
  const has = (j: BankJob): number => queue.findIndex((q) => q.id === j.id && q.v === j.v);
  for (const j of m.urgent ? m.jobs.slice().reverse() : m.jobs) {
    const i = has(j);
    if (m.urgent) {
      if (i >= 0) queue.splice(i, 1);
      queue.unshift(j);
    } else if (i < 0) queue.push(j);
  }
  if (!running) {
    running = true;
    setTimeout(pump, 0);
  }
};
