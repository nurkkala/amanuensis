// Connects figures, captions, labels and references in the editor to the app: storing pictures,
// dialogs, and Amanuensis's help.
import type { Editor } from "@tiptap/core";
import type { CaptionKind, CaptionRequest } from "../../shared/authoring";
import { figureLanguage } from "../../shared/figures";
import { crossRefIndex, idOf, labelHandlers, setLabel, setNumberSections, suggestLabel } from "../editor/crossrefs";
import { captionCode, captionImage, figureHandlers } from "../editor/figure";
import { imageHandlers } from "../editor/imagePaste";
import { surroundings } from "../editor/textmap";
import { promptText } from "../components/common";
import { selectionMarkdown } from "./amanuensis";
import { app, bumpActivity, docContext, reportError, toast } from "./app";
import { figureFence, getKv, readInfo, withKv } from "./codeinfo";
import { cleanLabel, KIND_NAME, kindOf, makeLabel, type Target } from "./crossref";
import { diagramRenderer, exportApi } from "./export";
import { drawFigure, figureRenderer, figureTheme } from "./figures";
import { draftFigure } from "./figureDraft";
import { copyImage, ownerOf, uploadImage } from "./images";
import { formatAttrs, parseAttrs } from "./pandoc";
import { uid } from "./store";

// Exports go on white paper, whatever the editor looks like.
diagramRenderer.current = async (source, language) => (await drawFigure(language, source, "light")).svg;

const followTheme = () => app.get().theme !== figureTheme.get().theme && figureTheme.set({ theme: app.get().theme });
followTheme();
app.subscribe(followTheme);

/** Follow a position through the edits made while something is awaited. */
function track(editor: Editor, start: number) {
  let pos = start;
  const follow = ({ transaction }: { transaction: { mapping: { map: (p: number) => number } } }) => {
    pos = transaction.mapping.map(pos);
  };
  editor.on("transaction", follow);
  return { at: () => Math.min(pos, editor.state.doc.content.size), stop: () => editor.off("transaction", follow) };
}

// ------------------------------------------------------------------ pictures

/** Where a block can go: beside the paragraph a position is in, or in place of an empty one. */
function blockPlace(editor: Editor, pos: number): { from: number; to: number } {
  const $pos = editor.state.doc.resolve(pos);
  let depth = $pos.depth;
  while (depth > 0 && !$pos.node(depth).isTextblock) depth--;
  if (!depth) return { from: pos, to: pos };
  // A table's cells hold only text, so a picture goes after the table.
  for (let d = depth; d > 0; d--) if ($pos.node(d).type.name === "table") return { from: $pos.after(d), to: $pos.after(d) };
  if (!$pos.node(depth).content.size && $pos.node(depth).type.name === "paragraph" && $pos.node(depth - 1).childCount > 0 && !/Item$/.test($pos.node(depth - 1).type.name)) return { from: $pos.before(depth), to: $pos.after(depth) };
  return { from: $pos.after(depth), to: $pos.after(depth) };
}

export function insertPicture(editor: Editor, src: string, pos = editor.state.selection.to) {
  editor.chain().insertContentAt(blockPlace(editor, pos), { type: "image", attrs: { src } }).run();
}

export async function addPictures(editor: Editor, files: File[], pos: number) {
  const { docId } = app.get();
  if (!docId) return;
  const place = track(editor, pos);
  try {
    for (const file of files) {
      // Screenshots and copied pictures all arrive as “image.png”.
      const src = await uploadImage(docId, file, file.name === "image.png" ? "picture.png" : file.name);
      if (app.get().docId !== docId || editor.isDestroyed) return;
      insertPicture(editor, src, place.at());
    }
  } catch (err) {
    toast((err as Error).message);
  } finally {
    place.stop();
  }
}
imageHandlers.add = (editor, files, pos) => void addPictures(editor, files, pos);

/** A figure copied from another document brings its picture: store it with this one too. */
async function adoptPictures(editor: Editor) {
  const { docId } = app.get();
  if (!docId) return;
  const foreign = new Set<string>();
  editor.state.doc.descendants((n) => {
    const owner = n.type.name === "image" || n.type.name === "inlineImage" ? ownerOf(n.attrs.src) : null;
    if (owner && owner !== docId) foreign.add(n.attrs.src);
  });
  for (const from of foreign) {
    try {
      const to = await copyImage(docId, from);
      if (app.get().docId !== docId || editor.isDestroyed) return;
      const { tr } = editor.state;
      tr.doc.descendants((n, pos) => {
        if (n.attrs.src === from) tr.setNodeAttribute(pos, "src", to);
      });
      editor.view.dispatch(tr);
    } catch {
      /* the figure itself says its picture can't be shown */
    }
  }
}
imageHandlers.pasted = (editor) => void adoptPictures(editor);

// ------------------------------------------------------------------ labels

