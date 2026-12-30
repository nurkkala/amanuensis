import { z } from "zod";
import { Router } from "express";
import { mkdirSync, readFileSync, existsSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { loadDoc, revision, saveDoc, sidecarDir } from "../docs.js";
import { writeFileAtomic } from "../fs-safe.js";
import { membership } from "./workshop.js";
import { json } from "../http-helpers.js";

const edit = z.strictObject({ id: z.string().min(1), before: z.string(), after: z.string().refine((s) => !!s.trim()) });
const edits = z.array(edit).min(1).max(100);
const undoPath = (id: string) => join(sidecarDir(id), "project-undo.json");
function last(id: string) {
  const file = undoPath(id);
  if (!existsSync(file)) return null;
  if (!lstatSync(file).isFile()) throw Error("Invalid undo file");
  const saved = readFileSync(file, "utf8");
  return { previous: edits.parse(JSON.parse(saved)), rev: revision(saved) };
}
export function batch(id: string, value: unknown) {
  const project = membership(id).project;
  if (!project) throw Error("Join a project first.");
  const request = z.union([z.strictObject({ edits }), z.strictObject({ undo: z.string() })]).parse(value);
  const changes =
    "edits" in request
      ? request.edits
      : (() => {
          const saved = last(id);
          if (!saved || saved.rev !== request.undo) throw Error("Undo record has changed.");
          return saved.previous;
        })();
  const seen = new Set();
  for (const e of changes) {
    if (seen.has(e.id) || membership(e.id).project !== project) throw Error("Invalid or duplicate project member.");
    seen.add(e.id);
    if (loadDoc(e.id).markdown !== e.before) throw Error(e.id + " changed. Reopen Trace.");
  }
  const applied: typeof changes = [];
  try {
    for (const e of changes) {
      if (!saveDoc(e.id, { markdown: e.after, base: revision(e.before), keep: "ai" }).ok)
        throw Error("Concurrent edit in " + e.id);
      applied.push({ id: e.id, before: e.after, after: e.before });
    }
    mkdirSync(sidecarDir(id), { recursive: true });
    writeFileAtomic(undoPath(id), JSON.stringify(applied));
  } catch (err) {
    const failed = [];
    for (const e of applied.reverse()) {
      try {
        if (!saveDoc(e.id, { markdown: e.after, base: revision(e.before), keep: "restore" }).ok) failed.push(e.id);
      } catch {
        failed.push(e.id);
      }
    }
    if (failed.length) throw Error("Check History for partially applied changes in " + failed.join(", "));
    throw err;
  }
  return { changed: applied.map((e) => e.id) };
}
export const batchRoutes = Router();
batchRoutes.post(
  "/batch/:id",
  json(async (req) => batch(String(req.params.id), req.body)),
);
batchRoutes.get(
  "/batch/:id",
  json(async (req) => {
    const saved = last(String(req.params.id));
    return saved ? { rev: saved.rev, files: saved.previous.map((e) => e.id) } : null;
  }),
);
