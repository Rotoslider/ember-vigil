import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractJson } from '../src/ai/client';
import { mergeConfig } from './config';
import { cacheControl, resolveStatic } from './static';
import { engineText, fileToKey, keyToFile, stripReasoning, ttsCacheKey } from './text';

describe('store filenames', () => {
  it('round-trips any key and never leaves the directory', () => {
    for (const key of ['profile', 'maps/atlas-01', '../../etc/passwd', '..', 'C:\\x', 'nemesis.v2', 'Ünïcode 星', '%2e%2e', 'a\0b', '..\\..\\x', 'a:b', 'nul', 'COM1', 'x.', 'x ', 'backup:profile']) {
      const file = keyToFile(key);
      expect(file).toMatch(/^[a-z0-9_%A-F-]+\.json$/);
      expect(fileToKey(file!)).toBe(key);
    }
  });
  it('never gives a file the name of a Windows device ("nul.json", "com1.json"), which other Windows programs could not copy or delete', () => {
    const devices = ['con', 'prn', 'aux', 'nul', ...Array.from({ length: 10 }, (_, i) => [`com${i}`, `lpt${i}`]).flat()];
    for (const key of devices) {
      const file = keyToFile(key)!;
      expect(file, key).toMatch(/^%[0-9A-F]{2}[a-z0-9]+\.json$/);
      expect(file.toLowerCase().startsWith(key), key).toBe(false);
      expect(fileToKey(file), key).toBe(key);
      // A file of that name, written by an older version, is not taken for the key: one key has one file name.
      expect(fileToKey(`${key}.json`), key).toBeNull();
    }
    // Only the whole name counts: these are ordinary files, and keep the names they always had.
    for (const [key, file] of [['console', 'console.json'], ['nul-1', 'nul-1.json'], ['com', 'com.json'], ['com10', 'com10.json'], ['profile', 'profile.json'], ['settings', 'settings.json'], ['nemesis', 'nemesis.json'], ['expansion-job', 'expansion-job.json']]) {
      expect(keyToFile(key)).toBe(file);
    }
    // Capitals and dots are escaped anyway, so "NUL" and "nul.x" never were device names.
    expect([keyToFile('NUL'), keyToFile('nul.x'), keyToFile('con/x')]).toEqual(['%4E%55%4C.json', 'nul%2Ex.json', 'con%2Fx.json']);
  });
  it('keeps keys apart that differ only in case', () => {
    expect(keyToFile('Map')!.toLowerCase()).not.toBe(keyToFile('map')!.toLowerCase());
  });
  it('refuses empty and oversized keys, and ignores foreign files', () => {
    expect(keyToFile('')).toBeNull();
    expect(keyToFile('x'.repeat(201))).toBeNull();
    expect(fileToKey('profile.json.1234.tmp')).toBeNull();
    expect(fileToKey('Not Ours.json')).toBeNull();
  });
});

describe('tts text', () => {
  it('has a distinct cache key per engine, voice and text', () => {
    const keys = [ttsCacheKey('plain', 'a', 'x'), ttsCacheKey('expressive', 'a', 'x'), ttsCacheKey('plain', 'b', 'x'), ttsCacheKey('plain', 'a', 'y')];
    expect(new Set(keys).size).toBe(4);
    expect(keys[0]).toMatch(/^[0-9a-f]{40}$/);
    expect(ttsCacheKey('plain', 'a', 'x')).toBe(keys[0]);
  });
  it('gives cues to the expressive engine only', () => {
    expect(engineText('expressive', ' Hold  the line. ', '[urgent]')).toBe('[urgent] Hold the line.');
    expect(engineText('expressive', 'Hold.', 'very calm and slow')).toBe('[very calm and] Hold.');
    expect(engineText('expressive', '[amused] Hold.', 'urgent')).toBe('[amused] Hold.');
    expect(engineText('plain', '[amused] Hold [pause] , now.', 'urgent')).toBe('Hold, now.');
  });
});

describe('stripReasoning', () => {
  it('removes closed, headless and unfinished blocks', () => {
    expect(stripReasoning('<think>hmm</think>\nYes.')).toBe('Yes.');
    expect(stripReasoning('hmm\n</think>Yes.')).toBe('Yes.');
    expect(stripReasoning('<think>hmm')).toBe('');
    expect(stripReasoning('Yes.')).toBe('Yes.');
  });
});

