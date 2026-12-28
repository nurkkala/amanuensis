import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import type { BackendConfig, Role, Settings } from "../shared/schemas.js";
import { ClaudeCliBackend, CodexCliBackend } from "./backends/cli.js";
import { DemoBackend } from "./backends/demo.js";
import { OllamaBackend, OpenAICompatBackend } from "./backends/http.js";
import { TracedBackend } from "./backends/traced.js";
import type { Backend } from "./backends/types.js";
import { writeFileAtomic } from "./fs-safe.js";
import { checkSettings } from "./settings-check.js";

export const DATA_DIR = path.resolve(process.env.AMANUENSIS_DATA ?? "data");
const FILE = path.join(DATA_DIR, "settings.json");

function defaults(): Settings {
  const backends: BackendConfig[] = [
    { id: "claude-cli", kind: "claude-cli", label: "Claude Code CLI (subscription)", model: "", baseUrl: "", apiKey: "", command: "claude" },
    { id: "codex-cli", kind: "codex-cli", label: "Codex CLI (subscription)", model: "", baseUrl: "", apiKey: "", command: "codex" },
    { id: "ollama", kind: "ollama", label: "Ollama", model: "gemma4:12b", baseUrl: "http://localhost:11434", apiKey: "", command: "" },
    { id: "omlx", kind: "openai", label: "oMLX", model: "", baseUrl: "http://localhost:8000/v1", apiKey: "", command: "" },
    { id: "demo", kind: "demo", label: "Demo (no AI)", model: "", baseUrl: "", apiKey: "", command: "" },
  ];
  const main = "claude-cli";
  return {
    backends,
    roles: { watcher: main, researcher: main, writer: main },
    watch: { mode: "pauses", delayMs: 2500, autoFactCheck: true },
    search: { provider: "wikipedia", baseUrl: "", apiKey: "", scholarly: "auto" },
  };
}

let current: Settings | null = null;

export function getSettings(): Settings {
  if (current) return current;
  const base = defaults();
  if (existsSync(FILE)) {
    try {
      const saved = JSON.parse(readFileSync(FILE, "utf8")) as Partial<Settings>;
      current = {
        // API-billed backends are not supported: only subscriptions (CLIs) and local models.
        backends: saved.backends?.filter((b) => (b.kind as string) !== "anthropic").length ? saved.backends.filter((b) => (b.kind as string) !== "anthropic") : base.backends,
        roles: { ...base.roles, ...saved.roles },
        watch: { ...base.watch, ...saved.watch },
        search: { ...base.search, ...saved.search, provider: (saved.search?.provider as string) === "duckduckgo" ? "wikipedia" : (saved.search?.provider ?? base.search.provider) },
      };
      for (const role of Object.keys(current.roles) as Role[]) {
        if (!current.backends.some((b) => b.id === current!.roles[role])) current.roles[role] = base.roles[role];
      }
      return current;
    } catch {
      // Unreadable: start over, but keep the file, which may hold keys worth recovering.
      try {
        renameSync(FILE, path.join(DATA_DIR, `settings.unreadable-${Date.now()}.json`));
      } catch {
        /* leave it */
      }
    }
  }
  current = base;
  return current;
}

const MASK = "••••";

/** Settings as the browser sees them: secrets masked. */
export function publicSettings(): Settings {
  const s = getSettings();
  const mask = (v: string) => (v ? `${MASK}${v.slice(-4)}` : "");
  return {
    ...s,
    backends: s.backends.map((b) => ({ ...b, apiKey: mask(b.apiKey) })),
    search: { ...s.search, apiKey: mask(s.search.apiKey) },
  };
}

export function saveSettings(input: unknown): Settings {
  const next = checkSettings(input);
  const prev = getSettings();
  // A masked value coming back from the browser means "unchanged".
  const keep = (incoming: string, old: string) => (incoming.startsWith(MASK) ? old : incoming);
  const merged: Settings = {
    ...next,
    backends: next.backends.map((b) => ({ ...b, apiKey: keep(b.apiKey ?? "", prev.backends.find((p) => p.id === b.id)?.apiKey ?? "") })),
    search: { ...next.search, apiKey: keep(next.search.apiKey ?? "", prev.search.apiKey) },
  };
  for (const role of Object.keys(merged.roles) as Role[]) {
    if (!merged.backends.some((b) => b.id === merged.roles[role])) merged.roles[role] = merged.backends[0]?.id ?? "demo";
  }
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileAtomic(FILE, JSON.stringify(merged, null, 2), 0o600);
  current = merged;
  instances.clear();
  return publicSettings();
}

const instances = new Map<string, Backend>();

export function createBackend(config: BackendConfig): Backend {
  switch (config.kind) {
    case "ollama":
      return new OllamaBackend(config);
    case "openai":
      return new OpenAICompatBackend(config);
    case "claude-cli":
      return new ClaudeCliBackend(config);
    case "codex-cli":
      return new CodexCliBackend(config);
    default:
      return new DemoBackend(config);
  }
}

export function backendById(id: string): Backend {
  const config = getSettings().backends.find((b) => b.id === id);
  if (!config) throw new Error(`No backend "${id}"`);
  let b = instances.get(id);
  if (!b) {
    b = new TracedBackend(createBackend(config));
    instances.set(id, b);
  }
  return b;
}

export function backendFor(role: Role): Backend {
  return backendById(getSettings().roles[role]);
}
