/** Drives the loading screen: monotonic progress, rotating tips, and ATLAS lines paced so they can be read. */
import type { Signal } from '@preact/signals';
import type { LoadingState } from '../../core/ui';
import { clamp01 } from '../../core/util';
import { pickTip } from '../../content';

const LINE_MS = 1100;
const TIP_MS = 7000;
const DICE = { next: Math.random };

export interface LoadingFeed {
  set(patch: Partial<Pick<LoadingState, 'title' | 'subtitle' | 'biome'>>): void;
  /** Never moves backwards. */
  progress(fraction: number): void;
  /** Queue a narration line; lines appear one at a time. */
  say(line: string): void;
  /** Resolves when every queued line has been shown for a moment, or after `ms`. */
  drained(ms: number): Promise<void>;
  stop(): void;
}

export function createLoadingFeed(loading: Signal<LoadingState>, first: Partial<LoadingState>): LoadingFeed {
  let live = true;
  const patch = (p: Partial<LoadingState>): void => { if (live) loading.value = { ...loading.peek(), ...p }; };
  loading.value = { title: '', subtitle: '', progress: 0, tip: pickTip(DICE).text, log: [], biome: undefined, ...first };
  const tips = setInterval(() => patch({ tip: pickTip(DICE, loading.peek().tip).text }), TIP_MS);

  const queue: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idle: (() => void)[] = [];
  const pump = (): void => {
    const line = queue.shift();
    if (line === undefined || !live) {
      timer = undefined;
      for (const f of idle) f();
      idle = [];
      return;
    }
    patch({ log: [...loading.peek().log, line] });
    timer = setTimeout(pump, LINE_MS);
  };
  return {
    set: patch,
    progress(f) { if (f > loading.peek().progress) patch({ progress: clamp01(f) }); },
    say(line) {
      if (!line.trim()) return;
      queue.push(line.trim());
      if (timer === undefined) pump();
    },
    drained: (ms) => timer === undefined ? Promise.resolve() : new Promise((resolve) => { idle.push(resolve); setTimeout(resolve, ms); }),
    stop() {
      live = false;
      clearInterval(tips);
      clearTimeout(timer);
      timer = undefined;
      for (const f of idle) f();
      idle = [];
    },
  };
}
