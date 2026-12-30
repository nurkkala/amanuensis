// A chart's data: a small table of text, just as the author wrote it, and how its cells are read as numbers.

/** A mistake in a chart, in words an author can use. The editor shows it under the figure. */
export class ChartError extends Error {
  override name = "ChartError";
  constructor(
    message: string,
    /** Counted from 1, when the mistake has a place in the source. */
    public line: number | null = null,
  ) {
    super(message);
  }
}

export interface DataTable {
  columns: string[];
  /** As written: every row has a cell for every column. */
  rows: string[][];
}

export const MAX_ROWS = 2000;
export const MAX_COLUMNS = 40;

/** One line, and nothing that could end the code block the chart is kept in. */
const cell = (s: string) => s.replace(/\s+/g, " ").replace(/```/g, "'''").trim();

/** Every column has a name of its own, and every row the same number of cells. */
export function tidyTable(table: DataTable): DataTable {
  const width = Math.max(table.columns.length, ...table.rows.map((r) => r.length));
  const used = new Set<string>();
  const columns = Array.from({ length: width }, (_, i) => {
    const base = cell(table.columns[i] ?? "") || `Column ${i + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})`;
    used.add(name.toLowerCase());
    return name;
  });
  const rows = table.rows.map((r) => columns.map((_, i) => cell(r[i] ?? ""))).filter((r) => r.some(Boolean));
  return { columns, rows };
}

// ------------------------------------------------------------------ comma-separated text

/** Separated text to rows of cells. `lines` gives the line each row starts on, counted from 0. */
export function parseCsv(text: string, separator = ","): { rows: string[][]; lines: number[] } {
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  let line = 0;
  let start = 0;
  const endRow = () => {
    row.push(value.trim());
    if (row.length > 1 || row[0]) {
      rows.push(row);
      lines.push(start);
    }
    row = [];
    value = "";
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") line++;
    if (quoted) {
      if (c !== '"') value += c;
      else if (text[i + 1] === '"') value += text[++i];
      else quoted = false;
    } else if (c === '"' && !value.trim()) {
      value = "";
      quoted = true;
    } else if (c === separator) {
      row.push(value.trim());
      value = "";
    } else if (c === "\n") {
      endRow();
      start = line;
    } else if (c !== "\r") value += c;
  }
  endRow();
  return { rows, lines };
}

const quote = (s: string) => (/[",\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export const csvLine = (cells: string[]) => cells.map(quote).join(",");
export const toCsv = (t: DataTable) => [t.columns, ...t.rows].map(csvLine).join("\n");

/** Data pasted or read from a file: comma, semicolon or tab separated, or a Markdown table. */
export function readData(text: string): DataTable {
  const source = text.replace(/\r\n?/g, "\n").trim();
  if (!source) throw new ChartError("There's no data yet. Paste some with column names on the first line.");
  const first = source.split("\n", 1)[0];
  let rows: string[][];
  if (/^\s*\|/.test(first)) {
    rows = source
      .split("\n")
      .filter((l) => l.trim() && !/^[\s|:-]+$/.test(l))
      .map((l) => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim()));
  } else {
    const count = (s: string) => first.split(s).length;
    const separator = count("\t") > 1 ? "\t" : count(";") > count(",") ? ";" : ",";
    rows = parseCsv(source, separator).rows;
  }
  if (rows.length < 2) throw new ChartError("The data needs column names on the first line and at least one row under it.");
  return tidyTable({ columns: rows[0], rows: rows.slice(1) });
}

// ------------------------------------------------------------------ cells as numbers

const MISSING = /^(|[-–—.?…]|n\/?a\.?|nan|null|none|nil|missing|unknown|not (measured|available|applicable))$/i;
export const isMissing = (text: string) => MISSING.test(text.trim());

export interface Reading {
  value: number;
  /** The second number of “5.1 ± 0.3”. */
  error: number | null;
  unit: string;
}

const NUMBER = String.raw`[+-]?(?:\d+(?:[ ,.'’\u00a0\u202f]\d+)*|\.\d+)(?:[eE][+-]?\d+)?`;
/** Starts with a letter or a unit's sign, so “10:30” and “1/2” aren't numbers with units. May hold digits: kg/m3. */
const UNIT = String.raw`[\p{L}%°‰Ω$€£¥][^\s±]*(?:\s[\p{L}%°/·][^\s±]*)?`;
const SHAPE = new RegExp(String.raw`^([$€£¥]?)\s*(${NUMBER})(?:\s*[x×·*]\s*10\^?\{?([+-]?\d+)\}?)?\s*(${UNIT})?\s*(?:(?:±|\+\/-)\s*(${NUMBER})\s*(${UNIT})?)?$`, "u");
const SUPERSCRIPTS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** "1,234.5" or, in a column written that way, "1.234,5". Null when the marks don't make a number. */
function plainNumber(text: string, decimalComma: boolean): number | null {
  const [mark, group] = decimalComma ? [",", "."] : [".", ","];
  const [mantissa, exponent] = text.split(/[eE]/);
  const parts = mantissa.replace(/['’ \u00a0\u202f]/g, group).split(mark);
  if (parts.length > 2) return null;
  const [whole, ...rest] = parts;
  const groups = whole.split(group);
  if (groups.length > 1 && (!/^[+-]?\d{1,3}$/.test(groups[0]) || groups.slice(1).some((g) => !/^\d{3}$/.test(g)))) return null;
  if (rest[0]?.includes(group)) return null;
  const n = Number(groups.join("") + (rest.length ? `.${rest[0]}` : "") + (exponent ? `e${exponent}` : ""));
  return Number.isFinite(n) ? n : null;
}

/** A cell as a number with its unit, or null when it isn't one. */
export function readNumber(text: string, decimalComma = false): Reading | null {
  const s = text
    .trim()
    .replace(/^[*_`~]+|[*_`~]+$/g, "")
    .replace(/[−–](?=\s*[\d.])/g, "-")
    .replace(/\\pm\b|\$\\pm\$/g, "±")
    .replace(/\\?%/g, "%")
    .replace(/10([⁺⁻]?)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, sign: string, digits: string) => `10^${sign === "⁻" ? "-" : ""}${[...digits].map((d) => SUPERSCRIPTS.indexOf(d)).join("")}`);
  const m = SHAPE.exec(s);
  if (!m) return null;
  const value = plainNumber(m[2], decimalComma);
  const error = m[5] === undefined ? null : plainNumber(m[5], decimalComma);
  if (value === null || (m[5] !== undefined && error === null)) return null;
  const scale = m[3] ? 10 ** Number(m[3]) : 1;
  if (m[4] && m[6] && m[4] !== m[6]) return null;
  if (!Number.isFinite(value * scale) || !Number.isFinite((error ?? 0) * scale)) return null;
  const unit = (m[1] + (m[4] || m[6] || "")).trim();
  // “3 of 5”, “2 to 4 hours”: more than a number and its unit.
  if (unit.length > 16) return null;
  // Rounded so that 3 × 0.1 doesn't become 0.30000000000000004.
  return { value: scale === 1 ? value : Number((value * scale).toPrecision(15)), error: error === null ? null : Number((Math.abs(error) * scale).toPrecision(15)), unit };
}

/** A column counts commas as decimal points if some cell can't be read any other way. */
const usesDecimalComma = (cells: string[]) => cells.some((c) => /^\D*[+-]?\d+,(\d{1,2}|\d{4,})(\D|$)/.test(c.trim()) || /\d\.\d{3},\d/.test(c)) && !cells.some((c) => /\d\.\d{1,2}(\D|$)|\d,\d{3}\.\d/.test(c));

export interface NumberColumn {
  name: string;
  /** Null where a cell is empty, or was left out. */
  values: (number | null)[];
  errors: (number | null)[];
  unit: string;
  /** How many cells had words in them and were left out. */
  skipped: number;
}

/** A column's numbers. Words in it are an error, unless `skipText` leaves them out. */
export function numberColumn(table: DataTable, index: number, skipText = false): NumberColumn {
  const name = table.columns[index];
  const cells = table.rows.map((r) => r[index]);
  const comma = usesDecimalComma(cells);
  const units = new Map<string, number>();
  const out: NumberColumn = { name, values: [], errors: [], unit: "", skipped: 0 };
  cells.forEach((text, i) => {
    const reading = isMissing(text) ? null : readNumber(text, comma);
    if (!reading && !isMissing(text)) {
      if (!skipText) throw new ChartError(`Row ${i + 1} of “${name}” is “${text}”, which isn't a number. Correct it, clear it to leave a gap, or leave out cells that aren't numbers.`);
      out.skipped++;
    }
    out.values.push(reading?.value ?? null);
    out.errors.push(reading?.error ?? null);
    if (reading && !units.has(reading.unit)) units.set(reading.unit, i + 1);
  });
  const named = [...units].filter(([u]) => u);
  if (named.length > 1) throw new ChartError(`“${name}” mixes units: ${named[0][0]} in row ${named[0][1]} and ${named[1][0]} in row ${named[1][1]}. Put them all in one unit.`);
  // “5 k” beside a bare “300” is as likely to be a mixture as a slip.
  if (named.length && units.has("") && /^[kKMGTmµun]$|^(million|billion|thousand|bn)$/i.test(named[0][0])) throw new ChartError(`“${name}” has ${named[0][0]} in row ${named[0][1]} but not in row ${units.get("")}. Write them all the same way.`);
  out.unit = named[0]?.[0] ?? "";
  if (out.values.every((v) => v === null)) throw new ChartError(`“${name}” has no numbers to draw.`);
  return out;
}

const DATE = /^(\d{4})-(\d{2})(?:-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?)?$/;
/** An ISO date, as milliseconds. */
export function readDate(text: string): number | null {
  const m = DATE.exec(text.trim());
  if (!m) return null;
  const [y, mo, d = 1, h = 0, mi = 0, s = 0] = m.slice(1).map(v => v === undefined ? undefined : Number(v));
  if (!y || !mo || d < 1 || h > 23 || mi > 59 || s > 59) return null;
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d);
  date.setUTCHours(h, mi, s);
  return date.getUTCMonth() === mo - 1 ? date.getTime() : null;
}

export type ColumnKind = "number" | "date" | "text" | "empty";

/** What most of a column's cells are. */
export function columnKind(table: DataTable, index: number): ColumnKind {
  const cells = table.rows.map((r) => r[index]).filter((c) => !isMissing(c));
  if (!cells.length) return "empty";
  if (cells.every((c) => readDate(c) !== null)) return "date";
  const comma = usesDecimalComma(cells);
  return cells.filter((c) => readNumber(c, comma)).length > cells.length / 2 ? "number" : "text";
}

/** Whether a table holds something a chart could show. */
export const isChartable = (table: DataTable) => table.rows.length > 1 && table.columns.some((_, i) => columnKind(table, i) === "number");
