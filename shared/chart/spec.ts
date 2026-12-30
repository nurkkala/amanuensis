// How a chart is written in a document: settings, a line of three dashes, and the data.
//
//   type: line
//   x: Length
//   y: Delay, Jitter
//   ---
//   Length,Delay,Jitter
//   1 m,5 ns,0.3 ns
import { counted } from "../counts";
import { ChartError, csvLine, MAX_COLUMNS, MAX_ROWS, parseCsv, tidyTable, toCsv, type DataTable } from "./table";

export const CHART_TYPES = ["bar", "line", "scatter", "area", "histogram"] as const;
export type ChartType = (typeof CHART_TYPES)[number];
export const SCALES = ["linear", "log"] as const;
export type Scale = (typeof SCALES)[number];
/** In the order series take them, which is what keeps neighbours apart for color-blind readers. */
export const COLORS = ["blue", "orange", "aqua", "yellow", "magenta", "green", "violet", "red"] as const;
export type ColorName = (typeof COLORS)[number];
export const MAX_SERIES = COLORS.length;

export interface ChartSpec {
  type: ChartType;
  /** Column names, as in the data. */
  x: string;
  y: string[];
  /** A column whose values split one y column into series. */
  group: string;
  /** Columns holding ± values, in the same order as `y`. */
  error: string[];
  stacked: boolean;
  horizontal: boolean;
  xScale: Scale;
  yScale: Scale;
  /** Whether the value axis starts at zero. Null leaves it to the type. */
  zero: boolean | null;
  title: string;
  xTitle: string;
  yTitle: string;
  /** Names from COLORS or #rrggbb, in the order of the series. */
  colors: string[];
  /** A category or series to stand out; the others go gray. */
  highlight: string;
  /** Write the values on the marks. */
  values: boolean;
  bins: number | null;
  /** Leave out cells that hold words where numbers belong. */
  skipText: boolean;
}

export const emptySpec = (): ChartSpec => ({ type: "bar", x: "", y: [], group: "", error: [], stacked: false, horizontal: false, xScale: "linear", yScale: "linear", zero: null, title: "", xTitle: "", yTitle: "", colors: [], highlight: "", values: false, bins: null, skipText: false });

export interface Chart {
  spec: ChartSpec;
  data: DataTable;
}

export const normalColor = (text: string): string | null => {
  const c = text.trim().toLowerCase();
  if ((COLORS as readonly string[]).includes(c)) return c;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(c);
  return short ? `#${short.slice(1).map((d) => d + d).join("")}` : /^#[0-9a-f]{6}$/.test(c) ? c : null;
};

type Setter = (spec: ChartSpec, value: string, line: number) => void;
const oneOf =
  <K extends keyof ChartSpec>(key: K, values: readonly string[]): Setter =>
  (s, v, line) => {
    if (!values.includes(v.toLowerCase())) throw new ChartError(`“${v}” isn't one of the choices here: ${values.join(", ")}.`, line);
    s[key] = v.toLowerCase() as ChartSpec[K];
  };
const flag = (v: string, line: number) => {
  if (/^(yes|true|on)$/i.test(v)) return true;
  if (/^(no|false|off)$/i.test(v)) return false;
  throw new ChartError(`Write yes or no here, not “${v}”.`, line);
};
const list = (v: string) => (parseCsv(v).rows[0] ?? []).filter(Boolean);
const name = (v: string) => list(v).join(", ");
const words = (v: string) => (/^".*"$/.test(v) ? name(v) : v);

const SETTINGS: Record<string, Setter> = {
  type: oneOf("type", CHART_TYPES),
  x: (s, v) => (s.x = words(v)),
  y: (s, v) => (s.y = list(v)),
  group: (s, v) => (s.group = words(v)),
  error: (s, v) => (s.error = list(v)),
  stacked: (s, v, l) => (s.stacked = flag(v, l)),
  horizontal: (s, v, l) => (s.horizontal = flag(v, l)),
  "x-scale": oneOf("xScale", SCALES),
  "y-scale": oneOf("yScale", SCALES),
  zero: (s, v, l) => (s.zero = flag(v, l)),
  title: (s, v) => (s.title = v),
  "x-title": (s, v) => (s.xTitle = v),
  "y-title": (s, v) => (s.yTitle = v),
  colors: (s, v, l) =>
    (s.colors = list(v).map((c) => {
      const known = normalColor(c);
      if (!known) throw new ChartError(`“${c}” isn't a color used here. Use ${COLORS.join(", ")}, or a code such as #257de0.`, l);
      return known;
    })),
  highlight: (s, v) => (s.highlight = words(v)),
  values: (s, v, l) => (s.values = flag(v, l)),
  bins: (s, v, l) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 2 || n > 100) throw new ChartError("The number of bins should be a whole number from 2 to 100.", l);
    s.bins = n;
  },
  "skip-text": (s, v, l) => (s.skipText = flag(v, l)),
};
const ALIASES: Record<string, string> = { colours: "colors", colour: "colors", color: "colors", errors: "error" };

