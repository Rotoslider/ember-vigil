/**
 * The language model: one service per provider and model, speaking either the OpenAI chat format or Anthropic's own, and a
 * router that picks one by the caller's tag. Thinking control, JSON mode, one network retry, per-tag metrics.
 */
import type { ChatMessage, ModelList } from '../src/core/ai';
import { classify, errorBody, explainAnswer, explainNetwork, logText, sentence, ServiceError } from './errors';
import { deadline, errorText, HttpError, isTimeout } from './http';
import { MOST, MOST_LISTED, reachOf, Upstream } from './net';
import type { ChatDialect, Quiet } from './presets';
import type { Setup, Slot } from './setup';
import { stripReasoning, visible } from './text';
import type { Usage } from './usage';

export interface ChatParams {
  messages: ChatMessage[];
  json: boolean;
  think: boolean;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  tag: string;
  /** The character whose model answers, where the caller names one (ChatRequest.as). */
  as?: string;
}

export interface ChatReply {
  text: string;
  ms: number;
  /** The reply hit maxTokens. */
  truncated?: boolean;
}

export interface TagMetrics {
  calls: number;
  ok: number;
  failed: number;
  timeouts: number;
  /** Abandoned by the browser. */
  cancelled: number;
  avgMs: number;
  p95Ms: number;
  completionTokens: number;
  lastError?: string;
}

/** Extra room for the hidden reasoning when the model thinks, so it cannot starve the answer. */
const THINK_TOKENS = 4096;
const MAX_TIMEOUT_MS = 300_000;
const SAMPLES = 100;
/** Several times what the longest reply the game asks for can hold. What comes after works on the text letter by letter. */
const MAX_REPLY = 200_000;
/** A home server without a usable model list is not asked for one again for this long. */
const NO_LIST_MS = 60_000;

type Extras = Record<string, unknown>;
type Json = 'schema' | 'object' | 'none';

/** One reply, whichever format it came in. */
interface Completion {
  text: string;
  /** Cut off at the token limit. */
  full: boolean;
  refused: boolean;
  tokensIn: number;
  tokensOut: number;
}
type Outcome = 'ok' | 'failed' | 'timeouts' | 'cancelled';
interface Stats extends Record<Outcome, number> {
  samples: number[];
  tokens: number;
  lastError?: string;
}

const JSON_FIELDS: Record<Json, Extras> = {
  schema: { response_format: { type: 'json_schema', json_schema: { name: 'reply', schema: { type: 'object' } } } },
  object: { response_format: { type: 'json_object' } },
  none: {},
};

/** The backend says that it does not know one of the optional fields, and not that it has some other trouble. */
const JSON_ERROR = /response_format|json_schema|json_object|output_config\.format/i;
const QUIET_ERROR = /reasoning|chat_template|enable_thinking|thinking|\beffort\b/i;
const FIELD_ERROR = /\b(?:unknown|unsupported|unrecogni[sz]ed|unexpected|extra|additional)\b.{0,20}\b(?:field|param|arg|key|input|propert)|extra_forbidden/i;
/** What worked after any other 400 ("Model unloaded.") is tried this long before the full request gets another chance. */
const RELEARN_MS = 60_000;

interface Step { quiet: Quiet; json: Json }

/** Every way to ask, from most to least demanding; a backend that answers 400 gets the next. */
function ladder(quiet: readonly Quiet[], json: readonly Json[]): Step[] {
  return quiet.flatMap((q) => json.map((j) => ({ quiet: q, json: j })));
}

/** After a 400: the next step that leaves out what the backend complained about. */
function nextStep(steps: readonly Step[], at: number, detail: string, online: boolean): number {
  const aboutJson = JSON_ERROR.test(detail);
  const aboutQuiet = QUIET_ERROR.test(detail);
  if (aboutQuiet && !aboutJson) {
    const next = steps.findIndex((s, i) => i > at && s.quiet !== steps[at].quiet && s.json === steps[at].json);
    return next < 0 ? steps.length : next;
  }
  // An online provider names the field it refuses. Anything else gets one bare request, not a dozen.
  if (online && !aboutJson && !FIELD_ERROR.test(detail) && at < steps.length - 1) return steps.length - 1;
  return at + 1;
}

