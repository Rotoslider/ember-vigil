/**
 * Where a service lives and what may be sent there. Every request to a provider goes through `Upstream.send`, the only
 * place where a key is put on a request: it goes to the origin it was saved for, never over plain http to a public
 * address, and never along a redirect. Every answer is read through `Upstream.body`, which stops at a limit.
 */
import dns from 'node:dns';
import { request as httpRequest } from 'node:http';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Readable } from 'node:stream';
import type { ServiceWhere } from '../src/core/ai';
import { bareKey } from '../src/core/keys';
import { explainNetwork, noAnswer, providerSaid, ServiceError, type Clean, type Upset } from './errors';
import { deadline, isTimeout, readSome } from './http';
import { hasUnseen, visible } from './text';

const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8, 'ipv4');
loopback.addAddress('0.0.0.0', 'ipv4');
loopback.addAddress('::1', 'ipv6');
loopback.addAddress('::', 'ipv6');
const homeRange = new BlockList();
homeRange.addSubnet('10.0.0.0', 8, 'ipv4');
homeRange.addSubnet('172.16.0.0', 12, 'ipv4');
homeRange.addSubnet('192.168.0.0', 16, 'ipv4');
homeRange.addSubnet('169.254.0.0', 16, 'ipv4');
homeRange.addSubnet('fc00::', 7, 'ipv6');
homeRange.addSubnet('fe80::', 10, 'ipv6');

type Reach = Exclude<ServiceWhere, 'browser'>;

/** IPv4 inside IPv6 ("::ffff:10.0.0.1", which a URL turns into "::ffff:a00:1") counts as the IPv4 address. */
function unmap(ip: string): string {
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
  if (dotted) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
  if (!hex) return ip;
  const [a, b] = [parseInt(hex[1], 16), parseInt(hex[2], 16)];
  return `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`;
}

export function ipReach(address: string): Reach {
  const ip = unmap(address.replace(/^\[|\]$/g, '').replace(/%.*$/, ''));
  const family = isIP(ip) === 6 ? 'ipv6' : 'ipv4';
  if (loopback.check(ip, family)) return 'computer';
  return homeRange.check(ip, family) ? 'network' : 'internet';
}

export const isLoopbackIp = (ip: string | undefined): boolean => ip !== undefined && isIP(unmap(ip)) !== 0 && ipReach(ip) === 'computer';

/** By name only, without asking anybody: good enough to say where a service runs, not to decide about a key. */
export function hostReach(hostname: string): Reach {
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (isIP(host)) return ipReach(host);
  if (host === 'localhost' || host.endsWith('.localhost')) return 'computer';
  if (!host.includes('.') || /\.(local|lan|home|internal|home\.arpa)$/.test(host)) return 'network';
  return 'internet';
}

export function reachOf(address: string): Reach {
  try {
    return hostReach(new URL(address).hostname);
  } catch {
    return 'internet';
  }
}

export function originOf(address: string): string {
  try {
    return new URL(address).origin;
  } catch {
    return '';
  }
}

/** Looking a name up is outside the deadline of a request and can take many seconds on a home network. */
const LOOKUP_MS = 2000;

