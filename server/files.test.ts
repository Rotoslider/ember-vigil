/**
 * Writes that replace a file: saves, keys and cached voices all go through writeAtomic. On Windows the rename at its end fails while
 * another program has one of the two files open. There is no Windows in these tests: a rename that fails the way Windows makes it fail
 * stands in for it, on every system.
 */
import { mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { busy, isProgram, writeAtomic } from './files';
import { GONE } from './testkit';

let dir: string;
let file: string;
const real = { ...busy };
const fault = (code: string): NodeJS.ErrnoException => Object.assign(new Error(`${code}: made up for the test`), { code });
/** A rename that fails with these codes, one after the other, and then does its work; or goes on failing with the last one. */
const failing = (codes: string[], forEver = false) => {
  let at = 0;
  return vi.spyOn(busy, 'rename').mockImplementation(async (from, to) => {
    if (at < codes.length || forEver) throw fault(codes[Math.min(at++, codes.length - 1)]);
    await rename(from, to);
  });
};

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'ev-files-'));
  file = path.join(dir, 'deep', 'save.json');
});
afterEach(async () => {
  vi.restoreAllMocks();
  Object.assign(busy, real);
  await rm(dir, GONE);
});

describe('writeAtomic', () => {
  it('writes a new file, replaces an old one, and leaves nothing else behind', async () => {
    await writeAtomic(file, 'one');
    expect(await readFile(file, 'utf8')).toBe('one');
    await writeAtomic(file, new Uint8Array([116, 119, 111]));
    expect(await readFile(file, 'utf8')).toBe('two');
    expect(await readdir(path.dirname(file))).toEqual(['save.json']);
  });

  it('waits for busy files on Windows only, for two seconds', () => {
    expect(busy.waitMs).toBe(process.platform === 'win32' ? 2000 : 0);
  });

  describe('where files can be busy, as on Windows', () => {
    beforeEach(() => { busy.waitMs = 2000; });

    it('tries the rename again until the other program lets go', async () => {
      await writeAtomic(file, 'old');
      const tried = failing(['EPERM', 'EBUSY', 'EACCES', 'EPERM']);
      await writeAtomic(file, 'new');
      expect(tried).toHaveBeenCalledTimes(5); // four refusals and the one that worked
      expect(await readFile(file, 'utf8')).toBe('new');
      expect(await readdir(path.dirname(file))).toEqual(['save.json']);
    });

    it('does so for a file that is new as well: the scanner reads what was just written', async () => {
      const tried = failing(['EBUSY', 'EBUSY']);
      await writeAtomic(file, 'new');
      expect(tried).toHaveBeenCalledTimes(3);
      expect(await readFile(file, 'utf8')).toBe('new');
    });

    it('gives up when its time is over: the fault is reported, the old file is whole and no temporary file stays', async () => {
      await writeAtomic(file, 'old');
      busy.waitMs = 150;
      const tried = failing(['EBUSY'], true);
      const start = Date.now();
      await expect(writeAtomic(file, 'new')).rejects.toMatchObject({ code: 'EBUSY' });
      expect(Date.now() - start).toBeGreaterThanOrEqual(140);
      expect(tried.mock.calls.length).toBeGreaterThan(2);
      expect(tried.mock.calls.length).toBeLessThan(20); // it waits between two tries, a little longer each time
      expect(await readFile(file, 'utf8')).toBe('old');
      expect(await readdir(path.dirname(file))).toEqual(['save.json']);
    });

    it('does not wait for faults that waiting cannot mend', async () => {
      for (const code of ['ENOSPC', 'EROFS', 'ENOENT', 'EXDEV']) {
        const tried = failing([code], true);
        await expect(writeAtomic(file, 'x'), code).rejects.toMatchObject({ code });
        expect(tried, code).toHaveBeenCalledTimes(1);
        tried.mockRestore();
      }
      expect(await readdir(path.dirname(file))).toEqual([]);
    });

    it('does not wait for a folder that is in the way, which Windows reports like a busy file', async () => {
      await mkdir(file, { recursive: true });
      await writeFile(path.join(file, 'inside.txt'), 'x');
      // The real rename, with the code that Windows gives for it. The folder is real on every system.
      const tried = vi.spyOn(busy, 'rename').mockImplementation(async (from, to) => { await rename(from, to).catch(() => { throw fault('EPERM'); }); });
      const start = Date.now();
      await expect(writeAtomic(file, 'x')).rejects.toMatchObject({ code: 'EPERM' });
      expect(tried).toHaveBeenCalledTimes(1);
      expect(Date.now() - start).toBeLessThan(1500);
      expect(await readdir(path.dirname(file))).toEqual(['save.json']);
      expect(await readdir(file)).toEqual(['inside.txt']);
    });

    it('reports the fault of the write, also when the temporary file cannot be removed either', async () => {
      failing(['ENOSPC'], true);
      vi.spyOn(busy, 'rm').mockRejectedValue(fault('EBUSY'));
      await expect(writeAtomic(file, 'x')).rejects.toMatchObject({ code: 'ENOSPC' });
    });
  });

  describe('where they cannot, as on Linux and macOS', () => {
    beforeEach(() => { busy.waitMs = 0; });

    it('tries nothing twice: there these faults mean a folder that may not be written', async () => {
      await writeAtomic(file, 'old');
      for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
        const tried = failing([code]);
        await expect(writeAtomic(file, 'new'), code).rejects.toMatchObject({ code });
        expect(tried, code).toHaveBeenCalledTimes(1);
        tried.mockRestore();
      }
      expect(await readFile(file, 'utf8')).toBe('old');
      expect(await readdir(path.dirname(file))).toEqual(['save.json']);
    });
  });

  it('a folder in the way of the file is a fault on every system, and the folder is left alone', async () => {
    await mkdir(file, { recursive: true });
    await writeFile(path.join(file, 'inside.txt'), 'x');
    await expect(writeAtomic(file, 'x')).rejects.toMatchObject({ code: expect.stringMatching(/^E[A-Z]+$/) as string });
    expect(await readdir(path.dirname(file))).toEqual(['save.json']);
    expect(await readdir(file)).toEqual(['inside.txt']);
  });
});

describe('a tool knows whether it was started or imported', () => {
  it('also through a linked folder, where the same file has two names', async () => {
    const real = path.join(dir, 'real');
    await mkdir(real);
    const tool = path.join(real, 'tool.ts');
    const other = path.join(real, 'other.ts');
    for (const f of [tool, other]) await writeFile(f, '');
    const url = pathToFileURL(tool).href;
    expect(isProgram(url, tool)).toBe(true);
    expect(isProgram(url, other)).toBe(false);
    expect(isProgram(url, undefined)).toBe(false);
    expect(isProgram(url, path.join(real, 'gone.ts'))).toBe(false);
    // A junction on Windows, which needs no special rights; a symbolic link elsewhere.
    const linked = path.join(dir, 'linked');
    await symlink(real, linked, 'junction');
    expect(isProgram(url, path.join(linked, 'tool.ts'))).toBe(true);
    expect(isProgram(pathToFileURL(path.join(linked, 'tool.ts')).href, tool)).toBe(true);
    expect(isProgram(url, path.join(linked, 'other.ts'))).toBe(false);
    // The tests themselves were started by something else.
    expect(isProgram(import.meta.url)).toBe(false);
  });
});