export function parseChatParams(body: Record<string, unknown>, defaultTimeout: number): ChatParams {
  const raw = body.messages;
  if (!Array.isArray(raw) || raw.length === 0) throw new HttpError(400, 'messages must be a non-empty array');
  const messages = raw.map((m: unknown): ChatMessage => {
    const { role, content } = (m ?? {}) as Partial<ChatMessage>;
    if ((role !== 'system' && role !== 'user' && role !== 'assistant') || typeof content !== 'string') {
      throw new HttpError(400, 'each message needs a role (system|user|assistant) and string content');
    }
    return { role, content };
  });
  const num = (v: unknown, fallback: number, lo: number, hi: number): number =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
  return {
    messages,
    json: body.json === true,
    think: body.think === true,
    maxTokens: Math.round(num(body.maxTokens, 800, 1, 32_768)),
    temperature: num(body.temperature, 0.7, 0, 2),
    timeoutMs: num(body.timeoutMs, defaultTimeout, 100, MAX_TIMEOUT_MS),
    tag: typeof body.tag === 'string' && visible(body.tag) ? visible(body.tag).slice(0, 40) : 'untagged',
    ...(typeof body.as === 'string' && /^[a-z]{1,20}$/.test(body.as) ? { as: body.as } : {}),
  };
}

// ---------------------------------------------------------------------------------------------- the two formats

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

interface Wire {
  path: string;
  /** With every request, also for the model list. */
  headers: Record<string, string>;
  /** Null for a body that holds no reply at all. */
  read(body: unknown): Completion | null;
}

/** Text of a message: a string, or parts of which only the ones called `text` are the answer. */
const textOf = (content: unknown): string =>
  typeof content === 'string' ? content : list(content).map((c) => (obj(c).type === 'text' && typeof obj(c).text === 'string' ? (obj(c).text as string) : '')).join('');

const OPENAI: Wire = {
  path: '/chat/completions',
  headers: {},
  read(body) {
    const choice = obj(list(obj(body).choices)[0]);
    if (!list(obj(body).choices).length || choice.error) return null;
    const usage = obj(obj(body).usage);
    return {
      text: textOf(obj(choice.message).content), full: choice.finish_reason === 'length' || choice.finish_reason === 'model_length',
      refused: choice.finish_reason === 'content_filter', tokensIn: count(usage.prompt_tokens),
      // xAI leaves the thinking out of completion_tokens, but not out of the total.
      tokensOut: Math.max(count(usage.completion_tokens), count(usage.total_tokens) - count(usage.prompt_tokens)),
    };
  },
};

export const ANTHROPIC_VERSION = '2026-10-21';
const ANTHROPIC: Wire = {
  path: '/messages',
  headers: { 'anthropic-version': ANTHROPIC_VERSION },
  read(body) {
    const b = obj(body);
    if (!Array.isArray(b.content)) return null;
    const usage = obj(b.usage);
    return {
      text: textOf(b.content), full: b.stop_reason === 'max_tokens' || b.stop_reason === 'model_context_window_exceeded', refused: b.stop_reason === 'refusal',
      tokensIn: count(usage.input_tokens) + count(usage.cache_creation_input_tokens) + count(usage.cache_read_input_tokens), tokensOut: count(usage.output_tokens),
    };
  },
};

const JSON_WISH = 'Reply with one JSON object and nothing else.';

/** Anthropic takes the opening instructions apart from the conversation, which has to begin and end with the user. */
function anthropicMessages(p: ChatParams): { system?: string; messages: ChatMessage[] } {
  const system = p.messages.filter((m) => m.role === 'system').map((m) => m.content);
  const talk = p.messages.filter((m) => m.role !== 'system');
  while (talk[0]?.role === 'assistant') talk.shift();
  if (!talk.length) talk.push({ role: 'user', content: system.pop() ?? '' });
  if (p.json) system.push(JSON_WISH); // its JSON mode needs the exact shape of the answer, which only the caller knows
  return { ...(system.length ? { system: system.join('\n\n') } : {}), messages: talk };
}

/** JSON mode of several providers is refused unless the word appears in the text. */
const withJsonWord = (p: ChatParams): ChatMessage[] => (p.json && !p.messages.some((m) => /json/i.test(m.content)) ? [{ role: 'system', content: JSON_WISH }, ...p.messages] : p.messages);

