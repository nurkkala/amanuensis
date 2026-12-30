// The Checks tab's state: instant findings (recomputed as the text changes), AI findings
// (kept as quotes and found again in the current text), the style guide, and what's
// been learned from accepted and dismissed suggestions.
import type { Editor } from "@tiptap/core";
import { closeHistory, redoDepth, undoDepth } from "@tiptap/pm/history";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { counted } from "../../shared/counts";
import { effectiveGuide, emptyDocStyle, emptyGuide, type AiCheckEvent, type AiCheckResult, type AiFinding, type CheckFinding, type DocStyle, type Fix, type LearnedStyle, type Place, type StyleGuide } from "../../shared/checks";
import { isQuiet, type Learning, type Outcome, type RuleOffer } from "../../shared/learning";
import type { Suggestion } from "../../shared/schemas";
import { watcher } from "./amanuensis";
import { stream } from "./api";
import { app, docContext, editorRef, reportError, toast } from "./app";
import { aiSections, arrange, buildModel, instantChecks, locateQuote, type DocModel } from "./checks";
import { repeats } from "./checks/repeats";
import { slashActions } from "../editor/slash";
import { createStore, hash, uid } from "./store";

interface StoredAi extends AiFinding {
  /** Titles of the sections the quotes came from. */
  sections: string[];
}

export const checkStore = createStore<{
  /** Everything to show, ignored findings left out. */
  findings: CheckFinding[];
  /** AI findings whose text has changed since; they come back if the change is undone. */
  changed: number;
  running: string;
  error: string;
  last: Omit<AiCheckResult, "findings"> | null;
  /** The document has been checked, so findings stay current and are counted on the tab. */
  active: boolean;
  app: StyleGuide;
  doc: DocStyle;
  offer: RuleOffer | null;
  /** Passages that are in the document more than once. Looked for even when nothing else is. */
  repeated: number;
}>({ findings: [], changed: 0, running: "", error: "", last: null, active: false, app: emptyGuide(), doc: emptyDocStyle(), offer: null, repeated: 0 });

let ai: StoredAi[] = [];
let once = new Set<string>();
let model: DocModel | null = null;
let modelDoc: PMNode | null = null;
let ctl: AbortController | null = null;

