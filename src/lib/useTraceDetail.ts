import { useEffect, useState } from "react";
import type { TraceEntry } from "../../shared/schemas";
import { trainingFrame } from "../training/boot";
import { traceStore } from "./trace";

// Consumers key this component by exchange id. Only the selected exchange streams full content.
export function useTraceDetail(id: string) {
  const [unavailable, setUnavailable] = useState(false);
  const [entry, setEntry] = useState<TraceEntry | null>(null);
  useEffect(() => {
    if (trainingFrame) return;
    const source = new EventSource("/api/trace/" + encodeURIComponent(id) + "/detail");
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED) setUnavailable(true);
    };
    source.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.entry) {
        setEntry(data.entry);
        if (data.entry.status !== "running") source.close();
      } else setEntry((prev) => prev && { ...prev, raw: prev.raw + data.raw, output: prev.output + data.output });
    };
    return () => source.close();
  }, [id]);
  return { entry: trainingFrame ? traceStore.get().entries.find((e) => e.id === id) : entry, unavailable };
}
