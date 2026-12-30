import { useState, useEffect, useRef } from "react";
import { call } from "../lib/api";
import { documentSignal } from "../lib/session";
import { app, toast } from "../lib/app";
import type { Finding } from "../lib/reviewQueue";
import { trace, evidence } from "./openTrace";

type Status = "Open" | "Deferred" | "Resolved" | "Dismissed";
type Decisions = Record<string, Status>;
export function decisions(id: string): Decisions {
  try {
    return JSON.parse(localStorage.getItem("review-queue-" + id) ?? "{}") ?? {};
  } catch {
    return {};
  }
}
export function useDecisions(id: string) {
  const [states, update] = useState(() => decisions(id));
  useEffect(() => {
    const ctl = new AbortController();
    let fetching = false;
    async function refresh() {
      if (fetching || document.hidden) return;
      fetching = true;
      try {
        const shared = await call<Decisions>("GET", "/api/decisions/" + id, undefined, ctl.signal);
        update((old) => {
          const next = { ...old, ...shared };
          return JSON.stringify(old) === JSON.stringify(next) ? old : next;
        });
      } catch {
        /* retain the browser copy */
      } finally {
        fetching = false;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    window.addEventListener("focus", refresh);
    return () => {
      ctl.abort();
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [id]);
  return [states, update] as const;
}
export function ReviewQueue({
  id,
  rows,
  states,
  update,
  jump,
  assist,
  target,
}: {
  target: string;
  id: string;
  rows: Finding[];
  states: Decisions;
  update: (d: Decisions) => void;
  jump: (pos: number) => void;
  assist: (prompt: string, revise: boolean, pos?: number) => void;
}) {
  const focused = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (target && focused.current) {
      focused.current.open = true;
      focused.current.scrollIntoView({ block: "nearest" });
    }
  }, [target]);
  const [source, filter] = useState("");
  const [status, show] = useState<Status>("Open");
  const filtered = rows.filter((f) => (states[f.key] ?? "Open") === status && (!source || f.source === source));
  function save(key: string, next: Status) {
    const values = { ...states, [key]: next };
    update(values);
    void call("POST", "/api/decisions/" + id, { key, status: next }, documentSignal()).catch(() =>
      toast("Decision could not sync. Check the local server."),
    );
    try {
      localStorage.setItem("review-queue-" + id, JSON.stringify(values));
    } catch {
      /* Keep the current session usable without local storage. */
    }
  }
  return (
    <>
      <div className="desk-row">
        <select aria-label="Finding status" value={status} onChange={(e) => show(e.target.value as Status)}>
          {["Open", "Deferred", "Resolved", "Dismissed"].map((v) => (
            <option key={v} value={v}>
              {v} · {rows.filter((r) => (states[r.key] ?? "Open") === v).length}
            </option>
          ))}
        </select>
        <select aria-label="Finding source" value={source} onChange={(e) => filter(e.target.value)}>
          <option value="">All sources</option>
          {Array.from(new Set(rows.map((f) => f.source))).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      {!filtered.length && <p>No matching findings.</p>}
      {filtered.map((f) => (
        <details ref={target === f.key ? focused : undefined} key={f.key} className="desk-card">
          <summary>
            <small>{f.source}</small>
            <div>{f.title}</div>
          </summary>
          <p>{f.detail}</p>
          <div className="desk-actions">
            {f.pos !== undefined && <button onClick={() => jump(f.pos!)}>Go to text</button>}
            <button
              onClick={() =>
                f.source === "Evidence"
                  ? evidence("All", f.pos)
                  : f.source === "Outcomes"
                    ? trace("Outcomes", f.heading)
                    : f.source === "Reading"
                      ? trace("Reading", f.heading)
                      : app.set({
                          tab:
                            f.source.includes("Checks") || f.source === "AI checks"
                              ? "checks"
                              : f.source === "Claim" || f.source === "Suggestion"
                                ? "margin"
                                : "research",
                        })
              }
            >
              Inspect
            </button>
            <button
              onClick={() => assist("Explain this finding and give an example. " + f.title + " — " + f.detail, false, f.pos)}
            >
              Explain
            </button>
            <button onClick={() => assist("Address this finding. " + f.title + " — " + f.detail, true, f.pos)}>
              Suggest revision
            </button>
            {status !== "Open" && <button onClick={() => save(f.key, "Open")}>Reopen</button>}
            {status !== "Resolved" && <button onClick={() => save(f.key, "Resolved")}>Resolve</button>}
            {status !== "Deferred" && <button onClick={() => save(f.key, "Deferred")}>Defer</button>}
            {status !== "Dismissed" && <button onClick={() => save(f.key, "Dismissed")}>Dismiss</button>}
          </div>
        </details>
      ))}
    </>
  );
}
