/** The dev server (vite.config.ts): what it hands out besides the game. It also runs behind a plain `npm start` in a fresh copy without a build. */
import { realpathSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, rm, rmdir, symlink, writeFile } from 'node:fs/promises';
import { request, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GONE } from './testkit';

const SECRET = ['canary', '0123456789'].join('-'); // made up for the tests; written in parts so that secret scanners do not take it for a real key
const HIDDEN = ['data/services.json', 'data/services.json.1.tmp', 'data/store/profile.json', 'config/ai.local.json', 'mydata/services.json', 'mydata/services.v9.json', 'mydata/store/profile.json', '.env'];
const here = process.cwd();
/**
 * Where the folder of this test is made. Plain files that are asked for through /@fs/ are handed out by Vite from the drive of the
 * working folder only: on Windows it cuts the drive letter off the address. With the temporary folder on another drive (GitHub's
 * Windows computers: C: for it, D: for the project), those requests would find nothing whatever the rules are, and prove nothing.
 * There the folder is made inside the project, in tmp/, which git leaves alone.
 */
function folderForTheTest(temp: string, project: string, p: Pick<typeof path, 'parse' | 'resolve' | 'join'> = path): string {
  const drive = (folder: string): string => p.parse(p.resolve(folder)).root.toLowerCase();
  return drive(temp) === drive(project) ? temp : p.join(project, 'tmp');
}
const base = folderForTheTest(tmpdir(), here);
let dir: string;
/** The name of a second download, and worse: brackets mean something in a pattern. */
let root: string;
let vite: ViteDevServer;

const get = (url: string, headers: Record<string, string> = {}): Promise<{ status?: number; body: string; headers: IncomingHttpHeaders }> =>
  new Promise((resolve, reject) => {
    const { port } = vite.httpServer!.address() as AddressInfo;
    request({ host: '127.0.0.1', port, path: url, headers }, (res) => { // fetch would tidy "/src/../data" away
      let body = '';
      res.on('data', (c: Buffer) => { body += c.toString('latin1'); }).on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    }).on('error', reject).end();
  });

beforeAll(async () => {
  // Under its one real name: the temporary folder of macOS is a link, and Windows may give it in its short form.
  await mkdir(base, { recursive: true });
  dir = realpathSync.native(await mkdtemp(path.join(base, 'ev-vite-')));
  root = path.join(dir, 'a (1) [b]');
  for (const f of [...HIDDEN, 'src/main.ts', 'index.html']) {
    await mkdir(path.dirname(path.join(root, f)), { recursive: true });
    await writeFile(path.join(root, f), HIDDEN.includes(f) ? JSON.stringify({ key: SECRET }) : f === 'index.html' ? '<!doctype html><title>GAME</title>' : 'export const game = 1;');
  }
  await copyFile(path.join(here, 'vite.config.ts'), path.join(root, 'vite.config.ts'));
  await symlink(path.join(here, 'node_modules'), path.join(root, 'node_modules'), 'junction');
  vite = await createServer({ root, configFile: path.join(root, 'vite.config.ts'), logLevel: 'silent', cacheDir: path.join(dir, 'cache'), optimizeDeps: { noDiscovery: true, include: [] }, server: { port: 0, hmr: false, ws: false } });
  await vite.listen();
});
afterAll(async () => {
  await vite?.close();
  await rm(dir, GONE);
  if (base !== tmpdir()) await rmdir(base).catch(() => undefined); // made for this test, unless something else is in it
});

