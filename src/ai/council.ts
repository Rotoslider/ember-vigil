/**
 * The crew plays. Three seats decide what the Hearth does next, one after the other, while the battle stands still: the
 * surveyor says where the gap is, the engineer proposes orders, the lead decides. What the lead sends is checked against the
 * field like any order (`checkCommands`) and carried out by the game (src/game/comms/council.ts). At an alarm the lead
 * decides alone.
 *
 * Between waves the council may sell as well as build (`MAX_SALES`): a lesson such as "sell something if flux cannot cover the
 * rest" is worth nothing to a crew that cannot act on it.
 *
 * Nothing here throws. `decide()` gives null when nobody answered with anything usable; the game then lets the station's own
 * routines (the bot) play that stretch, so a battle always goes on.
 */
import { modelReady, type AdvisorCommand, type AiClient } from '../core/ai';
import type { DialogueLine, EnemyKind } from '../core/types';
import { ENEMIES, TOWERS } from '../data';
import { COUNTERS } from './advisor';
import { digestText, gateName, weakLane, type GameDigest } from './digest';
import { MAX_COMMANDS, checkCommands } from './orders';
import { CUE_GUIDE, WORLD_PRIMER, persona, personaPrompt, speechRules } from './personas';
import { isObject, toLine } from './text';

/** `build`: between waves. The others are alarms in a wave. */
export type CouncilMoment = 'build' | 'firstCoreTaken' | 'bossSpawn' | 'lastCore';

export interface CouncilTurn {
  /** As they were said, in order. */
  lines: DialogueLine[];
  /** Checked against the field: what the game carries out. */
  commands: AdvisorCommand[];
  /** Why orders were dropped, in the game's words. */
  refused: string[];
  /** Whose orders these are: the lead's, or the engineer's where the lead sent nothing that can be used. */
  by: 'vesta' | 'rook' | null;
}

export interface CouncilOptions {
  /** Deadline of one call. Default 12 s: the battle is waiting, but not for ever. */
  timeoutMs?: number;
}

export interface CouncilAsk {
  signal?: AbortSignal;
  /** Each line as soon as it is known, so that it can be heard while the next one is being thought of. */
  onLine?: (line: DialogueLine) => void;
  /** What the report cannot show and the council should know: what became of its last orders. */
  notes?: string;
}

const WORDS = 34;
/** What the council may order between waves. Speed and the camera are the watcher's. */
const ALLOWED = new Set(['build', 'upgrade', 'sell', 'ability', 'nextWave']);
/** At an alarm nothing is sold: a sale cannot be taken back, and it is no answer to what is happening this second. */
const ALLOWED_AT_ALARM = new Set(['build', 'upgrade', 'ability', 'nextWave']);
/**
 * Sales in one round of orders. A model sells readily, so the crew sells the way a player does: a tower or two, each named by
 * its id, and only beside a build or an upgrade of the same orders that the sale helps to pay for. A sale on its own is not
 * carried out.
 */
export const MAX_SALES = 2;
/** The words that stand in for the Warden's when the orders are checked: they are the council's own, checked against the field. */
const AS_ORDERED = 'Carry out the orders of the council.';

const ALARM: Record<Exclude<CouncilMoment, 'build'>, string> = {
  firstCoreTaken: 'The first core has just been taken from the Hearth and is being carried off.',
  bossSpawn: 'A boss has just come onto the field.',
  lastCore: 'Only one core is left. If it goes, the Hearth is lost.',
};

const table = (): string => `${WORLD_PRIMER}

${personaPrompt('vesta', 'rook', 'atlas')}

Tonight these three hold the Hearth themselves: ${persona('vesta').name} leads and decides, ${persona('rook').name} builds, ${persona('atlas').name} reads the ground. The Warden watches and does not play. They talk to each other, briefly, as people who work together; they do not address the Warden.`;

/** The orders a seat may give: with the sale between waves, without it at an alarm. */
const orderRules = (selling: boolean): string => `Orders are a JSON list of at most ${MAX_COMMANDS} (the station takes no more at a time, so put first what matters most), each one of:
{"cmd":"build","tower":"<kind>","near":"north gate" | "gate A" | "hearth" | "<tower kind>"}   one per tower
{"cmd":"upgrade","which":"id","id":12}   a tower from the list, by its id, where the list gives an upgrade price
${selling ? `{"cmd":"sell","which":"id","id":12}   sell a tower from the list, by its id; it cannot be taken back, and it returns only part of what the tower cost
` : ''}{"cmd":"ability","ability":"orbital_lance" | "overclock" | "recall_pulse"}   only one the report calls READY
{"cmd":"nextWave"}   call the next wave in now; only when nothing is left to build and waiting gains nothing
Build only kinds listed under "Can build", never one marked TOO EXPENSIVE NOW, and place them at a gate or the Hearth as the report names them. All orders together must cost no more than the flux we have. Flux that stays in the box defends nothing: if a useful tower or upgrade can be paid for, order it. With nothing useful to order, send [].
Order only what the line "We can pay for now" lists, and remember that each order is paid from the same box.${selling ? `
A sale is the one way to more: the line "A sale returns" says what each tower would bring, and that is added to the box for the same orders. Sell only to pay for a build or an upgrade in the same orders, at most ${MAX_SALES} towers at a time; a sale on its own is not carried out.` : ''}
Do no arithmetic in what you say. Never mention ids or JSON in what you say. Never speak to yourself or of yourself by name.`;

