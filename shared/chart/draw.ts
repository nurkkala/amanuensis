// Draws a chart as plain SVG: shapes and text only, so that it looks the same in the editor, in a
// browser, in Word and in print. Every value comes from the chart's own data.
import { capital, counted, inWords } from "../counts";
import type { ChartSpec, ColorName } from "./spec";
import { COLORS, findColumn, MAX_SERIES, parseChart, type Chart } from "./spec";
import { ChartError, columnKind, isMissing, numberColumn, readDate, type DataTable, type NumberColumn } from "./table";

export type ChartTheme = "light" | "dark";

// Checked for color-blind readers in this order, on the app's own light and dark pages.
const HUES: Record<ChartTheme, Record<ColorName, string>> = {
  light: { blue: "#257de0", orange: "#f47230", aqua: "#00b894", yellow: "#f2a600", magenta: "#ee7fac", green: "#008a17", violet: "#6a4ce2", red: "#ec4647" },
  dark: { blue: "#338ced", orange: "#e76624", aqua: "#00a888", yellow: "#d28e05", magenta: "#e24d8b", green: "#0aac23", violet: "#9887ef", red: "#eb6263" },
};
const INK = {
  light: { surface: "#ffffff", text: "#191919", soft: "#5c5c5c", grid: "#e4e4e4", axis: "#b5b5b5", muted: "#b9bcc2" },
  dark: { surface: "#1c1c1e", text: "#efefef", soft: "#a8a8a8", grid: "#343438", axis: "#55555b", muted: "#5f636b" },
};
const FONT = `"Helvetica Neue", Helvetica, Arial, sans-serif`;
const W = 640;
const PLOT_H = 280;

export interface Point {
  /** A number, a date in milliseconds, or the place in the list of categories. */
  x: number;
  y: number | null;
  error: number | null;
  /** Counted from 0, in the data. */
  row: number;
}
export interface Series {
  name: string;
  points: Point[];
}
export interface Compiled {
  spec: ChartSpec;
  xKind: "number" | "date" | "category";
  categories: string[];
  series: Series[];
  xTitle: string;
  yTitle: string;
  /** What was left out, in words. Empty when everything was drawn. */
  notes: string[];
}

const titled = (c: NumberColumn) => (c.unit && !/^[$€£¥%]$/.test(c.unit) && !c.name.toLowerCase().includes(c.unit.toLowerCase()) ? `${c.name} (${c.unit})` : c.name);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function columnAt(data: DataTable, name: string, what: string): number {
  const i = findColumn(data, name);
  if (i < 0) throw new ChartError(`There's no column called “${name}” for ${what}. The columns are: ${data.columns.map((c) => `“${c}”`).join(", ")}.`);
  return i;
}