async function call<T>(method: string, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { method, signal, headers: body === undefined ? undefined : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status} ${res.statusText}`);
  return data as T;
}

export const guide = () => effectiveGuide(checkStore.get().app, checkStore.get().doc);

// ------------------------------------------------------------------ keeping up with the text

const AI_GROUP = { contradiction: "contradiction", promise: "argument", conclusion: "argument", terms: "terms" } as const;
const AI_TITLE = { contradiction: "These two places disagree", promise: "Promised, but not found", conclusion: "A conclusion without support", terms: "" } as const;

function current(d: DocModel): { list: CheckFinding[]; changed: number } {
  let changed = 0;
  const list: CheckFinding[] = [];
  for (const f of ai) {
    const places = f.quotes.map((q, i) => locateQuote(d, q.text, f.sections[i]));
    const key = `ai:${f.kind}:${hash(f.names ? [...f.names].sort().join("|") : f.quotes.map((q) => q.text).sort().join("|"))}`;
    if (places.some((p) => !p)) {
      changed++;
      continue;
    }
    list.push({
      key,
      group: AI_GROUP[f.kind],
      level: f.kind === "contradiction" ? "problem" : "suggestion",
      title: f.kind === "terms" ? (f.names ?? []).map((n) => `“${n}”`).join(" and ") : AI_TITLE[f.kind],
      detail: f.explanation,
      places: places as Place[],
      fixes: [],
      names: f.names,
      author: checkStore.get().last?.author,
    });
  }
  return { list, changed };
}

export function refresh() {
  const editor = editorRef.current;
  if (!editor) return;
  if (modelDoc !== editor.state.doc || !model) {
    modelDoc = editor.state.doc;
    model = buildModel(modelDoc);
  }
  const { doc } = checkStore.get();
  const { list, changed } = current(model);
  const hidden = new Set(doc.ignored.map((x) => x.key));
  const g = guide();
  const findings = arrange([...instantChecks(model, app.get().meta.mode, g), ...list]).filter((f) => !once.has(f.key) && !hidden.has(f.key));
  checkStore.set({ findings, changed });
  countRepeats(findings);
}

/** How many there were at the last look, or null before the first. */
let known: number | null = null;
let styleFor: string | null = null;

/** Keep count of repeated passages, and say so when one has just been added. */
function countRepeats(findings?: CheckFinding[]) {
  const state = editorRef.current?.state;
  if (!state || styleFor !== app.get().docId) return;
  const hidden = new Set(checkStore.get().doc.ignored.map((x) => x.key));
  const list = (findings ?? repeats(state.doc)).filter((f) => f.group === "repeats" && !once.has(f.key) && !hidden.has(f.key));
  const n = list.reduce((sum, f) => sum + f.places.length - 1, 0);
  // Opening a document, or undoing a removal, adds nothing.
  if (known !== null && n > known && undoDepth(state) > 0 && redoDepth(state) === 0) toast("That passage is in the document more than once now. The Checks tab shows the copies.");
  known = n;
  if (n !== checkStore.get().repeated) checkStore.set({ repeated: n });
}

let timer: ReturnType<typeof setTimeout> | undefined;
let seen: { doc: PMNode | null; docId: string | null; tab: string; mode: string } = { doc: null, docId: null, tab: "", mode: "" };

// The editor pane updates the word count in `app` after every change and load, so this
// hears about both.
app.subscribe(() => {
  const s = app.get();
  const doc = editorRef.current?.state.doc ?? null;
  const now = { doc, docId: s.docId, tab: s.tab, mode: s.meta.mode };
  const was = seen;
  if (now.doc === was.doc && now.docId === was.docId && now.tab === was.tab && now.mode === was.mode) return;
  seen = now;
  if (now.docId !== was.docId) {
    ctl?.abort();
    ai = [];
    once = new Set();
    clearTimeout(timer);
    checkStore.set({ findings: [], changed: 0, running: "", error: "", last: null, active: false, doc: emptyDocStyle(), offer: null, repeated: 0 });
    known = null;
    void loadStyle();
  }
  if (now.tab !== "checks" && !checkStore.get().active) {
    clearTimeout(timer);
    timer = setTimeout(countRepeats, 800);
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(refresh, now.tab !== was.tab ? 0 : 500);
});

// ------------------------------------------------------------------ the AI checks

export async function checkDocument() {
  const editor = editorRef.current;
  if (!editor) return;
  app.set({ tab: "checks" });
  checkStore.set({ active: true });
  refresh();
  const sections = aiSections(model!);
  if (sections.reduce((n, s) => n + s.text.length, 0) < 200) return toast("Write a little more first: there's not much to compare yet.");
  ctl?.abort();
  const mine = (ctl = new AbortController());
  checkStore.set({ running: "Reading the document…", error: "" });
  try {
    await stream(
      "/api/checks/ai",
      { context: docContext(), sections },
      (e) => {
        if (mine.signal.aborted) return;
        const event = e as unknown as AiCheckEvent;
        if (event.type === "status") checkStore.set({ running: event.text });
        else if (event.type === "result") {
          const { findings, ...last } = event.result;
          ai = findings.map((f) => ({ ...f, sections: f.quotes.map((q) => sections[q.section]?.title ?? "") }));
          checkStore.set({ last });
          refresh();
        }
      },
      mine.signal,
    );
  } catch (err) {
    if (!mine.signal.aborted) checkStore.set({ error: (err as Error).message });
  } finally {
    if (ctl === mine) checkStore.set({ running: "" });
  }
}

slashActions.checkDocument = () => void checkDocument();

export function stopChecking() {
  ctl?.abort();
  checkStore.set({ running: "" });
}

// ------------------------------------------------------------------ acting on findings

/** The finding as it stands in the text right now. */
function fresh(key: string): CheckFinding | undefined {
  if (editorRef.current?.state.doc !== modelDoc) refresh();
  return checkStore.get().findings.find((f) => f.key === key);
}

const GONE = "That text has changed; the list is up to date now.";

export function jump(key: string, index: number) {
  const editor = editorRef.current;
  const p = fresh(key)?.places[index];
  if (!editor || !p) return toast(GONE);
  const { doc, tr } = editor.state;
  editor.view.dispatch(tr.setSelection(TextSelection.between(doc.resolve(p.from), doc.resolve(p.to))));
  editor.view.focus();
  const node = editor.view.domAtPos(p.from).node;
  (node.nodeType === 3 ? node.parentElement : (node as HTMLElement))?.scrollIntoView({ block: "center", behavior: "smooth" });
}

export function applyFix(key: string, label: string) {
  const editor = editorRef.current;
  const f = fresh(key);
  // A label carries its count, so a fix that would now do something else isn't applied unseen.
  const fix = f?.fixes.find((x) => x.label === label);
  if (!editor || !fix) return toast(GONE);
  const { tr, doc } = editor.state;
  const edits = [...fix.edits].sort((a, b) => b.from - a.from);
  if (edits.some((e, i) => doc.textBetween(e.from, e.to, "\n", "\uFFFC") !== e.old || (i > 0 && e.to > edits[i - 1].from))) return toast(GONE);
  for (const e of edits) {
    if (e.insert) tr.insertText(e.insert, e.from, e.to);
    else tr.delete(e.from, e.to);
  }
  highlight(null);
  // One undo step of its own, and no new AI reviews of paragraphs that only had a spelling changed.
  watcher.keepReviewed(() => editor.view.dispatch(closeHistory(tr)));
  refresh();
  toast(`Changed ${counted(edits.length, "place")}. ⌘Z undoes it.`);
}

export function ignoreOnce(key: string) {
  once.add(key);
  highlight(null);
  refresh();
}

export async function ignoreAlways(f: CheckFinding) {
  const { doc } = checkStore.get();
  highlight(null);
  await saveDocStyle({ ...doc, ignored: [...doc.ignored.filter((x) => x.key !== f.key), { key: f.key, title: f.title.slice(0, 300) }] });
}

/** Settle on one of several names, as a term rule for this document. */
export async function preferName(f: CheckFinding, name: string) {
  const { doc } = checkStore.get();
  const not = (f.names ?? []).filter((n) => n !== name);
  await saveDocStyle({ ...doc, terms: [...doc.terms.filter((t) => t.use !== name), { id: uid(), use: name, not, note: "" }] });
  once.add(f.key);
  refresh();
  toast(`Added to this document's style guide: “${name}”.`);
}

