import type { TraceEntry } from "../../shared/schemas";
import { createStore } from "./store";

export const traceStore = createStore<{
  expanded: boolean;
  follow: boolean;
  entries: TraceEntry[];
  selectedId: string | null;
  connected: boolean;
}>({
  expanded: false,
  follow: true,
  entries: [],
  selectedId: null,
  connected: false,
});

let source: EventSource | null = null;

function upsert(entry: TraceEntry) {
  traceStore.set((s) => {
    const i = s.entries.findIndex((e) => e.id === entry.id);
    const entries = i >= 0 ? s.entries.map((e, j) => (j === i ? entry : e)) : [...s.entries, entry].slice(-400);
    const isNew = i < 0;
    return { entries, selectedId: s.follow && isNew ? entry.id : s.selectedId };
  });
}

/** Start listening (idempotent). The server keeps the last 400 exchanges in memory. */
export function connectTrace() {
  if (source) return;
  fetch("/api/trace")
    .then((r) => r.json())
    .then((entries: TraceEntry[]) => traceStore.set((s) => ({ entries, selectedId: s.selectedId ?? entries.at(-1)?.id ?? null })))
    .catch(() => {});
  source = new EventSource("/api/trace/stream");
  source.onopen = () => traceStore.set({ connected: true });
  source.onerror = () => traceStore.set({ connected: false });
  source.onmessage = (m) => {
    const msg = JSON.parse(m.data) as { type: "upsert"; entry: TraceEntry } | { type: "clear" };
    if (msg.type === "upsert") upsert(msg.entry);
    else traceStore.set({ entries: [], selectedId: null });
  };
}

export async function clearTrace() {
  await fetch("/api/trace", { method: "DELETE" });
}
