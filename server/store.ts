/** JSON document store: one file per key under data/store/. */
import { copyFile, readdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { writeAtomic } from './files';
import { errorText, HttpError } from './http';
import { fileToKey, keyToFile } from './text';

const isMissing = (err: unknown): boolean => (err as NodeJS.ErrnoException | null)?.code === 'ENOENT';

export class JsonStore {
  readonly dir: string;
  /** Writes to one key run in arrival order. */
  private tails = new Map<string, Promise<unknown>>();

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'store');
  }

  private file(key: string): string {
    const name = keyToFile(key);
    if (!name) throw new HttpError(400, 'store key is empty or too long');
    return path.join(this.dir, name);
  }

  private inOrder<T>(file: string, work: () => Promise<T>): Promise<T> {
    const run = (this.tails.get(file) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined).then(() => {
      if (this.tails.get(file) === tail) this.tails.delete(file);
    });
    this.tails.set(file, tail);
    return run;
  }

  /** undefined when the key does not exist (null is a legal value). A damaged file is reported as such: the browser may hold a good copy. */
  async get(key: string): Promise<unknown> {
    const file = this.file(key);
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch (err) {
      if (isMissing(err)) return undefined;
      throw err;
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch (err) {
      console.warn(`[store] ${file} is not valid JSON: ${errorText(err)}`);
      await copyFile(file, `${file}.damaged`).catch(() => undefined); // the next write replaces it; this can be repaired by hand
      throw new HttpError(422, 'the stored document is damaged');
    }
  }

  async set(key: string, value: unknown): Promise<void> {
    const file = this.file(key);
    const text = JSON.stringify(value, null, 1);
    await this.inOrder(file, () => writeAtomic(file, text));
  }

  async remove(key: string): Promise<void> {
    const file = this.file(key);
    await this.inOrder(file, () => rm(file, { force: true }));
  }

  async list(prefix: string): Promise<string[]> {
    let names: string[];
    try {
      names = await readdir(this.dir);
    } catch (err) {
      if (isMissing(err)) return [];
      throw err;
    }
    return names.map(fileToKey).filter((k): k is string => k !== null && k.startsWith(prefix)).sort();
  }
}
