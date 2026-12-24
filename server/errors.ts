/** What went wrong with a provider, as one sentence a player can act on, plus the provider's own words as a detail. */
import type { ServiceProblem } from '../src/core/ai';
import { errorText, HttpError, isTimeout, readSome } from './http';
import { visible } from './text';

/** What an error message needs to know about the service. */
export interface Upset {
  label: string;
  address: string;
  hasKey: boolean;
  status: number;
  online: boolean;
  /** The player cannot change the address: it is never the cause. */
  fixed?: boolean;
  scrub: (text: string) => string;
  /** What was asked for, to name it. */
  model?: string;
  voice?: string;
}

/** Words of a provider that have been through `providerSaid`. Only that function makes one, so no adapter can pass on raw text. */
export type Clean = string & { readonly __clean: true };

/** A provider's words for the detail: without the key, printable, short. Scrubbed before it is cut, so that no half of a key is left at the end. */
export function providerSaid(u: Pick<Upset, 'scrub'>, text: string): Clean {
  const MOST = 20_000;
  const clean = u.scrub(text.slice(0, MOST));
  // Where a very long text was cut there may be the beginning of a key.
  return visible(text.length > MOST ? clean.slice(0, -600) : clean).slice(0, 300) as Clean;
}

export class ServiceError extends HttpError {
  readonly code: ServiceProblem;
  /** The provider's own words, without the key. */
  readonly detail: Clean | undefined;
  /** Seconds the provider asked to wait. */
  readonly retryAfter: number | undefined;

  constructor(code: ServiceProblem, message: string, opts: { status: number; detail?: Clean; retryAfter?: number }) {
    super(opts.status, message);
    this.code = code;
    this.detail = opts.detail || undefined;
    this.retryAfter = opts.retryAfter;
  }

  static async from(res: Response, upset: Upset): Promise<ServiceError> {
    return explainAnswer(res.status, await errorBody(res), upset, res.headers.get('retry-after'));
  }
}

/** The beginning of an answer that is an error anyway; whatever goes wrong while reading it does not matter. */
export const errorBody = (res: Response): Promise<string> => readSome(res, 64 * 1024).then((r) => r.data.toString('utf8'), () => '');

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The codes and the message out of the many shapes providers use for an error. */
export function readError(body: string): { codes: string; message: string } {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return { codes: '', message: /^\s*</.test(body) ? '' : body.trim() }; // a web page says nothing useful
  }
  const codes: string[] = [];
  const messages: string[] = [];
  const visit = (v: unknown, depth: number): void => {
    if (typeof v === 'string') return void messages.push(v);
    if (depth > 4) return;
    if (Array.isArray(v)) return v.slice(0, 3).forEach((x) => visit(x, depth + 1));
    if (!isRecord(v)) return;
    for (const k of ['code', 'type', 'status', 'error_code', 'err_code', 'error_type', 'limit_source']) if (typeof v[k] === 'string' || typeof v[k] === 'number') codes.push(String(v[k]));
    for (const k of ['message', 'msg', 'err_msg']) if (typeof v[k] === 'string') messages.push(v[k]);
    for (const k of ['error', 'errors', 'detail', 'details', 'metadata']) if (k in v) visit(v[k], depth + 1);
  };
  visit(value, 0);
  return { codes: codes.join(' '), message: messages.join(' ').trim() || body.trim() };
}

const CREDIT = /credit_balance|quota_exceeded|insufficient_(?:quota|credits|balance)|spend_limit|usage_limit_exceeded|billing|payment_required|blocked_api_access|openrouter_(?:guardrail_budget|workspace_budget|key_limit|credits)/i;
const CREDIT_TEXT = /reached your specified|credit balance|insufficient (?:credit|balance|quota|funds)|out of credit|no credit/i;
const PLAN = /subscription_required|feature_not_available|voice_access_denied|insufficient_permissions|failed_precondition/i;
const KEY_TEXT = /\b(?:api[ _-]?key|(?:access|auth|bearer) token|credentials?)\b.{0,40}\b(?:invalid|incorrect|not valid|expired|missing|wrong|revoked)|\b(?:invalid|incorrect|missing|expired|wrong)\b.{0,20}\b(?:api[ _-]?key|(?:access|auth|bearer) token|credentials?)/i;
const MODEL = /model_not_found|unsupported_model|invalid_model|\b1500\b/i;
const NOT_THERE = String.raw`(?:not found|does ?n[o']t exist|not exist|unknown|is not installed|no such)`;
const MODEL_TEXT = new RegExp(String.raw`\bmodel\b.{0,80}${NOT_THERE}|${NOT_THERE}.{0,20}\bmodel\b|^model: `, 'i');
const VOICE = /voice_not_found|invalid_voice_id/i;
const VOICE_TEXT = new RegExp(String.raw`\bvoice\b.{0,80}${NOT_THERE}|${NOT_THERE}.{0,20}\bvoice\b`, 'i');
const TODAY = /quota_exceeded|daily_generation_limit/i;

