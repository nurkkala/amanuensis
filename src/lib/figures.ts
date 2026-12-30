// Figures written as source in a code block: one renderer for each language, used by the editor's
// live view, by exports and to check what an AI wrote. Languages are listed in shared/figures.ts.
import type { FigureLanguage } from "../../shared/figures";
import { drawChart } from "../../shared/chart/draw";
import { COLORS } from "../../shared/chart/spec";
import { ChartError } from "../../shared/chart/table";
import { sanitiseSvg, svgSize } from "../../shared/svg";
import { createStore } from "./store";

export type FigureTheme = "light" | "dark";

/** What figures in the editor are drawn for. The app keeps it in step with its own theme. */
export const figureTheme = createStore<{ theme: FigureTheme; expand?:(source:string)=>string }>({ theme: "light" });

export interface DrawnFigure {
  /** Safe to show: it has been through sanitiseSvg. */
  svg: string;
  width: number;
  height: number;
}

/** A mistake in a figure's source, in words an author can use. */
export class FigureError extends Error {
  override name = "FigureError";
  constructor(
    message: string,
    /** Counted from 1, when the mistake has a place. */
    public line: number | null = null,
  ) {
    super(message);
  }
}

export interface FigureRenderer {
  /** What to call it in the interface: “Diagram”. */
  label: string;
  /** Source to start a new one from. */
  starter: string;
  /** Draw it, or throw a FigureError. The result is sanitised by drawFigure. */
  draw(source: string, theme: FigureTheme): Promise<{ svg: string; width?: number; height?: number }>;
}

const renderers = new Map<string, FigureRenderer>();
export const registerFigureRenderer = (language: FigureLanguage, renderer: FigureRenderer) => void renderers.set(language, renderer);
export const figureRenderer = (language: string) => renderers.get(language) ?? null;

const drawn = new Map<string, DrawnFigure>();

/** The drawing for some source. Throws a FigureError if the source has a mistake. */
export async function drawFigure(language: string, source: string, theme: FigureTheme = "light"): Promise<DrawnFigure> {
  const renderer = renderers.get(language);
  if (!renderer) throw new FigureError(`Amanuensis can't draw ${language || "this"} figures.`);
  const id = `${language}\n${theme}\n${source}`;
  const known = drawn.get(id);
  if (known) return known;
  const made = await renderer.draw(source, theme);
  const svg = sanitiseSvg(made.svg);
  if (!svg) throw new FigureError("The drawing came out empty.");
  const size = svgSize(svg);
  const figure = { svg, width: made.width || size.width, height: made.height || size.height };
  drawn.set(id, figure);
  if (drawn.size > 60) drawn.delete(drawn.keys().next().value!);
  return figure;
}

/** For an <img>. A picture can't run scripts, load anything or reach the page, whatever is in it. */
export const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

// ------------------------------------------------------------------ Mermaid

/** A color scheme, kept as a comment so that the source still works everywhere else. */
export const MERMAID_COLORS = /^[ \t]*%%[ \t]*colou?rs?:[ \t]*(\w+)[ \t]*$/im;

