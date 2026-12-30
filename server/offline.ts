import type { Settings } from "../shared/schemas.js";
export const offline = process.env.AMANUENSIS_OFFLINE === "1";
export function loopback(value: string) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}
export function offlineSettings(saved: Settings): Settings {
  const backends = saved.backends.filter((b) => b.kind === "demo" || ((b.kind === "openai" || b.kind === "ollama") && loopback(b.baseUrl)));
  if (!backends.length) backends.push({ id: "demo", kind: "demo", label: "Demo (offline)", command: "", baseUrl: "", model: "", apiKey: "" });
  const pick = (id?: string) => backends.find((b) => b.id === id)?.id ?? backends.find((b) => b.kind === "demo")?.id ?? backends[0].id;
  return {
    ...saved,
    offline: true,
    backends,
    roles: {
      writer: pick(saved.roles.writer),
      researcher: pick(saved.roles.researcher),
      watcher: pick(saved.roles.watcher),
      figures: pick(saved.roles.figures ?? saved.roles.writer),
    },
    watch: { ...saved.watch, mode: "off", autoFactCheck: false },
    search: { provider: "none", baseUrl: "", apiKey: "", scholarly: "off" },
  };
}
export function isolate() {
  // All HTTP model clients and scholarly fetches pass through the same boundary.
  const original = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!loopback(url)) return Promise.reject(Error("External requests are disabled offline."));
    return original(input, { ...init, redirect: "error" });
  };
}
