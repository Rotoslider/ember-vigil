/** Voice lines are prepared by the bank worker; the page does it itself when there is no worker or it dies. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BankRequest } from './bank.worker';
import { SoundBank } from './bank';

class FakeWorker {
  static last: FakeWorker;
  sent: BankRequest[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message: string }) => void) | null = null;
  constructor() { FakeWorker.last = this; }
  postMessage(m: BankRequest): void { this.sent.push(m); }
  terminate(): void {}
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('voice lines at the bank worker', () => {
  const mono = new Float32Array(100);
  it('come back to whoever asked', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const bank = new SoundBank({} as BaseAudioContext);
    const a = bank.prepareVoice(mono, 24000, 'cantor'), b = bank.prepareVoice(mono, 24000, 'vesta');
    const [ma, mb] = FakeWorker.last.sent as Extract<BankRequest, { type: 'voice' }>[];
    const left = new Float32Array(3), only = new Float32Array(4);
    FakeWorker.last.onmessage?.({ data: { type: 'voice', n: mb.n, channels: [only] } });
    FakeWorker.last.onmessage?.({ data: { type: 'voice', n: ma.n, channels: [left, left] } });
    expect(await a).toEqual([left, left]);
    expect(await b).toEqual([only]);
  });
  it('are handed back when the worker dies, is missing or is disposed of', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bank = new SoundBank({} as BaseAudioContext);
    const lost = bank.prepareVoice(mono, 24000, 'cantor');
    FakeWorker.last.onerror?.({ message: 'gone' });
    expect(await lost).toBeNull();
    expect(await bank.prepareVoice(mono, 24000, 'cantor')).toBeNull();
    const other = new SoundBank({} as BaseAudioContext);
    const late = other.prepareVoice(mono, 24000, 'cantor');
    other.dispose();
    expect(await late).toBeNull();
  });
});
