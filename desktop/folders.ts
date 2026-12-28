/**
 * Where the desktop app keeps things. Nothing of the player's is ever inside the installed app: an update replaces that folder, on
 * Linux it is a read-only image, and on Windows and macOS other users of the computer can read it.
 *
 *   <application data>/EMBER VIGIL/          Linux ~/.config, macOS ~/Library/Application Support, Windows %APPDATA%
 *     data/      the game server's folder: saves, settings, services.json with the keys, the voice cache
 *     config/    the player's own ai.local.json and crew.local.json, and a copy of crew.example.json to start from
 *     port       the port of the last start
 *     ...        the window's own files (its cache, and what the page keeps in the browser)
 *
 * The game's files, read only, are in the app: its pages (dist) and the two config files it ships.
 */
import { createServer } from 'node:net';
import nodePath from 'node:path';

export const APP_FOLDER = 'EMBER VIGIL';

export interface AppPlace {
  /** The system's folder for application data of this user: Electron's `appData`. */
  appData: string;
  /** The folder of the app's resources: `process.resourcesPath` in a package, the project folder when run from a clone. */
  resources: string;
  env: Record<string, string | undefined>;
}

export interface AppFolders {
  userDir: string;
  dataDir: string;
  /** ai.local.json and crew.local.json: the player's. */
  ownConfigDir: string;
  /** ai.config.json and voice-takes.json: the game's. */
  gameConfigDir: string;
  distDir: string;
  portFile: string;
}

/**
 * `EV_APP_DIR` moves the whole folder (the smoke test uses a scratch one), `EV_DATA_DIR` moves only the server's data as it does for
 * `npm start`. A relative path counts from where the app was started. `path`: the rules of another system, for the tests.
 */
export function appFolders({ appData, resources, env }: AppPlace, path: Pick<typeof nodePath, 'join' | 'resolve'> = nodePath): AppFolders {
  const moved = env.EV_APP_DIR?.trim();
  const userDir = moved ? path.resolve(moved) : path.join(appData, APP_FOLDER);
  const data = env.EV_DATA_DIR?.trim();
  return {
    userDir,
    dataDir: data ? path.resolve(data) : path.join(userDir, 'data'),
    ownConfigDir: path.join(userDir, 'config'),
    gameConfigDir: path.join(resources, 'config'),
    distDir: path.join(resources, 'dist'),
    portFile: path.join(userDir, 'port'),
  };
}

/** What the port file says: a port, or 0 when it says nothing usable. */
export function readPort(text: string | undefined): number {
  const n = Number(text?.trim());
  return Number.isInteger(n) && n >= 1024 && n < 65536 ? n : 0;
}

const listenOnce = (port: number): Promise<number> =>
  new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(port, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : port));
    });
  });

/**
 * A free port of this computer: `preferred` if nobody has it, otherwise one that the system picks. What a page keeps in the browser
 * belongs to its address, port included, so the app asks for the port of its last start first. When that one is taken, the saves are
 * still there (they are files of the server); only what lives in the page alone, such as the chosen difficulty, starts over.
 */
export async function freePort(preferred: number): Promise<number> {
  if (preferred > 0) {
    try {
      return await listenOnce(preferred);
    } catch {
      /* taken, or not ours to open */
    }
  }
  return listenOnce(0);
}
