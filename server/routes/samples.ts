import { readFileSync } from "node:fs";
import { Router } from "express";
import { strToU8, zipSync, type Zippable } from "fflate";
import { chapterFromMarkdown, extract, linkFor } from "../../src/lib/coverage.js";
import { edition } from "../../src/lib/production.js";
import { levelsBelow } from "../../shared/curriculum.js";
import { nameHeadings } from "../export/pipeline.js";
import { createMarkdownDoc } from "../docs.js";
import { json } from "../http-helpers.js";
import { workshop } from "./workshop.js";

const root = new URL("../../examples/relational-design/", import.meta.url);
const source = () => readFileSync(new URL("course.md", root), "utf8");
export const samples = Router();

samples.post(
  "/samples/gallery",
  json(async () => {
    const original = source();
    const title = "Relational Database Design";
    const id = createMarkdownDoc(title, (id) => {
      const copy = id.match(/-(\d+)$/);
      return copy ? original.replace("title: " + title, `title: ${title} (${copy[1]})`) : original;
    });
    // Each lesson in this sample has one outcome. Rebuild links using the new document ID.
    const { outcomes, evidence } = extract(chapterFromMarkdown({ id, order: 0, markdown: original }));
    const links = outcomes.flatMap((o) =>
      evidence.flatMap((e) =>
        o.lessonId && o.lessonId === e.lessonId && e.stage && !e.sectionId?.endsWith("-guide") ? [linkFor(o, e, e.stage)] : [],
      ),
    );
    workshop(id, { op: "coverage", rev: null, links });
    const desk = workshop(id, { op: "inspect" });
    workshop(id, { op: "checkpoint", version: desk.courseVersion, base: null });
    return { id };
  }),
);

samples.get("/samples/gallery/kit", (_req, res) => {
  // Explicit student file list. Never package a working manuscript or instructor scripts.
  const files: Zippable = {};
  for (const name of ["gallery.sql", "gallery.sqlite", "workbook.sql", "tour.sql", "tour.txt"]) {
    files[name] = readFileSync(new URL(name, root));
  }
  const student = nameHeadings(edition(source(), "Student"), levelsBelow("course"))
    .replace(/^(#+ .+?) \{#[^{}]+\}$/gm, "$1")
    .replace(/ \[@[\w-]+\]/g, "")
    .replace(/^```\{\.mermaid .*\}$/gm, "```mermaid");
  files["course.md"] = strToU8("# Relational Database Design\n\n" + student);
  res.attachment("night-window.zip").send(Buffer.from(zipSync(files)));
});
