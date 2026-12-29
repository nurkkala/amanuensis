import http from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { refusal } from "./local-only.js";
import { guardedFetch, isPrivateAddress } from "./net-guard.js";
import type { BackendConfig, Roles } from "../shared/schemas.js";
import { backendIdFor } from "../shared/schemas.js";
import { repairRoles } from "./settings.js";
import { checkSettings } from "./settings-check.js";

describe("which requests the server answers", () => {
  const ask = (headers: Record<string, string>, method = "GET", path = "/api/settings") => refusal({ method, path, headers });
  it("accepts the app itself, directly and through Vite", () => {
    for (const host of ["localhost:8787", "127.0.0.1:8787", "[::1]:8787", "localhost:5173", "localhost"]) {
      expect(ask({ host })).toBeNull();
      expect(ask({ host, origin: `http://${host}`, "sec-fetch-site": "same-origin" }, "PUT")).toBeNull();
    }
  });
  it("refuses other hosts, as in DNS rebinding", () => {
    for (const host of ["evil.example", "evil.example:8787", "localhost.evil.example", "127.0.0.1.nip.io:8787", "127.0.0.1@evil", "192.168.1.5:8787", "[::2]:8787", ""]) expect(ask({ host })).not.toBeNull();
    expect(ask({})).not.toBeNull();
  });
  it("refuses other origins, including other local ports", () => {
    for (const origin of ["https://evil.example", "http://localhost:3000", "null", "", "file://"]) expect(ask({ host: "localhost:8787", origin }, "PUT")).not.toBeNull();
  });
  it("refuses cross-site requests, but not a link to the app", () => {
    const h = { host: "localhost:8787", "sec-fetch-site": "cross-site" };
    expect(ask(h)).not.toBeNull();
    expect(ask({ ...h, "sec-fetch-site": "same-site" })).not.toBeNull();
    const nav = { ...h, "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };
    expect(ask(nav, "GET", "/")).toBeNull();
    expect(ask(nav, "GET", "/api/settings")).not.toBeNull();
    expect(ask(nav, "GET", "/API/settings")).not.toBeNull();
    expect(ask(nav, "POST", "/")).not.toBeNull();
  });
});

describe("private addresses", () => {
  it("knows them in every spelling", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "::", "::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:10.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::", "fe80::1", "fe80::1%en0", "fd00::1", "ff02::1", "::127.0.0.1", "nonsense"])
      expect(isPrivateAddress(ip), ip).toBe(true);
  });
  it("lets public ones through", () => {
    for (const ip of ["1.1.1.1", "172.32.0.1", "172.15.0.1", "100.128.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });
});

describe("guarded fetch", () => {
  let port = 0;
  const seen: http.IncomingHttpHeaders[] = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers);
    const to = (location: string) => res.writeHead(302, { location }).end();
    if (req.url === "/in") return void to("http://10.0.0.1/secret");
    if (req.url === "/in-by-name") return void to(`http://inside.test:${port}/ok`);
    if (req.url === "/file") return void to("file:///etc/passwd");
    if (req.url === "/loop") return void to("/loop");
    if (req.url === "/away") return void to(`http://other.test:${port}/ok`);
    if (req.url === "/gzip") return void res.writeHead(200, { "content-encoding": "gzip", "content-type": "text/plain" }).end(gzipSync("unpacked"));
    res.writeHead(200, { "content-type": "text/html" }).end("fine");
  });
  beforeAll(() => new Promise<void>((r) => server.listen(0, "127.0.0.1", () => ((port = (server.address() as AddressInfo).port), r()))));
  afterAll(() => void server.close());

  // Pretend the test server's address is public, and only 10.0.0.1 isn't.
  const opts = { resolve: async (h: string) => (h === "inside.test" ? ["127.0.0.1", "10.0.0.1"] : ["127.0.0.1"]), isBlocked: (ip: string) => ip === "10.0.0.1" };
  const get = (p: string, more = {}) => guardedFetch(`http://public.test:${port}${p}`, { ...opts, ...more });

  it("reads pages, unpacking them", async () => {
    expect(await (await get("/ok")).text()).toBe("fine");
    expect(await (await get("/gzip")).text()).toBe("unpacked");
  });
  it("refuses addresses and names that lead inside", async () => {
    for (const url of ["http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://localhost/", "http://a.localhost./", "http://printer.local/"]) await expect(guardedFetch(url), url).rejects.toThrow("local-network");
    await expect(guardedFetch("http://rebind.test/", { resolve: async () => ["1.1.1.1", "::1"] })).rejects.toThrow("local-network");
  });
  it("checks redirects too", async () => {
    await expect(get("/in")).rejects.toThrow("local-network");
    await expect(get("/in-by-name")).rejects.toThrow("local-network");
    await expect(get("/file")).rejects.toThrow("http(s)");
    await expect(get("/loop")).rejects.toThrow("redirects");
  });
  it("doesn't carry keys to another site, or read without end", async () => {
    seen.length = 0;
    await get("/away", { headers: { authorization: "secret", accept: "text/html" } });
    expect(seen.map((h) => h.authorization)).toEqual(["secret", undefined]);
    expect(seen[1].accept).toBe("text/html");
    await expect(get("/ok", { maxBytes: 2 }).then((r) => r.text())).rejects.toThrow();
  });
});

describe("settings", () => {
  const good = () => ({
    backends: [{ id: "demo", kind: "demo", label: "Demo (no AI)", model: "", baseUrl: "", apiKey: "••••", command: "" }],
    roles: { watcher: "demo", researcher: "demo", writer: "demo" },
    watch: { mode: "pauses", delayMs: 2500, autoFactCheck: true },
    search: { provider: "wikipedia", baseUrl: "", apiKey: "" },
  });
  it("accepts good settings and keeps fields it doesn't know", () => {
    expect(checkSettings({ ...good(), extra: { on: true } })).toMatchObject({ extra: { on: true } });
  });
  it("has the writer draw figures until another backend is chosen", () => {
    const roles = { watcher: "a", researcher: "a", writer: "b" };
    expect(backendIdFor(roles, "figures")).toBe("b");
    expect(backendIdFor({ ...roles, figures: "" }, "figures")).toBe("b");
    expect(backendIdFor({ ...roles, figures: "a" }, "figures")).toBe("a");
    const s = { backends: good().backends as BackendConfig[], roles: { watcher: "demo", researcher: "demo", writer: "gone", figures: "gone" } as Roles };
    repairRoles(s, () => "demo");
    expect(s.roles).toEqual({ watcher: "demo", researcher: "demo", writer: "demo" });
  });
  it("refuses nonsense", () => {
    const bad = (f: (s: any) => void) => {
      const s = good();
      f(s);
      expect(() => checkSettings(s)).toThrow("can't be used");
    };
    bad((s) => (s.backends = []));
    bad((s) => (s.backends[0].kind = "shell"));
    bad((s) => (s.backends[0].command = "claude\nrm"));
    bad((s) => (s.backends[0].command = "--version"));
    bad((s) => (s.backends[0].baseUrl = "file:///etc"));
    bad((s) => s.backends.push(s.backends[0]));
    bad((s) => delete s.roles);
    bad((s) => (s.watch.delayMs = "soon"));
    expect(() => checkSettings(undefined)).toThrow();
  });
});
