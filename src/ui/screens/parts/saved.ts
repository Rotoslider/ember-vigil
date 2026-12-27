/** What the menus say of a battle that was saved and left (SavedBattle.tsx). */
import type { SavedBattleInfo } from '../../../core/ui';

const KIND: Record<SavedBattleInfo['mode'], string> = { campaign: 'Campaign', skirmish: 'Skirmish', expansion: 'Expansion' };
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "today, 11:54", "yesterday, 21:05", "25 December, 09:16". */
export function whenSaved(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return '';
  const day = (d: Date): number => Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000);
  const days = day(now) - day(at);
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  if (days === 0) return `today, ${time}`;
  if (days === 1) return `yesterday, ${time}`;
  return `${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })}, ${time}`;
}

/** What is said of it in one line: the kind, the difficulty, the wave, the Embers, how long it has run and when it was saved. */
export function savedFacts(b: SavedBattleInfo, now = new Date()): string {
  const wave = b.wave <= 0 ? 'before the first wave' : b.waves > 0 ? `wave ${b.wave} of ${b.waves}` : `wave ${b.wave}, endless`;
  const when = whenSaved(b.savedAt, now);
  return [
    KIND[b.mode], cap(b.difficulty), wave, `${b.embersKept} of ${b.embersTotal} Embers`,
    `${Math.max(1, Math.round(b.timeSec / 60))} min in`, when && `saved ${when}`,
  ].filter(Boolean).join(' · ');
}
