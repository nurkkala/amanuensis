import { existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import path from "node:path";
import { setHierarchy } from "../shared/curriculum.js";
import { backendIdFor, type BackendConfig, type Role, type Roles, type Settings } from "../shared/schemas.js";
import { ClaudeCliBackend, CodexCliBackend } from "./backends/cli.js";
import { DemoBackend } from "./backends/demo.js";
import { OllamaBackend, OpenAICompatBackend } from "./backends/http.js";
import { TracedBackend } from "./backends/traced.js";
import type { Backend } from "./backends/types.js";
import { writeFileAtomic } from "./fs-safe.js";
import { checkSettings, savedHierarchy } from "./settings-check.js";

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

/** Jobs given to a backend that is gone get another one. Figures go back to the writer's. */
export function repairRoles({ roles, backends }: Pick<Settings, "roles" | "backends">, fallback: (role: Exclude<keyof Roles, "figures">) => string) {
  const known = (id: string | undefined) => backends.some((b) => b.id === id);
  for (const role of ["watcher", "researcher", "writer"] as const) if (!known(roles[role])) roles[role] = fallback(role);
  if (!known(roles.figures)) delete roles.figures;
}

import {offline,offlineSettings} from "./offline.js";
export function getSettings(): Settings {
 const s=storedSettings();
 return offline?offlineSettings(s):s;
}
function storedSettings(): Settings {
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
      const levels = savedHierarchy(saved.curriculum);
      if (levels) current.curriculum = levels;
      setHierarchy(levels);
      repairRoles(current, (role) => base.roles[role]);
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

export function resolveBackendKey(config: BackendConfig, saved = getSettings().backends): BackendConfig {
  if (!config.apiKey?.startsWith(MASK)) return config;
  const old = saved.find(b => b.id === config.id && b.kind === config.kind && b.baseUrl === config.baseUrl);
  if (!old) throw new Error("Enter a key for the new server or clear the key field.");
  return { ...config, apiKey: old.apiKey };
}

export function saveSettings(input: unknown): Settings {
  const next = checkSettings(input);
  const prev = getSettings();
  // A masked value coming back from the browser means "unchanged". A search key is only ever for its own service.
  const typed = next.search.apiKey ?? "";
  const searchKey = !typed.startsWith(MASK) ? typed : next.search.provider === prev.search.provider ? prev.search.apiKey : "";
  const merged: Settings = {
    ...next,
    curriculum: next.curriculum ?? prev.curriculum,
    backends: next.backends.map(b => resolveBackendKey(b, prev.backends)),
    search: { ...next.search, apiKey: searchKey },
  };
  repairRoles(merged, () => merged.backends[0]?.id ?? "demo");
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileAtomic(FILE, JSON.stringify(merged, null, 2), 0o600);
  current = merged;
  setHierarchy(merged.curriculum);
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

/** The backend for a job, or the one the author picked for this request. */
export function backendFor(role: Role, picked?: unknown): Backend {
  if (typeof picked === "string" && picked) {
    if (!getSettings().backends.some((b) => b.id === picked)) throw new Error("The AI you picked is no longer in Settings. Choose another.");
    return backendById(picked);
  }
  return backendById(backendIdFor(getSettings().roles, role));
}
