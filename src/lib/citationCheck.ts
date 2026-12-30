// "Check citations": every sentence that cites a source, against that source.
import type { CitationResult } from "../../shared/scholarship";
import { app, bumpActivity, documentSignal, docContext, editorRef, toast, type ResearchItem } from "./app";
import { citationPlaces, usage } from "./citations";
import { referenceToCsl } from "./reference";
import { noteNotice } from "./references";
import { scholarApi } from "./scholarApi";
import { hash, uid } from "./store";

export interface CitationRow {
  id: string;
  key: string;
  statement: string;
  paragraph: string;
  others: number;
  status: "queued" | "running" | "done" | "error" | "stopped";
  result?: CitationResult;
  referenceHash?: string;
  error?: string;
}

export interface CitationRun {
  rows: CitationRow[];
  /** Keys cited in the text that have no reference. */
  missing: string[];
}

const running = new Map<string, AbortController>();

const patchItem = (id: string, fn: (r: ResearchItem) => ResearchItem) => app.set((s) => ({ research: s.research.map((r) => (r.id === id ? fn(r) : r)) }));
const patchRow = (itemId: string, rowId: string, patch: Partial<CitationRow>) =>
  patchItem(itemId, (r) => ({ ...r, citations: r.citations && { ...r.citations, rows: r.citations.rows.map((x) => (x.id === rowId ? { ...x, ...patch } : x)) } }));

/** Check every citation in the document, or only those of one reference. */
export async function checkCitations(onlyKey?: string) {
  const editor = editorRef.current;
  if (!editor) return;
  const refs = app.get().meta.references;
  const seen = new Set<string>();
  const rows: CitationRow[] = [];
  const places = citationPlaces(editor.state.doc);
  for (const p of places) {
    // A sentence may cite several sources in separate brackets.
    const inSentence = new Set(places.filter((x) => x.statement === p.statement).flatMap((x) => x.keys));
    for (const key of p.keys) {
      const id = `${key}\n${p.statement}`;
      if ((onlyKey && key !== onlyKey) || seen.has(id) || !p.statement || !refs.some((r) => r.id === key)) continue;
      seen.add(id);
      rows.push({ id: uid(), key, statement: p.statement, paragraph: p.paragraph, others: inSentence.size - 1, status: "queued" });
    }
  }
  const { missing } = usage(editor, refs.map((r) => r.id));
  if (!rows.length) return toast(missing.length ? "The citations in this document have no references to check against." : "There are no citations to check yet.");
  const item: ResearchItem = { id: uid(), kind: "citations", title: "Citation check", passage: "", anchor: null, status: "running", citations: { rows, missing: onlyKey ? [] : missing } };
  app.set((s) => ({ research: [item, ...s.research], tab: "research" }));
  await run(item.id, rows);
}

export async function retryRow(itemId: string, row: CitationRow) {
  await run(itemId, [row]);
}

export const stopCheck = (itemId: string) => running.get(itemId)?.abort();

async function run(itemId: string, rows: CitationRow[]) {
  const ctl = new AbortController();
  const signal = AbortSignal.any([documentSignal(), ctl.signal]);
  running.get(itemId)?.abort();
  running.set(itemId, ctl);
  const { docId } = app.get();
  const queue = [...rows];
  patchItem(itemId, (r) => ({ ...r, status: "running" }));
  bumpActivity("researching", 1);
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) {
      if (signal.aborted || app.get().docId !== docId) return;
      const ref = app.get().meta.references.find((r) => r.id === row!.key);
      if (!ref) {
        patchRow(itemId, row.id, { status: "error", error: "This reference has been removed." });
        continue;
      }
      patchRow(itemId, row.id, { status: "running", error: undefined });
      try {
        const result = await scholarApi.check({ context: docContext(), docId: docId ?? "", statement: row.statement, paragraph: row.paragraph, reference: referenceToCsl(ref), others: row.others }, signal);
        if (signal.aborted || app.get().docId !== docId) return;
        patchRow(itemId, row.id, { status: "done", result, referenceHash: hash(JSON.stringify(referenceToCsl(ref))) });
        noteNotice(row.key, result.notice);
      } catch (err) {
        patchRow(itemId, row.id, signal.aborted ? { status: "stopped" } : { status: "error", error: (err as Error).message });
      }
    }
  };
  try {
    await Promise.all([worker(), worker()]);
  } finally {
    bumpActivity("researching", -1);
    if (running.get(itemId) === ctl) running.delete(itemId);
    patchItem(itemId, (r) => ({ ...r, status: "done", citations: r.citations && { ...r.citations, rows: r.citations.rows.map((x) => (x.status === "queued" ? { ...x, status: "stopped" } : x)) } }));
  }
}
