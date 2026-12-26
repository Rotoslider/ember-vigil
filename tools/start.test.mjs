/**
 * `npm start` on every system: words that bash, the Command Prompt, PowerShell and npm all pass on, and a game server that stops
 * without being sent a signal, because Windows has none.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readArgs } from './start-args.mjs';

let dir;
beforeEach(() => { dir = mkdtempSync(path.join(tmpdir(), 'ev-start-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }));

describe('npm start', () => {
  it('takes plain words, which bash, the Command Prompt, PowerShell and npm all pass on', () => {
    expect(readArgs([])).toEqual({ dev: false, port: undefined });
    expect(readArgs(['8900'])).toEqual({ dev: false, port: '8900' });
    expect(readArgs(['dev'])).toEqual({ dev: true, port: undefined });
    expect(readArgs(['dev', '8900'])).toEqual({ dev: true, port: '8900' });
    expect(readArgs(['8900', 'dev'])).toEqual({ dev: true, port: '8900' });
  });

  it('still takes the forms with dashes, also with the separator that some shells want twice', () => {
    expect(readArgs(['--port', '8900'])).toEqual({ dev: false, port: '8900' });
    expect(readArgs(['--port=8900', '--dev'])).toEqual({ dev: true, port: '8900' });
    expect(readArgs(['--', '--port', '8900'])).toEqual({ dev: false, port: '8900' });
    expect(readArgs(['--', '--dev'])).toEqual({ dev: true, port: undefined });
  });

  it('says what it knows when it is given something else', () => {
    for (const args of [['70000'], ['--port'], ['--port', 'abc'], ['--port='], ['-1'], ['port'], ['8900x'], ['--clone'], ['Dev']]) {
      const { error } = readArgs(args);
      expect(error, args.join(' ')).toMatch(/npm start 8900 \(on another port\), npm start dev \(with hot reload\)\.$/);
      expect(error, args.join(' ')).not.toContain(' -- ');
    }
  });
});

describe('the game server', () => {
  it('stops by itself when the channel to its launcher closes, which is how Windows asks it to: there is no signal to send there', async () => {
    const dataDir = path.join(dir, 'data');
    const child = spawn(process.execPath, ['--import', 'tsx', path.join('server', 'index.ts')], {
      env: { ...process.env, EV_PORT: '0', EV_HOST: '127.0.0.1', EV_DATA_DIR: dataDir, EV_LLM_URL: 'off', EV_TTS_URL: 'off', EV_STT_URL: 'off' },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    let said = '';
    child.stderr.on('data', (c) => { said += c; });
    const exited = once(child, 'exit');
    try {
      const up = await Promise.race([once(child, 'message'), exited.then(() => null)]);
      expect(up, said).not.toBeNull();
      const [message] = up;
      expect(message).toMatchObject({ type: 'listening', url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/) });
      expect((await fetch(`${message.url}/api/status`)).status).toBe(200);
      child.disconnect();
      const [code, signal] = await exited;
      expect([code, signal], said).toEqual([0, null]); // it closed and left; nobody ended it
      await expect(fetch(`${message.url}/api/status`)).rejects.toThrow();
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }
  });
});
