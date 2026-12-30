import { useEffect, useMemo, useRef, useState } from "react";
import { bookmark, nextPassage, type Bookmark } from "../lib/continuity";
import type { Step } from "../lib/course";
import { z } from "zod";

const schema = z.object({
  at: z.number(),
  place: z.string(),
  changes: z.array(z.string()),
  marks: z.record(z.string(), z.string()),
});
export function useContinuity(id: string, steps: Step[], here?: Step) {
  const key = "am-spot-" + id;
  const [prior] = useState(() => {
    try {
      return schema.parse(JSON.parse(localStorage.getItem(key) ?? "null"));
    } catch {
      return undefined;
    }
  });
  const latest = useRef<Bookmark | undefined>(undefined);
  useEffect(() => {
    if (!steps.length) return;
    // Keep only positions and fingerprints. Track edits made during this visit separately.
    const next = bookmark(steps, here, latest.current ?? (prior && { ...prior, changes: [] }));
    latest.current = next;
    function save() {
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* Reading remains available without storage. */
      }
    }
    const timer = setTimeout(save, 800);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [steps, here, key, prior]);
  useEffect(
    () => () => {
      try {
        if (latest.current) localStorage.setItem(key, JSON.stringify(latest.current));
      } catch {
        /* storage is optional */
      }
    },
    [key],
  );
  return useMemo(() => (prior ? { ...nextPassage(steps, prior), at: prior.at } : undefined), [steps, prior]);
}
