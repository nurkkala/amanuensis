// Drawing and changing figures with Amanuensis: one way in for diagrams, charts and illustrations.
import { applyDesign, describeData, unbackedNumbers, type ChartDesign } from "../../../shared/chart/design";
import { compileChart } from "../../../shared/chart/draw";
import { formatChart, parseChart, usedColumns, type Chart } from "../../../shared/chart/spec";
import { ChartError, type DataTable } from "../../../shared/chart/table";
import { MAX_REVISED } from "../../../shared/authoring";
import { FIGURE_NAME, type FigureLanguage } from "../../../shared/figures";
import type { Basis, ChartRequest, DocBlock, FigureVersion, SuggestedFigure } from "../../../shared/studio";
import type { Author } from "../../../shared/schemas";
import { docContext } from "../app";
import { authorText } from "../models";
import { draftFigure } from "../figureDraft";
import { drawPlain, FigureError } from "../figures";
import { basisText } from "./basis";
import { findLabels, FROM_CHART, fromChart, plotsNumbers, refusePlots } from "./source";

export interface MakeRequest {
  language: FigureLanguage;
  description: string;
  basis: Basis | null;
  /** For a chart that isn't drawn from a table in the document. */
  data?: DataTable | null;
  nearby: string;
  existing?: FigureVersion;
  approach?: string;
  /** What the author asked for before, oldest first. */
  earlier?: string[];
  /** Refuse a result that has lost most of the existing figure's labels. */
  keepLabels?: boolean;
  /** The backend to use, when it isn't the usual one. */
  backend?: string;
}
export interface Made {
  version: FigureVersion;
  /** Things the author should know: what couldn't be done, numbers to check. */
  notes: string[];
}

const madeBy = ({ author }: { author?: Author }) => (author ? { by: authorText(author).slice(0, 200), at: author.at } : {});

async function post<T>(url: string, body: object, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method: "POST", signal, headers: { "content-type": "application/json" }, body: JSON.stringify({ context: docContext(), ...body }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status} ${res.statusText}`);
  return data as T;
}

export const suggestFigures = (blocks: DocBlock[], signal?: AbortSignal) => post<{ figures: SuggestedFigure[] }>("/api/studio/suggest", { blocks }, signal).then((r) => r.figures);

/** Suggestions that can really be drawn: a block that exists, and a chart only where there are numbers. */
export function usableSuggestions(figures: SuggestedFigure[], blocks: DocBlock[]): SuggestedFigure[] {
  const seen = new Set<string>();
  return figures
    .flatMap((f) => {
      const block = blocks.find((b) => b.n === f.block);
      if (!block || !f.shows.trim() || block.kind === "figure") return [];
      const kind = f.kind === "chart" && block.kind !== "number-table" ? null : f.kind;
      const id = `${f.block}:${kind}`;
      if (!kind || seen.has(id)) return [];
      seen.add(id);
      return [{ ...f, kind }];
    })
    .slice(0, 4);
}

const designNow = ({ spec }: Chart, caption: string): Partial<ChartDesign> => {
  const { type, x, y, group, error, stacked, horizontal, xScale, yScale, values, highlight, xTitle, yTitle } = spec;
  return { type, x, y, group, error, stacked, horizontal, xScale, yScale, values, highlight, colors: spec.colors.filter((c) => !c.startsWith("#")) as ChartDesign["colors"], xTitle, yTitle, caption };
};

/** Have a chart designed. The model sees the columns; the values go from the author's table to the chart without it. */
export async function designChart(r: MakeRequest, signal?: AbortSignal, ask = (q: ChartRequest) => post<ChartDesign & { author?: Author }>("/api/studio/chart", { ...q, backend: r.backend }, signal)): Promise<Made> {
  let before: Chart | null = null;
  if (r.existing) {
    try {
      before = parseChart(r.existing.source);
    } catch (err) {
      if (!r.data) throw err;
    }
  }
  const data = before?.data ?? r.data ?? (r.basis?.kind === "table" ? r.basis.data : null);
  if (!data) throw new Error("A chart needs numbers of yours to draw. Choose a table, or paste some data.");
  const question: ChartRequest = { columns: describeData(data), rows: data.rows.length, description: r.description, nearby: r.nearby, approach: r.approach, earlier: r.earlier, current: before ? designNow(before, r.existing!.caption) : undefined };
  for (let attempt = 1; ; attempt++) {
    const design = await ask(question);
    try {
      const made = applyDesign(data, design, [r.description, r.nearby, r.existing?.caption ?? "", ...(r.earlier ?? [])], before?.spec);
      compileChart(made.chart);
      return { version: { language: "chart", source: formatChart(made.chart), caption: made.caption || r.existing?.caption || "", note: "", ...madeBy(design) }, notes: made.notes };
    } catch (err) {
      if (!(err instanceof ChartError)) throw err;
      // The author's data can hold a cell no design will get round. Show the chart, with its message, to be put right.
      if (attempt === 2) {
        const made = tryDesign(data, design, r);
        if (made) return made;
        throw new Error(`The chart couldn't be drawn. ${err.message}`);
      }
      question.failed = { design: JSON.stringify({ ...design, author: undefined }), error: err.message };
    }
  }
}

