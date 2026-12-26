/** Crash-safe file writes, files for their owner only, and whether a module is the program that was started. */
import { randomUUID } from 'node:crypto';
import { chmodSync, realpathSync, statSync } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The one name of a file: links followed and, on Windows, the letter case of the disk. */
function realName(file: string): string {
  try {
    return realpathSync.native(file);
  } catch {
    return realpathSync(file); // where the system cannot say (musl without /proc)
  }
}

/**
 * Was this module started as the program (`node file`, `tsx file`), not imported by another? Compared as real names: through a linked
 * folder, a junction or a drive letter in the other case, the same file has two spellings, and a tool that compared them as text would
 * do nothing and say nothing. Pass `import.meta.url`.
 */
export function isProgram(moduleUrl: string, started: string | undefined = process.argv[1]): boolean {
  if (!started) return false;
  try {
    return realName(started) === realName(fileURLToPath(moduleUrl));
  } catch {
    return false; // no such file: something else was started
  }
}

/**
 * File modes: Linux and macOS have them, Windows does not (there a file is as private as its folder: docs/AI_SERVICES.md), so nothing
 * is tried on Windows. The tests stand in for `chmod` with one that refuses, as a drive without modes does (FAT, some network drives),
 * and can say that modes exist, to see on any system what the server does then.
 */
export const modes = { exist: process.platform !== 'win32', chmod: chmodSync };

/** Takes a file away from everybody but its owner. False when that was needed and could not be done; the caller says so. */
export function keepToOwner(file: string): boolean {
  if (!modes.exist) return true;
  try {
    if (statSync(file).mode & 0o077) modes.chmod(file, 0o600);
    return true;
  } catch {
    return false;
  }
}

/**
 * On Windows a rename or a removal fails while another program has the file open: a virus scanner reading what was just written, the
 * search index, a backup, or this server reading the old file. That is over in a moment, so it is tried again for `waitMs`, as other
 * programs for Windows do. Elsewhere the same errors mean a folder that may not be written; waiting does not mend that, so nothing is
 * tried twice. The tests stand in for `rename` and `rm`, and set `waitMs`, to see both on any system.
 */
export const busy = { rename, rm, waitMs: process.platform === 'win32' ? 2000 : 0 };
const BUSY: ReadonlySet<string | undefined> = new Set(['EPERM', 'EBUSY', 'EACCES']);
const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code;

/** Does `work`, and again while it fails as a busy file does, for `forMs` at most. `forGood` is asked once: is this a fault that waiting cannot mend? */
async function whileBusy(work: () => Promise<void>, forMs: number, forGood?: () => Promise<boolean>): Promise<void> {
  const start = Date.now();
  for (let tries = 1; ; tries++) {
    try {
      return await work();
    } catch (err) {
      if (!BUSY.has(codeOf(err)) || Date.now() - start >= forMs) throw err;
      if (tries === 1 && (await forGood?.())) throw err;
      await new Promise((r) => setTimeout(r, Math.min(100, tries * 10)));
    }
  }
}

/**
 * Not busy but in the way, which Windows reports with the same EPERM: a folder where the file should be, or a file that is marked
 * read-only (Node shows that as a mode without the owner's write bit). Neither goes away by waiting.
 */
const inTheWay = (file: string): Promise<boolean> => stat(file).then((s) => !s.isFile() || !(s.mode & 0o200), () => false);

/** Removes a file; one that is not there is fine. Where files can be busy, this is tried again for `forMs`. */
export async function removeFile(file: string, forMs = busy.waitMs): Promise<void> {
  await whileBusy(() => busy.rm(file, { force: true }), forMs);
}

/** Write to a temporary sibling, flush, then rename: readers see the old file or the new one. `mode` is what the file has from its first byte on. */
export async function writeAtomic(file: string, data: string | Uint8Array, mode = 0o666): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  // A temporary file that could not be made is not there to be removed: the fault goes to the caller as it is. Removing it all the
  // same would fail for the same reason in a folder that is closed, and the log would name a leftover that never was.
  const handle = await open(tmp, 'wx', mode);
  try {
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await whileBusy(() => busy.rename(tmp, file), busy.waitMs, () => inTheWay(file));
  } catch (err) {
    // What went wrong with the write is what the caller hears. The temporary file may be the very one that was busy, so its removal is
    // tried for a while as well, but shorter: somebody is waiting for the answer. One that stays is named, not left without a word.
    await removeFile(tmp, busy.waitMs / 4).catch((left: unknown) => console.warn(`[files] ${tmp} could not be removed (${codeOf(left) ?? 'error'}): it is left over from a write that failed and can be deleted`));
    throw err;
  }
}
