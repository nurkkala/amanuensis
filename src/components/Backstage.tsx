import { trainingFrame } from "../training/boot";
import { capital, counted, tally } from "../../shared/counts";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import type { TraceEntry } from "../../shared/schemas";
import { useStore } from "../lib/store";
import { clearTrace, connectTrace, removeTrace, traceStore } from "../lib/trace";
import { Ago } from "./Ago";
import { Icon, Spinner } from "./common";

const STEP_LABEL: Record<string, string> = {
  review: "Review the paragraph",
  fact_check: "Judge the claim",
  research: "Research",
  queries: "Plan search queries",
  document_review: "Review the document",
  transform: "Rewrite",
  chat: "Reply",
};

function duration(e: TraceEntry, now: number) {
  const ms = (e.endedAt ?? now) - e.startedAt;
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function time(ts: number) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

/** How much of the space the list has, in percent: above the details in the panel, and beside them in the whole window. */
type Shares = { docked?: number; expanded?: number };
const SPLIT = "am-activity-split";
/** Neither part gets smaller than this, in pixels. */
const LEAST = 90;

function savedShares(): Shares {
  try {
    const v = JSON.parse(localStorage.getItem(SPLIT) ?? "{}") as Record<string, unknown>;
    const share = (x: unknown) => (typeof x === "number" && x > 0 && x < 100 ? x : undefined);
    return { docked: share(v.docked), expanded: share(v.expanded) };
  } catch {
    return {};
  }
}

/** The line between the list and the details, to drag. */
function Divider({ expanded, share, set }: { expanded: boolean; share: number | undefined; set: (share: number | undefined) => void }) {
  const line = useRef<HTMLDivElement>(null);
  const [grab, setGrab] = useState<number | null>(null);
  const box = () => {
    const body = line.current!.parentElement!.getBoundingClientRect();
    const own = line.current!.getBoundingClientRect();
    return expanded ? { start: body.left, size: body.width, now: own.left - body.left } : { start: body.top, size: body.height, now: own.top - body.top };
  };
  const at = (e: PointerEvent) => (expanded ? e.clientX : e.clientY);
  const move = (to: number) => {
    const { size } = box();
    const least = Math.min(LEAST, size / 3);
    set((Math.min(size - least, Math.max(least, to)) / size) * 100);
  };
  const onKey = (e: KeyboardEvent) => {
    const [less, more] = expanded ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    if ((e.key !== less && e.key !== more) || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    move(box().now + (e.key === more ? 16 : -16));
  };
  return (
    <div
      ref={line}
      className={`bs-divider ${grab === null ? "" : "dragging"}`}
      role="separator"
      aria-orientation={expanded ? "vertical" : "horizontal"}
      aria-label="Size of the list"
      aria-valuenow={Math.round(share ?? (expanded ? 30 : 38))}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      title="Drag to resize. Double-click for the usual size."
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        line.current!.setPointerCapture(e.pointerId);
        setGrab(at(e) - box().start - box().now);
      }}
      onPointerMove={(e) => grab !== null && move(at(e) - box().start - grab)}
      onPointerUp={() => setGrab(null)}
      onLostPointerCapture={() => setGrab(null)}
      onDoubleClick={() => set(undefined)}
      onKeyDown={onKey}
    />
  );
}

