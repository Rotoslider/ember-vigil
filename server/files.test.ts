/**
 * Writes that replace a file: saves, keys and cached voices all go through writeAtomic. On Windows the rename at its end fails while
 * another program has one of the two files open. There is no Windows in these tests: a rename that fails the way Windows makes it fail
 * stands in for it, on every system.
 */
import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { busy, isProgram, removeFile, writeAtomic } from './files';
import { GONE, MODES_BIND } from './testkit';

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
/** The same for the removal of a file. */
const heldFor = (times: number, code = 'EBUSY') => {
  let at = 0;
  return vi.spyOn(busy, 'rm').mockImplementation(async (f, options) => {
    if (at++ < times) throw fault(code);
    await rm(f, options);
  });
};
const TMP = /^save\.json\.[0-9a-f-]{36}\.tmp$/;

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

    it('does not wait for a file that is marked read-only, which Windows will not replace and reports like a busy file', async () => {
      await writeAtomic(file, 'old');
      await chmod(file, 0o444); // on Windows this sets the read-only mark, and stat shows it in the same way
      try {
        // What Windows answers, for as long as it is asked. Elsewhere a rename does not ask the old file, so the answer is made up.
        const tried = failing(['EPERM'], true);
        const start = Date.now();
        await expect(writeAtomic(file, 'new')).rejects.toMatchObject({ code: 'EPERM' });
        expect(tried).toHaveBeenCalledTimes(1);
        expect(Date.now() - start).toBeLessThan(1500);
        // Three saves in a row, as a queue of them would be: none of them waits.
        for (let i = 0; i < 3; i++) await expect(writeAtomic(file, 'new')).rejects.toMatchObject({ code: 'EPERM' });
        expect(tried).toHaveBeenCalledTimes(4);
        expect(Date.now() - start).toBeLessThan(1500);
        expect(await readFile(file, 'utf8')).toBe('old');
        expect(await readdir(path.dirname(file))).toEqual(['save.json']);
      } finally {
        await chmod(file, 0o644);
      }
      // Once the mark is gone the file is replaced.
      vi.restoreAllMocks();
      await writeAtomic(file, 'new');
      expect(await readFile(file, 'utf8')).toBe('new');
    });

    it('tries to remove the temporary file for a while as well: it may be the very file that was busy', async () => {
      const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      failing(['ENOSPC'], true);
      const removed = heldFor(2);
      await expect(writeAtomic(file, 'x')).rejects.toMatchObject({ code: 'ENOSPC' });
      expect(removed).toHaveBeenCalledTimes(3); // two refusals and the one that worked
      expect(await readdir(path.dirname(file))).toEqual([]);
      expect(said).not.toHaveBeenCalled();
    });

    it('reports the fault of the write, also when the temporary file cannot be removed either, and names the file that stays', async () => {
      const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      failing(['ENOSPC'], true);
      const removed = vi.spyOn(busy, 'rm').mockRejectedValue(fault('EBUSY'));
      const start = Date.now();
      await expect(writeAtomic(file, 'x')).rejects.toMatchObject({ code: 'ENOSPC' });
      // Tried for a quarter of the time of a rename: the caller is waiting for its answer.
      expect(removed.mock.calls.length).toBeGreaterThan(2);
      expect(Date.now() - start).toBeGreaterThanOrEqual(450);
      expect(Date.now() - start).toBeLessThan(1500);
      const left = await readdir(path.dirname(file));
      expect(left).toEqual([expect.stringMatching(TMP)]);
      expect(said).toHaveBeenCalledTimes(1);
      expect(String(said.mock.calls[0][0])).toContain(path.join(path.dirname(file), left[0]));
      expect(String(said.mock.calls[0][0])).toContain('EBUSY');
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

    it('and removes the temporary file with one try', async () => {
      const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      failing(['ENOSPC'], true);
      const removed = vi.spyOn(busy, 'rm').mockRejectedValue(fault('EBUSY'));
      await expect(writeAtomic(file, 'x')).rejects.toMatchObject({ code: 'ENOSPC' });
      expect(removed).toHaveBeenCalledTimes(1);
      expect(said).toHaveBeenCalledTimes(1);
    });
  });

  it('a temporary file that could not be made is not removed, not waited for and not named as a leftover', async () => {
    // A name that no system can make: the temporary name beside it is longer than the 255 characters a name may have.
    const long = path.join(dir, `${'n'.repeat(250)}.json`);
    for (const waitMs of [0, 2000]) {
      busy.waitMs = waitMs;
      const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const removed = vi.spyOn(busy, 'rm');
      const renamed = vi.spyOn(busy, 'rename');
      const start = Date.now();
      await expect(writeAtomic(long, 'x'), String(waitMs)).rejects.toMatchObject({ code: expect.stringMatching(/^[A-Z]+$/) as string });
      expect(Date.now() - start, String(waitMs)).toBeLessThan(400); // the removal alone was tried for half a second
      expect(renamed, String(waitMs)).not.toHaveBeenCalled();
      expect(removed, String(waitMs)).not.toHaveBeenCalled();
      expect(said, String(waitMs)).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    }
    expect(await readdir(dir)).toEqual([]);
  });

  it.skipIf(!MODES_BIND)('nor in a folder that is closed, where its removal fails for the same reason (not run on Windows, where chmod does nothing to a folder, nor as root, who may write anywhere)', async () => {
    const closed = path.join(dir, 'closed');
    await mkdir(closed);
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      for (const mode of [0o500, 0o000]) {
        await chmod(closed, mode);
        await expect(writeAtomic(path.join(closed, 'save.json'), 'x'), mode.toString(8)).rejects.toMatchObject({ code: 'EACCES' });
        expect(said, mode.toString(8)).not.toHaveBeenCalled();
      }
    } finally {
      await chmod(closed, 0o700);
    }
    expect(await readdir(closed)).toEqual([]);
  });

  it('a folder in the way of the file is a fault on every system, and the folder is left alone', async () => {
    await mkdir(file, { recursive: true });
    await writeFile(path.join(file, 'inside.txt'), 'x');
    // Which code it is differs: EISDIR on Linux and macOS. For Windows its documents only say "an error"; by libuv's table it is EPERM.
    await expect(writeAtomic(file, 'x')).rejects.toMatchObject({ code: expect.stringMatching(process.platform === 'win32' ? /^[A-Z]+$/ : /^E[A-Z]+$/) as string });
    expect(await readdir(path.dirname(file))).toEqual(['save.json']);
    expect(await readdir(file)).toEqual(['inside.txt']);
  });
});

