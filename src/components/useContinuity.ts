import { useEffect, useMemo, useRef, useState } from "react";
import { bookmark, nextPassage, type Bookmark } from "../lib/continuity";
import { course, type Step } from "../lib/course";
import { sync, currentMarkdown } from "../lib/saving";
import { z } from "zod";

const schema = z.object({
  at: z.number(),
  place: z.string(),
  changes: z.array(z.string()),
  marks: z.record(z.string(), z.string()),
});
export function useContinuity(id: string, steps: Step[], heading: number) {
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
    const here = steps.find((s) => s.heading === heading);
    // Keep only positions and fingerprints. Track edits made during this visit separately.
    const last = latest.current ?? (prior && { ...prior, changes: [] });
    if (steps.length) latest.current = bookmark(steps, here, last);
    function leaving() {
      // A tab can close during the debounce interval after an edit.
      if (sync.id === id) {
        const fresh = course([{ id, markdown: currentMarkdown(), order: 0, links: [] }]).steps;
        if (fresh.length)
          latest.current = bookmark(
            fresh,
            fresh.find((s) => s.heading === heading),
            latest.current ?? last,
          );
      }
      save();
    }
    function save() {
      try {
        if (latest.current) localStorage.setItem(key, JSON.stringify(latest.current));
      } catch {
        /* Reading remains available without storage. */
      }
    }
    const timer = setTimeout(save, 800);
    window.addEventListener("pagehide", leaving);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", leaving);
    };
  }, [steps, heading, key, prior, id]);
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