const NOT_CHAT = /embed|rerank|whisper|tts|speech|transcri|audio|realtime|moderation|image|imagine|dall-e|sora|video|veo|guard|orpheus|distil-|\b(?:live|voice|ocr|robotics|nano-banana)\b|gemini-omni/i;

export interface LlmDeps {
  usage: Usage;
}

export class LlmService {
  /** First ladder step known to work, per json/think combination, and until when to believe it. */
  private learned = new Map<string, { step: number; until: number }>();
  private autoModel: string | undefined;
  private noListUntil = 0;
  /** OpenRouter: requests to free models that are left today. */
  freeLeft: number | undefined;
  private listed: ReadonlySet<string> | undefined;
  private limitField: ChatDialect['limit'];
  private sendsTemperature: boolean;
  /** Anthropic: how this model can be kept from thinking, as its own entry in the model list says. */
  private quietKnown: Promise<Quiet[]> | undefined;
  readonly upstream: Upstream;
  private readonly online: boolean;

  constructor(readonly slot: Slot, private readonly deps: LlmDeps) {
    this.upstream = new Upstream({ address: slot.address, key: slot.key, keyOrigin: slot.keyOrigin, label: slot.preset.label, failStatus: 502, fixed: !slot.preset.addressEditable, headers: this.wire.headers });
    this.limitField = slot.preset.chat?.limit ?? 'max_tokens';
    this.sendsTemperature = slot.preset.chat?.temperature ?? false;
    this.online = reachOf(slot.address) === 'internet';
  }

  get enabled(): boolean {
    return this.slot.preset.kind !== 'off' && this.slot.address !== '';
  }

  private get wire(): Wire {
    return this.slot.preset.kind === 'anthropic' ? ANTHROPIC : OPENAI;
  }

  private get wantsAuto(): boolean {
    return this.slot.model === '' || this.slot.model === 'auto';
  }

  private error(code: ServiceError['code'], detail?: string): ServiceError {
    const u = { ...this.upstream.upset, model: this.wantsAuto ? '' : this.slot.model };
    return new ServiceError(code, sentence(code, u), { status: 502, ...(detail ? { detail: this.upstream.said(detail) } : {}) });
  }

  /** Model in use. Throws a ServiceError when the service does not answer or refuses the key. */
  async probe(timeoutMs: number, signal?: AbortSignal): Promise<string> {
    try {
      return await this.ask(timeoutMs, signal);
    } catch (err) {
      const known = this.wantsAuto ? this.autoModel : this.slot.model;
      // An online provider that is too busy to show its list may well answer. A home server in trouble is in trouble with everything.
      if (known && this.online && err instanceof ServiceError && (err.code === 'limit' || err.code === 'busy')) return known;
      throw err;
    }
  }

  private async ask(timeoutMs: number, signal?: AbortSignal): Promise<string> {
    const { preset, model } = this.slot;
    if (preset.key === 'required' && !this.upstream.hasKey) throw this.error('key');
    if (preset.check) {
      const left = obj(obj(obj(await this.upstream.getJson(preset.check, timeoutMs, signal)).data).free_model_daily_requests).remaining;
      this.freeLeft = /:free$/.test(model) && typeof left === 'number' ? Math.max(0, left) : undefined;
      if (this.wantsAuto) throw this.error('model');
      return model;
    }
    await this.models(timeoutMs, signal);
    if (this.wantsAuto && preset.key === 'required') throw this.error('model');
    if (this.wantsAuto && !this.autoModel) throw this.error('model', 'the list of models is empty');
    return this.wantsAuto ? this.autoModel! : model;
  }

