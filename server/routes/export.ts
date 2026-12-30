// Exporting: /api/export/…
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import express, { Router, type Response } from "express";
import { ExportOptionsSchema, type ExportInfo, type ExportOptions, type ExportResult } from "../../shared/export.js";
import { DOCS_DIR, readDoc } from "../docs.js";
import { describeError } from "../errors.js";
import { addToLibrary, listStyles, listTemplates, removeFromLibrary, type LibraryKind } from "../export/library.js";
import { exportDocument, inspect } from "../export/pipeline.js";
import { engineLabel, findEngines, findPandoc } from "../export/tools.js";

export const exportRouter = Router();

const validId = (id: string) => /^[\w-]{1,120}$/.test(id);
const optionsFile = (id: string) => path.join(DOCS_DIR, ".amanuensis", id, "export.json");

/** What was chosen for this document last time; otherwise what suits its kind of writing. */
function savedOptions(id: string, mode: string, author: string, date: string, language: string): ExportOptions {
  let saved: Record<string, unknown> = {};
  try {
    const file = optionsFile(id);
    if (existsSync(file)) saved = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    /* unreadable: start from the defaults */
  }
  const defaults = {
    look: mode === "curriculum" ? "handout" : mode === "scientific" ? "manuscript" : "clean",
    style: mode === "technical" || mode === "engineering" ? "ieee" : "apa",
    author,
    date,
    // US Letter in the few places that use it, A4 everywhere else.
    paper: /^(en|en-(us|ca|ph)|es-(us|mx|co|cl)|fr-ca)?$/i.test(language) ? "letter" : "a4",
  };
  return ExportOptionsSchema.parse({ ...defaults, ...saved });
}

function send(res: Response, status: number, err: unknown) {
  if ((err as Error)?.name === "AbortError" || res.destroyed) return;
  res.status(status).json({ error: describeError(err) });
}

// Finished files wait here briefly for the browser to download them.
const KEEP_MS = 10 * 60_000;
const KEEP_BYTES = 300 * 1024 * 1024;
const ready = new Map<string, { name: string; mime: string; data: Buffer; at: number }>();
function keep(file: { name: string; mime: string; data: Buffer }): string {
  const now = Date.now();
  let total = file.data.length;
  for (const [id, f] of [...ready].reverse()) {
    total += f.data.length;
    if (now - f.at > KEEP_MS || total > KEEP_BYTES) ready.delete(id);
  }
  const id = randomUUID();
  ready.set(id, { ...file, at: now });
  setTimeout(() => ready.delete(id), KEEP_MS).unref();
  return id;
}

exportRouter.get("/files/:file", (req, res) => {
  const file = ready.get(req.params.file);
  if (!file) return void res.status(404).json({ error: "That file is no longer available. Export it again." });
  const ascii = file.name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  res.setHeader("content-type", file.mime);
  res.setHeader("content-disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`);
  // Exported HTML is only ever downloaded, never opened as a page of this app.
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("cache-control", "no-store");
  res.end(file.data);
});

const isKind = (k: string): k is LibraryKind => k === "styles" || k === "templates";

exportRouter.post("/library/:kind", express.raw({ type: "application/octet-stream", limit: "20mb" }), (req, res) => {
  try {
    if (!isKind(req.params.kind) || !Buffer.isBuffer(req.body)) throw new Error("No file was sent");
    res.json(addToLibrary(req.params.kind, String(req.query.name ?? ""), req.body));
  } catch (err) {
    send(res, 400, err);
  }
});
exportRouter.delete("/library/:kind/:id", (req, res) => {
  if (isKind(req.params.kind)) removeFromLibrary(req.params.kind, req.params.id);
  res.json({ ok: true });
});

exportRouter.get("/:id", async (req, res) => {
  let markdown: string;
  try {
    markdown = readDoc(req.params.id);
  } catch {
    return void res.status(404).json({ error: "Not found" });
  }
  try {
    const { front, ...document } = inspect(markdown);
    const mode = markdown.match(/^mode:\s*([a-z]+)\s*$/m)?.[1] ?? "";
    const pandoc = await findPandoc();
    const info: ExportInfo = {
      pandoc: pandoc && { version: pandoc.version, tooOld: pandoc.tooOld },
      engines: findEngines().map((id) => ({ id, label: engineLabel(id) })),
      styles: listStyles(),
      templates: listTemplates(),
      options: savedOptions(req.params.id, mode, front.authors.join("; "), front.date, req.get("accept-language")?.split(/[,;]/)[0].trim() ?? ""),
      document,
    };
    res.json(info);
  } catch (err) {
    send(res, 500, err);
  }
});

exportRouter.post("/:id", async (req, res) => {
  const id = req.params.id;
  const ctl = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) ctl.abort();
  });
  let markdown: string;
  try {
    if (!validId(id)) throw new Error("Invalid document id");
    markdown = readDoc(id);
  } catch {
    return void res.status(404).json({ error: "Not found" });
  }
  try {
    const options = ExportOptionsSchema.parse(req.body?.options ?? {});
    const diagrams: Record<string, string> = {};
    for (const [key, svg] of Object.entries((req.body?.diagrams ?? {}) as Record<string, unknown>)) if (/^[0-9a-f]{64}$/.test(key) && typeof svg === "string") diagrams[key] = svg;
    if (req.body?.remember !== false) {
      mkdirSync(path.dirname(optionsFile(id)), { recursive: true });
      let kept: Partial<ExportOptions> = options;
      if (req.body?.remember === "look") {
        const { format: _format, ...rest } = options;
        let before: { format?: ExportOptions["format"] } = {};
        try {
          before = JSON.parse(readFileSync(optionsFile(id), "utf8"));
        } catch {
          /* nothing saved yet */
        }
        kept = { ...rest, ...(before.format ? { format: before.format } : {}) };
      }
      writeFileSync(optionsFile(id), JSON.stringify(kept, null, 2));
    }
    const made = await exportDocument({ docId: id, docsDir: DOCS_DIR, markdown, options, diagrams, signal: ctl.signal });
    const result: ExportResult = { file: keep(made), name: made.name, size: made.data.length, warnings: made.warnings };
    res.json(result);
  } catch (err) {
    if ((err as Error)?.name !== "AbortError") console.error("[amanuensis] export:", describeError(err));
    send(res, 500, err);
  }
});
