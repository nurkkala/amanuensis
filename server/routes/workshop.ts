import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, lstatSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { checkpointSchema, actionSchema, deskSchema } from "../../shared/workshop.js";
import { listDocs, docExists, sidecarDir, readDoc, revision } from "../docs.js";
import { writeFileAtomic } from "../fs-safe.js";
import { readDocStyle } from "../style.js";
import { listLibrary, originalPath, addToLibrary } from "../library/store.js";

function read(file: string) {
  if (!lstatSync(file).isFile()) throw Error("Expected a regular file.");
  return readFileSync(file, "utf8");
}
export function membership(id: string) {
  const file = path.join(sidecarDir(id), "project.json");
  return existsSync(file) ? z.object({ project: z.string(), order: z.int() }).parse(JSON.parse(read(file))) : { project: "", order: 0 };
}
function coverage(id: string) {
  const file = path.join(sidecarDir(id), "coverage.json");
  const raw = existsSync(file) ? read(file) : null;
  return { links: raw === null ? [] : deskSchema.shape.links.parse(JSON.parse(raw)), coverageRev: raw === null ? null : revision(raw) };
}
export function workshop(id: string, input: unknown) {
  if (!docExists(id)) throw Error("Document no longer exists.");
  const action = actionSchema.parse(input);
  const dir = sidecarDir(id);
  const drafts = path.join(dir, "branches");
  if (action.op === "coverage") {
    if (coverage(id).coverageRev !== action.rev) throw Error("Outcome links changed in another tab. Reopen Trace.");
    if (action.links.some((l) => l.owner !== id)) throw Error("Edit links in the manuscript that owns the outcome.");
    mkdirSync(dir, { recursive: true });
    writeFileAtomic(path.join(dir, "coverage.json"), JSON.stringify(action.links));
  }
  if (action.op === "branch") {
    mkdirSync(drafts, { recursive: true });
    const file = path.join(drafts, revision(action.name) + ".json");
    const previous = existsSync(file) ? read(file) : null;
    if ((previous === null ? null : revision(previous)) !== action.rev)
      throw Error("Branch changed elsewhere. Copy your edits before reopening.");
    if (previous !== null && JSON.parse(previous).base !== action.base) throw Error("Branch origin changed.");
    writeFileAtomic(file, JSON.stringify({ name: action.name, base: action.base, text: action.text }));
  }
  if (action.op === "archive") {
    const file = path.join(dir, action.file);
    if (revision(read(file)) !== action.rev) throw Error("Copy changed. Reopen Trace.");
    renameSync(file, file + "." + action.rev + ".archived");
  }
  if (action.op === "join") {
    mkdirSync(dir, { recursive: true });
    writeFileAtomic(path.join(dir, "project.json"), JSON.stringify({ project: action.project, order: action.order }));
  }
  const own = membership(id);
  const group = own.project ? listDocs().filter((d) => d.id !== id && membership(d.id).project === own.project) : [];
  if (action.op === "import") {
    if (!group.some((d) => d.id === action.member)) throw Error("Select a project member.");
    const f = listLibrary(action.member).find((f) => f.id === action.file);
    if (!f) throw Error("File no longer exists.");
    const file = originalPath(action.member, f.id);
    if (!lstatSync(file).isFile()) throw Error("Invalid source file.");
    if (!listLibrary(id).some((local) => local.sha256 === f.sha256)) addToLibrary(id, f.name, readFileSync(file), f.title);
  }
  const members = group
    .map((d) => ({
      ...d,
      ...membership(d.id),
      links: coverage(d.id).links,
      markdown: readDoc(d.id),
      style: readDocStyle(d.id),
      files: listLibrary(d.id),
    }))
    .sort((a, b) => a.order - b.order);
  // Store snapshots with the manuscript that initiated the comparison.
  // The margin and Changes view use the extra text to trace dependencies.
  let comparison = {};
  if (action.op === "inspect" || action.op === "checkpoint") {
    const file = path.join(dir, "course-" + revision(own.project) + ".json");
    let raw = existsSync(file) ? read(file) : null;
    const chapters = [
      { id, order: own.order, markdown: readDoc(id), links: coverage(id).links },
      ...members.map(({ id, order, markdown, links }) => ({ id, order, markdown, links })),
    ].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    const courseVersion = revision(JSON.stringify([own.project, chapters]));
    if (action.op === "checkpoint") {
      if (action.version !== courseVersion || action.base !== (raw === null ? null : revision(raw)))
        throw Error("The course changed. Reopen Changes before saving a checkpoint.");
      mkdirSync(dir, { recursive: true });
      raw = JSON.stringify({ at: Date.now(), chapters });
      writeFileAtomic(file, raw);
    }
    comparison = {
      savedText: readDoc(id),
      courseVersion,
      checkpoint: raw === null ? null : checkpointSchema.parse(JSON.parse(raw)),
      checkpointRev: raw === null ? null : revision(raw),
    };
  }
  const branches = (existsSync(drafts) ? readdirSync(drafts) : [])
    .filter((f) => /^[\w-]{22}\.json$/.test(f))
    .map((f) => {
      const raw = read(path.join(drafts, f));
      return { ...JSON.parse(raw), rev: revision(raw) };
    });
  const conflicts = (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => /^state-conflict-[a-z0-9]{1,32}\.json$/.test(f))
    .map((file) => {
      const raw = read(path.join(dir, file));
      return { file, state: JSON.parse(raw), rev: revision(raw) };
    });
  return deskSchema.parse({ ...comparison, ...own, ...coverage(id), style: readDocStyle(id), members, branches, conflicts });
}
