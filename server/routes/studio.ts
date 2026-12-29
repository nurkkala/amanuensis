// The figure studio: suggesting figures, designing charts, and what is remembered about each figure.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { Router } from "express";
import { ChartDesignSchema } from "../../shared/chart/design.js";
import { cleanRequests, FigureRecordSchema, FiguresFileSchema, SuggestionsSchema, type ChartRequest, type DocBlock, type FigureRecord } from "../../shared/studio.js";
import { docExists, sidecarDir } from "../docs.js";
import { writeFileAtomic } from "../fs-safe.js";
import { ctxOf, json } from "../http-helpers.js";
import { persona } from "../prompts.js";
import { chartPrompt, suggestPrompt } from "../prompts/studio.js";
import { backendFor } from "../settings.js";
import { tidyCaption } from "./authoring.js";

export const studio = Router();

const words = (v: unknown, max: number) => (typeof v === "string" ? v : "").slice(0, max);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const BLOCKS: DocBlock["kind"][] = ["heading", "text", "table", "number-table", "figure", "other"];

studio.post(
  "/suggest",
  json(async (req, _res, signal) => {
    const blocks = list(req.body?.blocks).slice(0, 2000).map((b, i): DocBlock => {
      const { n, kind, text } = (b ?? {}) as Partial<DocBlock>;
      return { n: Number.isInteger(n) ? n! : i + 1, kind: BLOCKS.includes(kind!) ? kind! : "other", text: words(text, 1500) };
    });
    if (!blocks.some((b) => b.text.trim())) throw new Error("There's nothing in the document to draw from yet.");
    const { data } = await backendFor("writer").generateJson({ system: persona(ctxOf(req)), prompt: suggestPrompt(blocks), schema: SuggestionsSchema, name: "figure_suggest", web: false, effort: "medium", signal });
    return data;
  }, "Suggest figures"),
);

studio.post(
  "/chart",
  json(async (req, _res, signal) => {
    const b = req.body ?? {};
    const request: ChartRequest = {
      columns: list(b.columns).slice(0, 40).map((c) => {
        const { name, kind, examples, empty } = (c ?? {}) as Record<string, unknown>;
        return { name: words(name, 200), kind: words(kind, 20), examples: list(examples).slice(0, 6).map((e) => words(e, 60)), empty: Number(empty) || 0 };
      }),
      rows: Number(b.rows) || 0,
      description: words(b.description, 2000),
      nearby: words(b.nearby, 3000),
      approach: words(b.approach, 400),
      earlier: cleanRequests(b.earlier),
      current: b.current && typeof b.current === "object" ? b.current : undefined,
      failed: b.failed ? { design: words(b.failed.design, 3000), error: words(b.failed.error, 800) } : undefined,
    };
    if (!request.columns.length) throw new Error("A chart needs a table to draw.");
    const { data } = await backendFor("figures", b.backend).generateJson({ system: persona(ctxOf(req)), prompt: chartPrompt(request), schema: ChartDesignSchema, name: "chart_design", web: false, effort: "medium", signal });
    return { ...data, caption: tidyCaption(data.caption) };
  }, "Design a chart"),
);

// ------------------------------------------------------------------ what is remembered

/** figures.json in the document's sidecar folder. It must never stop a document opening. */
export function readFigures(dir: string): FigureRecord[] {
  try {
    const file = FiguresFileSchema.parse(JSON.parse(readFileSync(path.join(dir, "figures.json"), "utf8")));
    return file.figures.flatMap((f) => (([r]) => (r.success ? [r.data] : []))([FigureRecordSchema.safeParse(f)]));
  } catch {
    return [];
  }
}

export function writeFigures(dir: string, figures: unknown) {
  const good = FigureRecordSchema.array().max(500).parse(figures);
  // Nothing to remember, and nothing remembered: leave no trace.
  if (!good.length && !existsSync(path.join(dir, "figures.json"))) return;
  const text = JSON.stringify({ v: 1, figures: good });
  if (text.length > 8_000_000) throw new Error("There's too much figure history to store.");
  mkdirSync(dir, { recursive: true });
  writeFileAtomic(path.join(dir, "figures.json"), text);
}

studio.get("/figures/:id", (req, res) => {
  try {
    res.json({ figures: docExists(req.params.id) ? readFigures(sidecarDir(req.params.id)) : [] });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});
studio.put("/figures/:id", (req, res) => {
  try {
    if (!docExists(req.params.id)) return void res.status(404).json({ error: "Not found" });
    writeFigures(sidecarDir(req.params.id), req.body?.figures);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: (err as Error).message });
  }
});