  /** Chat models the provider lists. */
  async models(timeoutMs: number, signal?: AbortSignal): Promise<ModelList['models']> {
    const { preset, provider } = this.slot;
    const path = provider === 'anthropic' ? '/models?limit=1000' : provider === 'openrouter' && this.upstream.hasKey ? '/models/user' : '/models';
    const body = await this.upstream.getJson(path, timeoutMs, signal);
    const rows = Array.isArray(body) ? body : list(obj(body).data);
    const found = new Map<string, string>();
    for (const row of rows) {
      const r = obj(row);
      if (typeof r.id !== 'string' || !r.id || NOT_CHAT.test(r.id) || obj(r.capabilities).completion_chat === false || preset.cannotChat?.test(r.id)) continue;
      const id = r.id.replace(/^models\//, '');
      const name = [r.display_name, r.name].find((n): n is string => typeof n === 'string' && n !== '');
      // llama.cpp names a model by the path of its file.
      const shown = this.upstream.listed({ id, label: name ?? (preset.key !== 'required' && id.split(/[/\\]/).length > 3 ? id.split(/[/\\]/).pop()! : id) });
      if (shown) found.set(id, shown.label);
      if (found.size >= MOST_LISTED) break;
    }
    const out = [...found].map(([id, label]) => ({ id, label }));
    this.autoModel = out[0]?.id ?? this.autoModel;
    this.listed = new Set(found.keys());
    return out;
  }

  /** False only when the provider has shown its list and the model is not on it. */
  isListed(model: string): boolean {
    return !this.listed?.size || this.listed.has(model);
  }

  suggest(models: ModelList['models']): string | undefined {
    for (const want of this.slot.preset.prefer ?? []) {
      const hit = models.find((m) => want.test(m.id));
      if (hit) return hit.id;
    }
    return undefined;
  }

  /** One reply. Throws a ServiceError, or the abort of the caller's signal. */
  async chat(p: ChatParams, signal: AbortSignal): Promise<ChatReply & { tokensOut: number }> {
    const { usage } = this.deps;
    const start = performance.now();
    const sent = { calls: 0 };
    try {
      const { text, full, tokensOut } = await this.complete(p, deadline(p.timeoutMs, signal), sent);
      const ms = Math.round(performance.now() - start);
      return { text: this.upstream.cleanReply(text), ms, tokensOut, ...(full ? { truncated: true } : {}) };
    } catch (err) {
      if (signal.aborted) throw err;
      if (sent.calls) usage.add('llm', this.slot.provider, { failures: 1 });
      if (isTimeout(err) || (err instanceof ServiceError && err.code === 'timeout')) {
        throw new ServiceError('timeout', sentence('timeout', this.upstream.upset, Math.round(p.timeoutMs / 100) / 10), { status: 504 });
      }
      throw err instanceof HttpError ? err : explainNetwork(err, this.upstream.upset);
    }
  }

  private async quiet(model: string, think: boolean, signal: AbortSignal): Promise<Quiet[]> {
    const loud: Quiet = { extra: {}, thinks: true };
    if (this.slot.preset.kind !== 'anthropic') return think ? [loud] : (this.slot.preset.chat?.quiet(model) ?? [loud]);
    if (think) return [{ extra: { thinking: { type: 'adaptive' } }, thinks: true }, loud];
    this.quietKnown ??= this.askQuiet(model, signal);
    return this.quietKnown;
  }

  private async askQuiet(model: string, signal: AbortSignal): Promise<Quiet[]> {
    const loud: Quiet = { extra: {}, thinks: true };
    const stop: Quiet = { extra: { thinking: { type: 'disabled' } }, thinks: false };
    const little: Quiet = { extra: { output_config: { effort: 'low' } }, thinks: true };
    try {
      const caps = obj(obj(await this.upstream.getJson(`/models/${encodeURIComponent(model)}`, 5000, signal)).capabilities);
      const can = (v: unknown): boolean => obj(v).supported === true;
      const out = [...(can(obj(obj(caps.thinking).types).disabled) ? [stop] : []), ...(can(obj(caps.effort).low) ? [little] : [])];
      if (Object.keys(caps).length) return [...out, loud];
    } catch {
      this.quietKnown = undefined; // ask again next time
    }
    return [stop, little, loud];
  }

  private async complete(p: ChatParams, signal: AbortSignal, sent: { calls: number }): Promise<Completion> {
    const { slot } = this;
    if (slot.preset.key === 'required' && !this.upstream.hasKey) throw this.error('key');
    let model = slot.model;
    // A paid provider's first model may be its most expensive one: the player has to choose.
    if (this.wantsAuto && slot.preset.key === 'required') throw this.error('model');
    if (this.wantsAuto) model = this.autoModel ?? (await this.firstListed(signal));
    const claude = slot.preset.kind === 'anthropic';
    const quiet = await this.quiet(model, p.think, signal);
    const steps = ladder(quiet, p.json && !claude ? [...(slot.preset.chat?.json ?? []), 'none'] : ['none']);
    const known = this.learned.get(`${p.json}/${p.think}`);
    const from = known && Date.now() < known.until ? Math.min(known.step, steps.length - 1) : 0;
    let detail = '';
    let sure = true;
    let room = 0;
    for (let i = from; i < steps.length; ) {
      const step = steps[i];
      const limit = p.maxTokens + (step.quiet.thinks ? THINK_TOKENS : 0) + room;
      const body: Obj = claude
        ? { model, max_tokens: limit, ...anthropicMessages(p), ...step.quiet.extra }
        : {
            model, messages: withJsonWord(p), [this.limitField]: limit, ...(this.sendsTemperature ? { temperature: p.temperature } : {}),
            stream: false, ...step.quiet.extra, ...JSON_FIELDS[step.json],
          };
      const res = await this.post(body, signal, sent);
      const text = res.ok ? (await this.upstream.body(res, MOST.json)).toString('utf8') : await errorBody(res);
      if (res.status === 400 || res.status === 422) {
        const aboutField = JSON_ERROR.test(text) || QUIET_ERROR.test(text) || FIELD_ERROR.test(text);
        const problem = classify(res.status, text, this.online);
        if (!aboutField && problem !== 'rejected') throw explainAnswer(res.status, text, { ...this.upstream.upset, model });
        detail = text;
        // These two are put right for good and the same step tried again.
        if (/max_completion_tokens|max_tokens/i.test(text) && /unsupported|not supported|unknown|unrecogni[sz]ed|extra|instead|deprecated/i.test(text) && !claude && this.limitField === (slot.preset.chat?.limit ?? 'max_tokens')) {
          this.limitField = this.limitField === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens';
          continue;
        }
        if (/temperature/i.test(text) && this.sendsTemperature) {
          this.sendsTemperature = false;
          continue;
        }
        sure &&= aboutField;
        i = nextStep(steps, i, text, this.online && slot.preset.key === 'required');
        continue; // probably an optional field this backend does not know
      }
      if (!res.ok) throw explainAnswer(res.status, text, { ...this.upstream.upset, model }, res.headers.get('retry-after'));
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw this.error('address', text);
      }
      const reply = this.wire.read(parsed);
      if (!reply) {
        // Some providers put an error into a 200.
        const inside = obj(parsed).error ?? obj(list(obj(parsed).choices)[0]).error;
        const status = count(obj(inside).code);
        throw explainAnswer(status >= 400 && status < 600 ? status : 500, inside === undefined ? text : JSON.stringify({ error: inside }), { ...this.upstream.upset, model });
      }
      this.deps.usage.add('llm', slot.provider, { tokensIn: reply.tokensIn, tokensOut: reply.tokensOut });
      const said = stripReasoning(reply.text);
      if (!said) {
        if (reply.refused) throw this.error('refused');
        if (reply.full && !room) {
          room = 2 * THINK_TOKENS; // everything went into thinking: once more with space for an answer
          continue;
        }
        this.learned.delete(`${p.json}/${p.think}`); // without its fields the model may have spent everything on thinking
        throw this.error('empty');
      }
      if (said.length > MAX_REPLY) throw new ServiceError('rejected', `${slot.preset.label} sent a reply that is far too long. Try another model.`, { status: 502 });
      if (i !== from || !known) this.learned.set(`${p.json}/${p.think}`, { step: i, until: sure ? Infinity : Date.now() + RELEARN_MS });
      return { ...reply, text: said };
    }
    // Not learned: the request itself may be at fault (for example a prompt over the context size).
    throw explainAnswer(400, detail, { ...this.upstream.upset, model });
  }

