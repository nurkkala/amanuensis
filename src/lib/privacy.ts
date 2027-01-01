import { identity, localCandidate } from "../../shared/privacy";
import { backendIdFor, type Settings, type Role } from "../../shared/schemas";
import { createStore } from "./store";
export const access = createStore({
  ask: false,
  trust: "",
  tab: crypto.randomUUID(),
  active: 0,
  /** Nothing outside can be approved either. */
  offline: false,
});
export function tabHeaders() {
  return { "x-tab": access.get().tab };
}
export async function guardedRequest(url: string, options: RequestInit) {
  const { ask, trust } = access.get();
  const headers = new Headers(options.headers);
  headers.set("x-tab", access.get().tab);
  // A stale server-side Watcher assignment must never turn a local pass into a cloud request.
  if (ask && url !== "/api/review") headers.set("x-cloud", "ask");
  if (trust) headers.set("x-local-model", trust);
  access.set((s) => ({ active: s.active + 1 }));
  try {
    return await fetch(url, { ...options, headers });
  } finally {
    access.set((s) => ({ active: s.active - 1 }));
  }
}

export function needsConfirmation(settings: Settings | null, role: Role, override: string | undefined, trust: string) {
  if (!settings) return;
  const backend = settings.backends.find((b) => b.id === (override || backendIdFor(settings.roles, role)));
  return backend && localCandidate(backend) && identity(backend) !== trust ? backend : undefined;
}

export function reviewAccess() {
  window.dispatchEvent(new Event("am-model-access"));
}