describe('the dev server', () => {
  it('serves the game', async () => {
    expect((await get('/')).body).toContain('GAME');
    expect((await get('/src/main.ts')).body).toContain('game = 1');
  });

  it('keeps saves, keys and addresses to itself, whatever the folder is called', async () => {
    // The folder as /@fs/ wants it on either system: forward slashes, and a drive letter with its colon ("/@fs/C:/Users/..."). Escaped
    // as Vite reads it, with decodeURI: escaping more ("&", "+", "=") would name a folder that Vite does not find.
    const at = root.split(path.sep).map((part) => encodeURI(part)).join('/').replace(/^(?!\/)/, '/');
    // That this way of asking reaches the folder at all: otherwise every request below would find nothing, and prove nothing. Asked
    // twice, because Vite answers in two ways. A module goes through its transformer, which keeps the drive letter of Windows. A plain
    // file, which is what the hidden ones are, is looked for on the drive of the working folder (folderForTheTest). One folder is
    // never reached: Vite cuts an address at "#", escaped or not, so with a "#" in the path (a user name, say) there is nothing to
    // ask for in this way, and nothing to prove.
    expect((await get(`/@fs${at}/src/main.ts`)).body.includes('game = 1'), `/@fs${at}/src/main.ts`).toBe(!root.includes('#'));
    expect((await get(`/@fs${at}/index.html`)).body.includes('GAME'), `/@fs${at}/index.html`).toBe(!root.includes('#'));
    for (const f of HIDDEN) {
      // With the separator of Windows as well, plain and escaped: there it leads into a folder, elsewhere it is part of a name.
      const [back, escaped] = [f.replaceAll('/', '\\'), f.replaceAll('/', '%5C')];
      const asked = [
        `/${f}`, `/${f}?raw`, `/${f}?import`, `/${f}?url`, `/${f}?import&raw`, `/${f}?inline`, `/${f}?worker`, `/@fs${at}/${f}`, `/@fs${at}/${f}?raw`, `/src/../${f}`, `/src/%2e%2e/${f}`, `/public/../${f}`, `/${f.toUpperCase()}`,
        `/${back}`, `/${escaped}`, `/${back}?raw`, `/${escaped}?raw`, `/src/..\\${back}`, `/src/..%5C${escaped}`, `/src/..%5c${f}`, `/src\\..\\${back}`, `/src%5C..%5C${escaped}?raw`, `/public/..\\${back}?url`,
        `/@fs${at}/${back}`, `/@fs${at}/${escaped}`, `/@fs${at}\\${back}?raw`, `/@fs${at}/src/..\\${back}`, `/@fs${at}/src/..%5C${escaped}?raw`,
      ];
      for (const url of asked) {
        const { status, body } = await get(url);
        expect(body.includes(SECRET) || body.includes(Buffer.from(SECRET).toString('base64').slice(4, 16)), `${status} ${url}`).toBe(false);
      }
    }
  });

  it('is asked in a folder on the drive of the working folder, the only one whose plain files Vite hands out through /@fs/ on Windows', () => {
    const { win32, posix } = path;
    // GitHub's Windows computers, and a PC with the game on a second drive.
    expect(folderForTheTest('C:\\Users\\RUNNER~1\\AppData\\Local\\Temp', 'D:\\a\\ember-vigil\\ember-vigil', win32)).toBe('D:\\a\\ember-vigil\\ember-vigil\\tmp');
    expect(folderForTheTest('C:\\Temp', '\\\\server\\share\\game', win32)).toBe('\\\\server\\share\\game\\tmp');
    // One drive, however its letter is written: the temporary folder as it is.
    expect(folderForTheTest('C:\\Users\\x\\AppData\\Local\\Temp', 'c:\\Projects\\ember-vigil', win32)).toBe('C:\\Users\\x\\AppData\\Local\\Temp');
    expect(folderForTheTest('/tmp', '/home/x/game', posix)).toBe('/tmp');
    expect(folderForTheTest('/var/folders/ab/T', '/Users/x/game', posix)).toBe('/var/folders/ab/T');
    // And here.
    expect(path.parse(dir).root.toLowerCase()).toBe(path.parse(here).root.toLowerCase());
  });

  it('has a rule that does not name the project folder: as a pattern, a Windows path matches nothing', () => {
    const { deny } = vite.config.server.fs;
    expect(deny).toEqual(expect.arrayContaining(['services.json', 'services.json.*', 'ai.local.json']));
    expect(deny.filter((p) => p.includes('(1)') || p.includes(':') || p.includes('\\'))).toEqual([]);
    expect(vite.config.server.fs.allow).not.toContain(root); // only the parts of it that pages are made of
  });

  it('is closed to pages of other programs, and stays out of their frames', async () => {
    const r = await get('/src/main.ts', { Origin: 'http://127.0.0.1:9000' });
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
    const page = await get('/');
    expect([page.headers['content-security-policy'], page.headers['x-frame-options']]).toEqual(["frame-ancestors 'self'", 'SAMEORIGIN']);
  });
});
