// The parts of a figure's source that can be changed without reading it: labels, colors and direction.
import { FigureError, MERMAID_COLORS } from "../figures";

/** Some words in a figure's source, and where they are. */
export interface Label {
  from: number;
  to: number;
  text: string;
  kind: "quoted" | "bare" | "rest" | "xml";
}

const decode = (s: string) => s.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const encode = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function findLabels(language: string, source: string): Label[] {
  const out: Label[] = [];
  if (language === "illustration") {
    for (const m of source.matchAll(/>([^<>]*[^<>\s][^<>]*)<\/?(?:text|tspan)\b/g)) {
      const lead = m[1].length - m[1].trimStart().length;
      const from = m.index + 1 + lead;
      out.push({ from, to: from + m[1].trim().length, text: decode(m[1].trim()), kind: "xml" });
    }
    return out;
  }
  if (language !== "mermaid") return out;
  const kind = /^\s*(?:%%.*\n\s*)*(\w+)/.exec(source.replace(/^---\n[\s\S]*?\n---\n/, (s) => " ".repeat(s.length - 1) + "\n"))?.[1] ?? "";
  const flow = /^(flowchart|graph|block)/.test(kind);
  let at = 0;
  for (const line of source.split("\n")) {
    const start = at;
    at += line.length + 1;
    if (/^\s*(%%|classDef|class |style |linkStyle|click |direction |---|accTitle|accDescr)/.test(line)) continue;
    const taken: [number, number][] = [];
    const add = (from: number, text: string, k: Label["kind"]) => {
      if (!text.trim() || taken.some(([a, b]) => from < b && from + text.length > a)) return;
      taken.push([from, from + text.length]);
      const lead = text.length - text.trimStart().length;
      out.push({ from: start + from + lead, to: start + from + lead + text.trim().length, text: text.trim(), kind: k });
    };
    for (const m of line.matchAll(/"([^"]*)"/g)) add(m.index + 1, m[1], "quoted");
    if (flow) {
      for (const m of line.matchAll(/(?<=[\w\])}])(?:\[+|\(+\[?|\{+)([^[\](){}"|<>/\\]+)(?=[\])}])/g)) add(m.index + m[0].length - m[1].length, m[1], "bare");
      for (const m of line.matchAll(/\|([^|"]+)\|/g)) add(m.index + 1, m[1], "bare");
    } else {
      const as = /^\s*(?:participant|actor)\s+\S+\s+as\s+(.+)$/.exec(line);
      if (as) add(line.length - as[1].length, as[1], "rest");
      const rest = /^[^":]*:\s*([^:"].*)$/.exec(line);
      if (rest && /^(sequence|state|er|class)/.test(kind)) add(line.length - rest[1].length, rest[1], "rest");
      const title = /^\s*(?:title|section)\s+(.+)$/.exec(line);
      if (title) add(line.length - title[1].length, title[1], "rest");
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

export function setLabel(source: string, label: Label, text: string): string {
  const one = text.replace(/\s+/g, " ").trim() || " ";
  let written = one;
  if (label.kind === "quoted") written = one.replace(/"/g, "'");
  else if (label.kind === "xml") written = encode(one);
  // Brackets and the like need quotes round them.
  else if (label.kind === "bare" && /[^\p{L}\p{N} .,'-]/u.test(one)) written = `"${one.replace(/"/g, "'")}"`;
  else if (label.kind === "rest") written = one.replace(/;/g, ",");
  return source.slice(0, label.from) + written + source.slice(label.to);
}

// ------------------------------------------------------------------ colors

const COLOR = /#[0-9a-f]{8}\b|#[0-9a-f]{6}\b|#[0-9a-f]{3}\b|rgba?\([\d\s.,%]+\)/gi;

/** The colors a drawing uses, the most used first. */
export function svgColors(source: string): string[] {
  const count = new Map<string, number>();
  for (const m of source.matchAll(COLOR)) {
    // “#abc” in url(#abc) is a name, not a color.
    if (/url\($/.test(source.slice(0, m.index)) || /href="$/.test(source.slice(0, m.index))) continue;
    count.set(m[0].toLowerCase(), (count.get(m[0].toLowerCase()) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
export const replaceColor = (source: string, from: string, to: string) =>
  source.replace(COLOR, (c, at: number) => (c.toLowerCase() === from.toLowerCase() && !/(url\(|href=")$/.test(source.slice(Math.max(0, at - 6), at)) ? to : c));
/** For <input type="color">, which knows only #rrggbb. */
export function hexOf(color: string): string {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color);
  if (short) return `#${short.slice(1).map((d) => d + d).join("")}`;
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(color);
  return rgb ? `#${rgb.slice(1).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}` : color.slice(0, 7);
}

export const mermaidColor = (source: string) => MERMAID_COLORS.exec(source)?.[1].toLowerCase() ?? "";
export function setMermaidColor(source: string, color: string): string {
  const without = source.replace(MERMAID_COLORS, "").replace(/\n+$/, "");
  return color ? `${without}\n%% colors: ${color}` : without;
}

// ------------------------------------------------------------------ direction

const FLOW = /^([ \t]*(?:flowchart|graph)[ \t]+)(TB|TD|BT|LR|RL)\b/m;
export const flowDirection = (source: string) => FLOW.exec(source)?.[2].replace("TD", "TB") ?? "";
export const setFlowDirection = (source: string, to: string) => source.replace(FLOW, `$1${to}`);

// ------------------------------------------------------------------ what a model may write

/** Kinds of Mermaid diagram that plot numbers. A model would be the one supplying them. */
const PLOTS = /^\s*(?:%%.*\n\s*)*(pie|xychart(?:-beta)?|quadrantChart|radar(?:-beta)?|sankey(?:-beta)?|treemap(?:-beta)?)\b/;
export function refusePlots(source: string, before = "") {
  if (PLOTS.test(source) && !PLOTS.test(before)) throw new FigureError("This kind of diagram plots numbers, which only a chart made from the author's data may do. Use another kind.", 1);
}
/** An SVG converted from a chart holds the author's numbers as shapes, so a model may not rewrite it. */
export const FROM_CHART = 'data-from="chart"';
export const fromChart = (source: string) => /<svg\b[^>]*\bdata-from="chart"/.test(source);
export const plotsNumbers = (source: string) => PLOTS.test(source);
