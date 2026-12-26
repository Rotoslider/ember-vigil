/**
 * What the journeys need on Windows, tried on whatever system runs the tests: models in the build without a symbolic link (making one
 * needs special rights there), and Edge where there is no Chrome.
 */
import { linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { launchBrowser } from '../browser.mjs';
import { placePublic } from './harness.mjs';

let dir;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'ev-tools-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));

describe('the models in the build of the journeys', () => {
  let pub;
  let out;
  beforeEach(() => {
    pub = path.join(dir, 'public');
    out = path.join(dir, 'out', 'dist');
    mkdirSync(path.join(pub, 'models', 'deep'), { recursive: true });
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(pub, 'models', 'a.glb'), 'glTF-a');
    writeFileSync(path.join(pub, 'models', 'deep', 'b.glb'), 'glTF-b');
    writeFileSync(path.join(pub, 'robots.txt'), 'none');
  });
  /** Does the drive of the temporary folder have hard links? NTFS and the file systems of Linux and macOS do; a FAT stick does not. */
  const canLink = () => {
    try { linkSync(path.join(pub, 'robots.txt'), path.join(dir, 'second-name.txt')); return true; } catch { return false; }
  };
  const built = () => [readFileSync(path.join(out, 'models', 'a.glb'), 'utf8'), readFileSync(path.join(out, 'models', 'deep', 'b.glb'), 'utf8'), readFileSync(path.join(out, 'robots.txt'), 'utf8')];
  const originals = () => [readdirSync(path.join(pub, 'models')).sort(), readFileSync(path.join(pub, 'models', 'a.glb'), 'utf8'), readFileSync(path.join(pub, 'models', 'deep', 'b.glb'), 'utf8')];

  it('the Windows way needs no symbolic link: real folders, and every file a second name for the same file', () => {
    placePublic(pub, out, 'win32');
    expect(built()).toEqual(['glTF-a', 'glTF-b', 'none']);
    for (const name of ['models', path.join('models', 'deep')]) expect(lstatSync(path.join(out, name)).isSymbolicLink(), name).toBe(false);
    for (const name of [path.join('models', 'a.glb'), path.join('models', 'deep', 'b.glb'), 'robots.txt']) {
      expect(lstatSync(path.join(out, name)).isSymbolicLink(), name).toBe(false);
    }
    // Not copies, where the drive can do that.
    if (canLink()) for (const name of [path.join('models', 'a.glb'), 'robots.txt']) expect(statSync(path.join(out, name)).ino, name).toBe(statSync(path.join(pub, name)).ino);
    // A second run finds them there.
    placePublic(pub, out, 'win32');
    expect(built()).toEqual(['glTF-a', 'glTF-b', 'none']);
    // Emptying the build, as the next run does, leaves the originals alone.
    rmSync(out, { recursive: true, force: true });
    expect(originals()).toEqual([['a.glb', 'deep'], 'glTF-a', 'glTF-b']);
  });

  it('the Windows way copies where a file cannot be linked: another drive, or a drive without links', () => {
    const asked = [];
    placePublic(pub, out, 'win32', (from, to) => { asked.push(path.basename(to)); throw Object.assign(new Error('EXDEV: made up for the test'), { code: 'EXDEV' }); });
    expect(asked.sort()).toEqual(['a.glb', 'b.glb', 'robots.txt']);
    expect(built()).toEqual(['glTF-a', 'glTF-b', 'none']);
    expect(statSync(path.join(out, 'models', 'a.glb')).nlink).toBe(1); // a file of its own
    rmSync(out, { recursive: true, force: true });
    expect(originals()).toEqual([['a.glb', 'deep'], 'glTF-a', 'glTF-b']);
  });

  it.skipIf(process.platform === 'win32')('elsewhere each entry is a symbolic link, as before (not run on Windows, where making one needs special rights)', () => {
    placePublic(pub, out);
    expect(built()).toEqual(['glTF-a', 'glTF-b', 'none']);
    expect(lstatSync(path.join(out, 'models')).isSymbolicLink()).toBe(true);
    expect(lstatSync(path.join(out, 'robots.txt')).isSymbolicLink()).toBe(true);
    placePublic(pub, out); // and a second run does not trip over them
    rmSync(out, { recursive: true, force: true });
    expect(originals()).toEqual([['a.glb', 'deep'], 'glTF-a', 'glTF-b']);
  });

  it('on the system that runs the test, with nothing said: the build has the models, and emptying it leaves the originals', () => {
    placePublic(pub, out);
    expect(built()).toEqual(['glTF-a', 'glTF-b', 'none']);
    rmSync(out, { recursive: true, force: true });
    expect(originals()).toEqual([['a.glb', 'deep'], 'glTF-a', 'glTF-b']);
  });

});

describe('the browser of the tools', () => {
  const missing = (channel) => new Error(`browserType.launch: Chromium distribution '${channel}' is not found at /somewhere/${channel}\nRun "npx playwright install ${channel}"`);
  /** Stands in for Playwright on a computer that has these browsers. */
  const computerWith = (...installed) => {
    const tried = [];
    const launch = async (options) => {
      tried.push(options.channel);
      if (!installed.includes(options.channel)) throw missing(options.channel);
      return { options };
    };
    return { tried, launch };
  };

  it('is Chrome where Chrome is installed, and Edge is not looked for', async () => {
    const pc = computerWith('chrome', 'msedge');
    const browser = await launchBrowser({ headless: true, args: ['--x'] }, pc.launch);
    expect(browser.channel).toBe('chrome');
    expect(browser.options).toEqual({ headless: true, args: ['--x'], channel: 'chrome' });
    expect(pc.tried).toEqual(['chrome']);
  });

  it('is Edge where there is no Chrome, with the same options', async () => {
    const pc = computerWith('msedge');
    const browser = await launchBrowser({ headless: true, args: ['--x'] }, pc.launch);
    expect(browser.channel).toBe('msedge');
    expect(browser.options).toEqual({ headless: true, args: ['--x'], channel: 'msedge' });
    expect(pc.tried).toEqual(['chrome', 'msedge']);
  });

  it('says that Chrome is missing where there is neither', async () => {
    const pc = computerWith();
    await expect(launchBrowser({}, pc.launch)).rejects.toThrow(/'chrome' is not found/);
    expect(pc.tried).toEqual(['chrome', 'msedge']);
  });

  it('does not hide a Chrome that is there and fails to start', async () => {
    const tried = [];
    const launch = async ({ channel }) => { tried.push(channel); throw new Error('browserType.launch: Target page, context or browser has been closed'); };
    await expect(launchBrowser({}, launch)).rejects.toThrow(/has been closed/);
    expect(tried).toEqual(['chrome']);
  });
});