async function addressesOf(host: string): Promise<dns.LookupAddress[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(`looking up ${host} took too long`), { code: 'ETIMEDOUT' })), LOOKUP_MS);
  });
  try {
    return await Promise.race([dns.promises.lookup(host, { all: true }), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** By the address alone: true, false, or 'ask' for a home name, where the addresses behind it decide. */
function keyMayGo(address: string): boolean | 'ask' {
  const url = new URL(address);
  if (url.protocol === 'https:') return true;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) return ipReach(host) !== 'internet';
  if (host === 'localhost') return true;
  return hostReach(host) === 'internet' ? false : 'ask';
}

/**
 * May a key be saved for this address? https always; http only when the host is this computer or in a private range. A name that
 * nobody knows at the moment passes (the other computer may be off): it is looked at again whenever the key is sent.
 */
export async function keyMayTravel(address: string): Promise<boolean> {
  const may = keyMayGo(address);
  if (may !== 'ask') return may;
  const found = await addressesOf(new URL(address).hostname).catch(() => null);
  return !found || (found.length > 0 && found.every((a) => ipReach(a.address) !== 'internet'));
}

/**
 * fetch for a key on its way to a home name over plain http. The connection uses the very addresses that were checked: with fetch the
 * name would be looked up a second time, and the answer may have changed. (fetch cannot be told an address without losing the name.)
 */
async function fetchAtHome(url: string, init: RequestInit, leaving?: () => void): Promise<Response> {
  const { signal, ...rest } = init;
  const req = new Request(url, rest); // turns a form into bytes and names its type
  const body = Buffer.from(await req.arrayBuffer());
  const lookup: LookupFunction = (host, opts, done) => {
    addressesOf(host).then((found) => {
      if (!found.length || found.some((a) => ipReach(a.address) === 'internet')) throw new ServiceError('https', httpsMessage(url), { status: 502 });
      leaving?.();
      if (opts.all) (done as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, found);
      else done(null, found[0].address, found[0].family);
    }).catch((err: NodeJS.ErrnoException) => done(err, '', 0));
  };
  return new Promise((resolve, reject) => {
    const out = httpRequest(url, {
      method: req.method, headers: { ...Object.fromEntries(req.headers), ...(body.length ? { 'content-length': body.length } : {}) }, lookup, agent: false,
    }, (res) => {
      signal?.addEventListener('abort', () => res.destroy(signal.reason as Error), { once: true });
      const status = res.statusCode ?? 502;
      const headers = new Headers();
      for (const [k, v] of Object.entries(res.headers)) if (v !== undefined) headers.set(k, String(v));
      const none = status === 204 || status === 205 || status === 304;
      if (none) res.resume();
      resolve(new Response(none ? null : (Readable.toWeb(res) as ReadableStream), { status, headers }));
    });
    signal?.addEventListener('abort', () => out.destroy(signal.reason as Error), { once: true });
    out.on('error', (err) => reject(signal?.aborted ? signal.reason : err));
    out.end(body);
  });
}

/** Where a redirect leads. */
function target(location: string | null, from: string): URL | null {
  try {
    return location ? new URL(location, from) : null;
  } catch {
    return null;
  }
}

/** Ends of addresses that people copy out of examples; the adapters add them. */
const ENDPOINTS = /\/(chat\/completions|completions|messages|models|responses|audio\/speech|audio\/transcriptions|audio\/voices)$/;

/**
 * What a player typed, as a base address; `version` is added when there is no path at all
 * ("http://box:1234"). A `whole` address already ends in the endpoint.
 */
export function tidyAddress(typed: string, opts: { version?: string; whole?: boolean } = {}): string {
  const wrong = (message: string): ServiceError => new ServiceError('address', message, { status: 400 });
  let text = typed.trim();
  if (!text) throw wrong('Enter the address of the service.');
  if (/^https?(?:\/|:(?!\/\/)(?!\d))/i.test(text)) throw wrong('The address must start with http:// or https://.'); // "http//box": the browser would look for a computer called "http"
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = /^(\[[^\]]*\]|[^/:?#]*)/.exec(text)?.[0] ?? '';
    text = `${hostReach(host) === 'internet' ? 'https' : 'http'}://${text}`;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw wrong('That is not an address. It looks like http://192.168.1.20:1234 or https://example.com/v1.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw wrong('The address must start with http:// or https://.');
  if (url.username || url.password) throw wrong('Leave the name and password out of the address. A key goes into the key field.');
  if (url.search || url.hash) throw wrong('Leave out everything from the question mark on. A key goes into the key field.');
  let pathname = url.pathname.replace(/\/+$/, '');
  if (!opts.whole) {
    pathname = pathname.replace(ENDPOINTS, '').replace(/(\/v\d+)\1+$/, '$1'); // "/v1/v1": the usual ending pasted behind an address that had it
  }
  return url.origin + (pathname || (opts.version ?? ''));
}

/** Printable, unbroken text; anything else cannot go into a header, and fetch would quote it in its error. */
export function tidyKey(typed: string): string {
  const key = bareKey(typed);
  if (!/^[\x21-\x7e]{1,512}$/.test(key)) {
    throw new ServiceError('key', 'That is not a key: it has spaces, line breaks or special characters in it, or it is far too long. Copy it again.', { status: 400 });
  }
  return key;
}

export { isKeyLike, isKeyShaped, WRONG_FIELD } from '../src/core/keys';

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Things that look like a key, for providers that quote one in part ("sk-ab***yz"). Only for error texts: names of voices match too. */
const KEY_LIKE = /\b(?:sk|pk|rk|gsk|xai|key|tok)[-_][\w*.\u2026-]{6,}|\bAIza[\w*.\u2026-]{6,}|\b(?:Bearer|Token)\s+[\w*.~+/=\u2026-]{8,}/gi;
const HIDDEN = '[key]';
export const WITHHELD = 'What the provider said is not shown, because it repeats the key.';
/** Shorter pieces of a key are not looked for: they turn up in ordinary words. */
const PIECE = 8;

const bare = (text: string): string => text.replace(/[^a-z0-9]/gi, '').toLowerCase();
const windows = (text: string, size: number): Set<string> => new Set(Array.from({ length: Math.max(0, text.length - size + 1) }, (_, i) => text.slice(i, i + size)));
const has = (text: string, pieces: ReadonlySet<string>, size: number): boolean => {
  if (pieces.size) for (let i = 0; i + size <= text.length; i++) if (pieces.has(text.slice(i, i + size))) return true;
  return false;
};
const chr = (code: number): string => (code <= 0x10ffff ? String.fromCodePoint(code) : ' ');
/** Bytes written in hexadecimal, however they are set apart and wherever the first pair begins. */
const unhex = (text: string): string[] =>
  (text.replace(/\\x|0x|[^0-9a-z]/gi, '').match(/[0-9a-f]{16,}/gi) ?? []).flatMap((run) => [run, run.slice(1)].map((h) => Buffer.from(h.slice(0, h.length - (h.length % 2)), 'hex').toString('latin1')));

/** One key, and how to find it in what a provider sends back. */
class Secret {
  private seen: { pieces: Set<string>; reversed: Set<string>; base64: Set<string> } | undefined;

  constructor(private readonly key: string) {}

  /** Does the text hold a piece of the key: whole, spread out, backwards, or in a usual encoding? */
  inside(text: string): boolean {
    const { key } = this;
    if (key.length < PIECE) return false;
    this.seen ??= {
      pieces: windows(bare(key), PIECE),
      reversed: windows([...bare(key)].reverse().join(''), PIECE),
      // The key may begin at any of three places in a group of base64; its first and last letters depend on the neighbours.
      base64: new Set([0, 1, 2].flatMap((off) => [...windows(Buffer.concat([Buffer.alloc(off), Buffer.from(key)]).toString('base64').slice(Math.ceil((off * 8) / 6), Math.floor(((off + key.length) * 8) / 6)), 10)])),
    };
    const { pieces, reversed, base64 } = this.seen;
    const plain = bare(text);
    if (has(plain, pieces, PIECE) || has(plain, reversed, PIECE)) return true;
    if (has(text.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, ''), base64, 10)) return true;
    const decoded = [
      text.replace(/%([0-9a-f]{2})/gi, (_, h: string) => chr(parseInt(h, 16))),
      text.replace(/\\u([0-9a-f]{4})|&#x([0-9a-f]{1,6});?|&#(\d{1,7});?/gi, (_, u?: string, x?: string, d?: string) => chr(d ? Number(d) : parseInt(u ?? x ?? '20', 16))),
      ...unhex(text),
    ];
    return decoded.some((t) => t !== text && has(bare(t), pieces, PIECE));
  }

  /** An error text without the key. What cannot be cut out cleanly takes the whole text with it. */
  scrub(text: string): string {
    const { key } = this;
    let out = text;
    if (key && key.length < PIECE) out = out.replace(new RegExp(`(?<![\\w-])${escapeRe(key)}(?![\\w-])`, 'g'), HIDDEN);
    else if (key) {
      const forms = [key, encodeURIComponent(key), JSON.stringify(key).slice(1, -1), Buffer.from(key).toString('base64').replace(/=+$/, '')];
      for (const form of new Set(forms)) out = out.split(form).join(HIDDEN);
      const hit = new Uint8Array(out.length);
      for (let i = 0; i + PIECE <= key.length; i++) {
        const piece = key.slice(i, i + PIECE);
        for (let at = out.indexOf(piece); at >= 0; at = out.indexOf(piece, at + 1)) hit.fill(1, at, at + PIECE);
      }
      if (hit.includes(1)) {
        let masked = '';
        for (let i = 0; i < out.length; i++) if (!hit[i]) masked += out[i]; else if (!hit[i - 1]) masked += HIDDEN;
        out = masked;
      }
    }
    out = out.replace(KEY_LIKE, HIDDEN);
    return this.inside(out) ? WITHHELD : out;
  }

  /** For names that go back to the provider and must not be changed: a name with a real key in it is left out instead. */
  taints(name: string): boolean {
    return this.key.length >= 16 ? this.inside(name) : this.key.length >= 12 && name.includes(this.key);
  }
}

export const scrub = (text: string, key: string): string => new Secret(key).scrub(text);

/** Only the whole key: for text a model wrote, which has to stay as it is otherwise. */
export const withoutKey = (text: string, key: string): string => (key.length >= PIECE ? text.split(key).join(HIDDEN) : text);

/** How much of an answer is read. More than any provider sends, and little enough for a family computer. */
export const MOST = { json: 8 * 1024 * 1024, sound: 64 * 1024 * 1024 } as const;
/** Entries of a model or voice list. The longest known has about 500. */
export const MOST_LISTED = 2000;

export type KeyHeader = 'bearer' | 'xi-api-key' | 'x-goog-api-key';

export interface UpstreamOptions {
  address: string;
  key: string;
  /** The origin the key was entered for. The key stays here if the address is another one. */
  keyOrigin: string;
  keyHeader?: KeyHeader;
  /** Sent with every request, also when only a list is read. */
  headers?: Record<string, string>;
  /** The address is the provider's own and cannot be edited. */
  fixed?: boolean;
  /** For messages: how the player knows this service. */
  label: string;
  /** Status of our own answer when it fails: 502 for the language model, 503 for speech and hearing. */
  failStatus: number;
}

export class Upstream {
  readonly address: string;
  readonly label: string;
  readonly hasKey: boolean;
  private readonly key: string;
  private readonly secret: Secret;

  constructor(private readonly opts: UpstreamOptions) {
    this.address = opts.address;
    this.label = opts.label;
    this.key = opts.key && opts.keyOrigin === originOf(opts.address) ? opts.key : '';
    this.hasKey = this.key !== '';
    this.secret = new Secret(this.key);
  }

  get upset(): Upset {
    return { label: this.label, address: this.address, hasKey: this.hasKey, status: this.opts.failStatus, online: reachOf(this.address) === 'internet', ...(this.opts.fixed ? { fixed: true } : {}), scrub: (t) => this.scrub(t) };
  }

  scrub(text: string): string {
    return this.secret.scrub(text);
  }

  /** The provider's words, ready for the `detail` of an error. */
  said(text: string): Clean {
    return providerSaid(this.upset, text);
  }

  /** A name from a provider's list, or null when it cannot be offered. The id stays as it is: it is sent back. */
  listed<T extends { id: string; label: string; note?: string }>(row: T): T | null {
    if (!row.id || row.id.length > 500 || hasUnseen(row.id) || this.secret.taints(row.id)) return null;
    const show = (text: string): string => (this.secret.taints(text) ? '' : visible(text).slice(0, 200));
    const note = row.note && show(row.note);
    const { note: _, ...rest } = row;
    return { ...rest, label: show(row.label) || row.id.slice(0, 200), ...(note ? { note } : {}) } as T;
  }

  cleanReply(text: string): string {
    return withoutKey(text, this.key);
  }

  private headers(): Record<string, string> {
    if (!this.key) return {};
    const how = this.opts.keyHeader ?? 'bearer';
    return how === 'bearer' ? { Authorization: `Bearer ${this.key}` } : { [how]: this.key };
  }

  /**
   * One request to `path` under the address (or to `path` itself when it is a whole address). Throws a ServiceError when
   * nothing answers; any HTTP answer is returned. Aborts of `signal` are thrown as they are. `leaving` is called when all checks are
   * passed and the request really goes out: that is what is counted.
   */
  async send(path: string, init: RequestInit = {}, signal?: AbortSignal, leaving?: () => void): Promise<Response> {
    let url = /^https?:/.test(path) ? path : this.address + path;
    const keyed = this.hasKey;
    const status = this.opts.failStatus;
    if (keyed && originOf(url) !== this.opts.keyOrigin) throw new ServiceError('address', 'The key belongs to another address and was not sent.', { status });
    const may = keyed ? keyMayGo(url) : true;
    if (!may) throw new ServiceError('https', httpsMessage(url), { status });
    const all: RequestInit = {
      ...init,
      headers: { ...this.opts.headers, ...(init.headers as Record<string, string> | undefined), ...this.headers() },
      redirect: 'manual',
      ...(signal ? { signal } : {}),
    };
    signal?.throwIfAborted();
    if (may !== 'ask') leaving?.();
    for (let hops = 0; ; hops++) {
      let res: Response;
      try {
        res = await (may === 'ask' ? fetchAtHome(url, all, leaving) : fetch(url, all));
      } catch (err) {
        throw isTimeout(err) ? err : explainNetwork(err, this.upset); // the caller knows how long it waited
      }
      if (res.status < 300 || res.status >= 400 || res.status === 304) return res;
      res.body?.cancel().catch(() => undefined);
      // Another address was not chosen by the player, who may be about to talk into it. Within the same one, a request without a key may go on.
      const next = target(res.headers.get('location'), url);
      const goOn = !keyed && hops < 3 && next?.origin === originOf(url) && ((init.method ?? 'GET') === 'GET' || res.status === 307 || res.status === 308);
      if (!next || !goOn) {
        throw new ServiceError('redirect', `${this.label} sent the request on to another address. ${keyed ? 'The key was not sent there.' : 'The game did not follow.'} Check the address.`, { status, detail: this.said(`${res.status} ${next?.origin ?? ''}`) });
      }
      url = next.href;
    }
  }

  /** The body of an answer, up to `limit` bytes. */
  async body(res: Response, limit: number): Promise<Buffer> {
    const { data, cut } = await readSome(res, limit);
    if (cut) throw new ServiceError('address', `${this.label} sent far more than the game asked for. ${this.opts.fixed ? 'Try again later.' : 'Is this the right address?'}`, { status: this.opts.failStatus });
    return data;
  }

  /** The body as JSON; undefined when it is something else. An answer that breaks off or stalls is an error of its own. */
  async json(res: Response, limit: number = MOST.json): Promise<unknown> {
    const data = await this.body(res, limit);
    try {
      return JSON.parse(data.toString('utf8')) as unknown;
    } catch {
      return undefined;
    }
  }

  /** A GET with a JSON answer; every failure is a ServiceError. */
  async getJson(path: string, timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
    try {
      const res = await this.send(path, {}, deadline(timeoutMs, signal));
      if (!res.ok) throw await ServiceError.from(res, this.upset);
      const body = await this.json(res);
      if (body === undefined) throw new ServiceError('address', `Something answered at ${this.address}, but it is not the kind of service the game expects. Check the address.`, { status: this.opts.failStatus });
      return body;
    } catch (err) {
      throw isTimeout(err) ? noAnswer(this.upset, timeoutMs) : explainNetwork(err, this.upset, timeoutMs);
    }
  }
}

export const httpsMessage = (address: string): string =>
  `A key is only sent over a secure connection outside your home. ${originOf(address)} is not secure: use the address that starts with https://.`;
