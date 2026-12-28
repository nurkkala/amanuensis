// The style guide on disk: app-wide in DATA_DIR/style.json, per document in
// .amanuensis/<docId>/style.json beside the documents; and what's been learned.
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { z } from "zod";
import { DocStyleSchema, effectiveGuide, emptyDocStyle, emptyGuide, StyleGuideSchema, type DocStyle, type StyleGuide } from "../shared/checks.js";
import { LearningSchema, type Learning } from "../shared/learning.js";
import { DOCS_DIR } from "./docs.js";
import { DATA_DIR } from "./settings.js";

const APP_FILE = path.join(DATA_DIR, "style.json");
const LEARNING_FILE = path.join(DATA_DIR, "learning.json");

function docFile(id: string) {
  if (!/^[\w-]{1,120}$/.test(id)) throw new Error("Invalid document id");
  return path.join(DOCS_DIR, ".amanuensis", id, "style.json");
}

function read<T>(file: string, schema: z.ZodType<T>, empty: () => T): T {
  if (!existsSync(file)) return empty();
  try {
    return schema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    // Keep a file we can't read rather than overwrite it at the next save.
    try {
      renameSync(file, `${file}.unreadable`);
    } catch {
      /* leave it */
    }
    console.error(`[amanuensis] Couldn't read ${path.basename(file)}; it was set aside as ${path.basename(file)}.unreadable`);
    return empty();
  }
}

function write(file: string, data: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2));
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

export const readAppStyle = () => read<StyleGuide>(APP_FILE, StyleGuideSchema, emptyGuide);
export const readDocStyle = (id: string) => read<DocStyle>(docFile(id), DocStyleSchema, emptyDocStyle);
export const readLearning = () => read<Learning>(LEARNING_FILE, LearningSchema, () => ({ habits: [] }));

export function writeAppStyle(value: unknown): StyleGuide {
  const g = StyleGuideSchema.parse(value);
  write(APP_FILE, g);
  return g;
}

export function writeDocStyle(id: string, value: unknown): DocStyle {
  const file = docFile(id);
  const g = DocStyleSchema.parse(value);
  write(file, g);
  return g;
}

export function writeLearning(l: Learning): Learning {
  write(LEARNING_FILE, l);
  return l;
}

/** The guide for a document (or the app-wide one when no document is named). */
export function guideFor(docId: unknown): StyleGuide {
  const app = readAppStyle();
  return typeof docId === "string" && docId ? effectiveGuide(app, readDocStyle(docId)) : app;
}
