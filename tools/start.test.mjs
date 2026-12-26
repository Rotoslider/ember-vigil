/**
 * `npm start` on every system: words that bash, the Command Prompt, PowerShell and npm all pass on, a note that the Command Prompt
 * passes on with them, and a game server that writes what it counted and leaves, however it is asked to stop. One way needs no signal:
 * on Windows a program cannot send one to another.
 */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readArgs } from './start-args.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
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

  it('leaves out a note that was copied along with the line: the Command Prompt has none, and passes "# ..." on as words', () => {
    const typed = (line) => line.trim().split(/\s+/).slice(2); // what cmd.exe and npm hand on of "npm start ..."
    expect(readArgs(typed('npm start   # server + build from dist/ on http://127.0.0.1:8787 (Vite dev if there is no build)'))).toEqual({ dev: false, port: undefined });
    expect(readArgs(typed('npm start dev   # server + Vite dev with hot reload (5173, or the next free port)'))).toEqual({ dev: true, port: undefined });
    expect(readArgs(typed('npm start 8900   # on another port than 8787'))).toEqual({ dev: false, port: '8900' });
    expect(readArgs(['8900', '#', 'dev', '--port', '1'])).toEqual({ dev: false, port: '8900' });
    expect(readArgs(['#dev'])).toEqual({ dev: false, port: undefined });
    // Before the note the rules are the same.
    expect(readArgs(['fast', '#', 'dev']).error).toMatch(/^"fast" is not something npm start knows/);
    expect(readArgs(['70000', '#', 'x']).error).toMatch(/^The port has to be a number below 65536/);
  });

  it('starts with every "npm start" line of the documents, typed as it is written there, note and all', () => {
    const docs = ['README.md', 'server/README.md', ...readdirSync(path.join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
    const lines = docs.flatMap((f) => readFileSync(path.join(root, f), 'utf8').split(/\r?\n/).filter((l) => /^npm start\b/.test(l)).map((l) => [f, l]));
    expect(lines.length).toBeGreaterThanOrEqual(5);
    for (const [f, line] of lines) {
      const read = readArgs(line.trim().split(/\s+/).slice(2));
      expect(read.error, `${f}: ${line}`).toBeUndefined();
      // A port in the line is the port that is used, whatever the note says.
      const port = /^npm start (?:dev )?(\d+)/.exec(line)?.[1];
      expect(read.port, `${f}: ${line}`).toBe(port);
      expect(read.dev, `${f}: ${line}`).toBe(/^npm start dev\b/.test(line));
    }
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
  /** A provider that answers every question, so that the server has something to count. */
  const provider = async () => {
    const server = createServer((req, res) => {
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(req.method === 'GET' ? { data: [{ id: 'm' }] } : { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 11, completion_tokens: 7 } }));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return server;
  };
  let llm;
  let child;
  beforeEach(async () => { llm = await provider(); });
  afterEach(async () => {
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    llm.closeAllConnections();
    await new Promise((resolve) => llm.close(resolve));
  });

  /** An address where nothing answers. Port 9 is one that `fetch` itself refuses, on every system, so nothing leaves the computer. */
  const NOBODY = 'http://127.0.0.1:9/v1';
  /** The server as `npm start` starts it, after it has answered one question: what it counted is not on the disk yet. */
  const started = async (provider = `http://127.0.0.1:${llm.address().port}/v1`) => {
    const dataDir = path.join(dir, 'data');
    child = spawn(process.execPath, ['--import', 'tsx', path.join('server', 'index.ts')], {
      cwd: root,
      env: { ...process.env, EV_PORT: '0', EV_HOST: '127.0.0.1', EV_DATA_DIR: dataDir, EV_LLM_URL: provider, EV_LLM_MODEL: 'm', EV_LLM_KEY: '', EV_TTS_URL: 'off', EV_STT_URL: 'off' },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    const run = { said: '', exited: once(child, 'exit'), usage: () => JSON.parse(readFileSync(path.join(dataDir, 'usage.json'), 'utf8')) };
    child.stderr.on('data', (c) => { run.said += c; });
    const up = await Promise.race([once(child, 'message'), run.exited.then(() => null)]);
    expect(up, run.said).not.toBeNull();
    const [message] = up;
    expect(message).toMatchObject({ type: 'listening', url: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/) });
    run.url = message.url;
    expect((await fetch(`${run.url}/api/status`)).status).toBe(200);
    const answer = await fetch(`${run.url}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) });
    if (provider === NOBODY) expect([answer.status, await answer.json()], run.said).toEqual([502, expect.objectContaining({ code: 'silent' })]);
    else expect(await answer.json(), run.said).toMatchObject({ text: 'ok' });
    // Counts are written two seconds after the first of them, so a server that is stopped now has them in memory only.
    expect(existsSync(path.join(dataDir, 'usage.json'))).toBe(false);
    return run;
  };
  /** It closed and left, nobody ended it; it answers no more; and what it counted is on the disk. */
  const stoppedInOrder = async (run, counted = { calls: 1, failures: 0, tokensIn: 11, tokensOut: 7 }) => {
    const [code, signal] = await run.exited;
    expect([code, signal], run.said).toEqual([0, null]);
    await expect(fetch(`${run.url}/api/status`)).rejects.toThrow();
    expect(Object.values(run.usage().llm)).toEqual([expect.objectContaining(counted)]);
  };

  it('stops by itself when the channel to its launcher closes, which is how Windows asks it to, and writes what it counted first', async () => {
    const run = await started();
    child.disconnect();
    await stoppedInOrder(run);
  });

  it('counts a question that nobody answered as well, so that this can be tried by hand on a computer without an AI service', async () => {
    const run = await started(NOBODY);
    child.disconnect();
    await stoppedInOrder(run, { calls: 1, failures: 1, tokensIn: 0, tokensOut: 0 });
    expect(run.usage()).toMatchObject({ llm: { custom: { calls: 1, failures: 1 } } }); // under the name that a check by hand looks for
  });

  it.skipIf(process.platform === 'win32')('does the same when its window is closed (not run on Windows: there only a closed window sends this signal, a test cannot)', async () => {
    const run = await started();
    child.kill('SIGHUP');
    await stoppedInOrder(run);
  });

  it.skipIf(process.platform === 'win32')('and at Ctrl-C and when it is asked to end (not run on Windows: there a test can only end it at once)', async () => {
    for (const signal of ['SIGINT', 'SIGTERM']) {
      rmSync(path.join(dir, 'data'), { recursive: true, force: true });
      const run = await started();
      child.kill(signal);
      await stoppedInOrder(run);
    }
  });
});
