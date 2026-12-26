import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FILES, refresh } from './readme';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Is there such a file, spelled exactly like this? GitHub tells "Hero.jpg" from "hero.jpg"; Windows and macOS do not, so `existsSync`
 * alone would let a link pass there that is broken on the page.
 */
function existsAsSpelled(from: string, link: string): boolean {
  let at = from;
  for (const part of decodeURIComponent(link).split('/')) {
    if (part === '' || part === '.') continue;
    if (part !== '..' && !(existsSync(at) && readdirSync(at).includes(part))) return false;
    at = path.join(at, part);
  }
  return existsSync(at);
}

describe.each(FILES)('%s', (name) => {
  const text = readFileSync(path.join(root, name), 'utf8');
  it('has the numbers of the game (otherwise: npm run readme)', async () => {
    expect((await refresh(text)).stale).toEqual([]);
  });
  it('links to pictures and pages that exist', () => {
    const links = [...text.matchAll(/\]\(([^)#\s]+)[^)]*\)|src="([^"]+)"/g)].map((m) => m[1] ?? m[2]).filter((l) => !/^https?:/.test(l));
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((l) => !existsAsSpelled(path.join(root, path.dirname(name)), l))).toEqual([]);
  });
});

describe('a link in another letter case', () => {
  it('is noticed on every system', () => {
    expect(existsAsSpelled(root, 'docs/media/hero.jpg')).toBe(true);
    expect(existsAsSpelled(path.join(root, 'docs'), '../docs/./media/hero.jpg')).toBe(true);
    for (const link of ['docs/media/Hero.jpg', 'docs/Media/hero.jpg', 'Docs/media/hero.jpg', 'docs/media/hero.JPG', 'docs/media/no-such.jpg']) expect(existsAsSpelled(root, link), link).toBe(false);
  });
});

describe('command lines in the documents', () => {
  /** The pages a player or a developer on Windows is sent to. The notes of single modules and of the Linux tools are not held to this. */
  const pages = ['README.md', 'server/README.md', ...readdirSync(path.join(root, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];
  const lines = pages.flatMap((page) => readFileSync(path.join(root, page), 'utf8').split(/\r?\n/).map((line, i) => ({ at: `${page}:${i + 1}`, line })));
  const noted = lines.filter(({ line }) => /^(npm|npx|node)\s/.test(line) && /\s#\s/.test(line));
  /** What the Command Prompt or the tool would act on if the note came along as words: an option, a pipe, a second command, a redirection, a variable. */
  const harm = (line: string): string | null => /(^|[\s(])--?[A-Za-z][\w-]*|[|&<>^%]/.exec(line.slice(line.search(/\s#\s/)))?.[0].trim() ?? null;

  it('have notes that the Command Prompt can pass on as words without the line doing something else', () => {
    expect(noted.length).toBeGreaterThan(15);
    expect(noted.map(({ at, line }) => ({ at, harm: harm(line) })).filter((n) => n.harm !== null)).toEqual([]);
  });

  it('and the rule sees what it is there for', () => {
    expect(harm('npm run e2e -- --only by-hand,vesta        # some journeys; --list names them')).toBe('--list');
    expect(harm('npm run voices -- --only rook       # a speaker, a mission (c2m1), or barks | taunts | advisor')).toBe('|');
    expect(harm('npm run voices -- --audition --voices a,b   # after the current voice (--only vesta: one character)')).toBe('(--only');
    expect(harm('node tools/shot.mjs "/dev/viewer.html?model=x&yaw=35" out.png   # in-engine (&rig=1 shows pivots)')).toBe('&');
    expect(harm('npx vitest run src/sim   # 50 tests (add -t bench to see one)')).toBe('-t');
    for (const fine of ['npm start 8900          # on another port than 8787', 'npm run e2e -- --clone                     # as in a fresh clone', 'npx vitest run server   # tests, against fake services', 'npm run voices -- --retake 6        # also try up to 6 other readings of each imperfect line; a re-take is kept']) expect(harm(fine), fine).toBeNull();
  });
});

describe('a changed number', () => {
  it('is noticed', async () => {
    const text = readFileSync(path.join(root, 'README.md'), 'utf8').replace(/(<!-- table:difficulty -->[\s\S]*?×)0\.75/, '$10.76');
    expect((await refresh(text)).stale).toEqual(['difficulty']);
  });
});
