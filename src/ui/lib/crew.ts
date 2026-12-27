/** The player's own crew in the menus: the choice of who holds the seats, and one line that says what a battle will be. */
import { crewNames, hasCrew } from '../../core/crew';
import type { CrewMode } from '../../core/types';

export const CREW_CHOICES: readonly { value: CrewMode; label: string }[] = [
  { value: 'cast', label: 'The original cast' },
  { value: 'crew', label: 'My crew, I play' },
  { value: 'watch', label: 'My crew plays, I watch' },
];

const list = (names: string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** What the launch says about the battle to come, outside the campaign. Null without a crew: there is nothing to choose. */
export function crewNote(mode: CrewMode): string | null {
  if (!hasCrew()) return null;
  if (mode === 'cast') return 'The original cast holds the seats.';
  return mode === 'watch' ? `${list(crewNames())} play this battle. You watch.` : `${list(crewNames())} are with you.`;
}
