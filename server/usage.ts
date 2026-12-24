/** What was asked of which provider: for this run of the server and in total (<dataDir>/usage.json). No prices: they change. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ServiceId, UsageCount, UsageTable } from '../src/core/ai';
import { writeAtomic } from './files';
import { errorText } from './http';
import { presetOf } from './presets';

const FIELDS = ['calls', 'failures', 'tokensIn', 'tokensOut', 'characters', 'seconds'] as const;
const SERVICES: readonly ServiceId[] = ['llm', 'tts', 'stt'];
const empty = (): UsageTable => ({ llm: {}, tts: {}, stt: {} });
const SAVE_AFTER_MS = 2000;

export class Usage {
  readonly run = empty();
  readonly total = empty();
  private readonly file: string;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    this.file = path.join(dataDir, 'usage.json');
    try {
      const saved = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Record<ServiceId, Record<string, Partial<UsageCount>>>> | null;
      for (const service of SERVICES) for (const [provider, count] of Object.entries(saved?.[service] ?? {})) if (presetOf(service, provider)) this.bump(this.total, service, provider, count);
    } catch (err) {
      // Missing: nothing counted yet.
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('[usage] usage.json cannot be read; the totals start again from nothing');
    }
  }

  add(service: ServiceId, provider: string, count: Partial<UsageCount>): void {
    this.bump(this.run, service, provider, count);
    this.bump(this.total, service, provider, count);
    this.timer ??= setTimeout(() => void this.flush(), SAVE_AFTER_MS);
    this.timer.unref?.();
  }

  private bump(table: UsageTable, service: ServiceId, provider: string, count: Partial<UsageCount>): void {
    const row = (table[service][provider] ??= { calls: 0, failures: 0, tokensIn: 0, tokensOut: 0, characters: 0, seconds: 0 });
    for (const f of FIELDS) {
      const n = count[f];
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) row[f] = Math.round((row[f] + n) * 100) / 100;
    }
  }

  /** Write what has been counted. Nothing is written before the first call. */
  flush(): Promise<void> {
    if (!this.timer) return this.writing;
    clearTimeout(this.timer);
    this.timer = undefined;
    const text = JSON.stringify(this.total, null, 1);
    this.writing = this.writing.then(() => writeAtomic(this.file, text)).catch((err: unknown) => console.warn(`[usage] not saved: ${errorText(err)}`));
    return this.writing;
  }
}
