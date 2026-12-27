/**
 * After a battle with a crew of the player's own, each member's note of it (src/game/comms/notes.ts) can be passed on to
 * an address of the player's: `"notes": { "send": true, "url": "http://host:3000/api/game/note" }` in the crew file
 * (docs/CREW.md). Off unless the file says so. One POST a member, `{ "choom": "<her name>", "text": "<the note>" }`,
 * the field being named after the kind of home service the game already knows as `choom`. Nothing here can fail the game: an address that does not answer is
 * a line in the server's log and nothing for the player.
 */
import { SEATS, type SeatedCrew } from '../src/core/crew';
import { PLAYBOOK_MAX } from '../src/ai/lessons';
import { keepsPlaybook, playbookTooLong } from './playbook';

const TIMEOUT_MS = 5000;
const MAX_TEXT = 1500;

/** The last line of a note when the crew file has the members' own playbooks read before a battle (server/playbook.ts). */
export const playbookLine = (where: string): string =>
  `If you want to bring something of your own to the next battle, you may keep a playbook for this game, in your own words: ${where.replace(/[.\s]+$/, '')}. `
  + `Only the first ${count(PLAYBOOK_MAX)} characters are read; whatever comes after them is lost. Check the length before you save it, and shorten it first if it is over. `
  + 'Put that rule in the first line of the playbook itself, so that it is in front of you every time you write there. '
  + 'The game reads it before a battle and gives it back to you there; nothing has to be written.';

/** What her note says when her playbook was longer than what is read: every time, with the numbers where the home gave them. */
export const tooLongLine = (over: { length: number; read: number }): string =>
  `Your playbook was ${over.length > 0 ? `${count(over.length)} characters` : `longer than ${count(over.read)} characters`}; only the first ${count(over.read)} were read. Shorten it before the next battle.`;

const count = (n: number): string => n.toLocaleString('en-US');

/** Members who have been told of the playbook since the server started. */
const told = new Set<string>();
/** For tests: as after a start of the server. */
export const forgetTold = (): void => told.clear();

export interface NotesLeft {
  /** The crew file does not switch the notes on. */
  off?: true;
  sent: number;
  failed: number;
}

export async function leaveNotes(crew: SeatedCrew | undefined, notes: unknown, send: typeof fetch = fetch): Promise<NotesLeft> {
  const url = crew?.notes?.url;
  if (!crew || !url) return { off: true, sent: 0, failed: 0 };
  const given = typeof notes === 'object' && notes !== null ? (notes as Record<string, unknown>) : {};
  const out: NotesLeft = { sent: 0, failed: 0 };
  await Promise.all(SEATS.map(async (seat) => {
    const member = crew.crew[seat];
    const note = typeof given[seat] === 'string' ? (given[seat] as string).trim().slice(0, MAX_TEXT) : '';
    if (!member || !note) return;
    // Where the file has the playbooks read as well, the note ends by telling her that she may keep one, and where: once in a
    // run of the server, and not at all to a member who keeps one already. The note is shortened to make room for it, since
    // whoever takes the note may cut it at the same length. Nothing has to be written.
    const line = crew.playbook?.where && !keepsPlaybook(member.name) && !told.has(member.name) ? playbookLine(crew.playbook.where) : '';
    // And when the one she keeps was longer than what is read, the note says so: every time, since it is lost every time.
    const over = crew.playbook ? playbookTooLong(member.name) : undefined;
    const tail = [over ? tooLongLine(over) : '', line].filter(Boolean).join('\n');
    const text = tail ? `${note.slice(0, Math.max(0, MAX_TEXT - tail.length - 1)).trimEnd()}\n${tail}` : note;
    try {
      const res = await send(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ choom: member.name, text }), signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'error' });
      await res.body?.cancel();
      if (!res.ok) throw new Error(`it answered ${res.status}`);
      out.sent++;
      if (line) told.add(member.name);
    } catch (e) {
      out.failed++;
      console.warn(`[crew] the note for the seat ${seat} was not taken: ${e instanceof Error ? e.message.slice(0, 120) : 'no answer'}`);
    }
  }));
  return out;
}
