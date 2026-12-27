/**
 * The three services as they are set now, and everything the AI services screen asks for. A change is applied at once: new
 * service objects take over, requests under way finish on the old ones.
 */
import type { IncomingMessage } from 'node:http';
import { AI_ROLES, type AiRole, type AiStatus, type ModelList, type ServiceId, type ServiceOutcome, type ServicesConfig, type ServiceStatus, type VoiceList } from '../src/core/ai';
import type { ServerConfig } from './config';
import { logText, ServiceError } from './errors';
import { errorText, HttpError } from './http';
import { LlmMetrics, LlmRouter, type LlmService } from './llm';
import { isLoopbackIp, MOST_LISTED } from './net';
import { presetOf } from './presets';
import { applyChange, publicConfig, readSaved, resolveSetup, sweep, whereRuns, writeSaved, type SavedServices, type Setup, type Slot } from './setup';
import { castFrom, stockVoices } from './speech';
import { SttService, hearingPrompt } from './stt';
import { TtsService, type Lane } from './tts';
import { Usage } from './usage';

const PROBE_MS = 2500;
const ONLINE_PROBE_MS = 5000;
/** How long an answer about a service is believed. An online one is asked rarely: it is somebody else's server and counts requests. */
const HOME_TTL_MS = 10_000;
const ONLINE_TTL_MS = 5 * 60_000;
const ONLINE_DOWN_TTL_MS = 30_000;
const LIST_MS = 15_000;
/** A home server may have to load the model first. */
const TEST_MS = 60_000;

const LOOPBACK_HOST = /^(localhost|127(\.\d+){3}|\[::1\]|[\w-]+\.localhost)$/i;
const isLoopbackHost = (hostPort: string): boolean => {
  try {
    return LOOPBACK_HOST.test(new URL(`http://${hostPort}`).hostname);
  } catch {
    return false;
  }
};

/**
 * Did a page that this very address served ask, or no page at all? A page of another program on this computer has another port: for the
 * browser that is "same-site", and its Origin differs from the Host. The project's dev server passes both on as they are.
 */
export function isOwnPage(headers: IncomingMessage['headers']): boolean {
  const from = headers['sec-fetch-site'];
  if (from !== undefined && from !== 'same-origin' && from !== 'none') return false;
  if (headers.origin === undefined) return true;
  try {
    return new URL(headers.origin).host === new URL(`http://${headers.host}`).host;
  } catch {
    return false; // "null" origins (sandboxed frames, file://)
  }
}

/** What other devices are told: which services work, but no address, model or voice. Those are the player's own words. */
export function forOthers({ server, llm, tts, stt, services }: AiStatus): AiStatus {
  const plain = (service: ServiceId, s: ServiceStatus): ServiceStatus => ({ provider: s.provider, label: presetOf(service, s.provider)?.label ?? 'Another server', where: s.where, state: s.state });
  return {
    server, llm, tts, stt,
    ...(services ? { services: {
      llm: { ...plain('llm', services.llm), ...(services.llm.roles ? { roles: Object.fromEntries(Object.entries(services.llm.roles).map(([role, s]) => [role, plain('llm', s as ServiceStatus)])) } : {}) },
      tts: plain('tts', services.tts),
      stt: plain('stt', services.stt),
    } } : {}),
  };
}

/**
 * Is this the person at the machine? The connection has to come from this computer, and the page has to have been opened under a
 * local name, not under the other names that EV_HOST allows for playing. A proxy on this computer that passes on somebody else's request says so in a header.
 */
export function isAtTheMachine(req: Pick<IncomingMessage, 'headers' | 'socket'>): boolean {
  const { headers } = req;
  if (!isLoopbackIp(req.socket.remoteAddress) || !isLoopbackHost(headers.host ?? '')) return false;
  // The dev server of the project says for whom it asks; each hop adds an address, so a forged one does not help.
  const via = headers['x-forwarded-for'];
  if (via !== undefined && !String(via).split(',').every((ip) => isLoopbackIp(ip.trim()))) return false;
  if (headers.forwarded !== undefined || headers['x-real-ip'] !== undefined) return false;
  return isOwnPage(headers);
}

/** Everything that has to be built anew when the setup changes. */
interface Running {
  setup: Setup;
  llm: LlmRouter;
  tts: TtsService;
  stt: SttService;
}

interface Health { up: boolean; problem?: string; model?: string; voices?: string[] }
type Probe = { at: number; ttl: number; value: Promise<Health> };

