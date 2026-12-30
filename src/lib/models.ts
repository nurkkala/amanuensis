import {localCandidate} from "../../shared/privacy";
// Choosing a model for the work at hand, without changing Settings.
import { backendIdFor, type Author, type BackendConfig, type BackendKind, type BackendStatus, type Role, type Settings } from "../../shared/schemas";

/** Who gets the text, for the services that aren't the author's own machines. */
export const SERVICE: Partial<Record<BackendKind, string>> = { "claude-cli": "Claude", "codex-cli": "OpenAI" };

const KIND_SHORT: Record<BackendKind, string> = { "claude-cli": "Claude Code", "codex-cli": "Codex", ollama: "Ollama", openai: "Local server", demo: "Demo" };

const shortName = (label: string, kind: BackendKind) => (label || KIND_SHORT[kind] || kind).replace(/\s*\([^)]*\)\s*$/, "");

export function authorText(a: Author) {
  const name = shortName(a.backend, a.kind);
  return a.model && a.model !== name ? `${name} · ${a.model}` : name;
}

function place(b: BackendConfig): string {
  if (b.kind === "demo") return "no AI";
  if (SERVICE[b.kind]) return `sends text to ${SERVICE[b.kind]}`;
  return localCandidate(b) ? "local endpoint · verify control" : "external or unverified";
}

/** The model a backend will use. */
export function modelName(b: BackendConfig, statuses: BackendStatus[]): string {
  if (b.model || b.kind === "demo") return b.model;
  return statuses.find((s) => s.id === b.id)?.defaultModel ?? (SERVICE[b.kind] ? "default model" : "no model set");
}

/** A backend and its model, such as “Ollama · gemma4:12b”. */
export const backendName = (b: BackendConfig, statuses: BackendStatus[]) => authorText({ backend: b.label, kind: b.kind, model: modelName(b, statuses) });

export interface ModelChoice {
  /** Empty for the one chosen for the job in Settings. */
  id: string;
  name: string;
  detail: string;
  service?: string;
  available: boolean;
}

/** The models to choose from for a job, the usual one first. */
export function modelChoices(settings: Settings, statuses: BackendStatus[], role: Role): ModelChoice[] {
  const usual = backendIdFor(settings.roles, role);
  const choice = (b: BackendConfig): ModelChoice => {
    const available = statuses.find((s) => s.id === b.id)?.ok !== false;
    return { id: b.id === usual ? "" : b.id, name: backendName(b, statuses), detail: available ? place(b) : "not available", service: SERVICE[b.kind], available };
  };
  return settings.backends
    .filter((b) => b.id === usual || b.kind !== "demo")
    .map(choice)
    .sort((a, b) => Number(!!a.id) - Number(!!b.id));
}
