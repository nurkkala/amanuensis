// The part of a chart an AI may decide: its type, which columns go where, and the words around it.
// There is no field here for a value. The numbers in the chart are always the table's own.
import { z } from "zod";
import { CHART_TYPES, COLORS, emptySpec, findColumn, normalColor, SCALES, type Chart, type ChartSpec } from "./spec";
import { ChartError, columnKind, isMissing, type DataTable } from "./table";

export const ChartDesignSchema = z.object({
  type: z.enum(CHART_TYPES),
  x: z.string().describe("Name of the column along the x axis. Empty for a histogram"),
  y: z.array(z.string()).describe("Names of the columns to draw: one series each"),
  group: z.string().describe("Name of a column whose words split one y column into series, or empty"),
  error: z.array(z.string()).describe("Names of columns that hold the ± error of each y column, or empty"),
  stacked: z.boolean().describe("Stack the series, for parts of a whole"),
  horizontal: z.boolean().describe("Bars run sideways, for long names"),
  xScale: z.enum(SCALES),
  yScale: z.enum(SCALES),
  values: z.boolean().describe("Write each value on its mark, when there are few"),
  highlight: z.string().describe("One category or series to stand out, or empty"),
  colors: z.array(z.enum(COLORS)).describe("Colors for the series in order. Empty for the usual ones"),
  xTitle: z.string().describe("Axis title, or empty to use the column's name"),
  yTitle: z.string().describe("Axis title, or empty to use the column's name"),
  caption: z.string().describe("What the chart shows, in under 15 words"),
  note: z.string().describe("Anything asked for that this can't do, or empty"),
});
export type ChartDesign = z.infer<typeof ChartDesignSchema>;

const numbersIn = (text: string) => (text.replace(/[−–]/g, "-").match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => String(Number(n.replace(/,(?=\d{3}\b)/g, "").replace(",", ".")) || n));

/** Numbers in some words that aren't in any of the texts they should have come from. */
export function unbackedNumbers(words: string, backing: string[]): string[] {
  const known = new Set(backing.flatMap(numbersIn));
  return [...new Set(numbersIn(words))].filter((n) => !known.has(n));
}

export interface DesignedChart {
  chart: Chart;
  caption: string;
  /** What to tell the author: what the model couldn't do, and words left out for holding stray numbers. */
  notes: string[];
}

/**
 * Put a model's design round the author's data. Columns must be ones the table has, and words with
 * a number that is neither in the data nor in `backing` are left out. The data itself passes
 * straight through.
 */
export function applyDesign(data: DataTable, design: ChartDesign, backing: string[] = [], before?: ChartSpec): DesignedChart {
  const column = (name: string, what: string) => {
    if (!name.trim() || isMissing(name)) return "";
    const i = findColumn(data, name);
    if (i < 0) throw new ChartError(`There's no column called “${name}” for ${what}. The columns are: ${data.columns.map((c) => `“${c}”`).join(", ")}.`);
    return data.columns[i];
  };
  const notes: string[] = [];
  const sources = [...backing, ...data.columns, ...data.rows.flat()];
  const words = (text: string, what: string) => {
    const s = text.replace(/\s+/g, " ").trim();
    const stray = unbackedNumbers(s, sources);
    if (!stray.length) return s;
    notes.push(`Left out the suggested ${what}, because ${stray.join(", ")} isn't in your data or text.`);
    return "";
  };
  const group = column(design.group, "the groups");
  const x = column(design.x, "x");
  const y = [...new Set(design.y.map((c) => column(c, "y")).filter(Boolean))].filter((c) => c !== x || design.type === "histogram");
  const spec: ChartSpec = {
    ...emptySpec(),
    type: design.type,
    x: design.type === "histogram" ? "" : x,
    y,
    group: design.type === "histogram" || group === x || y.includes(group) ? "" : group,
    error: design.type === "histogram" || design.type === "area" || design.stacked ? [] : design.error.map((c) => column(c, "the error bars")).filter(Boolean).slice(0, y.length || undefined),
    stacked: design.stacked && (design.type === "bar" || design.type === "area"),
    horizontal: design.horizontal && design.type === "bar",
    xScale: design.type === "line" || design.type === "scatter" ? design.xScale : "linear",
    yScale: design.type === "histogram" || design.stacked ? "linear" : design.yScale,
    values: design.values,
    colors: design.colors.map((c) => normalColor(c)).filter((c): c is string => !!c),
    xTitle: words(design.xTitle, "x-axis title"),
    yTitle: words(design.yTitle, "y-axis title"),
    // Settings only the author can make stay as they are.
    title: before?.title ?? "",
    zero: before?.zero ?? null,
    bins: design.type === "histogram" ? (before?.bins ?? null) : null,
    skipText: before?.skipText ?? false,
  };
  // A name that isn't there would stop the chart from being drawn.
  const wanted = design.highlight.trim().toLowerCase();
  const names = [...data.rows.map((r) => r[findColumn(data, spec.x || data.columns[0])]), ...spec.y, ...(spec.group ? data.rows.map((r) => r[findColumn(data, spec.group)]) : [])];
  spec.highlight = (wanted && names.find((n) => n.trim().toLowerCase() === wanted)) || "";
  if (design.note.trim()) notes.unshift(design.note.trim());
  return { chart: { spec, data }, caption: words(design.caption, "caption"), notes };
}

export interface ColumnSummary {
  name: string;
  kind: string;
  examples: string[];
  empty: number;
}
/** What a model needs to know about the data to design a chart. */
export const describeData = (data: DataTable): ColumnSummary[] =>
  data.columns.map((name, i) => {
    const cells = data.rows.map((r) => r[i]);
    const kept = cells.filter((c) => !isMissing(c));
    return { name, kind: columnKind(data, i), examples: [...new Set(kept)].slice(0, 6).map((c) => c.slice(0, 40)), empty: cells.length - kept.length };
  });

/** A sensible chart without any AI: what a new chart starts from. */
export function defaultSpec(data: DataTable): ChartSpec {
  const kinds = data.columns.map((_, i) => columnKind(data, i));
  const numeric = data.columns.filter((_, i) => kinds[i] === "number");
  const isError = (c: string) => /(^|\b)(±|error|err|sd|sem|std|ci|uncertainty|deviation)(\b|$)/i.test(c);
  const first = kinds.findIndex((k) => k === "text" || k === "date");
  const x = first >= 0 ? first : numeric.length > 1 ? data.columns.indexOf(numeric[0]) : -1;
  const y = numeric.filter((c) => c !== data.columns[x] && !isError(c));
  const errors = numeric.filter(isError);
  if (x < 0) return { ...emptySpec(), type: "histogram", y: numeric.slice(0, 1) };
  return { ...emptySpec(), type: kinds[x] === "text" ? "bar" : "line", x: data.columns[x], y: y.slice(0, 8), error: y.length && errors.length === y.length ? errors : [] };
}
