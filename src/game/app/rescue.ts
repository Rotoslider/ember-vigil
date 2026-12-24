/**
 * A battle that outlives the page. When the graphics driver drops the context, everything on the GPU is gone and only a
 * reload brings it back; the battle itself is plain data, so it waits in sessionStorage for the reloaded page.
 */
import type { DebriefData } from '../../core/ui';
import type { SimSnapshot } from '../../sim';
import type { MissionLaunch } from '../types';

const KEY = 'ember-vigil-battle';
/** Older ones belong to an evening that is over. */
const MAX_AGE_MS = 30 * 60_000;

export interface RescuedBattle { launch: MissionLaunch; snap: SimSnapshot; chorusLog: DebriefData['chorusLog'] }

/** Returns whether the battle is safe. */
export function keepBattle(b: RescuedBattle): boolean {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), ...b }));
    return true;
  } catch (e) {
    console.warn('[app] the battle could not be kept', e);
    return false;
  }
}

/** The battle waiting for this page, once: whatever happens to it next, it is not offered again. */
export function takeBattle(): RescuedBattle | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (!raw) return null;
    const b = JSON.parse(raw) as { at: number } & RescuedBattle;
    return Date.now() - b.at < MAX_AGE_MS && b.snap?.version === 1 && b.launch?.mission?.map ? { launch: b.launch, snap: b.snap, chorusLog: b.chorusLog ?? [] } : null;
  } catch {
    return null;
  }
}
