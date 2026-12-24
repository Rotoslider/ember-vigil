/** Runs jobs on worker threads (one sim per thread; records come back in job order). */
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import type { Job, RunRecord } from './play';

type Reply = { i: number; record?: RunRecord; error?: string };

export async function runJobs(jobs: Job[], threads = Math.max(1, availableParallelism() - 1), onDone?: (done: number, r: RunRecord) => void): Promise<RunRecord[]> {
  const out: RunRecord[] = new Array(jobs.length);
  let next = 0;
  let done = 0;
  // Overrides mutate the data tables of a thread, so jobs with different overrides never share one.
  const setKey = (j: Job): string => JSON.stringify(j.set ?? {});
  await Promise.all(
    Array.from({ length: Math.min(threads, jobs.length) }, async () => {
      while (next < jobs.length) {
        const key = setKey(jobs[next]);
        await new Promise<void>((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url), { execArgv: ['--import', 'tsx'] });
          const feed = (): void => {
            if (next >= jobs.length || setKey(jobs[next]) !== key) { void worker.terminate(); resolve(); return; }
            const i = next++;
            worker.postMessage({ i, job: jobs[i] });
          };
          worker.on('message', (m: Reply) => {
            if (!m.record) { void worker.terminate(); reject(new Error(`${jobs[m.i].mission} ${jobs[m.i].difficulty} ${jobs[m.i].skill} seed ${jobs[m.i].seed}: ${m.error}`)); return; }
            out[m.i] = m.record;
            onDone?.(++done, m.record);
            feed();
          });
          worker.on('error', reject);
          feed();
        });
      }
    }),
  );
  return out;
}

if (!isMainThread && parentPort) {
  const port = parentPort;
  const { play } = await import('./play');
  port.on('message', async ({ i, job }: { i: number; job: Job }) => {
    try {
      port.postMessage({ i, record: await play(job) } satisfies Reply);
    } catch (e) {
      port.postMessage({ i, error: e instanceof Error ? e.stack ?? e.message : String(e) } satisfies Reply);
    }
  });
}
