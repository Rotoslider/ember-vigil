/** Navigation memory: which screen was showing before the current one (maintained by the router). */
import { signal } from '@preact/signals';
import type { Screen } from '../../core/ui';

export const previousScreen = signal<Screen | null>(null);

/** Where "back" should lead from a screen that is reachable from both the title and a running mission. */
export const backTarget = (): Screen => (previousScreen.peek() === 'mission' ? 'mission' : 'title');
