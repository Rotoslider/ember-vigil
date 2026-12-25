import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FILES, refresh } from './readme';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe.each(FILES)('%s', (name) => {
  const text = readFileSync(path.join(root, name), 'utf8');
  it('has the numbers of the game (otherwise: npm run readme)', async () => {
    expect((await refresh(text)).stale).toEqual([]);
  });
  it('links to pictures and pages that exist', () => {
    const links = [...text.matchAll(/\]\(([^)#\s]+)[^)]*\)|src="([^"]+)"/g)].map((m) => m[1] ?? m[2]).filter((l) => !/^https?:/.test(l));
    expect(links.filter((l) => !existsSync(path.join(root, path.dirname(name), l)))).toEqual([]);
  });
});

describe('a changed number', () => {
  it('is noticed', async () => {
    const text = readFileSync(path.join(root, 'README.md'), 'utf8').replace(/(<!-- table:difficulty -->[\s\S]*?×)0\.75/, '$10.76');
    expect((await refresh(text)).stale).toEqual(['difficulty']);
  });
});
