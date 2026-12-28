import type { TraceEntry } from "../../shared/schemas";
import { createStore } from "./store";

export const traceStore = createStore<{
  open: boolean;
  expanded: boolean;
  follow: boolean;
  entries: TraceEntry[];
  selectedId: string | null;
  connected: boolean;
}>({
  open: localStorage.getItem("am-backstage") === "1",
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

export function setBackstage(open: boolean) {
  localStorage.setItem("am-backstage", open ? "1" : "0");
  traceStore.set({ open, expanded: open ? traceStore.get().expanded : false });
  if (open) connectTrace();
}

export async function clearTrace() {
  await fetch("/api/trace", { method: "DELETE" });
}