function tryDesign(data: DataTable, design: ChartDesign & { author?: Author }, r: MakeRequest): Made | null {
  try {
    const made = applyDesign(data, design, [r.description, r.nearby, ...(r.earlier ?? [])]);
    return { version: { language: "chart", source: formatChart(made.chart), caption: made.caption, note: "", ...madeBy(design) }, notes: made.notes };
  } catch {
    return null;
  }
}

/** Numbers in a drawing's labels that the author's text doesn't have. */
export function strayNumbers(version: FigureVersion, backing: string[]): string[] {
  const labels = findLabels(version.language, version.source).map((l) => l.text);
  // “Step 1” and the like count things; they aren't facts.
  return unbackedNumbers(labels.join("\n"), backing).filter((n) => !(Number.isInteger(Number(n)) && Number(n) <= 12));
}

const labelsOf = (language: FigureLanguage, source: string) => [...new Set(findLabels(language, source).map((l) => l.text))];

/** What to ask for when a figure from chat is redrawn. Its labels are spelled out, or a small model may draw something else. */
export function redrawWords({ language, source }: FigureVersion): string {
  const labels = labelsOf(language, source).slice(0, 40);
  return `Redraw the existing figure so that it is correct, clear and well laid out. Keep what it says, and put right any mistakes in how it is written.${labels.length ? ` It must still show: ${labels.map((l) => `“${l}”`).join(", ")}.` : ""}`.slice(0, 2000);
}

/** Some rewording is fine; a figure of something else isn't. */
export function lostLabels(language: FigureLanguage, before: string, after: string): string[] {
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const now = plain(after);
  const labels = labelsOf(language, before).filter((l) => plain(l));
  const lost = labels.filter((l) => !now.includes(plain(l)));
  return lost.length > labels.length / 2 ? lost : [];
}

export const NUMBERS_DRAWN = "This drawing was made from a chart, so Amanuensis won't redraw it: that could change your numbers. Change it by hand, or go back to the chart.";

export async function make(r: MakeRequest, signal?: AbortSignal): Promise<Made> {
  if (r.language === "chart") return designChart(r, signal);
  if (r.existing && fromChart(r.existing.source)) throw new Error(NUMBERS_DRAWN);
  if (r.existing && r.existing.source.length > MAX_REVISED) throw new Error(`This ${FIGURE_NAME[r.language]} is too long to change by asking. Edit it directly, or go back to what it was made from.`);
  const backing = [r.description, r.nearby, basisText(r.basis), r.existing?.source ?? "", ...(r.earlier ?? [])];
  const made = await draftFigure(
    {
      language: r.language,
      description: r.description,
      selection: basisText(r.basis),
      nearby: r.nearby,
      approach: r.approach,
      earlier: r.earlier,
      backend: r.backend,
      existing: r.existing && { source: r.existing.source, caption: r.existing.caption },
      check: (source) => {
        const lost = r.keepLabels && r.existing ? lostLabels(r.language, r.existing.source, source) : [];
        if (lost.length) throw new FigureError(`This isn't the figure that was to be redrawn. It has lost ${lost.slice(0, 8).map((l) => `“${l}”`).join(", ")}.`);
        if (r.language !== "mermaid") return;
        refusePlots(source, r.existing?.source);
        if (!plotsNumbers(source)) return;
        const stray = unbackedNumbers(source, backing);
        if (stray.length) throw new FigureError(`These numbers aren't in the author's text: ${stray.join(", ")}.`);
      },
    },
    signal,
  );
  const version: FigureVersion = { language: r.language, source: made.source, caption: made.caption || r.existing?.caption || "", note: "", ...madeBy(made) };
  const stray = strayNumbers(version, backing);
  return { version, notes: stray.length ? [`Check ${stray.map((n) => `“${n}”`).join(", ")} in the labels: your text doesn't say that.`] : [] };
}

