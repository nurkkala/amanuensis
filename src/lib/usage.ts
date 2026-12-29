// Tokens, cost and subscription limits, as the server has counted them.
import type { BackendKind } from "../../shared/schemas";
import type { Limits, LimitWindow, UsageReport, UsageRow } from "../../shared/usage";
import { createStore } from "./store";

export type Range = "today" | "week" | "month" | "all";
export const RANGES: Record<Range, string> = { today: "Today", week: "7 days", month: "30 days", all: "All" };

export const usageStore = createStore<{ report: UsageReport | null; open: boolean; error: string }>({ report: null, open: false, error: "" });

export async function loadUsage(fresh = false) {
  try {
    const res = await fetch(`/api/usage${fresh ? "?fresh=1" : ""}`);
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    usageStore.set({ report: (await res.json()) as UsageReport, error: "" });
  } catch (err) {
    usageStore.set({ error: (err as Error).message });
  }
}

/** The providers, always in this order, so that each keeps its color. */
export const PROVIDERS: { kind: BackendKind; name: string }[] = [
  { kind: "claude-cli", name: "Claude" },
  { kind: "codex-cli", name: "Codex" },
  { kind: "ollama", name: "Ollama" },
  { kind: "openai", name: "Local server" },
];
export const providerName = (kind: BackendKind) => PROVIDERS.find((p) => p.kind === kind)?.name ?? kind;

const JOBS: Record<string, string> = {
  review: "Paragraph reviews",
  fact_check: "Fact-checks",
  queries: "Research",
  research: "Research",
  document_review: "Whole-document reviews",
  alignment: "Whole-document reviews",
  citation_check: "Citation checks",
  chat: "Chat",
  transform: "Rewrites and drafts",
  rewrite_elsewhere: "Rewrites and drafts",
  note_reply: "Margin note replies",
  figure_draft: "Figures",
  figure_suggest: "Figures",
  chart_design: "Figures",
  caption: "Figures",
  style_learn: "Style guide",
};
export const jobName = (step: string) => JOBS[step] ?? (/outline|structure|plan/.test(step) ? "Outlines" : /check|consist|claim|term|section/.test(step) ? "Document checks" : "Other");

const back = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function inRange(rows: UsageRow[], range: Range, today: string): UsageRow[] {
  if (range === "all") return rows;
  const from = back(today, { today: 0, week: 6, month: 29 }[range]);
  return rows.filter((r) => r.day >= from && r.day <= today);
}

export interface Totals {
  requests: number;
  unmeasured: number;
  input: number;
  output: number;
  cached: number;
  cost: number;
  unpriced: number;
}
export function total(rows: UsageRow[]): Totals {
  const t: Totals = { requests: 0, unmeasured: 0, input: 0, output: 0, cached: 0, cost: 0, unpriced: 0 };
  for (const r of rows) for (const k of Object.keys(t) as (keyof Totals)[]) t[k] += r[k];
  return t;
}

/** Added up by something about them, the most tokens first. */
export function groupBy(rows: UsageRow[], key: (r: UsageRow) => string): (Totals & { name: string })[] {
  const groups = new Map<string, UsageRow[]>();
  for (const r of rows) groups.set(key(r), [...(groups.get(key(r)) ?? []), r]);
  return [...groups].map(([name, list]) => ({ name, ...total(list) })).sort((a, b) => b.input + b.output - a.input - a.output);
}

export interface Bucket {
  key: string;
  label: string;
  tokens: Partial<Record<BackendKind, number>>;
  total: number;
}

const short = (day: string) => new Date(`${day}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric" });

/** Tokens over time: by hour for today, by day, or by month when that would be too many days. */
export function buckets(rows: UsageRow[], range: Range, today: string): Bucket[] {
  const list = inRange(rows, range, today);
  let slots: { key: string; label: string }[];
  let keyOf = (r: UsageRow) => r.day;
  if (range === "today") {
    slots = Array.from({ length: 24 }, (_, h) => ({ key: String(h), label: `${h}:00` }));
    keyOf = (r) => String(r.hour);
  } else {
    const first = range === "all" ? list.reduce((a, r) => (r.day < a ? r.day : a), back(today, 6)) : back(today, range === "week" ? 6 : 29);
    const days: string[] = [];
    for (let d = today; d >= first && days.length <= 62; d = back(d, 1)) days.unshift(d);
    slots = days.map((d) => ({ key: d, label: short(d) }));
    if (days.length > 62) {
      keyOf = (r) => r.day.slice(0, 7);
      slots = [];
      for (let [y, m] = first.split("-").map(Number); `${y}-${String(m).padStart(2, "0")}` <= today.slice(0, 7); m === 12 ? (y++, (m = 1)) : m++)
        slots.push({ key: `${y}-${String(m).padStart(2, "0")}`, label: new Date(y, m - 1, 1).toLocaleDateString([], { month: "short", year: "numeric" }) });
    }
  }
  const out = new Map(slots.map((s) => [s.key, { ...s, tokens: {}, total: 0 } as Bucket]));
  for (const r of list) {
    const b = out.get(keyOf(r));
    if (!b) continue;
    const n = r.input + r.output;
    b.tokens[r.kind] = (b.tokens[r.kind] ?? 0) + n;
    b.total += n;
  }
  return [...out.values()];
}

/** The top of an axis: 1, 2 or 5 times a power of ten. */
export function niceMax(n: number): number {
  if (n <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(n));
  return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= n)!;
}

// ------------------------------------------------------------------ limits

/** A window that has started again since the figure was given says nothing about now. */
export const isCurrent = (w: LimitWindow, now = Date.now()) => w.resetsAt === null || w.resetsAt > now;
/** The window nearest its limit. */
export const tightest = (l: Limits, now = Date.now()) => l.windows.filter((w) => isCurrent(w, now)).sort((a, b) => b.percent - a.percent)[0] as LimitWindow | undefined;
export const levelOf = (percent: number): "ok" | "warn" | "high" => (percent >= 90 ? "high" : percent >= 75 ? "warn" : "ok");

// ------------------------------------------------------------------ in words

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
export const tokens = (n: number) => (n < 10_000 ? n.toLocaleString("en-US") : compact.format(n));
export const dollars = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const percent = (n: number) => `${n > 0 && n < 1 ? "<1" : Math.round(n)}%`;
/** The cost of some work, when it's known. */
export const costText = (t: Totals) => (t.unpriced && !t.cost ? "price not known" : `${dollars(t.cost)}${t.unpriced ? "+" : ""}`);
export const resetText = (w: LimitWindow, now = Date.now()) => {
  if (w.resetsAt === null) return "";
  if (!isCurrent(w, now)) return "Has reset since this was reported";
  const d = new Date(w.resetsAt);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return `Resets ${d.toDateString() === new Date(now).toDateString() ? `at ${time}` : `${d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}, ${time}`}`;
};
