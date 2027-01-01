// A real server for the tests of pictures on the web. The name "pictures.test" stands for an
// outside site: it looks up to a public address, so the guard on outside requests checks it as
// it would any other, and only the connection itself is led to the stand-in on this computer.
import dns from "node:dns";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const OUTSIDE = "pictures.test";
type Found = { address: string; family: number }[];
type Lookup = (host: string, options: object, done: (err: Error | null, found: Found) => void) => void;

const lookup = dns.lookup as unknown as Lookup;
const pretend: Lookup = (host, options, done) => (host === OUTSIDE ? done(null, [{ address: "93.184.215.14", family: 4 }]) : lookup(host, options, done));
dns.lookup = pretend as unknown as typeof dns.lookup;

const request = http.request as unknown as (url: URL, options: { lookup?: Lookup }) => http.ClientRequest;
http.request = ((url: URL, options: { lookup?: Lookup }) => {
  const guard = options?.lookup;
  if (!(url instanceof URL) || url.hostname !== OUTSIDE || !guard) return request(url, options);
  return request(url, {
    ...options,
    lookup: (host, o, done) => guard(host, { ...o, all: true }, (err) => done(err, (o as { all?: boolean }).all ? [{ address: "127.0.0.1", family: 4 }] : ("127.0.0.1" as unknown as Found))),
  });
}) as unknown as typeof http.request;
syncBuiltinESMExports();

const root = mkdtempSync(join(tmpdir(), "amanuensis-pictures-"));
const docs = join(root, "documents");
mkdirSync(docs);
writeFileSync(
  join(root, "settings.json"),
  JSON.stringify({
    backends: [{ id: "demo", kind: "demo", label: "Demo", model: "", baseUrl: "", command: "", apiKey: "" }],
    roles: { watcher: "demo", writer: "demo", researcher: "demo" },
    search: { provider: "none" },
    watch: { mode: "off" },
  }),
);
Object.assign(process.env, { AMANUENSIS_DOCS: docs, AMANUENSIS_DATA: root, PORT: "0" });
await import("../server/index.js");
