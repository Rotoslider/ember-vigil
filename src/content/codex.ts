/**
 * Codex: every tower, every enemy, and the lore. Ids ('tower.sentry', 'enemy.skitter', 'lore.the_vigil')
 * are the strings held in Profile.codex and granted by MissionDef.unlocks.codex.
 */
import { ENEMY_KINDS, TOWER_KINDS } from '../core/types';
import { ENEMY_ENTRIES } from './codex/enemies';
import { LORE_ENTRIES } from './codex/lore';
import { TOWER_ENTRIES } from './codex/towers';
import type { CodexCategory, CodexEntry } from './types';

export const CODEX: readonly CodexEntry[] = [
  ...TOWER_KINDS.map((tower): CodexEntry => ({
    id: `tower.${tower}`, category: 'tower', author: 'ROOK', ...TOWER_ENTRIES[tower], tower,
  })),
  ...ENEMY_KINDS.map((enemy): CodexEntry => ({ id: `enemy.${enemy}`, category: 'enemy', ...ENEMY_ENTRIES[enemy], enemy })),
  ...Object.entries(LORE_ENTRIES).map(([key, e]): CodexEntry => ({ id: `lore.${key}`, category: 'lore', ...e })),
];

export const CODEX_BY_ID: Readonly<Record<string, CodexEntry>> = Object.fromEntries(CODEX.map((e) => [e.id, e]));

export function codexEntry(id: string): CodexEntry | undefined {
  return CODEX_BY_ID[id];
}

/** Entries the player has unlocked, in codex order. */
export function unlockedCodex(ids: Iterable<string>, category?: CodexCategory): CodexEntry[] {
  const have = new Set(ids);
  return CODEX.filter((e) => have.has(e.id) && (!category || e.category === category));
}
