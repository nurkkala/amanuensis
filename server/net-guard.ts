import {publicWeb} from "./privacy.js";
// Reading pages from the web on a model's say-so: make sure "the web" can't turn out to be
// this machine or the local network, whether by address, by DNS, or by a redirect.
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";
import { pipeline, Readable, Transform } from "node:stream";
import zlib from "node:zlib";

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
  ["100::", 64], ["2001::", 23], ["2001:db8::", 32], ["3fff::", 20], ["5f00::", 16], ["64:ff9b:1::", 48],
  ["fc00::", 7], ["fe80::", 10], ["fec0::", 10], ["ff00::", 8],
] as const) blocked.addSubnet(net, bits, "ipv6");

/** The eight 16-bit groups of an IPv6 address. */
function groups(ip: string): number[] {
  let s = ip.split("%")[0];
  const v4 = s.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b, c, d] = v4.slice(1).map(Number);
    s = `${s.slice(0, v4.index)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split("::");
  const part = (p: string | undefined) => (p ? p.split(":").map((x) => parseInt(x, 16)) : []);
  const a = part(head);
  const b = part(tail);
  return tail === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill(0), ...b];
}

/** True for anything but an ordinary public address, including IPv4 addresses wrapped in IPv6. */
export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return blocked.check(ip, "ipv4");
  if (family !== 6) return true;
  const g = groups(ip);
  const v4 = (hi: number, lo: number) => isPrivateAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  if (g.slice(0, 5).every((x) => x === 0)) return g[5] === 0xffff ? v4(g[6], g[7]) : true; // ::, ::1, IPv4-mapped and -compatible
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return v4(g[1], g[2]); // 6to4
  return blocked.check(ip.split("%")[0], "ipv6");
}

export interface GuardOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
  maxRedirects?: number;
  /** Time for the request and its body, counted from when the author has approved it. */
  timeoutMs?: number;
  /** Give up on responses larger than this once unpacked. */
  maxBytes?: number;
  /** For tests. */
  resolve?: (host: string) => Promise<string[]>;
  isBlocked?: (ip: string) => boolean;
}

const REFUSED = "Refusing to read a local-network address.";

const resolveAll = (host: string) =>
  new Promise<string[]>((ok, no) => dnsLookup(host, { all: true }, (err, found: LookupAddress[]) => (err ? no(err) : ok(found.map((a) => a.address)))));

/**
 * GET a public web page. The address is checked at the moment of connecting, using the very
 * lookup the connection uses, and again for every redirect.
 */
export async function guardedFetch(url: string, opts: GuardOptions = {}): Promise<Response> {
  if(process.env.AMANUENSIS_OFFLINE==="1")throw Error("Network access is disabled offline.");
  await publicWeb("Open public page",url,opts.signal);
  if (opts.timeoutMs) {
    const limit = AbortSignal.timeout(opts.timeoutMs);
    opts = { ...opts, signal: opts.signal ? AbortSignal.any([opts.signal, limit]) : limit };
  }
  let at = new URL(url);
  let headers = { ...opts.headers };
  for (let hop = 0; ; hop++) {
    const res = await request(at, headers, opts);
    const status = res.statusCode ?? 0;
    const location = res.headers.location;
    if (![301, 302, 303, 307, 308].includes(status) || !location) {
      const out = toResponse(res, opts.maxBytes ?? 50_000_000);
      Object.defineProperty(out, "url", { value: at.href }); // where the redirects led
      return out;
    }
    res.destroy();
    if (hop >= (opts.maxRedirects ?? 5)) throw new Error("Too many redirects.");
    const next = new URL(location, at);
    // Keys and cookies are for the site they were meant for.
    if (next.origin !== at.origin) headers = Object.fromEntries(Object.entries(headers).filter(([k]) => /^(accept|accept-language|user-agent)$/i.test(k)));
    at = next;
  }
}

function request(url: URL, headers: Record<string, string>, opts: GuardOptions): Promise<http.IncomingMessage> {
  const isBlocked = opts.isBlocked ?? isPrivateAddress;
  return new Promise((ok, no) => {
    if (url.protocol !== "http:" && url.protocol !== "https:") return no(new Error("Only http(s) pages can be read."));
    const host = url.hostname.replace(/^\[|\]$/g, "");
    // An address written out in the URL never goes through the lookup below.
    if (isIP(host) && isBlocked(host)) return no(new Error(REFUSED));
    if (/(^|\.)(localhost|local|internal|home\.arpa)\.?$/i.test(host)) return no(new Error(REFUSED));
    const req = (url.protocol === "https:" ? https : http).request(url, {
      method: "GET",
      agent: false, // never reuse a connection that skipped the check
      signal: opts.signal,
      headers: { "accept-encoding": "gzip, deflate, br", ...headers },
      lookup: (name, o, done) => {
        (opts.resolve ?? resolveAll)(name).then(
          (ips) => {
            if (!ips.length) return done(new Error(`Couldn't find ${name}.`), []);
            if (ips.some(isBlocked)) return done(new Error(REFUSED), []);
            const found = ips.map((address) => ({ address, family: isIP(address) })).filter((a) => !o.family || o.family === "IPv4" || o.family === "IPv6" || a.family === o.family);
            if (!found.length) return done(new Error(`Couldn't find ${name}.`), []);
            if (o.all) done(null, found);
            else done(null, found[0].address, found[0].family);
          },
          (err: Error) => done(err, []),
        );
      },
    });
    req.on("response", ok);
    req.on("error", no);
    req.end();
  });
}

function toResponse(res: http.IncomingMessage, maxBytes: number): Response {
  const headers = new Headers();
  for (const [k, v] of Object.entries(res.headers)) for (const one of [v ?? []].flat()) headers.append(k, one);
  const status = res.statusCode ?? 502;
  if ([204, 205, 304].includes(status) || status < 200) {
    res.resume();
    return new Response(null, { status: status < 200 ? 502 : status, headers });
  }
  const encoding = (res.headers["content-encoding"] ?? "").toLowerCase();
  const unpack = encoding === "gzip" || encoding === "x-gzip" ? zlib.createGunzip() : encoding === "br" ? zlib.createBrotliDecompress() : encoding === "deflate" ? zlib.createInflate() : null;
  if (unpack) {
    headers.delete("content-encoding");
    headers.delete("content-length");
  }
  let size = 0;
  const cap = new Transform({
    transform(chunk: Buffer, _enc, next) {
      size += chunk.length;
      if (size > maxBytes) next(new Error("It's too large to read."));
      else next(null, chunk);
    },
  });
  const swallow = () => {}; // the reader of the body sees the error
  if (unpack) pipeline(res, unpack, cap, swallow);
  else pipeline(res, cap, swallow);
  return new Response(Readable.toWeb(cap) as ReadableStream<Uint8Array<ArrayBuffer>>, { status, statusText: res.statusMessage, headers });
}