/** One color laid over another. */
function mix(a: string, b: string, amount: number): string {
  const part = (c: string, i: number) => parseInt(c.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(part(a, i) * amount + part(b, i) * (1 - amount)).toString(16).padStart(2, "0")).join("")}`;
}
const HUES: Record<(typeof COLORS)[number], string> = { blue: "#257de0", orange: "#e8743b", aqua: "#0ba58a", yellow: "#d99a00", magenta: "#dd5f95", green: "#1f9a35", violet: "#7a5ee6", red: "#e25253" };

function mermaidTheme(source: string, theme: FigureTheme) {
  const hue = HUES[MERMAID_COLORS.exec(source)?.[1].toLowerCase() as keyof typeof HUES];
  if (!hue) return { theme: theme === "dark" ? "dark" : "default" } as const;
  const [paper, ink, line] = theme === "dark" ? ["#1c1c1e", "#efefef", "#a8a8a8"] : ["#ffffff", "#191919", "#55524b"];
  const fill = mix(hue, paper, theme === "dark" ? 0.32 : 0.16);
  const soft = mix(hue, paper, theme === "dark" ? 0.18 : 0.08);
  return {
    theme: "base",
    themeVariables: { darkMode: theme === "dark", background: paper, primaryColor: fill, primaryBorderColor: hue, primaryTextColor: ink, secondaryColor: soft, tertiaryColor: soft, secondaryTextColor: ink, tertiaryTextColor: ink, lineColor: line, textColor: ink, edgeLabelBackground: paper, noteBkgColor: soft, noteTextColor: ink, noteBorderColor: hue },
  } as const;
}

/** A solid band behind part of a sequence diagram hides the pale text of the dark theme: let the page show through. */
export function softenBands(source: string): string {
  if (!/^\s*(?:%%.*\n\s*)*sequenceDiagram/.test(source)) return source;
  return source.replace(/^([ \t]*rect[ \t]+)(?:rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)|#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2}))[ \t]*$/gim, (_, start, r, g, b, h, i, j) => {
    const parts = r === undefined ? [h, i, j].map((x) => parseInt(x, 16)) : [r, g, b];
    return `${start}rgba(${parts.join(", ")}, 0.2)`;
  });
}

let turn = 0;
/** `plain`: labels as SVG text rather than HTML, so that other drawing programs can show them. */
async function drawMermaid(source: string, theme: FigureTheme, plain = false) {
  if (!source.trim()) throw new FigureError("Nothing to draw yet. Start with the kind of diagram, such as “flowchart LR” or “sequenceDiagram”.");
  // Large, so it's loaded with the first diagram.
  const { default: mermaid } = await import("mermaid");
  try {
    // The author's text can't change securityLevel: Mermaid takes it only from here.
    const labels = plain ? { htmlLabels: false } : {};
    const { svg, width, height } = await mermaid.render(plain ? `figure-plain-${++turn}` : `figure-${theme}`, theme === "dark" ? softenBands(source) : source, { config: { securityLevel: "strict", ...mermaidTheme(source, theme), ...labels } });
    return { svg, width, height };
  } catch (err) {
    throw mermaidError(err);
  }
}

registerFigureRenderer("mermaid", {
  label: "Diagram",
  starter: 'flowchart LR\n  start["Start"] --> step["Next step"]\n  step --> done["Done"]',
  draw: (source, theme) => drawMermaid(source, theme),
});

const SETTLED = ["fill", "stroke", "stroke-width", "stroke-dasharray", "opacity", "fill-opacity", "stroke-opacity", "font-family", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline"];

/** A color as #rrggbb, however the browser gives it. */
function plainColor(value: string): string {
  const parts = /^(?:color\(srgb |rgba?\()([^)]+)\)$/.exec(value)?.[1].split(/[\s,/]+/).map(Number);
  if (!parts || parts.length < 3 || parts.some(Number.isNaN)) return value;
  if (parts[3] === 0) return "none";
  if (parts[3] < 1) return value;
  const scale = value.startsWith("color") ? 255 : 1;
  return `#${parts.slice(0, 3).map((n) => Math.max(0, Math.min(255, Math.round(n * scale))).toString(16).padStart(2, "0")).join("")}`;
}

/** Write out the values behind CSS variables, which few drawing programs know. */
function settle(svg: string): string {
  if (!svg.includes("var(--")) return svg;
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;left:-9999px;top:0;visibility:hidden";
  document.body.append(host);
  try {
    // Apart from the page's own styles.
    const inside = host.attachShadow({ mode: "open" });
    inside.innerHTML = svg;
    const root = inside.querySelector("svg");
    if (!root) return svg;
    const ruled = [...root.querySelectorAll("style")].some((s) => s.textContent?.includes("var(--"));
    const all = [root, ...root.querySelectorAll<SVGElement>("*")].filter((e) => !e.closest("defs, style"));
    // Read everything first: what's set on one changes what its children inherit.
    const found = all.map((e) => {
      const now = getComputedStyle(e);
      return SETTLED.flatMap((p) => (ruled || e.getAttribute(p)?.includes("var(--") || (e as SVGElement).style.getPropertyValue(p).includes("var(--") ? [[p, plainColor(now.getPropertyValue(p))] as const] : []));
    });
    all.forEach((e, i) => {
      for (const [p, value] of found[i]) {
        (e as SVGElement).style.removeProperty(p);
        if (value) e.setAttribute(p, value);
      }
      if (e.getAttribute("filter")?.includes("var(--")) e.removeAttribute("filter");
      for (const p of [...(e as SVGElement).style]) if (p.startsWith("--") || (e as SVGElement).style.getPropertyValue(p).includes("var(--")) (e as SVGElement).style.removeProperty(p);
      if (!e.getAttribute("style")) e.removeAttribute("style");
    });
    if (ruled) root.querySelectorAll("style").forEach((s) => s.remove());
    return new XMLSerializer().serializeToString(root);
  } finally {
    host.remove();
  }
}

