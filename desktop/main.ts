/**
 * The desktop app: the game server inside the app on a free port of this computer, one window on it, and the server stops when the
 * window closes. `npm run app` bundles this file with the server into one plain JavaScript file (build.mjs); `npm start` and playing
 * in a browser know nothing of it.
 *
 * The window is a browser for one page. It has no Node and no bridge into the app, loads nothing but the game's own address, hands
 * links to other sites to the system's browser, and is given the microphone and nothing else (rules.ts).
 */
import { app, BrowserWindow, dialog, Menu, session, shell, systemPreferences } from 'electron';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createGameServer, type GameServer } from '../server/app';
import { loadConfig } from '../server/config';
import { errorText } from '../server/http';
import { appFolders, freePort, readPort } from './folders';
import { isOutsideLink, isOwn, mayAsk, mayHave } from './rules';

const NAME = 'EMBER VIGIL';

// Laptops, and many Windows PCs, give a program the small graphics chip unless it asks for the fast card. Before the app is ready.
app.commandLine.appendSwitch('force_high_performance_gpu');

app.setName(NAME);
if (process.platform === 'win32') app.setAppUserModelId('com.embervigil.game');

const folders = appFolders({
  appData: app.getPath('appData'),
  // From a clone (electron desktop/build/app) the game's files are the project's own: three folders up from this bundle.
  resources: app.isPackaged ? process.resourcesPath : path.resolve(import.meta.dirname, '..', '..', '..'),
  env: process.env,
});
// The window's own files go where the player's go: one folder to back up, or to remove.
app.setPath('userData', folders.userDir);

let server: GameServer | null = null;
let win: BrowserWindow | null = null;

async function startServer(): Promise<GameServer> {
  for (const dir of [folders.userDir, folders.dataDir, folders.ownConfigDir]) mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Something to copy and fill in (docs/CREW.md); the player's own crew file is never touched.
  const example = path.join(folders.gameConfigDir, 'crew.example.json');
  const copy = path.join(folders.ownConfigDir, 'crew.example.json');
  if (existsSync(example) && !existsSync(copy)) copyFileSync(example, copy);

  const cfg = loadConfig(process.env, folders.gameConfigDir, folders.ownConfigDir);
  let last = '';
  try {
    last = readFileSync(folders.portFile, 'utf8');
  } catch {
    /* the first start */
  }
  // For this computer only, whatever EV_HOST and EV_PORT say: the app is not a server for the home network. `npm start` is.
  const port = await freePort(readPort(last));
  const started = await createGameServer({ ...cfg, server: { port, host: '127.0.0.1', names: [] }, dataDir: folders.dataDir, distDir: folders.distDir });
  if (String(started.port) !== last.trim()) writeFileSync(folders.portFile, `${started.port}\n`);
  return started;
}

function openWindow(origin: string): BrowserWindow {
  const ses = session.defaultSession;
  // Nothing from anywhere else is loaded, whatever a page asks for.
  ses.webRequest.onBeforeRequest((details, done) => done({ cancel: !isOwn(details.url, origin) }));
  ses.setPermissionCheckHandler((_contents, permission, asking, details) => mayHave(permission, details.requestingUrl ?? asking, origin, details.mediaType));
  ses.setPermissionRequestHandler((_contents, permission, done, details) => {
    const types = 'mediaTypes' in details ? details.mediaTypes : undefined;
    if (!mayAsk(permission, details.requestingUrl, origin, types)) return done(false);
    // macOS asks the player itself, once, with the sentence of NSMicrophoneUsageDescription (builder.config.mjs).
    if (permission === 'media' && process.platform === 'darwin') void systemPreferences.askForMediaAccess('microphone').then(done, () => done(false));
    else done(true);
  });
  ses.setDevicePermissionHandler(() => false);

  const w = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1024,
    minHeight: 600,
    show: false,
    title: NAME,
    backgroundColor: '#05070b',
    autoHideMenuBar: true,
    // The spell checker would fetch its word lists from the internet.
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false, spellcheck: false },
  });
  const outside = (url: string): void => {
    if (isOutsideLink(url, origin)) void shell.openExternal(url);
  };
  w.webContents.setWindowOpenHandler(({ url }) => {
    outside(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (event, url) => {
    if (isOwn(url, origin)) return;
    event.preventDefault();
    outside(url);
  });
  // The menu is gone on Windows and Linux, and its keys with it; a game wants the whole screen at one key.
  w.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F11') return;
    w.setFullScreen(!w.isFullScreen());
    event.preventDefault();
  });
  w.once('ready-to-show', () => {
    w.maximize();
    w.show();
  });
  void w.loadURL(`${origin}/`);
  return w;
}

// A second start shows the window of the first: two servers would write the same saves.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  // No page of the app may open another window or embed one.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault());
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', (event) => {
    if (!server) return;
    // The server writes what it counted when it closes: wait for that, but not for ever.
    event.preventDefault();
    const closing = server;
    server = null;
    const force = setTimeout(() => app.exit(0), 3000);
    void closing.close().catch(() => undefined).then(() => {
      clearTimeout(force);
      app.quit();
    });
  });

  void app.whenReady().then(async () => {
    // macOS keeps its menu bar: without an Edit menu there is no copy and paste in the key fields.
    Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { label: 'View', submenu: [{ role: 'togglefullscreen' }] }, { role: 'windowMenu' }]) : null);
    try {
      server = await startServer();
      console.log(`[app] the game is at ${server.url}; its files are in ${folders.userDir}`);
      win = openWindow(new URL(server.url).origin);
      win.on('closed', () => (win = null));
    } catch (err) {
      dialog.showErrorBox(NAME, `The game could not start.\n\n${errorText(err)}`);
      app.exit(1);
    }
  });
}
