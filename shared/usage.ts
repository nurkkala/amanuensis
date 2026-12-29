// Tokens, cost and subscription limits: what the server keeps and the dashboard shows.
import type { BackendKind } from "./schemas";

/** Everything of one sort in one hour, added up. */
export interface UsageRow {
  /** Local day, as 2026-12-29. */
  day: string;
  hour: number;
  kind: BackendKind;
  label: string;
  model: string;
  step: string;
  requests: number;
  /** Requests stopped before their tokens were known. */
  unmeasured: number;
  /** Input includes what was read from a cache. */
  input: number;
  output: number;
  cached: number;
  /** What it would have cost at API prices, in dollars. */
  cost: number;
  /** Requests that used tokens but have no known price. */
  unpriced: number;
}

export interface LimitWindow {
  name: string;
  /** 0 to 100. */
  percent: number;
  /** When it starts again, in milliseconds. */
  resetsAt: number | null;
}

/** How much of a subscription is used, by everything on the account and not only Amanuensis. */
export interface Limits {
  kind: BackendKind;
  windows: LimitWindow[];
  /** When the service said so. */
  at: number;
}

export interface UsageReport {
  today: string;
  hour: number;
  rows: UsageRow[];
  limits: Limits[];
}