describe('extractJson', () => {
  it('finds the object in fences and prose', () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Sure! {"a":{"b":"} \\" {"}} Hope it helps {x}')).toEqual({ a: { b: '} " {' } });
    expect(extractJson('Use {placeholders} like so: {"a":1}')).toEqual({ a: 1 });
    expect(extractJson('<think>{"a":0}</think>{"a":1}')).toEqual({ a: 1 });
  });
  it('repairs common slips without touching strings', () => {
    expect(extractJson('{"a":[1,2,],// note\n"b":"x,}//",}')).toEqual({ a: [1, 2], b: 'x,}//' });
    expect(extractJson('{"a":"line\nbreak"}')).toEqual({ a: 'line\nbreak' });
  });
  it('gives up rather than returning a fragment', () => {
    expect(extractJson('{"waves":[{"kind":"drone"}')).toBeUndefined();
    expect(extractJson('{"waves": oops {"kind":"drone"}}')).toBeUndefined();
    expect(extractJson('no json')).toBeUndefined();
  });
});

describe('static files', () => {
  /** The same requests under the path rules of both systems, whichever one runs the tests. */
  const systems = [
    { system: 'Unix', p: path.posix, root: '/srv/dist', roots: ['/srv/dist/', '/srv//dist', '/srv/dist/.'] },
    { system: 'Windows', p: path.win32, root: 'C:\\srv\\dist', roots: ['C:\\srv\\dist\\', 'C:/srv/dist', 'C:/srv/dist/', 'C:\\srv\\\\dist\\.'] },
  ];
  const ESCAPES = ['/../secret', '/%2e%2e/secret', '/..%2fdist-old/x', '/%', '/a%00b', '/..', '/%2e%2e', '/models/../../secret', '/models/%2e%2e/%2e%2e/secret', '/a/b/../../../secret'];

  describe.each(systems)('under the path rules of $system', ({ p, root, roots }) => {
    const at = (url: string, from = root): string | null => resolveStatic(from, url, p);

    it('finds plain files', () => {
      expect(at('/models/a.glb')).toBe(p.join(root, 'models', 'a.glb'));
      expect(at('/assets/index-Ab3_x9Zq.js')).toBe(p.join(root, 'assets', 'index-Ab3_x9Zq.js'));
      expect(at('/some/route')).toBe(p.join(root, 'some', 'route'));
      expect(at('/a%20b/c%2Bd.txt')).toBe(p.join(root, 'a b', 'c+d.txt'));
      expect(at('/')).toBe(root);
      // Inside the root, dots are harmless.
      expect(at('/models/../index.html')).toBe(p.join(root, 'index.html'));
      expect(at('/./models/./a.glb')).toBe(p.join(root, 'models', 'a.glb'));
      expect(at('//models//a.glb')).toBe(p.join(root, 'models', 'a.glb'));
    });

    it('confines paths to the root', () => {
      for (const url of ESCAPES) expect(at(url), url).toBeNull();
    });

    it('keeps out of a sibling folder that shares the first letters of the root', () => {
      for (const url of ['/../dist-old/x', '/..%2fdist-old%2fx', '/../dist-old', '/../distant', '/../dist.bak/x']) expect(at(url), url).toBeNull();
      // And the root is not taken for its sibling.
      expect(at('/x', `${root}-old`)).toBe(p.join(`${root}-old`, 'x'));
    });

    it('takes the root however it is written', () => {
      for (const written of roots) {
        expect(at('/models/a.glb', written), written).toBe(p.join(root, 'models', 'a.glb'));
        expect(at('/', written), written).toBe(root);
        for (const url of ESCAPES) expect(at(url, written), `${written} ${url}`).toBeNull();
      }
      // At the very top there is no way out, and nothing above.
      const top = p.parse(root).root;
      expect(at('/models/a.glb', top)).toBe(p.join(top, 'models', 'a.glb'));
      expect(at('/', top)).toBe(top);
    });

    it('refuses what Windows would read as another file, on every system', () => {
      const odd = [
        '/..\\secret', '/..%5csecret', '/..%5Csecret', '/models\\a.glb', '/models\\..\\..\\secret', '/%5c%5cserver%5cshare%5cx', '/\\\\server\\share\\x', '/\\', // a backslash
        '/C:/Windows/win.ini', '/c:', '/C:secret', '/C%3A/Windows/win.ini', 'C:/Windows/win.ini', '/index.html::$DATA', '/index.html:Zone.Identifier', '/models/a.glb:x', // a colon
        '/con', '/CON', '/nul', '/NUL.txt', '/aux.glb', '/prn.tar.gz', '/COM1', '/com9.js', '/lpt1', '/LPT\u00b2', '/models/Nul', '/models/con/a.glb', '/nul .txt', '/conin$', '/CONOUT$', // a device
        '/nul.%0a', '/nul.txt%0a', '/con.x%0d', '/com1.%E2%80%A8x', '/aux.%E2%80%A9', '/NUL.%0A.glb', '/nul%20.%0a', '/models/prn.%0d%0a/a.glb', '/lpt1.a%0ab', // a device with a line break in its extension
        '/index.html.', '/index.html%20', '/index.html. .', '/models./a.glb', '/models%20/a.glb', '/...', '/.. ', '/..%20/secret', '/. /x', '/%20', '/a/ /b', // a dot or a space at the end
      ];
      for (const url of odd) expect(at(url), url).toBeNull();
      // Names that only look like those.
      for (const name of ['console.js', 'nullable.css', 'com.json', 'com10.txt', 'aux-Ab3_x9Zq.js', 'a.b.glb', '.well-known', 'a b.txt', 'connect', 'lpt', '..a', '.a.', 'nul-1.txt', 'con_.js', 'nul x.txt']) {
        expect(at(`/${encodeURIComponent(name)}`), name).toBe(name === '.a.' ? null : p.join(root, name));
      }
    });
  });

  it('under the path rules of Windows: other drives and network shares stay out, and the root may be a share or in the other letter case', () => {
    const win = (url: string, root = 'C:\\srv\\dist'): string | null => resolveStatic(root, url, path.win32);
    // A share named with forward slashes is a folder of that name inside the root, not the share.
    expect(win('//server/share/x')).toBe('C:\\srv\\dist\\server\\share\\x');
    expect(win('/D/secret')).toBe('C:\\srv\\dist\\D\\secret');
    for (const root of ['c:\\srv\\dist', 'C:\\SRV\\Dist', 'c:/Srv/DIST/']) {
      const base = path.win32.resolve(root);
      expect(win('/models/a.glb', root), root).toBe(`${base}\\models\\a.glb`);
      for (const url of ESCAPES) expect(win(url, root), `${root} ${url}`).toBeNull();
    }
    // Windows would find the root under another letter case too. The server never asks for it that way, so it is refused, not served.
    expect(win('/../DIST/models/a.glb')).toBeNull();
    for (const root of ['\\\\server\\share\\dist', '//server/share/dist/', '\\\\?\\C:\\srv\\dist']) {
      const base = path.win32.resolve(root);
      expect(win('/models/a.glb', root), root).toBe(`${base}\\models\\a.glb`);
      for (const url of ['/../secret', '/../../other/x', '/%2e%2e/dist-old/x']) expect(win(url, root), `${root} ${url}`).toBeNull();
    }
  });

  it('under the path rules of the system that runs the test: the same, with a root as that system writes it', () => {
    const root = path.resolve('/srv/dist'); // on Windows, C:\srv\dist on the drive of the working folder
    expect(resolveStatic(root, '/models/a.glb')).toBe(path.join(root, 'models', 'a.glb'));
    expect(resolveStatic(root + path.sep, '/models/a.glb')).toBe(path.join(root, 'models', 'a.glb'));
    for (const url of [...ESCAPES, '/..\\secret', '/C:/x', '/nul', '/index.html.']) expect(resolveStatic(root, url), url).toBeNull();
  });

  it('marks only hashed bundles immutable', () => {
    expect(cacheControl('/assets/index-Ab3_x9Zq.js')).toContain('immutable');
    expect(cacheControl('/models/tower.glb')).toBe('no-cache');
  });
});

it('mergeConfig overlays deeply and ignores wrong types', () => {
  expect(mergeConfig({ a: { b: 1, c: 'x' }, d: 2 }, { a: { b: 5, c: 7 }, d: 'no' })).toEqual({ a: { b: 5, c: 'x' }, d: 2 });
});
