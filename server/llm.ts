/** OpenAI-compatible chat proxy: thinking control, JSON mode, one network retry, per-tag metrics. */
import type { ChatMessage } from '../src/core/ai';
import type { ServerConfig } from './config';
import { bearer, deadline, errorText, HttpError, isNetworkError, isTimeout } from './http';
import { stripReasoning } from './text';

export interface ChatParams {
  messages: ChatMessage[];
  json: boolean;
  think: boolean;
  maxTokens: number;
  temperature: number;
  timeoutMs: number;
  tag: string;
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

/** Extra room for the hidden reasoning when think is on, so it cannot starve the answer. */
const THINK_TOKENS = 4096;
const MAX_TIMEOUT_MS = 300_000;
const SAMPLES = 100;

type Extras = Record<string, unknown>;
interface Completion {
  choices?: Array<{ message?: { content?: string | null }; finish_reason?: string }>;
  usage?: { completion_tokens?: number };
  error?: unknown;
}
type Outcome = 'ok' | 'failed' | 'timeouts' | 'cancelled';
interface Stats extends Record<Outcome, number> {
  samples: number[];
  tokens: number;
  lastError?: string;
}

const NO_THINK: Extras = {
  reasoning_effort: 'none', // LM Studio
  chat_template_kwargs: { enable_thinking: false }, // vLLM, llama.cpp (ignored by LM Studio)
};
const JSON_SCHEMA: Extras = {
  response_format: { type: 'json_schema', json_schema: { name: 'reply', schema: { type: 'object' } } },
};
const JSON_OBJECT: Extras = { response_format: { type: 'json_object' } };

/** The backend says that it does not know one of the fields above, and not that it has some other trouble. */
const FIELD_ERROR = /reasoning|chat_template|enable_thinking|response_format|json_schema|json_object|\b(?:unknown|unsupported|unrecogni[sz]ed|unexpected|extra|additional)\b.{0,20}\b(?:field|param|arg|key|input|propert)/i;
/** What worked after any other 400 ("Model unloaded.") is tried this long before the full request gets another chance. */
const RELEARN_MS = 60_000;

/** Optional request fields from most to least demanding; a backend that answers 400 gets the next. */
function ladder(json: boolean, think: boolean): Extras[] {
  const quiet = think ? {} : NO_THINK;
  const out: Extras[] = json ? [{ ...quiet, ...JSON_SCHEMA }, { ...quiet, ...JSON_OBJECT }, quiet] : [quiet];
  if (!think) {
    if (json) out.push(JSON_SCHEMA, JSON_OBJECT);
    out.push({});
  }
  return out;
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
    tag: typeof body.tag === 'string' && body.tag ? body.tag.slice(0, 40) : 'untagged',
  };
}

export class LlmService {
  private stats = new Map<string, Stats>();
  /** First ladder step known to work, per json/think combination, and until when to believe it. */
  private learned = new Map<string, { step: number; until: number }>();
  private autoModel: string | undefined;

  constructor(private cfg: ServerConfig['llm']) {}

  get enabled(): boolean {
    return this.cfg.baseUrl !== '';
  }

  /** Model in use, or null when the service does not answer. */
  async probe(timeoutMs: number): Promise<string | null> {
    if (!this.enabled) return null;
    try {
      const res = await fetch(`${this.cfg.baseUrl}/models`, { headers: bearer(this.cfg.apiKey), signal: deadline(timeoutMs) });
      if (!res.ok) return null;
      const body = (await res.json()) as { data?: Array<{ id?: string }> };
      const ids = (body.data ?? []).map((m) => m.id ?? '').filter(Boolean);
      this.autoModel = ids.find((id) => !/embed|rerank|whisper|tts/i.test(id)) ?? this.autoModel;
      return this.wantsAuto ? (this.autoModel ?? null) : this.cfg.model;
    } catch {
      return null;
    }
  }

  private get wantsAuto(): boolean {
    return this.cfg.model === '' || this.cfg.model === 'auto';
  }

  async chat(p: ChatParams, signal: AbortSignal): Promise<ChatReply> {
    if (!this.enabled) throw new HttpError(503, 'no LLM configured');
    const start = performance.now();
    const limit = deadline(p.timeoutMs, signal);
    try {
      const { completion, text } = await this.complete(p, limit);
      const ms = Math.round(performance.now() - start);
      this.record(p.tag, 'ok', ms, completion.usage?.completion_tokens ?? 0);
      console.log(`[llm] ${p.tag} ok ${ms}ms ${completion.usage?.completion_tokens ?? '?'}tok`);
      return completion.choices?.[0]?.finish_reason === 'length' ? { text, ms, truncated: true } : { text, ms };
    } catch (err) {
      const outcome: Outcome = signal.aborted ? 'cancelled' : isTimeout(err) ? 'timeouts' : 'failed';
      const ms = Math.round(performance.now() - start);
      this.record(p.tag, outcome, ms, 0, errorText(err));
      console.warn(`[llm] ${p.tag} ${outcome} ${ms}ms: ${errorText(err)}`);
      if (outcome === 'timeouts') throw new HttpError(504, `LLM timed out after ${p.timeoutMs} ms`);
      if (err instanceof HttpError) throw err;
      throw new HttpError(502, `LLM unreachable: ${errorText(err)}`);
    }
  }

  private async complete(p: ChatParams, signal: AbortSignal): Promise<{ completion: Completion; text: string }> {
    let model = this.cfg.model;
    if (this.wantsAuto) model = this.autoModel ?? (await this.probe(3000)) ?? '';
    const steps = ladder(p.json, p.think);
    const slot = `${p.json}/${p.think}`;
    const known = this.learned.get(slot);
    const from = known && Date.now() < known.until ? known.step : 0;
    let detail = '';
    let sure = true;
    for (let i = from; i < steps.length; i++) {
      const res = await this.post(
        {
          model,
          messages: p.messages,
          max_tokens: p.maxTokens + (p.think ? THINK_TOKENS : 0),
          temperature: p.temperature,
          stream: false,
          ...steps[i],
        },
        signal,
      );
      if (res.status === 400 || res.status === 422) {
        detail = (await res.text()).slice(0, 300);
        sure &&= FIELD_ERROR.test(detail);
        continue; // probably an optional field this backend does not know
      }
      if (!res.ok) throw new HttpError(502, `LLM answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const completion = (await res.json()) as Completion;
      if (!completion.choices?.length) throw new HttpError(502, `LLM error: ${JSON.stringify(completion.error ?? 'no choices').slice(0, 300)}`);
      const text = stripReasoning(completion.choices[0].message?.content ?? '');
      if (!text) {
        this.learned.delete(slot); // without its fields the model may have spent everything on thinking
        throw new HttpError(502, 'LLM returned an empty reply');
      }
      if (i !== from || !known) this.learned.set(slot, { step: i, until: sure ? Infinity : Date.now() + RELEARN_MS });
      return { completion, text };
    }
    // Not learned: the request itself may be at fault (for example a prompt over the context size).
    throw new HttpError(502, `LLM rejected the request: ${detail}`);
  }

  private async post(body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    const send = (): Promise<Response> =>
      fetch(`${this.cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...bearer(this.cfg.apiKey) },
        body: JSON.stringify(body),
        signal,
      });
    try {
      return await send();
    } catch (err) {
      if (!isNetworkError(err) || signal.aborted) throw err;
      await new Promise((r) => setTimeout(r, 250));
      return send();
    }
  }

  private record(tag: string, outcome: Outcome, ms: number, tokens: number, error?: string): void {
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
  metrics(): Record<string, TagMetrics> {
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
