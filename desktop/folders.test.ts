/** Where the desktop app keeps things: nothing of the player's inside the installed app, on any of the three systems. */
import { chmod, mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../server/config';
import { KEY, modeHere } from '../server/testkit';
import { APP_FOLDER, appFolders, freePort, readPort } from './folders';

describe('the folders of the desktop app', () => {
  it('keeps saves, keys and the player\'s config in the application data of the user, and the game\'s files in the app', () => {
    const f = appFolders({ appData: '/home/anna/.config', resources: '/tmp/.mount_EMBER/resources', env: {} }, path.posix);
    expect(f).toEqual({
      userDir: '/home/anna/.config/EMBER VIGIL',
      dataDir: '/home/anna/.config/EMBER VIGIL/data',
      ownConfigDir: '/home/anna/.config/EMBER VIGIL/config',
      gameConfigDir: '/tmp/.mount_EMBER/resources/config',
      distDir: '/tmp/.mount_EMBER/resources/dist',
      portFile: '/home/anna/.config/EMBER VIGIL/port',
    });
  });

  it('does the same on Windows and on a Mac', () => {
    const win = appFolders({ appData: 'C:\\Users\\Anna\\AppData\\Roaming', resources: 'C:\\Users\\Anna\\AppData\\Local\\Programs\\EMBER VIGIL\\resources', env: {} }, path.win32);
    expect(win.dataDir).toBe('C:\\Users\\Anna\\AppData\\Roaming\\EMBER VIGIL\\data');
    expect(win.ownConfigDir).toBe('C:\\Users\\Anna\\AppData\\Roaming\\EMBER VIGIL\\config');
    expect(win.distDir).toBe('C:\\Users\\Anna\\AppData\\Local\\Programs\\EMBER VIGIL\\resources\\dist');
    const mac = appFolders({ appData: '/Users/anna/Library/Application Support', resources: '/Applications/EMBER VIGIL.app/Contents/Resources', env: {} }, path.posix);
    expect(mac.dataDir).toBe('/Users/anna/Library/Application Support/EMBER VIGIL/data');
    expect(mac.gameConfigDir).toBe('/Applications/EMBER VIGIL.app/Contents/Resources/config');
  });

  it('writes nothing into the installed app, wherever that is', () => {
    for (const p of [path.posix, path.win32]) {
      const resources = p.join(p === path.win32 ? 'C:\\Program Files' : '/opt', APP_FOLDER, 'resources');
      const f = appFolders({ appData: p === path.win32 ? 'C:\\Users\\Anna\\AppData\\Roaming' : '/home/anna/.config', resources, env: {} }, p);
      for (const written of [f.userDir, f.dataDir, f.ownConfigDir, f.portFile]) expect(written.startsWith(resources), written).toBe(false);
      for (const read of [f.gameConfigDir, f.distDir]) expect(read.startsWith(resources), read).toBe(true);
    }
  });

  it('moves the whole folder with EV_APP_DIR, and only the data with EV_DATA_DIR', () => {
    const place = { appData: '/home/anna/.config', resources: '/app/resources' };
    const moved = appFolders({ ...place, env: { EV_APP_DIR: '/scratch/app' } }, path.posix);
    expect([moved.userDir, moved.dataDir, moved.ownConfigDir, moved.portFile]).toEqual(['/scratch/app', '/scratch/app/data', '/scratch/app/config', '/scratch/app/port']);
    const data = appFolders({ ...place, env: { EV_DATA_DIR: '/big/disk/ember', EV_APP_DIR: '  ' } }, path.posix);
    expect(data.dataDir).toBe('/big/disk/ember');
    expect(data.ownConfigDir).toBe('/home/anna/.config/EMBER VIGIL/config');
    expect(moved.distDir).toBe('/app/resources/dist'); // the game's files stay in the app
  });
});

describe('the config files of the desktop app', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'ember-vigil-desktop-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('reads the game\'s files from the app and the player\'s own from their folder, and keeps a key there private', async () => {
    const game = path.join(dir, 'app', 'config');
    const own = path.join(dir, 'user', 'config');
    await mkdir(game, { recursive: true });
    await mkdir(own, { recursive: true });
    await writeFile(path.join(game, 'ai.config.json'), JSON.stringify({ llm: { model: 'from-the-game', timeoutMs: 1234 } }));
    // The player's files inside the app are not read: an update would replace them.
    await writeFile(path.join(game, 'ai.local.json'), JSON.stringify({ llm: { model: 'left-in-the-app' } }));
    const local = path.join(own, 'ai.local.json');
    await writeFile(local, JSON.stringify({ llm: { provider: 'openai', apiKey: KEY } }));
    await chmod(local, 0o644);
    await writeFile(path.join(own, 'crew.local.json'), '{ not json');

    const cfg = loadConfig({}, game, own);
    expect(cfg.llm).toMatchObject({ model: 'from-the-game', timeoutMs: 1234, provider: 'openai', apiKey: KEY });
    expect((await stat(local)).mode & 0o777).toBe(modeHere(0o600));
    expect(cfg.crew?.problems).toEqual(['It is not valid JSON.']); // the crew file was looked for in the player's folder
    expect(await readdir(game)).toEqual(['ai.config.json', 'ai.local.json']); // and nothing was written into the app
  });
});

describe('the port of the desktop app', () => {
  it('reads the port of the last start, and nothing else', () => {
    expect(readPort('49152\n')).toBe(49152);
    for (const text of [undefined, '', 'abc', '80', '70000', '49152.5', '-1']) expect(readPort(text), String(text)).toBe(0);
  });

  it('takes the port of the last start when it is free, and another one when it is taken', async () => {
    const first = await freePort(0);
    expect(first).toBeGreaterThan(1023);
    expect(await freePort(first)).toBe(first);
    const holder = createServer();
    await new Promise<void>((resolve) => holder.listen(first, '127.0.0.1', resolve));
    try {
      const other = await freePort(first);
      expect(other).not.toBe(first);
      expect(other).toBeGreaterThan(1023);
    } finally {
      await new Promise((resolve) => holder.close(resolve));
    }
  });
});
