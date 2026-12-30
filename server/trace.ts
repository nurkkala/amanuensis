// "Behind the scenes": a record of every exchange between Amanuensis and its
// models and tools, kept in memory and streamed to the browser.
import { AsyncLocalStorage } from "node:async_hooks";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import type { Author, TraceEntry } from "../shared/schemas.js";

const MAX_ENTRIES = 400;
const MAX_TEXT = 400_000;

const entries: TraceEntry[] = [];
export const traceEvents = new EventEmitter();
traceEvents.setMaxListeners(50);

export function recentTraces(): TraceEntry[] {
  return entries;
}

export function clearTraces() {
  entries.length = 0;
  traceEvents.emit("clear");
}

/** Taken off the record one at a time; a late note about one doesn't bring it back. */
const removed = new Set<string>();

/** Remove one finished exchange. False if it isn't there, or is still going. */
export function removeTrace(id: string): boolean {
  const i = entries.findIndex((e) => e.id === id && e.status !== "running");
  if (i < 0) return false;
  entries.splice(i, 1);
  removed.add(id);
  traceEvents.emit("remove", id);
  return true;
}

// ---------------------------------------------------------------- context

interface Activity {
  id: string;
  label: string;
  /** The AI that produced the activity's result (the last model call to succeed). */
  author?: Author;
}

interface Ctx {
  activity?: Activity;
  trace?: TraceHandle;
}

const als = new AsyncLocalStorage<Ctx>();

/** Run `fn` as one user-level activity (e.g. "Fact-check"), grouping the calls it makes. */
export function withActivity<T>(label: string, fn: () => T): T {
  return als.run({ activity: { id: randomUUID(), label } }, fn);
}

export function currentActivity(): Activity | undefined {
  return als.getStore()?.activity;
}

/** The trace of the model call currently in progress, if any (used by backends to add details). */
export function currentTrace(): TraceHandle | undefined {
  return als.getStore()?.trace;
}

export function runWithTrace<T>(trace: TraceHandle, fn: () => T): T {
  return als.run({ ...als.getStore(), trace }, fn);
}

/** Iterate an async iterable so that each step runs with `trace` as the current trace. */
export async function* iterateWithTrace<T>(trace: TraceHandle, make: () => AsyncIterable<T>): AsyncIterable<T> {
  const it = runWithTrace(trace, () => make()[Symbol.asyncIterator]());
  for (;;) {
    const step = await runWithTrace(trace, () => it.next());
    if (step.done) return;
    yield step.value;
  }
}

// ---------------------------------------------------------------- entries

const clip = (s: string) => (s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}\n…[truncated ${s.length - MAX_TEXT} characters]` : s);

export class TraceHandle {
  entry: TraceEntry;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(init: Partial<TraceEntry> & Pick<TraceEntry, "kind" | "step">) {
    const activity = als.getStore()?.activity ?? { id: randomUUID(), label: "Other" };
    this.entry = {
      id: randomUUID(),
      activityId: activity.id,
      activity: activity.label,
      startedAt: Date.now(),
      status: "running",
      raw: "",
      output: "",
      notes: [],
      ...init,
    };
    entries.push(this.entry);
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    this.flush();
  }

  set(patch: Partial<TraceEntry>) {
    Object.assign(this.entry, patch);
    this.schedule();
  }

  /** Record a command line, showing long arguments separately instead of inline. */
  command(cmd: string, args: string[], stdin: string) {
    const shown = args.map((a) => {
      if (a === this.entry.system && a) return '"$SYSTEM_PROMPT"';
      if (a.length > 160) return `'<${a.length.toLocaleString()} characters>'`;
      return /^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`;
    });
    this.set({ command: `${cmd} ${shown.join(" ")}${stdin ? " < prompt" : ""}`, stdin: clip(stdin) });
  }

  raw(text: string) {
    this.entry.raw = clip(this.entry.raw + text);
    this.schedule();
  }

  output(text: string) {
    this.entry.output = clip(this.entry.output + text);
    this.schedule();
  }

  note(text: string) {
    this.entry.notes.push(text);
    this.schedule();
  }

  finish(patch: Partial<TraceEntry> = {}) {
    if (this.entry.status !== "running") return;
    Object.assign(this.entry, { status: "done", endedAt: Date.now(), ...patch });
    this.flush();
  }

  fail(err: unknown, aborted = false) {
    if (this.entry.status !== "running") return;
    const message = err instanceof Error ? err.message : String(err);
    Object.assign(this.entry, { status: aborted ? "aborted" : "error", error: aborted ? "Cancelled (the text changed or the request was abandoned)" : message, endedAt: Date.now() });
    this.flush();
  }

  // Stream updates at most ~6 times a second while text pours in.
  private schedule() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 160);
  }

  private flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (!removed.has(this.entry.id)) traceEvents.emit("upsert", this.entry);
  }
}

/** Trace a tool step (web search, page read) done by Amanuensis itself. */
export async function traceTool<T>(init: Partial<TraceEntry> & Pick<TraceEntry, "kind" | "step">, fn: (t: TraceHandle) => Promise<T>): Promise<T> {
  const t = new TraceHandle(init);
  try {
    const result = await fn(t);
    t.finish();
    return result;
  } catch (err) {
    t.fail(err, (err as Error)?.name === "AbortError");
    throw err;
  }
}
