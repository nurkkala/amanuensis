import { trainingFrame } from "../training/boot";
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
  if (trainingFrame || source) return;
  source = new EventSource("/api/trace/stream?view=summary");
  source.onopen = () => traceStore.set({ connected: true });
  source.onerror = () => traceStore.set({ connected: false });
  source.onmessage = (m) => {
    const msg = JSON.parse(m.data) as { type: "snapshot"; entries: TraceEntry[] } | { type: "upsert"; entry: TraceEntry } | { type: "clear" } | { type: "remove"; id: string };
    if (msg.type === "snapshot") {
      const entries = msg.entries;
      traceStore.set(s => ({ entries, selectedId: entries.some(e => e.id === s.selectedId) ? s.selectedId : entries.at(-1)?.id ?? null }));
    } else if (msg.type === "upsert") upsert(msg.entry);
    else if (msg.type === "remove") drop(msg.id);
    else traceStore.set({ entries: [], selectedId: null });
  };
}

function drop(id: string) {
  traceStore.set((s) => ({ entries: s.entries.filter((e) => e.id !== id), selectedId: s.selectedId === id ? null : s.selectedId }));
}

/** Remove one exchange, showing `next` if it was the one on show. */
export async function removeTrace(id: string, next: string | null) {
  if (traceStore.get().selectedId === id) traceStore.set({ selectedId: next });
  const res = await fetch(`/api/trace/${encodeURIComponent(id)}`, { method: "DELETE" });
  // Gone already is as good as removed.
  if (res.ok || res.status === 404) drop(id);
}

export async function clearTrace() {
  await fetch("/api/trace", { method: "DELETE" });
}