interface Finding {
  code: ServiceProblem;
  /** Where the usual sentence for the code would send the player the wrong way. */
  say?: (u: Upset) => string;
}

/** Codes that mean something else than their status or their neighbours suggest. As documented by the provider in brackets. */
const SPECIAL: [where: 'codes' | 'message', what: RegExp, finding: Finding][] = [
  // [Anthropic] a key for the whole organization needs a workspace with every request
  ['message', /anthropic-workspace-id/i, { code: 'key', say: (u) => `This key of ${u.label} is for a whole organization, which the game cannot use. Make a new key and pick one workspace as its scope.` }],
  // [OpenRouter] 403 in both cases
  ['codes', /content_policy_violation|\brefusal\b/i, { code: 'refused' }],
  // [OpenRouter] 402 and 429: both pass by waiting
  ['codes', /openrouter_(?:in_flight_budget|guardrail_rate_limit)/i, { code: 'limit' }],
  // [Mistral] 429 or 503, although the account did nothing wrong
  ['codes', /\b(?:3505|3801)\b|backend_out_of_capacity/i, { code: 'busy', say: (u) => `Too many people are using this model at ${u.label} just now. Try again in a little while, or pick another model.` }],
  // [Mistral] what a free account gets
  ['codes', /\b2314\b|billing_no_api_budget/i, { code: 'plan', say: (u) => `${u.label} accepts the key, but the account may not use it yet: add credit there or take a paid plan.` }],
];

function diagnose(status: number, body: string, online: boolean): Finding {
  const error = readError(body);
  const { codes, message } = error;
  for (const [where, what, finding] of SPECIAL) if (what.test(error[where])) return finding;
  // [Google, ElevenLabs]
  if (status === 429 && TODAY.test(codes)) return { code: 'credit', say: (u) => `What ${u.label} allows this account for one day is used up. It starts again tomorrow, or with a larger plan.` };
  return { code: kindOf(status, codes, message, online) };
}

function kindOf(status: number, codes: string, message: string, online: boolean): ServiceProblem {
  if (status === 402 || CREDIT.test(codes) || CREDIT_TEXT.test(message)) return 'credit';
  if (PLAN.test(codes)) return 'plan';
  if (status === 401 || (status === 403 && !online) || (status < 500 && status !== 429 && KEY_TEXT.test(message))) return 'key';
  if (status === 403) return 'plan';
  if (status === 429) return 'limit';
  if (status < 500 && (VOICE.test(codes) || VOICE_TEXT.test(message))) return 'voice';
  if (status < 500 && (MODEL.test(codes) || MODEL_TEXT.test(message))) return 'model';
  if (status === 404 || status === 405 || status === 501) return 'address';
  return status >= 500 ? 'busy' : 'rejected';
}

/** What kind of trouble an HTTP answer means. The code in the body counts before the status: they disagree across providers. */
export const classify = (status: number, body: string, online = true): ServiceProblem => diagnose(status, body, online).code;

