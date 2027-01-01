import { identity, localCandidate } from "../../shared/privacy";
import type { BackendConfig, Settings } from "../../shared/schemas";
import type { CapabilityId } from "./capabilities";
import { profiles } from "./execution";

export interface ModelRoute {
  role: string;
  backend: BackendConfig;
  kind: "local" | "cloud" | "demo";
}

// Defaults only. A tool may offer an override. Actual exchanges always use
// their recorded destination, even after the author changes settings.
export function configuredModels(id: CapabilityId, settings: Settings | null, trust: string): ModelRoute[] {
  if (!settings || profiles[id].kind === "code") return [];
  const { roles, backends } = settings;
  function route(role: string, backend?: BackendConfig): ModelRoute[] {
    if (!backend) return [];
    return [
      { role, backend, kind: backend.kind === "demo" ? "demo" : localCandidate(backend) ? "local" : "cloud" },
    ];
  }
  if (id === "private") {
    const local = backends.filter(localCandidate);
    const chosen = local.find((b) => identity(b) === trust) ?? (local.length === 1 ? local[0] : undefined);
    return [
      ...route("Local planning", chosen),
      ...route(
        "Public headings only",
        backends.find((b) => b.kind === "claude-cli"),
      ),
    ];
  }
  const writer = backends.find((b) => b.id === roles.writer);
  const researcher = backends.find((b) => b.id === roles.researcher);
  if (id === "research") return route("Researcher", researcher);
  if (id === "sources") return [...route("Writer", writer), ...route("Citation checks", researcher)];
  if (id === "margin")
    return [
      ...route("Writer", writer),
      ...route(
        "Watcher",
        backends.find((b) => b.id === roles.watcher),
      ),
    ];
  return route("Writer", writer);
}