const SPOKEN = (who: 'vesta' | 'rook'): string => `${speechRules(who)}
Reply with one JSON object: {"cue": "one to three words", "text": "what you say to the others", "commands": []}`;

/** What the report alone does not say: where they got furthest, what answers what is coming, and (between waves) what a sale brings. */
function facts(d: GameDigest, selling: boolean): string {
  const out: string[] = [];
  const lane = weakLane(d);
  if (lane) out.push(`They got furthest from ${gateName(d, lane.id)}.`);
  const coming = [...new Set([...d.preview.map((e) => e.kind), ...(Object.keys(d.enemies) as EnemyKind[]).filter((k) => (d.enemies[k] ?? 0) > 0)])].slice(0, 5);
  if (coming.length) out.push(`What answers them: ${coming.map((k) => `${ENEMIES[k].name}: ${COUNTERS[k].tip}`).join('. ')}.`);
  // A model reads "upgrade 260" and "Flux: 221" and orders the upgrade all the same: say outright what the box can pay for.
  const builds = d.allowedTowers.filter((t) => t.cost <= d.flux).map((t) => `build ${t.kind} (${t.cost})`);
  const upgrades = d.towers.filter((t) => !t.busy && t.upgradeCost != null && t.upgradeCost <= d.flux).slice(0, 12).map((t) => `upgrade id ${t.id}, the ${TOWERS[t.kind].name} (${t.upgradeCost})`);
  out.push(`We can pay for now, with ${Math.floor(d.flux)} flux in the box: ${[...builds, ...upgrades].join('; ') || 'nothing'}.`);
  if (selling && d.towers.length) {
    // Every tower that can be sold, by its id as the list above has it: which of them to sell, if any, is the crew's to judge.
    const sales = d.towers.filter((t) => !t.busy && (t.sellValue ?? 0) > 0).slice(0, 40).map((t) => `${t.id}: ${Math.floor(t.sellValue ?? 0)}`);
    out.push(sales.length ? `A sale returns, by id: ${sales.join(', ')}.` : 'Nothing can be sold here.');
  }
  return out.join('\n');
}

type Say = (line: DialogueLine | null | undefined, lines: DialogueLine[]) => void;

export class Council {
  private readonly timeoutMs: number;

  constructor(private readonly client: AiClient, opts: CouncilOptions = {}) {
    this.timeoutMs = opts.timeoutMs ?? 12_000;
  }

  /** One round. Null: no model, or nothing usable came back from anyone who gives orders. */
  async decide(moment: CouncilMoment, d: GameDigest, { signal, onLine, notes }: CouncilAsk = {}): Promise<CouncilTurn | null> {
    try {
      if (!modelReady(await this.client.status(), 'advisor')) return null;
      const report = `REPORT\n${digestText(d)}\n${facts(d, moment === 'build')}${notes ? `\n${notes}` : ''}`.trim();
      const say = (line: DialogueLine | null | undefined, lines: DialogueLine[]): void => {
        if (!line) return;
        lines.push(line);
        onLine?.(line);
      };
      return moment === 'build' ? await this.build(d, report, say, signal) : await this.alarm(moment, d, report, say, signal);
    } catch {
      return null;
    }
  }

  private async build(d: GameDigest, report: string, say: Say, signal?: AbortSignal): Promise<CouncilTurn | null> {
    const lines: DialogueLine[] = [];
    const names = { lead: persona('vesta').name, engineer: persona('rook').name, surveyor: persona('atlas').name };

    const seen = await this.client.chat({
      messages: [
        { role: 'system', content: `${table()}\n\nYou are ${names.surveyor}. Say where the defence is thinnest before the next wave and what the ground offers there: one or two sentences, at most 30 words. Name places as the report does (a gate, the Hearth). Give no orders: those are for ${names.engineer} and ${names.lead}.\n${speechRules('atlas')}\n${CUE_GUIDE}\nReply with the line only, on one line, starting with the cue in square brackets.` },
        { role: 'user', content: report },
      ],
      maxTokens: 140, temperature: 0.7, timeoutMs: this.timeoutMs, tag: 'council', as: 'atlas', signal,
    });
    const survey = seen && toLine(seen.text, 'atlas', WORDS);
    say(survey, lines);
    const heard = survey ? `\n${names.surveyor}: ${survey.text}` : '';

    const proposal = await this.orders('rook', d, [
      { role: 'system', content: `${table()}\n\nYou are ${names.engineer}. Propose what to build or upgrade before the next wave, for what is coming and where we are thin. Say it to the others in at most 30 words, then give the orders.\n${orderRules(true)}\n${SPOKEN('rook')}` },
      { role: 'user', content: `${report}${heard}` },
    ], true, signal);
    say(proposal?.line, lines);
    const offered = proposal
      ? `\n${names.engineer}: ${proposal.line?.text ?? ''}\n${names.engineer}'s orders: ${JSON.stringify(proposal.commands)}${proposal.refused.length ? `\nOf these the station cannot do: ${proposal.refused.join('; ')}.` : ''}`
      : `\n${names.engineer} has not answered. The orders are yours to write.`;

    const decision = await this.orders('vesta', d, [
      { role: 'system', content: `${table()}\n\nYou are ${names.lead}. You have heard the others. Decide: keep ${names.engineer}'s orders, cut them or change them. The orders you send are what is done, so send the whole list, not only your changes. Say your decision to them in at most 30 words.\n${orderRules(true)}\n${SPOKEN('vesta')}` },
      { role: 'user', content: `${report}${heard}${offered}` },
    ], true, signal);
    say(decision?.line, lines);

    // The lead's word stands. Where the lead sent nothing that can be used, or only orders that cannot be carried out (which is
    // a slip, not a decision to hold), the engineer's proposal is carried out.
    const slipped = !!decision && !decision.commands.length && decision.refused.length > 0 && !!proposal?.commands.length;
    const final = decision && !slipped ? decision : proposal;
    if (!final) return null;
    return { lines, commands: final.commands, refused: slipped ? [...decision.refused, `so ${names.engineer}'s proposal is carried out instead`] : final.refused, by: final === decision ? 'vesta' : 'rook' };
  }

