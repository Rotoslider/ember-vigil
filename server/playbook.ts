/**
 * Before a battle with a crew of the player's own, each member's own playbook for the game can be read from an address of the
 * player's: `"playbook": { "read": true, "url": "http://host:3000/api/game/playbook", "where": "..." }` in the crew file
 * (docs/CREW.md). Off unless the file says so. One GET a member, `<url>?choom=<her name>` (the parameter is named after the
 * kind of home service the game already knows as `choom`), answered with `{ "text": "..." }`. The text is hers, written at
 * home with whatever she has there; the game only reads it, cleans it like any text from outside (src/ai/lessons.ts) and keeps
 * it for the battle at hand. Nothing here can fail the game: an address that does not answer is a line in the server's log, and
 * the battle goes on with what the crew has learned in the game itself.
 */
import { SEATS, type Seat, type SeatedCrew } from '../src/core/crew';
import { PLAYBOOK_MAX, cleanPlaybook } from '../src/ai/lessons';
import { readSome } from './http';

const TIMEOUT_MS = 3000;
/** What an answer may weigh: a playbook is a page, not a library. */
const MAX_BYTES = 64 * 1024;

/**
 * Who is known to keep a playbook, by name in lower case, as of the last time each was asked. A member who keeps one is not
 * told again that she may (server/notes.ts).
 */
const keeps = new Set<string>();
export const keepsPlaybook = (name: string): boolean => keeps.has(name.trim().toLowerCase());

/**
 * Whose playbook was longer than what is read, as of the last time each was asked: how long it was (0: the home did not say)
 * and how much of it was read. Her next note tells her, every time it is over (server/notes.ts).
 */
const tooLong = new Map<string, { length: number; read: number }>();
export const playbookTooLong = (name: string): { length: number; read: number } | undefined => tooLong.get(name.trim().toLowerCase());

export interface PlaybooksRead {
  /** The crew file does not switch the playbooks on. */
  off?: true;
  /** By seat; a member who keeps none is not in it. */
  playbooks: Partial<Record<Seat, string>>;
}

export async function readPlaybooks(crew: SeatedCrew | undefined, send: typeof fetch = fetch): Promise<PlaybooksRead> {
  const url = crew?.playbook?.url;
  if (!crew || !url) return { off: true, playbooks: {} };
  const out: PlaybooksRead = { playbooks: {} };
  await Promise.all(SEATS.map(async (seat) => {
    const member = crew.crew[seat];
    if (!member) return;
    try {
      const res = await send(`${url}${url.includes('?') ? '&' : '?'}choom=${encodeURIComponent(member.name)}`, { method: 'GET', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
      if (!res.ok) { await res.body?.cancel(); throw new Error(`it answered ${res.status}`); }
      const { data, cut } = await readSome(res, MAX_BYTES);
      if (cut) throw new Error('the answer is too long');
      const body = JSON.parse(data.toString('utf8')) as { text?: unknown; cut?: unknown; length?: unknown } | null;
      const text = cleanPlaybook(body?.text);
      const who = member.name.toLowerCase();
      if (text) { out.playbooks[seat] = text; keeps.add(who); } else keeps.delete(who);
      // Longer than what is read: the home says so (`cut`, with the real `length`), or it sent more than the game takes.
      const sent = typeof body?.text === 'string' ? body.text.length : 0;
      const length = typeof body?.length === 'number' && Number.isFinite(body.length) && body.length > PLAYBOOK_MAX ? Math.round(body.length) : sent > PLAYBOOK_MAX ? sent : 0;
      if (text && (body?.cut === true || length > 0)) tooLong.set(who, { length, read: PLAYBOOK_MAX });
      else tooLong.delete(who);
    } catch (e) {
      console.warn(`[crew] the playbook for the seat ${seat} was not read: ${e instanceof Error ? e.message.slice(0, 120) : 'no answer'}`);
    }
  }));
  return out;
}
