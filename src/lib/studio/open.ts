// Opening the figure studio from the editor, and putting its result back in the document.
import type { Editor } from "@tiptap/core";
import { parseChart } from "../../../shared/chart/spec";
import { figureLanguage, isFigureLanguage, type FigureLanguage } from "../../../shared/figures";
import type { Basis, FigureVersion } from "../../../shared/studio";
import { crossRefIndex, idOf } from "../../editor/crossrefs";
import { figureHandlers } from "../../editor/figure";
import { flagHandlers } from "../../editor/figureFlags";
import { surroundings } from "../../editor/textmap";
import { app } from "../app";
import { blockPlace, readFigure, track } from "../authoring";
import { getKv, readInfo, withKv, writeInfo } from "../codeinfo";
import { makeLabel } from "../crossref";
import { figureRenderer } from "../figures";
import { createStore, uid } from "../store";
import { basisFromRange, findTables, sectionRange, tableBasis } from "./basis";
import { figureMemory } from "./memory";

export interface StudioSession {
  id: string;
  editor: Editor;
  docId: string;
  /** Follows the figure being changed, or the place a new one goes. */
  place: { at: () => number; stop: () => void };
  existing: boolean;
  versions: FigureVersion[];
  basis: Basis | null;
  original: FigureVersion | null;
  width: string;
  /** The figure's basis has changed to this: bring it up to date on opening. */
  update: Basis | null;
  /** A diagram from chat, to be redrawn on opening. */
  chat?: {
    /** The prose of the reply around it. */
    context: string;
    /** Puts the figure back in the passage it came from, instead of in the document. False when that's gone. */
    putBack?: (version: FigureVersion, width: string) => boolean;
  };
  /** For a new figure: what the opening screen starts with. */
  start: { language: FigureLanguage | null; description: string; from: "selection" | "section" | "table" | "given" | "none"; selection: Basis | null; auto: boolean };
}

export const studio = createStore<{ session: StudioSession | null; suggesting: boolean }>({ session: null, suggesting: false });

const open = (session: Omit<StudioSession, "id" | "docId">) => {
  closeStudio();
  studio.set({ session: { ...session, id: uid(), docId: app.get().docId ?? "" }, suggesting: false });
};
export function closeStudio() {
  studio.get().session?.place.stop();
  studio.set({ session: null });
}

/** Change a figure in the document. */
export function editFigure(editor: Editor, pos: number, update = false) {
  const figure = readFigure(editor, pos);
  const node = editor.state.doc.nodeAt(pos);
  const info = node && readInfo(node.attrs.info, node.attrs.language);
  if (!figure || !info || !isFigureLanguage(figure.language)) {
    // An opening line in a form of its own can't be rewritten: go to the source instead.
    if (node) editor.chain().setTextSelection(pos + 1 + node.content.size).focus().run();
    return;
  }
  const known = figureMemory.at(pos);
  const now: FigureVersion = { language: figure.language, source: figure.source, caption: figure.caption, note: "" };
  const past = known?.record.versions ?? [];
  const last = past.at(-1);
  const same = last && last.language === now.language && last.source.trim() === now.source.trim() && last.caption === now.caption;
  open({
    editor,
    place: track(editor, pos),
    existing: true,
    versions: same ? past : [...past, { ...now, note: past.length ? "Changed in the document" : "", asked: last?.asked }],
    basis: known?.record.basis ?? null,
    original: known?.record.original ?? null,
    width: getKv(info, "width"),
    update: update && known?.state.state === "changed" ? known.state.now : null,
    start: { language: null, description: "", from: "none", selection: null, auto: false },
  });
}

/** Start a new figure from the selection, the table the cursor is in, or the section round it. */
export function newFigure(editor: Editor, wanted: { language?: FigureLanguage; description?: string; range?: { from: number; to: number }; table?: number; auto?: boolean } = {}) {
  const { doc, selection } = editor.state;
  const table = findTables(doc).find((t) => (wanted.table !== undefined ? t.pos === wanted.table : !wanted.range && selection.from > t.pos && selection.to < t.end));
  const range = wanted.range ?? (selection.empty ? null : { from: selection.from, to: selection.to });
  const chosen = range && basisFromRange(doc, range.from, range.to, !!wanted.range);
  const at = table ? table.end : (range?.to ?? selection.to);
  open({
    editor,
    place: track(editor, at),
    existing: false,
    versions: [],
    basis: null,
    original: null,
    width: "",
    update: null,
    start: {
      language: wanted.language ?? null,
      description: wanted.description ?? "",
      from: table ? "table" : wanted.range ? "given" : chosen ? "selection" : wanted.language === "chart" && findTables(doc).length ? "table" : sectionBasis(editor, at) ? "section" : "none",
      selection: table ? tableBasis(table) : chosen,
      auto: !!wanted.auto,
    },
  });
}

