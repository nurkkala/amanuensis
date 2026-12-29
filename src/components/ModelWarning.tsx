import { useEffect } from "react";
import { backendIdFor } from "../../shared/schemas";
import { api } from "../lib/api";
import { app } from "../lib/app";
import { useStore } from "../lib/store";

const JOB = { watcher: "watching", researcher: "research", writer: "writing", figures: "figures" } as const;

/** Says so when a chosen AI can't be reached or its model isn't installed, before it's needed. */
export function ModelWarning() {
  const settings = useStore(app, (s) => s.settings);
  const statuses = useStore(app, (s) => s.statuses);
  useEffect(() => {
    if (!settings) return;
    let last = 0;
    const look = () => {
      if (Date.now() - last < 30_000) return;
      last = Date.now();
      api.status().then((list) => app.set({ statuses: list })).catch(() => {}); // the save status already shows a lost server
    };
    look();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [settings]);
  if (!settings) return null;
  const jobs = (Object.keys(JOB) as (keyof typeof JOB)[]).filter((r) => !(r === "watcher" && settings.watch.mode === "off"));
  const bad = statuses.find((s) => !s.ok && jobs.some((r) => backendIdFor(settings.roles, r) === s.id));
  if (!bad) return null;
  const affected = jobs.filter((r) => backendIdFor(settings.roles, r) === bad.id).map((r) => JOB[r]);
  return (
    <button className="status-error" title={`${bad.detail}\nAffects: ${affected.join(", ")}. Click to open Settings.`} onClick={() => app.set({ settingsOpen: true })}>
      ⚠ {bad.detail}
    </button>
  );
}
