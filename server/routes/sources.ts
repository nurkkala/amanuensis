// The library of sources attached to a document.
import express, { Router, type Request, type Response } from "express";
import { readFileSync } from "node:fs";
import { LibraryError, MAX_FILE } from "../library/extract.js";
import { search } from "../library/search.js";
import { addToLibrary, libraryFile, libraryIndex, libraryPages, listLibrary, originalPath, removeFromLibrary, updateLibraryFile } from "../library/store.js";

export const libraryRouter = Router();

const handle = (fn: (req: Request<Record<string, string>>, res: Response) => unknown) => (req: Request<Record<string, string>>, res: Response) => {
  try {
    const result = fn(req, res);
    if (!res.headersSent) res.json(result);
  } catch (err) {
    if (!(err instanceof LibraryError)) console.error("[amanuensis] library:", err);
    res.status(400).json({ error: err instanceof LibraryError ? err.message : "Something went wrong with the library." });
  }
};

libraryRouter.get("/:doc", handle((req) => listLibrary(req.params.doc)));

// The body is the file itself. Only this content type is accepted: another website can't
// send it here without the browser asking this server first.
libraryRouter.post(
  "/:doc",
  express.raw({ type: "application/octet-stream", limit: MAX_FILE }),
  handle((req) => {
    if (!Buffer.isBuffer(req.body)) throw new LibraryError("This file is empty.");
    return addToLibrary(req.params.doc, String(req.query.name ?? ""), req.body, String(req.query.title ?? ""));
  }),
);

libraryRouter.get(
  "/:doc/search",
  handle((req) => search(libraryIndex(req.params.doc), String(req.query.q ?? "").slice(0, 2000), 25)),
);

libraryRouter.get(
  "/:doc/:file/pages",
  handle((req) => ({ file: libraryFile(req.params.doc, req.params.file), pages: libraryPages(req.params.doc, req.params.file) })),
);

// PDFs open in the browser's own viewer; anything else is only ever downloaded.
libraryRouter.get(
  "/:doc/:file/original",
  handle((req, res) => {
    const file = libraryFile(req.params.doc, req.params.file);
    const pdf = file.kind === "pdf";
    res.setHeader("content-type", pdf ? "application/pdf" : "application/octet-stream");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("content-disposition", `${pdf ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`);
    res.end(readFileSync(originalPath(req.params.doc, req.params.file)));
  }),
);

libraryRouter.patch("/:doc/:file", handle((req) => updateLibraryFile(req.params.doc, req.params.file, req.body ?? {})));

libraryRouter.delete(
  "/:doc/:file",
  handle((req) => {
    removeFromLibrary(req.params.doc, req.params.file);
    return { ok: true };
  }),
);

// Too big for the limit above, or cut short.
libraryRouter.use((err: Error & { type?: string }, _req: Request, res: Response, _next: unknown) => {
  const big = err.type === "entity.too.large";
  res.status(big ? 413 : 400).json({ error: big ? `This file is too large (the limit is ${MAX_FILE / 1024 / 1024} MB).` : "The upload didn't finish. Try again." });
});