/** Redraw a diagram the chat wrote. Without `putBack`, the result goes in at the cursor. */
export function redrawFromChat(editor: Editor, figure: { language: FigureLanguage; source: string; caption: string }, chat: NonNullable<StudioSession["chat"]>) {
  open({
    editor,
    place: track(editor, editor.state.selection.to),
    existing: false,
    versions: [{ ...figure, note: "From chat" }],
    basis: null,
    original: null,
    width: "",
    update: null,
    chat,
    start: { language: null, description: "", from: "none", selection: null, auto: false },
  });
}

export function sectionBasis(editor: Editor, at: number): { basis: Basis; title: string } | null {
  const { doc } = editor.state;
  const { from, to, title } = sectionRange(doc, at);
  const basis = basisFromRange(doc, from, to, true);
  const words = basis?.kind === "text" ? basis.parts.join(" ") : "";
  return basis && words.length > title.length + 20 ? { basis, title } : null;
}

/** The text round the figure's place, for a model to take its terms from. */
export function nearbyText({ editor, place, chat }: StudioSession): string {
  // The cursor may be anywhere, and a small model will redraw another figure that it finds there.
  if (chat) return chat.context.slice(0, 2800);
  const at = Math.min(place.at(), editor.state.doc.content.size);
  const around = surroundings(editor.state.doc, at, at, 2000, 800);
  return [around.before, around.after].filter(Boolean).join("\n\n");
}

/** Never between a table and its caption: that would cut the caption, and its label, off from the table. */
export function pastCaption(editor: Editor, place: { from: number; to: number }) {
  const $at = editor.state.doc.resolve(place.from);
  const { parent } = $at;
  const blank = (i: number) => parent.maybeChild(i)?.type.name === "paragraph" && !parent.child(i).content.size;
  let before = $at.index() - 1;
  while (blank(before)) before--;
  if (parent.maybeChild(before)?.type.name !== "table") return place;
  let after = $at.index();
  while (blank(after)) after++;
  if (parent.maybeChild(after)?.type.name !== "tableCaption") return place;
  const end = $at.posAtIndex(after + 1);
  return { from: end, to: end };
}

/** Put the chosen version in the document. False when its figure is no longer there. */
export function saveFigure(s: StudioSession, version: FigureVersion, width: string, versions: FigureVersion[], basis: Basis | null, original: FigureVersion | null): boolean {
  const { editor } = s;
  const { tr, schema, doc } = editor.state;
  if (editor.isDestroyed || app.get().docId !== s.docId) return false;
  if (s.chat?.putBack) return s.chat.putBack(version, width);
  const source = version.source.trim();
  const old = s.existing ? doc.nodeAt(s.place.at()) : null;
  if (s.existing && (old?.type.name !== "codeBlock" || !figureLanguage([old.attrs.language]))) return false;
  const info = (old && readInfo(old.attrs.info, old.attrs.language)) || { id: "", classes: [], kv: [] };
  const caption = version.caption.replace(/\s+/g, " ").trim();
  const taken = (id: string) => crossRefIndex(editor.state).labels.has(id);
  const id = info.id || (caption && !getKv(info, "caption") ? makeLabel("fig", caption, taken) : "");
  const next = withKv(withKv({ ...info, id, classes: [version.language, ...info.classes.filter((c) => !isFigureLanguage(c))] }, "caption", caption), "width", width);
  const node = schema.nodes.codeBlock.create({ language: version.language, info: writeInfo(next) }, source ? schema.text(source) : null);
  let pos = s.place.at();
  if (old) {
    // Nothing changed: leave the document exactly as it is.
    if (old.attrs.language !== version.language || old.textContent.trim() !== source || writeInfo(info) !== writeInfo(next)) editor.view.dispatch(tr.replaceWith(pos, pos + old.nodeSize, node));
  } else {
    const place = pastCaption(editor, blockPlace(editor, pos));
    pos = place.from;
    editor.view.dispatch(tr.replaceWith(place.from, place.to, node).scrollIntoView());
  }
  if (idOf(editor.state.doc.nodeAt(pos) ?? node) !== undefined) figureMemory.remember(pos, { basis, versions, original });
  editor.view.focus();
  return true;
}

/** What a new figure of each kind starts from, without any AI. */
export const starterOf = (language: FigureLanguage) => figureRenderer(language)!.starter;

/** The columns a chart draws, or none if its source can't be read. */
export const chartOf = (source: string) => {
  try {
    return parseChart(source);
  } catch {
    return null;
  }
};

figureHandlers.edit = (editor, pos) => editFigure(editor, pos);
flagHandlers.update = (editor, pos) => editFigure(editor, pos, true);
flagHandlers.keep = (_editor, pos) => figureMemory.keep(pos);
flagHandlers.chart = (editor, table) => newFigure(editor, { language: "chart", table });