  /** The first model of the list. Empty when a server has no list to show: it may have one model and not care about the name. */
  private async firstListed(signal: AbortSignal): Promise<string> {
    if (Date.now() < this.noListUntil) return '';
    try {
      return await this.probe(3000, signal);
    } catch (err) {
      if (!(err instanceof ServiceError) || !['address', 'timeout', 'rejected', 'busy', 'limit', 'model'].includes(err.code)) throw err;
      this.noListUntil = Date.now() + NO_LIST_MS;
      return '';
    }
  }

  private async post(body: Obj, signal: AbortSignal, sent: { calls: number }): Promise<Response> {
    const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
    let first = true; // the second try after a lost connection is not another call
    const leaving = (): void => {
      if (first) this.deps.usage.add('llm', this.slot.provider, { calls: 1 });
      first = false;
      sent.calls++;
    };
    try {
      return await this.upstream.send(this.wire.path, init, signal, leaving);
    } catch (err) {
      if (!(err instanceof ServiceError) || err.code !== 'silent' || signal.aborted) throw err;
      await new Promise((r) => setTimeout(r, 250));
      return this.upstream.send(this.wire.path, init, signal, leaving);
    }
  }
}

// ---------------------------------------------------------------------------------------------- the router

/** Per caller. Outlives a change of the services. */
export class LlmMetrics {
  private stats = new Map<string, Stats>();