/** Three ways to go, so that the designs to choose from really differ. */
export const APPROACHES: Record<FigureLanguage, string[]> = {
  mermaid: ["the plainest one, with only the main parts", "another type of diagram, or another direction", "more detail, with related parts grouped in subgraphs"],
  chart: ["a line if x runs in order, or else a scatter plot", "upright bars, side by side or stacked", "sideways bars, or another type with a log scale, whichever suits the data best"],
  illustration: ["as few shapes as possible", "a cutaway or side view", "a sequence of small stages, side by side"],
};

// ------------------------------------------------------------------ without a model

/** The same chart with new data. A renamed column is taken to be the one in the same place. */
export function refillChart(source: string, data: DataTable): string {
  const { spec, data: old } = parseChart(source);
  const missing = usedColumns(spec).filter((c) => !data.columns.includes(c));
  const renamed = new Map(old.columns.length === data.columns.length ? missing.map((c) => [c, data.columns[old.columns.indexOf(c)]] as const) : []);
  const lost = missing.filter((c) => !renamed.get(c));
  if (lost.length) throw new ChartError(`The table no longer has a column called “${lost[0]}”, which this chart draws.`);
  const name = (c: string) => renamed.get(c) ?? c;
  return formatChart({ spec: { ...spec, x: name(spec.x), y: spec.y.map(name), group: name(spec.group), error: spec.error.map(name) }, data });
}

/** An SVG to fine-tune by hand, without the rules and wrappers nothing in it uses. */
export async function toIllustration(version: FigureVersion): Promise<FigureVersion> {
  const { svg, width, height } = await drawPlain(version.language, version.source);
  const source = tidyDrawing(svg, width, height);
  return { language: "illustration", source: version.language === "chart" ? source.replace(/^<svg\b/, `<svg ${FROM_CHART}`) : source, caption: version.caption, note: "Converted to SVG" };
}

export function tidyDrawing(svg: string, width: number, height: number): string {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  if (root.nodeName !== "svg") return svg;
  for (const style of [...root.querySelectorAll("style")]) {
    const kept = (style.textContent ?? "").match(/[^{}]+\{[^{}]*\}/g)?.filter((rule) => {
      const selector = rule.slice(0, rule.indexOf("{")).trim();
      if (selector.startsWith("@") || /^(from|to|\d+%)/.test(selector)) return false;
      try {
        return selector.includes(":root") ? false : !!doc.querySelector(selector);
      } catch {
        return false;
      }
    });
    if (kept?.length) style.textContent = `\n${kept.map((r) => r.trim()).join("\n")}\n`;
    else style.remove();
  }
  // Mermaid sets each word of a label in a span of its own.
  for (const span of [...root.querySelectorAll("tspan")]) {
    const next = span.nextSibling;
    if (span.classList.contains("text-inner-tspan") && next instanceof Element && next.classList.contains("text-inner-tspan")) {
      next.textContent = `${span.textContent}${next.textContent}`;
      span.remove();
    }
  }
  for (const g of [...root.querySelectorAll("g")]) if (!g.childNodes.length && !g.id) g.remove();
  if (!root.getAttribute("viewBox")) root.setAttribute("viewBox", `0 0 ${width} ${height}`);
  root.setAttribute("width", String(Math.round(width)));
  root.setAttribute("height", String(Math.round(height)));
  root.removeAttribute("style");
  // What Mermaid keeps for itself means nothing here.
  const styled = !!root.querySelector("style");
  for (const e of [root, ...root.querySelectorAll("*")]) {
    for (const name of e.getAttributeNames()) if (name.startsWith("data-") || name === "aria-roledescription" || (name === "class" && !styled)) e.removeAttribute(name);
  }
  if (!styled) root.removeAttribute("id");
  const text = new XMLSerializer().serializeToString(root);
  return text.replace(/>\s*<(?!\/?t(?:ext|span)\b)/g, ">\n<").trim();
}

export async function downloadSvg(version: FigureVersion, name: string) {
  const { svg } = await drawPlain(version.language, version.source);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${svg}\n`], { type: "image/svg+xml" }));
  a.download = `${name || "figure"}.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