/** Read a chart's source, or throw a ChartError that says which line to look at. */
export function parseChart(source: string): Chart {
  if (!source.trim()) throw new ChartError("Nothing to draw yet. A chart has settings, a line with ---, and its data.");
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const end = lines.findIndex((l) => /^\s*-{3,}\s*$/.test(l));
  if (end < 0) throw new ChartError("Put the data under a line with three dashes: ---");
  const spec = emptySpec();
  for (let i = 0; i < end; i++) {
    const text = lines[i].trim();
    if (!text || text.startsWith("#")) continue;
    const m = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(text);
    if (!m) throw new ChartError(`“${text.slice(0, 40)}” isn't a setting. Settings look like “type: bar”.`, i + 1);
    const key = ALIASES[m[1].toLowerCase()] ?? m[1].toLowerCase();
    const set = Object.hasOwn(SETTINGS, key) ? SETTINGS[key] : null;
    if (!set) throw new ChartError(`There's no setting called “${m[1]}”. The settings are: ${Object.keys(SETTINGS).join(", ")}.`, i + 1);
    if (m[2]) set(spec, m[2].trim(), i + 1);
  }
  const { rows, lines: at } = parseCsv(lines.slice(end + 1).join("\n"));
  if (rows.length < 2) throw new ChartError("The data needs column names on the first line and at least one row under it.", Math.min(end + 2, lines.length));
  const extra = rows.findIndex((r, i) => i > 0 && r.length > rows[0].length);
  if (extra > 0) throw new ChartError(`This row has ${counted(rows[extra].length, "cell")}, but there ${rows[0].length === 1 ? "is" : "are"} ${counted(rows[0].length, "column")}. Put quotes round a cell that has a comma in it.`, end + 2 + at[extra]);
  if (rows.length - 1 > MAX_ROWS) throw new ChartError(`That's ${(rows.length - 1).toLocaleString("en")} rows. A chart can have up to ${MAX_ROWS.toLocaleString("en")}.`);
  if (rows[0].length > MAX_COLUMNS) throw new ChartError(`That's ${rows[0].length} columns. A chart can have up to ${MAX_COLUMNS}.`);
  return { spec, data: tidyTable({ columns: rows[0], rows: rows.slice(1) }) };
}

const yes = (b: boolean) => (b ? "yes" : "");
const line = (s: string) => s.replace(/\s+/g, " ").replace(/```/g, "'''").trim();

/** Only what differs from the defaults is written. */
export function formatChart({ spec: s, data }: Chart): string {
  const settings: [string, string][] = [
    ["type", s.type],
    ["x", s.x && csvLine([s.x])],
    ["y", csvLine(s.y)],
    ["group", s.group && csvLine([s.group])],
    ["error", csvLine(s.error)],
    ["stacked", yes(s.stacked)],
    ["horizontal", yes(s.horizontal)],
    ["x-scale", s.xScale === "log" ? "log" : ""],
    ["y-scale", s.yScale === "log" ? "log" : ""],
    ["zero", s.zero === null ? "" : s.zero ? "yes" : "no"],
    ["title", s.title],
    ["x-title", s.xTitle],
    ["y-title", s.yTitle],
    ["colors", s.colors.join(", ")],
    ["highlight", s.highlight && csvLine([s.highlight])],
    ["values", yes(s.values)],
    ["bins", s.bins ? String(s.bins) : ""],
    ["skip-text", yes(s.skipText)],
  ];
  return [...settings.filter(([, v]) => v).map(([k, v]) => `${k}: ${line(v)}`), "---", toCsv(tidyTable(data))].join("\n");
}

/** Where a column is, by its name (or its number, counted from 1). -1 when there's no such column. */
export function findColumn(data: DataTable, wanted: string): number {
  const plain = (s: string) => s.toLowerCase().replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
  const exact = data.columns.indexOf(wanted);
  if (exact >= 0) return exact;
  const loose = data.columns.findIndex((c) => plain(c) === plain(wanted));
  if (loose >= 0) return loose;
  const n = /^\d+$/.test(wanted.trim()) ? Number(wanted) - 1 : -1;
  return n >= 0 && n < data.columns.length ? n : -1;
}

/** The columns a chart draws, by name. */
export const usedColumns = (s: ChartSpec) => [...new Set([s.x, ...s.y, s.group, ...s.error].filter(Boolean))];
