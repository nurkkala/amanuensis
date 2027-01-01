import {publicWeb} from "../privacy.js";
// Polite HTTP for the scholarly services: one request at a time per service, spaced as
// each asks, cached, timed out, and left alone for a while after it says "slow down".
import { guardedFetch } from "../net-guard.js";

/** Deliberately generic: says what kind of client this is, not who is using it. */
export const CLIENT = "writing-assistant/1.0 (desktop app)";

interface Limits {
  /** Least time between the starts of two requests. */
  gapMs: number;
}

const SERVICES = {
  // Public pool: 1 list query a second and 5 single records a second, one at a time.
  "crossref-list": { gapMs: 1100 },
  crossref: { gapMs: 250 },
  // "Incorporate a 3 second delay in your code."
  arxiv: { gapMs: 3100 },
  // At most 3 requests a second without a key.
  pubmed: { gapMs: 400 },
  // A daily allowance shared by the network address; no key needed for light use.
  openalex: { gapMs: 200 },
  doi: { gapMs: 300 },
  openlibrary: { gapMs: 1000 },
} satisfies Record<string, Limits>;

export type Service = keyof typeof SERVICES;

const queues = new Map<Service, Promise<void>>();
const lastStart = new Map<Service, number>();
const pausedUntil = new Map<Service, number>();

const DAY = 24 * 3600_000;
const cache = new Map<string, { at: number; body: string }>();
const MAX_CACHE = 500;

export class ServiceError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

const NAMES: Record<Service, string> = { "crossref-list": "Crossref", crossref: "Crossref", arxiv: "arXiv", pubmed: "PubMed", openalex: "OpenAlex", doi: "doi.org", openlibrary: "Open Library" };

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const t = setTimeout(done, ms);
    function done() {
      signal?.removeEventListener("abort", stop);
      resolve();
    }
    function stop() {
      clearTimeout(t);
      reject(signal!.reason);
    }
    signal?.addEventListener("abort", stop, { once: true });
  });

/** GET a service's URL as text. Errors read as sentences the author can act on. */
export async function get(service: Service, url: string, opts: { accept?: string; signal?: AbortSignal; timeoutMs?: number } = {}): Promise<string> {
  const key = `${opts.accept ?? ""} ${url}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.body;
  const name = NAMES[service];

  // Before queueing, so that a lookup nobody approves never holds up the ones behind it.
  await publicWeb("Scholarly lookup", url, opts.signal);

  // Wait for our turn. The queue moves on whether or not a request succeeds.
  const before = queues.get(service) ?? Promise.resolve();
  let release = () => {};
  queues.set(
    service,
    before.then(() => new Promise<void>((r) => (release = r))),
  );
  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 20_000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
  try {
    await before;
    signal.throwIfAborted();
    // The same request may have been answered while we queued.
    const now = cache.get(key);
    if (now && Date.now() - now.at < DAY) return now.body;
    const paused = (pausedUntil.get(service) ?? 0) - Date.now();
    if (paused > 0) throw new ServiceError(`${name} asked for a pause; try again ${paused > 3600_000 ? "later today" : `in ${Math.ceil(paused / 60_000)} min`}.`, 429);
    await sleep(Math.max(0, (lastStart.get(service) ?? 0) + SERVICES[service].gapMs - Date.now()), signal);
    lastStart.set(service, Date.now());
    const res = await fetch(url, { signal, headers: { "user-agent": CLIENT, ...(opts.accept ? { accept: opts.accept } : {}) } });
    if (res.status === 429 || res.status === 503) {
      const after = Number(res.headers.get("retry-after"));
      const wait = after > 0 ? after * 1000 : service === "openalex" ? 3600_000 : 60_000;
      pausedUntil.set(service, Date.now() + Math.min(wait, DAY));
      throw new ServiceError(`${name} is busy (${res.status}); try again shortly.`, res.status);
    }
    if (!res.ok) throw new ServiceError(res.status === 404 ? `${name} has no record of that.` : `${name} returned ${res.status}.`, res.status);
    const body = await res.text();
    cache.set(key, { at: Date.now(), body });
    if (cache.size > MAX_CACHE) cache.delete(cache.keys().next().value!);
    return body;
  } catch (err) {
    if (opts.signal?.aborted) throw err;
    if (timeout.aborted) throw new ServiceError(`${name} took too long to answer.`);
    if (err instanceof ServiceError) throw err;
    throw new ServiceError(`Couldn't reach ${name} (${(err as Error).message}).`);
  } finally {
    // If we gave up while queueing, our slot opens as soon as the one before is done.
    void before.then(() => release());
  }
}

export async function getJson<T>(service: Service, url: string, opts: Parameters<typeof get>[2] = {}): Promise<T> {
  const body = await get(service, url, { accept: "application/json", ...opts });
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new ServiceError(`${NAMES[service]} sent something unreadable.`);
  }
}

// ---------------------------------------------------------------- arbitrary web pages

const MAX_PAGE = 4_000_000;

/** Fetch a public web page, checking every redirect, and stop reading at a sensible size. */
export async function fetchPage(url: string, signal?: AbortSignal, timeoutMs = 12_000): Promise<{ url: string; type: string; body: string }> {
  const limit = AbortSignal.timeout(timeoutMs);
  const both = signal ? AbortSignal.any([signal, limit]) : limit;
  const res = await guardedFetch(url, { signal: both, maxRedirects: 8, headers: { "user-agent": CLIENT, accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5" } });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !/text|html|xml|json/.test(type)) {
    await res.body?.cancel();
    throw new Error(res.ok ? `Unsupported content type ${type}` : `The page returned ${res.status}.`);
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (res.body)
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      chunks.push(chunk);
      size += chunk.length;
      if (size > MAX_PAGE) break;
    }
  const bytes = Buffer.concat(chunks);
  const charset = type.match(/charset=["']?([\w-]+)/i)?.[1] ?? bytes.subarray(0, 2048).toString("latin1").match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ?? "utf-8";
  let body: string;
  try {
    body = new TextDecoder(charset).decode(bytes);
  } catch {
    body = bytes.toString("utf8");
  }
  return { url: res.url || url, type, body };
}
