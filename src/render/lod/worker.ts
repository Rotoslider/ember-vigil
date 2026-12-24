/** Web worker wrapper around simplify(). */
import { simplify, type SimplifyJob } from './simplify';

interface Scope {
  onmessage: ((e: MessageEvent<{ id: number; job: SimplifyJob }>) => void) | null;
  postMessage(m: unknown, transfer?: Transferable[]): void;
}
const scope = self as unknown as Scope;
scope.onmessage = (e) => {
  const { id, job } = e.data;
  simplify(job).then(
    (levels) => scope.postMessage({ id, levels }, levels.map((l) => l.buffer as ArrayBuffer)),
    (err: unknown) => scope.postMessage({ id, error: String(err) }),
  );
};