labelHandlers.edit = async (editor, pos) => {
  const before = crossRefIndex(editor.state);
  const target = before.targets.find((t) => t.pos === pos);
  const node = editor.state.doc.nodeAt(pos);
  if (!target || !node) return;
  const place = track(editor, pos);
  try {
    const old = idOf(node);
    const typed = await promptText(old ? "Change label" : "Add a label", {
      label: old ? "References to it change too." : `Refer to it in the text as [@${target.kind}:…].`,
      initial: old || suggestLabel(before, target),
    });
    if (typed === null) return;
    const id = cleanLabel(target.kind, typed);
    if (!id) return toast("A label needs at least one letter or number.");
    const index = crossRefIndex(editor.state);
    const at = place.at();
    if (index.labels.has(id) && index.labels.get(id)!.pos !== at) return toast(`${id} is already the label of ${KIND_NAME[target.kind][0].toLowerCase()} ${index.labels.get(id)!.number ?? "elsewhere"}.`);
    const { tr } = editor.state;
    setLabel(tr, index, at, id);
    if (tr.docChanged) editor.view.dispatch(tr);
  } finally {
    place.stop();
  }
};

/** An equation's new LaTeX and label, in one step. An empty label means no number. */
export function updateEquation(editor: Editor, pos: number, latex: string, label: string) {
  const { tr } = editor.state;
  const node = tr.doc.nodeAt(pos);
  if (node?.type.name !== "blockMath") return;
  const id = label.trim() ? cleanLabel("eq", label) : "";
  if (id !== null && kindOf(idOf(node) || "eq:x") === "eq" && id !== idOf(node)) setLabel(tr, crossRefIndex(editor.state), pos, id);
  tr.setNodeAttribute(pos, "latex", latex);
  editor.view.dispatch(tr);
}

/** Sections are referred to by number when this document's exports number them. */
export async function loadNumbering(editor: Editor, docId: string) {
  const info = await exportApi.info(docId).catch(() => null);
  if (info && app.get().docId === docId && !editor.isDestroyed) setNumberSections(editor, info.options.numbered);
}

// ------------------------------------------------------------------ captions and alt text

const KIND_OF_CAPTION: Record<Target["kind"], CaptionKind> = { fig: "figure", tbl: "table", lst: "listing", eq: "figure", sec: "figure" };

/** The paragraphs around a figure, and those that refer to it. The picture itself is never sent. */
function captionContext(editor: Editor, target: Target): Pick<CaptionRequest, "kind" | "content" | "nearby" | "name" | "current"> {
  const { doc } = editor.state;
  const node = doc.nodeAt(target.pos)!;
  const around = surroundings(doc, target.pos, target.pos + node.nodeSize, 1500, 1500);
  const mentions: string[] = [];
  if (target.id)
    doc.descendants((n) => {
      if (!n.isTextblock) return true;
      let refers = false;
      n.forEach((c) => (refers ||= c.type.name === "citation" && (c.attrs.key === target.id || String(c.attrs.source ?? "").includes(`@${target.id}`))));
      if (refers) mentions.push(n.textContent);
      return false;
    });
  let content = "";
  let current = target.number === null ? "" : target.title;
  if (node.type.name === "codeBlock") content = node.textContent;
  if (target.kind === "tbl") {
    const table = node.type.name === "tableCaption" ? [doc.resolve(target.pos).nodeBefore, doc.nodeAt(target.pos + node.nodeSize)].find((n) => n?.type.name === "table") : node;
    content = table ? (editor.markdown?.serialize({ type: "doc", content: [table.toJSON()] }) ?? "") : "";
    current = node.type.name === "tableCaption" ? node.textContent : "";
  }
  const drawn = node.type.name === "codeBlock" && figureLanguage([node.attrs.language]);
  return {
    kind: drawn ? "diagram" : KIND_OF_CAPTION[target.kind],
    content,
    current,
    nearby: [around.before, ...mentions, around.after].filter(Boolean).join("\n\n"),
    name: node.type.name === "image" && !String(node.attrs.src).startsWith("data:") ? (String(node.attrs.src).split(/[?#]/)[0].split("/").pop() ?? "") : "",
  };
}

async function suggestText(request: Omit<CaptionRequest, "want">, want: CaptionRequest["want"]): Promise<string> {
  bumpActivity("reviewing", 1);
  try {
    const res = await fetch("/api/authoring/caption", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ context: docContext(), ...request, want }) });
    const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
    if (!res.ok) throw new Error(data.error ?? `${res.status} ${res.statusText}`);
    return data.text ?? "";
  } finally {
    bumpActivity("reviewing", -1);
  }
}

function writeCaption(editor: Editor, pos: number, text: string) {
  const { tr, schema } = editor.state;
  const node = tr.doc.nodeAt(pos);
  if (node?.type.name === "image") tr.setNodeMarkup(pos, undefined, captionImage(editor, node, text));
  else if (node?.type.name === "codeBlock") tr.setNodeMarkup(pos, undefined, captionCode(editor, node, text) ?? node.attrs);
  else if (node?.type.name === "tableCaption") {
    tr.replaceWith(pos + 1, pos + 1 + node.content.size, schema.text(text));
    if (!idOf(node)) {
      const id = makeLabel("tbl", text, (l) => crossRefIndex(editor.state).labels.has(l));
      tr.setNodeAttribute(pos, "pandocAttrs", formatAttrs({ ...parseAttrs(node.attrs.pandocAttrs), id }));
    }
  } else return;
  editor.view.dispatch(tr);
}

