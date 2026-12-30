// Remembers what each figure was drawn from, its earlier versions and the source behind a converted
// SVG. Kept as figures.json beside the document, so that nothing is added to the document itself.
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { parseChart, type ChartSpec } from "../../../shared/chart/spec";
import { isFigureLanguage } from "../../../shared/figures";
import type { Basis, FigureRecord, FigureVersion } from "../../../shared/studio";
import { setFlags, type FigureFlag } from "../../editor/figureFlags";
import { app,documentSignal } from "../app";
import { readInfo } from "../codeinfo";
import { hash, uid } from "../store";
import { basisName, checkBasis, type Freshness } from "./basis";

const MAX_VERSIONS = 20;
const MAX_SIZE = 400_000;

interface Live {
  record: FigureRecord;
  /** Where the figure is now; null while it isn't in the document (cut, or deleted). */
  pos: number | null;
}

export const fingerprint = (language: string, source: string) => hash(`${language}\n${source.trim()}`);

interface Placed {
  pos: number;
  label: string;
  hash: string;
  node: PMNode;
}
function figuresIn(doc: PMNode): Placed[] {
  const out: Placed[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "codeBlock" && isFigureLanguage(node.attrs.language)) out.push({ pos, node, label: readInfo(node.attrs.info, node.attrs.language)?.id ?? "", hash: fingerprint(node.attrs.language, node.textContent) });
    return !node.isTextblock;
  });
  return out;
}

/** Pair records with figures: those already followed, then by label, then by what they hold. */
export function placeRecords(live: Live[], doc: PMNode): { live: Live[]; changed: boolean } {
  const figures = new Map(figuresIn(doc).map((f) => [f.pos, f]));
  const out = live.map((l) => ({ ...l }));
  const take = (l: Live, f: Placed | undefined) => {
    l.pos = f ? f.pos : null;
    if (f) figures.delete(f.pos);
  };
  for (const l of out) take(l, l.pos === null ? undefined : figures.get(l.pos));
  for (const by of ["label", "hash"] as const) for (const l of out) if (l.pos === null && l.record[by]) take(l, [...figures.values()].find((f) => f[by] === l.record[by]));
  let changed = false;
  for (const l of out) {
    const f = l.pos === null ? null : figuresIn(doc).find((x) => x.pos === l.pos)!;
    if (!f || (f.label === l.record.label && f.hash === l.record.hash)) continue;
    changed = true;
    l.record = { ...l.record, label: f.label, hash: f.hash };
  }
  return { live: out, changed };
}

/** Keep the newest, within a size that's reasonable to store. */
export function trimVersions(versions: FigureVersion[]): FigureVersion[] {
  let out = versions.slice(-MAX_VERSIONS);
  while (out.length > 1 && JSON.stringify(out).length > MAX_SIZE) out = out.slice(1);
  return out;
}

const specOf = (node: PMNode): ChartSpec | null => {
  if (node.attrs.language !== "chart") return null;
  try {
    return parseChart(node.textContent).spec;
  } catch {
    return null;
  }
};

/** Follows the figures of the open document. */
class FigureMemory {
  private editor: Editor | null = null;
  private docId = "";
  private live: Live[] = [];
  private states = new Map<string, Freshness>();
  private checkTimer: ReturnType<typeof setTimeout> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  async load(editor: Editor, docId: string) {
    this.close();
    const signal=documentSignal();
    let figures: FigureRecord[] = [];
    try {
      const res = await fetch(`/api/studio/figures/${encodeURIComponent(docId)}`,{signal});
      if (res.ok) figures = ((await res.json()) as { figures: FigureRecord[] }).figures;
    } catch {
      return; // a document opens without them; and what's stored isn't overwritten
    }
    if (signal.aborted||editor.isDestroyed || app.get().docId !== docId) return;
    signal.addEventListener("abort",()=>this.close(),{once:true});
    this.editor = editor;
    this.docId = docId;
    this.live = placeRecords(figures.map((record) => ({ record, pos: null })), editor.state.doc).live;
    editor.on("transaction", this.follow);
    this.check();
  }