/** The numbers a chart will show, all read from its data. Throws a ChartError that says what to put right. */
export function compileChart({ spec: given, data }: Chart): Compiled {
  const spec = { ...given };
  const notes: string[] = [];
  const kinds = data.columns.map((_, i) => columnKind(data, i));
  const numeric = data.columns.filter((_, i) => kinds[i] === "number");
  if (!spec.x && spec.type !== "histogram") spec.x = data.columns[0];
  const x = spec.x ? columnAt(data, spec.x, "x") : -1;
  if (!spec.y.length) spec.y = spec.type === "histogram" ? (x >= 0 ? [data.columns[x]] : numeric.slice(0, 1)) : numeric.filter((c) => c !== data.columns[x] && c !== spec.group && !spec.error.includes(c));
  if (!spec.y.length) throw new ChartError("There's no column of numbers to draw. Choose one with “y:”.");
  const ys = spec.y.map((name) => numberColumn(data, columnAt(data, name, "y"), spec.skipText));
  for (const c of ys) if (c.skipped) notes.push(`${capital(counted(c.skipped, "cell"))} of “${c.name}” left out: not a number`);
  const units = [...new Set(ys.map((c) => c.unit).filter(Boolean))];
  if (units.length > 1) throw new ChartError(`These columns are in different units (${units.join(" and ")}), so they can't share an axis. Draw them in separate charts.`);

  if (spec.type === "histogram") {
    if (ys.length > 1) throw new ChartError("A histogram shows one column. Choose one for “y”.");
    return histogram(spec, ys[0], notes);
  }

  // ---- x
  const xCells = data.rows.map((r) => r[x]);
  let xKind: Compiled["xKind"] = "category";
  let xs: (number | null)[] = [];
  let xTitle = data.columns[x];
  if (spec.type !== "bar") {
    if (kinds[x] === "date") {
      xKind = "date";
      xs = xCells.map((c) => (isMissing(c) ? null : readDate(c)));
    } else if (kinds[x] === "number") {
      try {
        const c = numberColumn(data, x, spec.skipText);
        xKind = "number";
        xs = c.values;
        xTitle = titled(c);
        if (c.skipped) notes.push(`${capital(counted(c.skipped, "row"))} left out: “${c.name}” isn't a number there`);
      } catch (err) {
        if (spec.type === "scatter" || spec.xScale === "log") throw err;
        // A line can still go from one label to the next.
      }
    }
    if (spec.type === "scatter" && xKind === "category") throw new ChartError(`A scatter chart needs numbers for x, and “${data.columns[x]}” has words. Use a bar or line chart, or choose another column.`);
  }
  if (spec.xScale === "log" && xKind !== "number") throw new ChartError(`A log scale for x needs numbers, and ${spec.type === "bar" ? "bars stand on categories" : `“${data.columns[x]}” isn't all numbers`}.`);

  // ---- error bars
  if (spec.error.length > ys.length) throw new ChartError(`There are more error columns (${spec.error.length}) than y columns (${ys.length}). Give one for each, in the same order.`);
  if (spec.error.length && (spec.stacked || spec.type === "area")) throw new ChartError("Error bars can't be shown on stacked or area charts. Use bars side by side, a line or points.");
  const errors = ys.map((c, i) => {
    if (!spec.error[i]) return spec.stacked || spec.type === "area" ? c.errors.map(() => null) : c.errors;
    const at = columnAt(data, spec.error[i], "the error bars");
    const e = numberColumn(data, at, spec.skipText);
    const bad = e.values.findIndex((v) => v !== null && v < 0);
    if (bad >= 0) throw new ChartError(`An error can't be negative: row ${bad + 1} of “${e.name}” is ${data.rows[bad][at]}.`);
    if (e.unit && c.unit && e.unit !== c.unit) throw new ChartError(`“${e.name}” is in ${e.unit}, but “${c.name}” is in ${c.unit}.`);
    return e.values;
  });

  // ---- series
  let categories: string[] = [];
  const series: Series[] = [];
  if (spec.group) {
    const g = columnAt(data, spec.group, "the groups");
    if (ys.length > 1) throw new ChartError("With “group”, choose one y column: the groups become the series.");
    const names = [...new Set(data.rows.map((r) => r[g] || "(blank)"))];
    if (names.length > MAX_SERIES) throw new ChartError(`“${data.columns[g]}” has ${inWords(names.length)} different values, and a chart can tell ${inWords(MAX_SERIES)} series apart at most.`);
    if (xKind === "category") categories = [...new Set(xCells)];
    for (const name of names) {
      const points: Point[] = [];
      const seen = new Map<number, number>();
      data.rows.forEach((r, row) => {
        if ((r[g] || "(blank)") !== name) return;
        const at = xKind === "category" ? categories.indexOf(xCells[row]) : xs[row];
        if (at === null) return;
        if (seen.has(at) && spec.type !== "scatter") throw new ChartError(`Rows ${seen.get(at)! + 1} and ${row + 1} are both “${xCells[row]}” in “${name}”. Each needs a row of its own.`);
        seen.set(at, row);
        points.push({ x: at, y: ys[0].values[row], error: errors[0][row], row });
      });
      series.push({ name, points });
    }
  } else {
    if (ys.length > MAX_SERIES) throw new ChartError(`That's ${inWords(ys.length)} series, and a chart can tell ${inWords(MAX_SERIES)} apart at most.`);
    if (xKind === "category") categories = xCells;
    ys.forEach((c, i) =>
      series.push({
        name: c.name,
        points: data.rows.flatMap((_, row) => {
          const at = xKind === "category" ? row : xs[row];
          return at === null ? [] : [{ x: at, y: c.values[row], error: errors[i][row], row }];
        }),
      }),
    );
  }
  if (xKind !== "category" && spec.type !== "scatter") for (const s of series) s.points.sort((a, b) => a.x - b.x);
  const all = series.flatMap((s) => s.points.map((p) => ({ ...p, series: s.name })));
  if (!all.some((p) => p.y !== null)) throw new ChartError("No row has a value for both x and y.");
  if (spec.type === "bar" && categories.length > 60) throw new ChartError(`That's ${categories.length} bars, too many to read. Use a line chart or a histogram.`);
  const gaps = all.filter((p) => p.y === null).length - ys.reduce((n, c) => n + c.skipped, 0);
  if (gaps > 0) notes.push(`${capital(counted(gaps, "empty cell"))} shown as a gap`);

  if (spec.stacked) {
    if (spec.type !== "bar" && spec.type !== "area") throw new ChartError("Only bar and area charts can be stacked.");
    if (spec.yScale === "log") throw new ChartError("Stacked charts can't use a log scale: the parts wouldn't add up to the whole.");
    const below = all.find((p) => p.y !== null && p.y < 0);
    if (below) throw new ChartError(`Row ${below.row + 1} of “${below.series}” is negative, so it can't be stacked. Put the bars side by side.`);
  }
  const above = "A log scale can only show numbers above zero, and row";
  const badY = spec.yScale === "log" ? all.find((p) => p.y !== null && p.y <= 0) : undefined;
  if (badY) throw new ChartError(`${above} ${badY.row + 1} of “${badY.series}” is ${badY.y}.`);
  const badX = spec.xScale === "log" ? all.find((p) => p.x <= 0) : undefined;
  if (badX) throw new ChartError(`${above} ${badX.row + 1} of “${data.columns[x]}” is ${badX.x}.`);
  if (spec.highlight && ![...categories, ...series.map((s) => s.name)].some((c) => same(c, spec.highlight))) throw new ChartError(`There's no “${spec.highlight}” to highlight.`);

  const unit = units[0] ?? "";
  const yTitle = series.length === 1 || spec.group ? titled(ys[0]) : unit && !/^[$€£¥%]$/.test(unit) ? unit : "";
  return { spec, xKind, categories, series, xTitle: spec.xTitle || xTitle, yTitle: spec.yTitle || yTitle, notes };
}

function histogram(spec: ChartSpec, c: NumberColumn, notes: string[]): Compiled {
  if (spec.yScale === "log" || spec.xScale === "log") throw new ChartError("A histogram counts in equal steps, so it can't use a log scale.");
  const values = c.values.filter((v): v is number => v !== null).sort((a, b) => a - b);
  const [min, max] = [values[0], values.at(-1)!];
  if (min === max) throw new ChartError(`Every value of “${c.name}” is ${min}, so there's nothing to compare.`);
  const wanted = spec.bins ?? Math.min(20, Math.ceil(Math.log2(values.length) + 1));
  const step = spec.bins ? (max - min) / spec.bins : niceStep((max - min) / wanted);
  const start = spec.bins ? min : Math.floor(min / step) * step;
  const count = spec.bins ?? Math.floor((max - start) / step + 1e-9) + 1;
  const tally = Array<number>(count).fill(0);
  for (const v of values) tally[Math.min(count - 1, Math.floor((v - start) / step + 1e-9))]++;
  const edge = (i: number) => Number((start + i * step).toPrecision(12));
  // One point for each bin's left edge, and a last one for where the final bin ends.
  const points = [...tally, 0].map((y, i) => ({ x: edge(i), y, error: null, row: i }));
  return { spec, xKind: "number", categories: [], series: [{ name: c.name, points }], xTitle: spec.xTitle || titled(c), yTitle: spec.yTitle || "Count", notes };
}

// ------------------------------------------------------------------ scales and labels

export function niceStep(rough: number): number {
  const power = 10 ** Math.floor(Math.log10(rough));
  const f = rough / power;
  return (f <= 1.0001 ? 1 : f <= 2.0001 ? 2 : f <= 2.5001 ? 2.5 : f <= 5.0001 ? 5 : 10) * power;
}

interface Axis {
  at: (v: number) => number;
  ticks: { v: number; label: string }[];
  min: number;
  max: number;
}

const trim = (n: number) => String(Number(n.toPrecision(12)));
const minus = (s: string) => s.replace("-", "−");
const SUPER = "⁰¹²³⁴⁵⁶⁷⁸⁹";
function exponent(v: number): string {
  const [m, e] = v.toExponential().split("e");
  const power = [...e.replace("+", "")].map((c) => (c === "-" ? "⁻" : SUPER[Number(c)])).join("");
  return `${m === "1" ? "" : `${minus(trim(Number(m)))}×`}10${power}`;
}
export function number(v: number): string {
  if (v !== 0 && (Math.abs(v) < 1e-4 || Math.abs(v) >= 1e15)) return exponent(Number(v.toPrecision(4)));
  return minus(v.toLocaleString("en-US", { maximumSignificantDigits: 6 }));
}
/** Clean numbers, in one style along an axis. */
function labels(ticks: number[], plain: boolean): string[] {
  const max = Math.max(...ticks.map(Math.abs));
  if (plain) return ticks.map(trim);
  if (max && (max < 1e-4 || max >= 1e15)) return ticks.map((t) => (t === 0 ? "0" : exponent(t)));
  if (max < 10_000) return ticks.map(number);
  const [by, suffix] = max >= 1e12 ? [1e12, "T"] : max >= 1e9 ? [1e9, "B"] : max >= 1e6 ? [1e6, "M"] : [1e3, "K"];
  return ticks.map((t) => (t === 0 ? "0" : `${minus(trim(t / by))}${suffix}`));
}

function linear(min: number, max: number, from: number, to: number, count: number, plain = false): Axis {
  if (min === max) {
    const pad = Math.abs(min) / 2 || 1;
    [min, max] = [min - pad, max + pad];
  }
  const step = niceStep((max - min) / count);
  [min, max] = [Math.floor(min / step + 1e-9) * step, Math.ceil(max / step - 1e-9) * step];
  const ticks: number[] = [];
  for (let i = Math.round(min / step); i * step <= max + step * 1e-6; i++) ticks.push(Number((i * step).toPrecision(12)));
  const names = labels(ticks, plain);
  return { min, max, at: (v) => from + ((v - min) / (max - min)) * (to - from), ticks: ticks.map((v, i) => ({ v, label: names[i] })) };
}

function log(min: number, max: number, from: number, to: number, below = false): Axis {
  let lo = Math.floor(Math.log10(min) + 1e-9);
  let hi = Math.ceil(Math.log10(max) - 1e-9);
  // A bar must have some height, however small its value.
  if (below && 10 ** lo >= min * 0.999) lo--;
  if (lo === hi) hi++;
  const every = Math.ceil((hi - lo) / 8);
  const ticks: number[] = [];
  for (let e = lo; e <= hi; e += every) for (const m of hi - lo <= 2 ? [1, 2, 5] : [1]) if (e < hi || m === 1) ticks.push(Number((m * 10 ** e).toPrecision(3)));
  const big = ticks.some((t) => t >= 1e6 || t < 1e-3);
  return { min: 10 ** lo, max: 10 ** hi, at: (v) => from + ((Math.log10(v) - lo) / (hi - lo)) * (to - from), ticks: ticks.map((v) => ({ v, label: big ? exponent(v) : number(v) })) };
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function dates(min: number, max: number, from: number, to: number): Axis {
  const DAY = 86_400_000;
  if (min === max) [min, max] = [min - DAY, max + DAY];
  const span = (max - min) / DAY;
  const ticks: { v: number; label: string }[] = [];
  const dayOf = (v: number) => `${new Date(v).getUTCDate()} ${MONTH[new Date(v).getUTCMonth()]}`;
  if (span > 75) {
    const months = [1, 2, 3, 6, 12, 24, 60, 120, 240, 600].find((m) => span / 30.4 / m <= 7) ?? 1200;
    const first = new Date(min);
    for (let m = Math.ceil((first.getUTCFullYear() * 12 + first.getUTCMonth()) / months) * months; ; m += months) {
      const v = Date.UTC(Math.floor(m / 12), m % 12, 1);
      if (v > max) break;
      if (v >= min) ticks.push({ v, label: months >= 12 ? String(Math.floor(m / 12)) : `${MONTH[m % 12]} ${Math.floor(m / 12)}` });
    }
  } else if (span >= 3) {
    const days = [1, 2, 7, 14].find((d) => span / d <= 7) ?? 14;
    for (let v = Math.ceil(min / DAY) * DAY; v <= max; v += days * DAY) ticks.push({ v, label: dayOf(v) });
  } else {
    const step = ([1 / 12, 1 / 4, 1 / 2, 1, 2, 3, 6, 12].find((h) => (span * 24) / h <= 7) ?? 12) * (DAY / 24);
    for (let v = Math.ceil(min / step) * step; v <= max; v += step) {
      const time = new Date(v).toISOString().slice(11, 16);
      ticks.push({ v, label: time === "00:00" ? dayOf(v) : time });
    }
  }
  return { min, max, at: (v) => from + ((v - min) / (max - min)) * (to - from), ticks };
}

// ------------------------------------------------------------------ SVG

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (v: number) => String(Math.round(v * 100) / 100);
/** Cells and headings may hold Markdown emphasis. */
const plainWords = (s: string) => s.replace(/(\*\*|__|`)(.+?)\1/g, "$2").replace(/(?<![\w*])\*(\S[^*]*)\*/g, "$1").replace(/\\([\\`*_{}[\]()#+.!|-])/g, "$1");

/** About how wide some text is, in pixels. There's no page to measure it on. */
export function textWidth(s: string, size: number): number {
  let w = 0;
  for (const c of s) w += /[iljtf.,:;'|!()[\] ]/.test(c) ? 0.31 : /[mwMW@%—]/.test(c) ? 0.88 : /[A-Z]/.test(c) ? 0.69 : c > "\u2e7f" ? 1 : 0.56;
  return w * size;
}
function fit(s: string, size: number, room: number): string {
  if (textWidth(s, size) <= room) return s;
  let out = s;
  while (out.length > 1 && textWidth(`${out}…`, size) > room) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}
/** Up to `max` lines that fit. */
function wrap(s: string, size: number, room: number, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const w of s.split(" ")) {
    const next = line ? `${line} ${w}` : w;
    if (!line || textWidth(next, size) <= room) line = next;
    else {
      lines.push(line);
      line = w;
    }
  }
  lines.push(line);
  if (lines.length > max) lines.splice(max - 1, lines.length, lines.slice(max - 1).join(" "));
  return lines.map((l) => fit(l, size, room));
}

/** Each series has a shape as well as a color, so it can be told apart in black and white. */
const SHAPES: ([number, number][] | null)[] = [
  null, // a circle
  [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]],
  [[0, -1.15], [1.1, 0.85], [-1.1, 0.85]],
  [[0, -1.25], [1.25, 0], [0, 1.25], [-1.25, 0]],
  [[0, 1.15], [1.1, -0.85], [-1.1, -0.85]],
  [[-0.4, -1.1], [0.4, -1.1], [0.4, -0.4], [1.1, -0.4], [1.1, 0.4], [0.4, 0.4], [0.4, 1.1], [-0.4, 1.1], [-0.4, 0.4], [-1.1, 0.4], [-1.1, -0.4], [-0.4, -0.4]],
  [[-1.1, 0], [-0.55, -1], [0.55, -1], [1.1, 0], [0.55, 1], [-0.55, 1]],
  [[-1.1, -0.9], [0, 0], [1.1, -0.9], [1.1, 0.9], [0, 0], [-1.1, 0.9]],
];
function marker(series: number, x: number, y: number, r: number, fill: string, ring: string): string {
  const shape = SHAPES[series % SHAPES.length];
  const paint = `fill="${fill}" stroke="${ring}" stroke-width="1.5"`;
  return shape ? `<polygon points="${shape.map(([a, b]) => `${n(x + a * r)},${n(y + b * r)}`).join(" ")}" ${paint}/>` : `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" ${paint}/>`;
}

type End = "up" | "down" | "right" | "left" | "none";
/** A bar with its free end rounded and the end on the axis square. */
function bar(x0: number, y0: number, x1: number, y1: number, end: End, fill: string): string {
  const [l, r, t, b] = [Math.min(x0, x1), Math.max(x0, x1), Math.min(y0, y1), Math.max(y0, y1)];
  const c = Math.min(3, (r - l) / 2, (b - t) / 2);
  const [tl, tr, br, bl] = { up: [c, c, 0, 0], down: [0, 0, c, c], right: [0, c, c, 0], left: [c, 0, 0, c], none: [0, 0, 0, 0] }[end];
  const q = (k: number, cx: number, cy: number, x: number, y: number) => (k ? `Q${n(cx)} ${n(cy)} ${n(x)} ${n(y)}` : "");
  return `<path d="M${n(l + tl)} ${n(t)}H${n(r - tr)}${q(tr, r, t, r, t + tr)}V${n(b - br)}${q(br, r, b, r - br, b)}H${n(l + bl)}${q(bl, l, b, l, b - bl)}V${n(t + tl)}${q(tl, l, t, l + tl, t)}Z" fill="${fill}"/>`;
}

export interface DrawnChart {
  svg: string;
  width: number;
  height: number;
  notes: string[];
}

export const drawChart = (source: string, theme: ChartTheme = "light"): DrawnChart => render(compileChart(parseChart(source)), theme);

export function render(c: Compiled, theme: ChartTheme): DrawnChart {
  const { spec, series, categories } = c;
  const ink = INK[theme];
  const isBar = spec.type === "bar";
  const isHist = spec.type === "histogram";
  const isArea = spec.type === "area";
  const flat = spec.horizontal && isBar;

  // A color chosen for one series isn't also handed to another.
  const free = COLORS.filter((name) => !spec.colors.includes(name));
  const colors = series.map((_, i) => {
    const chosen = spec.colors[i] ?? free.shift() ?? COLORS[i];
    return HUES[theme][chosen as ColorName] ?? chosen;
  });
  const lit = spec.highlight ? series.findIndex((s) => same(s.name, spec.highlight)) : -1;
  const colorOf = (s: number, category = -1) => (!spec.highlight || (lit >= 0 ? lit === s : same(categories[category] ?? "", spec.highlight)) ? colors[s] : ink.muted);

  const out: string[] = [];
  const text = (x: number, y: number, s: string, o: { size?: number; anchor?: "middle" | "end"; fill?: string; bold?: boolean; turn?: number } = {}) =>
    out.push(`<text x="${n(x)}" y="${n(y)}" font-size="${o.size ?? 12}"${o.anchor ? ` text-anchor="${o.anchor}"` : ""} fill="${o.fill ?? ink.soft}"${o.bold ? ' font-weight="600"' : ""}${o.turn ? ` transform="rotate(${o.turn} ${n(x)} ${n(y)})"` : ""}>${esc(s)}</text>`);
  const rule = (x1: number, y1: number, x2: number, y2: number, color: string, width = 1) => out.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}" stroke="${color}" stroke-width="${width}"/>`);

  // ---- the range of values
  const totals = new Map<number, number>();
  if (spec.stacked) for (const s of series) for (const p of s.points) totals.set(p.x, (totals.get(p.x) ?? 0) + (p.y ?? 0));
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series)
    for (const p of s.points) {
      if (p.y === null) continue;
      const e = p.error ?? 0;
      lo = Math.min(lo, spec.stacked ? 0 : spec.yScale === "log" && p.y - e <= 0 ? p.y : p.y - e);
      hi = Math.max(hi, spec.stacked ? totals.get(p.x)! : p.y + e);
    }
  // Bars and areas are read by their length, so they start at zero whatever the settings say.
  if (spec.yScale === "linear" && (isBar || isHist || isArea || (spec.zero ?? (lo >= 0 && lo < hi * 0.5)))) [lo, hi] = [Math.min(0, lo), Math.max(0, hi)];

  // ---- title and legend
  let top = 12;
  const title = spec.title ? wrap(plainWords(spec.title), 15, W - 24, 2) : [];
  for (const l of title) text(12, (top += 18) - 3, l, { size: 15, fill: ink.text, bold: true });
  if (title.length) top += 8;
  const names = series.map((s) => plainWords(s.name));
  if (series.length > 1) {
    let x = 12;
    top += 14;
    names.forEach((name, i) => {
      const shown = fit(name, 12, W - 60);
      const w = textWidth(shown, 12) + 36;
      if (x + w > W - 8 && x > 12) {
        x = 12;
        top += 18;
      }
      const key = lit >= 0 ? colorOf(i) : colors[i];
      if (isBar || isArea) out.push(`<rect x="${n(x)}" y="${n(top - 9)}" width="10" height="10" rx="2" fill="${key}"/>`);
      else {
        if (spec.type === "line") rule(x - 3, top - 4, x + 15, top - 4, key, 2);
        out.push(marker(i, x + 6, top - 4, 4, key, ink.surface));
      }
      text(x + 18, top, shown, { fill: ink.text });
      x += w;
    });
    top += 14;
  }
  top += 6;

  // ---- layout
  const labelsOf = categories.map(plainWords);
  const slots = Math.max(1, categories.length);
  const perBand = spec.stacked ? 1 : series.length;
  const height = flat ? Math.max(100, slots * Math.max(28, perBand * 15 + 10)) : PLOT_H;
  const bottom = top + height;
  const valueAxis = (from: number, to: number) => (spec.yScale === "log" ? log(lo, hi, from, to, isBar) : linear(lo, hi, from, to, 5));
  const sideWidth = flat ? Math.min(210, Math.max(...labelsOf.map((l) => textWidth(l, 12)))) : Math.max(...valueAxis(0, 1).ticks.map((t) => textWidth(t.label, 12)));
  const left = 12 + (c.yTitle && !flat ? 20 : 0) + sideWidth + 8;
  const right = W - (flat ? (spec.values ? 48 : 24) : 18);
  const value = flat ? valueAxis(left, right) : valueAxis(bottom, top);
  const zero = value.at(spec.yScale === "log" ? value.min : Math.min(Math.max(0, value.min), value.max));

  for (const t of value.ticks) {
    const p = value.at(t.v);
    if (flat) {
      rule(p, top, p, bottom, ink.grid);
      text(p, bottom + 17, t.label, { anchor: "middle" });
    } else {
      rule(left, p, right, p, ink.grid);
      text(left - 8, p + 4, t.label, { anchor: "end" });
    }
  }

  // ---- the other axis
  let xAxis: Axis | null = null;
  const band = (flat ? height : right - left) / slots;
  const center = (i: number) => (flat ? top : left) + band * (i + 0.5);
  let foot = bottom + 17;
  if (c.xKind === "category") {
    const wrapped = labelsOf.map((l) => wrap(l, 12, band - 6, 9));
    const widestWord = Math.max(...labelsOf.flatMap((l) => l.split(" ").map((w) => textWidth(w, 12))));
    if (flat) labelsOf.forEach((l, i) => text(left - 8, center(i) + 4, fit(l, 12, 210), { anchor: "end", fill: ink.text }));
    else if (widestWord <= band - 6 && wrapped.every((l) => l.length <= 3)) {
      wrapped.forEach((lines, i) => lines.forEach((l, k) => text(center(i), bottom + 17 + k * 14, l, { anchor: "middle" })));
      foot += (Math.max(...wrapped.map((l) => l.length)) - 1) * 14;
    } else {
      const every = Math.ceil(16 / band);
      const room = Math.min(130, Math.max(...labelsOf.map((l) => textWidth(l, 12))));
      labelsOf.forEach((l, i) => i % every === 0 && text(center(i) + 4, bottom + 15, fit(l, 12, room), { anchor: "end", turn: -40 }));
      foot = bottom + 10 + room * 0.65;
    }
  } else {
    const all = series.flatMap((s) => s.points.map((p) => p.x));
    let [min, max] = [Math.min(...all), Math.max(...all)];
    // Points at the very edge would sit on the axis.
    if (spec.type === "scatter" && c.xKind === "number" && spec.xScale === "linear") {
      const air = (max - min) * 0.03;
      [min, max] = [min >= 0 ? Math.max(0, min - air) : min - air, max + air];
    }
    const years = all.every((v) => Number.isInteger(v) && v >= 1500 && v <= 2200);
    xAxis = c.xKind === "date" ? dates(min, max, left + 8, right - 14) : spec.xScale === "log" ? log(min, max, left, right) : linear(min, max, left, right, 7, years);
    let end = -Infinity;
    for (const t of xAxis.ticks) {
      const x = xAxis.at(t.v);
      if (spec.type === "scatter") rule(x, top, x, bottom, ink.grid);
      const half = textWidth(t.label, 12) / 2;
      if (x - half < end + 6) continue;
      text(x, bottom + 17, t.label, { anchor: "middle" });
      end = x + half;
    }
  }
  const px = (p: Point) => (xAxis ? xAxis.at(p.x) : center(p.x));

  // ---- marks
  const errorBar = (across: number, p: Point, color: string) => {
    if (!p.error || p.y === null) return;
    const from = value.at(spec.yScale === "log" ? Math.max(value.min, p.y - p.error) : p.y - p.error);
    const to = value.at(p.y + p.error);
    const seg = (a: number, b: number, c1: number, d: number) => (flat ? rule(b, a, d, c1, color, 1.5) : rule(a, b, c1, d, color, 1.5));
    seg(across, from, across, to);
    seg(across - 4, from, across + 4, from);
    seg(across - 4, to, across + 4, to);
  };
  // Values go on last, over everything else.
  const late: (() => void)[] = [];
  const taken: [number, number, number, number][] = [];
  /** Write a value, or leave it out where it would run into another. `under`: where else it could go. */
  const say = (x: number, y: number, v: number, fill = ink.text, anchor?: "middle" | "end", under?: number) => {
    const w = textWidth(number(v), 11);
    const left = x - (anchor === "middle" ? w / 2 : anchor === "end" ? w : 0);
    for (const at of under === undefined ? [y] : [y, under]) {
      if (taken.some(([a, b, c, d]) => left < b + 2 && left + w > a - 2 && at - 9 < d && at + 2 > c)) continue;
      taken.push([left, left + w, at - 9, at + 2]);
      late.push(() => text(x, at, number(v), { size: 11, fill, anchor }));
      return;
    }
  };
  if (isHist) {
    const { points } = series[0];
    points.slice(0, -1).forEach((p, i) => {
      if (!p.y) return;
      const [a, b] = [xAxis!.at(p.x) + 1, xAxis!.at(points[i + 1].x) - 1];
      out.push(bar(a, value.at(p.y), Math.max(b, a + 0.5), zero, "up", colors[0]));
      if (spec.values) say((a + b) / 2, value.at(p.y) - 5, p.y, ink.text, "middle");
    });
  } else if (isBar) {
    const gap = perBand > 1 ? 2 : 0;
    const thick = Math.min(perBand === 1 ? 44 : 30, (band * 0.76 - gap * (perBand - 1)) / perBand);
    const block = thick * perBand + gap * (perBand - 1);
    const base = new Map<number, number>();
    const last = new Map<number, number>();
    if (spec.stacked) series.forEach((s, i) => s.points.forEach((p) => p.y && last.set(p.x, i)));
    series.forEach((s, i) => {
      for (const p of s.points) {
        if (p.y === null) continue;
        const start = center(p.x) - block / 2 + (spec.stacked ? 0 : i * (thick + gap));
        const mid = start + thick / 2;
        const fill = colorOf(i, p.x);
        const under = base.get(p.x) ?? 0;
        let a = spec.stacked ? value.at(under) : zero;
        const b = value.at(under + p.y);
        if (spec.stacked) {
          base.set(p.x, under + p.y);
          if (under && Math.abs(b - a) > 2) a += flat ? 2 : -2;
        }
        const end: End = spec.stacked && last.get(p.x) !== i ? "none" : flat ? (b >= a ? "right" : "left") : b <= a ? "up" : "down";
        if (p.y) out.push(flat ? bar(a, start, b, start + thick, end, fill) : bar(start, a, start + thick, b, end, fill));
        errorBar(mid, p, ink.text);
        if (!spec.values) continue;
        const w = textWidth(number(p.y), 11);
        const tip = value.at(p.y + (p.y < 0 ? -1 : 1) * (p.error ?? 0));
        if (spec.stacked) {
          const on = ["#f2a600", "#d28e05", INK.light.muted].includes(fill) ? "#0b0b0b" : "#ffffff";
          if (flat ? Math.abs(b - a) > w + 8 : Math.abs(b - a) > 16 && thick > w) say(flat ? (a + b) / 2 : mid, (flat ? mid : (a + b) / 2) + 4, p.y, on, "middle");
        } else if (flat) say(p.y < 0 ? tip - 5 : tip + 5, mid + 4, p.y, ink.text, p.y < 0 ? "end" : undefined);
        else if (w < band / perBand + 6) say(mid, p.y < 0 ? tip + 13 : tip - 5, p.y, ink.text, "middle");
      }
    });
  } else {
    const below = new Map<number, number>();
    const order = series.map((_, i) => i);
    // The highlighted series goes on top.
    if (lit >= 0 && !spec.stacked) order.push(...order.splice(lit, 1));
    for (const i of order) {
      const { points } = series[i];
      const stroke = lit >= 0 ? colorOf(i) : spec.highlight ? ink.muted : colors[i];
      const dot = (p: Point, r: number) => out.push(marker(i, px(p), value.at(p.y!), r, colorOf(i, c.xKind === "category" ? p.x : -1), ink.surface));
      if (spec.type === "scatter") {
        for (const p of points) if (p.y !== null) errorBar(px(p), p, ink.soft);
        for (const p of points) if (p.y !== null) dot(p, points.length > 200 ? 3 : 4.5);
        continue;
      }
      // An empty cell breaks the line; it's never bridged.
      const runs: Point[][] = [[]];
      for (const p of points) {
        if (p.y === null) runs.push([]);
        else runs.at(-1)!.push(p);
      }
      const floor = (p: Point) => (spec.stacked ? (below.get(p.x) ?? 0) : 0);
      for (const run of runs) {
        if (!run.length) continue;
        const line = run.map((p, k) => `${k ? "L" : "M"}${n(px(p))} ${n(value.at(floor(p) + p.y!))}`).join("");
        const back = [...run].reverse().map((p) => `L${n(px(p))} ${n(spec.stacked ? value.at(floor(p)) : zero)}`).join("");
        if (isArea && run.length > 1) out.push(`<path d="${line}${back}Z" fill="${stroke}" fill-opacity="${spec.stacked ? 0.5 : series.length > 1 ? 0.14 : 0.2}"/>`);
        if (run.length > 1) out.push(`<path d="${line}" fill="none" stroke="${stroke}" stroke-width="${lit === i ? 2.75 : 2}" stroke-linejoin="round" stroke-linecap="round"/>`);
      }
      if (spec.stacked) for (const p of points) below.set(p.x, floor(p) + (p.y ?? 0));
      for (const p of points) if (p.y !== null) errorBar(px(p), p, stroke);
      points.forEach((p, k) => {
        if (p.y === null || spec.stacked) return;
        const alone = (points[k - 1]?.y ?? null) === null && (points[k + 1]?.y ?? null) === null;
        if (alone || (spec.type === "line" && points.length <= 40)) dot(p, 4);
        if (spec.values && (points.length <= 12 || k === points.length - 1)) say(px(p), value.at(p.y + (p.error ?? 0)) - 9, p.y, ink.text, "middle", value.at(p.y - (p.error ?? 0)) + 17);
      });
    }
  }
  late.forEach((f) => f());
  if (flat) rule(zero, top, zero, bottom, ink.axis);
  else {
    rule(left, bottom, right, bottom, ink.axis);
    if (zero < bottom - 0.5 && zero > top + 0.5) rule(left, zero, right, zero, ink.axis);
  }

  // ---- axis titles
  const under = plainWords(flat ? c.yTitle : c.xTitle);
  if (under) text((left + right) / 2, (foot += 20), fit(under, 12, right - left), { anchor: "middle", fill: ink.text });
  if (c.yTitle && !flat) text(22, (top + bottom) / 2, fit(plainWords(c.yTitle), 12, height + 30), { anchor: "middle", fill: ink.text, turn: -90 });

  const H = Math.ceil(foot + 12);
  const label = plainWords(spec.title || `${c.yTitle || names.join(", ")} by ${c.xTitle}`);
  return {
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${esc(FONT)}" role="img"><title>${esc(label)}</title>${out.join("")}</svg>`,
    width: W,
    height: H,
    notes: c.notes,
  };
}