figureHandlers.suggestCaption = async (editor, pos) => {
  const target = crossRefIndex(editor.state).targets.find((t) => t.pos === pos);
  if (!target) return;
  const place = track(editor, pos);
  toast("Writing a caption…");
  try {
    const context = captionContext(editor, target);
    const text = await suggestText(context, "caption");
    const answer = await promptText("Caption", { initial: text, multiline: true, label: "Suggested from the surrounding text. Change it as you like." });
    if (answer) writeCaption(editor, place.at(), answer.replace(/\s*\n\s*/g, " "));
  } catch (err) {
    reportError(err);
    toast((err as Error).message);
  } finally {
    place.stop();
  }
};

/** Store alt text in Pandoc's `alt=` attribute, beside the visible caption. */
export function setAltText(editor: Editor, pos: number, alt: string) {
  const node = editor.state.doc.nodeAt(pos);
  if (node?.type.name === "image") editor.view.dispatch(editor.state.tr.setNodeAttribute(pos, "pandocAttrs", formatAttrs(withKv(parseAttrs(node.attrs.pandocAttrs), "alt", alt.replace(/\s+/g, " ").trim()))));
}
export function altRequest(editor: Editor, pos: number): { current: string; suggest: () => Promise<string> } {
  const target = crossRefIndex(editor.state).targets.find((t) => t.pos === pos)!;
  const current = getKv(parseAttrs(editor.state.doc.nodeAt(pos)?.attrs.pandocAttrs), "alt");
  return { current, suggest: () => suggestText({ ...captionContext(editor, target), current }, "alt") };
}

// ------------------------------------------------------------------ figures from source

export function insertDiagram(editor: Editor, language: "mermaid" = "mermaid") {
  const text = figureRenderer(language)!.starter;
  const place = blockPlace(editor, editor.state.selection.to);
  editor
    .chain()
    .insertContentAt(place, { type: "codeBlock", attrs: { language }, content: [{ type: "text", text }] })
    .setTextSelection(place.from + 1 + text.length)
    .focus()
    .run();
}

let drawing: AbortController | null = null;

/** Draw the selection, or what the author describes, and offer the result. */
export async function drawDiagram(editor: Editor, description = "", range?: { from: number; to: number }) {
  const { from, to } = range ?? editor.state.selection;
  const selection = from === to ? "" : selectionMarkdown(editor, from, to);
  if (!selection && !description) {
    const typed = await promptText("Draw a diagram", {
      multiline: true,
      placeholder: "What should it show? e.g. how a request travels from the browser to the database",
      chips: ["The process this section describes, step by step", "How the parts described here fit together", "The states and what moves between them"],
    });
    if (!typed) return;
    description = typed;
  }
  drawing?.abort();
  const ctl = (drawing = new AbortController());
  const id = uid();
  const mine = () => app.get().proposal?.id === id;
  const coords = editor.view.coordsAtPos(Math.min(to, editor.state.doc.content.size));
  app.set({
    proposal: { id, label: "Draw a diagram", instruction: description, text: "", status: "streaming", from, to, replace: false, top: coords.bottom + window.scrollY + 8, left: coords.left, again: () => void drawDiagram(editor, description, { from, to }) },
  });
  // Closing the card, or starting something else, stops the work.
  const unsubscribe = app.subscribe(() => {
    if (!mine()) ctl.abort();
  });
  const update = (patch: object) => {
    const p = app.get().proposal;
    if (p?.id === id) app.set({ proposal: { ...p, ...patch } });
  };
  try {
    const around = surroundings(editor.state.doc, from, to, 2000, 800);
    const { language, source, caption } = await draftFigure({ description, selection, nearby: [around.before, around.after].filter(Boolean).join("\n\n") }, ctl.signal);
    const label = caption ? makeLabel("fig", caption, (l) => crossRefIndex(editor.state).labels.has(l)) : "";
    update({ status: "done", text: figureFence(language, source, caption, label) });
  } catch (err) {
    if (!ctl.signal.aborted) update({ status: "error", error: (err as Error).message });
  } finally {
    unsubscribe();
  }
}

/** The caption and source of a figure block, for whoever wants to edit it. */
export function readFigure(editor: Editor, pos: number): { language: string; source: string; caption: string } | null {
  const node = editor.state.doc.nodeAt(pos);
  const info = node?.type.name === "codeBlock" ? readInfo(node.attrs.info, node.attrs.language) : null;
  return node && info ? { language: node.attrs.language, source: node.textContent, caption: getKv(info, "caption") } : null;
}