  record(tag: string, outcome: Outcome, ms: number, tokens: number, error?: string): void {
    // Tags come from the browser: keep the table bounded.
    const name = this.stats.has(tag) || this.stats.size < 50 ? tag : 'other';
    let s = this.stats.get(name);
    if (!s) this.stats.set(name, (s = { ok: 0, failed: 0, timeouts: 0, cancelled: 0, samples: [], tokens: 0 }));
    s[outcome]++;
    s.tokens += tokens;
    if (outcome === 'ok') {
      s.samples.push(ms);
      if (s.samples.length > SAMPLES) s.samples.shift();
    } else if (outcome !== 'cancelled') s.lastError = error;
  }

  /** Latencies cover the last 100 successful calls of each tag. */
  table(): Record<string, TagMetrics> {
    const out: Record<string, TagMetrics> = {};
    for (const [tag, s] of this.stats) {
      const sorted = [...s.samples].sort((a, b) => a - b);
      out[tag] = {
        calls: s.ok + s.failed + s.timeouts + s.cancelled,
        ok: s.ok,
        failed: s.failed,
        timeouts: s.timeouts,
        cancelled: s.cancelled,
        avgMs: sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : 0,
        p95Ms: sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : 0,
        completionTokens: s.tokens,
        ...(s.lastError ? { lastError: s.lastError } : {}),
      };
    }
    return out;
  }
}

/** The main model, and those that single callers have of their own. */
export class LlmRouter {
  readonly main: LlmService;
  readonly roles: ReadonlyMap<string, LlmService>;

  constructor(setup: Pick<Setup, 'llm' | 'roles'>, deps: LlmDeps, private readonly metrics: LlmMetrics) {
    this.main = new LlmService(setup.llm, deps);
    this.roles = new Map(Object.entries(setup.roles).map(([role, slot]) => [role, new LlmService(slot, deps)]));
  }

  for(tag: string): LlmService {
    return this.roles.get(tag) ?? this.main;
  }

  /** The services in use, the main one first. */
  get active(): LlmService[] {
    return [this.main, ...this.roles.values()].filter((s) => s.enabled);
  }

  async chat(p: ChatParams, signal: AbortSignal): Promise<ChatReply> {
    const service = this.for(p.as ?? p.tag);
    if (!service.enabled) throw new ServiceError('off', 'No language model is set up.', { status: 503 });
    const start = performance.now();
    try {
      const { tokensOut, ...reply } = await service.chat(p, signal);
      this.metrics.record(p.tag, 'ok', reply.ms, tokensOut);
      console.log(`[llm] ${p.tag} ok ${reply.ms}ms ${tokensOut || '?'}tok`);
      return reply;
    } catch (err) {
      const outcome: Outcome = signal.aborted ? 'cancelled' : err instanceof ServiceError && err.code === 'timeout' ? 'timeouts' : 'failed';
      const ms = Math.round(performance.now() - start);
      this.metrics.record(p.tag, outcome, ms, 0, errorText(err)); // the sentence only: other devices may read it
      console.warn(`[llm] ${p.tag} ${outcome} ${ms}ms: ${logText(err)}`);
      throw err;
    }
  }
}
