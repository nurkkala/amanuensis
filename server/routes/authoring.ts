// Pictures, and Amanuensis's help with captions and diagrams.
import express, { Router, type Request, type Response } from "express";
import { CAPTION_KINDS, CaptionSchema, FigureSchema, MAX_REVISED, type CaptionRequest, type FigureRequest, type StoredImage } from "../../shared/authoring.js";
import { isFigureLanguage, type FigureLanguage } from "../../shared/figures.js";
import { copyAsset, readAsset, saveAsset } from "../assets.js";
import { fetchImage, MAX_IMAGE, MIME } from "../export/images.js";
import { abortOnClose, ctxOf, json } from "../http-helpers.js";
import { approveTogether, withoutAsking } from "../privacy.js";
import { persona } from "../prompts.js";
import { captionPrompt, figurePrompt } from "../prompts/authoring.js";
import { cleanRequests } from "../../shared/studio.js";
import { backendFor } from "../settings.js";

export const authoring = Router();

const words = (v: unknown, max: number) => (typeof v === "string" ? v : "").slice(0, max);

function refuse(res: Response, err: unknown) {
  const { code, message } = err as NodeJS.ErrnoException;
  res.status(code === "ENOENT" ? 404 : code ? 500 : 400).json({ error: message });
}

// ------------------------------------------------------------------ pictures

authoring.post("/assets/:id", express.raw({ type: "application/octet-stream", limit: MAX_IMAGE + 1 }), (req: Request<{ id: string }>, res) => {
  try {
    if (!Buffer.isBuffer(req.body)) throw new Error("No picture was sent.");
    res.json({ src: saveAsset(req.params.id, words(req.query.name, 300), req.body) } satisfies StoredImage);
  } catch (err) {
    refuse(res, err);
  }
});

authoring.post("/assets/:id/copy", async (req, res) => {
  try {
    res.json({ src: await copyAsset(req.params.id, words(req.body?.src, 1000)) } satisfies StoredImage);
  } catch (err) {
    refuse(res, err);
  }
});

/** Even opened on its own, an SVG can run nothing and load nothing. */
const sendPicture = (res: Response, mime: string, data: Buffer) =>
  res
    .set({
      "content-type": mime,
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
      "cross-origin-resource-policy": "same-origin",
      "cache-control": "private, no-cache",
    })
    .send(data);

authoring.get("/assets/:id/*path", async (req, res) => {
  try {
    const { mime, data } = await readAsset(req.params.id, ([] as string[]).concat(req.params.path).join("/"));
    sendPicture(res, mime, data);
  } catch (err) {
    res.status(404).json({ error: (err as Error).message });
  }
});

/**
 * A picture linked from the web, fetched here so that the page itself never contacts another site.
 * `unasked` is for the author's own document, and holds only where the tab allows external access.
 */
authoring.post("/pictures/web", async (req, res) => {
  const url = typeof req.body?.url === "string" ? req.body.url : "";
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return void res.status(400).json({ error: "That isn't the address of a picture on the web." });
  const signal = abortOnClose(res);
  let allowed = false;
  const get = () => {
    allowed = true;
    return fetchImage(url, { signal });
  };
  try {
    const picture = await (req.body.unasked === true ? withoutAsking([url], get) : approveTogether("Show this picture from the web", [url], get, signal));
    sendPicture(res, MIME[picture.type], picture.data);
  } catch (err) {
    if (!res.destroyed) res.status(allowed ? 502 : 403).json({ error: (err as Error).message });
  }
});

// A picture that's too large is stopped by express.raw, before the handler.
authoring.use("/assets", (err: Error & { status?: number }, _req: Request, res: Response, _next: unknown) => {
  res.status(err.status ?? 400).json({ error: err.status === 413 ? "The picture is larger than 25 MB." : err.message });
});

// ------------------------------------------------------------------ figures and captions

/** Models put fences round it, or write \n for a line break, however they're asked not to. */
export function tidySource(source: string, language: string): string {
  if (language === "illustration") {
    const svg = /<svg[\s>][\s\S]*<\/svg>/i.exec(source)?.[0] ?? source;
    return tidySvg(svg.includes("\n") ? svg : svg.replace(/\\n/g, "\n"));
  }
  const fenced = /```[^\n]*\n([\s\S]*?)\n?```/.exec(source);
  let s = (fenced ? fenced[1] : source).replace(/\r\n?/g, "\n").trim();
  if (!s.includes("\n") && s.includes("\\n")) s = s.replace(/\\n/g, "\n");
  s = (s.startsWith(`${language}\n`) ? s.slice(language.length) : s).trim();
  return language === "mermaid" ? straightQuotes(s) : s;
}

/**
 * The prompt asks for curly quotes round labels: small models forget to escape straight ones in their
 * JSON answer, which cuts the source short. Those inside a label that is already quoted stay as they are.
 */
const straightQuotes = (s: string) => s.replace(/"[^"\n]*"|“([^“”"\n]*)”/g, (all, label?: string) => (label === undefined ? all : `"${label}"`));

/** A line for each element, so that it can be read and edited. Text is left as it is. */
const tidySvg = (svg: string) => (svg.split("\n").length > 3 ? svg : svg.replace(/>\s*<(?!\/?t(?:ext|span))/g, ">\n<")).trim();

/** One line, without the number, quotes or label a model may add. */
export function tidyCaption(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["“](.*)["”]$/, "$1")
    .replace(/^(?:(?:figure|table|listing|diagram)\s*\d*\s*[:.–—]|(?:caption|alt text)\s*:)\s*/i, "")
    .trim();
}

authoring.post(
  "/authoring/figure",
  json(async (req, _res, signal) => {
    const b = req.body ?? {};
    // Charts are designed around the author's data, in routes/studio.ts: never written whole by a model.
    if (!isFigureLanguage(b.language) || b.language === "chart") throw new Error("Amanuensis can't draw that kind of figure.");
    const request: FigureRequest = {
      language: b.language as FigureLanguage,
      approach: words(b.approach, 400),
      earlier: cleanRequests(b.earlier),
      description: words(b.description, 2000),
      selection: words(b.selection, 12_000),
      nearby: words(b.nearby, 3000),
      existing: b.existing ? { source: words(b.existing.source, MAX_REVISED), caption: words(b.existing.caption, 500) } : undefined,
      failed: b.failed ? { source: words(b.failed.source, 12_000), error: words(b.failed.error, 800) } : undefined,
    };
    if (!request.description.trim() && !request.selection.trim()) throw new Error("Say what to draw, or select a passage.");
    const { data } = await backendFor("figures", b.backend).generateJson({ system: persona(ctxOf(req)), prompt: figurePrompt(request), schema: FigureSchema, name: "figure_draft", web: false, effort: "medium", signal });
    return { source: tidySource(data.source, request.language), caption: tidyCaption(data.caption) };
  }, "Draw a figure"),
);

authoring.post(
  "/authoring/caption",
  json(async (req, _res, signal) => {
    const b = req.body ?? {};
    const request: CaptionRequest = {
      kind: CAPTION_KINDS.includes(b.kind) ? b.kind : "figure",
      want: b.want === "alt" ? "alt" : "caption",
      current: words(b.current, 1000),
      content: words(b.content, 8000),
      nearby: words(b.nearby, 5000),
      name: words(b.name, 200),
    };
    const { data } = await backendFor("writer").generateJson({ system: persona(ctxOf(req)), prompt: captionPrompt(request), schema: CaptionSchema, name: "caption", web: false, effort: "low", signal });
    return { text: tidyCaption(data.text) };
  }, "Write a caption"),
);