const rec = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export class Services {
  readonly usage: Usage;
  readonly metrics = new LlmMetrics();
  private readonly lanes = new Map<string, Lane>();
  private saved: SavedServices;
  private now: Running;
  /** By what is asked: two characters with the same provider and key are one question. */
  private probes = new Map<string, Probe>();
  /** Models that providers have listed: a name of theirs may look like a key. */
  private readonly listed = new Set<string>();
  /** Changes are applied one after the other. */
  private saving: Promise<unknown> = Promise.resolve();

  constructor(private readonly cfg: ServerConfig) {
    sweep(cfg.dataDir);
    this.usage = new Usage(cfg.dataDir);
    this.saved = readSaved(cfg.dataDir);
    this.now = this.build(resolveSetup(cfg, this.saved));
  }

  get llm(): LlmRouter { return this.now.llm; }
  get tts(): TtsService { return this.now.tts; }
  get stt(): SttService { return this.now.stt; }

  /** For the log at startup. */
  describe(): string {
    const name = (s: Slot): string => (s.preset.kind === 'off' ? 'not set up' : `${s.preset.label}${s.address ? ` (${s.address})` : ''}`);
    const { setup } = this.now;
    return `llm ${name(setup.llm)} | tts ${name(setup.tts)} | stt ${name(setup.stt)}`;
  }

  private build(setup: Setup, old?: Running): Running {
    const { usage } = this;
    return {
      setup,
      llm: old && same([old.setup.llm, old.setup.roles], [setup.llm, setup.roles]) ? old.llm : new LlmRouter(setup, { usage }, this.metrics),
      tts: old && same(old.setup.tts, setup.tts) ? old.tts : new TtsService(this.cfg, setup.tts, { usage, lanes: this.lanes }, old?.tts),
      stt: old && same(old.setup.stt, setup.stt) ? old.stt : new SttService(setup.stt, this.cfg.stt, usage, hearingPrompt(Object.values(this.cfg.crew?.crew ?? {}).map((m) => m.name))),
    };
  }

  // -------------------------------------------------------------------------------------------- status

  /**
   * `refresh` is for home servers, where the player may just have started the program. An online provider is somebody else's
   * server: it is asked again when its answer has run out, however often the game looks.
   */
  private probe(what: string, slot: Slot, refresh: boolean, ask: (limitMs: number) => Promise<Omit<Health, 'up'>>): Promise<Health> {
    const online = whereRuns(slot) === 'internet';
    const known = this.probes.get(what);
    const age = known ? Date.now() - known.at : Infinity;
    // A refresh still shares a probe started within the last second.
    if (known && age <= (refresh && !online ? 1000 : known.ttl)) return known.value;
    const entry: Probe = { at: Date.now(), ttl: online ? ONLINE_TTL_MS : HOME_TTL_MS, value: Promise.resolve({ up: false }) };
    entry.value = ask(online ? ONLINE_PROBE_MS : PROBE_MS).then((found) => ({ up: true, ...found }), (err: unknown) => {
      entry.ttl = online ? ONLINE_DOWN_TTL_MS : HOME_TTL_MS;
      return { up: false, problem: err instanceof HttpError ? err.message : 'The service does not answer.' };
    });
    this.probes.set(what, entry);
    return entry.value;
  }

  private async probeLlm(llm: LlmService, refresh: boolean): Promise<Health> {
    const { provider, address, key, model } = llm.slot;
    const auto = model === '' || model === 'auto';
    const health = await this.probe(JSON.stringify([provider, address, key, auto]), llm.slot, refresh, async (ms) => ({ model: await llm.probe(ms) }));
    return health.up && !auto ? { ...health, model } : health;
  }

  /** Nothing is contacted for a service that is off or the browser's. */
  async status(refresh: boolean): Promise<AiStatus> {
    const { setup, llm, tts, stt } = this.now;
    const [main, own, t, s] = await Promise.all([
      llm.main.enabled ? this.probeLlm(llm.main, refresh) : null,
      Promise.all([...llm.roles].map(async ([role, service]) => [role, service.enabled ? await this.probeLlm(service, refresh) : null] as const)),
      tts.enabled ? this.probe('tts', setup.tts, refresh, async (ms) => ({ voices: await tts.probe(ms) })) : null,
      stt.enabled ? this.probe('stt', setup.stt, refresh, async (ms) => { await stt.probe(ms); return {}; }) : null,
    ]);
    const describe = (slot: Slot, health: Health | null): ServiceStatus => ({
      provider: slot.provider, label: slot.preset.label, where: whereRuns(slot),
      state: health ? (health.up ? 'ready' : 'down') : slot.preset.kind === 'browser' ? 'ready' : 'off', ...(health?.problem ? { problem: health.problem } : {}),
    });
    const roles = Object.fromEntries(own.map(([role, health]) => [role, describe(setup.roles[role as AiRole]!, health)]));
    // One model is enough for the game to have one; which character has which is in `roles`.
    const up = [main, ...own.map(([, health]) => health)].find((h) => h?.up);
    return {
      server: true,
      llm: up !== undefined,
      tts: t?.up ?? false,
      stt: s?.up ?? false,
      ...(up?.model !== undefined ? { model: up.model } : {}),
      ...(t?.voices ? { voices: t.voices } : {}),
      services: {
        // With the main model off, the state is that of the callers that have one.
        llm: { ...describe(setup.llm, main ?? up ?? own.find(([, h]) => h)?.[1] ?? null), ...(own.length ? { roles } : {}) },
        tts: describe(setup.tts, t),
        stt: describe(setup.stt, s),
      },
    };
  }

  // -------------------------------------------------------------------------------------------- the screen

  config(): ServicesConfig {
    return publicConfig(this.cfg, this.now.setup, { run: this.usage.run, total: this.usage.total });
  }

  save(change: unknown): Promise<ServicesConfig> {
    const work = this.saving.then(async () => {
      const next = await applyChange(this.cfg, this.saved, change, this.listed);
      try {
        await writeSaved(this.cfg.dataDir, next);
      } catch (err) {
        const { code } = err as NodeJS.ErrnoException;
        console.warn(`[services] not saved: ${code ?? 'unknown fault'}`);
        const had = [this.saved.llm, this.saved.tts, this.saved.stt, ...Object.values(this.saved.llm?.roles ?? {})].some((x) => x?.key);
        throw new ServiceError('rejected', `Nothing was changed: the game cannot write to its data folder (${code ?? 'unknown fault'}). Is the disk full, or the folder protected?${had ? ' Keys that were saved before are still there.' : ''}`, { status: 507 });
      }
      this.saved = next;
      this.now = this.build(resolveSetup(this.cfg, next), this.now);
      this.probes = new Map();
      console.log('[services] changed');
      return this.config();
    });
    this.saving = work.catch(() => undefined);
    return work;
  }

  /** The services as they would be with an unsaved change. Shares nothing with the running ones but the queue at the voice server. */
  private async draft(service: ServiceId, change: unknown): Promise<Running> {
    if (change === undefined || change === null) return this.build(this.now.setup);
    return this.build(resolveSetup(this.cfg, await applyChange(this.cfg, this.saved, { [service]: change }, this.listed)));
  }

  /** Runs `work` and turns whatever happens into a sentence. */
  private async outcome<T extends object>(work: (since: () => number) => Promise<T & { message: string }>, signal: AbortSignal, empty: T): Promise<T & ServiceOutcome> {
    const start = performance.now();
    const since = (): number => Math.round(performance.now() - start);
    try {
      return { ok: true, ...(await work(since)), ms: since() };
    } catch (err) {
      if (signal.aborted) throw new HttpError(499, 'client went away');
      if (!(err instanceof HttpError)) console.error(`[services] ${errorText(err)}`);
      const known = err instanceof ServiceError ? { code: err.code, ...(err.detail ? { detail: err.detail } : {}) } : {};
      return { ...empty, ok: false, message: err instanceof HttpError ? err.message : 'That did not work, for a reason inside the game server.', ...known, ms: since() };
    } finally {
      // Every address that was tried has left a queue behind.
      for (const [address, lane] of this.lanes) if (lane.idle && address !== this.now.setup.tts.address) this.lanes.delete(address);
    }
  }

  private static role(v: unknown): AiRole | undefined {
    return AI_ROLES.find((r) => r === v);
  }

  private static off(what: string): ServiceError {
    return new ServiceError('off', `${what} are off. Pick a provider first.`, { status: 400 });
  }

  async test(body: Record<string, unknown>, signal: AbortSignal): Promise<ServiceOutcome> {
    if (body.service === 'tts') return this.sample({ ...body, fresh: true }, signal);
    if (body.service !== 'llm' && body.service !== 'stt') throw new HttpError(400, 'service must be llm, tts or stt');
    const service = body.service;
    return this.outcome<Record<string, unknown>>(async (since) => {
      const run = await this.draft(service, body.draft);
      if (service === 'llm') {
        const llm: LlmService = run.llm.for(Services.role(body.role) ?? '');
        if (!llm.enabled) throw Services.off('Language models');
        // Reaches the provider and proves the key; also finds the model when none is picked.
        const model = await llm.probe(LIST_MS);
        const reply = await llm.chat({
          messages: [{ role: 'system', content: 'You are VESTA, the calm tactical AI of a station.' }, { role: 'user', content: 'Greet the Warden in one short sentence.' }],
          json: false, think: false, maxTokens: 80, temperature: 0.7, timeoutMs: TEST_MS, tag: 'test',
        }, signal);
        // LM Studio answers with the model it has, whatever it is asked for.
        const other = llm.isListed(model) ? '' : ` Its list has no model called "${model}", though: it may have used another one.`;
        const left = llm.freeLeft === undefined ? '' : ` ${llm.freeLeft === 0 ? 'No free requests are' : count(llm.freeLeft, 'free request').replace(/\.$/, llm.freeLeft === 1 ? ' is' : ' are')} left today.`;
        return { message: `${llm.slot.preset.label} answered in ${seconds(since())}.${other}${left}`, reply: reply.text, model };
      }
      const { stt } = run;
      if (stt.slot.preset.kind === 'browser') throw new ServiceError('browser', 'The browser does this itself; it is tested there.', { status: 400 });
      if (!stt.enabled) throw Services.off('Speech recognition services');
      if (typeof body.audio !== 'string') {
        await stt.probe(LIST_MS);
        return { message: `${stt.slot.preset.label} answers. Record a few words to hear what it understands.` };
      }
      const { text } = await stt.transcribe(Buffer.from(body.audio, 'base64'), typeof body.audioType === 'string' ? body.audioType : 'audio/webm', signal);
      return { message: text ? `${stt.slot.preset.label} understood you in ${seconds(since())}.` : `${stt.slot.preset.label} answered, but heard no words. Speak a little longer.`, transcript: text };
    }, signal, {});
  }

  /** One line as one speaker, maybe with a voice that is not saved. */
  async sample(body: Record<string, unknown>, signal: AbortSignal): Promise<ServiceOutcome & { audio?: string }> {
    const speaker = typeof body.speaker === 'string' ? body.speaker : 'vesta';
    const text = typeof body.text === 'string' ? body.text.slice(0, 500) : 'The lights are on, Warden. All ten cores are home.';
    return this.outcome<{ audio?: string }>(async (since) => {
      const draft = body.voice === undefined ? body.draft : { ...rec(body.draft), cast: { ...rec(rec(body.draft).cast), [speaker]: body.voice } };
      const { tts } = await this.draft('tts', draft);
      if (tts.setup.preset.kind === 'browser') throw new ServiceError('browser', 'The browser speaks itself; it is tested there.', { status: 400 });
      if (!tts.enabled) throw Services.off('Voices');
      const speech = await tts.speak(text, speaker, typeof body.cue === 'string' ? body.cue : undefined, signal, { fresh: body.fresh === true });
      return { message: `${tts.setup.preset.label} spoke in ${seconds(since())}.`, audio: speech.audio.toString('base64') };
    }, signal, {});
  }

  models(body: Record<string, unknown>, signal: AbortSignal): Promise<ModelList> {
    const { service } = body;
    if (service !== 'llm' && service !== 'tts' && service !== 'stt') throw new HttpError(400, 'service must be llm, tts or stt');
    return this.outcome<Pick<ModelList, 'models' | 'suggested'>>(async () => {
      const run = await this.draft(service, body.draft);
      const one = service === 'llm' ? run.llm.for(Services.role(body.role) ?? '') : run[service];
      if (!one.enabled) throw Services.off('These services');
      const models = await one.models(LIST_MS);
      if (this.listed.size > 10 * MOST_LISTED) this.listed.clear();
      for (const m of models) this.listed.add(m.id);
      const suggested = service === 'llm' ? (one as LlmService).suggest(models) : undefined;
      return { message: models.length ? listed(models.length, 'model') : 'The provider lists no models. Type the name instead.', models, ...(suggested ? { suggested } : {}) };
    }, signal, { models: [] });
  }

  voices(body: Record<string, unknown>, signal: AbortSignal): Promise<VoiceList> {
    const fallback = this.now.setup.tts.cast;
    return this.outcome<Pick<VoiceList, 'voices' | 'cast'>>(async () => {
      const { tts } = await this.draft('tts', body.draft);
      if (!tts.enabled) throw Services.off('Voices');
      try {
        const voices = await tts.voices(LIST_MS);
        return { message: voices.length ? listed(voices.length, 'voice') : 'The server lists no voices. Type a name instead.', voices, cast: castFrom(tts.casting, voices) };
      } catch (err) {
        // A key may be allowed to speak but not to list. The stock voices are known.
        const voices = stockVoices(tts.casting);
        if (!(err instanceof ServiceError) || err.code !== 'plan' || !voices.length) throw err;
        console.warn(`[services] voices not listed: ${logText(err)}`);
        return { message: 'This key may not list the voices of the account. These are the stock ones.', voices, cast: castFrom(tts.casting, voices) };
      }
    }, signal, { voices: [], cast: fallback });
  }

  async close(): Promise<void> {
    await this.saving;
    await this.usage.flush();
  }
}

const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}.`;
const listed = (n: number, what: string): string => (n >= MOST_LISTED ? `More than ${n} ${what}s: these are the first. Type the name if yours is missing.` : count(n, what));
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} seconds`;