export function Backstage() {
  const { entries, selectedId, follow, expanded, connected } = useStore(traceStore, (s) => s);
  useEffect(() => connectTrace(), []);
  useEffect(() => () => traceStore.set({ expanded: false }), []);
  const running = entries.some((e) => e.status === "running");
  const now = useNow(running);
  const [filter, setFilter] = useState("");
  const [shares, setShares] = useState(savedShares);
  const shape = expanded ? "expanded" : "docked";
  useEffect(() => localStorage.setItem(SPLIT, JSON.stringify(shares)), [shares]);

  // Group into activities, newest first.
  const groups = useMemo(() => {
    const map = new Map<string, { id: string; label: string; startedAt: number; items: TraceEntry[] }>();
    for (const e of entries) {
      if (filter && !`${e.activity} ${e.step} ${e.backendLabel ?? ""}`.toLowerCase().includes(filter.toLowerCase())) continue;
      let g = map.get(e.activityId);
      if (!g) map.set(e.activityId, (g = { id: e.activityId, label: e.activity, startedAt: e.startedAt, items: [] }));
      g.items.push(e);
    }
    return [...map.values()].sort((a, b) => b.startedAt - a.startedAt);
  }, [entries, filter]);

  const selected = entries.find((e) => e.id === selectedId) ?? null;
  const remove = (id: string) => {
    const listed = groups.flatMap((g) => g.items.map((e) => e.id));
    const i = listed.indexOf(id);
    void removeTrace(id, listed[i + 1] ?? listed[i - 1] ?? null);
  };
  const totalCost = entries.reduce((sum, e) => sum + (e.usage?.costUsd ?? 0), 0);
  const calls = entries.filter((e) => e.kind === "model").length;

  return (
    <section className={`backstage ${expanded ? "expanded" : ""}`} aria-label="Activity">
      <div className="bs-head">
        <Icon name="pulse" size={16} />
        <h2>Activity</h2>
        <span className={`bs-live ${connected ? "on" : ""}`}>{connected ? "live" : "offline"}</span>
        <span className="grow" />
        <label className="toggle small" title="Jump to each new exchange as it starts">
          <input type="checkbox" checked={follow} onChange={(e) => traceStore.set({ follow: e.target.checked })} /> Follow
        </label>
        <button className="icon-btn" title="Delete every entry" aria-label="Delete every entry" onClick={() => void clearTrace()}>
          <Icon name="trash" size={15} />
        </button>
        <button className="icon-btn" title={expanded ? "Back to the panel" : "Fill the window"} onClick={() => traceStore.set({ expanded: !expanded })}>
          <Icon name={expanded ? "x" : "focus"} size={15} />
        </button>
      </div>
      <div className="bs-summary small muted">
        {capital(counted(calls, "model call"))}
        {totalCost > 0 && <> · ≈${totalCost.toFixed(3)} at API prices (billed to your subscription, not this)</>}
        <span className="grow" />
        <input className="input input-small bs-filter" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div className="bs-body" style={shares[shape] === undefined ? undefined : ({ "--list": `${shares[shape]}%` } as CSSProperties)}>
        <div className="bs-list">
          {groups.length === 0 && (
            <div className="hint-box">
              <Icon name="pulse" size={22} />
              <p>Every exchange between Amanuensis and its models and tools will appear here as it happens: the exact command, the prompts, the raw replies and the parsed results.</p>
              <p className="muted small">Start writing, or select text and choose Improve.</p>
            </div>
          )}
          {groups.map((g) => (
            <div key={g.id} className="bs-group">
              <div className="bs-group-head">
                <span>{g.label}</span>
                <span className="muted small">{time(g.startedAt)}</span>
              </div>
              {g.items.map((e) => (
                <div key={e.id} className="bs-item">
                  <button className={`bs-row ${e.id === selectedId ? "on" : ""}`} onClick={() => traceStore.set({ selectedId: e.id, follow: false })} onKeyDown={(k) => (k.key === "Delete" || k.key === "Backspace") && e.status !== "running" && remove(e.id)}>
                    <span className={`bs-status st-${e.status}`}>{e.status === "running" ? <Spinner /> : null}</span>
                    <span className={`bs-kind k-${e.kind}`}>{e.kind === "model" ? "model" : e.kind === "search" ? "search" : "read"}</span>
                    <span className="bs-step">{STEP_LABEL[e.step] ?? e.step}</span>
                    <span className="bs-meta muted">{e.kind === "model" ? shortBackend(e) : ""}</span>
                    <span className="bs-dur muted">{duration(e, now)}</span>
                  </button>
                  {e.status !== "running" && (
                    <button className="icon-btn subtle bs-remove" title="Delete this entry" aria-label={`Delete this entry: ${STEP_LABEL[e.step] ?? e.step}`} onClick={() => remove(e.id)}>
                      <Icon name="x" size={13} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
        <Divider key={shape} expanded={expanded} share={shares[shape]} set={(share) => setShares((s) => ({ ...s, [shape]: share }))} />
        <div className="bs-detail">{selected ? trainingFrame ? <Detail e={selected} now={now} /> : <LiveDetail key={selected.id} id={selected.id} now={now} /> : <div className="muted pad">Select an exchange to see it in full.</div>}</div>
      </div>
    </section>
  );
}

function shortBackend(e: TraceEntry) {
  const kind = e.backendKind === "claude-cli" ? "claude" : e.backendKind === "codex-cli" ? "codex" : e.backendKind === "openai" ? "local" : e.backendKind;
  return e.model && e.model !== "default" ? `${kind} · ${e.model}` : kind;
}

function LiveDetail({ id, now }: { id: string; now: number }) {
  const [entry, setEntry] = useState<TraceEntry | null>(null);
  useEffect(() => {
    const source = new EventSource("/api/trace/" + encodeURIComponent(id) + "/detail");
    source.onmessage = event => {
      const data = JSON.parse(event.data);
      if (data.entry) {
        setEntry(data.entry);
        if (data.entry.status !== "running") source.close();
      } else setEntry(prev => prev && { ...prev, raw: prev.raw + data.raw, output: prev.output + data.output });
    };
    return () => source.close();
  }, [id]);
  return entry ? <Detail e={entry} now={now} /> : <Spinner />;
}

function Detail({ e, now }: { e: TraceEntry; now: number }) {
  const prompt = e.stdin || e.prompt || (e.messages ? e.messages.map((m) => `── ${m.role} ──\n${m.content}`).join("\n\n") : "");
  // When the prompt was sent on stdin it already contains the prompt; avoid showing it twice.
  const promptLabel = e.kind !== "model" ? "Request" : e.backendKind === "codex-cli" ? "Prompt (stdin: instructions + task)" : e.stdin ? "Prompt (stdin)" : "Request";
  return (
    <div className="bs-d">
      <div className="bs-d-head">
        <div className="bs-d-title">
          {STEP_LABEL[e.step] ?? e.step}
          <span className={`tag st-tag-${e.status}`}>{e.status}</span>
        </div>
        <div className="bs-facts small">
          {e.backendLabel && <span>{e.backendLabel}</span>}
          {e.model && <span>model: {e.model}</span>}
          {e.effort && <span>effort: {e.effort}</span>}
          {e.kind === "model" && <span>{e.web ? "web tools on" : "no tools"}</span>}
          {e.mode && <span>{e.mode === "json" ? "structured (JSON schema)" : "streamed text"}</span>}
          <span title="How long it took">{duration(e, now)}</span>
          {e.exitCode !== undefined && e.exitCode !== null && <span>exit {e.exitCode}</span>}
          {e.usage && (
            <span>
              {e.usage.input.toLocaleString()} in ({e.usage.cached.toLocaleString()} cached) · {e.usage.output.toLocaleString()} out
              {e.usage.turns ? ` · ${e.usage.turns} turns` : ""}
              {e.usage.costUsd !== undefined ? ` · ≈$${e.usage.costUsd.toFixed(4)} at API prices` : ""}
            </span>
          )}
          <Ago at={e.startedAt} />
        </div>
      </div>
      {e.error && <div className="error-box">{e.error}</div>}
      {e.command && <Section title="Command" text={e.command} open />}
      {e.system && <Section title="System prompt" text={e.system} open={e.system.length < 1500} />}
      {prompt && <Section title={promptLabel} text={prompt} open />}
      {e.schema !== undefined && <Section title="Output schema" text={JSON.stringify(e.schema, null, 2)} />}
      {e.notes.length > 0 && <Section title="Steps" text={e.notes.join("\n")} open />}
      {e.output && <Section title="Text sent to the editor" text={e.output} open live={e.status === "running"} prose />}
      {e.result !== undefined && <Section title="Validated result" text={JSON.stringify(e.result, null, 2)} open />}
      <Section title={e.kind === "model" ? "Raw output (verbatim)" : "Response"} text={prettyRaw(e.raw) || (e.status === "running" ? "…" : "(none)")} open={e.result === undefined && !e.output} live={e.status === "running"} />
      {e.stderr && <Section title="stderr" text={e.stderr} />}
    </div>
  );
}

function prettyRaw(raw: string) {
  const t = raw.trim();
  if (t.startsWith("{") && !t.includes("\n{")) {
    try {
      return JSON.stringify(JSON.parse(t), null, 2);
    } catch {
      /* JSONL or partial */
    }
  }
  return raw;
}

function Section({ title, text, open, live, prose }: { title: string; text: string; open?: boolean; live?: boolean; prose?: boolean }) {
  const ref = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (live && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [text, live]);
  return (
    <details className="bs-sec" open={open}>
      <summary>
        <span>{title}</span>
        <span className="muted small">{tally(text.length, "character")}</span>
        <span className="grow" />
        <button
          className="btn btn-ghost btn-small"
          onClick={(ev) => {
            ev.preventDefault();
            void navigator.clipboard.writeText(text);
          }}
        >
          Copy
        </button>
      </summary>
      <pre ref={ref} className={prose ? "prose-pre" : ""}>
        {text}
      </pre>
    </details>
  );
}
