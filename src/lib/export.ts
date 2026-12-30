import { figureLanguage } from "../../shared/figures";
import { diagramKey, type ExportInfo, type ExportOptions, type ExportResult, type LibraryItem } from "../../shared/export";
import { saveNow, settleRaw } from "./saving";
import { app, editorRef } from "./app";
import { setNumberSections } from "../editor/crossrefs";

async function call<T>(method: string, url: string, body?: BodyInit, type = "application/json"): Promise<T> {
  const res = await fetch(url, { method, headers: body === undefined ? undefined : { "content-type": type }, body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status} ${res.statusText}`);
  return data as T;
}

export const exportApi = {
  info: (docId: string) => call<ExportInfo>("GET", `/api/export/${docId}`),
  add: (kind: "styles" | "templates", file: File) => call<LibraryItem>("POST", `/api/export/library/${kind}?name=${encodeURIComponent(file.name)}`, file, "application/octet-stream"),
  remove: (kind: "styles" | "templates", id: string) => call<{ ok: boolean }>("DELETE", `/api/export/library/${kind}/${id}`),
};

/** Turns the source of a figure (a ```mermaid block, say) into SVG, so that exports show the drawing. Set in lib/authoring.ts. */
export const diagramRenderer: { current: ((source: string, language: string) => Promise<string>) | null } = { current: null };

async function drawDiagrams(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const draw = diagramRenderer.current;
  if (!draw) return out;
  const sources: [source: string, language: string][] = [];
  editorRef.current?.state.doc.descendants((n) => {
    const language = n.type.name === "codeBlock" ? figureLanguage([String(n.attrs.language ?? "")]) : null;
    if (language) sources.push([n.textContent, language]);
  });
  for (const [source, language] of sources) {
    try {
      out[await diagramKey(source, language)] = await draw(source, language);
    } catch {
      /* a diagram that can't be drawn stays as code */
    }
  }
  return out;
}

/** Exports work from the saved file, so save any edits first. */
export async function saveBeforeExport() {
  settleRaw(); // figures are drawn from the editor
  if (app.get().saveState === "saved") return;
  await saveNow();
  if (app.get().saveState === "error") throw new Error("Your latest edits couldn't be saved, so nothing was exported.");
}

async function make(docId: string, options: ExportOptions, remember: boolean | "look"): Promise<ExportResult> {
  await saveBeforeExport();
  const diagrams = options.format === "markdown" || options.format === "text" ? {} : await drawDiagrams();
  return call<ExportResult>("POST", `/api/export/${docId}`, JSON.stringify({ options, remember, diagrams }));
}

/** The document as the web page an export would make, to look at rather than to keep. */
export async function previewDocument(docId: string, options: ExportOptions, remember: boolean): Promise<{ html: string; warnings: ExportResult["warnings"] }> {
  const { file, warnings } = await make(docId, { ...options, format: "html" }, remember && "look");
  const res = await fetch(`/api/export/files/${file}`);
  if (!res.ok) throw new Error("The preview couldn't be fetched. Try again.");
  return { html: await res.text(), warnings };
}

export async function exportDocument(docId: string, options: ExportOptions, remember = true): Promise<ExportResult> {
  const result = await make(docId, options, remember);
  downloadExport(result);
  if (remember && editorRef.current && app.get().docId === docId) setNumberSections(editorRef.current, options.numbered);
  return result;
}

export function downloadExport(result: ExportResult) {
  const a = document.createElement("a");
  a.href = `/api/export/files/${result.file}`;
  a.download = result.name;
  a.click();
}