export function sentence(code: ServiceProblem, u: Upset, seconds?: number): string {
  const { label } = u;
  switch (code) {
    case 'key': return u.hasKey ? `${label} refused the key. Check that the whole key was copied and that it has not been withdrawn.` : `${label} asks for a key. Enter one and try again.`;
    case 'plan': return `${label} does not allow this for the account behind the key. It may need a paid plan, or a key with more rights.`;
    case 'credit': return `${label} says the account has no credit left or has reached its spending limit.`;
    case 'model': return u.model ? `${label} does not know the model "${u.model}". Pick one from the list.` : 'Pick a model from the list.';
    case 'voice': return u.voice ? `${label} does not know the voice "${u.voice}". Pick one from the list.` : 'Pick a voice from the list.';
    case 'limit': return `${label} is getting too many requests from this account just now. Wait a minute and try again.${u.online ? ' If that does not help, what the account may use in one day is gone.' : ''}`;
    case 'busy': return `${label} answered with a fault of its own. Try again in a little while.`;
    case 'address': return u.fixed ? `${label} did not understand what the game asked for. Try another model; if that does not help, the game is older than the service.` : `Something answered at ${u.address}, but it is not the kind of service the game expects. Check the address.`;
    case 'silent': return u.online ? `Nothing answered at ${u.address}. Check the internet connection.` : `Nothing answered at ${u.address}. Is the program running there, and is the address right?`;
    case 'secure': return `No secure connection to ${u.address} is possible. A program at home usually wants an address that starts with http://.`;
    case 'timeout': return seconds === undefined ? `${label} did not finish in time.` : `${label} did not finish within ${seconds} seconds.`;
    case 'empty': return `${label} answered without any text. Try another model.`;
    case 'refused': return `${label} declined to answer this.`;
    default: return `${label} did not accept the request.`;
  }
}

/** No answer at all to a small question such as the list of models: it is not slow, it is stuck. */
export const noAnswer = (u: Upset, timeoutMs: number): ServiceError =>
  new ServiceError('timeout', `${u.label} did not answer within ${Math.round(timeoutMs / 100) / 10} seconds. ${u.online ? 'Try again in a little while.' : 'If the program is running there, restarting it may help.'}`, { status: 504 });

export function explainAnswer(status: number, body: string, u: Upset, retryAfter?: string | null): ServiceError {
  let { code, say } = diagnose(status, body, u.online);
  // At an address that is always right, "not found" is about what was asked for. [Anthropic, OpenRouter] do not name it.
  if (code === 'address' && u.fixed && status === 404) code = u.voice ? 'voice' : u.model ? 'model' : code;
  const { message, codes } = readError(body);
  const said = [codes && !message.includes(codes) ? codes : '', message].filter(Boolean).join(': ');
  const wait = Number(retryAfter);
  return new ServiceError(code, say ? say(u) : sentence(code, u), { status: u.status, detail: providerSaid(u, `${status} ${said}`), ...(retryAfter && wait > 0 ? { retryAfter: wait } : {}) });
}

const TLS = /CERT|SSL|TLS|SELF_SIGNED|wrong version number|EPROTO/i;
/** Failed connections: fetch wraps them in a TypeError, node:http throws them with a code. */
const isConnection = (err: unknown): boolean =>
  err instanceof Error && ((err instanceof TypeError && (err.cause !== undefined || /fetch failed|terminated/.test(err.message))) || /^(?:E[A-Z_]+|UND_ERR_\w+|HPE_\w+)$/.test(String((err as NodeJS.ErrnoException).code ?? '')));

/** A failed fetch. Aborts by the caller come back as they are. */
export function explainNetwork(err: unknown, u: Upset, timeoutMs?: number): Error {
  if (err instanceof ServiceError) return err;
  if (isTimeout(err)) return new ServiceError('timeout', sentence('timeout', u, timeoutMs === undefined ? undefined : Math.round(timeoutMs / 1000)), { status: 504 });
  if (err instanceof Error && err.name === 'AbortError') return err;
  const cause = err instanceof Error && err.cause instanceof Error ? err.cause : err;
  const text = `${(cause as NodeJS.ErrnoException | null)?.code ?? ''} ${errorText(err)}`;
  const detail = providerSaid(u, text);
  if (!isConnection(err)) return new ServiceError('rejected', 'That did not work, for a reason inside the game server.', { status: 500, detail });
  const code = TLS.test(text) ? 'secure' : 'silent';
  return new ServiceError(code, sentence(code, u), { status: u.status, detail });
}

/** For the log: the sentence and the detail; both are free of keys. */
export const logText = (err: unknown): string => (err instanceof ServiceError && err.detail ? `${err.message} (${err.detail})` : errorText(err));
