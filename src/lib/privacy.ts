import { createStore } from "./store";
export const access = createStore({
  ask: false,
  trust: "",
  tab: crypto.randomUUID(),
  active: 0,
});
export function tabHeaders() {
  return { "x-tab": access.get().tab };
}
export async function guardedRequest(url: string, options: RequestInit) {
  const { ask, trust } = access.get();
  const headers = new Headers(options.headers);
  headers.set("x-tab", access.get().tab);
  if (ask) headers.set("x-cloud", "ask");
  if (trust) headers.set("x-local-model", trust);
  access.set((s) => ({ active: s.active + 1 }));
  try {
    return await fetch(url, { ...options, headers });
  } finally {
    access.set((s) => ({ active: s.active - 1 }));
  }
}
