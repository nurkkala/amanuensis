import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";

export const DOCS_DIR = path.resolve(process.env.AMANUENSIS_DOCS ?? "documents");
mkdirSync(DOCS_DIR, { recursive: true });

export interface DocInfo {
  id: string;
  title: string;
  mode: string;
  updated: number;
  words: number;
}

function fileFor(id: string) {
  if (!/^[\w-]{1,120}$/.test(id)) throw new Error("Invalid document id");
  return path.join(DOCS_DIR, `${id}.md`);
}

function frontMatter(markdown: string): Record<string, unknown> {
  const m = markdown.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return {};
  try {
    return (parseYaml(m[1]) as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
}

export function listDocs(): DocInfo[] {
  return readdirSync(DOCS_DIR)
    .filter((f) => f.endsWith(".md"))
    .map((f) => {
      const id = f.slice(0, -3);
      const full = path.join(DOCS_DIR, f);
      const text = readFileSync(full, "utf8");
      const meta = frontMatter(text);
      const body = text.replace(/^---\n[\s\S]*?\n---\n?/, "");
      return {
        id,
        title: typeof meta.title === "string" && meta.title ? meta.title : id,
        mode: typeof meta.mode === "string" ? meta.mode : "general",
        updated: statSync(full).mtimeMs,
        words: body.split(/\s+/).filter(Boolean).length,
      };
    })
    .sort((a, b) => b.updated - a.updated);
}

export function readDoc(id: string): string {
  return readFileSync(fileFor(id), "utf8");
}

export function writeDoc(id: string, markdown: string) {
  writeFileSync(fileFor(id), markdown);
}

export function createDoc(title: string, mode: string): string {
  const slug = (title || "untitled")
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "untitled";
  let id = slug;
  for (let n = 2; existsSync(fileFor(id)); n++) id = `${slug}-${n}`;
  writeDoc(id, `---\ntitle: ${JSON.stringify(title || "Untitled")}\nmode: ${mode}\n---\n\n`);
  return id;
}

/** Deleting moves the file into documents/.trash rather than destroying it. */
export function trashDoc(id: string) {
  const trash = path.join(DOCS_DIR, ".trash");
  mkdirSync(trash, { recursive: true });
  renameSync(fileFor(id), path.join(trash, `${id}-${Date.now()}.md`));
}