/** On white paper, with plain text: for a file, or to edit by hand. */
export async function drawPlain(language: string, source: string): Promise<DrawnFigure> {
  if (language !== "mermaid") return drawFigure(language, source, "light");
  const made = await drawMermaid(source, "light", true);
  const clean = sanitiseSvg(made.svg);
  if (!clean) throw new FigureError("The drawing came out empty.");
  const svg = settle(clean);
  const size = svgSize(svg);
  return { svg, width: made.width || size.width, height: made.height || size.height };
}

function mermaidError(err: unknown): FigureError {
  const e = err as { code?: string; shortMessage?: string; message?: string; line?: number };
  if (e.code === "UNSUPPORTED_DIAGRAM") return new FigureError("The first line should say what kind of diagram it is, such as “flowchart LR” or “sequenceDiagram”.", 1);
  return new FigureError((e.shortMessage || e.message || "Mermaid couldn't draw this.").split("\n")[0].replace(/`([^`]+)`/g, "“$1”"), e.line ?? null);
}

// ------------------------------------------------------------------ charts

registerFigureRenderer("chart", {
  label: "Chart",
  starter: "type: bar\nx: Item\ny: Amount\n---\nItem,Amount\nFirst,3\nSecond,5",
  async draw(source, theme) {
    try {
      return drawChart(source, theme);
    } catch (err) {
      throw err instanceof ChartError ? new FigureError(err.message, err.line) : err;
    }
  },
});

// ------------------------------------------------------------------ illustrations

registerFigureRenderer("illustration", {
  label: "Illustration",
  starter:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 240">\n<rect x="220" y="70" width="200" height="100" rx="8" fill="#dbe7f6" stroke="#1e1d1b" stroke-width="2"/>\n<text x="320" y="126" font-family="Helvetica, Arial, sans-serif" font-size="18" text-anchor="middle" fill="#1e1d1b">Label</text>\n</svg>',
  async draw(source, theme) {
    if (!source.trim()) throw new FigureError("Nothing to draw yet. An illustration is written in SVG, starting with <svg>.");
    const broken = xmlMistake(source);
    if (broken) throw broken;
    const svg = sanitiseSvg(source);
    if (!svg) throw new FigureError("There's no <svg> element here.", 1);
    // It's drawn for white paper, so on a dark page it brings its paper along.
    return { svg: theme === "dark" ? onPaper(svg) : svg };
  },
});

function xmlMistake(source: string): FigureError | null {
  // An SVG copied without its namespace still draws, once cleaned.
  const xml = new DOMParser().parseFromString(source.trim().replace(/&nbsp;/g, "&#160;"), "image/svg+xml");
  const text = xml.querySelector("parsererror")?.textContent;
  if (!text) return null;
  const line = /line (\d+)/i.exec(text)?.[1] ?? /^(\d+):\d+/.exec(text.trim())?.[1];
  const what = /(?:line \d+ at column \d+:|^\d+:\d+:)\s*([^\n]+)/i.exec(text)?.[1]?.replace(/Below is a rendering.*/s, "").trim();
  return new FigureError(what ? `The SVG has a mistake: ${what}` : "The SVG isn't complete, so it can't be drawn.", line ? Number(line) : null);
}

function onPaper(svg: string): string {
  const box = /viewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(svg)?.slice(1);
  const [x, y, w, h] = box ?? ["0", "0", "100%", "100%"];
  return svg.replace(/^<svg[^>]*[^/]>/, (tag) => `${tag}<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#ffffff"/>`);
}
