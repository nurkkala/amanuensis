// Keeps count of tokens and cost. Only counts are stored: never prompts, answers or the names of documents.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { TraceEntry } from "../shared/schemas.js";
import type { Limits, LimitWindow, UsageReport, UsageRow } from "../shared/usage.js";
import { writeFileAtomic } from "./fs-safe.js";
import { priceOf } from "./prices.js";

const dir = () => path.resolve(process.env.AMANUENSIS_DATA ?? "data");
const FILE = () => path.join(dir(), "usage.jsonl");
const LIMITS = () => path.join(dir(), "usage-limits.json");

const count = z.number().min(0);
const RecordSchema = z.object({
  at: z.number(),
  kind: z.enum(["ollama", "openai", "claude-cli", "codex-cli", "demo"]),
  label: z.string(),
  model: z.string(),
  step: z.string(),
  input: count,
  output: count,
  cached: count,
  /** Absent when the price isn't known. */
  cost: count.optional(),
  /** Stopped before its tokens were known. */
  unmeasured: z.boolean().optional(),
});
export type UsageRecord = z.infer<typeof RecordSchema>;

/** What to keep of a finished exchange, or null when there's nothing to count. */
export function recordOf(e: TraceEntry): UsageRecord | null {
  if (e.kind !== "model" || !e.backendKind || e.backendKind === "demo") return null;
  if (!e.usage && e.status !== "aborted") return null;
  const { input, output, cached, costUsd } = e.usage ?? { input: 0, output: 0, cached: 0, costUsd: undefined };
  const base = { at: e.endedAt ?? Date.now(), kind: e.backendKind, label: e.backendLabel ?? e.backendKind, model: e.model || "default", step: e.step, input, output, cached };
  if (!e.usage) return { ...base, unmeasured: true };
  const local = e.backendKind === "ollama" || e.backendKind === "openai";
  const cost = local ? 0 : (costUsd ?? priceOf(base.model, base));
  return cost === undefined ? base : { ...base, cost };
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function addTo(rows: Map<string, UsageRow>, r: UsageRecord) {
  const d = new Date(r.at);
  const [day, hour] = [dayOf(d), d.getHours()];
  const key = JSON.stringify([day, hour, r.kind, r.label, r.model, r.step]);
  let row = rows.get(key);
  if (!row) rows.set(key, (row = { day, hour, kind: r.kind, label: r.label, model: r.model, step: r.step, requests: 0, unmeasured: 0, input: 0, output: 0, cached: 0, cost: 0, unpriced: 0 }));
  row.requests++;
  row.input += r.input;
  row.output += r.output;
  row.cached += r.cached;
  row.cost += r.cost ?? 0;
  if (r.unmeasured) row.unmeasured++;
  else if (r.cost === undefined) row.unpriced++;
}

/** Lines that can't be read are left out: one may have been cut short by a crash. */
export function parseRecords(text: string): UsageRecord[] {
  return text.split("\n").flatMap((line) => {
    if (!line.trim()) return [];
    try {
      const r = RecordSchema.safeParse(JSON.parse(line));
      return r.success ? [r.data] : [];
    } catch {
      return [];
    }
  });
}

const read = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
};

let rows: Map<string, UsageRow> | null = null;
function loaded() {
  if (!rows) {
    rows = new Map();
    for (const r of parseRecords(read(FILE()))) addTo(rows, r);
  }
  return rows;
}

/** Count a finished exchange. Never throws: counting mustn't spoil the answer. */
export function countUsage(e: TraceEntry) {
  try {
    const r = recordOf(e);
    if (!r) return;
    addTo(loaded(), r);
    mkdirSync(dir(), { recursive: true });
    appendFileSync(FILE(), `${JSON.stringify(r)}\n`, { mode: 0o600 });
  } catch (err) {
    console.error("[amanuensis] couldn't record usage:", (err as Error).message);
  }
}

// ------------------------------------------------------------------ subscription limits

const LimitsSchema = z.array(z.object({ kind: z.enum(["claude-cli", "codex-cli"]), windows: z.array(z.object({ name: z.string(), percent: z.number(), resetsAt: z.number().nullable() })), at: z.number() }));

let limits: Limits[] | null = null;
function knownLimits(): Limits[] {
  if (!limits) {
    try {
      limits = LimitsSchema.parse(JSON.parse(read(LIMITS())));
    } catch {
      limits = [];
    }
  }
  return limits;
}

export function noteLimits(kind: Limits["kind"], windows: LimitWindow[]) {
  if (!windows.length) return;
  limits = [...knownLimits().filter((l) => l.kind !== kind), { kind, windows, at: Date.now() }];
  try {
    mkdirSync(dir(), { recursive: true });
    writeFileAtomic(LIMITS(), JSON.stringify(limits), 0o600);
  } catch (err) {
    console.error("[amanuensis] couldn't record limits:", (err as Error).message);
  }
}

const lengthName = (minutes: number) => (minutes === 10_080 ? "Weekly" : minutes % 1440 === 0 ? `${minutes / 1440}-day` : minutes % 60 === 0 ? `${minutes / 60}-hour` : `${minutes}-minute`);
const CLAUDE_WINDOWS: Record<string, string> = { five_hour: "5-hour", seven_day: "Weekly" };

/** From the `rate_limit_event` that Claude Code sends with an answer. */
export function claudeWindows(info: any): LimitWindow[] {
  return Object.entries((info?.unifiedWindows ?? {}) as Record<string, any>).flatMap(([key, w]) =>
    typeof w?.utilization === "number" ? [{ name: CLAUDE_WINDOWS[key] ?? key.replace(/_/g, " "), percent: Math.round(w.utilization * 1000) / 10, resetsAt: typeof w.resetsAt === "number" ? w.resetsAt * 1000 : null }] : [],
  );
}

/** From Codex's `account/rateLimits/read`. */
export function codexWindows(result: any): LimitWindow[] {
  return [result?.rateLimits?.primary, result?.rateLimits?.secondary].flatMap((w) =>
    typeof w?.usedPercent === "number" ? [{ name: w.windowDurationMins ? lengthName(w.windowDurationMins) : "Limit", percent: w.usedPercent, resetsAt: typeof w.resetsAt === "number" ? w.resetsAt * 1000 : null }] : [],
  );
}

export function usageReport(): UsageReport {
  const now = new Date();
  return { today: dayOf(now), hour: now.getHours(), rows: [...loaded().values()], limits: knownLimits() };
}
