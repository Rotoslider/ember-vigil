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

describe('a changed number', () => {
  it('is noticed', async () => {
    const text = readFileSync(path.join(root, 'README.md'), 'utf8').replace(/(<!-- table:difficulty -->[\s\S]*?×)0\.75/, '$10.76');
    expect((await refresh(text)).stale).toEqual(['difficulty']);
  });
});
