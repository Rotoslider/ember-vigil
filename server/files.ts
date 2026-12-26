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
 * On Windows a rename fails while another program has the new file or the old one open: a virus scanner reading what was just written,
 * the search index, a backup, or this server reading the old file. That is over in a moment, so the rename is tried again for `waitMs`,
 * as other programs for Windows do. Elsewhere the same errors mean a folder that may not be written; waiting does not mend that, so
 * nothing is tried twice. The tests stand in for `rename` and `rm`, and set `waitMs`, to see both on any system.
 */
export const busy = { rename, rm, waitMs: process.platform === 'win32' ? 2000 : 0 };
const BUSY: ReadonlySet<string | undefined> = new Set(['EPERM', 'EBUSY', 'EACCES']);

async function renameOver(from: string, to: string): Promise<void> {
  const start = Date.now();
  for (let tries = 1; ; tries++) {
    try {
      return await busy.rename(from, to);
    } catch (err) {
      if (!BUSY.has((err as NodeJS.ErrnoException).code) || Date.now() - start >= busy.waitMs) throw err;
      // A folder where the file should be is not busy, it is in the way. Windows says EPERM for that too.
      if (tries === 1 && (await stat(to).then((s) => !s.isFile(), () => false))) throw err;
      await new Promise((r) => setTimeout(r, Math.min(100, tries * 10)));
    }
  }
}

/** Write to a temporary sibling, flush, then rename: readers see the old file or the new one. `mode` is what the file has from its first byte on. */
export async function writeAtomic(file: string, data: string | Uint8Array, mode = 0o666): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    const handle = await open(tmp, 'wx', mode);
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await renameOver(tmp, file);
  } catch (err) {
    // What went wrong with the write is what the caller hears, also when the temporary file cannot be removed either.
    await busy.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}