  /** Let go of the document, saving anything not saved yet. */
  close() {
    this.flush();
    clearTimeout(this.checkTimer);
    this.editor?.off("transaction", this.follow);
    this.editor = null;
    this.docId = "";
    this.live = [];
    this.states.clear();
  }

  private follow = ({ transaction: tr }: { transaction: Transaction }) => {
    if (!tr.docChanged) return;
    for (const l of this.live) {
      if (l.pos === null) continue;
      const at = tr.mapping.mapResult(l.pos, 1);
      l.pos = at.deletedAfter ? null : at.pos;
    }
    clearTimeout(this.checkTimer);
    this.checkTimer = setTimeout(() => this.check(), 700);
  };

  /** Find every figure again, and see which have fallen behind. */
  check() {
    const { editor } = this;
    if (!editor || editor.isDestroyed || app.get().docId !== this.docId) return;
    clearTimeout(this.checkTimer);
    const { doc } = editor.state;
    const { live, changed } = placeRecords(this.live, doc);
    this.live = live;
    if (changed) this.save();
    this.states.clear();
    const flags: FigureFlag[] = [];
    for (const { record, pos } of live) {
      if (pos === null || !record.basis) continue;
      const state = checkBasis(doc, record.basis, specOf(doc.nodeAt(pos)!));
      this.states.set(record.id, state);
      if (state.state !== "fresh") flags.push({ pos, from: basisName(record.basis), gone: state.state === "gone" });
    }
    setFlags(editor, flags);
  }

  relationships() {
    if (!this.editor || app.get().docId !== this.docId) return [];
    return this.live.flatMap(({ pos, record }) => pos === null || !record.basis ? [] :
      [{ pos, basis: record.basis, state: this.states.get(record.id)?.state ?? "fresh" }]);
  }

  at(pos: number): { record: FigureRecord; state: Freshness } | null {
    this.check();
    const l = this.live.find((x) => x.pos === pos);
    return l ? { record: l.record, state: this.states.get(l.record.id) ?? { state: "fresh" } } : null;
  }

  /** Record what a figure was drawn from, and its versions. */
  remember(pos: number, facts: { basis: Basis | null; original: FigureVersion | null; versions: FigureVersion[] }) {
    if (!this.editor) return;
    const node = this.editor.state.doc.nodeAt(pos);
    if (!node) return;
    const known = this.live.find((l) => l.pos === pos);
    const record: FigureRecord = {
      id: known?.record.id ?? uid(),
      label: readInfo(node.attrs.info, node.attrs.language)?.id ?? "",
      hash: fingerprint(node.attrs.language, node.textContent),
      at: Date.now(),
      ...facts,
      versions: trimVersions(facts.versions),
    };
    this.live = [...this.live.filter((l) => l !== known), { record, pos }];
    this.save();
    this.check();
  }

  /** The author says the figure is still right: compare with the text as it is now from here on. */
  keep(pos: number) {
    const l = this.live.find((x) => x.pos === pos);
    const state = l && this.states.get(l.record.id);
    if (!l || !state) return;
    l.record = { ...l.record, basis: state.state === "changed" ? state.now : null, at: Date.now() };
    this.save();
    this.check();
  }

  private save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 600);
  }

  flush() {
    if (this.saveTimer === undefined) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = undefined;
    if (!this.docId) return;
    // Figures no longer in the document are kept for a while, in case they're pasted or undone back.
    const gone = this.live.filter((l) => l.pos === null).sort((a, b) => b.record.at - a.record.at).slice(0, 40);
    const figures = [...this.live.filter((l) => l.pos !== null), ...gone].map((l) => l.record);
    const body = JSON.stringify({ figures });
    void fetch(`/api/studio/figures/${encodeURIComponent(this.docId)}`, { method: "PUT", headers: { "content-type": "application/json" }, body, keepalive: body.length < 60_000 }).catch(() => {});
  }
}

export const figureMemory = new FigureMemory();
if (typeof window !== "undefined") window.addEventListener("pagehide", () => figureMemory.flush());