describe('removeFile', () => {
  it('removes a file, and is content when there is none', async () => {
    await writeAtomic(file, 'x');
    await removeFile(file);
    expect(await readdir(path.dirname(file))).toEqual([]);
    await removeFile(file);
    await removeFile(path.join(dir, 'no such folder', 'x.json'));
  });

  it('where files can be busy, as on Windows: tries again until the other program lets go, and reports the fault when its time is over', async () => {
    busy.waitMs = 2000;
    await writeAtomic(file, 'x');
    const tried = heldFor(3, 'EPERM');
    await removeFile(file);
    expect(tried).toHaveBeenCalledTimes(4);
    expect(await readdir(path.dirname(file))).toEqual([]);
    tried.mockRestore();
    // Held for good.
    await writeAtomic(file, 'x');
    busy.waitMs = 150;
    const held = vi.spyOn(busy, 'rm').mockRejectedValue(fault('EBUSY'));
    const start = Date.now();
    await expect(removeFile(file)).rejects.toMatchObject({ code: 'EBUSY' });
    expect(Date.now() - start).toBeGreaterThanOrEqual(140);
    expect(held.mock.calls.length).toBeGreaterThan(2);
    expect(await readFile(file, 'utf8')).toBe('x');
    // A fault that waiting cannot mend is reported at once.
    held.mockRejectedValue(fault('EROFS'));
    held.mockClear();
    await expect(removeFile(file)).rejects.toMatchObject({ code: 'EROFS' });
    expect(held).toHaveBeenCalledTimes(1);
  });

  it('where they cannot, as on Linux and macOS: tries nothing twice', async () => {
    busy.waitMs = 0;
    await writeAtomic(file, 'x');
    const held = vi.spyOn(busy, 'rm').mockRejectedValue(fault('EPERM'));
    await expect(removeFile(file)).rejects.toMatchObject({ code: 'EPERM' });
    expect(held).toHaveBeenCalledTimes(1);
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