  private async alarm(moment: Exclude<CouncilMoment, 'build'>, d: GameDigest, report: string, say: Say, signal?: AbortSignal): Promise<CouncilTurn | null> {
    const lead = persona('vesta').name;
    const decision = await this.orders('vesta', d, [
      { role: 'system', content: `${table()}\n\nYou are ${lead}. ALARM: ${ALARM[moment]} Decide at once what to do about it and say it in at most 20 words. An ability that is READY acts now; a tower takes time to build.\n${orderRules(false)}\n${SPOKEN('vesta')}` },
      { role: 'user', content: report },
    ], false, signal);
    const lines: DialogueLine[] = [];
    say(decision?.line, lines);
    return decision ? { lines, commands: decision.commands, refused: decision.refused, by: 'vesta' } : null;
  }

  /** One seat that gives orders. Null: no answer that is a JSON object. `selling`: between waves, where the crew may sell. */
  private async orders(who: 'vesta' | 'rook', d: GameDigest, messages: { role: 'system' | 'user'; content: string }[], selling: boolean, signal?: AbortSignal): Promise<{ line: DialogueLine | null; commands: AdvisorCommand[]; refused: string[] } | null> {
    // Each seat is answered by its own model where the player gave it one (AI services): the lead's and the engineer's is the adviser's.
    const res = await this.client.chat({ messages, json: true, maxTokens: 420, temperature: 0.5, timeoutMs: this.timeoutMs, tag: 'council', as: 'advisor', signal });
    if (!isObject(res?.json)) return null;
    const sent = Array.isArray(res.json.commands) ? res.json.commands : [];
    const allowed = selling ? ALLOWED : ALLOWED_AT_ALARM;
    const refused: string[] = [];
    const raw: Record<string, unknown>[] = [];
    const sales = new Set<number>();
    let notTheirs = 0;
    for (const c of sent) {
      if (!isObject(c) || !allowed.has(String(c.cmd ?? ''))) { notTheirs++; continue; }
      if (c.cmd !== 'sell') { raw.push(c); continue; }
      // One tower, named by its id: "the Sentries" and "everything" are not sold on a model's word.
      const id = typeof c.id === 'number' && Number.isFinite(c.id) && (c.which === undefined || c.which === 'id') ? c.id : undefined;
      const tower = id === undefined ? undefined : d.towers.find((t) => t.id === id);
      if (id === undefined) refused.push('a sale needs the id of one tower');
      else if (tower && !((tower.sellValue ?? 0) > 0)) refused.push(`the ${TOWERS[tower.kind].name} cannot be sold here`);
      else if (sales.has(id)) continue;
      else if (sales.size >= MAX_SALES) refused.push(`the council sells at most ${MAX_SALES} towers at a time`);
      else { sales.add(id); raw.push({ cmd: 'sell', which: 'id', id }); }
    }
    const checked = checkCommands(raw, d, AS_ORDERED, '', { own: true, sells: selling });
    // A sale that pays for nothing in the same orders only costs us the tower.
    const pays = checked.commands.some((c) => c.cmd === 'build' || c.cmd === 'upgrade');
    const lone = !pays && checked.commands.some((c) => c.cmd === 'sell');
    return {
      line: toLine(res.json.text, who, WORDS, res.json.cue),
      commands: lone ? checked.commands.filter((c) => c.cmd !== 'sell') : checked.commands,
      refused: [...new Set([
        ...checked.refused, ...refused,
        ...(lone ? ['the council sells only to pay for a build or an upgrade in the same orders'] : []),
        ...(notTheirs ? [selling ? 'the council leaves speed and the camera to whoever watches' : 'at an alarm the council does not sell, and it leaves speed and the camera to whoever watches'] : []),
      ])],
    };
  }
}