// ------------------------------------------------------------------ highlighting in the text

const highlightKey = new PluginKey<DecorationSet>("amanuensis-checks");
const highlighter = new Plugin<DecorationSet>({
  key: highlightKey,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, prev) {
      const places = tr.getMeta(highlightKey) as { from: number; to: number }[] | undefined;
      if (places) return DecorationSet.create(tr.doc, places.filter((p) => p.from < p.to && p.to <= tr.doc.content.size).map((p) => Decoration.inline(p.from, p.to, { class: "ck-mark" })));
      return tr.docChanged ? prev.map(tr.mapping, tr.doc) : prev;
    },
  },
  props: { decorations: (s) => highlightKey.getState(s) },
});

/** Mark these places in the text while the author points at a finding. */
export function highlight(places: { from: number; to: number }[] | null) {
  const editor: Editor | null = editorRef.current;
  if (!editor || (places && editor.state.doc !== modelDoc)) return;
  if (!highlightKey.getState(editor.state)) {
    if (!places) return;
    editor.registerPlugin(highlighter);
  }
  editor.view.dispatch(editor.state.tr.setMeta(highlightKey, places ?? []).setMeta("addToHistory", false));
}

export const fixPlaces = (f: Fix) => f.edits.map((e) => ({ from: e.from, to: e.to }));

// ------------------------------------------------------------------ the style guide

export async function loadStyle() {
  const { docId } = app.get();
  try {
    const [everywhere, doc] = await Promise.all([call<StyleGuide>("GET", "/api/style"), docId ? call<DocStyle>("GET", `/api/style/${docId}`) : emptyDocStyle()]);
    if (app.get().docId !== docId) return;
    checkStore.set({ app: everywhere, doc });
    styleFor = docId;
    if (app.get().tab === "checks" || checkStore.get().active) refresh();
    else countRepeats();
  } catch (err) {
    reportError(err);
  }
}

export async function saveAppStyle(g: StyleGuide) {
  checkStore.set({ app: await call<StyleGuide>("PUT", "/api/style", g) });
  refresh();
}

export async function saveDocStyle(g: DocStyle) {
  const { docId } = app.get();
  if (!docId) return;
  try {
    const doc = await call<DocStyle>("PUT", `/api/style/${docId}`, g);
    if (app.get().docId === docId) checkStore.set({ doc });
    refresh();
  } catch (err) {
    reportError(err);
    throw err;
  }
}

/** The current document as a model, for reading its style. */
export function documentModel(): DocModel | null {
  const doc = editorRef.current?.state.doc;
  return doc ? buildModel(doc) : null;
}

export const learnFrom = (d: DocModel, signal?: AbortSignal) => call<LearnedStyle>("POST", "/api/style/learn", { sections: aiSections(d) }, signal);

// ------------------------------------------------------------------ learning, with consent

/** Leave out suggestions that go against a rule the author added. */
export function allowed(list: Suggestion[]): Suggestion[] {
  const g = guide();
  const quiet = g.rules.map((r) => r.quiet).filter(Boolean);
  return list.filter((s) => !isQuiet(s, quiet, g.terms));
}

/** Count an accepted or dismissed suggestion; may bring up an offer to add a rule. */
export function noteChoice(suggestion: Suggestion, outcome: Outcome) {
  const { docId } = app.get();
  call<{ offer: RuleOffer | null }>("POST", "/api/learning", { suggestion, outcome, docId })
    .then(({ offer }) => app.get().docId === docId && checkStore.set({ offer }))
    .catch(() => {}); // counting is never worth interrupting the author for
}

export async function answerOffer(o: RuleOffer, answer: "everywhere" | "document" | "no") {
  checkStore.set({ offer: null });
  try {
    if (answer === "no") return void (await call("POST", "/api/learning/decline", { key: o.key }));
    const add = <T extends StyleGuide>(g: T): T => ("rule" in o ? { ...g, rules: [...g.rules, { id: uid(), ...o.rule }] } : { ...g, terms: [...g.terms, { id: uid(), ...o.term, note: "" }] });
    if (answer === "everywhere") await saveAppStyle(add(checkStore.get().app));
    else await saveDocStyle(add(checkStore.get().doc));
    // It has served its purpose; a term rule would otherwise be offered again.
    await forget(o.key);
    toast("Added to the style guide");
  } catch (err) {
    reportError(err);
  }
}

export const learned = () => call<Learning>("GET", "/api/learning");
export const forget = (key?: string) => call<Learning>("DELETE", `/api/learning${key ? `?key=${encodeURIComponent(key)}` : ""}`);
