// Figures written as source in a code block: one renderer for each language, used by the editor's
// live view, by exports and to check what an AI wrote. Languages are listed in shared/figures.ts.
import type { FigureLanguage } from "../../shared/figures";
import { sanitiseSvg, svgSize } from "../../shared/svg";
import { createStore } from "./store";

export type FigureTheme = "light" | "dark";

/** What figures in the editor are drawn for. The app keeps it in step with its own theme. */
export const figureTheme = createStore<{ theme: FigureTheme }>({ theme: "light" });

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

registerFigureRenderer("mermaid", {
  label: "Diagram",
  starter: 'flowchart LR\n  start["Start"] --> step["Next step"]\n  step --> done["Done"]',
  async draw(source, theme) {
    if (!source.trim()) throw new FigureError("Nothing to draw yet. Start with the kind of diagram, such as “flowchart LR” or “sequenceDiagram”.");
    // Large, so it's loaded with the first diagram.
    const { default: mermaid } = await import("mermaid");
    try {
      // The author's text can't change securityLevel: Mermaid takes it only from here.
      const { svg, width, height } = await mermaid.render(`figure-${theme}`, source, { config: { securityLevel: "strict", theme: theme === "dark" ? "dark" : "default" } });
      return { svg, width, height };
    } catch (err) {
      throw mermaidError(err);
    }
  },
});

function mermaidError(err: unknown): FigureError {
  const e = err as { code?: string; shortMessage?: string; message?: string; line?: number };
  if (e.code === "UNSUPPORTED_DIAGRAM") return new FigureError("The first line should say what kind of diagram it is, such as “flowchart LR” or “sequenceDiagram”.", 1);
  return new FigureError((e.shortMessage || e.message || "Mermaid couldn't draw this.").split("\n")[0].replace(/`([^`]+)`/g, "“$1”"), e.line ?? null);
}
